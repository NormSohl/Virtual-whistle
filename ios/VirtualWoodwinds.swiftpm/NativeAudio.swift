import AVFoundation
import UIKit
import VWEngine
import WebKit

/// Native sound for the whistles: the C++ model (VWEngine) played by AVAudioEngine with a short IO buffer,
/// instead of the page's AudioWorklet and WebKit's longer buffers. What is left is the output device's own
/// delay, which iOS reports per route (the built-in speakers about 11 ms on Norm's iPad Pro, Dec 13).
///
/// The page stays the instrument's face: it reads the WARBL (through MIDIBridge), draws the fingering and
/// sends what the model should play here as "vwaudio" messages:
///   {op: "flue", params: {...}, holes: [[pos, radius, chimney], ...], rawGain, wall, wallScale}  instrument
///   {op: "off"}                         no native instrument (the page plays this one itself)
///   {op: "ctl", holes: [...], breath}   fingers (openness, model order) and breath
///   {op: "room", t60, wet, pre}         room reverb (t60 0: dry)
///   {op: "mute", on} / {op: "run", on}
/// and gets back window.__vwNative({sampleRate, ioBuffer, output, route, active, error}) for its Engine and Delay
/// lines; route names the output (Speaker, USB audio, headphones, Bluetooth) so the delay can be compared by route.
@MainActor
final class NativeAudio: NSObject, WKScriptMessageHandler {
    weak var webView: WKWebView?

    /// The IO buffer asked for, in frames at 48 kHz: 32 (default; clean on Norm's iPad Pro, Dec 13) or 64, the
    /// page's choice ("buffer" op). iOS rounds to what the hardware allows; the Delay line shows what it granted.
    private var bufferFrames = 32.0

    /// The WARBL read in the app (dsp/warbl.hpp). Lives as long as the app, so CoreMIDI's thread can feed it.
    nonisolated let warbl = WarblHandle()
    private var ticks = 0

    /// Replaced when iOS resets its media services (the old engine can't be used again).
    private var audio = AVAudioEngine()
    private var source: AVAudioSourceNode?
    private var engine: OpaquePointer?
    private var sampleRate = 0.0
    private var lastSpec: [String: Any]?
    private var lastRoom: [String: Any]?
    private var lastLip: Float = 0
    private var lastDrone: [String: Any]?   // the page's droneCfg() (nil: drones off)
    private var wantRun = false
    private var muted = false
    private var measurement = false   // the page's "iOS sound processing" test switch
    private var collector: Timer?
    private var error: String?

    // Watchdog (Norm 2027-01-01: the sound stopped while the page still said Audio on): the frames the engine
    // had rendered at the last tick, the ticks in a row without new frames, when the audio was last rebuilt,
    // and how often it has been rebuilt or an instrument or room renewed, for the page's Engine line.
    private var lastFrames: UInt64 = 0
    private var stalled = 0
    private var lastRebuild = Date.distantPast
    private var restarts = 0
    private var renewals = 0
    private var sessionFixes = 0

    /// For the play recorder (PlayRecorder.swift): the running engine and its sample rate.
    var enginePointer: OpaquePointer? { engine }
    var engineSampleRate: Double { sampleRate > 0 ? sampleRate : 48000 }

