import AVFoundation
import SwiftUI
import UIKit

@main
struct VirtualWoodwindsApp: App {
    init() {
        // Sound through the speaker or headphones even with the silent switch on, with a short audio buffer.
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(.playback, mode: .default, options: [])
        try? session.setPreferredIOBufferDuration(0.005)
        try? session.setActive(true)
    }

    var body: some Scene {
        WindowGroup {
            PlayView()
                .ignoresSafeArea(.container, edges: .bottom)
                .statusBarHidden(true)
                .persistentSystemOverlays(.hidden)
                .onAppear { UIApplication.shared.isIdleTimerDisabled = true }   // no screen lock while playing
        }
    }
}
