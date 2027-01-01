import AVFoundation
import SwiftUI

// Records the iPad's microphone beside the WARBL's breath pressure, into one 16-bit stereo WAV:
// left = microphone, right = pressure (full scale = 10000 Pa). Used to compare a real whistle with its model:
// the player holds the WARBL's mouthpiece in the mouth beside the whistle's. While this screen is up the
// play page is unloaded, so nothing sounds but the whistle.
// WARBL sensor stream protocol v3, as in web/warbl-stream.js.

/// The WARBL's samples (fed on CoreMIDI's thread) and the microphone's blocks (fed on the audio thread).
final class BreathTake: @unchecked Sendable {
    static let fullScalePa = 10000.0
    private let lock = NSLock()

    private var source: Int32?                 // the first input that streams (the WARBL can be listed twice)
    private var lastSeq = -1
    private var lastTs: Int?
    private var clock = 0.0                    // the WARBL's own clock, seconds: evenly spaced samples
    private var offset = Double.infinity       // host time minus WARBL time: the quickest arrival seen
    private var ambient: Double?
    private var live = 0
    private var peakPa = 0.0
    private var peakMic: Float = 0
    private var recording = false
    private var samples: [(t: Double, pa: Double)] = []
    private var audio: [Float] = []
    private var audioStart: Double?
    private var rate = 48000.0

    var hasInfo: Bool { lock.lock(); defer { lock.unlock() }; return ambient != nil }

    /// Reads bit fields packed MSB first into the 7-bit data bytes, which start at byte 6.
    private struct Bits {
        let d: [UInt8]
        var pos = 0
        mutating func get(_ n: Int) -> Int {
            var v = 0
            for _ in 0..<n {
                let i = 6 + pos / 7
                if i < d.count - 1 { v = v * 2 + Int((d[i] >> UInt8(6 - pos % 7)) & 1) } else { v *= 2 }
                pos += 1
            }
            return v
        }
    }

    func feed(source from: Int32, _ d: [UInt8]) {
        guard d.count >= 8, d[0] == 0xF0, d[1] == 0x00, d[2] == 0x03, d[3] == 0x0F, d[4] == 0x03 else { return }
        let type = d[5]
        guard type == 0x01 || type == 0x02 || type == 0x10 else { return }
        let arrived = AVAudioTime.seconds(forHostTime: mach_absolute_time())
        lock.lock(); defer { lock.unlock() }
        if source == nil { source = from }
        guard source == from else { return }
        var r = Bits(d: d)
        var got: [(seq: Int, ts: Int, pressure: Int)] = []
        if type == 0x10 {                      // INFO: the 24th 16-bit field is the ambient pressure
            guard d.count == 62 else { return }
            for _ in 0..<23 { _ = r.get(16) }
            ambient = Double(r.get(16))
            return
        } else if type == 0x01 {               // one sample
            guard d.count == 39 else { return }
            let seq = r.get(14), ts = r.get(21)
            for _ in 0..<9 { _ = r.get(10) }
            got.append((seq, ts, r.get(14)))
        } else {                               // a batch: 1 to 16 samples, pressure ahead of the holes
            let seq0 = r.get(14), ts0 = r.get(21), ts1 = r.get(21), count = r.get(5)
            for _ in 0..<4 { _ = r.get(16) }     // acceleration and angles
            _ = r.get(7)
            guard count >= 1, count <= 16, d.count == 7 + (132 + 104 * count + 6) / 7 else { return }
            let span = (ts1 - ts0 + 2097152) % 2097152
            for i in 0..<count {
                let pressure = r.get(14)
                for _ in 0..<9 { _ = r.get(10) }
                got.append(((seq0 + i) % 16384, (ts0 + (count == 1 ? 0 : span * i / (count - 1))) % 2097152, pressure))
            }
        }
        var fresh: [(t: Double, raw: Int)] = []
        for s in got where s.seq != lastSeq {
            lastSeq = s.seq
            if let prev = lastTs { clock += Double((s.ts - prev + 2097152) % 2097152) / 32768.0 }
            lastTs = s.ts
            fresh.append((clock, s.pressure))
        }
        guard let last = fresh.last else { return }
        offset = min(offset, arrived - last.t)
        guard let zero = ambient else { return }
        for s in fresh {
            let pa = (Double(s.raw) - zero) / 2.184
            live += 1
            peakPa = max(peakPa, pa)
            if recording { samples.append((s.t, pa)) }
        }
    }

