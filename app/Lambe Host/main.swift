import Foundation

// Программа для Chrome: он сам запускает её и обменивается сообщениями через stdin и stdout.
// Формат Chrome: четыре байта длины, затем JSON. Закрытый stdin означает, что программа больше не нужна.
// Запросы идут параллельно, поэтому ответ находят по id.

let output = NSLock()
signal(SIGPIPE, SIG_IGN)

func read(_ count: Int) -> Data? {
    var data = Data()
    while data.count < count {
        guard let part = try? FileHandle.standardInput.read(upToCount: count - data.count), !part.isEmpty else { return nil }
        data += part
    }
    return data
}

nonisolated func send(_ reply: [String: Any]) {
    guard let body = try? JSONSerialization.data(withJSONObject: reply) else { return }
    let head = withUnsafeBytes(of: UInt32(body.count)) { Data($0) }
    output.withLock {
        guard (try? FileHandle.standardOutput.write(contentsOf: head + body)) != nil else { exit(0) }
    }
}

while let head = read(4) {
    let length = head.withUnsafeBytes { $0.loadUnaligned(as: UInt32.self) }
    // Страница столько не присылает: такая длина означает сбой в потоке.
    guard length < 16 << 20, let body = read(Int(length)) else { break }
    guard let message = try? JSONSerialization.jsonObject(with: body) as? [String: Any] else { continue }
    // Основной поток занят чтением, поэтому работа идёт вне его.
    Task.detached {
        var reply = await Translator.handle(message)
        reply["id"] = message["id"]
        send(reply)
    }
}
exit(0)
