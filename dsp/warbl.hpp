// WARBL input, decoded to the whistle controls exactly as the play page does: web/warbl-stream.js (sensor
// stream protocol v3, WARBL2 firmware 4.8+) and the page's onMidi / onStreamMessage (play.template.html),
// including the older firmware's Config Tool CCs. Portable C++17, no allocation: the iPad app runs it on
// CoreMIDI's thread, and the Daisy can later run it from its USB MIDI host.
//
// Messages: F0 00 03 0F 03 <type> <payload packed MSB-first into 7-bit bytes> F7.
// Firmware hole order: 0 bell, 1 R4, 2 R3, 3 R2, 4 R1, 5 L3, 6 L2, 7 L1, 8 thumb.
// Whistle holes 1-7 (L1 L2 L3 R1 R2 R3 R4) come from firmware holes 7..1 (the page's WHISTLE_BITS).
#pragma once
#include <cstdint>
#include <cmath>

namespace vw {

constexpr int kWarblFrame = 0x01, kWarblBatch = 0x02, kWarblInfo = 0x10;
constexpr int kWarblWhistleHoles = 7;
constexpr int kWarblWhistleBits[kWarblWhistleHoles] = {7, 6, 5, 4, 3, 2, 1};

// Breath gate (warbl-stream.js gatePa): below g no breath, g..2g eased in, from 2g unchanged.
inline double warblGatePa(double pa, double g) {
    if (!(pa > g)) return 0;
    if (pa >= 2 * g) return pa;
    const double u = (pa - g) / g;
    return pa * u * u * (3 - 2 * u);
}

// Our message? Its type, or -1. Data bytes must all be 7-bit.
inline int warblMessageType(const uint8_t* d, int n) {
    if (n < 7 || d[0] != 0xF0 || d[n - 1] != 0xF7) return -1;
    if (d[1] != 0x00 || d[2] != 0x03 || d[3] != 0x0F || d[4] != 0x03) return -1;
    for (int i = 1; i < n - 1; ++i) if (d[i] & 0x80) return -1;
    return d[5];
}

struct WarblInfo {
    bool valid = false;
    int firmware = 0, ambient = 0;
    int baseline[9] = {}, span[9] = {};
};

struct WarblSample {
    int seq = 0;
    int ts = 0;
    int holes[9] = {};
    int pressure = 0;
};

class WarblBits {   // the payload's bit reader (warbl-stream.js reader)
public:
    WarblBits(const uint8_t* d, int n) : d_(d), bits_((n - 7) * 7) {}
    bool ok() const { return ok_; }
    int get(int bits) {
        if (pos_ + bits > bits_) { ok_ = false; return 0; }
        int v = 0;
        for (int i = 0; i < bits; ++i, ++pos_) v = v * 2 + ((d_[6 + pos_ / 7] >> (6 - pos_ % 7)) & 1);
        return v;
    }
private:
    const uint8_t* d_;
    int bits_, pos_ = 0;
    bool ok_ = true;
};

// INFO: calibration. covered is absolute (like the baseline), so span = covered - baseline, at least 1.
inline bool warblDecodeInfo(const uint8_t* d, int n, WarblInfo& info) {
    if (n != 62) return false;
    WarblBits r(d, n);
    WarblInfo v;
    v.firmware = r.get(16);
    for (int i = 0; i < 9; ++i) v.baseline[i] = r.get(16);
    int covered[9];
    for (int i = 0; i < 9; ++i) covered[i] = r.get(16);
    for (int k = 0; k < 4; ++k) r.get(16);   // legacy calibration, accel range, gyro range, loop ms
    v.ambient = r.get(16);
    if (!r.ok()) return false;
    for (int i = 0; i < 9; ++i) v.span[i] = covered[i] - v.baseline[i] > 1 ? covered[i] - v.baseline[i] : 1;
    v.valid = true;
    info = v;
    return true;
}

// FRAME (USB, one sample) or BATCH (BLE, 1-16 samples, oldest first). Returns the count, or -1 if malformed.
inline int warblDecodeSamples(const uint8_t* d, int n, int type, WarblSample out[16]) {
    if (type == kWarblFrame) {
        if (n != 39) return -1;
        WarblBits r(d, n);
        out[0].seq = r.get(14);
        out[0].ts = r.get(21);
        for (int i = 0; i < 9; ++i) out[0].holes[i] = r.get(10);
        out[0].pressure = r.get(14);
        return r.ok() ? 1 : -1;
    }
    if (type == kWarblBatch) {
        WarblBits r(d, n);
        const int seq0 = r.get(14), ts0 = r.get(21), ts1 = r.get(21), count = r.get(5);
        for (int k = 0; k < 4; ++k) r.get(16);   // accelY, roll, elevation, yaw
        r.get(7);                                // flags
        if (!r.ok() || count < 1 || count > 16) return -1;
        if (n != 7 + (132 + 104 * count + 6) / 7) return -1;
        const int span = ((ts1 - ts0) % 2097152 + 2097152) % 2097152;
        for (int i = 0; i < count; ++i) {
            out[i].pressure = r.get(14);         // pressure before holes in a batch
            for (int h = 0; h < 9; ++h) out[i].holes[h] = r.get(10);
            out[i].seq = (seq0 + i) % 16384;
            out[i].ts = (ts0 + (count == 1 ? 0 : (int)std::lround((double)span * i / (count - 1)))) % 2097152;
        }
        return r.ok() ? count : -1;
    }
    return -1;
}

// 0 open .. 1 fully covered, firmware hole i.
inline double warblCoverage(const WarblInfo& info, int raw, int i) {
    const double c = (double)(raw - info.baseline[i]) / info.span[i];
    return c < 0 ? 0 : (c > 1 ? 1 : c);
}

// The page's whistle controls: openness (1 - cover) of the 7 whistle holes, breath as a fraction of 1500 Pa.
struct WarblControls {
    float open[kWarblWhistleHoles] = {};
    float breath = 0;
    float thumb = 1, bell = 1;   // coverage (1 = covered), for the duduks and cornemuses, as the page's thumb and bellCov
};

struct WarblConfig {
    double breathGain = 0.75;   // BREATH_GAIN_TUNED / effort
    double gatePa = 8;          // GATE_PA for the whistles
    double maxBreath = 1.25;    // MAX_BREATH
};

// One WARBL: feed it whole MIDI messages; it says when they change the controls.
class WarblInput {
public:
    enum Result { kNone = 0, kControls = 1 };

