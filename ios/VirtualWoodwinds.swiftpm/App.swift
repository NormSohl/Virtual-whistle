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
/// Record play (PlayRecorder.swift) keeps the app's own sound and the controls while you play, to replay a take.
struct RootView: View {
    @State private var recording = false
    @ObservedObject private var play = PlayRecorder.shared

    var body: some View {
        if recording {
            BreathRecorderView { recording = false }
        } else {
            PlayView()
                .ignoresSafeArea(.container, edges: .bottom)
                .overlay(alignment: .bottomTrailing) {
                    HStack(spacing: 12) {
                        Button { play.toggle() } label: {
                            Label(play.recording ? "Stop (\(play.seconds) s)" : "Record play",
                                  systemImage: play.recording ? "stop.circle" : "record.circle")
                        }
                        .buttonStyle(.borderedProminent)
                        .tint(play.recording ? .red : .accentColor)
                        Button { recording = true } label: { Label("Record", systemImage: "mic") }
                            .buttonStyle(.borderedProminent)
                            .disabled(play.recording)
                    }
                    .padding(20)
                }
                .sheet(isPresented: $play.showTake) { PlayTakeView { play.showTake = false } }
        }
    }
}
