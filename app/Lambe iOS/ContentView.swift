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

    private static let extensionID = "com.kotuke.lambe.Extension"

    static let downloader = Downloader()

    /// Цвет логотипа, а в тёмной теме светлее, чтобы шкалы и значки не терялись на чёрном.
    private static let tint = Color(uiColor: UIColor {
        $0.userInterfaceStyle == .dark ? UIColor(red: 0.27, green: 0.73, blue: 0.63, alpha: 1) : UIColor(red: 0.12, green: 0.48, blue: 0.42, alpha: 1)
    })

    @Environment(\.scenePhase) private var scenePhase
    @State private var languages: [PageLanguage] = []
    @State private var download: TranslationSession.Configuration?
    @State private var problem: String?
    @State private var enabled: Bool?
    @State private var chosen = Model.current?.id
    @State private var intelligent = AppleTranslator.usesIntelligence
    @State private var loading: (received: Int64, checking: Bool)?
    @State private var failure: String?
    @State private var deleting = false

    var body: some View {
        NavigationStack {
            Form {
                modelSections
                safariSection
                if Model.small.isInstalled { deleteSection }
            }
            .navigationTitle("Ламбе")
        }
        .tint(Self.tint)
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

    /// Каждая модель — отдельный раздел: так система сама рисует её карточкой.
    private var modelSections: some View {
        Group {
            if Model.isSupported {
                Section {
                    ownCard
                } header: {
                    Text("Модель перевода")
                } footer: {
                    if let failure { Text(failure).foregroundStyle(.red) }
                }
            }
            // На неподходящем iPhone включить Apple Intelligence нельзя, и карточка только мешала бы.
            if SystemLanguageModel.default.availability != .unavailable(.deviceNotEligible) {
                Section {
                    if SystemLanguageModel.default.isAvailable {
                        card(Self.intelligentName, note: "Модель Apple Intelligence", speed: 2, accuracy: 2, isOn: chosen == nil && intelligent) {
                            selectSystem(basic: false)
                        }
                    } else {
                        ModelCard(name: Self.intelligentName, note: SystemLanguageModel.default.availability == .unavailable(.modelNotReady)
                            ? "Apple Intelligence ещё скачивается" : "Нужен включённый Apple Intelligence",
                            speed: 2, accuracy: 2, isAvailable: false)
                    }
                } header: {
                    if !Model.isSupported { Text("Модель перевода") }
                }
            }
            Section {
                card(Self.basicName, note: "Та же, что в приложении «Перевод»", speed: 3, accuracy: 1, isOn: chosen == nil && !intelligent) {
                    selectSystem(basic: true)
                }
            } footer: {
                Text("Текст страниц не покидает iPhone.")
            }
        }
        .listSectionSpacing(.compact)
    }

    @ViewBuilder private var ownCard: some View {
        if let loading {
            VStack(alignment: .leading, spacing: 10) {
                HStack {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(Self.ownName).font(.headline)
                        Text(loading.checking ? "Проверяю файл" : "Скачано \(Self.gigabytes(loading.received)) из \(Self.gigabytes(Model.small.size)) ГБ")
                            .font(.subheadline).foregroundStyle(.secondary).monospacedDigit()
                    }
                    Spacer()
                    if loading.checking {
                        ProgressView()
                    } else {
                        Button("Отменить", role: .cancel) { Self.downloader.cancel() }
                            .buttonStyle(.bordered).buttonBorderShape(.capsule)
                    }
                }
                if !loading.checking { ProgressView(value: Double(loading.received), total: Double(Model.small.size)) }
            }
            .padding(.vertical, 4)
        } else if Model.small.isInstalled {
            card(Self.ownName, note: "Бесплатная модель Google", speed: 1, accuracy: 3, isOn: chosen == Model.small.id) {
                try? Model.small.select()
                showDownload()
            }
        } else {
            ModelCard(name: Self.ownName, note: "Модель Google, \(Self.gigabytes(Model.small.size)) ГБ", speed: 1, accuracy: 3) {
                Button("Скачать") { Self.downloader.start(.small) }
                    .buttonStyle(.bordered).buttonBorderShape(.capsule)
                    .accessibilityLabel("Скачать \(Self.ownName)")
            }
        }
    }

    private func card(_ name: String, note: String, speed: Int, accuracy: Int, isOn: Bool, choose: @escaping () -> Void) -> some View {
        Button(action: choose) { ModelCard(name: name, note: note, speed: speed, accuracy: accuracy, isOn: isOn) }
            .buttonStyle(.plain)
            .accessibilityAddTraits(isOn ? .isSelected : [])
    }

    private var deleteSection: some View {
        Section {
            Button("Удалить \(Self.ownName)", role: .destructive) { deleting = true }
                .confirmationDialog("Удалить \(Self.ownName)?", isPresented: $deleting, titleVisibility: .visible) {
                    Button("Удалить", role: .destructive) {
                        Model.small.delete()
                        showDownload()
                    }
                } message: {
                    Text("Освободится \(Self.gigabytes(Model.small.size)) ГБ. Переводить будет модель Apple.")
                }
        }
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

    private static func gigabytes(_ bytes: Int64) -> String {
        (Double(bytes) / 1e9).formatted(.number.precision(.fractionLength(1)).locale(Locale(identifier: "ru")))
    }

    private var modelName: String { chosen != nil ? Self.ownName : intelligent ? Self.intelligentName : Self.basicName }

    private var safariSection: some View {
        Section {
            Button {
                SFSafariSettings.openExtensionsSettings(forIdentifiers: [Self.extensionID]) { _ in }
            } label: {
                LabeledContent {
                    if let enabled { Text(enabled ? "Включено" : "Выключено") }
                } label: {
                    Label("Расширение Safari", systemImage: "safari")
                }
            }
            .tint(.primary)
            // Языки скачивает только обычная модель, Foundation Models знают их сразу.
            if chosen == nil, !intelligent {
                NavigationLink { languageList } label: {
                    LabeledContent {
                        Text(languages.count(where: \.installed), format: .number)
                    } label: {
                        Label("Скачанные языки", systemImage: "globe")
                    }
                }
            }
            NavigationLink { TrialView(modelName: modelName) } label: {
                Label("Проверить перевод", systemImage: "text.magnifyingglass")
            }
        } footer: {
            Text(enabled == false
                ? "Включите Ламбе в настройках расширений. Если открылась главная страница настроек, перейдите в «Приложения → Safari → Расширения» (Apps → Safari → Extensions)."
                : "Чтобы перевести страницу, нажмите в Safari кнопку меню у адреса и выберите Ламбе. Повторное нажатие вернёт оригинал.")
        }
    }

    private var languageList: some View {
        Form {
            Section("Скачаны") {
                ForEach(languages.filter(\.installed)) { Text($0.name) }
            }
            Section {
                ForEach(languages.filter { !$0.installed }) { language in
                    Button { start(language.id) } label: {
                        LabeledContent(language.name) { Image(systemName: "arrow.down.circle").foregroundStyle(.tint) }
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Скачать язык: \(language.name)")
                }
                .disabled(download != nil)
            } header: {
                Text("Можно скачать")
            } footer: {
                if let problem { Text(problem).foregroundStyle(.red) }
            }
        }
        .navigationTitle("Языки страниц")
        .navigationBarTitleDisplayMode(.inline)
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
}

#Preview { ContentView() }
