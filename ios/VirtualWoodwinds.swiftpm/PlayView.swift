import SwiftUI
import UIKit
import WebKit

/// The play page in a web view. It loads the copy of web/play.html bundled with the app (works with no
/// network), or the live page at woodwind.sohl.com if the bundled copy is missing.
struct PlayView: UIViewRepresentable {
    static let livePage = URL(string: "https://woodwind.sohl.com/")!

    func makeCoordinator() -> MIDIBridge { MIDIBridge() }

    func makeUIView(context: Context) -> WKWebView {
        let bridge = context.coordinator
        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        let content = WKUserContentController()
        content.add(WeakHandler(bridge), name: "vwmidi")
        content.add(WeakHandler(bridge.native), name: "vwaudio")   // native sound (NativeAudio.swift)
        config.userContentController = content

        let web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = bridge
        web.uiDelegate = bridge
        web.isOpaque = false
        web.backgroundColor = .systemBackground
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.scrollView.decelerationRate = .normal                     // the page glides as other iPad apps do
        if #available(iOS 16.4, *) { web.isInspectable = true }       // Safari on a Mac can inspect it
        bridge.webView = web
        bridge.native.webView = web

        Self.loadPage(into: web)
        // Instrument data from the server (InstrumentStore.swift): checked at every launch, after the page has
        // started from what was already kept. New files are used when the page next loads.
        Task { @MainActor [weak web] in
            if let updated = await InstrumentStore.refresh(), let web {
                let date = (try? JSONSerialization.data(withJSONObject: [updated], options: [.fragmentsAllowed]))
                    .flatMap { String(data: $0, encoding: .utf8) } ?? "[\"\"]"
                _ = try? await web.evaluateJavaScript("window.__vwInstrumentsChanged && window.__vwInstrumentsChanged({ updated: \(date)[0] })")
            }
        }
        return web
    }

    /// The bundled page is loaded as text with an https base address, not as a file: a file: page has no
    /// secure origin, and WebKit then refuses the page's AudioWorklet (AbortError, Norm's iPad 2026-12-12),
    /// leaving the slower ScriptProcessor fallback (512-sample blocks, audio on the main thread: crackle, +8 ms).
    /// The page makes no network requests, so the base address only gives it an origin (and its own storage).
    static let pageOrigin = URL(string: "https://woodwind.sohl.com/ipad-app/")!

    @MainActor static func loadPage(into web: WKWebView) {
        // The scripts the page gets before it runs, fresh for every load: the Web MIDI shim, and the instrument
        // files kept from the server (read again here, so a reload picks up files downloaded since launch).
        let content = web.configuration.userContentController
        content.removeAllUserScripts()
        content.addUserScript(WKUserScript(source: MIDIShim.source, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        let data = InstrumentStore.pageScript()
        if !data.isEmpty { content.addUserScript(WKUserScript(source: data, injectionTime: .atDocumentStart, forMainFrameOnly: true)) }
        if let page = bundledPage(), let html = try? String(contentsOf: page, encoding: .utf8) {
            web.loadHTMLString(html, baseURL: pageOrigin)
        } else {
            web.load(URLRequest(url: livePage))
        }
    }

    func updateUIView(_ web: WKWebView, context: Context) {}

    /// Leaving the page (for the breath recorder): stop its sound and the native engine's.
    static func dismantleUIView(_ web: WKWebView, coordinator: MIDIBridge) {
        coordinator.native.shutDown()
        web.loadHTMLString("", baseURL: nil)
    }

    /// Resources/play.html, wherever the build put it: the app itself or a SwiftPM resource bundle inside it.
    /// (Looked up by hand rather than with Bundle.module, which stops the app if its bundle is missing.)
    static func bundledPage() -> URL? {
        var bundles = [Bundle.main]
        for url in Bundle.main.urls(forResourcesWithExtension: "bundle", subdirectory: nil) ?? [] {
            if let b = Bundle(url: url) { bundles.append(b) }
        }
        for b in bundles {
            if let url = b.url(forResource: "play", withExtension: "html") { return url }
        }
        return nil
    }
}

/// WKUserContentController keeps its handlers strongly; this avoids a retain cycle with the bridge.
final class WeakHandler: NSObject, WKScriptMessageHandler {
    weak var target: (any WKScriptMessageHandler)?
    init(_ target: any WKScriptMessageHandler) { self.target = target }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        target?.userContentController(controller, didReceive: message)
    }
}

/// Connects the page's Web MIDI shim (ios/midi-shim.js, compiled in as MIDIShim.swift) to CoreMIDI, and keeps the page in the app:
/// links to other sites open in Safari, and a crashed page reloads.
@MainActor
final class MIDIBridge: NSObject, WKScriptMessageHandler, WKNavigationDelegate, WKUIDelegate {
    weak var webView: WKWebView?
    let native = NativeAudio()
    private let engine = MIDIEngine()
    private var opened = false

    override init() {
        super.init()
        engine.onMessages = { [weak self] batch in
            MainActor.assumeIsolated { self?.deliver(batch) }
        }
        engine.onPortsChanged = { [weak self] in
            MainActor.assumeIsolated { self?.pushPorts() }
        }
        let warbl = native.warbl   // fed on CoreMIDI's thread, before the page sees the message
        engine.tap = { source, msg in warbl.feed(source: source, msg) }
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any], let op = body["op"] as? String else { return }
        switch op {
        case "open":
            opened = true
            if !engine.start() { NSLog("[vwmidi] CoreMIDI did not start") }
            pushPorts()
        case "reloadPage":   // the page's "Use them now" after new instrument data arrived
            if let web = webView { opened = false; PlayView.loadPage(into: web) }
        case "send":
            guard let id = body["id"] as? String, let data = body["data"] as? [NSNumber] else { return }
            engine.send(data.map { UInt8(truncatingIfNeeded: $0.intValue) }, to: id)
        default:
            break
        }
    }

    private func pushPorts() {
        guard opened, let web = webView else { return }
        func list(_ infos: [MIDIEngine.PortInfo]) -> [[String: String]] {
            infos.map { info in ["id": info.id, "name": info.name] }
        }
        let ports: [String: Any] = ["inputs": list(engine.inputs), "outputs": list(engine.outputs)]
        guard let json = try? JSONSerialization.data(withJSONObject: ports),
              let text = String(data: json, encoding: .utf8) else { return }
        web.evaluateJavaScript("window.__vwMidiPorts && window.__vwMidiPorts(\(text))", completionHandler: nil)
    }

    private func deliver(_ batch: [(String, [UInt8])]) {
        guard opened, let web = webView else { return }
        var js = "window.__vwMidiIn && window.__vwMidiIn(["
        js.reserveCapacity(batch.count * 64)
        for (i, item) in batch.enumerated() {
            if i > 0 { js += "," }
            js += "[\"\(item.0)\",["
            js += item.1.map { String($0) }.joined(separator: ",")
            js += "]]"
        }
        js += "])"
        web.evaluateJavaScript(js, completionHandler: nil)
    }

    // MARK: navigation

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        if let url = action.request.url, action.navigationType == .linkActivated,
           let scheme = url.scheme, ["http", "https", "mailto"].contains(scheme) {
            UIApplication.shared.open(url, options: [:], completionHandler: nil)
            return .cancel
        }
        return .allow
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url { UIApplication.shared.open(url, options: [:], completionHandler: nil) }    // target=_blank links
        return nil
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        opened = false
        PlayView.loadPage(into: webView)   // not reload(): that would fetch the base address from the network
    }
}
