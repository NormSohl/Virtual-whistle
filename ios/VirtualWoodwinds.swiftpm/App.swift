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
            RootView()
                .statusBarHidden(true)
                .persistentSystemOverlays(.hidden)
                .onAppear { UIApplication.shared.isIdleTimerDisabled = true }   // no screen lock while playing
        }
    }
}

/// The play page, or the breath recorder in its place (the page is then unloaded, so it makes no sound).
struct RootView: View {
    @State private var recording = false

    var body: some View {
        if recording {
            BreathRecorderView { recording = false }
        } else {
            PlayView()
                .ignoresSafeArea(.container, edges: .bottom)
                .overlay(alignment: .bottomTrailing) {
                    Button { recording = true } label: { Label("Record", systemImage: "mic") }
                        .buttonStyle(.borderedProminent)
                        .padding(20)
                }
        }
    }
}
