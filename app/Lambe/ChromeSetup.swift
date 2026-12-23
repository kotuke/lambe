import AppKit

/// Подключает Chrome: выкладывает папку с расширением и сообщает Chrome, где лежит программа с движком.
/// Само расширение пользователь добавляет в Chrome вручную: программам Chrome этого не разрешает.
enum ChromeSetup {
    private static let host = "com.kotuke.lambe"
    /// Следует из поля key в chrome-manifest.json.
    private static let extensionID = "mfdjpcgjlpeomhgfboofolodaphacbha"
    /// Этот ID расширению дал Chrome Web Store.
    private static let storeID = "llpehjgjnncoambjafileepbfaaikpog"
    private static let registration = Model.home.appending(path: "Library/Application Support/Google/Chrome/NativeMessagingHosts/\(host).json")

    static let folder = Model.folder.appending(path: "Chrome", directoryHint: .isDirectory)
    static var isInstalled: Bool { NSWorkspace.shared.urlForApplication(withBundleIdentifier: "com.google.Chrome") != nil }
    static var isConnected: Bool { FileManager.default.fileExists(atPath: registration.path) }

    static func connect() throws {
        try copyExtension()
        let manifest: [String: Any] = [
            "name": host,
            "description": "Lambë",
            "path": Bundle.main.url(forAuxiliaryExecutable: "lambe-host")!.path,
            "type": "stdio",
            "allowed_origins": [extensionID, storeID].map { "chrome-extension://\($0)/" },
        ]
        try FileManager.default.createDirectory(at: registration.deletingLastPathComponent(), withIntermediateDirectories: true)
        try JSONSerialization.data(withJSONObject: manifest, options: [.prettyPrinted, .withoutEscapingSlashes]).write(to: registration)
    }

    static func disconnect() throws {
        try FileManager.default.removeItem(at: registration)
        try? FileManager.default.removeItem(at: folder)
    }

    /// Код у расширений общий, поэтому берём его из расширения Safari внутри приложения. Отличается только манифест.
    private static func copyExtension() throws {
        let files = FileManager.default
        let source = Bundle.main.builtInPlugInsURL!.appending(path: "Lambe Extension.appex/Contents/Resources")
        try files.createDirectory(at: folder, withIntermediateDirectories: true)
        for item in try files.contentsOfDirectory(at: source, includingPropertiesForKeys: nil) where item.lastPathComponent != "manifest.json" {
            let name = item.lastPathComponent == "chrome-manifest.json" ? "manifest.json" : item.lastPathComponent
            let target = folder.appending(path: name)
            try? files.removeItem(at: target)
            try files.copyItem(at: item, to: target)
        }
    }
}
