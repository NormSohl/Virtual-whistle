// Native sound engine for the iPad app (see include/vw_engine.h). The per-block and per-sample control
// layer is the play page's worklet (web/play.template.html, WhistleProc) translated line for line, so the
// native whistle sounds as the page's does: model at ~96 kHz (2x at 48 kHz), fingers ramped per model sample
// (vwFingerStep), breath ramped per block over 8 ms, output gain, the soft-note lift, tanh soft limit, then
// the page's room reverb (dsp/room.hpp; same impulse response, same dry and wet mix).
// The reed instruments (duduks, cornemuses) add their page control layers, translated from VwDuduk
// (web/reed-model.js) and VwCornemuse / VwDrone (web/chanter-model.js): breath curve, lip bends, the duduk's
// dam, the cornemuse's drones.
#include "vw_engine.h"

#include <array>
#include <atomic>
#include <cmath>
#include <cstdlib>
#include <cstring>
#include <algorithm>
#include <chrono>
#include <memory>
#include <sstream>
#include <thread>
#include <vector>
#include <string>
#include <vector>

#include "dsp/chanter.hpp"
#include "dsp/reed.hpp"
#include "dsp/room.hpp"
#include "dsp/warbl.hpp"
#include "dsp/whistle.hpp"

namespace {

constexpr int kHoles = 12;
constexpr int kRecCols = 4 + 2 * kHoles;   // a play recorder row (vw_engine_rec_rows)
constexpr float kFingerMs = 2.f, kTail = 0.15f, kTailMs = 4.f;   // VW_FINGER_MS, VW_TAIL, VW_TAIL_MS
constexpr float kLiftT = -8.f, kLiftMax = 9.f;                     // VW_LIFT_T, VW_LIFT_MAX

float fingerStep(float c, float t, const float steps[2]) {   // vwFingerStep
    if (t > c) {
        float n = c + (c < kTail ? steps[1] : steps[0]);
        if (c < kTail && n > kTail) n = kTail;
        return std::fmin(t, n);
    }
    float n = c - (c > kTail ? steps[0] : steps[1]);
    if (c > kTail && n < kTail) n = kTail;
    return std::fmax(t, n);
}

// Drone settings as the page sends them (droneCfg()): the duduk's dam {on, level, note}, the cornemuse's
// drones {on, level, petitLevel}.
struct DroneCfg {
    bool on = false;
    float level = 0.f, petitLevel = 0.f;
    char note[9] = {};   // chart pattern: thumb x/h/o, then L1..R4 1 = closed
};

// One instrument as the worklet drives it: holes in the page's order, the page's breath, lip once per block.
struct Voice {
    virtual ~Voice() = default;
    virtual int numHoles() const = 0;
    virtual void setOpenness(int i, float o, bool force = false) = 0;
    virtual void setBreath(float b) = 0;   // once per block, the page's breath after its ramp
    virtual void setLip(float) {}          // once per block, after setBreath
    virtual void setGrowl(float) {}        // 0..1, once per block
    virtual void setDrone(const DroneCfg&) {}
    virtual float process() = 0;           // one model sample
    float gain = 0.0006f;
    bool lift = true;
    bool flue = false;
    // Reeds: how the page turns the WARBL's thumb and bell into its ten hole slots (dudukOpen).
    bool thumbLinear = false, bellPlayed = true;
    // Flue pipes (the page's sensors): the WARBL sensor of each model hole, 0 thumb, 1-7 L1-R4; empty for a
    // whistle, whose holes are L1-R4 in order.
    int numSensors = 0;
    std::array<int8_t, vw::kMaxHoles> sensor{};
    // Flue with a stopped foot (the willow flute, the page's controls.foot): the foot is one more slot after the
    // holes, its openness 1 - cover; the WARBL's bell coverage reaches the cover through the page's curve.
    bool foot = false;
    bool footShut = false;   // the page's footShut: the bell switch's state (Norm 2026-12-18: switching clanked)
    static constexpr int kFootPts = 16;
    int footN = 0;
    float footX[kFootPts] = {}, footY[kFootPts] = {};
    float footCover(float c) const {   // the page's vwCurve: piecewise linear, held inside the table's y range
        if (footN < 2) return 0.f;
        if (c < footX[0]) return footY[0];
        int i = 1;
        while (i < footN - 1 && !(c < footX[i])) ++i;
        float lo = footY[0], hi = footY[0];
        for (int k = 1; k < footN; ++k) { lo = std::fmin(lo, footY[k]); hi = std::fmax(hi, footY[k]); }
        const float v = footY[i - 1] + (footY[i] - footY[i - 1]) * (c - footX[i - 1]) / (footX[i] - footX[i - 1]);
        return std::fmin(hi, std::fmax(lo, v));
    }
};

struct FlueVoice final : Voice {
    vw::Whistle w;
    int numHoles() const override { return w.numHoles() + (foot ? 1 : 0); }
    void setOpenness(int i, float o, bool force) override {
        if (foot && i == w.numHoles()) w.setFootCover(1.f - o, force);
        else w.setOpenness(i, o, force);
    }
    void setBreath(float b) override { w.setBreath(b); }
    float process() override { return w.process(); }
};

// vwCurve over the normalised pad (vwBreathFn): piecewise linear, held inside the table's y range.
struct BreathCurve {
    static constexpr int kMax = 16;
    int n = 0;
    float x[kMax] = {}, y[kMax] = {}, pad = 1.25f, lo = 0.f, hi = 0.f;
    bool set(const std::vector<double>& v) {   // pad_max, then x0 y0 x1 y1 ...
        if (v.size() < 5 || (v.size() - 1) % 2 || (int)(v.size() - 1) / 2 > kMax || !(v[0] > 0)) return false;
        pad = (float)v[0];
        n = (int)(v.size() - 1) / 2;
        lo = 1e30f; hi = -1e30f;
        for (int i = 0; i < n; ++i) {
            x[i] = (float)v[1 + 2 * i]; y[i] = (float)v[2 + 2 * i];
            lo = std::fmin(lo, y[i]); hi = std::fmax(hi, y[i]);
            if (i > 0 && !(x[i] > x[i - 1])) return false;
        }
        return true;
    }
    float operator()(float b) const {
        const float u = std::fmax(0.f, b) / pad;
        if (u < x[0]) return y[0];
        int i = 1;
        while (i < n - 1 && !(u < x[i])) ++i;
        const float v = y[i - 1] + (y[i] - y[i - 1]) * (u - x[i - 1]) / (x[i] - x[i - 1]);
        return std::fmin(hi, std::fmax(lo, v));
    }
};

// ---- the duduk (VwDuduk)
constexpr float kDamBreath = 0.52f, kDamStart = 0.31f, kDamHoldS = 1.0f, kDudukSmoothS = 0.001f, kLipCents = 200.f;
constexpr int kLipCols = 8, kLipRows = 11, kForks = 8;

struct DudukSpec {
    vw::ReedGeometry g;
    vw::ReedParams rp;
    vw::ReedSettings s;
    int nDepths = 0;
    float depths[kLipCols] = {};
    float table[kLipRows][kLipCols] = {};
    int nForks = 0;
    bool forkOpen[kForks][vw::kMaxReedHoles] = {};
    float forkRow[kForks][kLipCols] = {};
};

struct DudukVoice final : Voice {
    DudukSpec sp;
    BreathCurve curve;
    vw::ReedInstrument m, dam;
    float kB = 0, sB1 = 0, sB2 = 0, modelBreath = 0;
    // The dam: a second duduk of the same make, held on one note (built when it starts, dropped when it is quiet).
    bool damLive = false, damOn = false;
    float damB = 0, dB1 = 0, dB2 = 0, damAmp = 0;
    int damHold = 0, damHoldN = 0;
    char damNote[9] = {};

