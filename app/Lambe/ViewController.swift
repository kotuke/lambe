import Cocoa
import SafariServices
import WebKit

let extensionBundleIdentifier = "com.kotuke.lambe.Extension"

/// Окно приложения: состояние расширения и выбор модели. Разметка — в Main.html.
class ViewController: NSViewController, WKNavigationDelegate, WKScriptMessageHandler {
    @IBOutlet var webView: WKWebView!

    let downloader = Downloader()
    private var app: AppDelegate { NSApp.delegate as! AppDelegate }
    private var enabled: Bool?
    private var chromeError: String?

    override func viewDidLoad() {
        super.viewDidLoad()
        webView.navigationDelegate = self
        webView.configuration.userContentController.add(self, name: "controller")
        webView.loadFileURL(Bundle.main.url(forResource: "Main", withExtension: "html")!, allowingReadAccessTo: Bundle.main.resourceURL!)
        downloader.onChange = { [weak self] in self?.render() }
        // После обновления приложения путь к программе и прежняя папка расширения должны обновиться вместе с ним.
        if ChromeSetup.isConnected { try? ChromeSetup.connect() }
        // Расширение включают в Safari, поэтому состояние проверяем при каждом возвращении в окно.
        NotificationCenter.default.addObserver(self, selector: #selector(refresh), name: NSApplication.didBecomeActiveNotification, object: nil)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        refresh()
    }

    /// Страница держит сообщения для контроллера, и без этого окно осталось бы в памяти.
    func close() {
        webView.configuration.userContentController.removeAllScriptMessageHandlers()
    }

    @objc private func refresh() {
        SFSafariExtensionManager.getStateOfSafariExtension(withIdentifier: extensionBundleIdentifier) { state, _ in
            let enabled = state?.isEnabled
            DispatchQueue.main.async {
                self.enabled = enabled
                self.render()
            }
        }
    }

    private func render() {
        let current = Model.current?.id
        let models = Model.all.map { model -> [String: Any] in
            var item: [String: Any] = ["id": model.id, "size": model.size, "installed": model.isInstalled, "selected": model.id == current]
            item["resumable"] = downloader.resumable == model.id
            if downloader.model?.id == model.id {
                item["phase"] = downloader.phase == .checking ? "checking" : "loading"
                item["received"] = downloader.received
            }
            if let failure = downloader.failure, failure.id == model.id { item["error"] = failure.text }
            return item
        }
        let state: [String: Any] = [
            "enabled": enabled as Any? ?? NSNull(),
            // Safari и Chrome называют свои настройки на языке системы, поэтому инструкции зависят от него.
            "russian": Locale.preferredLanguages.first?.hasPrefix("ru") ?? false,
            "version": Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "",
            "app": [
                "login": LoginLaunch.isEnabled,
                "dock": app.hidesFromDock,
                "updates": app.checksForUpdates,
            ],
            "busy": downloader.isBusy,
            "memory": ProcessInfo.processInfo.physicalMemory,
            "models": models,
            "chrome": [
                "installed": ChromeSetup.isInstalled,
                "connected": ChromeSetup.isConnected,
                "folder": ChromeSetup.hasFolder,
                "error": chromeError as Any? ?? NSNull(),
            ],
        ]
        webView.callAsyncJavaScript("render(state)", arguments: ["state": state], in: nil, in: .page)
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: String] else { return }
        let model = Model.all.first { $0.id == body["model"] }
        switch body["action"] {
        case "check-updates":
            app.checkForUpdates(nil)
        case "toggle-login":
            LoginLaunch.toggle()
            render()
        case "toggle-dock":
            app.toggleDock()
            render()
        case "toggle-updates":
            app.toggleUpdates()
            render()
        case "open-preferences":
            SFSafariApplication.showPreferencesForExtension(withIdentifier: extensionBundleIdentifier) { _ in }
        case "height":
            guard let window = view.window, let height = Double(body["height"] ?? "").map({ CGFloat($0) }) else { return }
            // Заголовок окна остаётся на месте, растёт нижний край.
            let content = NSRect(x: 0, y: 0, width: view.frame.width, height: min(height, (window.screen?.visibleFrame.height ?? height) - 40))
            var frame = window.frameRect(forContentRect: content)
            frame.origin = NSPoint(x: window.frame.minX, y: window.frame.maxY - frame.height)
            window.setFrame(frame, display: true)
        case "chrome-connect":
            chromeError = (try? ChromeSetup.connect()) == nil ? "Не удалось подключить Chrome. Попробуйте ещё раз." : nil
            render()
            if chromeError == nil { ChromeSetup.openStore() }
        case "chrome-store":
            ChromeSetup.openStore()
        case "chrome-remove-folder":
            chromeError = (try? ChromeSetup.removeFolder()) == nil ? "Не удалось удалить папку. Попробуйте ещё раз." : nil
            render()
        case "chrome-disconnect":
            chromeError = (try? ChromeSetup.disconnect()) == nil ? "Не удалось отключить Chrome. Попробуйте ещё раз." : nil
            render()
        case "select":
            try? model?.select()
            render()
        case "download":
            if let model { downloader.start(model) }
        case "cancel":
            downloader.cancel()
        case "remove":
            if let model { confirmRemoval(of: model) }
        default:
            break
        }
    }

    private func confirmRemoval(of model: Model) {
        guard let window = view.window else { return }
        let alert = NSAlert()
        alert.messageText = model.id == "4b" ? "Удалить быструю модель?" : "Удалить точную модель?"
        alert.informativeText = "Освободится \(model.size.formatted(.byteCount(style: .file).locale(Locale(identifier: "ru")))). Модель можно скачать снова."
        alert.addButton(withTitle: "Удалить").hasDestructiveAction = true
        alert.addButton(withTitle: "Отмена")
        alert.beginSheetModal(for: window) { answer in
            guard answer == .alertFirstButtonReturn else { return }
            try? FileManager.default.removeItem(at: model.url)
            self.render()
        }
    }
}
