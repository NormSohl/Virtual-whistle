// Native sound engine for the iPad app (see include/vw_engine.h). The per-block and per-sample control
// layer is the play page's worklet (web/play.template.html, WhistleProc) translated line for line, so the
// native whistle sounds as the page's does: model at ~96 kHz (2x at 48 kHz), fingers ramped per model sample
// (vwFingerStep), breath ramped per block over 8 ms, output gain, the soft-note lift, tanh soft limit, then
// the page's room reverb (dsp/room.hpp; same impulse response, same dry and wet mix).
#include "vw_engine.h"

#include <atomic>
#include <cmath>
#include <cstring>
#include <algorithm>
#include <chrono>
#include <memory>

#include "dsp/room.hpp"
#include "dsp/warbl.hpp"
#include "dsp/whistle.hpp"

namespace {

constexpr int kHoles = 12;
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

struct Voice {
    vw::Whistle w;
    float gain = 0.0006f;
    bool lift = true;
};

int64_t nowNs() {
    return std::chrono::duration_cast<std::chrono::nanoseconds>(std::chrono::steady_clock::now().time_since_epoch()).count();
}

constexpr int64_t kWarblLiveNs = 100000000;   // the WARBL's controls count while it sent something in the last 100 ms

}  // namespace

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

    // Hand-over: main thread stores a new voice in `pending`; the audio thread takes it, and leaves the
    // old one in `retired` for the main thread to free. `clearReq` asks the audio thread to drop its voice.
    std::atomic<Voice*> pending{nullptr};
    std::atomic<Voice*> retired{nullptr};
    std::atomic<bool> clearReq{false};
    std::atomic<bool> active{false};

    // Room: the same hand-over. A room change fades the old wet sound out first (as the page does).
    std::atomic<vw::RoomConvolver*> roomPending{nullptr};
    std::atomic<vw::RoomConvolver*> roomRetired{nullptr};
    std::atomic<bool> roomClearReq{false};
    vw::RoomConvolver* room = nullptr;
    float roomG = 0.f, kOut = 0, kIn = 0;

    // Controls (main thread writes, audio thread reads).
    std::atomic<float> tHoles[kHoles];
    std::atomic<float> tBreath{0.f};
    std::atomic<bool> mute{false};
    std::atomic<vw_warbl*> warbl{nullptr};

    // Audio thread state.
    Voice* cur = nullptr;
    float cHoles[kHoles];
    float cBreath = 0.f;
    float env = 0.f, lg = 0.f, kA = 0, kR = 0, kG = 0;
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
        {"jetStrouhal", &e->s.jetStrouhal}, {"maxPressurePa", &e->s.maxPressurePa}, {"jetDelayRise", &e->s.jetDelayRise},
        {"wallLoss", &e->s.wallLoss},
    };
    for (auto& x : floats) if (std::strcmp(name, x.k) == 0) { *x.p = f; return; }
    if (std::strcmp(name, "jetLpOrder") == 0) e->s.jetLpOrder = (int)v;
    else if (std::strcmp(name, "jetModel") == 0) e->s.jetModel = (int)v;
    else if (std::strcmp(name, "radiation") == 0) e->s.radiation = v != 0;
    else if (std::strcmp(name, "wallReleaseOnly") == 0) e->s.wallReleaseOnly = v != 0;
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
    auto v = std::make_unique<Voice>();
    if (!v->w.init(e->g, e->s)) return 0;
    if (wallMode == 1) v->w.setWallLoss((float)wallScale, true);       // vwMakeVariant 'release'
    else if (wallMode == 2) v->w.setWallLoss((float)wallScale, false);
    v->gain = (float)(0.0006 * rawGain);
    v->lift = true;
    // Start with the fingers where they are now (the audio thread's current openness is close enough).
    for (int i = 0; i < v->w.numHoles(); ++i) v->w.setOpenness(i, e->tHoles[i].load(std::memory_order_relaxed), true);
    delete e->pending.exchange(v.release());   // an instrument the audio thread never took
    e->clearReq.store(false);
    return 1;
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

int vw_engine_active(const vw_engine* e) { return e->active.load(std::memory_order_relaxed) ? 1 : 0; }

void vw_engine_render(vw_engine* e, float* left, float* right, int n) {
    // Instrument hand-over, allocation-free: the audio thread only swaps pointers. The voice it lets go
    // waits in `retired` for the main thread (vw_engine_collect) to free; while that slot is still full,
    // the swap waits a block.
    if (e->retired.load(std::memory_order_acquire) == nullptr) {
        if (e->clearReq.exchange(false)) {
            e->retired.store(e->cur, std::memory_order_release);
            e->cur = nullptr;
        } else if (Voice* nv = e->pending.exchange(nullptr, std::memory_order_acq_rel)) {
            for (int i = 0; i < kHoles; ++i) if (!std::isfinite(e->cHoles[i])) e->cHoles[i] = 0.f;
            for (int i = 0; i < nv->w.numHoles(); ++i) nv->w.setOpenness(i, e->cHoles[i], true);
            e->retired.store(e->cur, std::memory_order_release);
            e->cur = nv;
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
    if (!v) {
        for (int k = 0; k < n; ++k) {   // the room's tail still dies away
            float wl = 0.f, wr = 0.f;
            if (room) room->process(0.f, wl, wr);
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
    if (wb) {
        const int64_t now = nowNs();
        wb->played(now);
        if (wb->on.load(std::memory_order_relaxed) && now - wb->lastNs.load(std::memory_order_acquire) < kWarblLiveNs) {
            for (int i = 0; i < vw::kWarblWhistleHoles; ++i) tH[i] = wb->open[i].load(std::memory_order_relaxed);
            tB = wb->breath.load(std::memory_order_relaxed);
        }
    }

    // Breath: per block, as the worklet (bStep = n / (0.008 fs), scaled by the target going up, the current going down).
    const float bStep = (float)(n / (0.008 * e->fs));
    const float db = tB - e->cBreath;
    const float bs = bStep * std::fmax(0.3f, db > 0 ? tB : e->cBreath);
    e->cBreath += std::fabs(db) <= bs ? db : (db > 0 ? bs : -bs);
    v->w.setBreath(e->cBreath);

    const int nh = v->w.numHoles(), factor = e->factor;
    const bool mute = e->mute.load(std::memory_order_relaxed);
    for (int k = 0; k < n; ++k) {
        float acc = 0.f;
        for (int j = 0; j < factor; ++j) {
            for (int i = 0; i < nh; ++i) {
                if (tH[i] != e->cHoles[i]) { e->cHoles[i] = fingerStep(e->cHoles[i], tH[i], e->fSteps); v->w.setOpenness(i, e->cHoles[i]); }
            }
            acc += v->w.process();
        }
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
        const float dry = mute ? 0.f : std::tanh(y);
        float wl = 0.f, wr = 0.f;
        if (room) room->process(dry, wl, wr);
        e->roomG += (roomT > e->roomG ? e->kIn : e->kOut) * (roomT - e->roomG);
        left[k] = dry + e->roomG * wl;
        right[k] = dry + e->roomG * wr;
    }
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
