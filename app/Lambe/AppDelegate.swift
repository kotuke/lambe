import Cocoa
import Sparkle

@main
class AppDelegate: NSObject, NSApplicationDelegate, SPUUpdaterDelegate, SPUStandardUserDriverDelegate {
    /// Раз в сутки проверяет выпуски на GitHub. Адрес и открытый ключ — в Info.plist.
    private lazy var updater = SPUStandardUpdaterController(startingUpdater: false, updaterDelegate: self, userDriverDelegate: self)
    private lazy var statusMenu = StatusMenu(app: self)
    private var window: NSWindowController?

    func applicationWillFinishLaunching(_ notification: Notification) {
        if hidesFromDock || LoginLaunch.isCurrent { NSApp.setActivationPolicy(.accessory) }
        guard LoginLaunch.isCurrent else { return }
        let copies = NSRunningApplication.runningApplications(withBundleIdentifier: Bundle.main.bundleIdentifier!)
        if copies.contains(where: { $0 != .current }) { exit(0) }
        if !LoginLaunch.isWanted {
            LoginLaunch.cancel()
            exit(0)
        }
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        _ = statusMenu
        if !LoginLaunch.isCurrent { openWindow() }
        updater.startUpdater()
        LoginLaunch.apply()
    }

    // MARK: - Окно

    @objc func openWindow() {
        if window == nil {
            window = NSStoryboard(name: "Main", bundle: nil).instantiateController(withIdentifier: "Main") as? NSWindowController
            NotificationCenter.default.addObserver(self, selector: #selector(windowWillClose), name: NSWindow.willCloseNotification, object: window?.window)
        }
        showInDock()
        window?.showWindow(nil)
        NSApp.activate()
        if statusMenu.update != nil { updater.checkForUpdates(nil) }
    }

    /// Lambe остаётся в строке меню, поэтому страницу окна незачем держать в памяти. Исключение — идёт загрузка модели.
    @objc private func windowWillClose(_ notification: Notification) {
        guard let controller = window?.contentViewController as? ViewController, !controller.downloader.isBusy else { return }
        NotificationCenter.default.removeObserver(self, name: NSWindow.willCloseNotification, object: window?.window)
        controller.close()
        window = nil
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool {
        openWindow()
        return false
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        guard let controller = window?.contentViewController as? ViewController, controller.downloader.isBusy else { return .terminateNow }
        let alert = NSAlert()
        alert.messageText = "Модель ещё скачивается"
        alert.informativeText = "Если завершить Lambe, загрузку придётся начать заново."
        alert.addButton(withTitle: "Продолжить загрузку")
        alert.addButton(withTitle: "Завершить")
        NSApp.activate()
        if alert.runModal() == .alertSecondButtonReturn { return .terminateNow }
        window?.window?.makeKeyAndOrderFront(nil)
        return .terminateCancel
    }

    // MARK: - Настройки из меню

    private(set) var hidesFromDock: Bool {
        get { UserDefaults.standard.bool(forKey: "HideFromDock") }
        set { UserDefaults.standard.set(newValue, forKey: "HideFromDock") }
    }

    var checksForUpdates: Bool { updater.updater.automaticallyChecksForUpdates }

    @objc func toggleDock() {
        hidesFromDock.toggle()
        showInDock()
        // При смене режима система убирает окна программы назад.
        guard let window = window?.window, window.isVisible else { return }
        DispatchQueue.main.async {
            NSApp.activate()
            window.makeKeyAndOrderFront(nil)
        }
    }

    /// После входа в систему Lambe не занимает место в Dock, пока пользователь не откроет окно.
    private func showInDock() {
        NSApp.setActivationPolicy(hidesFromDock ? .accessory : .regular)
    }

    @objc func toggleLogin() { LoginLaunch.toggle() }

    @objc func toggleUpdates() { updater.updater.automaticallyChecksForUpdates.toggle() }

    @IBAction func checkForUpdates(_ sender: Any?) {
        updater.checkForUpdates(sender)
    }

    // MARK: - Обновление

    var supportsGentleScheduledUpdateReminders: Bool { true }

    /// Окно программы, запущенной системой, выходит вперёд и перехватывает ввод. Поэтому, пока пользователь
    /// занят другим, напоминаем о новой версии точкой на значке.
    func standardUserDriverShouldHandleShowingScheduledUpdate(_ update: SUAppcastItem, andInImmediateFocus immediateFocus: Bool) -> Bool { NSApp.isActive }

    func standardUserDriverWillHandleShowingUpdate(_ handleShowingUpdate: Bool, forUpdate update: SUAppcastItem, state: SPUUserUpdateState) {
        if !handleShowingUpdate { statusMenu.update = update.displayVersionString }
    }

    func standardUserDriverDidReceiveUserAttention(forUpdate update: SUAppcastItem) {
        statusMenu.update = nil
    }
}
