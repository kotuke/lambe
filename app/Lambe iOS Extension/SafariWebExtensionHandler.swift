import SafariServices

final class SafariWebExtensionHandler: NSObject, NSExtensionRequestHandling {
    func beginRequest(with context: NSExtensionContext) {
        let item = context.inputItems.first as? NSExtensionItem
        let message = item?.userInfo?[SFExtensionMessageKey] as? [String: Any] ?? [:]
        Task {
            let reply = NSExtensionItem()
            reply.userInfo = [SFExtensionMessageKey: await AppleTranslator.handle(message)]
            context.completeRequest(returningItems: [reply])
        }
    }
}
