// Стенд: загружает расширение в WKWebView через WKWebExtensionController, нажимает
// кнопку и снимает страницу. Нативная часть — тот же Translator, что и в Safari.
import AppKit
import WebKit

@MainActor
final class Harness: NSObject, WKWebExtensionControllerDelegate, WKWebExtensionTab, WKWebExtensionWindow, WKNavigationDelegate {
    let controller = WKWebExtensionController(configuration: .nonPersistent())
    var context: WKWebExtensionContext!
    var webView: WKWebView!
    var window: NSWindow!
    var loaded: CheckedContinuation<Void, Never>?
    var requests = 0, tagged = 0, retries = 0
    var nativeTime = 0.0
    var texts: [String] = []

    func open(extensionAt path: String, page: URL) async throws {
        let webExtension = try await WKWebExtension(resourceBaseURL: URL(fileURLWithPath: path, isDirectory: true))
        for error in webExtension.errors { print("manifest:", error.localizedDescription) }
        context = WKWebExtensionContext(for: webExtension)
        for permission in webExtension.requestedPermissions { context.setPermissionStatus(.grantedExplicitly, for: permission) }
        for pattern in webExtension.allRequestedMatchPatterns { context.setPermissionStatus(.grantedExplicitly, for: pattern) }
        controller.delegate = self
        let configuration = WKWebViewConfiguration()
        configuration.webExtensionController = controller
        webView = WKWebView(frame: NSRect(x: 0, y: 0, width: 1200, height: 900), configuration: configuration)
        webView.navigationDelegate = self
        window = NSWindow(contentRect: webView.frame, styleMask: [.titled], backing: .buffered, defer: false)
        window.contentView = webView
        // Окно нужно WebKit для отрисовки, но не должно мешать на экране.
        window.alphaValue = 0
        window.ignoresMouseEvents = true
        window.orderBack(nil)
        try controller.load(context)
        controller.didOpenWindow(self)
        controller.didOpenTab(self)
        controller.didActivateTab(self)
        controller.didFocusWindow(self)
        do { try await context.loadBackgroundContent() } catch { print("background:", error.localizedDescription) }
        await withCheckedContinuation { loaded = $0; webView.load(URLRequest(url: page)) }
        try await Task.sleep(for: .seconds(1))
    }

    func go(to page: URL) async {
        await withCheckedContinuation { loaded = $0; webView.load(URLRequest(url: page)) }
        try? await Task.sleep(for: .seconds(1))
    }

    func press() { context.performAction(for: self) }

    /// Картинка кнопки в том виде, в каком её получает браузер.
    func icon() -> Data? { context.action(for: self)?.icon(for: CGSize(width: 96, height: 96))?.tiffRepresentation }

    func printErrors() { for error in context.errors { print("расширение:", error.localizedDescription) } }

    /// Настоящее нажатие мыши: кнопка подсказки закрыта от скриптов страницы.
    func click(x: Double, y: Double) {
        for type in [NSEvent.EventType.leftMouseDown, .leftMouseUp] {
            let event = NSEvent.mouseEvent(with: type, location: NSPoint(x: x, y: webView.bounds.height - y), modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber, context: nil, eventNumber: 0, clickCount: 1, pressure: 1)!
            type == .leftMouseDown ? webView.mouseDown(with: event) : webView.mouseUp(with: event)
        }
    }

    /// Выделяет `text` внутри элемента и открывает подсказку.
    /// Возвращает середину кнопки закрытия.
    @discardableResult
    func explain(_ text: String, in selector: String, snapshot path: String) async -> (x: Double, y: Double)? {
        let point = await js("""
        const root = document.querySelector('\(selector)');
        root.scrollIntoView({ block: 'center' });
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        for (let node; (node = walker.nextNode());) {
          const at = node.nodeValue.indexOf('\(text)');
          if (at < 0) continue;
          const range = document.createRange();
          range.setStart(node, at); range.setEnd(node, at + '\(text)'.length);
          getSelection().removeAllRanges(); getSelection().addRange(range);
          document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, composed: true }));
          const rects = range.getClientRects(), last = rects[rects.length - 1];
          return [last.right + 20, last.bottom + 24, last.left + 340 - 16 + 6 - 12, last.bottom + 8 + 14 - 2 + 12];
        }
        return null;
        """) as? [Double]
        guard let point else { print("текст не найден:", text); return nil }
        try? await Task.sleep(for: .milliseconds(400))
        await snapshot(path + "-button.png")
        click(x: point[0], y: point[1])
        try? await Task.sleep(for: .seconds(1))
        await settle()
        await snapshot(path + "-card.png")
        return (point[2], point[3])
    }

