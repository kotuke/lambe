import Foundation
import ServiceManagement

/// Запуск при входе в систему: значок Lambe появляется в строке меню, окно не открывается.
enum LoginLaunch {
    /// Имя осталось от 0.4.5, где система по расписанию запускала проверку обновлений.
    private static let agent = SMAppService.agent(plistName: "com.kotuke.lambe.updates.plist")
    private static let settings = UserDefaults.standard

    /// Lambe запустила система. С `--check-updates` её запускало расписание из 0.4.5.
    static let isCurrent = !Set(CommandLine.arguments).isDisjoint(with: ["--background", "--check-updates"])

    private(set) static var isWanted: Bool {
        get { settings.object(forKey: "LaunchAtLogin") as? Bool ?? true }
        set { settings.set(newValue, forKey: "LaunchAtLogin") }
    }

    /// Запуск могли запретить и в настройках системы.
    static var isEnabled: Bool { isWanted && agent.status == .enabled }

    static func toggle() {
        isWanted = !isEnabled
        apply()
        // Снять запрет можно только в настройках системы.
        if isWanted, agent.status == .requiresApproval { SMAppService.openSystemSettingsLoginItems() }
    }

    static func apply() {
        // Копия на образе диска или в папке сборки скоро исчезнет, её не регистрируем.
        guard Bundle.main.bundlePath.contains("/Applications/") else { return }
        if !isWanted {
            // Система завершила бы и саму Lambe, если запустила её. Тогда запуск отменит следующий вход.
            if !isCurrent, agent.status != .notRegistered { try? agent.unregister() }
        } else if agent.status == .notRegistered || agent.status == .notFound {
            register()
        } else if agent.status == .enabled, settings.integer(forKey: "LoginLaunchRevision") < revision, !isCurrent {
            // Система помнит прежнее содержимое файла, пока не зарегистрировать его заново.
            agent.unregister { _ in DispatchQueue.main.async { register() } }
        }
    }

    /// Увеличивайте, когда меняется com.kotuke.lambe.updates.plist.
    private static let revision = 2

    private static func register() {
        guard (try? agent.register()) != nil else { return }
        settings.set(revision, forKey: "LoginLaunchRevision")
    }

    /// Пользователь выключил запуск при входе, пока работала Lambe, запущенная системой.
    static func cancel() { try? agent.unregister() }
}
