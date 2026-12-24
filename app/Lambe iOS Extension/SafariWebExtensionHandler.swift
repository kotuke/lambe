import SafariServices

final class SafariWebExtensionHandler: NSObject, NSExtensionRequestHandling {
    func beginRequest(with context: NSExtensionContext) {
        let item = context.inputItems.first as? NSExtensionItem
        let message = item?.userInfo?[SFExtensionMessageKey] as? [String: Any] ?? [:]
        Task {
            let reply = NSExtensionItem()
            let answer = Model.current == nil ? await AppleTranslator.handle(message) : await Translator.handle(message)
            reply.userInfo = [SFExtensionMessageKey: answer]
            context.completeRequest(returningItems: [reply])
        }
    }
}