    func js(_ code: String) async -> Any? {
        do { return try await webView.callAsyncJavaScript(code, contentWorld: .page) } catch { print("js:", error); return nil }
    }

    /// Ждёт, пока модель не замолчит на две секунды.
    func settle(limit: Double = 180) async {
        let start = Date()
        var last = -1, quiet = 0
        while Date().timeIntervalSince(start) < limit, quiet < 4 {
            try? await Task.sleep(for: .milliseconds(500))
            quiet = (last == requests && active == 0) ? quiet + 1 : 0
            last = requests
        }
    }
    var active = 0

    func snapshot(_ path: String) async {
        guard let image = try? await webView.takeSnapshot(configuration: nil),
              let tiff = image.tiffRepresentation, let bitmap = NSBitmapImageRep(data: tiff),
              let png = bitmap.representation(using: .png, properties: [:]) else { return print("снимок не удался") }
        try? png.write(to: URL(fileURLWithPath: path))
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { loaded?.resume(); loaded = nil }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError error: Error) { print("load:", error); loaded?.resume(); loaded = nil }

    func webExtensionController(_ c: WKWebExtensionController, openWindowsFor e: WKWebExtensionContext) -> [any WKWebExtensionWindow] { [self] }
    func webExtensionController(_ c: WKWebExtensionController, focusedWindowFor e: WKWebExtensionContext) -> (any WKWebExtensionWindow)? { self }
    func webExtensionController(_ c: WKWebExtensionController, sendMessage message: Any, toApplicationWithIdentifier id: String?, for e: WKWebExtensionContext, replyHandler: @escaping (Any?, (any Error)?) -> Void) {
        let message = message as? [String: Any] ?? [:]
        requests += 1; active += 1
        if message["action"] as? String == "translate" { texts.append(message["text"] as? String ?? "") }
        if message["retry"] as? Bool == true { retries += 1 }
        else if (message["text"] as? String)?.contains("</t") == true { tagged += 1 }
        let start = Date()
        Task { @MainActor in
            let reply = await Translator.handle(message)
            active -= 1
            if let error = reply["error"] { print("ошибка модели:", error, reply["detail"] ?? "", (message["text"] as? String ?? "").prefix(300)) }
            nativeTime += Date().timeIntervalSince(start)
            if ProcessInfo.processInfo.environment["VERBOSE"] != nil {
                print(message["retry"] as? Bool == true ? "⇒" : "→", message["text"] as? String ?? "", "\n←", reply["text"] ?? reply)
            }
            replyHandler(reply, nil)
        }
    }

    func webExtensionController(_ c: WKWebExtensionController, didUpdate action: WKWebExtension.Action, forExtensionContext e: WKWebExtensionContext) {
        if ProcessInfo.processInfo.environment["VERBOSE"] != nil { print("значок:", action.badgeText) }
    }

    func window(for c: WKWebExtensionContext) -> (any WKWebExtensionWindow)? { self }
    func webView(for c: WKWebExtensionContext) -> WKWebView? { webView }
    func url(for c: WKWebExtensionContext) -> URL? { webView.url }
    func isSelected(for c: WKWebExtensionContext) -> Bool { true }
    func shouldGrantPermissionsOnUserGesture(for c: WKWebExtensionContext) -> Bool { true }
    func tabs(for c: WKWebExtensionContext) -> [any WKWebExtensionTab] { [self] }
    func activeTab(for c: WKWebExtensionContext) -> (any WKWebExtensionTab)? { self }
}
