import Cocoa

/// Значок Lambe в строке меню. Настройки самого приложения собраны в его меню, чтобы не занимать место в окне.
final class StatusMenu: NSObject, NSMenuDelegate {
    private let app: AppDelegate
    private let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)

    /// Новая версия, о которой пользователь ещё не знает. О ней напоминает точка на значке.
    var update: String? { didSet { showIcon() } }

    init(app: AppDelegate) {
        self.app = app
        super.init()
        let menu = NSMenu()
        menu.delegate = self
        item.menu = menu
        showIcon()
    }

    private func showIcon() {
        let icon = NSImage(resource: .menuBar)
        item.button?.image = update == nil ? icon : Self.withDot(icon)
        item.button?.setAccessibilityLabel(update == nil ? "Lambe" : "Lambe, есть новая версия")
        item.button?.toolTip = update.map { "Доступна Lambe \($0)" }
    }

    private static func withDot(_ icon: NSImage) -> NSImage {
        let image = NSImage(size: icon.size, flipped: false) { bounds in
            icon.draw(in: bounds)
            let dot = NSRect(x: bounds.maxX - 6, y: 0, width: 6, height: 6)
            // Просвет вокруг точки отделяет её от буквы.
            NSGraphicsContext.current?.compositingOperation = .clear
            NSBezierPath(ovalIn: dot.insetBy(dx: -1.5, dy: -1.5)).fill()
            NSGraphicsContext.current?.compositingOperation = .sourceOver
            NSBezierPath(ovalIn: dot).fill()
            return true
        }
        image.isTemplate = true
        return image
    }

    func menuNeedsUpdate(_ menu: NSMenu) {
        func add(_ title: String, _ action: Selector, on: Bool = false) {
            let item = menu.addItem(withTitle: title, action: action, keyEquivalent: "")
            item.target = app
            item.state = on ? .on : .off
        }
        menu.removeAllItems()
        add("Настройки…", #selector(AppDelegate.openWindow))
        menu.addItem(.separator())
        add(update.map { "Обновить до \($0)…" } ?? "Проверить обновления…", #selector(AppDelegate.checkForUpdates))
        add("Проверять автоматически", #selector(AppDelegate.toggleUpdates), on: app.checksForUpdates)
        menu.addItem(.separator())
        add("Запускать при входе", #selector(AppDelegate.toggleLogin), on: LoginLaunch.isEnabled)
        add("Скрывать из Dock", #selector(AppDelegate.toggleDock), on: app.hidesFromDock)
        menu.addItem(.separator())
        menu.addItem(withTitle: "Завершить Lambe", action: #selector(NSApplication.terminate), keyEquivalent: "")
    }
}