    bool init(const DudukSpec& spec, const BreathCurve& c) {
        sp = spec; curve = c;
        if (!m.init(sp.g, sp.rp, sp.s)) return false;
        kB = (float)(1 - std::exp(-1.0 / (kDudukSmoothS * sp.s.sampleRate)));
        damHoldN = (int)std::lround(kDamHoldS * sp.s.sampleRate);
        return true;
    }
    int numHoles() const override { return m.numHoles(); }
    void setOpenness(int i, float o, bool force) override { m.setOpenness(i, o, force); }
    void setBreath(float b) override {
        modelBreath = curve(b);
        if (damLive) {
            if (modelBreath >= kDamStart) damHold = damHoldN;
            const float t = damOn && damHold > 0 ? kDamBreath : 0.f, d = t - damB;
            damB += std::fabs(d) <= 0.02f ? d : (d > 0 ? 0.02f : -0.02f);
            if (!damOn && damB == 0.f && dB2 < 1e-4f) damLive = false;
        }
    }
    void setDrone(const DroneCfg& c) override {
        bool ok = c.on && c.level > 0 && std::strchr("xho", c.note[0]) && c.note[0];
        for (int i = 1; ok && i < 8; ++i) ok = c.note[i] == '0' || c.note[i] == '1';
        ok = ok && c.note[8] == 0;
        damOn = ok;
        if (!ok) return;
        if (!damLive) {   // a new dam player (the audio thread: init allocates nothing)
            dam.init(sp.g, sp.rp, sp.s);
            damLive = true; damB = dB1 = dB2 = 0.f; damNote[0] = 0;
        }
        if (std::strcmp(damNote, c.note) != 0) {   // vwDudukPatternOpen
            float o[10];
            o[0] = c.note[0] == 'o' ? 1.f : 0.f; o[1] = c.note[0] == 'x' ? 0.f : 1.f;
            for (int i = 0; i < 7; ++i) o[2 + i] = c.note[1 + i] == '1' ? 0.f : 1.f;
            o[9] = 0.f;
            for (int i = 0; i < dam.numHoles() && i < 10; ++i) dam.setOpenness(i, o[i], true);
            std::memcpy(damNote, c.note, sizeof damNote);
        }
        damAmp = c.level * c.level;
    }
    float fingering() const {
        const int nh = m.numHoles();
        for (int i = 0; i < nh; ++i) {
            const float o = m.openness(i);
            if (o > 0.02f) return std::fmin(10.f, 10.f - i - 1 + o);
        }
        return 0.f;
    }
    const float* forkRow() const {
        const int nh = m.numHoles();
        for (int f = 0; f < sp.nForks; ++f) {
            int i = 0;
            while (i < nh && (m.openness(i) > 0.5f) == sp.forkOpen[f][i]) ++i;
            if (i == nh) return sp.forkRow[f];
        }
        return nullptr;
    }
    float lipAt(const float* row, float cents) const {
        const float* D = sp.depths;
        const int nd = sp.nDepths;
        if (cents <= D[0]) return 1.f + (row[0] - 1.f) * cents / D[0];
        for (int j = 1; j < nd; ++j)
            if (cents <= D[j]) return row[j - 1] + (row[j] - row[j - 1]) * (cents - D[j - 1]) / (D[j] - D[j - 1]);
        return row[nd - 1];
    }
    void setLip(float l) override {
        l = std::fmax(-1.f, std::fmin(1.f, std::isfinite(l) ? l : 0.f));
        float fr = 1.f, op = 1.f;
        if (l < 0 && sp.nDepths > 0) {
            const float cents = -l * kLipCents, k = fingering();
            const int k0 = (int)std::floor(k), k1 = std::min(10, k0 + 1);
            const float w = k - k0;
            if (const float* fork = forkRow()) fr = lipAt(fork, cents);
            else fr = lipAt(sp.table[k0], cents) * (1 - w) + lipAt(sp.table[k1], cents) * w;
        } else if (l >= 0) op = 1.f - 0.5f * l;
        m.setEmbouchure(op, fr);
    }
    float process() override {
        sB1 += kB * (modelBreath - sB1); sB2 += kB * (sB1 - sB2);
        if (modelBreath == 0.f && sB2 < 1e-7f) sB1 = sB2 = 0.f;
        m.setBreath(sB2);
        const float y = m.process();
        if (!damLive) return y;
        if (damHold > 0 && modelBreath < kDamStart) --damHold;
        dB1 += kB * (damB - dB1); dB2 += kB * (dB1 - dB2);
        dam.setBreath(dB2);
        return y + damAmp * dam.process();
    }
};

// ---- the cornemuse (VwCornemuse) and its drones (VwDrone)
constexpr float kDroneRef = 0.21f * 0.21f, kPetitDb = -8.f, kDroneHoldS = 1.0f, kDroneFadeS = 0.1f;
constexpr float kDroneBag[3] = {0.30f, 0.42f, 0.56f};

struct PipeSpec {
    bool present = false;
    vw::ChanterGeometry g;
    vw::DoubleReedParams rp;
    vw::ChanterSettings s;
    float rawPeak = 0.f, h1 = 0.f;
};

struct Drone {
    vw::Chanter m;
    float k = 0, target = 0, pa = 0, invKH = 0;
    bool init(const PipeSpec& p) {
        if (!m.init(p.g, p.rp, p.s)) return false;
        k = (float)(1 - std::exp(-1.0 / (0.015 * p.s.sampleRate)));
        target = pa = 0.f;
        invKH = 1.f / m.closingPressure();
        return true;
    }
    float process() {
        pa += (target - pa) * k;
        m.setBreath(pa * invKH);
        return m.process();
    }
};

float droneGain(float level, float chanterPeak, float dronePeak) {   // vwDroneGain
    return level > 0 && dronePeak > 0 ? kDroneRef * (level / 0.5f) * (level / 0.5f) * chanterPeak / dronePeak : 0.f;
}

struct CornemuseVoice final : Voice {
    PipeSpec main, grand, petitSpec;
    int nFinger = 0;
    float trim = 1.f;
    BreathCurve curve;
    vw::Chanter m;
    Drone drone, petit;
    bool droneLive = false, petitLive = false;
    float modelBreath = 0, droneAmp = 0, petitAmp = 0, dBag = 0, dGate = 0, fadeStep = 0;
    int dHold = 0, holdN = 0;

    bool init(const PipeSpec& mn, const PipeSpec& gr, const PipeSpec& pt, int fingerHoles, float droneTrim, const BreathCurve& c) {
        main = mn; grand = gr; petitSpec = pt; nFinger = fingerHoles; trim = droneTrim; curve = c;
        if (!m.init(main.g, main.rp, main.s)) return false;
        for (int i = nFinger; i < m.numHoles(); ++i) m.setOpenness(i, 1.f, true);   // vents: always open
        // The drones must build too (the page would play them), checked here on the main thread.
        if (grand.present && !drone.init(grand)) return false;
        if (petitSpec.present && !petit.init(petitSpec)) return false;
        holdN = (int)std::lround(kDroneHoldS * main.s.sampleRate);
        fadeStep = (float)(1.0 / (kDroneFadeS * main.s.sampleRate));
        return true;
    }
    int numHoles() const override { return 10; }
    void setOpenness(int i, float o, bool force) override {
        if (i == 1) m.setOpenness(0, o, force);                    // thumb
        else if (i >= 2 && i <= 8) m.setOpenness(i - 1, o, force);   // L1..R4
    }
    void setBreath(float b) override {
        modelBreath = curve(b);
        m.setBreath(modelBreath);
    }
    void setDrone(const DroneCfg& c) override {
        const float pl = c.petitLevel;
        const bool on = c.on && grand.present && c.level > 0;
        const bool pon = c.on && petitSpec.present && pl > 0;
        if (on && !droneLive) { drone.init(grand); drone.target = dBag; droneLive = true; }   // a new drone, silent
        if (!on) droneLive = false;
        if (pon && !petitLive) { petit.init(petitSpec); petit.target = dBag; petitLive = true; }
        if (!pon) petitLive = false;
        droneAmp = on ? trim * droneGain(c.level, main.rawPeak, grand.rawPeak) : 0.f;
        petitAmp = pon ? trim * droneGain(pl, main.rawPeak, grand.rawPeak) * std::pow(10.f, kPetitDb / 20.f) * grand.h1 / petitSpec.h1 : 0.f;
    }
    float process() override {
        const float y = m.process();
        if (!droneLive && !petitLive) return y;
        float out = y;
        const float kH = m.closingPressure();
        if (modelBreath >= kDroneBag[0]) {
            dHold = holdN; dGate = 1.f;
            dBag = std::fmin(kDroneBag[2], std::fmax(kDroneBag[1], modelBreath)) * kH;
        } else if (dHold > 0) --dHold;
        else if (dGate > 0 && (dGate -= fadeStep) <= 0) { dGate = 0.f; dBag = 0.f; }
        if (droneLive) { drone.target = dBag; out += dGate * droneAmp * drone.process(); }
        if (petitLive) { petit.target = dBag; out += dGate * petitAmp * petit.process(); }
        return out;
    }
};

// ---- the shawms (VwShawm): the lips play the reed
constexpr int kShawmStep = 16;
constexpr float kShawmOnset = 0.04f;
// At a register change the breath falls over this long before the dip, so the stop doesn't click (2027-01-01).
constexpr double kDipFallMs = 8;
// A note's start (2027-01-02): after the breath has been off for kQuietMs, the player has the lips ready before the
// tongue lets go, so for kStartMs the lips go straight to their place, no register dip (nothing is sounding to stop),
// and the breath reaches the reed within kRiseMs instead of moving at the lips' pace.
constexpr float kQuietPad = 0.05f, kQuietMs = 15.f, kStartMs = 30.f, kRiseMs = 6.f;
// Growl (web/chanter-model.js VW_GROWL_*): a hum shaking the mouth pressure on a sax's reed.
constexpr float kGrowlHz = 110.f, kGrowlDepth = 0.3f;

struct ShawmLips {
    float up[8] = {}, gap = 0, tilt = 0, ms = 0, low[2] = {}, high[2] = {}, dip[2] = {}, damp = 1, ramp[3][8] = {};   // ramp: stop, full, floor
    bool hasRamp = false;
    int rows = 0;
    float row[8][10] = {};
};

struct ShawmVoice final : Voice {
    ShawmLips L;
    vw::Chanter m;
    int nFinger = 0, n = 0;
    float padMax = 1.25f, pad = 0, lip = 0, k = 0, sr = 96000, cur[5] = {};
    bool firm = false, fresh = true;
    int dipN = 0;       // the breath's dip at a register change, steps left
    int fallN = 0, fallT = 1; float from = 0.f;   // the fall into the dip: steps left, its length, the breath it falls from
    int quiet = 1 << 20, since = 0;   // steps with the breath off, and steps since this note's breath came on
    float kRise = 1.f;

