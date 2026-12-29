import Accelerate
import Foundation
import llama

/// Держит модель в памяти процесса расширения и ведёт несколько запросов одним пакетом.
/// Загружает модель только для генерации, выгружает до отправки последнего ответа браузеру.
nonisolated final class Engine: @unchecked Sendable {
    static let shared = Engine()

    enum Failure: Error { case missing, broken, tooLong }

    private struct Job {
        let id = UUID()
        let head: String
        let text: String
        let done: CheckedContinuation<String, any Error>
    }

    private struct Slot {
        let seq: llama_seq_id
        let done: CheckedContinuation<String, any Error>
        var tokens: [llama_token]
        /// Сколько токенов уже обработано: остальные ждут своей очереди в пакете.
        var position: Int
        let promptCount: Int
        let limit: Int
        var output: [UInt8] = []
        /// Номер в пакете, с которого читать следующий токен.
        var logits: Int32 = -1

        var reserved: Int { promptCount + limit }
    }

    /// Начало запроса одинаково у всех фраз страницы: оно считается один раз.
    private struct Head {
        let seq: llama_seq_id
        let text: String
        let tokens: [llama_token]
        var used: Date
    }

    #if os(iOS)
    // Расширению Safari на iPhone система даёт около 179 МБ. Словарь модели занимает 85, остальное — эти буферы.
    // Веса в счёт не идут: они читаются с диска.
    private static let headCount = 1
    // Несколько абзацев за один проход: на iPhone 17 Pro Max это вдвое быстрее, а память почти не растёт.
    private static let slotCount = 4
    private static let contextSize = 1024
    private static let batchSize = 512
    private static let microBatchSize = 32
    private static let spare = 32
    /// Во сколько раз перевод может быть длиннее оригинала, в токенах. Чем меньше запас, тем больше абзацев
    /// помещается сразу, а не поместившийся перевод повторяется по частям.
    private static let growth = 2
    private static let shortest = 96
    #else
    private static let headCount = 3
    private static let slotCount = 6
    private static let contextSize = 8192
    private static let batchSize = 1024
    private static let microBatchSize = 1024
    private static let spare = 512
    private static let growth = 4
    private static let shortest = 160
    #endif

    private let condition = NSCondition()
    private var requests = 0
    private var waitingForUnload: [CheckedContinuation<Void, Never>] = []
    private var queue: [Job] = []
    private var stopping = false
    private let stopped = DispatchSemaphore(value: 0)

    private var model: OpaquePointer?
    private var loaded = ""
    private var context: OpaquePointer?
    private var batch: OpaquePointer?
    private var heads: [Head] = []
    private var slots: [Slot] = []

    private init() {
        llama_log_set({ _, _, _ in }, nil)
        let thread = Thread { [unowned self] in run() }
        thread.name = "Engine"
        thread.qualityOfService = .userInitiated
        thread.stackSize = 8 << 20
        thread.start()
    }

    /// Один запрос может потребовать повторной генерации или деления текста на части.
    /// Параллельные запросы делят модель, а последний ждёт её выгрузки на рабочем потоке:
    /// после completeRequest Safari может приостановить расширение вместе с его таймерами.
    func withRequest<T>(_ body: () async -> T) async -> T {
        condition.withLock { requests += 1 }
        let result = await body()
        await withCheckedContinuation { continuation in
            condition.withLock {
                requests -= 1
                if requests == 0 {
                    waitingForUnload.append(continuation)
                    condition.signal()
                } else {
                    continuation.resume()
                }
            }
        }
        return result
    }

    /// `head` — общая часть запроса, `text` — его собственная. `urgent` ставит запрос первым в очередь.
    func generate(head: String, text: String, urgent: Bool = false) async throws -> String {
        try Task.checkCancellation()
        return try await withCheckedThrowingContinuation { continuation in
            let job = Job(head: "<start_of_turn>user\n" + head, text: Self.plain(text) + "<end_of_turn>\n<start_of_turn>model\n", done: continuation)
            condition.withLock {
                queue.insert(job, at: urgent ? 0 : queue.count)
                condition.signal()
            }
        }
    }

    /// Текст страницы не должен закрывать реплику и подменять запрос.
    static func plain(_ text: String) -> String {
        text.replacing(#/<(start|end)_of_turn>/#, with: "")
    }

    private func shutdown() {
        condition.withLock {
            stopping = true
            condition.signal()
        }
        _ = stopped.wait(timeout: .now() + 3)
    }

    // MARK: - Рабочий поток

    private func run() {
        while true {
            condition.lock()
            while queue.isEmpty, slots.isEmpty, waitingForUnload.isEmpty, !stopping {
                condition.wait()
            }
            let stopping = stopping
            let replies = waitingForUnload
            waitingForUnload = []
            let hasWork = !queue.isEmpty || !slots.isEmpty
            let idle = requests == 0 && !hasWork
            condition.unlock()

            if stopping || idle { unload() }
            for reply in replies { reply.resume() }
            if stopping {
                stopped.signal()
                return
            }
            if !hasWork { continue }

            do {
                // Другую модель берём, когда прежняя допишет начатое.
                let chosen = Model.current
                if slots.isEmpty, model != nil, chosen?.id != loaded { unload() }
                if model == nil { try load(chosen) }
                if chosen?.id == loaded { admit() }
                if !slots.isEmpty { try step() }
            } catch {
                fail(error)
            }
        }
    }

    private func load(_ chosen: Model?) throws {
        guard let chosen else { throw Failure.missing }
        var options = llama_model_default_params()
        #if os(iOS)
        // Переупакованные веса легли бы в память процесса.
        options.use_extra_bufts = false
        options.load_mode = LLAMA_LOAD_MODE_MMAP
        #endif
        model = llama_model_load_from_file(chosen.url.path, options)
        guard let model else { throw Failure.broken }
        loaded = chosen.id

        var params = llama_context_default_params()
        params.n_ctx = UInt32(Self.contextSize)
        params.n_batch = UInt32(Self.batchSize)
        params.n_ubatch = UInt32(Self.microBatchSize)
        params.n_seq_max = UInt32(Self.headCount + Self.slotCount)
        // Общий буфер позволяет фразам пользоваться одним посчитанным началом.
        params.kv_unified = true
        #if os(iOS)
        // Сжатая память контекста вдвое меньше обычной сжатой, а на переводе это почти не сказывается.
        params.type_k = GGML_TYPE_Q4_0
        params.type_v = GGML_TYPE_Q4_0
        params.flash_attn_type = LLAMA_FLASH_ATTN_TYPE_ENABLED
        #endif
        context = llama_init_from_model(model, params)
        guard let context else { throw Failure.broken }
        batch = llama_batch_ext_init(context)
        guard batch != nil else { throw Failure.broken }
        _ = Self.cleanup
    }

    /// Metal внутри llama.cpp аварийно завершает процесс, если при выходе модель ещё в памяти.
    /// Обработчики выхода идут в обратном порядке, поэтому наш регистрируется после загрузки модели.
    private static let cleanup: Void = {
        atexit { Engine.shared.shutdown() }
    }()

    private func unload() {
        if let batch { llama_batch_ext_free(batch) }
        if let context { llama_free(context) }
        if let model { llama_model_free(model) }
        (batch, context, model) = (nil, nil, nil)
        loaded = ""
        heads = []
    }

    private func fail(_ error: any Error) {
        let jobs = condition.withLock { defer { queue = [] }; return queue }
        jobs.forEach { $0.done.resume(throwing: error) }
        slots.forEach { $0.done.resume(throwing: error) }
        slots = []
        // После ошибки содержимое памяти модели неизвестно.
        unload()
    }

    private func admit() {
        while slots.count < Self.slotCount {
            guard let job = condition.withLock({ queue.first }) else { return }
            let tokens = tokenize(job.head + job.text)
            let head = tokenize(job.head).count
            let own = tokens.count - head
            // Русский текст длиннее исходного, но предел не даёт модели зациклиться.
            let limit = max(Self.shortest, own * Self.growth)
            // Начало запроса хранится один раз, а для нового освободится место самого старого.
            let kept = heads.filter { $0.text != job.head }.sorted { $0.used > $1.used }.prefix(Self.headCount - 1)
            let used = head + kept.reduce(0) { $0 + $1.tokens.count } + slots.reduce(0) { $0 + $1.reserved }
            if used + own + limit > Self.contextSize - Self.spare {
                if !slots.isEmpty { return }
                condition.withLock { queue.removeAll { $0.id == job.id } }
                job.done.resume(throwing: Failure.tooLong)
                continue
            }
            condition.withLock { queue.removeAll { $0.id == job.id } }

            let seq = (0..<Self.slotCount).map { llama_seq_id(Self.headCount + $0) }
                .first { id in !slots.contains { $0.seq == id } }!
            var slot = Slot(seq: seq, done: job.done, tokens: tokens, position: 0, promptCount: tokens.count, limit: limit)
            if let head = prepare(job.head) {
                let shared = min(zip(head.tokens, tokens).prefix { $0 == $1 }.count, tokens.count - 1)
                llama_memory_seq_cp(llama_get_memory(context), head.seq, seq, 0, llama_pos(shared))
                slot.position = shared
            }
            slots.append(slot)
        }
    }

    /// Находит посчитанное начало запроса или считает его на месте самого старого.
    private func prepare(_ text: String) -> Head? {
        if let index = heads.firstIndex(where: { $0.text == text }) {
            heads[index].used = .now
            return heads[index]
        }
        let tokens = tokenize(text)
        guard tokens.count <= Self.batchSize else { return nil }
        let free = (0..<Self.headCount).map(llama_seq_id.init).first { id in !heads.contains { $0.seq == id } }
        let seq = free ?? heads.min { $0.used < $1.used }!.seq
        heads.removeAll { $0.seq == seq }
        llama_memory_seq_rm(llama_get_memory(context), seq, -1, -1)

        llama_batch_ext_clear(batch)
        for (position, token) in tokens.enumerated() { add(token, at: position, to: seq) }
        guard llama_process(context, LLAMA_PROCESS_TYPE_DECODE, batch) == 0 else { return nil }
        let head = Head(seq: seq, text: text, tokens: tokens, used: .now)
        heads.append(head)
        return head
    }

    /// Один проход модели: по токену для пишущих запросов и остаток пакета — для новых.
    private func step() throws {
        llama_batch_ext_clear(batch)
        var room = Self.batchSize
        // Сначала пишущие, чтобы длинный новый абзац их не задерживал.
        for index in slots.indices.sorted(by: { pending($0) < pending($1) }) {
            let count = min(pending(index), room)
            slots[index].logits = -1
            guard count > 0 else { continue }
            let start = slots[index].position
            var last: Int32 = -1
            for position in start..<start + count { last = add(slots[index].tokens[position], at: position, to: slots[index].seq) }
            slots[index].position += count
            room -= count
            if slots[index].position == slots[index].tokens.count {
                llama_batch_ext_set_output_logits(batch, last, true)
                slots[index].logits = last
            }
        }
        guard llama_process(context, LLAMA_PROCESS_TYPE_DECODE, batch) == 0 else { throw Failure.broken }

        let vocab = llama_model_get_vocab(model)
        for index in slots.indices.reversed() where slots[index].logits >= 0 {
            let token = try best(slots[index].logits, vocab: vocab)
            let written = slots[index].tokens.count - slots[index].promptCount
            if llama_vocab_is_eog(vocab, token) {
                finish(index, .success(String(decoding: slots[index].output, as: UTF8.self)))
            } else if written >= slots[index].limit {
                finish(index, .failure(Failure.tooLong))
            } else {
                slots[index].output += piece(token, vocab: vocab)
                slots[index].tokens.append(token)
            }
        }
    }

    private func pending(_ index: Int) -> Int { slots[index].tokens.count - slots[index].position }

    private func finish(_ index: Int, _ result: Result<String, any Error>) {
        let slot = slots.remove(at: index)
        llama_memory_seq_rm(llama_get_memory(context), slot.seq, -1, -1)
        slot.done.resume(with: result)
    }

    // MARK: - Обёртки над C

    @discardableResult
    private func add(_ token: llama_token, at position: Int, to seq: llama_seq_id) -> Int32 {
        let index = llama_batch_ext_add_token(batch, seq, token)
        var position = llama_pos(position)
        llama_batch_ext_set_pos(batch, index, &position)
        return index
    }

    /// Для перевода нужен самый вероятный токен, случайность только вредит.
    private func best(_ index: Int32, vocab: OpaquePointer?) throws -> llama_token {
        guard let logits = llama_get_logits_ith(context, index) else { throw Failure.broken }
        var value: Float = 0
        var position: vDSP_Length = 0
        vDSP_maxvi(logits, 1, &value, &position, vDSP_Length(llama_vocab_n_tokens(vocab)))
        return llama_token(position)
    }

    private func tokenize(_ text: String) -> [llama_token] {
        let vocab = llama_model_get_vocab(model)
        let length = Int32(text.utf8.count)
        var tokens = [llama_token](repeating: 0, count: Int(length) + 8)
        let count = llama_tokenize(vocab, text, length, &tokens, Int32(tokens.count), true, true)
        return Array(tokens.prefix(Int(max(0, count))))
    }

    private func piece(_ token: llama_token, vocab: OpaquePointer?) -> [UInt8] {
        var buffer = [CChar](repeating: 0, count: 256)
        let count = llama_token_to_piece(vocab, token, &buffer, Int32(buffer.count), 0, false)
        return buffer.prefix(Int(max(0, count))).map(UInt8.init(bitPattern:))
    }
}
