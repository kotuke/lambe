import FoundationModels
import SafariServices
import SwiftUI
import Translation

struct ContentView: View {
    private struct PageLanguage: Identifiable {
        let id: String
        let installed: Bool
        var name: String {
            let name = Locale(identifier: "ru").localizedString(forIdentifier: id) ?? id
            return name.prefix(1).uppercased() + name.dropFirst()
        }
    }

    private struct TrialFailure: Error {}

    private static let extensionID = "com.kotuke.lambe.Extension"

    static let downloader = Downloader()

    @Environment(\.scenePhase) private var scenePhase
    @State private var languages: [PageLanguage] = []
    @State private var download: TranslationSession.Configuration?
    @State private var problem: String?
    @State private var enabled: Bool?
    @State private var sample = "The borrow checker ensures that references never outlive the data they point to."
    @State private var result = ""
    @State private var translating = false
    @State private var chosen = Model.current?.id
    @State private var intelligent = AppleTranslator.usesIntelligence
    @State private var loading: (received: Int64, checking: Bool)?
    @State private var failure: String?
    @State private var deleting = false

    var body: some View {
        NavigationStack {
            Form {
                modelSection
                // Языки скачивает только обычная модель, Foundation Models знают их сразу.
                if chosen == nil, !intelligent { languageSection }
                safariSection
                trialSection
            }
            .navigationTitle("Ламбе")
        }
        .tint(Color(red: 0.12, green: 0.48, blue: 0.42))
        .onAppear {
            Self.downloader.onChange = showDownload
            Self.downloader.restore()
        }
        .task(id: scenePhase) {
            guard scenePhase == .active else { return }
            // Apple Intelligence могли включить или выключить в настройках.
            showDownload()
            await refresh()
        }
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
        Section {
            if SystemLanguageModel.default.isAvailable {
                option(Self.intelligentName, note: "Модель Apple Intelligence", isOn: chosen == nil && intelligent) { selectSystem(basic: false) }
            }
            option(Self.basicName, note: "Та же, что в приложении «Перевод»", isOn: chosen == nil && !intelligent) { selectSystem(basic: true) }
            if Model.isSupported {
                if let loading {
                    VStack(alignment: .leading, spacing: 8) {
                        title(Self.ownName, note: Self.ownNote)
                        if loading.checking {
                            HStack {
                                ProgressView()
                                Text("Проверяю файл").foregroundStyle(.secondary)
                            }
                        } else {
                            ProgressView(value: Double(loading.received), total: Double(Model.small.size)) { EmptyView() } currentValueLabel: {
                                Text("\(Self.gigabytes(loading.received)) из \(Self.gigabytes(Model.small.size)) ГБ").monospacedDigit()
                            }
                        }
                    }
                    if !loading.checking { Button("Отменить загрузку", role: .cancel) { Self.downloader.cancel() } }
                } else if Model.small.isInstalled {
                    option(Self.ownName, note: Self.ownNote, isOn: chosen == Model.small.id) {
                        try? Model.small.select()
                        showDownload()
                    }
                    Button("Удалить \(Self.ownName)", role: .destructive) { deleting = true }
                        .confirmationDialog("Удалить \(Self.ownName)?", isPresented: $deleting, titleVisibility: .visible) {
                            Button("Удалить", role: .destructive) {
                                Model.small.delete()
                                showDownload()
                            }
                        } message: {
                            Text("Освободится \(Self.gigabytes(Model.small.size)) ГБ. Переводить будет модель Apple.")
                        }
                } else {
                    Button { Self.downloader.start(.small) } label: {
                        Label {
                            title("Скачать \(Self.ownName), \(Self.gigabytes(Model.small.size)) ГБ", note: Self.ownNote, color: .accentColor)
                        } icon: {
                            Image(systemName: "arrow.down.circle")
                        }
                    }
                }
            }
        } header: {
            Text("Модель перевода")
        } footer: {
            VStack(alignment: .leading, spacing: 8) {
                if let failure { Text(failure).foregroundStyle(.red) }
                Text("\(chosen == nil ? modelNote : "Работает без интернета, языки скачивать не нужно.") Текст страниц не покидает устройство.")
                if Model.isSupported, !Model.small.isInstalled, loading == nil {
                    Text("\(Self.ownName) работает и без Apple Intelligence, переводит точнее, но медленнее.")
                }
            }
        }
    }