    bool init(const PipeSpec& p, const ShawmLips& lips, int fingerHoles, float pm) {
        L = lips; nFinger = fingerHoles; padMax = pm;
        if (!m.init(p.g, p.rp, p.s)) return false;
        for (int i = nFinger; i < m.numHoles(); ++i) m.setOpenness(i, 1.f, true);
        sr = p.s.sampleRate;
        k = (float)(1 - std::exp(-kShawmStep / (L.ms * 1e-3 * p.s.sampleRate)));
        kRise = (float)(1 - std::exp(-kShawmStep / (kRiseMs * 1e-3 * p.s.sampleRate)));
        return true;
    }
    int numHoles() const override { return 10; }
    void setOpenness(int i, float o, bool force) override { if (i >= 2 && i <= 8) m.setOpenness(i - 2, o, force); }
    void setBreath(float b) override { pad = std::fmin(1.f, std::fmax(0.f, b) / padMax); }
    void setLip(float l) override { lip = std::isfinite(l) ? std::fmax(-1.f, std::fmin(1.f, l)) : 0.f; }
    float fingers() const {
        for (int i = 0; i < nFinger; ++i) {
            const float o = m.openness(i);
            if (i == 0 && o < 0.6f && m.openness(1) < 0.02f) continue;
            if (o > 0.02f) return i + 1 - std::fmin(1.f, o);
        }
        return (float)nFinger;
    }
    void move() {
        const float x = pad + L.tilt * lip;
        const float kf = fingers();
        const int k0 = (int)std::floor(kf), k1 = std::min(nFinger, k0 + 1);
        const float w = kf - k0, up = L.up[k0] + (L.up[k1] - L.up[k0]) * w;
        const bool was = firm;
        if (x > up) firm = true; else if (x < up - L.gap) firm = false;
        const float stepMs = 1000.f * kShawmStep / sr;
        if (pad < kQuietPad) { if (quiet < 1 << 20) ++quiet; if (quiet * stepMs >= kQuietMs) since = 0; }
        else { quiet = 0; if (since < 1 << 20) ++since; }
        const bool starting = since * stepMs < kStartMs;
        if (firm != was && cur[4] > 0.3f && !starting) {
            fallN = fallT = (int)std::lround(kDipFallMs * 1e-3 * sr / kShawmStep); from = cur[4];
            dipN = (int)std::lround(L.dip[1] * 1e-3 * sr / kShawmStep) + fallN;
        }
        const int off = firm ? 5 : 0;
        float t[5];
        for (int j = 0; j < 5; ++j) t[j] = L.row[k0][off + j] + (L.row[k1][off + j] - L.row[k0][off + j]) * w;
        const float* q = firm ? L.high : L.low;
        t[4] *= std::fmin(1.f, pad / kShawmOnset) * (q[0] + (q[1] - q[0]) * std::fmin(1.f, pad / (firm ? 1.f : std::fmin(1.f, up))));
        if (L.hasRamp && !firm) {
            float r[3];
            for (int j = 0; j < 3; ++j) r[j] = L.ramp[j][k0] + (L.ramp[j][k1] - L.ramp[j][k0]) * w;
            if (pad < r[1]) {
                const float top = (L.row[k0][4] + (L.row[k1][4] - L.row[k0][4]) * w) * (q[0] + (q[1] - q[0]) * std::fmin(1.f, r[1] / std::fmin(1.f, up)));
                t[4] = pad < r[0] ? r[2] * pad / r[0] : r[2] + (top - r[2]) * std::pow((pad - r[0]) / (r[1] - r[0]), 1.5f);
            }
        }
        const float g = fresh ? 1.f : k;
        float before[4];
        for (int j = 0; j < 4; ++j) before[j] = cur[j];
        for (int j = 0; j < 4; ++j) cur[j] += (t[j] - cur[j]) * (starting ? 1.f : g);
        cur[4] += (t[4] - cur[4]) * (starting && !fresh && t[4] > cur[4] ? kRise : g);
        fresh = false;
        float damp = dipN > 0 ? L.damp : 1.f;
        if (dipN > 0) {
            --dipN;
            // The lips hold while the breath falls, then move at once, so they are there when the note restarts.
            for (int j = 0; j < 4; ++j) cur[j] = fallN > 1 ? before[j] : t[j];
            cur[4] = t[4] * L.dip[0];
            if (fallN > 0) { const float a = (float)--fallN / (float)fallT; cur[4] += (from - cur[4]) * a; damp = 1.f - (1.f - damp) * (1.f - a); }
        }
        m.setDamp(damp);
        m.setLips(cur[2], cur[0], cur[1], cur[3]);
        m.setBreath(cur[4]);
    }
    float process() override {
        if (n == 0) move();
        if (++n == kShawmStep) n = 0;
        return m.process();
    }
};

// ---- the saxophones (VwSax): one reed on a wide cone, linked pads, two octave holes on the thumb
constexpr int kSaxRows = 10;
constexpr float kSaxPadMs = 5.6f, kSaxLevelMs = 12.f;

struct SaxSpec {
    int pads = 0, rows = 0, first = 0, highFrom = 0;   // rows: bit 0 semis, 1 low, 2 high read
    int mask[vw::kChanterMaxHoles] = {}, vent[vw::kChanterMaxHoles] = {};
    bool shut[vw::kChanterMaxHoles] = {}, covered = true, have = false;
    float semi[3][kSaxRows] = {};
    float onset[2] = {}, breath[2] = {}, slope = 0, attack = 0, release = 0, dip[2] = {}, restDamp = 1, bend[2] = {}, level = 1;
};

struct SaxVoice final : Voice {
    SaxSpec S;
    vw::Chanter m;
    vw::DoubleReedParams rp;
    float volume = 0, padMax = 1.25f, sr = 96000, t[10] = {}, o[vw::kChanterMaxHoles] = {};
    float pad = 0, lip = 0, s = 0, h = 0, g = 0, cv = 1, lv = 0, kA = 0, kR = 0, kP = 0, kL = 0;
    bool on = false, oct = false, high = false, fresh = true;
    int n = 0, dipN = 0, fallN = 0, fallT = 1; float from = 0.f;

    bool init(const PipeSpec& p, const SaxSpec& spec, float pm) {
        S = spec; padMax = pm; rp = p.rp; volume = p.g.reedVolume; sr = p.s.sampleRate;
        if (!m.init(p.g, p.rp, p.s) || m.numHoles() != S.pads) return false;
        const auto k = [&](float ms) { return (float)(1 - std::exp(-kShawmStep / (ms * 1e-3 * sr))); };
        kA = k(S.attack); kR = k(S.release); kP = k(kSaxPadMs); kL = k(kSaxLevelMs);
        return true;
    }
    int numHoles() const override { return 10; }
    void setOpenness(int i, float v, bool) override { if (i >= 0 && i < 9) t[i] = v; }
    void setBreath(float b) override { pad = std::fmin(1.f, std::fmax(0.f, b) / padMax); }
    void setLip(float l) override { lip = std::isfinite(l) ? std::fmax(-1.f, std::fmin(1.f, l)) : 0.f; }
    float growl = 0.f, growlNow = 0.f; double hum = 0, drift = 0;
    void setGrowl(float x) override { growl = std::isfinite(x) ? std::fmax(0.f, std::fmin(1.f, x)) : 0.f; }
    int vents() const { return oct ? (high ? 2 : 1) : 0; }
    void move() {
        const float u = (t[0] + t[1]) / 2;
        const int was = vents();
        if (S.covered ? u < 0.35f : u > 0.65f) oct = true; else if (S.covered ? u > 0.65f : u < 0.35f) oct = false;
        const float hf = t[2 + S.highFrom];
        if (hf > 0.6f) high = true; else if (hf < 0.4f) high = false;
        // Only the octave key needs the note restarted; the change from one octave vent to the other is silent.
        if ((vents() == 0) != (was == 0) && on) {
            fallN = fallT = (int)std::lround(kDipFallMs * 1e-3 * sr / kShawmStep); from = g;
            dipN = (int)std::lround(S.dip[0] * 1e-3 * sr / kShawmStep) + fallN;
        }
        const float kp = fresh ? 1.f : kP, so = oct ? 1.f : 0.f, ho = high ? 1.f : 0.f;
        s += (so - s) * kp; h += (ho - h) * kp;
        if (std::fabs(s - so) < 0.004f) s = so;
        if (std::fabs(h - ho) < 0.004f) h = ho;
        int row = -1;
        for (int i = 0; i < S.pads; ++i) {
            float v = 1.f;
            if (S.vent[i]) v = s * (S.vent[i] == 2 ? h : 1 - h);
            else {
                for (int j = 0; j < 7; ++j) if (S.mask[i] >> j & 1) v = std::fmin(v, t[2 + j]);
                if (S.shut[i]) v *= 1 - s;
            }
            if (v != o[i] || fresh) { o[i] = v; m.setOpenness(i, v, fresh); }
            if (!S.vent[i] && row < 0 && (v > 0.5f || (S.shut[i] && s > 0.5f && !(t[2] < 0.5f || t[3] < 0.5f)))) row = i - S.first;
        }
        row = row < 0 ? kSaxRows - 1 : std::min(kSaxRows - 1, row);
        const float semi = S.semi[0][row] + (oct ? 12.f : 0.f);
        if (pad > S.onset[0]) on = true; else if (pad < S.onset[1]) on = false;
        const float x = std::fmin(1.f, std::fmax(0.f, (pad - S.onset[0]) / (1 - S.onset[0])));
        const float tg = on ? S.breath[0] + (S.breath[1] - S.breath[0]) * x + S.slope * (semi - 12) : 0.f;
        g += (tg - g) * (tg > g ? kA : kR);
        cv += (S.semi[oct ? 2 : 1][row] * (1 - (lip > 0 ? S.bend[0] : S.bend[1]) * lip) - cv) * kp;
        lv += (S.level + (1 - S.level) * x - lv) * (fresh ? 1.f : kL);
        fresh = false;
        float damp = dipN > 0 ? S.dip[1] : (!on && g < 0.12f ? S.restDamp : 1.f), blow = dipN > 0 ? 0.f : g;
        if (dipN > 0) {
            --dipN;
            if (fallN > 0) { const float a = (float)--fallN / (float)fallT; blow = from * a; damp = 1.f - (1.f - S.dip[1]) * (1.f - a); }
        }
        m.setDamp(damp);
        m.setLips(rp.opening, rp.freqHz, rp.q, volume * cv);
        growlNow += (growl - growlNow) * kL;
        if (growlNow > 0.001f) {
            const double dt = kShawmStep / sr, two = 2 * 3.141592653589793;
            drift += two * 4.7 * dt; if (drift > two) drift -= two;
            hum += two * kGrowlHz * (1 + 0.025 * std::sin(drift)) * dt; if (hum > two) hum -= two;
            blow *= 1.f + kGrowlDepth * growlNow * (float)std::sin(hum);
        }
        m.setBreath(blow);
    }
    float process() override {
        if (n == 0) move();
        if (++n == kShawmStep) n = 0;
        return m.process() * lv;
    }
};

int64_t nowNs() {
    return std::chrono::duration_cast<std::chrono::nanoseconds>(std::chrono::steady_clock::now().time_since_epoch()).count();
}

constexpr int64_t kWarblLiveNs = 100000000;   // the WARBL's controls count while it sent something in the last 100 ms

}  // namespace

