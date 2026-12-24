import SwiftUI

/// Переводит пробный текст выбранной моделью и показывает, сколько это заняло.
struct TrialView: View {
    private struct TrialFailure: Error {}

    @State private var sample = "The borrow checker ensures that references never outlive the data they point to."
    @State private var result = ""
    @State private var detail = ""
    @State private var translating = false
    @FocusState private var editing: Bool

    let modelName: String

    var body: some View {
        Form {
            Section("Текст") {
                TextField("Текст на другом языке", text: $sample, axis: .vertical).focused($editing)
            }
            if !result.isEmpty {
                Section {
                    Text(result).textSelection(.enabled)
                } header: {
                    Text("Перевод")
                } footer: {
                    Text(detail)
                }
            }
        }
        .navigationTitle("Проверка перевода")
        .navigationBarTitleDisplayMode(.inline)
        .safeAreaBar(edge: .bottom) {
            Button(action: translate) {
                Text(translating ? "Перевожу" : "Перевести").frame(maxWidth: .infinity)
            }
            .buttonStyle(.glassProminent)
            .controlSize(.large)
            .disabled(translating || sample.isEmpty)
            .padding()
        }
    }

    private func translate() {
        editing = false
        translating = true
        Task {
            let start = ContinuousClock.now
            detail = ""
            do {
                let page = Language.detect(sample)?.code ?? "en"
                if Model.current == nil {
                    result = try await AppleTranslator.translate(sample, page: page)
                } else {
                    let reply = await Translator.handle(["action": "translate", "text": sample, "lang": page])
                    guard let answer = reply["text"] as? String else { throw TrialFailure() }
                    result = answer
                }
                let seconds = (ContinuousClock.now - start) / .seconds(1)
                detail = "\(modelName), \(seconds.formatted(.number.precision(.fractionLength(1)).locale(Locale(identifier: "ru")))) с"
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
