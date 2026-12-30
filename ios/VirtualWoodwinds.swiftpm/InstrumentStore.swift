import CryptoKit
import Foundation

/// Instrument data from the server: woodwind.sohl.com/instruments/index.json lists the instrument files
/// (data/instruments in the repo, written by tools/instruments/export.js) with each file's size and SHA-256.
/// The app keeps a checked copy of them in Application Support/Instruments and hands it to the play page
/// before the page runs (VW_EXTRA_FILES). The page checks every file again (vwCheckInstrument, then builds it)
/// and uses a file only if it passes; otherwise it plays its bundled copy. So the app always plays: with no
/// network, with the site gone, or with a bad file on it.
///
/// Only data is downloaded, never code (App Store guideline 2.5.2): the files go to the page as JSON text,
/// parsed with JSON.parse. A file this build can't play (EngineInfo) isn't downloaded: the app keeps the last copy
/// it could play, so an instrument never disappears because its new version needs an app update.
enum InstrumentStore {
    static let server = URL(string: "https://woodwind.sohl.com/instruments/")!
    static let maxIndexBytes = 256 * 1024
    static let maxFileBytes = 1024 * 1024
    static let maxFiles = 200

    struct Entry: Codable, Equatable {
        let id: String
        let url: String
        let bytes: Int
        let sha256: String
    }
    /// What the app last got from the server: the list it applied and when it asked.
    struct State: Codable {
        var updated: String?      // the server list's own date ("updated" in index.json)
        var entries: [Entry]
        var checked: Date?
        var error: String?
    }

    static var folder: URL {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        return base.appendingPathComponent("Instruments", isDirectory: true)
    }
    static var stateFile: URL { folder.appendingPathComponent("state.json") }
    static func fileURL(_ e: Entry) -> URL { folder.appendingPathComponent(e.sha256 + ".json") }   // named by content

    static func loadState() -> State? {
        guard let data = try? Data(contentsOf: stateFile) else { return nil }
        let dec = JSONDecoder(); dec.dateDecodingStrategy = .iso8601
        return try? dec.decode(State.self, from: data)
    }
    static func saveState(_ s: State) {
        let enc = JSONEncoder(); enc.dateEncodingStrategy = .iso8601
        if let data = try? enc.encode(s) { try? data.write(to: stateFile, options: .atomic) }
    }

    static func sha256Hex(_ data: Data) -> String {
        SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
    }

    /// The kept files whose size and checksum still match the list (a damaged file is left out).
    static func cachedFiles(_ s: State) -> [String] {
        s.entries.compactMap { e in
            guard let data = try? Data(contentsOf: fileURL(e)), data.count == e.bytes, sha256Hex(data) == e.sha256,
                  (try? JSONSerialization.jsonObject(with: data)) is [String: Any],
                  let text = String(data: data, encoding: .utf8) else { return nil }
            return text
        }
    }

    /// The script the page gets at document start: the kept files, and where they came from.
    /// The files go in as one JSON string that the page parses, so nothing in them can run as code.
    static func pageScript() -> String {
        guard let s = loadState() else { return "" }
        let files = "[" + cachedFiles(s).joined(separator: ",") + "]"
        var info: [String: Any] = [:]
        if let u = s.updated { info["updated"] = u }
        if let c = s.checked { info["checked"] = ISO8601DateFormatter().string(from: c) }
        if let e = s.error { info["error"] = e }
        guard let quoted = try? JSONSerialization.data(withJSONObject: [files], options: [.fragmentsAllowed]),
              let quotedText = String(data: quoted, encoding: .utf8),
              let infoData = try? JSONSerialization.data(withJSONObject: info),
              let infoText = String(data: infoData, encoding: .utf8) else { return "" }
        return "try { window.VW_EXTRA_FILES = JSON.parse(\(quotedText)[0]); } catch (e) { window.VW_EXTRA_FILES = []; }\n"
            + "window.VW_EXTRA_INFO = \(infoText);\n"
    }

    /// "1.6.0" < "1.10.0", number by number.
    static func older(_ a: String, than b: String) -> Bool {
        let x = a.split(separator: ".").map { Int($0) ?? 0 }, y = b.split(separator: ".").map { Int($0) ?? 0 }
        for i in 0..<max(x.count, y.count) {
            let p = i < x.count ? x[i] : 0, q = i < y.count ? y[i] : 0
            if p != q { return p < q }
        }
        return false
    }

    /// Can this build play the listed file? The list gives each file's engine model, oldest engine and format.
    static func playable(_ item: [String: Any]) -> Bool {
        guard let model = item["model"] as? String, EngineInfo.models.contains(model),
              let engine = item["min_engine"] as? String, !older(EngineInfo.version, than: engine),
              let schema = item["schema_version"] as? String else { return false }
        return Array(schema.split(separator: ".").map { Int($0) ?? -1 }.prefix(2)) == EngineInfo.schema
    }