    func add(_ block: UnsafeBufferPointer<Float>, at time: Double, rate r: Double) {
        lock.lock(); defer { lock.unlock() }
        for v in block { peakMic = max(peakMic, abs(v)) }
        guard recording else { return }
        if audioStart == nil { audioStart = time; rate = r }
        audio.append(contentsOf: block)
    }

    /// The highest readings since the last call, for the meters.
    func meters() -> (live: Bool, pa: Double, mic: Float) {
        lock.lock(); defer { lock.unlock() }
        let m = (live > 0, max(0, peakPa), peakMic)
        live = 0; peakPa = 0; peakMic = 0
        return m
    }

    func begin() {
        lock.lock(); defer { lock.unlock() }
        samples = []; audio = []; audioStart = nil
        offset = .infinity
        recording = true
    }

    /// Ends the take and lays the pressure along the microphone's time line.
    func end() -> (wav: Data, seconds: Double, peakPa: Double, peakMic: Float)? {
        lock.lock(); defer { lock.unlock() }
        recording = false
        guard let start = audioStart, !audio.isEmpty, !samples.isEmpty, offset.isFinite else { return nil }
        let n = audio.count
        var pcm = [Int16](repeating: 0, count: n * 2)
        var j = 0
        var topPa = 0.0
        var topMic: Float = 0
        for i in 0..<n {
            let t = start + Double(i) / rate - offset          // the same moment on the WARBL's clock
            while j + 1 < samples.count && samples[j + 1].t <= t { j += 1 }
            var pa = samples[j].pa
            if j + 1 < samples.count && t > samples[j].t {
                let a = samples[j], b = samples[j + 1]
                pa = a.pa + (b.pa - a.pa) * min(1, (t - a.t) / (b.t - a.t))
            }
            topPa = max(topPa, pa)
            topMic = max(topMic, abs(audio[i]))
            pcm[2 * i] = Int16(max(-1, min(1, audio[i])) * 32767)
            pcm[2 * i + 1] = Int16(max(-1, min(1, pa / Self.fullScalePa)) * 32767)
        }
        var wav = Data()
        func text(_ s: String) { wav.append(contentsOf: Array(s.utf8)) }
        func u16(_ v: Int) { withUnsafeBytes(of: UInt16(v).littleEndian) { wav.append(contentsOf: $0) } }
        func u32(_ v: Int) { withUnsafeBytes(of: UInt32(v).littleEndian) { wav.append(contentsOf: $0) } }
        text("RIFF"); u32(36 + n * 4); text("WAVE")
        text("fmt "); u32(16); u16(1); u16(2); u32(Int(rate)); u32(Int(rate) * 4); u16(4); u16(16)
        text("data"); u32(n * 4)
        pcm.withUnsafeBytes { wav.append(contentsOf: $0) }     // iPads are little-endian
        audio = []; samples = []
        return (wav, Double(n) / rate, topPa, topMic)
    }
}

@MainActor
final class BreathRecorder: ObservableObject {
    /// A take stops by itself here, so that its file stays small enough to attach to a message.
    static let longest = 150.0

    @Published var pa = 0.0
    @Published var mic: Float = 0
    @Published var warblLive = false
    @Published var micReady = false
    @Published var recording = false
    @Published var seconds = 0
    @Published var message = "Plug the WARBL into the iPad."
    @Published var file: URL?
    /// Every take still in the app's Documents folder, newest first.
    @Published var saved: [URL] = []
    /// The microphone's input gain, 0...1, where iOS lets the app set it. Kept between uses, and in the file's name,
    /// so that the loudness of takes can be compared.
    @Published var gain: Float = 0.25 { didSet { applyGain() } }
    @Published var gainSettable = false
    @Published var clipped = false