    // `source` tells inputs apart (macOS can show one WARBL as several; the stream is taken from the first
    // input that sends it). For stream samples, `seqs` gets each sample's sequence number (up to 16).
    int feed(int source, const uint8_t* d, int n, const WarblConfig& cfg, WarblControls& out,
             int seqs[16], int& nSeqs) {
        nSeqs = 0;
        if (n <= 0) return kNone;
        if (d[0] == 0xF0) {
            const int type = warblMessageType(d, n);
            if (type < 0) return kNone;
            if (streamSource_ < 0) streamSource_ = source;
            if (source != streamSource_) return kNone;
            if (type == kWarblInfo) { warblDecodeInfo(d, n, info_); return kNone; }
            WarblSample s[16];
            const int count = warblDecodeSamples(d, n, type, s);
            if (count <= 0) return kNone;
            streamSeen_ = true;
            for (int i = 0; i < count; ++i) seqs[nSeqs++] = s[i].seq;
            if (!info_.valid) return kNone;
            const WarblSample& f = s[count - 1];   // the freshest sample sets the controls
            for (int i = 0; i < kWarblWhistleHoles; ++i)
                out.open[i] = (float)(1.0 - warblCoverage(info_, f.holes[kWarblWhistleBits[i]], kWarblWhistleBits[i]));
            out.thumb = (float)warblCoverage(info_, f.holes[8], 8);   // firmware hole 8 = thumb
            out.bell = (float)warblCoverage(info_, f.holes[0], 0);    // firmware hole 0 = bell
            const double pa = (f.pressure - info_.ambient) * (1 / 2.184);
            out.breath = (float)breathOf(pa, cfg);
            cc_ = out;
            return kControls;
        }
        if (streamSeen_ || n < 3) return kNone;
        if ((d[0] & 0xF0) != 0xB0 || (d[0] & 0x0F) != 6) return kNone;   // CCs on channel 7
        const int d1 = d[1], d2 = d[2];
        if (d1 == 114) { msb114_ = d2; return kNone; }
        if (d1 == 115) {
            const int covered = (msb114_ << 7) | d2;
            for (int i = 0; i < kWarblWhistleHoles; ++i) cc_.open[i] = (float)(1 - ((covered >> kWarblWhistleBits[i]) & 1));
            cc_.thumb = (float)((covered >> 8) & 1);
            cc_.bell = (float)(covered & 1);
            out = cc_;
            return kControls;
        }
        if (d1 == 116) { lsbPressure_ = d2; return kNone; }
        if (d1 == 118) {
            const int sensor = (d2 << 7) | lsbPressure_;   // 10-bit, ~13.65 counts per mbar
            if (ambient_ < 0) ambient_ = sensor;
            cc_.breath = (float)breathOf((sensor - ambient_) * 100 / 13.65, cfg);
            out = cc_;
            return kControls;
        }
        return kNone;
    }

    bool calibrated() const { return info_.valid || (!streamSeen_ && ambient_ >= 0); }
    bool streaming() const { return streamSeen_; }

    // A new connection: forget the input, calibration and CC state.
    void reset() { *this = WarblInput(); }

private:
    static double breathOf(double pa, const WarblConfig& cfg) {
        const double b = warblGatePa(pa > 0 ? pa : 0, cfg.gatePa) * cfg.breathGain / 1500;
        return b < cfg.maxBreath ? b : cfg.maxBreath;
    }

    WarblInfo info_;
    WarblControls cc_{{1, 1, 1, 1, 1, 1, 1}, 0, 1, 1};
    int streamSource_ = -1;
    bool streamSeen_ = false;
    int msb114_ = 0, lsbPressure_ = 0, ambient_ = -1;
};

}  // namespace vw
