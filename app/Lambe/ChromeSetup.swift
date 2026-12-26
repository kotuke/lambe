import AppKit

/// Подключает Chrome: сообщает ему, где лежит программа с движком.
/// Само расширение пользователь ставит из Chrome Web Store: программам Chrome этого не разрешает.
enum ChromeSetup {
    private static let host = "com.kotuke.lambe"
    /// ID расширения, добавленного из папки: следует из поля key в chrome-manifest.json.
    private static let extensionID = "mfdjpcgjlpeomhgfboofolodaphacbha"
    /// Этот ID расширению дал Chrome Web Store.
    private static let storeID = "llpehjgjnncoambjafileepbfaaikpog"
    private static let registration = Model.home.appending(path: "Library/Application Support/Google/Chrome/NativeMessagingHosts/\(host).json")

    /// До 0.4.8 включительно расширение добавляли из этой папки. Новую не создаём, а прежнюю обновляем,
    /// пока её не уберут: иначе расширение у таких пользователей перестало бы работать.
    private static let folder = Model.folder.appending(path: "Chrome", directoryHint: .isDirectory)
    static var hasFolder: Bool { FileManager.default.fileExists(atPath: folder.path) }

    private static var browser: URL? { NSWorkspace.shared.urlForApplication(withBundleIdentifier: "com.google.Chrome") }
    static var isInstalled: Bool { browser != nil }
    static var isConnected: Bool { FileManager.default.fileExists(atPath: registration.path) }

    static func connect() throws {
        if hasFolder { try copyExtension() }
        let manifest: [String: Any] = [
            "name": host,
            "description": "Lambe",
            "path": Bundle.main.url(forAuxiliaryExecutable: "lambe-host")!.path,
            "type": "stdio",
            "allowed_origins": [extensionID, storeID].map { "chrome-extension://\($0)/" },
        ]
        try FileManager.default.createDirectory(at: registration.deletingLastPathComponent(), withIntermediateDirectories: true)
        try JSONSerialization.data(withJSONObject: manifest, options: [.prettyPrinted, .withoutEscapingSlashes]).write(to: registration)
    }

    static func disconnect() throws {
        try FileManager.default.removeItem(at: registration)
        try? removeFolder()
    }

    static func removeFolder() throws {
        try FileManager.default.removeItem(at: folder)
    }

    /// Открывает именно Chrome: браузером по умолчанию может быть Safari.
    static func openStore() {
        guard let browser else { return }
        let page = URL(string: "https://chromewebstore.google.com/detail/\(storeID)")!
        NSWorkspace.shared.open([page], withApplicationAt: browser, configuration: NSWorkspace.OpenConfiguration())
    }

    /// Код у расширений общий, поэтому берём его из расширения Safari внутри приложения. Отличается только манифест.
    private static func copyExtension() throws {
        let files = FileManager.default
        let source = Bundle.main.builtInPlugInsURL!.appending(path: "Lambe Extension.appex/Contents/Resources")
        for item in try files.contentsOfDirectory(at: source, includingPropertiesForKeys: nil) where item.lastPathComponent != "manifest.json" {
            let name = item.lastPathComponent == "chrome-manifest.json" ? "manifest.json" : item.lastPathComponent
            let target = folder.appending(path: name)
            try? files.removeItem(at: target)
            try files.copyItem(at: item, to: target)
        }
    }
}
