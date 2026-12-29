import Foundation
import NaturalLanguage

/// Составляет запросы к модели и разбирает ответы. Общий для расширения Safari и проверочного стенда.
nonisolated enum Translator {
    static let target = Language.target
    /// Стенд подменяет модель, чтобы проверять страницу отдельно от качества перевода.
    nonisolated(unsafe) static var generate: @Sendable (_ head: String, _ text: String, _ urgent: Bool) async throws -> String = {
        try await Engine.shared.generate(head: $0, text: $1, urgent: $2)
    }

    static func handle(_ message: [String: Any]) async -> [String: Any] {
        let text = message["text"] as? String ?? ""
        switch message["action"] as? String {
        case "detect":
            return ["lang": Language.detect(text)?.code ?? "", "model": Model.current?.id ?? ""]
        case "translate":
            return await Engine.shared.withRequest {
                await translate(
                    text,
                    pageLanguage: message["lang"] as? String ?? "en",
                    title: message["title"] as? String ?? "",
                    numbered: message["retry"] as? Bool ?? false
                )
            }
        case "explain":
            return await Engine.shared.withRequest {
                await explain(
                    text,
                    context: message["context"] as? String ?? "",
                    original: message["original"] as? String ?? "",
                    title: message["title"] as? String ?? ""
                )
            }
        default:
            return ["error": "other", "detail": "Неизвестное действие"]
        }
    }

    private static func name(_ code: String) -> String {
        Locale(identifier: "en").localizedString(forIdentifier: code) ?? code
    }

    /// Шаблон из описания TranslateGemma: одно сообщение и две пустые строки перед текстом.
    /// Системное сообщение модель не поддерживает.
    /// Просьба сохранить метки в шаблон не входит, но без неё модель теряет их вдвое чаще.
    /// Заголовок страницы даёт контекст коротким строкам: без него «Constructor» — это «Строитель».
    static func instruction(for text: String, from code: String, title: String, numbered: Bool, brief: Bool = false) -> String {
        let source = name(code), result = name(target)
        let context = title.isEmpty ? "" : "The text is a fragment of the web page “\(title)”; use the terminology of that subject. "
        let tags = if numbered {
            "The text contains numbered markers such as [1]…[/1]. Keep every marker in the translation, around the corresponding \(result) words. "
        } else if text.contains("</t") {
            "The text contains markup tags such as <t1>…</t1>. Keep every tag in the translation, wrapped around the corresponding \(result) words. "
        } else {
            ""
        }
        let length = brief ? "The text is a short heading, label or name. Reply with its translation only, as short as the original: no definition, no alternatives, no notes in parentheses. " : ""
        return """
        You are a professional \(source) (\(code)) to \(result) (\(target)) translator. Your goal is to accurately convey the meaning and nuances of the original \(source) text while adhering to \(result) grammar, vocabulary, and cultural sensitivities.
        Produce only the \(result) translation, without any additional explanations or commentary. \(context)\(tags)\(length)Please translate the following \(source) text into \(result):\n\n\n
        """
    }

    private static func translate(_ text: String, pageLanguage: String, title: String, numbered: Bool) async -> [String: Any] {
        let source = Language.source(of: text, page: pageLanguage)
        if source == target { return ["text": text] }
        if text.count > pieceLength, let parts = halves(of: text) {
            return await translate(parts, pageLanguage: pageLanguage, title: title, numbered: numbered)
        }

        let input = numbered ? Language.numberTags(text) : text
        do {
            let head = instruction(for: input, from: source, title: title, numbered: numbered)
            var answer = try await generate(head, input, false).trimmingCharacters(in: .whitespacesAndNewlines)
            if isWordy(answer, for: input) {
                let strict = instruction(for: input, from: source, title: title, numbered: numbered, brief: true)
                answer = try await generate(strict, input, false).trimmingCharacters(in: .whitespacesAndNewlines)
                // Название без перевода лучше справки на его месте.
                if isWordy(answer, for: input) { return ["text": text] }
            }
            let result = matchEnding(withoutExtras(answer, for: input), to: input)
            return ["text": numbered ? Language.restoreTags(result) : result]
        } catch Engine.Failure.tooLong {
            // Абзац не поместился или модель зациклилась: по частям обычно получается.
            // Оборванный перевод хуже оригинала.
            guard let parts = halves(of: text) else { return ["text": text] }
            return await translate(parts, pageLanguage: pageLanguage, title: title, numbered: numbered)
        } catch {
            return failure(error)
        }
    }

    #if os(iOS)
    /// Памяти расширения хватает на четыре таких куска сразу, а длинный абзац занял бы её один и задержал остальные.
    private static let pieceLength = 360
    #else
    private static let pieceLength = Int.max
    #endif

    private static func translate(_ parts: (String, String), pageLanguage: String, title: String, numbered: Bool) async -> [String: Any] {
        async let first = translate(parts.0, pageLanguage: pageLanguage, title: title, numbered: numbered)
        async let second = translate(parts.1, pageLanguage: pageLanguage, title: title, numbered: numbered)
        let replies = await [first, second]
        let texts = replies.compactMap { $0["text"] as? String }
        return texts.count == 2 ? ["text": texts.joined(separator: " ")] : replies.first { $0["text"] == nil } ?? [:]
    }

    /// Делит текст между предложениями ближе к середине. Метки не разрывает: каждая пара остаётся в своей части.
    static func halves(of text: String) -> (String, String)? {
        let sentences = NLTokenizer(unit: .sentence)
        sentences.string = text
        let middle = text.count / 2
        let cut = sentences.tokens(for: text.startIndex..<text.endIndex).dropFirst().map(\.lowerBound)
            .filter { cut in
                let before = text[..<cut]
                return before.matches(of: #/<t\d+>/#).count == before.matches(of: #/<\/t\d+>/#).count && !before.contains(#/<\/?t?\d*$/#)
            }
            .min { abs(text.distance(from: text.startIndex, to: $0) - middle) < abs(text.distance(from: text.startIndex, to: $1) - middle) }
        guard let cut else { return nil }
        let parts = [text[..<cut], text[cut...]].map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
        return parts.contains("") ? nil : (parts[0], parts[1])
    }

    private static let marks = #/<\/?t\d+>|\[\/?\d+\]/#

    /// Вместо перевода короткого названия модель иногда пишет о нём справку: её выдаёт длина.
    private static func isWordy(_ answer: String, for source: String) -> Bool {
        // Иероглиф или знак каны соответствует примерно четырём русским буквам.
        let length = source.replacing(marks, with: "").unicodeScalars.reduce(0) { $0 + (0x3040...0x9FFF ~= $1.value || 0xAC00...0xD7AF ~= $1.value ? 4 : 1) }
        guard length <= 80 else { return false }
        // Двоеточие в конце — вступление к списку, которого на странице нет.
        return answer.replacing(marks, with: "").count > max(40, length * 3) || (answer.hasSuffix(":") && !source.contains(#/[:：]/#))
    }

    /// Убирает то, что модель добавляет к короткому названию: пояснение «Kubernetes (кубернетис)» и кавычки вокруг него.
    private static func withoutExtras(_ answer: String, for source: String) -> String {
        guard source.replacing(marks, with: "").count <= 80 else { return answer }
        var answer = answer
        if !source.contains(#/[(（]/#) {
            answer = answer.replacing(#/\s+\([^()<>\[\]]+\)(?=(?:<\/t\d+>|\[\/\d+\]|[\s.])*$)/#, with: "")
        }
        if !source.contains(#/["“”„«»「『]/#), let quoted = answer.wholeMatch(of: #/["«“]([^"«»“”]+)["»”]/#) {
            answer = String(quoted.output.1)
        }
        return answer
    }

    /// Модель 12B ставит точку после заголовков и пунктов меню, даже если в оригинале её нет.
    private static func matchEnding(_ result: String, to source: String) -> String {
        let mark = "(?:</t\\d+>|\\[/\\d+\\]|\\s)*$"
        guard source.range(of: "[.!?…:;。]\\p{P}*" + mark, options: .regularExpression) == nil,
              let end = result.range(of: "(?<![.\\s]|\\bг|др|пр)\\.(?=" + mark + ")", options: .regularExpression) else { return result }
        return result.replacingCharacters(in: end, with: "")
    }

    /// Объясняет выделенное место. Оригинал фразы нужен, чтобы модель узнала термин,
    /// даже если перевела его необычно.
    private static func explain(_ text: String, context: String, original: String, title: String) async -> [String: Any] {
        // По-английски и в виде словарной статьи модель объясняет сам термин, а не пересказывает фразу.
        let head = """
        You are a dictionary. Write a Russian dictionary entry for the selected phrase, using its meaning in the given context.
        Format: Термин (English term) — definition. Then one sentence on why it matters or an example.
        The definition must rely on general knowledge, not on the fragment. Write in Russian only, no markup, at most three sentences.\n\n
        """
        var request = ""
        if !title.isEmpty { request += "Page: \(title)\n" }
        if !context.isEmpty { request += "Fragment: \(context)\n" }
        if !original.isEmpty { request += "Original of the fragment: \(original)\n" }
        request += "Selected phrase: \(text)"
        do {
            let answer = try await generate(head, request, true)
            // Разметку модель иногда добавляет вопреки просьбе, а подсказка показывает простой текст.
            return ["text": answer.replacing("**", with: "").trimmingCharacters(in: .whitespacesAndNewlines)]
        } catch {
            return failure(error)
        }
    }

    private static func failure(_ error: any Error) -> [String: Any] {
        if case Engine.Failure.missing = error { return ["error": "model"] }
        // Не удался один фрагмент: слишком длинный или модель зациклилась.
        if case Engine.Failure.tooLong = error { return ["error": "text"] }
        return ["error": "other", "detail": String(describing: error)]
    }
}
