import SafariServices

final class SafariWebExtensionHandler: NSObject, NSExtensionRequestHandling {
    func beginRequest(with context: NSExtensionContext) {
        let item = context.inputItems.first as? NSExtensionItem
        let message = item?.userInfo?[SFExtensionMessageKey] as? [String: Any] ?? [:]
        Task {
            let reply = NSExtensionItem()
            var answer = Model.current == nil ? await AppleTranslator.handle(message) : await Translator.handle(message)
            // Модель могли сменить, пока запрос ждал очереди.
            if answer["error"] as? String == "model", Model.current == nil { answer = await AppleTranslator.handle(message) }
            reply.userInfo = [SFExtensionMessageKey: answer]
            context.completeRequest(returningItems: [reply])
        }
    }
}