// The page's VwShift (web/midi-keys.js): plays a source at `ratio` times its own speed (cubic interpolation).
// Until a ratio other than 1 is asked for it passes the source straight through, sample for sample.
struct Shift {
    double v[4] = {0, 0, 0, 0}, t = 0, r = 1;
    bool on = false, first = false;
    template <class Source> void pull(Source& source) { v[0] = v[1]; v[1] = v[2]; v[2] = v[3]; v[3] = source(); }
    template <class Source> float step(Source& source, double ratio, double k) {
        if (!on) {
            if (ratio == 1) { pull(source); return (float)v[3]; }
            on = true; first = true; r = 1; t = 0;
            pull(source); pull(source); pull(source);
        }
        r += (ratio - r) * k;
        if (first) first = false;
        else { t += r; while (t >= 1) { pull(source); t -= 1; } }
        return (float)(v[1] + 0.5 * t * (v[2] - v[0] + t * (2 * v[0] - 5 * v[1] + 4 * v[2] - v[3] + t * (3 * (v[1] - v[2]) + v[3] - v[0]))));
    }
};

struct vw_warbl {
    // Main thread writes, MIDI thread reads.
    std::atomic<bool> on{false};
    std::atomic<bool> resetReq{false};
    std::atomic<double> gain{0.75}, gate{8.0}, maxBreath{1.25};

    // MIDI thread only.
    vw::WarblInput input;

    // MIDI thread writes, audio thread reads.
    std::atomic<float> open[vw::kWarblWhistleHoles];
    std::atomic<float> breath{0.f};
    std::atomic<float> thumb{1.f}, bell{1.f};   // coverage, for the reeds
    std::atomic<int64_t> lastNs{0};
    std::atomic<bool> calibrated{false};

    // Timing. stampNs: arrival of the oldest control not yet played (0: none). The audio thread takes it at
    // the start of a block and adds the delay to the sums; the main thread reads and clears them.
    std::atomic<int64_t> stampNs{0};
    std::atomic<int64_t> sumNs{0}, maxNs{0};
    std::atomic<int> count{0}, samples{0};
    // Arrival time of recent stream samples by sequence number, for the page's controls.
    static constexpr int kRing = 128;
    std::atomic<int> ringSeq[kRing];
    std::atomic<int64_t> ringNs[kRing];

    vw_warbl() {
        for (auto& o : open) o.store(1.f);
        for (auto& r : ringSeq) r.store(-1);
        for (auto& r : ringNs) r.store(0);
    }

    void stamp(int64_t t) {
        int64_t expected = 0;
        stampNs.compare_exchange_strong(expected, t, std::memory_order_acq_rel);
    }

    // Audio thread, at the start of a block.
    void played(int64_t now) {
        const int64_t t = stampNs.exchange(0, std::memory_order_acq_rel);
        if (t <= 0 || t > now) return;
        const int64_t d = now - t;
        sumNs.fetch_add(d, std::memory_order_relaxed);
        count.fetch_add(1, std::memory_order_relaxed);
        int64_t m = maxNs.load(std::memory_order_relaxed);
        while (d > m && !maxNs.compare_exchange_weak(m, d, std::memory_order_relaxed)) {}
    }
};

struct vw_engine {
    double fs = 48000;
    int factor = 2;
    float fSteps[2] = {0, 0};

    // Main thread: the instrument being built.
    vw::Geometry g;
    vw::Settings s;
    int stagedHoles = 0;
    int stagedSensors = 0;
    std::array<int8_t, vw::kMaxHoles> stagedSensor{};
    int stagedFootSensor = -1, stagedFootN = 0;
    float stagedFootX[Voice::kFootPts] = {}, stagedFootY[Voice::kFootPts] = {};

    // Hand-over: main thread stores a new voice in `pending`; the audio thread takes it, and leaves the
    // old one in `retired` for the main thread to free. `clearReq` asks the audio thread to drop its voice.
    std::atomic<Voice*> pending{nullptr};
    std::atomic<Voice*> retired{nullptr};
    std::atomic<bool> clearReq{false};
    std::atomic<bool> active{false};
    // Health, for the main thread's watchdog (vw_engine_health): frames rendered so far, and whether the
    // instrument or the room has put out a non-finite sample (then silenced here until the main thread rebuilds it).
    std::atomic<uint64_t> rendered{0};
    std::atomic<int> badVoice{0}, badRoom{0};

    // Room: the same hand-over. A room change fades the old wet sound out first (as the page does).
    std::atomic<vw::RoomConvolver*> roomPending{nullptr};
    std::atomic<vw::RoomConvolver*> roomRetired{nullptr};
    std::atomic<bool> roomClearReq{false};
    vw::RoomConvolver* room = nullptr;
    float roomG = 0.f, kOut = 0, kIn = 0;

    // Controls (main thread writes, audio thread reads).
    std::atomic<float> tHoles[kHoles];
    std::atomic<float> tBreath{0.f};
    std::atomic<float> tLip{0.f};
    std::atomic<float> tGrowl{0.f};
    std::atomic<float> tRatio{1.f};
    std::atomic<bool> mute{false};
    // Drone settings: written whole on the main thread, then `droneVer` bumped; the audio thread applies them
    // at the start of a block when the version moved (and to every new instrument).
    std::atomic<bool> dOn{false};
    std::atomic<float> dLevel{0.f}, dPetit{0.f};
    std::atomic<uint64_t> dNote{0};
    std::atomic<int> droneVer{0};
    DroneCfg lastDrone;     // main thread: the last settings sent, so repeats change nothing
    bool haveDrone = false;
    std::atomic<vw_warbl*> warbl{nullptr};

    // Audio thread state.
    Voice* cur = nullptr;
    int droneSeen = -1;
    float cHoles[kHoles];
    float cBreath = 0.f;
    float env = 0.f, lg = 0.f, kA = 0, kR = 0, kG = 0;
    Shift shift;
    double kS = 0;

    // Play recorder (vw_engine_rec_*): the main thread sizes the buffers and reads them; the audio thread fills
    // them while recOn, within their size, and never allocates. recBusy is up for the whole of each audio block,
    // so a stop can wait until the block in flight is done.
    std::atomic<bool> recOn{false}, recBusy{false};
    std::vector<float> recAudio, recRows;
    std::atomic<int> recAudioN{0}, recRowN{0};
    int64_t recFrame = 0, recLastRow = 0;
};

static void freeRetired(vw_engine* e) {
    if (Voice* r = e->retired.exchange(nullptr, std::memory_order_acq_rel)) delete r;
    if (vw::RoomConvolver* r = e->roomRetired.exchange(nullptr, std::memory_order_acq_rel)) delete r;
}

