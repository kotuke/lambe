import Foundation
import NaturalLanguage

/// Определение языка и метки вложенных элементов. Не зависит от модели: общее для Mac и iOS.
nonisolated enum Language {
    static let target = "ru"

    static func detect(_ text: String) -> (code: String, confidence: Double)? {
        let recognizer = NLLanguageRecognizer()
        recognizer.processString(text)
        guard let best = recognizer.languageHypotheses(withMaximum: 1).first else { return nil }
        return (best.key.rawValue, best.value)
    }

    /// На коротких строках определение языка ошибается, поэтому для них берём язык страницы.
    static func source(of text: String, page: String) -> String {
        let plain = text.replacingOccurrences(of: "</?t\\d+>", with: "", options: .regularExpression)
        if plain.count >= 40, let found = detect(plain), found.confidence > 0.8 { return found.code }
        let cyrillicPages: Set = ["uk", "be", "bg", "sr", "mk", "kk", "ky", "mn", "tg"]
        let letters = plain.unicodeScalars.filter(\.properties.isAlphabetic)
        let cyrillic = letters.filter { (0x0400...0x04FF).contains($0.value) }
        if !cyrillicPages.contains(page), !letters.isEmpty, cyrillic.count * 2 > letters.count { return target }
        return page
    }

    /// Заменяет `<t1>…</t1>` на `[1]…[/1]`: часть моделей теряет такие метки реже.
    static func numberTags(_ text: String) -> String {
        text.replacing(#/<(/?)t(\d+)>/#) { "[\($0.output.1)\($0.output.2)]" }
    }

    /// Возвращает `[1]…[/1]` к виду `<t1>…</t1>`. Метку без пары считает пустой.
    static func restoreTags(_ text: String) -> String {
        text.replacing(#/\[(/?)(\d+)\]/#) { match in
            let (_, slash, id) = match.output
            return slash.isEmpty && !text.contains("[/\(id)]") ? "<t\(id)/>" : "<\(slash)t\(id)>"
        }
    }
}
