import Foundation
import SwiftUI
import VWEngine

/// The play recorder (2027-01-01, Norm: "Build it"): while you play, it keeps what the app's own engine sounds
/// and the controls it played (breath and each hole, as the WARBL asked and as the model played them), so a take
/// can be replayed offline through the same model to find a clank. Two files per take in the app's Documents:
///   play-<time>.wav  the instrument's sound, mono 16-bit, before the room reverb
///   play-<time>.csv  a row every 2 ms: t, o1..oN (holes played, 1 = open), breath (played), then
///                    target1..targetN and target_breath (what the WARBL asked for)
/// Only an instrument the app plays itself is recorded (the whistles and pipes, the duduks and cornemuses).
@MainActor
final class PlayRecorder: ObservableObject {
    static let shared = PlayRecorder()
    /// A take stops by itself here, so its files stay small enough to attach to a message.
    static let longest = 90.0

    weak var native: NativeAudio?
    @Published var recording = false
    @Published var seconds = 0
    @Published var message = ""
    @Published var lastTake: [URL] = []
    @Published var showTake = false
    private var timer: Timer?

    static var folder: URL { FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0] }

    var saved: [URL] {
        let all = (try? FileManager.default.contentsOfDirectory(at: Self.folder, includingPropertiesForKeys: nil)) ?? []
        return all.filter { $0.lastPathComponent.hasPrefix("play-") }.sorted { $0.lastPathComponent > $1.lastPathComponent }
    }

    func toggle() { if recording { stop() } else { start() } }

    func start() {
        message = ""
        guard let native, native.startPlayRecording(seconds: Self.longest) else {
            message = "Nothing to record: play an instrument first, then press Record play."
            showTake = true
            return
        }
        recording = true
        seconds = 0
        timer = Timer.scheduledTimer(withTimeInterval: 0.25, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated {
                guard let self, let native = self.native else { return }
                self.seconds = native.playRecordingSeconds()
                if Double(self.seconds) >= Self.longest - 0.5 { self.stop() }
            }
        }
    }

    func stop() {
        timer?.invalidate(); timer = nil
        recording = false
        let urls = native?.stopPlayRecording(folder: Self.folder) ?? []
        lastTake = urls
        message = urls.isEmpty ? "Nothing was recorded: this instrument is not playing through the app's own sound."
                               : "Saved. Share both files to send the take."
        showTake = true
    }
}

extension NativeAudio {
    /// Starts the engine's play recorder; false when no engine is running.
    func startPlayRecording(seconds: Double) -> Bool {
        guard let e = enginePointer else { return false }
        return vw_engine_rec_start(e, seconds) == 1
    }

    func playRecordingSeconds() -> Int {
        guard let e = enginePointer else { return 0 }
        return Int(vw_engine_rec_seconds(e))
    }

    /// Stops the recorder and writes the take; returns the .wav and .csv (none if nothing was played).
    func stopPlayRecording(folder: URL) -> [URL] {
        guard let e = enginePointer else { return [] }
        let n = Int(vw_engine_rec_stop(e))
        defer { vw_engine_rec_free(e) }
        guard n > 0 else { return [] }
        var audio = [Float](repeating: 0, count: n)
        _ = vw_engine_rec_audio(e, &audio, Int32(n))
        let cols = Int(VW_REC_COLS)
        let maxRows = Int(PlayRecorder.longest / 0.002) + 16
        var rows = [Float](repeating: 0, count: maxRows * cols)
        let nr = Int(vw_engine_rec_rows(e, &rows, Int32(maxRows)))

        let f = DateFormatter(); f.dateFormat = "yyyyMMdd-HHmmss"
        let base = folder.appendingPathComponent("play-" + f.string(from: Date()))
        let wavURL = base.appendingPathExtension("wav"), csvURL = base.appendingPathExtension("csv")
        do {
            try Self.wav16(audio, rate: Int(engineSampleRate.rounded())).write(to: wavURL)
            let nh = nr > 0 ? max(1, min(12, Int(rows[1]))) : 6
            var csv = "t," + (1...nh).map { "o\($0)" }.joined(separator: ",") + ",breath,"
                + (1...nh).map { "target\($0)" }.joined(separator: ",") + ",target_breath\n"
            for r in 0..<nr {
                let row = rows[(r * cols)..<((r + 1) * cols)].map { $0 }
                var fields = [String(format: "%.6f", row[0])]
                for i in 0..<nh { fields.append(String(format: "%.5f", row[4 + i])) }
                fields.append(String(format: "%.5f", row[2]))
                for i in 0..<nh { fields.append(String(format: "%.5f", row[16 + i])) }
                fields.append(String(format: "%.5f", row[3]))
                csv += fields.joined(separator: ",") + "\n"
            }
            try csv.data(using: .utf8)!.write(to: csvURL)
        } catch {
            return []
        }
        return [wavURL, csvURL]
    }

    /// 16-bit mono WAV (the model's sound is already soft-limited to -1..1).
    nonisolated static func wav16(_ x: [Float], rate: Int) -> Data {
        var d = Data()
        func u32(_ v: UInt32) { var le = v.littleEndian; d.append(Data(bytes: &le, count: 4)) }
        func u16(_ v: UInt16) { var le = v.littleEndian; d.append(Data(bytes: &le, count: 2)) }
        let bytes = UInt32(x.count * 2)
        d.append("RIFF".data(using: .ascii)!); u32(36 + bytes); d.append("WAVEfmt ".data(using: .ascii)!)
        u32(16); u16(1); u16(1); u32(UInt32(rate)); u32(UInt32(rate * 2)); u16(2); u16(16)
        d.append("data".data(using: .ascii)!); u32(bytes)
        let pcm = x.map { Int16(max(-32767, min(32767, ($0 * 32767).rounded()))) }
        pcm.withUnsafeBytes { d.append(contentsOf: $0) }   // iPads are little-endian
        return d
    }
}

/// The sheet after a take: share it, or an earlier one.
struct PlayTakeView: View {
    @ObservedObject var rec = PlayRecorder.shared
    var done: () -> Void

    var body: some View {
        VStack(spacing: 18) {
            Text("Play recording").font(.title2.bold())
            Text(rec.message).multilineTextAlignment(.center)
            if !rec.lastTake.isEmpty {
                ShareLink(items: rec.lastTake) { Label("Share this take (2 files)", systemImage: "square.and.arrow.up") }
                    .buttonStyle(.borderedProminent)
            }
            let older = rec.saved.filter { !rec.lastTake.contains($0) }
            if !older.isEmpty {
                Text("Earlier takes, newest first").font(.headline)
                ScrollView {
                    VStack(alignment: .leading, spacing: 10) {
                        ForEach(older, id: \.self) { url in
                            ShareLink(item: url) { Label(url.lastPathComponent, systemImage: "square.and.arrow.up") }
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                .frame(maxHeight: 220)
            }
            Button("Done", action: done)
        }
        .padding(32)
        .frame(maxWidth: 600)
    }
}
