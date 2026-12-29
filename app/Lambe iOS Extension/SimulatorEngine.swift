#if targetEnvironment(simulator)
import Foundation

/// В выпуске llama.cpp нет сборки для симулятора, поэтому модель здесь заменяет подмена.
/// Engine.swift и llama.framework исключает настройка EXCLUDED_SOURCE_FILE_NAMES.
nonisolated final class Engine: Sendable {
    static let shared = Engine()

    enum Failure: Error { case missing, broken, tooLong }

    func withRequest<T>(_ body: () async -> T) async -> T { await body() }

    func generate(head: String, text: String, urgent: Bool = false) async throws -> String {
        try await Task.sleep(for: .milliseconds(300))
        return AppleTranslator.imitate(text)
    }
}
#endif
