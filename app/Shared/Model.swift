import Foundation

/// Модели, из которых выбирает пользователь. Общий файл приложения и расширения:
/// приложение скачивает модель и запоминает выбор, расширение его читает.
/// На iOS, кроме них, есть системный переводчик: он работает, пока своя модель не выбрана.
nonisolated struct Model: Sendable {
    let id: String
    let file: String
    let size: Int64
    let sha256: String
    let source: String

    // Ревизия в адресе закреплена, чтобы файл не поменялся после обновления репозитория.
    static let small = Model(
        id: "4b", file: "translategemma-4b-it.Q4_K_M.gguf", size: 2_489_909_760,
        sha256: "81200d03e843d2ec1ece6eeafe7d13cb6e5211e1fcd336ade55790b683a08330",
        source: "mradermacher/translategemma-4b-it-GGUF/resolve/d37868f759d2f817a43d28dd80cf9f982ffa62fd")

    #if os(iOS)
    static let all = [small]
    #else
    static let all = [
        small,
        Model(id: "12b", file: "translategemma-12b-it.Q4_K_M.gguf", size: 7_300_794_112,
              sha256: "b7aac4b4be7ab0c49b6556c29c4467e74313df7f1e95d9f9676bb2adf0afa528",
              source: "mradermacher/translategemma-12b-it-GGUF/resolve/41d7c8aa650b26791225ad9d0597e674e680da96"),
    ]
    #endif

    #if os(iOS)
    /// Общая папка приложения и расширения: своих папок друг друга они не видят.
    static let folder = (FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: "group.com.kotuke.lambe") ?? .applicationSupportDirectory)
        .appending(path: "Models", directoryHint: .isDirectory)

    /// Веса занимают 2,5 ГБ: на устройствах с 6 ГБ памяти, где не проверяли, модель не предлагаем.
    static let isSupported = ProcessInfo.processInfo.physicalMemory > 7_000_000_000
    #else
    /// В песочнице домашняя папка указывает на контейнер, а модели лежат в настоящей.
    static let home: URL = {
        let home = getpwuid(getuid()).flatMap { String(validatingCString: $0.pointee.pw_dir) } ?? NSHomeDirectory()
        return URL(fileURLWithPath: home, isDirectory: true)
    }()

    static let folder = home.appending(path: "Library/Application Support/Lambe", directoryHint: .isDirectory)
    #endif

    private static let choice = folder.appending(path: "selected-model")

    var url: URL { Self.folder.appending(path: file) }
    /// Скачанный, но ещё не проверенный файл.
    var part: URL { Self.folder.appending(path: file + ".part") }
    var download: URL { URL(string: "https://huggingface.co/\(source)/\(file)")! }
    var isInstalled: Bool { FileManager.default.isReadableFile(atPath: url.path) }

    /// Выбранная модель, а если её файл пропал, любая из скачанных. На iOS вместо неё остаётся системный переводчик.
    static var current: Model? {
        let chosen = all.first { $0.id == chosenID }
        #if os(iOS)
        return chosen.flatMap { $0.isInstalled ? $0 : nil }
        #else
        return ([chosen].compactMap { $0 } + all).first(where: \.isInstalled)
        #endif
    }

    private static var chosenID: String? {
        try? String(contentsOf: choice, encoding: .utf8).trimmingCharacters(in: .whitespacesAndNewlines)
    }

    func select() throws {
        try id.write(to: Self.choice, atomically: true, encoding: .utf8)
    }

    #if os(iOS)
    private static let basicID = "apple-basic"

    /// Выбрана ли обычная модель Apple. Без выбора переводят Foundation Models.
    static var prefersBasic: Bool { chosenID == basicID }

    static func selectSystem(basic: Bool = false) {
        guard basic else {
            try? FileManager.default.removeItem(at: choice)
            return
        }
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try? basicID.write(to: choice, atomically: true, encoding: .utf8)
    }

    func delete() {
        // Выбранную обычную модель Apple удаление своей не сбрасывает.
        if Self.chosenID == id { Self.selectSystem() }
        try? FileManager.default.removeItem(at: url)
    }
    #endif
}
