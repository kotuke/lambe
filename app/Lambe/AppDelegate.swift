import Cocoa
import ServiceManagement
import Sparkle

@main
class AppDelegate: NSObject, NSApplicationDelegate, SPUUpdaterDelegate, SPUStandardUserDriverDelegate {
    /// Раз в сутки проверяет выпуски на GitHub. Адрес и открытый ключ — в Info.plist.
    private lazy var updater = SPUStandardUpdaterController(startingUpdater: false, updaterDelegate: self, userDriverDelegate: self)
    private var window: NSWindowController?
    /// Lambe запустила сама система, чтобы проверить обновления: окна и значка в Dock нет.
    private var isBackground = CommandLine.arguments.contains("--check-updates")
    /// В фоне нашлась новая версия, но пользователь её ещё не видел.
    private var foundUpdate = false

    func applicationWillFinishLaunching(_ notification: Notification) {
        guard isBackground else { return }
        NSApp.setActivationPolicy(.accessory)
        // Открытая Lambe проверяет обновления сама.
        let copies = NSRunningApplication.runningApplications(withBundleIdentifier: Bundle.main.bundleIdentifier!)
        if copies.contains(where: { $0 != .current }) { exit(0) }
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        guard isBackground else {
            showWindow()
            updater.startUpdater()
            updateBackgroundCheck()
            return
        }
        let last = updater.updater.lastUpdateCheckDate ?? .distantPast
        guard updater.updater.automaticallyChecksForUpdates, -last.timeIntervalSinceNow >= updater.updater.updateCheckInterval else { return NSApp.terminate(nil) }
        updater.startUpdater()
    }

    /// Расписание фоновой проверки.
    private let agent = SMAppService.agent(plistName: "com.kotuke.lambe.updates.plist")

    /// Переключатель в окне. Кнопка «Проверить обновления» работает и без него.
    var checksForUpdates: Bool {
        get { updater.updater.automaticallyChecksForUpdates }
        set {
            updater.updater.automaticallyChecksForUpdates = newValue
            updateBackgroundCheck()
            // Проверку в фоне выключили в настройках системы: включить её снова можно только там.
            if newValue, agent.status == .requiresApproval { SMAppService.openSystemSettingsLoginItems() }
        }
    }

    private func updateBackgroundCheck() {
        // Копия на образе диска или в папке сборки скоро исчезнет, её не регистрируем.
        guard Bundle.main.bundlePath.contains("/Applications/") else { return }
        if checksForUpdates {
            if agent.status == .notRegistered || agent.status == .notFound { try? agent.register() }
        } else if agent.status != .notRegistered, !CommandLine.arguments.contains("--check-updates") {
            // Lambe, которую запустила система, при этом закрылась бы. Тогда расписание уберёт следующий запуск.
            try? agent.unregister()
        }
    }

    private func showWindow() {
        window = window ?? NSStoryboard(name: "Main", bundle: nil).instantiateController(withIdentifier: "Main") as? NSWindowController
        window?.showWindow(nil)
    }

    /// Пользователь открыл Lambe, пока она проверяла обновления в фоне.
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool {
        guard isBackground else { return true }
        leaveBackground()
        return false
    }

    func applicationDidBecomeActive(_ notification: Notification) {
        if isBackground, foundUpdate { leaveBackground() }
    }

    private func leaveBackground() {
        isBackground = false
        NSApp.setActivationPolicy(.regular)
        NSApp.dockTile.badgeLabel = nil
        showWindow()
        NSApp.activate()
        if foundUpdate { updater.checkForUpdates(nil) }
    }

    @IBAction func checkForUpdates(_ sender: Any?) {
        updater.checkForUpdates(sender)
    }

    // MARK: - Обновление в фоне

    var supportsGentleScheduledUpdateReminders: Bool { true }

    /// Любое окно программы, запущенной системой, выходит вперёд и перехватывает ввод. Поэтому в фоне окно
    /// обновления не показываем, а напоминаем о нём значком в Dock.
    func standardUserDriverShouldHandleShowingScheduledUpdate(_ update: SUAppcastItem, andInImmediateFocus immediateFocus: Bool) -> Bool { !isBackground }

    func standardUserDriverWillHandleShowingUpdate(_ handleShowingUpdate: Bool, forUpdate update: SUAppcastItem, state: SPUUserUpdateState) {
        guard isBackground, !handleShowingUpdate else { return }
        foundUpdate = true
        NSApp.setActivationPolicy(.regular)
        NSApp.dockTile.badgeLabel = "1"
        NSApp.requestUserAttention(.informationalRequest)
    }

    func updater(_ updater: SPUUpdater, didFinishUpdateCycleFor updateCheck: SPUUpdateCheck, error: (any Error)?) {
        if isBackground { NSApp.terminate(nil) }
    }

    // MARK: - Завершение

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { !isBackground }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        guard let controller = window?.contentViewController as? ViewController, controller.downloader.isBusy else { return .terminateNow }
        let alert = NSAlert()
        alert.messageText = "Модель ещё скачивается"
        alert.informativeText = "Если закрыть Lambe, загрузку придётся начать заново."
        alert.addButton(withTitle: "Продолжить загрузку")
        alert.addButton(withTitle: "Закрыть")
        if alert.runModal() == .alertSecondButtonReturn { return .terminateNow }
        window?.window?.makeKeyAndOrderFront(nil)
        return .terminateCancel
    }
}
