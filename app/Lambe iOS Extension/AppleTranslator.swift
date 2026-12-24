import Foundation
import FoundationModels
import Translation

/// Переводит системной моделью Apple, пока в приложении не выбрана TranslateGemma. Скачивать для неё ничего не нужно,
/// и память расширения она не занимает. Сообщения те же, что у Translator.
nonisolated enum AppleTranslator {
    /// highFidelity — Foundation Models, а без Apple Intelligence система берёт обычную модель.
    /// lowLatency — всегда обычная: она быстрее в несколько раз, но ошибается чаще TranslateGemma.
    static var strategy: TranslationSession.Strategy { Model.prefersBasic ? .lowLatency : .highFidelity }

    enum Failure: Error { case notInstalled, unsupported }

    static func handle(_ message: [String: Any]) async -> [String: Any] {
        let text = message["text"] as? String ?? ""
        do {
            switch message["action"] as? String {
            case "detect":
                let code = Language.detect(text)?.code ?? ""
                // О нескачанном языке говорим сразу, до первой фразы.
                if !code.isEmpty, code != Language.target { try await check(code) }
                // По имени модели расширение отличает свежие переводы от сделанных другой моделью.
                return ["lang": code, "model": usesIntelligence ? "apple" : "apple-basic"]
            case "translate":
                let page = message["lang"] as? String ?? "en"
                return ["text": try await translate(text, page: page, retry: message["retry"] as? Bool ?? false)]
            default:
                return ["error": "other", "detail": "Неизвестное действие"]
            }
        } catch Failure.notInstalled {
            return ["error": "language"]
        } catch Failure.unsupported {
            return ["error": "unsupported"]
        } catch {
            return ["error": "other", "detail": String(describing: error)]
        }
    }

    static func status(_ code: String) async -> LanguageAvailability.Status {
        #if targetEnvironment(simulator)
        // Система здесь отвечает «не поддерживается», а окну и расширению нужны оба состояния.
        code == "en" ? .installed : .supported
        #else
        await LanguageAvailability(preferredStrategy: strategy)
            .status(from: .init(identifier: code), to: .init(identifier: Language.target))
        #endif
    }

    /// Переводят ли Foundation Models. Прямо система модель не называет, поэтому судим по документации:
    /// highFidelity берёт модель Apple Intelligence, а без него — обычную модель. Статусу скачанных языков верить нельзя:
    /// на iPhone обычная модель переводила и с языком, который числился нескачанным.
    static var usesIntelligence: Bool { !Model.prefersBasic && SystemLanguageModel.default.isAvailable }

    private static func check(_ code: String) async throws {
        switch await status(code) {
        case .installed: return
        case .supported: throw Failure.notInstalled
        default: throw Failure.unsupported
        }
    }

    static func translate(_ text: String, page: String, retry: Bool = false) async throws -> String {
        let source = Language.source(of: text, page: page)
        if source == Language.target { return text }
        do {
            try await check(source)
        } catch where source != page {
            // Цитата на другом языке остаётся как есть и не останавливает страницу.
            return text
        }
        // Метки вида [1] модель Apple сохраняет заметно чаще, чем <t1>, поэтому начинаем с них.
        let input = retry ? text : Language.numberTags(text)
        let answer = try await Sessions.shared.translate(input, from: source)
        if retry { return answer }
        // После открывающей метки модель бывает ставит лишний пробел: он попал бы внутрь ссылки.
        return Language.restoreTags(answer.replacing(#/(\s\[\d+\])\s+/#) { $0.output.1 })
    }

    /// Сессии живут, пока система держит процесс расширения.
    private actor Sessions {
        static let shared = Sessions()
        private var sessions: [String: TranslationSession] = [:]

        func translate(_ text: String, from source: String) async throws -> String {
            #if targetEnvironment(simulator)
            // Переводчик Apple в симуляторе не работает. Подмена показывает, что страница обрабатывается.
            try await Task.sleep(for: .milliseconds(150))
            return AppleTranslator.imitate(text)
            #else
            let strategy = strategy
            let key = "\(source) \(strategy)"
            let session = sessions[key] ?? TranslationSession(
                installedSource: .init(identifier: source), target: .init(identifier: Language.target), preferredStrategy: strategy)
            sessions[key] = session
            do {
                return try await session.translate(text).targetText
            } catch {
                // Язык могли удалить, пока сессия жила: следующая попытка начнёт заново.
                sessions[key] = nil
                throw error
            }
            #endif
        }
    }

    #if targetEnvironment(simulator)
    static func imitate(_ text: String) -> String {
        text.replacing(#/<\/?t\d+>|[A-Za-z]+/#) { match in
            match.output.first == "<" ? String(match.output)
                : String(match.output).applyingTransform(.latinToCyrillic, reverse: false) ?? String(match.output)
        }
    }
    #endif
}
