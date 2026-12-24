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
    #if os(iOS)
    static let sessionID = "com.kotuke.lambe.models"
    /// Экран гаснет раньше, чем скачаются 2,5 ГБ, поэтому загрузку ведёт система.
    private static let configuration = URLSessionConfiguration.background(withIdentifier: sessionID)
    #else
    private static let configuration = URLSessionConfiguration.default
    #endif
    private lazy var session = URLSession(configuration: Self.configuration, delegate: self, delegateQueue: .main)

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
        task?.taskDescription = model.id
        task?.resume()
        onChange()
    }

    #if os(iOS)
    /// Находит загрузку, которую система продолжала без приложения, и файл, который не успели проверить.
    func restore() {
        guard !isBusy else { return }
        session.getAllTasks { tasks in
            DispatchQueue.main.async {
                for case let found as URLSessionDownloadTask in tasks where found.state == .running { self.adopt(found) }
                guard !self.isBusy, let model = Model.all.first(where: { FileManager.default.fileExists(atPath: $0.part.path) }) else { return self.onChange() }
                self.model = model
                self.check(model)
            }
        }
    }

    /// Ждёт, пока файл ляжет на место и пройдёт проверку: после выхода система снова усыпит приложение.
    func settle() async {
        restore()
        for _ in 0..<25 {
            try? await Task.sleep(for: .seconds(1))
            if !isBusy { return }
        }
    }
    #endif

    /// После перезапуска приложения события приходят от загрузки, начатой раньше.
    private func adopt(_ found: URLSessionDownloadTask) {
        guard task == nil, phase == .idle, found.state != .canceling, let known = Model.all.first(where: { $0.id == found.taskDescription }) else { return }
        (model, task, phase, received) = (known, found, .loading, found.countOfBytesReceived)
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
            adopt(downloadTask)
            guard downloadTask == task else { return }
            // Чаще, чем раз в 10 МБ, число на экране обновлять незачем.
            let before = received
            received = total
            if before / 10_000_000 != total / 10_000_000 { onChange() }
        }
    }

    nonisolated func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didFinishDownloadingTo location: URL) {
        MainActor.assumeIsolated {
            adopt(downloadTask)
            guard downloadTask == task, let model else { return }
            guard (downloadTask.response as? HTTPURLResponse).map({ 200..<300 ~= $0.statusCode }) == true else {
                return finish("Сервер не отдал файл. Попробуйте позже.")
            }
            do {
                // Система удалит временный файл сразу после выхода из этого метода.
                try FileManager.default.createDirectory(at: Model.folder, withIntermediateDirectories: true)
                try? FileManager.default.removeItem(at: model.part)
                try FileManager.default.moveItem(at: location, to: model.part)
            } catch {
                return finish("Не удалось сохранить файл.")
            }
            check(model)
        }
    }

    private func check(_ model: Model) {
        phase = .checking
        onChange()
        Task {
            if await Self.digest(of: model.part) == model.sha256,
               (try? FileManager.default.moveItem(at: model.part, to: model.url)) != nil {
                #if os(iOS)
                // Модель скачивается заново, в резервной копии она не нужна.
                var url = model.url
                var values = URLResourceValues()
                values.isExcludedFromBackup = true
                try? url.setResourceValues(values)
                #endif
                // Модель скачивают, чтобы ею пользоваться, поэтому сразу её и включаем.
                try? model.select()
                finish()
            } else {
                try? FileManager.default.removeItem(at: model.part)
                finish("Файл скачался с ошибкой. Попробуйте ещё раз.")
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
