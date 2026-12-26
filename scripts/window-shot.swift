// Снимок окна Lambe для README и сайта: настоящая страница настроек с заданным состоянием.
// xcrun swift scripts/window-shot.swift "$PWD/app/Lambe/Resources/Base.lproj/Main.html" <файл.png> <light|dark> <версия> [JSON с изменениями состояния]
import AppKit
import WebKit
final class D: NSObject, WKNavigationDelegate, WKScriptMessageHandler {
    var windows: [NSWindow] = []
    var web: WKWebView!; var win: NSWindow!
    let out = CommandLine.arguments[2], look = CommandLine.arguments[3]
    func start() {
        let c = WKWebViewConfiguration(); c.userContentController.add(self, name: "controller")
        win = NSWindow(contentRect: NSRect(x: 200, y: 200, width: 460, height: 640), styleMask: [.titled, .closable], backing: .buffered, defer: false)
        win.title = "Lambe"; win.appearance = NSAppearance(named: look == "dark" ? .darkAqua : .aqua)
        web = WKWebView(frame: win.contentView!.bounds, configuration: c); web.autoresizingMask = [.width, .height]
        web.setValue(false, forKey: "drawsBackground"); web.navigationDelegate = self
        win.contentView!.addSubview(web)
        let page = URL(fileURLWithPath: CommandLine.arguments[1])
        web.loadFileURL(page, allowingReadAccessTo: page.deletingLastPathComponent().deletingLastPathComponent())
    }
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
        if let b = m.body as? [String: Any], b["action"] as? String == "height", let h = Double(b["height"] as! String) { win.setContentSize(NSSize(width: 460, height: h)) }
    }
    func webView(_ w: WKWebView, didFinish n: WKNavigation!) {
        var state: [String: Any] = ["enabled": true, "russian": true, "version": CommandLine.arguments[4],
            "app": ["login": true, "dock": false, "updates": true], "busy": false, "memory": 68719476736,
            "models": [["id": "4b", "size": 2489909760, "installed": true, "selected": false, "resumable": false], ["id": "12b", "size": 7300794112, "installed": true, "selected": true, "resumable": false]],
            "chrome": ["installed": true, "connected": true, "folder": false, "error": NSNull()]]
        if CommandLine.arguments.count > 5, let changes = try? JSONSerialization.jsonObject(with: Data(CommandLine.arguments[5].utf8)) as? [String: Any] {
            state.merge(changes) { $1 }
        }
        w.callAsyncJavaScript("render(state); await new Promise(r => setTimeout(r, 500)); fitWindow(); document.activeElement.blur()", arguments: ["state": state], in: nil, in: .page) { _ in
            self.win.makeKeyAndOrderFront(nil); NSApp.activate(ignoringOtherApps: true)
            DispatchQueue.main.asyncAfter(deadline: .now() + 1.2) {
                self.web.evaluateJavaScript("document.activeElement.blur()")
                let p = Process(); p.executableURL = URL(fileURLWithPath: "/usr/sbin/screencapture"); p.arguments = ["-x", "-o", "-l", "\(self.win.windowNumber)", self.out]
                try! p.run(); p.waitUntilExit(); NSApp.terminate(nil)
            }
        }
    }
}
let app = NSApplication.shared; app.setActivationPolicy(.accessory)
let d = D(); d.start(); app.run()
