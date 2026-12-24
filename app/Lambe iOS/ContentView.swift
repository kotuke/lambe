import FoundationModels
import SafariServices
import SwiftUI
import Translation

struct ContentView: View {
    private struct PageLanguage: Identifiable {
        let id: String
        /// nil — язык не скачан.
        let engine: AppleTranslator.Engine?
        var installed: Bool { engine != nil }
        var name: String {
            let name = Locale(identifier: "ru").localizedString(forIdentifier: id) ?? id
            return name.prefix(1).uppercased() + name.dropFirst()
        }
    }

    private static let extensionID = "com.kotuke.lambe.Extension"

    @Environment(\.scenePhase) private var scenePhase
    /// nil — ещё не проверяли.
    @State private var checked: [PageLanguage]?
    @State private var download: TranslationSession.Configuration?
    @State private var problem: String?
    @State private var enabled: Bool?
    @State private var sample = "The borrow checker ensures that references never outlive the data they point to."
    @State private var result = ""
    @State private var translating = false

    private var languages: [PageLanguage] { checked ?? [] }

    var body: some View {
        NavigationStack {
            Form {
                modelSection
                languageSection
                safariSection
                trialSection
            }
            .navigationTitle("Lambe")
        }
        .tint(Color(red: 0.12, green: 0.48, blue: 0.42))
        .task(id: scenePhase) { if scenePhase == .active { await refresh() } }
        // Скачать язык можно только отсюда: расширению система не даёт показать запрос.
        .translationTask(download) { session in
            do {
                try await session.prepareTranslation()
            } catch is CancellationError {
            } catch {
                problem = "Не удалось скачать язык. Проверьте сеть и попробуйте ещё раз."
            }
            download = nil
            await refresh()
        }
    }

    private var modelSection: some View {
        let ready = languages.filter(\.installed)
        let better = ready.filter { $0.engine == .intelligence }
        return Section {
            if checked == nil {
                Text("Проверяю…").foregroundStyle(.secondary)
            } else if better.isEmpty {
                Label(ready.isEmpty ? "Не готова" : "Обычная", systemImage: ready.isEmpty ? "circle.dashed" : "exclamationmark.triangle.fill")
            } else {
                Label("Apple Intelligence", systemImage: "checkmark.circle.fill")
                if better.count < ready.count {
                    LabeledContent("Обычная", value: ready.filter { $0.engine == .standard }.map(\.name).formatted(.list(type: .and).locale(Locale(identifier: "ru"))))
                }
            }
        } header: {
            Text("Модель перевода")
        } footer: {
            Text(checked == nil ? "" : better.isEmpty ? advice : "Переводит на этом устройстве, текст страниц никуда не отправляется.")
        }
    }

    /// Почему переводит обычная модель и что с этим сделать.
    private var advice: String {
        switch SystemLanguageModel.default.availability {
        case .unavailable(.modelNotReady):
            "Apple Intelligence ещё скачивается. Когда загрузка закончится, Lambe перейдёт на неё сама."
        case .unavailable(.appleIntelligenceNotEnabled):
            "Для Apple Intelligence включите её в настройках iPhone или iPad. Пока переводит обычная модель, для неё нужны скачанные языки."
        case .unavailable(.deviceNotEligible):
            "Это устройство не поддерживает Apple Intelligence. Переводит обычная модель, для неё нужны скачанные языки."
        default:
            "Для обычной модели нужны скачанные языки."
        }
    }

    private var languageSection: some View {
        Section {
            // С Apple Intelligence готовы сразу все языки: длинный список прячем.
            DisclosureGroup("Готово языков: \(languages.count(where: \.installed))") {
                ForEach(languages.filter(\.installed)) { Text($0.name) }
            }
            if languages.contains(where: { !$0.installed }) {
                Menu {
                    ForEach(languages.filter { !$0.installed }) { language in
                        Button(language.name) { start(language.id) }
                    }
                } label: {
                    Label("Скачать язык", systemImage: "arrow.down.circle")
                }
                .disabled(download != nil)
            }
        } header: {
            Text("Языки страниц")
        } footer: {
            if let problem { Text(problem) }
        }
    }

    private var safariSection: some View {
        Section {
            if let enabled {
                Label(enabled ? "Расширение включено" : "Расширение выключено",
                      systemImage: enabled ? "checkmark.circle.fill" : "circle")
            }
            Button("Открыть настройки расширений") {
                SFSafariSettings.openExtensionsSettings(forIdentifiers: [Self.extensionID]) { _ in }
            }
        } header: {
            Text("Safari")
        } footer: {
            Text("""
            Если настройки открылись на главной странице, перейдите в «Приложения → Safari → Расширения» (Apps → Safari → Extensions) и включите Lambe.

            Затем откройте страницу в Safari, нажмите кнопку меню у адреса и выберите Lambe. Повторное нажатие вернёт оригинал.
            """)
        }
    }

    private var trialSection: some View {
        Section("Проверка перевода") {
            TextField("Текст", text: $sample, axis: .vertical)
            Button(translating ? "Перевожу" : "Перевести", action: translateSample)
                .disabled(translating || sample.isEmpty)
            if !result.isEmpty { Text(result).textSelection(.enabled) }
        }
    }

    private func start(_ id: String) {
        problem = nil
        download = .init(source: .init(identifier: id), target: .init(identifier: Language.target),
                         preferredStrategy: AppleTranslator.strategy)
    }

    private func refresh() async {
        let available = await LanguageAvailability(preferredStrategy: AppleTranslator.strategy).supportedLanguages
        // Региональные варианты переводит одна и та же модель, но у китайского различается письменность.
        var codes = Set(available.map { language in
            let code = language.languageCode?.identifier ?? language.minimalIdentifier
            return code == "zh" ? "zh-\(language.script?.identifier ?? "Hans")" : code
        })
        codes.remove(Language.target)
        #if targetEnvironment(simulator)
        codes.insert("en")
        #endif
        var found: [PageLanguage] = []
        for code in codes {
            switch await AppleTranslator.status(code) {
            case .installed: found.append(.init(id: code, engine: await AppleTranslator.engine(for: code)))
            case .supported: found.append(.init(id: code, engine: nil))
            default: break
            }
        }
        checked = found.sorted { $0.name < $1.name }
        enabled = try? await SFSafariExtensionManager.stateOfExtension(withIdentifier: Self.extensionID).isEnabled
    }

    private func translateSample() {
        translating = true
        Task {
            let start = ContinuousClock.now
            do {
                let code = Language.detect(sample)?.code ?? "en"
                let text = try await AppleTranslator.translate(sample, page: code)
                let seconds = (ContinuousClock.now - start) / .seconds(1)
                let engine = await AppleTranslator.engine(for: code) == .intelligence ? "Apple Intelligence" : "обычная модель"
                result = "\(text)\n\(engine), \(seconds.formatted(.number.precision(.fractionLength(1)).locale(Locale(identifier: "ru")))) с"
            } catch AppleTranslator.Failure.notInstalled {
                result = "Сначала скачайте язык этого текста."
            } catch AppleTranslator.Failure.unsupported {
                result = "Переводчик Apple не знает этот язык."
            } catch {
                result = "Не удалось перевести: \(error.localizedDescription)"
            }
            translating = false
        }
    }
}

#Preview { ContentView() }