    private let take = BreathTake()
    private let midi = MIDIEngine()
    private let audio = AVAudioEngine()
    private var timer: Timer?
    private var ticks = 0
    private var began = Date()
    private var closed = false

    private static var folder: URL { FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0] }

    private func listSaved() {
        let all = (try? FileManager.default.contentsOfDirectory(at: Self.folder, includingPropertiesForKeys: nil)) ?? []
        saved = all.filter { $0.lastPathComponent.hasPrefix("breath-") && $0.pathExtension == "wav" }
            .sorted { $0.lastPathComponent > $1.lastPathComponent }
    }

    func open() {
        closed = false
        listSaved()
        let take = take
        midi.tap = { source, msg in take.feed(source: source, msg) }
        if !midi.start() { message = "MIDI did not start." }
        askWarbl()
        timer = Timer.scheduledTimer(withTimeInterval: 0.1, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated { self?.tick() }
        }
        Task { [weak self] in
            let granted = await AVAudioApplication.requestRecordPermission()
            guard let self, !self.closed else { return }
            if granted { self.startMic() } else {
                self.message = "The microphone is off for this app. Turn it on in Settings, under Virtual Woodwinds."
            }
        }
    }

    func close() {
        closed = true
        if recording { stop() }
        timer?.invalidate(); timer = nil
        send([0xF0, 0x00, 0x03, 0x0F, 0x03, 0x20, 0x00, 0xF7])   // stop streaming
        if micReady { audio.inputNode.removeTap(onBus: 0); audio.stop(); micReady = false }
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(.playback, mode: .default, options: [])
        try? session.setActive(true)
    }

    private func startMic() {
        do {
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.record, mode: .measurement, options: [])   // no gain control or filtering
            try session.setPreferredSampleRate(48000)
            try session.setActive(true)
            gainSettable = session.isInputGainSettable
            gain = UserDefaults.standard.object(forKey: "breathMicGain") as? Float ?? 0.25
            let format = audio.inputNode.outputFormat(forBus: 0)
            guard format.sampleRate > 0, format.channelCount > 0 else { message = "No microphone found."; return }
            Self.install(on: audio.inputNode, format: format, take: take)
            try audio.start()
            micReady = true
        } catch let err {
            message = "The microphone did not start: \(err.localizedDescription)"
        }
    }

    private func applyGain() {
        guard gainSettable else { return }
        try? AVAudioSession.sharedInstance().setInputGain(gain)
        UserDefaults.standard.set(gain, forKey: "breathMicGain")
    }

    /// Made outside the main actor: the block runs on an audio thread.
    nonisolated private static func install(on node: AVAudioInputNode, format: AVAudioFormat, take: BreathTake) {
        node.installTap(onBus: 0, bufferSize: 4096, format: format) { buffer, time in
            guard let channel = buffer.floatChannelData?[0] else { return }
            let at = AVAudioTime.seconds(forHostTime: time.isHostTimeValid ? time.hostTime : mach_absolute_time())
            take.add(UnsafeBufferPointer(start: channel, count: Int(buffer.frameLength)), at: at, rate: format.sampleRate)
        }
    }

    private func send(_ bytes: [UInt8]) {
        let all = midi.outputs
        let warbls = all.filter { $0.name.lowercased().contains("warbl") }
        for port in warbls.isEmpty ? all : warbls { midi.send(bytes, to: port.id) }
    }

    /// Streaming on, its own notes off. The WARBL stops 3 s after the last one, so this is sent every second.
    private func askWarbl() {
        send([0xF0, 0x00, 0x03, 0x0F, 0x03, 0x20, 0x07, 0xF7])
        if !take.hasInfo { send([0xF0, 0x00, 0x03, 0x0F, 0x03, 0x21, 0xF7]) }
    }

    private var meterLive = 0

    private func tick() {
        ticks += 1
        if ticks % 10 == 0 { askWarbl() }
        let m = take.meters()
        pa = m.pa
        mic = m.mic
        if m.mic >= 0.98 { clipped = true }
        meterLive = m.live ? 5 : max(0, meterLive - 1)
        warblLive = meterLive > 0
        if recording {
            let t = Date().timeIntervalSince(began)
            seconds = Int(t)
            if t >= Self.longest { stop() }
        } else if file == nil && micReady {
            message = warblLive ? "Ready. Blow gently into the WARBL: the number should rise." : "Waiting for the WARBL."
        }
    }

    func start() {
        file = nil
        clipped = false
        take.begin()
        began = Date()
        seconds = 0
        recording = true
        message = "Recording."
    }

    func stop() {
        recording = false
        guard let r = take.end() else { message = "Nothing was saved: no sound, or no pressure from the WARBL."; return }
        let stamp = DateFormatter()
        stamp.locale = Locale(identifier: "en_US_POSIX")
        stamp.dateFormat = "yyyyMMdd-HHmmss"
        let url = Self.folder.appendingPathComponent("breath-\(stamp.string(from: Date()))\(gainSettable ? "-gain\(Int((gain * 100).rounded()))" : "").wav")
        do { try r.wav.write(to: url) } catch let err { message = "Could not save: \(err.localizedDescription)"; return }
        file = url
        listSaved()
        var note = "Saved \(Int(r.seconds.rounded())) seconds, peak breath \(Int(r.peakPa)) Pa."
        if r.peakMic < 0.01 { note += " The microphone was almost silent." }
        if r.peakMic >= 0.99 { note += " The microphone clipped: move the iPad farther away." }
        if r.peakPa < 50 { note += " Almost no breath reached the WARBL." }
        message = note
    }
}