    enum Failure: Error, CustomStringConvertible {
        case http(Int), tooBig(String), badList(String), badFile(String)
        var description: String {
            switch self {
            case .http(let code): return "the server answered \(code)"
            case .tooBig(let what): return "\(what) is too big"
            case .badList(let why): return "the instrument list is not usable (\(why))"
            case .badFile(let why): return why
            }
        }
    }

    static func fetch(_ url: URL, max: Int) async throws -> Data {
        var req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 15)
        req.setValue("application/json", forHTTPHeaderField: "Accept")
        let (data, resp) = try await URLSession.shared.data(for: req)
        if let http = resp as? HTTPURLResponse, http.statusCode != 200 { throw Failure.http(http.statusCode) }
        if data.count > max { throw Failure.tooBig(url.lastPathComponent) }
        return data
    }

    /// The list's date, the files this build can play, and the ids of those that need a newer app.
    static func parseList(_ data: Data) throws -> (String?, [Entry], [String]) {
        guard let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { throw Failure.badList("not JSON") }
        guard obj["format"] as? String == "vw-index", let list = obj["instruments"] as? [[String: Any]] else { throw Failure.badList("not a vw-index") }
        if list.count > maxFiles { throw Failure.badList("\(list.count) files") }
        var out: [Entry] = []
        var tooNew: [String] = []
        for item in list {
            guard let id = item["id"] as? String, let url = item["url"] as? String,
                  let bytes = item["bytes"] as? Int, let sha = item["sha256"] as? String else { throw Failure.badList("an entry lacks id, url, bytes or sha256") }
            // Only a plain file name in the same folder, so a list can't point the app anywhere else.
            guard url.range(of: #"^[A-Za-z0-9][A-Za-z0-9._-]*\.json$"#, options: .regularExpression) != nil,
                  sha.range(of: #"^[0-9a-f]{64}$"#, options: .regularExpression) != nil,
                  bytes > 0, bytes <= maxFileBytes else { throw Failure.badList("entry \(id)") }
            guard playable(item) else { tooNew.append(id); continue }
            out.append(Entry(id: id, url: url, bytes: bytes, sha256: sha))
        }
        return (obj["updated"] as? String, out, tooNew)
    }

    /// Ask the server for its list and download the files that changed. Returns the list's date when the kept
    /// set changed (the page then offers to reload), nil otherwise. On any failure the kept files stay as they were.
    static func refresh() async -> String? {
        let fm = FileManager.default
        try? fm.createDirectory(at: folder, withIntermediateDirectories: true)
        var state = loadState() ?? State(updated: nil, entries: [], checked: nil, error: nil)
        do {
            let (updated, entries, tooNew) = try parseList(try await fetch(server.appendingPathComponent("index.json"), max: maxIndexBytes))
            var kept: [Entry] = []
            var problems: [String] = []
            for e in entries {
                if let have = try? Data(contentsOf: fileURL(e)), have.count == e.bytes, sha256Hex(have) == e.sha256 {
                    kept.append(e); continue
                }
                do {
                    let data = try await fetch(server.appendingPathComponent(e.url), max: maxFileBytes)
                    guard data.count == e.bytes, sha256Hex(data) == e.sha256 else { throw Failure.badFile("\(e.id) does not match the list") }
                    guard (try? JSONSerialization.jsonObject(with: data)) is [String: Any] else { throw Failure.badFile("\(e.id) is not JSON") }
                    try data.write(to: fileURL(e), options: .atomic)
                    kept.append(e)
                } catch {
                    // Keep the copy from the last good list, if there is one, so one bad file loses nothing.
                    if let old = state.entries.first(where: { $0.id == e.id }),
                       let have = try? Data(contentsOf: fileURL(old)), have.count == old.bytes, sha256Hex(have) == old.sha256 {
                        kept.append(old)
                    }
                    problems.append("\(e.id): \(error)")
                }
            }
            for id in tooNew {   // keep the version this build can play
                if let old = state.entries.first(where: { $0.id == id }), cachedFiles(State(entries: [old])).count == 1 { kept.append(old) }
            }
            let changed = kept != state.entries
            state.entries = kept
            state.updated = updated
            state.checked = Date()
            state.error = problems.isEmpty ? nil : problems.joined(separator: "; ")
            saveState(state)
            // Files no list names any more.
            let names = Set(kept.map { fileURL($0).lastPathComponent } + ["state.json"])
            for f in (try? fm.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)) ?? [] where !names.contains(f.lastPathComponent) {
                try? fm.removeItem(at: f)
            }
            return changed ? (updated ?? "") : nil
        } catch {
            state.checked = Date()
            state.error = (error as? Failure)?.description ?? error.localizedDescription
            saveState(state)
            return nil
        }
    }
}
