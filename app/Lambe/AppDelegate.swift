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
            registerBackgroundCheck()
            return
        }
        let last = updater.updater.lastUpdateCheckDate ?? .distantPast
        guard updater.updater.automaticallyChecksForUpdates, -last.timeIntervalSinceNow >= updater.updater.updateCheckInterval else { return NSApp.terminate(nil) }
        // Первые три секунды после запуска Sparkle выводит окно вперёд, а мешать работе нельзя.
        DispatchQueue.main.asyncAfter(deadline: .now() + 4) { self.updater.startUpdater() }
    }

    /// Расписание — в com.kotuke.lambe.updates.plist. Если пользователь выключил проверку в настройках системы, не включаем её снова.
    private func registerBackgroundCheck() {
        // Копия на образе диска или в папке сборки скоро исчезнет, её не регистрируем.
        guard Bundle.main.bundlePath.contains("/Applications/") else { return }
        let agent = SMAppService.agent(plistName: "com.kotuke.lambe.updates.plist")
        if agent.status == .notRegistered || agent.status == .notFound { try? agent.register() }
    }

    private func showWindow() {
        window = window ?? NSStoryboard(name: "Main", bundle: nil).instantiateController(withIdentifier: "Main") as? NSWindowController
        window?.showWindow(nil)
    }

    /// Пользователь открыл Lambe, пока она проверяла обновления в фоне.
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool {
        guard isBackground else { return true }
        isBackground = false
        NSApp.setActivationPolicy(.regular)
        showWindow()
        NSApp.activate()
        return false
    }

    @IBAction func checkForUpdates(_ sender: Any?) {
        updater.checkForUpdates(sender)
    }

    // MARK: - Обновление в фоне

    var supportsGentleScheduledUpdateReminders: Bool { true }

    /// Окно обновления открывается позади других, поэтому о нём напоминает значок в Dock.
    func standardUserDriverWillHandleShowingUpdate(_ handleShowingUpdate: Bool, forUpdate update: SUAppcastItem, state: SPUUserUpdateState) {
        guard isBackground else { return }
        NSApp.setActivationPolicy(.regular)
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
