import CryptoKit
import Foundation

/// Скачивает одну модель: показывает ход, проверяет контрольную сумму и кладёт файл на место.
final class Downloader: NSObject, URLSessionDownloadDelegate {
    enum Phase { case idle, loading, checking }

    private(set) var model: Model?
    private(set) var phase = Phase.idle
    private(set) var received: Int64 = 0
    private(set) var failure: (id: String, text: String)?
    var onChange: () -> Void = {}
    var isBusy: Bool { phase != .idle }

    private var task: URLSessionDownloadTask?
    /// Позволяет продолжить прерванную загрузку с того же места.
    private var resume: (id: String, data: Data)?
    var resumable: String? { resume?.id }
    private lazy var session = URLSession(configuration: .default, delegate: self, delegateQueue: .main)

    func start(_ model: Model) {
        guard !isBusy else { return }
        failure = nil
        // Нужно место и для готового файла, и для временных данных системы.
        let free = try? URL(fileURLWithPath: NSHomeDirectory())
            .resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey]).volumeAvailableCapacityForImportantUsage
        if let free, free < model.size + 1_000_000_000 {
            let needed = (model.size + 1_000_000_000).formatted(.byteCount(style: .file).locale(Locale(identifier: "ru")))
            failure = (model.id, "Освободите место на диске: нужно \(needed).")
            return onChange()
        }
        self.model = model
        phase = .loading
        received = 0
        task = if let resume, resume.id == model.id { session.downloadTask(withResumeData: resume.data) }
            else { session.downloadTask(with: model.download) }
        resume = nil
        task?.resume()
        onChange()
    }

    func cancel() {
        guard phase == .loading, let model else { return }
        task?.cancel { data in
            DispatchQueue.main.async { if let data { self.resume = (model.id, data) } }
        }
        finish()
    }

    private func finish(_ text: String? = nil) {
        if let text, let model { failure = (model.id, text) }
        (model, task, phase, received) = (nil, nil, .idle, 0)
        onChange()
    }

    nonisolated func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didWriteData written: Int64,
                                totalBytesWritten total: Int64, totalBytesExpectedToWrite expected: Int64) {
        MainActor.assumeIsolated {
            guard downloadTask == task else { return }
            // Чаще, чем раз в 10 МБ, число на экране обновлять незачем.
            let before = received
            received = total
            if before / 10_000_000 != total / 10_000_000 { onChange() }
        }
    }

    nonisolated func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didFinishDownloadingTo location: URL) {
        MainActor.assumeIsolated {
            guard downloadTask == task, let model else { return }
            guard (downloadTask.response as? HTTPURLResponse).map({ 200..<300 ~= $0.statusCode }) == true else {
                return finish("Сервер не отдал файл. Попробуйте позже.")
            }
            let part = Model.folder.appending(path: model.file + ".part")
            do {
                // Система удалит временный файл сразу после выхода из этого метода.
                try FileManager.default.createDirectory(at: Model.folder, withIntermediateDirectories: true)
                try? FileManager.default.removeItem(at: part)
                try FileManager.default.moveItem(at: location, to: part)
            } catch {
                return finish("Не удалось сохранить файл.")
            }
            phase = .checking
            onChange()
            Task {
                if await Self.digest(of: part) == model.sha256,
                   (try? FileManager.default.moveItem(at: part, to: model.url)) != nil {
                    // Модель скачивают, чтобы ею пользоваться, поэтому сразу её и включаем.
                    try? model.select()
                    finish()
                } else {
                    try? FileManager.default.removeItem(at: part)
                    finish("Файл скачался с ошибкой. Попробуйте ещё раз.")
                }
            }
        }
    }

    nonisolated func urlSession(_ session: URLSession, task finished: URLSessionTask, didCompleteWithError error: (any Error)?) {
        MainActor.assumeIsolated {
            guard let error, finished == task, let model else { return }
            if let data = (error as NSError).userInfo[NSURLSessionDownloadTaskResumeData] as? Data { resume = (model.id, data) }
            finish("Загрузка прервалась. Проверьте интернет и попробуйте ещё раз.")
        }
    }

    @concurrent private nonisolated static func digest(of url: URL) async -> String? {
        guard let file = try? FileHandle(forReadingFrom: url) else { return nil }
        var hash = SHA256()
        while let data = autoreleasepool(invoking: { try? file.read(upToCount: 16 << 20) }), !data.isEmpty { hash.update(data: data) }
        return hash.finalize().map { String(format: "%02x", $0) }.joined()
    }
}