extern "C" {

vw_engine* vw_engine_create(double sampleRate) {
    auto* e = new vw_engine();
    e->fs = sampleRate > 0 ? sampleRate : 48000;
    e->factor = std::max(1, (int)std::lround(96000.0 / e->fs));
    const double mfs = e->fs * e->factor;
    e->fSteps[0] = (float)(1.0 / (kFingerMs * 1e-3 * mfs));
    e->fSteps[1] = (float)(kTail / (kTailMs * 1e-3 * mfs));
    e->kA = (float)(1 - std::exp(-1 / (0.010 * e->fs)));
    e->kR = (float)(1 - std::exp(-1 / (0.150 * e->fs)));
    e->kG = (float)(1 - std::exp(-1 / (0.030 * e->fs)));
    e->kOut = (float)(1 - std::exp(-1 / (0.030 * e->fs)));   // page: old room out with a 30 ms time constant,
    e->kIn = (float)(1 - std::exp(-1 / (0.050 * e->fs)));    // the new one in with 50 ms
    e->kS = 1 - std::exp(-1 / (0.003 * e->fs));
    for (int i = 0; i < kHoles; ++i) { e->tHoles[i].store(i == 6 ? 1.f : 0.f); e->cHoles[i] = i == 6 ? 1.f : 0.f; }
    return e;
}

void vw_engine_destroy(vw_engine* e) {
    if (!e) return;
    delete e->pending.exchange(nullptr);
    delete e->retired.exchange(nullptr);
    delete e->cur;
    delete e->roomPending.exchange(nullptr);
    delete e->roomRetired.exchange(nullptr);
    delete e->room;
    delete e;
}

void vw_engine_flue_begin(vw_engine* e) {
    e->g = vw::Geometry();
    e->s = vw::Settings();
    e->stagedHoles = 0;
    e->stagedSensors = 0;
    e->stagedFootSensor = -1;
    e->stagedFootN = 0;
}

void vw_engine_flue_param(vw_engine* e, const char* name, double v) {
    if (!name || !std::isfinite(v)) return;
    const float f = (float)v;
    struct { const char* k; float* p; } floats[] = {
        {"boreRadius", &e->g.boreRadius}, {"length", &e->g.length}, {"windowLength", &e->g.windowLength},
        {"windowWidth", &e->g.windowWidth}, {"windowWall", &e->g.windowWall}, {"windowScale", &e->g.windowScale},
        {"tempC", &e->s.tempC}, {"dispersion", &e->s.dispersion}, {"footLoss", &e->s.footLoss},
        {"lossRefHz", &e->s.lossRefHz}, {"levelComp", &e->s.levelComp}, {"vortexLoss", &e->s.vortexLoss},
        {"jetRatio", &e->s.jetRatio}, {"jetReflection", &e->s.jetReflection}, {"jetGain", &e->s.jetGain},
        {"noiseGain", &e->s.noiseGain}, {"jetOffset", &e->s.jetOffset}, {"jetCutoffHz", &e->s.jetCutoffHz},
        {"jetStrouhal", &e->s.jetStrouhal}, {"maxPressurePa", &e->s.maxPressurePa}, {"breathPower", &e->s.breathPower}, {"jetDelayRise", &e->s.jetDelayRise},
        {"wallLoss", &e->s.wallLoss}, {"fingerLoss", &e->s.fingerLoss}, {"breathOffset", &e->s.breathOffset}, {"breathStart", &e->s.breathStart}, {"breathFrom", &e->s.breathFrom},
        {"breathLin", &e->s.breathLin}, {"breathQuad", &e->s.breathQuad}, {"jetOnset", &e->s.jetOnset},
        {"jetPostRatio", &e->s.jetPostRatio},   // Generation D's refit jet (2026-12-19)
    };
    for (auto& x : floats) if (std::strcmp(name, x.k) == 0) { *x.p = f; return; }
    if ((std::strncmp(name, "profileX", 8) == 0 || std::strncmp(name, "profileR", 8) == 0) && name[8] >= '0' && name[8] <= '9') {
        const int i = std::atoi(name + 8);   // a conical bore's profile point (2026-12-31)
        if (i >= 0 && i < vw::kMaxProfile) {
            (name[7] == 'X' ? e->g.profileX : e->g.profileR)[i] = f;
            if (i + 1 > e->g.numProfile) e->g.numProfile = i + 1;
        }
        return;
    }
    if (std::strcmp(name, "jetLpOrder") == 0) e->s.jetLpOrder = (int)v;
    else if (std::strcmp(name, "jetModel") == 0) e->s.jetModel = (int)v;
    else if (std::strcmp(name, "radiation") == 0) e->s.radiation = v != 0;
    else if (std::strcmp(name, "wallReleaseOnly") == 0) e->s.wallReleaseOnly = v != 0;
    else if (std::strcmp(name, "outputPressure") == 0) e->s.outputPressure = v != 0;   // the three-hole pipes (2026-12-19)
    else if (std::strcmp(name, "outputFlow") == 0) e->s.outputFlow = v != 0;   // Generation D (2026-12-19)
    else if (std::strcmp(name, "jetPolesOnDeflection") == 0) e->s.jetPolesOnDeflection = (int)v;
    else if (std::strncmp(name, "sensor", 6) == 0 && name[6] >= '0' && name[6] <= '9') {   // a pipe: sensor<i> = WARBL sensor of hole i
        const int i = std::atoi(name + 6);
        if (i >= 0 && i < vw::kMaxHoles && v >= 0 && v <= vw::kWarblWhistleHoles) {
            e->stagedSensor[i] = (int8_t)v;
            if (i + 1 > e->stagedSensors) e->stagedSensors = i + 1;
        }
    }
    else if (std::strcmp(name, "footSensor") == 0) e->stagedFootSensor = (int)v;   // the willow flute: 8 = bell
    else if ((std::strncmp(name, "footX", 5) == 0 || std::strncmp(name, "footY", 5) == 0) && name[5] >= '0' && name[5] <= '9') {
        const int i = std::atoi(name + 5);
        if (i >= 0 && i < Voice::kFootPts) {
            (name[4] == 'X' ? e->stagedFootX : e->stagedFootY)[i] = f;
            if (i + 1 > e->stagedFootN) e->stagedFootN = i + 1;
        }
    }
}

void vw_engine_flue_hole(vw_engine* e, int i, double pos, double radius, double chimney) {
    if (i < 0 || i >= vw::kMaxHoles) return;
    e->g.holePos[i] = (float)pos;
    e->g.holeRadius[i] = (float)radius;
    e->g.chimney[i] = (float)chimney;
    if (i + 1 > e->stagedHoles) e->stagedHoles = i + 1;
}

int vw_engine_flue_commit(vw_engine* e, double rawGain, int wallMode, double wallScale) {
    freeRetired(e);
    e->g.numHoles = e->stagedHoles;
    e->s.sampleRate = (float)(e->fs * e->factor);
    auto v = std::make_unique<FlueVoice>();
    v->flue = true;
    if (!v->w.init(e->g, e->s)) return 0;
    if (wallMode == 1) v->w.setWallLoss((float)wallScale, true);       // vwMakeVariant 'release'
    else if (wallMode == 2) v->w.setWallLoss((float)wallScale, false);
    v->gain = (float)(0.0006 * rawGain);
    v->lift = true;
    if (e->stagedSensors) {   // a pipe: every hole needs its sensor
        if (e->stagedSensors != e->g.numHoles) return 0;
        v->numSensors = e->stagedSensors;
        v->sensor = e->stagedSensor;
    }
    if (e->stagedFootSensor >= 0) {   // a stopped foot: on the bell (the only sensor the page gives it), with its curve
        if (e->stagedFootSensor != 8 || e->stagedFootN < 2) return 0;
        for (int i = 0; i < e->stagedFootN; ++i)
            if ((i > 0 && !(e->stagedFootX[i] > e->stagedFootX[i - 1])) || !(e->stagedFootY[i] >= 0.f && e->stagedFootY[i] <= 1.f)) return 0;
        v->foot = true;
        v->footN = e->stagedFootN;
        std::copy(e->stagedFootX, e->stagedFootX + v->footN, v->footX);
        std::copy(e->stagedFootY, e->stagedFootY + v->footN, v->footY);
    }
    // Start with the fingers where they are now (the audio thread's current openness is close enough).
    for (int i = 0; i < v->numHoles(); ++i) v->setOpenness(i, e->tHoles[i].load(std::memory_order_relaxed), true);
    delete e->pending.exchange(v.release());   // an instrument the audio thread never took
    e->clearReq.store(false);
    return 1;
}

// Reed instruments from the page's text (vwNativeText in web/instrument-loader.js): one line per item, a key
// then numbers, lengths in metres. See vw_engine.h.
static bool parseNums(std::istringstream& in, std::vector<double>& v) {
    v.clear();
    double x;
    while (in >> x) {
        if (!std::isfinite(x)) return false;
        v.push_back(x);
    }
    return true;
}

int vw_engine_load(vw_engine* e, const char* text) {
    freeRetired(e);
    if (!text) return 0;
    const float mfs = (float)(e->fs * e->factor);
    std::istringstream all(text);
    std::string line, kind;
    double gain = 1;
    BreathCurve curve;
    bool haveCurve = false;
    auto duduk = std::make_unique<DudukSpec>();
    duduk->s.sampleRate = mfs;
    PipeSpec pipes[3];   // main, drone, petit
    ShawmLips lips;
    SaxSpec sax;
    for (auto& q : pipes) { q.s.sampleRate = mfs; q.g.mergeCylinders = true; }
    bool thumbLinear = false, bellPlayed = true;
    int part = 0, fingers = 0, rows = 0;
    float trim = 1.f;
    std::vector<double> v;
    while (std::getline(all, line)) {
        std::istringstream in(line);
        std::string key;
        if (!(in >> key) || key[0] == '#') continue;
        if (key == "kind") { in >> kind; continue; }
        if (key == "part") {
            std::string w; in >> w;
            part = w == "drone" ? 1 : w == "petit" ? 2 : 0;
            pipes[part].present = true;
            continue;
        }
        if (key == "fork") {
            std::string pat; in >> pat;
            if (!parseNums(in, v) || duduk->nForks >= kForks || (int)v.size() != duduk->nDepths) return 0;
            const int f = duduk->nForks++;
            for (int i = 0; i < (int)pat.size() && i < vw::kMaxReedHoles; ++i) duduk->forkOpen[f][i] = pat[i] == 'o';
            for (size_t j = 0; j < v.size(); ++j) duduk->forkRow[f][j] = (float)v[j];
            continue;
        }
        if (!parseNums(in, v)) return 0;
        const auto need = [&](size_t n) { return v.size() == n; };
        PipeSpec& P = pipes[part];
        if (key == "gain" && need(1)) gain = v[0];
        else if (key == "breath") { if (!curve.set(v)) return 0; haveCurve = true; }
        else if (key == "temp" && need(1)) { duduk->s.tempC = (float)v[0]; P.s.tempC = (float)v[0]; }
        else if (key == "bore" && need(4)) {
            duduk->g.boreRadius = (float)v[0]; duduk->g.length = (float)v[1];
            duduk->g.reedLength = (float)v[2]; duduk->g.reedVolume = (float)v[3];
        } else if (key == "hole" && need(3)) {
            if (kind == "duduk") {
                auto& g = duduk->g;
                if (g.numHoles >= vw::kMaxReedHoles) return 0;
                g.holePos[g.numHoles] = (float)v[0]; g.holeRadius[g.numHoles] = (float)v[1]; g.chimney[g.numHoles] = (float)v[2];
                ++g.numHoles;
            } else {
                auto& g = P.g;
                if (g.numHoles >= vw::kChanterMaxHoles) return 0;
                g.holePos[g.numHoles] = (float)v[0]; g.holeRadius[g.numHoles] = (float)v[1]; g.chimney[g.numHoles] = (float)v[2];
                ++g.numHoles;
            }
        } else if (key == "reed" && need(5)) {
            auto& r = duduk->rp;
            r.opening = (float)v[0]; r.stiffness = (float)v[1]; r.freqHz = (float)v[2]; r.q = (float)v[3]; r.width = (float)v[4];
        } else if (key == "lipDepths" && v.size() >= 1 && v.size() <= (size_t)kLipCols) {
            duduk->nDepths = (int)v.size();
            for (size_t j = 0; j < v.size(); ++j) duduk->depths[j] = (float)v[j];
        } else if (key == "lipRow") {
            if (rows >= kLipRows || (int)v.size() != duduk->nDepths) return 0;
            for (size_t j = 0; j < v.size(); ++j) duduk->table[rows][j] = (float)v[j];
            ++rows;
        } else if (key == "profile" && v.size() >= 4 && v.size() % 2 == 0 && v.size() / 2 <= (size_t)vw::kChanterMaxProfile) {
            P.g.numProfile = (int)v.size() / 2;
            for (int i = 0; i < P.g.numProfile; ++i) { P.g.profX[i] = (float)v[2 * i]; P.g.profR[i] = (float)v[2 * i + 1]; }
        } else if (key == "cavity" && need(2)) { P.g.reedVolume = (float)v[0]; P.g.maxStep = (float)v[1]; }
        else if (key == "dreed" && need(7)) {
            auto& r = P.rp;
            r.opening = (float)v[0]; r.stiffness = (float)v[1]; r.freqHz = (float)v[2]; r.q = (float)v[3]; r.width = (float)v[4];
            r.stapleArea = (float)v[5]; r.recovery = (float)v[6];
        } else if (key == "peak" && need(2)) { P.rawPeak = (float)v[0]; P.h1 = (float)v[1]; }
        else if (key == "fingers" && need(1)) fingers = (int)v[0];
        else if (key == "trim" && need(1)) trim = (float)v[0];
        else if (key == "lips" && need(9)) {
            lips.gap = (float)v[0]; lips.tilt = (float)v[1]; lips.ms = (float)v[2];
            lips.low[0] = (float)v[3]; lips.low[1] = (float)v[4]; lips.high[0] = (float)v[5]; lips.high[1] = (float)v[6];
            lips.dip[0] = (float)v[7]; lips.dip[1] = (float)v[8];
        } else if (key == "lipsRamp" && need(24)) {
            for (int j = 0; j < 24; ++j) { if (!(v[j] > 0)) return 0; lips.ramp[j / 8][j % 8] = (float)v[j]; }
            for (int j = 0; j < 8; ++j) if (!(lips.ramp[1][j] > lips.ramp[0][j])) return 0;
            lips.hasRamp = true;
        } else if (key == "lipsDamp" && need(1)) {
            if (!(v[0] >= 0 && v[0] <= 1)) return 0;
            lips.damp = (float)v[0];
        } else if (key == "lipsUp" && need(8)) {
            for (int j = 0; j < 8; ++j) { if (!(v[j] > 0)) return 0; lips.up[j] = (float)v[j]; }
        } else if (key == "lipsRow" && need(10) && lips.rows < 8) {
            for (int j = 0; j < 10; ++j) { if (!(v[j] > 0)) return 0; lips.row[lips.rows][j] = (float)v[j]; }
            ++lips.rows;
        }
        else if (key == "saxPad" && need(3) && sax.pads < vw::kChanterMaxHoles) {   // finger mask, shut by the octave key, vent
            const int i = sax.pads++;
            sax.mask[i] = (int)v[0]; sax.shut[i] = v[1] != 0; sax.vent[i] = (int)v[2];
            if (sax.mask[i] < 0 || sax.mask[i] > 127 || sax.vent[i] < 0 || sax.vent[i] > 2) return 0;
        } else if (key == "saxRow" && need(kSaxRows + 1) && v[0] >= 0 && v[0] <= 2) {
            const int r = (int)v[0];
            for (int j = 0; j < kSaxRows; ++j) { if (!(v[j + 1] >= 0)) return 0; sax.semi[r][j] = (float)v[j + 1]; }
            sax.rows |= 1 << r;
        } else if (key == "sax" && need(16)) {
            sax.first = (int)v[0]; sax.highFrom = (int)v[1]; sax.covered = v[2] != 0;
            sax.onset[0] = (float)v[3]; sax.onset[1] = (float)v[4]; sax.breath[0] = (float)v[5]; sax.breath[1] = (float)v[6]; sax.slope = (float)v[7];
            sax.attack = (float)v[8]; sax.release = (float)v[9]; sax.dip[0] = (float)v[10]; sax.dip[1] = (float)v[11]; sax.restDamp = (float)v[12];
            sax.bend[0] = (float)v[13]; sax.bend[1] = (float)v[14]; sax.level = (float)v[15];
            sax.have = sax.first >= 0 && sax.highFrom >= 0 && sax.highFrom < 7 && sax.attack > 0 && sax.release > 0 && sax.onset[0] < 1;
        }
        else if (key == "warbl" && need(2)) { thumbLinear = v[0] != 0; bellPlayed = v[1] != 0; }
        else return 0;   // a line this engine doesn't know: refuse rather than play something else
    }
    if (!haveCurve || !(gain > 0)) return 0;
    std::unique_ptr<Voice> voice;
    if (kind == "duduk") {
        if (duduk->g.numHoles < 1 || (duduk->nDepths > 0 && rows != kLipRows)) return 0;   // the page fingers its holes
        auto d = std::make_unique<DudukVoice>();
        if (!d->init(*duduk, curve)) return 0;
        voice = std::move(d);
    } else if (kind == "cornemuse") {
        pipes[0].present = true;
        if (fingers < 1 || fingers > pipes[0].g.numHoles) return 0;
        if (pipes[2].present && !(pipes[1].present && pipes[2].h1 > 0)) return 0;
        auto c = std::make_unique<CornemuseVoice>();
        if (!c->init(pipes[0], pipes[1], pipes[2], fingers, trim, curve)) return 0;
        voice = std::move(c);
    } else if (kind == "shawm") {
        if (fingers != 7 || pipes[0].g.numHoles < 7 || lips.rows != 8 || !(lips.ms > 0) || !(lips.up[0] > 0) || !(lips.gap > 0)) return 0;
        auto c = std::make_unique<ShawmVoice>();
        if (!c->init(pipes[0], lips, fingers, curve.pad)) return 0;
        voice = std::move(c);
    } else if (kind == "sax") {
        if (!sax.have || sax.rows != 7 || sax.pads != pipes[0].g.numHoles) return 0;
        auto c = std::make_unique<SaxVoice>();
        if (!c->init(pipes[0], sax, curve.pad)) return 0;
        voice = std::move(c);
    } else {
        return 0;
    }
    voice->gain = (float)(0.0006 * gain);
    voice->lift = false;   // the worklet lifts the whistles only
    voice->thumbLinear = thumbLinear;
    voice->bellPlayed = bellPlayed;
    for (int i = 0; i < voice->numHoles(); ++i) voice->setOpenness(i, e->tHoles[i].load(std::memory_order_relaxed), true);
    delete e->pending.exchange(voice.release());
    e->clearReq.store(false);
    return 1;
}

void vw_engine_set_lip(vw_engine* e, float lip) {
    if (std::isfinite(lip)) e->tLip.store(lip < -1.f ? -1.f : (lip > 1.f ? 1.f : lip), std::memory_order_relaxed);
}

void vw_engine_set_drone(vw_engine* e, int on, double level, double petitLevel, const char* note) {
    DroneCfg c;
    c.on = on != 0;
    c.level = std::isfinite(level) && level > 0 ? (float)level : 0.f;
    c.petitLevel = std::isfinite(petitLevel) && petitLevel > 0 ? (float)petitLevel : 0.f;
    if (note) { std::strncpy(c.note, note, 8); c.note[8] = 0; if (std::strlen(note) > 8) c.note[0] = 0; }
    const DroneCfg& o = e->lastDrone;
    if (e->haveDrone && o.on == c.on && o.level == c.level && o.petitLevel == c.petitLevel && std::strcmp(o.note, c.note) == 0) return;
    e->lastDrone = c;
    e->haveDrone = true;
    uint64_t nb = 0;
    std::memcpy(&nb, c.note, 8);
    e->dOn.store(c.on, std::memory_order_relaxed);
    e->dLevel.store(c.level, std::memory_order_relaxed);
    e->dPetit.store(c.petitLevel, std::memory_order_relaxed);
    e->dNote.store(nb, std::memory_order_relaxed);
    e->droneVer.fetch_add(1, std::memory_order_release);
}

void vw_engine_clear(vw_engine* e) {
    freeRetired(e);
    delete e->pending.exchange(nullptr);
    e->clearReq.store(true);
}

void vw_engine_set_hole(vw_engine* e, int i, float o) {
    if (i < 0 || i >= kHoles || !std::isfinite(o)) return;
    e->tHoles[i].store(o < 0.f ? 0.f : (o > 1.f ? 1.f : o), std::memory_order_relaxed);
}

void vw_engine_set_breath(vw_engine* e, float b) {
    if (!std::isfinite(b)) return;
    e->tBreath.store(b < 0.f ? 0.f : b, std::memory_order_relaxed);
}

void vw_engine_set_growl(vw_engine* e, float g) {
    if (!std::isfinite(g)) return;
    e->tGrowl.store(g < 0.f ? 0.f : (g > 1.f ? 1.f : g), std::memory_order_relaxed);
}

void vw_engine_set_ratio(vw_engine* e, float r) {
    if (!std::isfinite(r)) return;
    e->tRatio.store(r < 0.25f ? 0.25f : (r > 4.f ? 4.f : r), std::memory_order_relaxed);
}

int vw_engine_set_room(vw_engine* e, double t60, double wet, double pre) {
    freeRetired(e);
    if (!(t60 > 0 && wet > 0)) {
        delete e->roomPending.exchange(nullptr);
        e->roomClearReq.store(true);
        return 1;
    }
    auto r = std::make_unique<vw::RoomConvolver>();
    vw::RoomSpec spec;
    spec.t60 = t60; spec.wet = wet; spec.pre = pre;
    if (!r->init(e->fs, spec)) return 0;
    e->roomClearReq.store(false);
    delete e->roomPending.exchange(r.release());
    return 1;
}

void vw_engine_set_mute(vw_engine* e, int m) { e->mute.store(m != 0, std::memory_order_relaxed); }

void vw_engine_collect(vw_engine* e) { freeRetired(e); }

int vw_engine_health(vw_engine* e, uint64_t* rendered) {
    if (rendered) *rendered = e->rendered.load(std::memory_order_relaxed);
    return (e->badVoice.exchange(0, std::memory_order_relaxed) ? 1 : 0) | (e->badRoom.exchange(0, std::memory_order_relaxed) ? 2 : 0);
}

int vw_engine_rec_start(vw_engine* e, double seconds) {
    if (e->recOn.load() || !(seconds > 0)) return 0;
    e->recAudio.assign((size_t)(seconds * e->fs), 0.f);
    e->recRows.assign((size_t)(seconds / 0.002 + 16) * kRecCols, 0.f);
    e->recAudioN.store(0); e->recRowN.store(0);
    e->recFrame = 0; e->recLastRow = -(int64_t)e->fs;
    e->recOn.store(true);
    return 1;
}

int vw_engine_rec_stop(vw_engine* e) {
    e->recOn.store(false);
    for (int i = 0; i < 2000 && e->recBusy.load(); ++i) std::this_thread::sleep_for(std::chrono::microseconds(100));
    return e->recAudioN.load();
}

int vw_engine_rec_seconds(const vw_engine* e) { return (int)(e->recAudioN.load(std::memory_order_relaxed) / e->fs); }

int vw_engine_rec_audio(vw_engine* e, float* out, int max) {
    const int n = std::min(max, e->recAudioN.load());
    if (out && n > 0) std::memcpy(out, e->recAudio.data(), sizeof(float) * (size_t)n);
    return n;
}

int vw_engine_rec_rows(vw_engine* e, float* out, int maxRows) {
    const int n = std::min(maxRows, e->recRowN.load());
    if (out && n > 0) std::memcpy(out, e->recRows.data(), sizeof(float) * (size_t)n * kRecCols);
    return n;
}

void vw_engine_rec_free(vw_engine* e) {
    if (e->recOn.load()) return;
    std::vector<float>().swap(e->recAudio);
    std::vector<float>().swap(e->recRows);
    e->recAudioN.store(0); e->recRowN.store(0);
}

int vw_engine_active(const vw_engine* e) { return e->active.load(std::memory_order_relaxed) ? 1 : 0; }

void vw_engine_render(vw_engine* e, float* left, float* right, int n) {
    e->rendered.fetch_add((uint64_t)(n > 0 ? n : 0), std::memory_order_relaxed);
    // Instrument hand-over, allocation-free: the audio thread only swaps pointers. The voice it lets go
    // waits in `retired` for the main thread (vw_engine_collect) to free; while that slot is still full,
    // the swap waits a block.
    if (e->retired.load(std::memory_order_acquire) == nullptr) {
        if (e->clearReq.exchange(false)) {
            e->retired.store(e->cur, std::memory_order_release);
            e->cur = nullptr;
        } else if (Voice* nv = e->pending.exchange(nullptr, std::memory_order_acq_rel)) {
            for (int i = 0; i < kHoles; ++i) if (!std::isfinite(e->cHoles[i])) e->cHoles[i] = 0.f;
            for (int i = 0; i < nv->numHoles(); ++i) nv->setOpenness(i, e->cHoles[i], true);
            e->retired.store(e->cur, std::memory_order_release);
            e->cur = nv;
            e->shift = Shift();
            e->tRatio.store(1.f, std::memory_order_relaxed);
            e->droneSeen = -1;   // the worklet's 'wall': the new instrument takes the current drone settings
        }
    }
    // Room hand-over: while a new room (or none) waits, fade the wet sound out, then swap.
    const bool roomChange = e->roomClearReq.load(std::memory_order_relaxed) || e->roomPending.load(std::memory_order_relaxed);
    if (roomChange && e->roomG < 1e-4f && e->roomRetired.load(std::memory_order_acquire) == nullptr) {
        vw::RoomConvolver* nr = e->roomClearReq.exchange(false) ? nullptr : e->roomPending.exchange(nullptr, std::memory_order_acq_rel);
        e->roomRetired.store(e->room, std::memory_order_release);
        e->room = nr;
        e->roomG = 0.f;
    }
    vw::RoomConvolver* room = e->room;
    const float roomT = (roomChange || !room) ? 0.f : room->wet();

    Voice* v = e->cur;
    e->active.store(v != nullptr, std::memory_order_relaxed);
    e->recBusy.store(true);                          // before reading recOn: a stop waits for this block
    const bool rec = v && e->recOn.load();
    if (!v) {
        e->recBusy.store(false);
        for (int k = 0; k < n; ++k) {   // the room's tail still dies away
            float wl = 0.f, wr = 0.f;
            if (room) room->process(0.f, wl, wr);
            if (!std::isfinite(wl) || !std::isfinite(wr)) { wl = wr = 0.f; e->badRoom.store(1, std::memory_order_relaxed); }
            e->roomG += (roomT > e->roomG ? e->kIn : e->kOut) * (roomT - e->roomG);
            left[k] = e->roomG * wl;
            right[k] = e->roomG * wr;
        }
        return;
    }

    // Controls: the WARBL's when the app reads it and it is live, else the page's.
    vw_warbl* wb = e->warbl.load(std::memory_order_acquire);
    float tH[kHoles];
    for (int i = 0; i < kHoles; ++i) tH[i] = e->tHoles[i].load(std::memory_order_relaxed);
    float tB = e->tBreath.load(std::memory_order_relaxed);
    double ratio = e->tRatio.load(std::memory_order_relaxed);
    if (wb) {
        const int64_t now = nowNs();
        wb->played(now);
        if (wb->on.load(std::memory_order_relaxed) && now - wb->lastNs.load(std::memory_order_acquire) < kWarblLiveNs) {
            if (v->flue && v->numSensors) {
                // A pipe (the page's pipeOpen): each hole from its sensor, the thumb hole open as the thumb lifts.
                const auto c01 = [](float x) { return x < 0.f ? 0.f : (x > 1.f ? 1.f : x); };
                for (int i = 0; i < v->numSensors; ++i) {
                    const int sn = v->sensor[i];
                    tH[i] = sn == 0 ? c01(1.f - wb->thumb.load(std::memory_order_relaxed)) : wb->open[sn - 1].load(std::memory_order_relaxed);
                }
            } else if (v->flue && !v->foot) {
                for (int i = 0; i < vw::kWarblWhistleHoles; ++i) tH[i] = wb->open[i].load(std::memory_order_relaxed);
            } else if (!v->flue) {
                // The page's dudukOpen: slot 0 top front hole, 1 back thumb hole, 2-8 L1-R4, 9 lower back (bell).
                const float u = 1.f - wb->thumb.load(std::memory_order_relaxed);
                const auto c01 = [](float x) { return x < 0.f ? 0.f : (x > 1.f ? 1.f : x); };
                if (v->thumbLinear) { tH[0] = 0.f; tH[1] = c01(u); }
                else { tH[0] = c01((u - 0.75f) / 0.25f); tH[1] = c01(u / 0.5f); }
                for (int i = 0; i < vw::kWarblWhistleHoles; ++i) tH[2 + i] = wb->open[i].load(std::memory_order_relaxed);
                tH[9] = v->bellPlayed ? 1.f - wb->bell.load(std::memory_order_relaxed) : 0.f;
            }
            if (v->foot) {   // the page's footCover: a switch with a dead band (shut at 60 %, open below 40 %), through the curve
                const float c = wb->bell.load(std::memory_order_relaxed);
                if (c >= 0.6f) v->footShut = true; else if (c <= 0.4f) v->footShut = false;
                tH[v->numHoles() - 1] = 1.f - v->footCover(v->footShut ? 1.f : 0.f);
            }
            tB = wb->breath.load(std::memory_order_relaxed);
            ratio = 1;
        }
    }

    // Breath: per block, as the worklet (bStep = n / (0.008 fs), scaled by the target going up, the current going down).
    const float bStep = (float)(n / (0.008 * e->fs));
    const float db = tB - e->cBreath;
    const float bs = bStep * std::fmax(0.3f, db > 0 ? tB : e->cBreath);
    e->cBreath += std::fabs(db) <= bs ? db : (db > 0 ? bs : -bs);
    // Drones first (the worklet applies a control message before its next block), then breath and lip.
    const int dv = e->droneVer.load(std::memory_order_acquire);
    if (dv != e->droneSeen) {
        DroneCfg c;
        c.on = e->dOn.load(std::memory_order_relaxed);
        c.level = e->dLevel.load(std::memory_order_relaxed);
        c.petitLevel = e->dPetit.load(std::memory_order_relaxed);
        const uint64_t nb = e->dNote.load(std::memory_order_relaxed);
        std::memcpy(c.note, &nb, 8);
        c.note[8] = 0;
        v->setDrone(c);
        e->droneSeen = dv;
    }
    v->setBreath(e->cBreath);
    v->setLip(e->tLip.load(std::memory_order_relaxed));
    v->setGrowl(e->tGrowl.load(std::memory_order_relaxed));

    const int nh = v->numHoles(), factor = e->factor;
    const bool mute = e->mute.load(std::memory_order_relaxed);
    auto sample = [&]() {
        float acc = 0.f;
        for (int j = 0; j < factor; ++j) {
            for (int i = 0; i < nh; ++i) {
                if (tH[i] != e->cHoles[i]) { e->cHoles[i] = fingerStep(e->cHoles[i], tH[i], e->fSteps); v->setOpenness(i, e->cHoles[i]); }
            }
            acc += v->process();
        }
        // A model that has blown up (inf or NaN) stays that way: play silence rather than let it reach the
        // room and the output, where it would silence every later instrument too, and ask the main thread for
        // a fresh copy of the instrument (vw_engine_health).
        if (!std::isfinite(acc)) { e->badVoice.store(1, std::memory_order_relaxed); return 0.f; }
        float y = v->gain * acc / factor;
        if (v->lift) {
            const float m = y * y;
            e->env += (m > e->env ? e->kA : e->kR) * (m - e->env);
            const float L = 10.f * std::log10(e->env + 1e-20f);
            float gdb = L < kLiftT ? std::fmin(kLiftMax, 0.5f * (kLiftT - L)) : 0.f;
            gdb *= std::fmin(1.f, std::fmax(0.f, (L + 60.f) / 15.f));
            e->lg += e->kG * (gdb - e->lg);
            y *= std::pow(10.f, e->lg / 20.f);
        }
        return std::tanh(y);
    };
    int an = rec ? e->recAudioN.load(std::memory_order_relaxed) : 0;
    const int aCap = rec ? (int)e->recAudio.size() : 0;
    for (int k = 0; k < n; ++k) {
        const float heard = e->shift.step(sample, ratio, e->kS);
        const float dry = mute ? 0.f : heard;
        if (an < aCap) e->recAudio[an++] = heard;   // the instrument itself: before the room and the mute
        float wl = 0.f, wr = 0.f;
        if (room) room->process(dry, wl, wr);
        if (!std::isfinite(wl) || !std::isfinite(wr)) { wl = wr = 0.f; e->badRoom.store(1, std::memory_order_relaxed); }
        e->roomG += (roomT > e->roomG ? e->kIn : e->kOut) * (roomT - e->roomG);
        left[k] = dry + e->roomG * wl;
        right[k] = dry + e->roomG * wr;
    }
    if (rec) {
        e->recAudioN.store(an, std::memory_order_relaxed);
        e->recFrame += n;
        // A control row every 2 ms (the WARBL's frame rate): time, holes, breath as played and as asked for.
        if (e->recFrame - e->recLastRow >= (int64_t)(0.002 * e->fs)) {
            const int r = e->recRowN.load(std::memory_order_relaxed);
            if ((size_t)(r + 1) * kRecCols <= e->recRows.size()) {
                float* row = &e->recRows[(size_t)r * kRecCols];
                row[0] = (float)((double)e->recFrame / e->fs);
                row[1] = (float)nh;
                row[2] = e->cBreath;
                row[3] = tB;
                for (int i = 0; i < kHoles; ++i) { row[4 + i] = e->cHoles[i]; row[4 + kHoles + i] = tH[i]; }
                e->recRowN.store(r + 1, std::memory_order_relaxed);
            }
            e->recLastRow = e->recFrame;
        }
    }
    e->recBusy.store(false);
}

vw_warbl* vw_warbl_create(void) { return new vw_warbl(); }

void vw_warbl_config(vw_warbl* w, int on, double breathGain, double gatePa, double maxBreath) {
    if (std::isfinite(breathGain) && breathGain > 0) w->gain.store(breathGain);
    if (std::isfinite(gatePa) && gatePa >= 0) w->gate.store(gatePa);
    if (std::isfinite(maxBreath) && maxBreath > 0) w->maxBreath.store(maxBreath);
    w->on.store(on != 0);
}

void vw_warbl_reset(vw_warbl* w) { w->resetReq.store(true); }

void vw_warbl_feed(vw_warbl* w, int source, const unsigned char* d, int n) {
    if (!d || n <= 0) return;
    const int64_t t = nowNs();
    if (w->resetReq.exchange(false)) w->input.reset();
    vw::WarblConfig cfg;
    cfg.breathGain = w->gain.load(); cfg.gatePa = w->gate.load(); cfg.maxBreath = w->maxBreath.load();
    vw::WarblControls c;
    int seqs[16], nSeqs = 0;
    const int r = w->input.feed(source, d, n, cfg, c, seqs, nSeqs);
    for (int i = 0; i < nSeqs; ++i) {
        const int k = seqs[i] % vw_warbl::kRing;
        w->ringNs[k].store(t, std::memory_order_relaxed);
        w->ringSeq[k].store(seqs[i], std::memory_order_release);
    }
    w->calibrated.store(w->input.calibrated(), std::memory_order_relaxed);
    if (r != vw::WarblInput::kControls) return;
    w->samples.fetch_add(nSeqs > 0 ? nSeqs : 1, std::memory_order_relaxed);
    for (int i = 0; i < vw::kWarblWhistleHoles; ++i) w->open[i].store(c.open[i], std::memory_order_relaxed);
    w->breath.store(c.breath, std::memory_order_relaxed);
    w->thumb.store(c.thumb, std::memory_order_relaxed);
    w->bell.store(c.bell, std::memory_order_relaxed);
    w->lastNs.store(t, std::memory_order_release);
    if (w->on.load(std::memory_order_relaxed)) w->stamp(t);
}

void vw_warbl_mark_page(vw_warbl* w, int seq, double pageMs) {
    if (w->on.load(std::memory_order_relaxed) && nowNs() - w->lastNs.load() < kWarblLiveNs) return;   // the app's own reading plays
    if (seq >= 0) {
        const int k = seq % vw_warbl::kRing;
        if (w->ringSeq[k].load(std::memory_order_acquire) == seq) w->stamp(w->ringNs[k].load(std::memory_order_relaxed));
    } else if (std::isfinite(pageMs) && pageMs > 0 && pageMs < 1000) {
        w->stamp(nowNs() - (int64_t)(pageMs * 1e6));
    }
}

void vw_warbl_stats_read(vw_warbl* w, vw_warbl_stats* out) {
    const int n = w->count.exchange(0);
    const int64_t sum = w->sumNs.exchange(0), mx = w->maxNs.exchange(0);
    out->samples = w->samples.exchange(0);
    out->measured = n;
    out->meanMs = n > 0 ? sum / 1e6 / n : 0;
    out->maxMs = mx / 1e6;
    out->byApp = (w->on.load() && nowNs() - w->lastNs.load() < kWarblLiveNs) ? 1 : 0;
    out->calibrated = w->calibrated.load() ? 1 : 0;
}

void vw_engine_attach_warbl(vw_engine* e, vw_warbl* w) { e->warbl.store(w, std::memory_order_release); }

}  // extern "C"
