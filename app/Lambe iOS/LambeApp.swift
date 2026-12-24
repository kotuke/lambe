import SwiftUI

@main
struct LambeApp: App {
    var body: some Scene {
        WindowGroup { ContentView() }
            // Система будит приложение, когда модель скачалась без него.
            .backgroundTask(.urlSession(Downloader.sessionID)) { await ContentView.downloader.settle() }
    }
}
