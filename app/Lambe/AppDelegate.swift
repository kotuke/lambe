import Cocoa
import Sparkle

@main
class AppDelegate: NSObject, NSApplicationDelegate {
    /// Раз в сутки проверяет выпуски на GitHub. Адрес и открытый ключ — в Info.plist.
    private let updater = SPUStandardUpdaterController(startingUpdater: false, updaterDelegate: nil, userDriverDelegate: nil)

    func applicationDidFinishLaunching(_ notification: Notification) {
        updater.startUpdater()
    }

    @IBAction func checkForUpdates(_ sender: Any?) {
        updater.checkForUpdates(sender)
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        let window = sender.windows.first { $0.contentViewController is ViewController }
        guard let controller = window?.contentViewController as? ViewController, controller.downloader.isBusy else { return .terminateNow }
        let alert = NSAlert()
        alert.messageText = "Модель ещё скачивается"
        alert.informativeText = "Если закрыть Lambe, загрузку придётся начать заново."
        alert.addButton(withTitle: "Продолжить загрузку")
        alert.addButton(withTitle: "Закрыть")
        if alert.runModal() == .alertSecondButtonReturn { return .terminateNow }
        window?.makeKeyAndOrderFront(nil)
        return .terminateCancel
    }
}
