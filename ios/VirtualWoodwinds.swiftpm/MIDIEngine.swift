import CoreMIDI
import Foundation

/// CoreMIDI side of the bridge: lists sources and destinations, listens to every source, splits the byte
/// stream into whole MIDI messages (SysEx can arrive over several packets) and sends bytes to a destination.
/// Incoming messages are batched and handed to `onMessages` on the main queue, at most one hop per run-loop turn.
final class MIDIEngine {
    struct PortInfo { let id: String; let name: String }

    /// Called on the main queue with (source id, message bytes), oldest first.
    var onMessages: (([(String, [UInt8])]) -> Void)?
    /// Called on the main queue when devices come or go.
    var onPortsChanged: (() -> Void)?
    /// Called on CoreMIDI's thread with (source unique ID, message) as each whole message arrives, before the
    /// hop to the main queue: the WARBL read in the app (NativeAudio.warbl). Set before start().
    var tap: ((Int32, [UInt8]) -> Void)?

    private var client = MIDIClientRef()
    private var inPort = MIDIPortRef()
    private var outPort = MIDIPortRef()
    private var started = false
    private var connected = Set<Int32>()             // source unique IDs listened to (main queue)
    private var destinations: [String: MIDIEndpointRef] = [:]

    private var parsers: [Int32: Parser] = [:]       // MIDI thread only
    private let lock = NSLock()
    private var pending: [(String, [UInt8])] = []    // guarded by lock
    private var flushScheduled = false               // guarded by lock

    deinit {   // the client is kept (disposing an app's clients is best left to the system)
        if started { MIDIPortDispose(inPort); MIDIPortDispose(outPort) }
    }

    func start() -> Bool {
        if started { return true }
        var status = MIDIClientCreateWithBlock("Virtual Woodwinds" as CFString, &client) { [weak self] note in
            let id = note.pointee.messageID
            if id == .msgSetupChanged || id == .msgObjectAdded || id == .msgObjectRemoved {
                DispatchQueue.main.async { self?.refresh() }
            }
        }
        guard status == noErr else { NSLog("[vwmidi] client: %d", status); return false }
        status = MIDIInputPortCreateWithBlock(client, "Virtual Woodwinds in" as CFString, &inPort) { [weak self] list, srcRef in
            self?.read(list, source: srcRef)
        }
        guard status == noErr else { NSLog("[vwmidi] input port: %d", status); return false }
        status = MIDIOutputPortCreate(client, "Virtual Woodwinds out" as CFString, &outPort)
        guard status == noErr else { NSLog("[vwmidi] output port: %d", status); return false }
        started = true
        refresh()
        return true
    }

    // MARK: ports

    private static func uniqueID(_ obj: MIDIObjectRef) -> Int32 {
        var v: Int32 = 0
        MIDIObjectGetIntegerProperty(obj, kMIDIPropertyUniqueID, &v)
        return v
    }

    private static func name(_ obj: MIDIObjectRef) -> String {
        var s: Unmanaged<CFString>?
        if MIDIObjectGetStringProperty(obj, kMIDIPropertyDisplayName, &s) == noErr, let s {
            return s.takeRetainedValue() as String
        }
        if MIDIObjectGetStringProperty(obj, kMIDIPropertyName, &s) == noErr, let s {
            return s.takeRetainedValue() as String
        }
        return "MIDI"
    }

    private static func refCon(_ uid: Int32) -> UnsafeMutableRawPointer? {
        UnsafeMutableRawPointer(bitPattern: UInt(UInt32(bitPattern: uid)) + 1)
    }

    private static func uid(fromRefCon p: UnsafeMutableRawPointer?) -> Int32? {
        guard let p else { return nil }
        return Int32(bitPattern: UInt32(truncatingIfNeeded: UInt(bitPattern: p) - 1))
    }

    var inputs: [PortInfo] {
        (0..<MIDIGetNumberOfSources()).map { i in
            let src = MIDIGetSource(i)
            return PortInfo(id: String(Self.uniqueID(src)), name: Self.name(src))
        }
    }

    var outputs: [PortInfo] {
        (0..<MIDIGetNumberOfDestinations()).map { i in
            let dst = MIDIGetDestination(i)
            return PortInfo(id: String(Self.uniqueID(dst)), name: Self.name(dst))
        }
    }