struct BreathRecorderView: View {
    let done: () -> Void
    @StateObject private var recorder = BreathRecorder()

    var body: some View {
        VStack(spacing: 24) {
            HStack {
                Text("Breath recorder").font(.title2.bold())
                Spacer()
                Button("Done", action: done)
            }
            Spacer()
            Text(recorder.warblLive ? "\(Int(recorder.pa)) Pa" : "– Pa")
                .font(.system(size: 72, weight: .semibold, design: .rounded))
                .monospacedDigit()
            ProgressView(value: min(recorder.pa, 3000), total: 3000) { Text("Breath at the WARBL") }
            ProgressView(value: Double(min(1, recorder.mic.squareRoot()))) { Text("Microphone") }
            if recorder.gainSettable {
                Slider(value: $recorder.gain, in: 0...1) { Text("Microphone sensitivity") }
                    minimumValueLabel: { Text("Less") } maximumValueLabel: { Text("More") }
                    .disabled(recorder.recording)
            }
            if recorder.clipped {
                Text(recorder.gainSettable ? "The microphone clipped: turn it down, or move the iPad farther away."
                                           : "The microphone clipped: move the iPad farther away.")
                    .foregroundStyle(.red).multilineTextAlignment(.center)
            }
            Button {
                if recorder.recording { recorder.stop() } else { recorder.start() }
            } label: {
                Text(recorder.recording ? "Stop and save (\(recorder.seconds) s)" : "Record")
                    .font(.title2).frame(maxWidth: .infinity).padding(.vertical, 8)
            }
            .buttonStyle(.borderedProminent)
            .tint(recorder.recording ? .red : .accentColor)
            .disabled(!recorder.recording && !(recorder.micReady && recorder.warblLive))
            Text(recorder.message).multilineTextAlignment(.center)
            if !recorder.saved.isEmpty {
                Text("Saved recordings, newest first. Tap one to share it.").font(.headline)
                ScrollView {
                    VStack(alignment: .leading, spacing: 12) {
                        ForEach(recorder.saved, id: \.self) { url in
                            ShareLink(item: url) { Label(url.lastPathComponent, systemImage: "square.and.arrow.up") }
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                .frame(maxHeight: 180)
            }
            Spacer()
        }
        .padding(32)
        .frame(maxWidth: 640)
        .onAppear { recorder.open() }
        .onDisappear { recorder.close() }
    }
}