    private func title(_ name: String, note: String, color: Color = .primary) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(name).foregroundStyle(color)
            Text(note).font(.footnote).foregroundStyle(Color.secondary)
        }
    }

    private func option(_ name: String, note: String, isOn: Bool, choose: @escaping () -> Void) -> some View {
        Button(action: choose) {
            HStack {
                title(name, note: note)
                Spacer()
                if isOn { Image(systemName: "checkmark").fontWeight(.semibold) }
            }
        }
        .accessibilityAddTraits(isOn ? .isSelected : [])
    }

    private func showDownload() {
        let downloader = Self.downloader
        loading = downloader.isBusy ? (downloader.received, downloader.phase == .checking) : nil
        failure = downloader.failure?.text
        chosen = Model.current?.id
        intelligent = AppleTranslator.usesIntelligence
    }

    private func selectSystem(basic: Bool) {
        Model.selectSystem(basic: basic)
        showDownload()
        // Готовность языков у моделей Apple разная.
        Task { await refresh() }
    }

    private static let intelligentName = "Foundation Models"
    private static let basicName = "Обычная модель Apple"
    private static let ownName = "TranslateGemma 4B"
    private static let ownNote = "Бесплатная модель Google"

    private static func gigabytes(_ bytes: Int64) -> String {
        (Double(bytes) / 1e9).formatted(.number.precision(.fractionLength(1)).locale(Locale(identifier: "ru")))
    }

    private var modelName: String { chosen != nil ? Self.ownName : intelligent ? Self.intelligentName : Self.basicName }

    private var modelNote: String {
        switch SystemLanguageModel.default.availability {
        case .available where !intelligent: "Обычная модель самая быстрая, но ошибается чаще TranslateGemma. Ей нужны скачанные языки."
        case .available: "Для Foundation Models нужен включённый Apple Intelligence, скачивать языки не нужно."
        case .unavailable(.modelNotReady): "Для Foundation Models нужен Apple Intelligence, а он ещё скачивается. Пока переводит обычная модель, ей нужны скачанные языки."
        case .unavailable(.appleIntelligenceNotEnabled): "Для Foundation Models нужен включённый Apple Intelligence. Сейчас он выключен, поэтому переводит обычная модель, ей нужны скачанные языки."
        case .unavailable(.deviceNotEligible): "Для Foundation Models нужен Apple Intelligence, а это устройство его не поддерживает. Обычной модели нужны скачанные языки."
        default: "Для неё нужны скачанные языки."
        }
    }

    private var languageSection: some View {
        Section {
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
            Если настройки открылись на главной странице, перейдите в «Приложения → Safari → Расширения» (Apps → Safari → Extensions) и включите Ламбе.

            Затем откройте страницу в Safari, нажмите кнопку меню у адреса и выберите Ламбе. Повторное нажатие вернёт оригинал.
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
            case .installed: found.append(.init(id: code, installed: true))
            case .supported: found.append(.init(id: code, installed: false))
            default: break
            }
        }
        languages = found.sorted { $0.name < $1.name }
        enabled = try? await SFSafariExtensionManager.stateOfExtension(withIdentifier: Self.extensionID).isEnabled
    }

    private func translateSample() {
        translating = true
        Task {
            let start = ContinuousClock.now
            do {
                let page = Language.detect(sample)?.code ?? "en"
                let text: String
                if chosen == nil {
                    text = try await AppleTranslator.translate(sample, page: page)
                } else {
                    let reply = await Translator.handle(["action": "translate", "text": sample, "lang": page])
                    guard let answer = reply["text"] as? String else { throw TrialFailure() }
                    text = answer
                }
                let seconds = (ContinuousClock.now - start) / .seconds(1)
                result = "\(text)\n\(modelName), \(seconds.formatted(.number.precision(.fractionLength(1)).locale(Locale(identifier: "ru")))) с"
            } catch AppleTranslator.Failure.notInstalled {
                result = "Сначала скачайте язык этого текста."
            } catch AppleTranslator.Failure.unsupported {
                result = "Переводчик Apple не знает этот язык."
            } catch is TrialFailure {
                result = "Не удалось перевести. Попробуйте ещё раз."
            } catch {
                result = "Не удалось перевести: \(error.localizedDescription)"
            }
            translating = false
        }
    }
}

#Preview { ContentView() }