    override init() {
        super.init()
        PlayRecorder.shared.native = self
        // Any engine's change (the engine is replaced after a media services reset), checked against ours.
        NotificationCenter.default.addObserver(forName: .AVAudioEngineConfigurationChange, object: nil, queue: .main) { [weak self] note in
            let from = note.object as AnyObject?
            MainActor.assumeIsolated {
                guard let self, from === self.audio else { return }
                self.configurationChanged()
            }
        }
        // An interruption's end doesn't always come (iOS may not send it); the watchdog and coming back to the
        // app also restart the sound.
        NotificationCenter.default.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: .main) { [weak self] note in
            let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt
            let ended = raw.flatMap { AVAudioSession.InterruptionType(rawValue: $0) } == .ended
            MainActor.assumeIsolated { if ended { self?.configurationChanged() } }
        }
        NotificationCenter.default.addObserver(forName: AVAudioSession.mediaServicesWereResetNotification, object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated { self?.rebuild(reason: "media services reset") }
        }
        NotificationCenter.default.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated { self?.configurationChanged() }
        }
        // Plugging in headphones or a USB interface changes the output delay: tell the page.
        NotificationCenter.default.addObserver(forName: AVAudioSession.routeChangeNotification, object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated { self?.report() }
        }
    }

    /// The page is going away: stop for good (a new page gets a new NativeAudio).
    func shutDown() {
        wantRun = false
        webView = nil
        collector?.invalidate(); collector = nil
        audio.stop()
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any], let op = body["op"] as? String else { return }
        switch op {
        case "ctl":
            guard let e = engine else { return }
            if let holes = body["holes"] as? [NSNumber] {
                for (i, o) in holes.enumerated() { vw_engine_set_hole(e, Int32(i), o.floatValue) }
            }
            if let b = body["breath"] as? NSNumber { vw_engine_set_breath(e, b.floatValue) }
            // Plain MIDI keys bend the pitch (web/midi-keys.js); 1 without them.
            vw_engine_set_ratio(e, (body["ratio"] as? NSNumber)?.floatValue ?? 1)
            // Reeds: lip (duduks) and the drones (dam or bourdons), the page's settings as they stand.
            if let l = body["lip"] as? NSNumber { lastLip = l.floatValue; vw_engine_set_lip(e, lastLip) }
            if let g = body["growl"] as? NSNumber { vw_engine_set_growl(e, g.floatValue) }
            lastDrone = body["drone"] as? [String: Any]
            applyDrone(e)
            // Timing: a WARBL stream sample by its number, or a touch by the page's send time (ms since 1970).
            let seq = (body["seq"] as? NSNumber)?.int32Value ?? -1
            var pageMs = 0.0
            if seq < 0, let t = (body["t"] as? NSNumber)?.doubleValue { pageMs = Date().timeIntervalSince1970 * 1000 - t }
            vw_warbl_mark_page(warbl.ptr, seq, pageMs)
        case "warbl":
            vw_warbl_config(warbl.ptr, (body["on"] as? Bool ?? false) ? 1 : 0,
                            (body["gain"] as? NSNumber)?.doubleValue ?? 0.75,
                            (body["gate"] as? NSNumber)?.doubleValue ?? 8,
                            (body["max"] as? NSNumber)?.doubleValue ?? 1.25)
            if body["reset"] as? Bool ?? false { vw_warbl_reset(warbl.ptr) }
        case "buffer":
            let f = (body["frames"] as? NSNumber)?.doubleValue ?? 32
            bufferFrames = f == 64 ? 64 : 32
            try? AVAudioSession.sharedInstance().setPreferredIOBufferDuration(bufferFrames / 48000.0)
            report()
        case "mode":
            measurement = (body["mode"] as? String) == "measurement"
            applyMode()
            report()
        case "flue", "reed":
            lastSpec = body
            prepare()
            loadSpec()
        case "off":
            lastSpec = nil
            if let e = engine { vw_engine_clear(e) }
            report()
        case "room":
            lastRoom = body
            prepare()
            loadRoom()
        case "mute":
            muted = body["on"] as? Bool ?? false
            if let e = engine { vw_engine_set_mute(e, muted ? 1 : 0) }
        case "run":
            wantRun = body["on"] as? Bool ?? false
            if wantRun { prepare(); start() } else { audio.pause() }
            report()
        default:
            break
        }
    }

    // MARK: engine

    /// Creates the C++ engine and the source node at the session's sample rate (once, or again after the
    /// rate changed, e.g. new headphones).
    private func prepare() {
        let session = AVAudioSession.sharedInstance()
        try? session.setPreferredIOBufferDuration(bufferFrames / 48000.0)
        let rate = audio.outputNode.outputFormat(forBus: 0).sampleRate > 0
            ? audio.outputNode.outputFormat(forBus: 0).sampleRate : session.sampleRate
        if engine != nil, rate == sampleRate { return }

        let wasRunning = audio.isRunning
        audio.stop()
        if let s = source { audio.detach(s); source = nil }
        if let old = engine { vw_engine_destroy(old); engine = nil }

        sampleRate = rate
        guard let e = vw_engine_create(rate) else { error = "engine did not start"; return }
        engine = e
        vw_engine_attach_warbl(e, warbl.ptr)
        let format = AVAudioFormat(standardFormatWithSampleRate: rate, channels: 2)!
        let node = Self.makeSource(engine: e, format: format)
        source = node
        audio.attach(node)
        audio.connect(node, to: audio.mainMixerNode, format: format)
        if collector == nil {
            collector = Timer.scheduledTimer(withTimeInterval: 0.25, repeats: true) { [weak self] _ in
                MainActor.assumeIsolated { self?.tick() }
            }
        }
        vw_engine_set_mute(e, muted ? 1 : 0)
        loadSpec()
        loadRoom()
        if wasRunning || wantRun { start() }
    }

    /// The render block runs on the audio thread: it only calls vw_engine_render (no allocation, no locks).
    /// Made outside the main actor so the block carries no main-thread isolation.
    nonisolated private static func makeSource(engine e: OpaquePointer, format: AVAudioFormat) -> AVAudioSourceNode {
        AVAudioSourceNode(format: format) { _, _, frames, buffers -> OSStatus in
            let abl = UnsafeMutableAudioBufferListPointer(buffers)
            guard abl.count >= 2, let l = abl[0].mData?.assumingMemoryBound(to: Float.self),
                  let r = abl[1].mData?.assumingMemoryBound(to: Float.self) else { return noErr }
            vw_engine_render(e, l, r, Int32(frames))
            return noErr
        }
    }

    /// Measurement mode asks iOS to keep its own processing of the sound to a minimum. A test: WebKit shares
    /// this audio session and may set it back, so it is applied again whenever the audio starts, and the
    /// page's Delay line shows which mode iOS actually has.
    private func applyMode() {
        let session = AVAudioSession.sharedInstance()
        let want: AVAudioSession.Mode = measurement ? .measurement : .default
        // Normal: leave WebKit's mode as it is, but keep the playback category. WebKit shares this session and may
        // set it to ambient, which the iPad's silent mode mutes (Norm 2027-01-01: silent while Audio on).
        if session.category == .playback && (!measurement || session.mode == want) { return }
        do {
            try session.setCategory(.playback, mode: want, options: [])
        } catch let err {
            NSLog("[vwaudio] mode \(want.rawValue) refused: \(err.localizedDescription)")
        }
    }

    private func start() {
        guard !audio.isRunning else { return }
        applyMode()
        do {
            try AVAudioSession.sharedInstance().setActive(true)
            try audio.start()
            error = nil
        } catch let err {
            error = "audio did not start: \(err.localizedDescription)"
        }
    }

    private func configurationChanged() {
        guard wantRun else { return }
        prepare()
        start()
        report()
    }

    /// Starts over with a new AVAudioEngine and a new C++ engine: after a media services reset, or when the
    /// watchdog finds the output no longer asking for sound. The instrument and room are loaded again.
    private func rebuild(reason: String) {
        lastRebuild = Date()
        restarts += 1
        NSLog("[vwaudio] rebuilding the audio (\(reason))")
        audio.stop()
        if let s = source { audio.detach(s); source = nil }
        if let old = engine { vw_engine_destroy(old); engine = nil }
        sampleRate = 0
        audio = AVAudioEngine()
        stalled = 0
        lastFrames = 0
        guard wantRun else { return }
        prepare()
        start()
        report()
    }

    /// Every tick while the sound should run: the output still asks the engine for sound, and no instrument or
    /// room has blown up. A blown-up one is loaded again; a stopped output is started again after 0.5 s, one that
    /// runs but has asked for nothing for 1 s is paused and started, and after 2 s the audio is rebuilt, at most
    /// every 3 s.
    private func watch() {
        guard let e = engine else { return }
        var frames: UInt64 = 0
        let bad = vw_engine_health(e, &frames)
        if bad & 1 != 0 { renewals += 1; NSLog("[vwaudio] the instrument blew up: loading it again"); loadSpec() }
        if bad & 2 != 0 { renewals += 1; NSLog("[vwaudio] the room blew up: setting it again"); loadRoom() }
        guard wantRun else { stalled = 0; lastFrames = frames; return }
        // Someone else (WebKit) may have changed the shared session's category: put playback back.
        let category = AVAudioSession.sharedInstance().category
        if category != .playback && category != .playAndRecord {
            sessionFixes += 1
            NSLog("[vwaudio] the audio session was \(category.rawValue): back to playback")
            applyMode()
            try? AVAudioSession.sharedInstance().setActive(true)
        }
        stalled = frames == lastFrames || !audio.isRunning ? stalled + 1 : 0
        lastFrames = frames
        // What Norm found fixes it by hand (2027-01-01): Sound off and on, which pauses and starts the engine.
        if stalled == 2, !audio.isRunning {            // 0.5 s stopped: start it again
            NSLog("[vwaudio] the output stopped: starting it again")
            restarts += 1
            start()
        } else if stalled == 4, audio.isRunning {      // 1 s running but asking for nothing: pause and start
            NSLog("[vwaudio] the output is silent: pausing and starting it")
            restarts += 1
            audio.pause()
            start()
        } else if stalled >= 8, Date().timeIntervalSince(lastRebuild) > 3 {   // 2 s: start over
            rebuild(reason: "the output stopped")
        }
    }

    private func applyDrone(_ e: OpaquePointer) {
        let d = lastDrone
        let num = { (k: String) in (d?[k] as? NSNumber)?.doubleValue ?? 0 }
        let on: Int32 = (d?["on"] as? Bool ?? false) ? 1 : 0
        if let note = d?["note"] as? String {
            vw_engine_set_drone(e, on, num("level"), num("petitLevel"), note)
        } else {
            vw_engine_set_drone(e, on, num("level"), num("petitLevel"), nil)
        }
    }

    private func loadSpec() {
        guard let e = engine, let spec = lastSpec else { return }
        vw_engine_set_lip(e, lastLip)
        applyDrone(e)
        if let text = spec["text"] as? String {   // a reed instrument (vwNativeText in the page)
            let ok = vw_engine_load(e, text)
            error = ok == 1 ? nil : "the native engine refused this instrument"
            report()
            return
        }
        vw_engine_flue_begin(e)
        for (k, v) in spec["params"] as? [String: NSNumber] ?? [:] { vw_engine_flue_param(e, k, v.doubleValue) }
        for (i, h) in (spec["holes"] as? [[NSNumber]] ?? []).enumerated() where h.count >= 3 {
            vw_engine_flue_hole(e, Int32(i), h[0].doubleValue, h[1].doubleValue, h[2].doubleValue)
        }
        let ok = vw_engine_flue_commit(e, (spec["rawGain"] as? NSNumber)?.doubleValue ?? 1,
                                       Int32((spec["wall"] as? NSNumber)?.intValue ?? 0),
                                       (spec["wallScale"] as? NSNumber)?.doubleValue ?? 1)
        error = ok == 1 ? nil : "the native engine refused this instrument"
        report()
    }

    private func loadRoom() {
        guard let e = engine, let r = lastRoom else { return }
        let num = { (k: String) in (r[k] as? NSNumber)?.doubleValue ?? 0 }
        _ = vw_engine_set_room(e, num("t60"), num("wet"), num("pre"))
    }

    /// Every 0.25 s: free what the audio thread let go; every second, tell the page the delays.
    private func tick() {
        if let e = engine { vw_engine_collect(e) }
        watch()
        ticks += 1
        if ticks % 4 == 0, wantRun { report() }
    }

    /// Tells the page what is playing and the delay of this output path.
    private func report() {
        guard let web = webView else { return }
        let session = AVAudioSession.sharedInstance()
        var info: [String: Any] = [
            "sampleRate": sampleRate,
            "ioBuffer": session.ioBufferDuration,
            "output": session.outputLatency,
            "route": session.currentRoute.outputs.map { $0.portName }.joined(separator: " + "),
            "bufferFrames": bufferFrames,
            "mode": session.mode == .measurement ? "measurement" : "default",
            "running": audio.isRunning,
            "active": lastSpec != nil && error == nil,
            "restarts": restarts,
            "renewals": renewals,
            "sessionFixes": sessionFixes,
            "category": session.category.rawValue,
        ]
        if let error { info["error"] = error }
        var st = vw_warbl_stats()
        vw_warbl_stats_read(warbl.ptr, &st)
        info["warbl"] = ["samples": Int(st.samples), "measured": Int(st.measured), "meanMs": st.meanMs,
                         "maxMs": st.maxMs, "byApp": st.byApp == 1, "calibrated": st.calibrated == 1]
        guard let json = try? JSONSerialization.data(withJSONObject: info),
              let text = String(data: json, encoding: .utf8) else { return }
        web.evaluateJavaScript("window.__vwNative && window.__vwNative(\(text))", completionHandler: nil)
    }
}

/// The app's one vw_warbl, shared with CoreMIDI's thread (MIDIEngine.tap). Never freed: the MIDI and audio
/// threads may use it at any time.
final class WarblHandle: @unchecked Sendable {
    let ptr: OpaquePointer = vw_warbl_create()!   // a C struct the size of a few atomics; never nil

    /// CoreMIDI's thread: one whole message from input `source`.
    func feed(source: Int32, _ bytes: [UInt8]) {
        bytes.withUnsafeBufferPointer { b in
            guard let p = b.baseAddress else { return }
            vw_warbl_feed(ptr, source, p, Int32(b.count))
        }
    }
}