    /// Listen to every source not yet connected and refresh the destination table. Main queue.
    func refresh() {
        guard started else { return }
        var present = Set<Int32>()
        for i in 0..<MIDIGetNumberOfSources() {
            let src = MIDIGetSource(i)
            let uid = Self.uniqueID(src)
            present.insert(uid)
            if !connected.contains(uid) {
                if MIDIPortConnectSource(inPort, src, Self.refCon(uid)) == noErr { connected.insert(uid) }
            }
        }
        connected.formIntersection(present)
        var table: [String: MIDIEndpointRef] = [:]
        for i in 0..<MIDIGetNumberOfDestinations() {
            let dst = MIDIGetDestination(i)
            table[String(Self.uniqueID(dst))] = dst
        }
        destinations = table
        onPortsChanged?()
    }

    // MARK: out

    func send(_ bytes: [UInt8], to id: String) {
        guard started, let dst = destinations[id], !bytes.isEmpty, bytes.count <= 4000 else { return }
        let size = bytes.count + 256
        let raw = UnsafeMutableRawPointer.allocate(byteCount: size, alignment: 16)
        defer { raw.deallocate() }
        let list = raw.bindMemory(to: MIDIPacketList.self, capacity: 1)
        var pkt = MIDIPacketListInit(list)
        bytes.withUnsafeBufferPointer { b in
            pkt = MIDIPacketListAdd(list, size, pkt, 0, b.count, b.baseAddress!)
        }
        let status = MIDISend(outPort, dst, list)
        if status != noErr { NSLog("[vwmidi] send: %d", status) }
    }

    // MARK: in (CoreMIDI's thread)

    private func read(_ list: UnsafePointer<MIDIPacketList>, source: UnsafeMutableRawPointer?) {
        guard let uid = Self.uid(fromRefCon: source) else { return }
        let id = String(uid)
        var parser = parsers[uid] ?? Parser()
        var out: [(String, [UInt8])] = []
        let dataOffset = MemoryLayout<MIDIPacket>.offset(of: \MIDIPacket.data) ?? 10
        var packet = UnsafeMutableRawPointer(mutating: UnsafeRawPointer(list))
            .advanced(by: MemoryLayout<MIDIPacketList>.offset(of: \MIDIPacketList.packet) ?? 4)
            .assumingMemoryBound(to: MIDIPacket.self)
        for _ in 0..<list.pointee.numPackets {
            let n = Int(packet.pointee.length)
            let bytes = UnsafeRawPointer(packet).advanced(by: dataOffset).assumingMemoryBound(to: UInt8.self)
            for k in 0..<n {
                if let msg = parser.feed(bytes[k]) { tap?(uid, msg); out.append((id, msg)) }
            }
            packet = MIDIPacketNext(packet)
        }
        parsers[uid] = parser
        guard !out.isEmpty else { return }
        lock.lock()
        pending.append(contentsOf: out)
        let schedule = !flushScheduled
        flushScheduled = true
        lock.unlock()
        if schedule { DispatchQueue.main.async { [weak self] in self?.flush() } }
    }

    private func flush() {
        lock.lock()
        let batch = pending
        pending.removeAll(keepingCapacity: true)
        flushScheduled = false
        lock.unlock()
        if !batch.isEmpty { onMessages?(batch) }
    }
}

/// Splits a MIDI 1.0 byte stream into whole messages: running status, SysEx across packets,
/// real-time bytes (which may come in the middle of SysEx) passed on by themselves.
struct Parser {
    private var sysex: [UInt8]?
    private var status: UInt8 = 0
    private var data: [UInt8] = []

    private static func dataCount(_ st: UInt8) -> Int {
        switch st & 0xF0 {
        case 0xC0, 0xD0: return 1
        case 0x80, 0x90, 0xA0, 0xB0, 0xE0: return 2
        default:
            switch st {
            case 0xF1, 0xF3: return 1
            case 0xF2: return 2
            default: return 0
            }
        }
    }

    mutating func feed(_ b: UInt8) -> [UInt8]? {
        if b >= 0xF8 { return [b] }                                  // real-time
        if b == 0xF0 { sysex = [0xF0]; status = 0; return nil }
        if b == 0xF7 {
            guard var s = sysex else { return nil }
            s.append(0xF7); sysex = nil
            return s
        }
        if sysex != nil {
            if b < 0x80 { sysex!.append(b); return nil }
            sysex = nil                                               // a status byte ends unfinished SysEx
        }
        if b >= 0x80 {
            status = b; data.removeAll()
            if Self.dataCount(b) == 0 { status = 0; return b == 0xF6 ? [b] : nil }
            return nil
        }
        guard status != 0 else { return nil }                       // stray data byte
        data.append(b)
        guard data.count == Self.dataCount(status) else { return nil }
        let msg = [status] + data
        data.removeAll()
        if status >= 0xF0 { status = 0 }                              // system common has no running status
        return msg
    }
}
