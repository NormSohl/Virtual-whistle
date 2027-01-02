// virtual-whistle: real-time physical model of a six-hole whistle.
//
// Digital waveguide bore (pressure waves, both directions) split into
// segments at each tonehole. Each tonehole is a shunt-admittance scattering
// junction whose filter is derived from the same acoustics as the impedance
// model (acoustics/tmm.py): open hole = inertance, closed hole = compliance,
// partly open = both in parallel. The foot radiates as an unflanged pipe;
// the window end reflects through the window inertance; the jet is an
// STK-style delayed nonlinear feedback driven by breath pressure.
//
// Portable C++17, header-only, no heap allocation and no locks after
// construction. Same source runs offline (render/) and on the Daisy Seed3.
#pragma once

#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <initializer_list>
#include <utility>

namespace vw {

constexpr float kPi = 3.14159265358979323846f;
// Closed-hole leak, rad/s: where the hole filter's slow pole stops as the hole closes (time constant
// ~1 s), stable in float32 and far below audio frequencies; a matching zero cancels it when fully
// closed. Same value as VW_HOLE_LEAK in the JS port.
constexpr double kHoleLeak = 1.0;
// Stopped foot (the willow flute, VwWhistle.setFootCover): the open area left under a fully covering finger, a fraction
// of the bore's (its slow pole sits near 2 Hz, so a stopped end is +1 across the audio band), and the finger's
// absorption (the stopped end reflects 97 %, scaled by the cover, so an open end is unchanged).
constexpr double kFootSeal = 1e-8;
constexpr double kFootAbsorb = 0.03;
constexpr float kFootRampMs = 10.f;   // how long a finger takes to close or open the foot (JS VW_FOOT_RAMP_MS)
constexpr float kFootHoldMs = 5.f;    // how long it rests half way, where the end soaks up the old note (JS VW_FOOT_HOLD_MS)

// ------------------------------------------------------------- delay line

// Power-of-two ring buffer with 3rd-order Lagrange fractional read.
template <int N>
class DelayLine {
    static_assert((N & (N - 1)) == 0, "N must be a power of two");

public:
    void clear() {
        buf_.fill(0.f);
        w_ = 0;
    }
    void write(float x) {
        buf_[w_] = x;
        w_ = (w_ + 1) & (N - 1);
    }
    // Delay in samples, measured from the most recent write; must be >= 2.
    float read(float d) const {
        if (d < 2.f) d = 2.f;
        if (d > float(N - 3)) d = float(N - 3);
        const int di = int(d);
        const float f = d - float(di);  // 0..1
        // Taps at delays di-1, di, di+1, di+2; fractional position D = f + 1 in [1, 2).
        const float D = f + 1.f;
        const float h0 = -(D - 1.f) * (D - 2.f) * (D - 3.f) / 6.f;
        const float h1 = D * (D - 2.f) * (D - 3.f) / 2.f;
        const float h2 = -D * (D - 1.f) * (D - 3.f) / 2.f;
        const float h3 = D * (D - 1.f) * (D - 2.f) / 6.f;
        return h0 * tap(di - 1) + h1 * tap(di) + h2 * tap(di + 1) + h3 * tap(di + 2);
    }

private:
    float tap(int delay) const { return buf_[(w_ - delay) & (N - 1)]; }
    std::array<float, N> buf_{};
    int w_ = 0;
};

// ------------------------------------------------------------- biquad

// Biquad designed from an analog prototype
//   H(s) = (b0 + b1 s + b2 s^2) / (a0 + a1 s + a2 s^2)
// via the bilinear transform. Coefficients can change while state is kept.
class Biquad {
public:
    void setAnalog(double b0, double b1, double b2, double a0, double a1, double a2, double fs) {
        const double K = 2.0 * fs, K2 = K * K;
        if (b2 == 0.0 && a2 == 0.0) {
            // First-order prototype: transform it as first order, otherwise the
            // biquad form adds a cancelling pole/zero pair at Nyquist that is
            // numerically marginal.
            const double A0 = a0 + a1 * K;
            nb0_ = float((b0 + b1 * K) / A0);
            nb1_ = float((b0 - b1 * K) / A0);
            nb2_ = 0.f;
            na1_ = float((a0 - a1 * K) / A0);
            na2_ = 0.f;
            return;
        }
        const double B0 = b0 + b1 * K + b2 * K2, B1 = 2 * b0 - 2 * b2 * K2, B2 = b0 - b1 * K + b2 * K2;
        const double A0 = a0 + a1 * K + a2 * K2, A1 = 2 * a0 - 2 * a2 * K2, A2 = a0 - a1 * K + a2 * K2;
        nb0_ = float(B0 / A0);
        nb1_ = float(B1 / A0);
        nb2_ = float(B2 / A0);
        na1_ = float(A1 / A0);
        na2_ = float(A2 / A0);
    }
    float process(float x) {  // transposed direct form II
        const float y = nb0_ * x + s1_;
        s1_ = nb1_ * x - na1_ * y + s2_;
        s2_ = nb2_ * x - na2_ * y;
        return y;
    }
    void reset() { s1_ = s2_ = 0.f; }

private:
    float nb0_ = 1, nb1_ = 0, nb2_ = 0, na1_ = 0, na2_ = 0;
    float s1_ = 0, s2_ = 0;
};

// One-pole DC blocker for the output.
class DcBlock {
public:
    float process(float x) {
        const float y = x - x1_ + 0.995f * y1_;
        x1_ = x;
        y1_ = y;
        return y;
    }

private:
    float x1_ = 0, y1_ = 0;
};

// First-order filter with unity gain at DC, for distributed wall losses:
//   y = k (x + b x1) - a y1
struct OnePole {
    float k = 1, b = 0, a = 0, x1 = 0, y1 = 0;
    float process(float x) {
        const float y = k * (x + b * x1) - a * y1;
        x1 = x;
        y1 = y;
        return y;
    }
    void reset() { x1 = y1 = 0.f; }
};

// Fit k (1 + b z^-1) / (1 + a z^-1), k = (1 + a) / (1 + b), to the wall-loss magnitude
// exp(-alpha(f) len), alpha = scale * 3e-5 sqrt(f) / radius (Np/m; Fletcher & Rossing): least squares
// on log magnitude, 100 Hz - 8 kHz. Same Nelder-Mead as vwFitWallLoss in web/whistle-model.js, so both
// engines get the same filters. Runs at init or when the loss setting changes, never per sample.
inline void fitWallLoss(double len, double radius, double scale, double fs, OnePole& out) {
    constexpr int kMaxF = 40;
    double fr[kMaxF], target[kMaxF];
    int nf = 0;
    for (double f = 100; f <= 8000 && nf < kMaxF; f *= 1.15) {
        fr[nf] = f;
        target[nf] = -scale * 3e-5 * std::sqrt(f) / radius * len;
        ++nf;
    }
    auto err = [&](double a, double b) {
        if (std::fabs(a) >= 0.999 || std::fabs(b) >= 0.999) return 1e9;
        const double k = (1 + a) / (1 + b);
        double e = 0;
        for (int i = 0; i < nf; ++i) {
            const double w = 2 * 3.141592653589793 * fr[i] / fs, c = std::cos(w);
            const double m2 = k * k * (1 + b * b + 2 * b * c) / (1 + a * a + 2 * a * c);
            const double d = 0.5 * std::log(m2) - target[i];
            e += d * d;
        }
        return e;
    };
    struct Pt {
        double a, b, e;
    };
    Pt p[3] = {{-0.5, -0.49, 0}, {-0.6, -0.59, 0}, {-0.5, -0.48, 0}};
    for (auto& q : p) q.e = err(q.a, q.b);
    auto sort3 = [&]() {  // stable, ascending error
        if (p[1].e < p[0].e) std::swap(p[0], p[1]);
        if (p[2].e < p[1].e) std::swap(p[1], p[2]);
        if (p[1].e < p[0].e) std::swap(p[0], p[1]);
    };
    for (int it = 0; it < 600; ++it) {
        sort3();
        const Pt best = p[0], mid = p[1], worst = p[2];
        const double ca = (best.a + mid.a) / 2, cb = (best.b + mid.b) / 2;
        auto at = [&](double t) {
            Pt q{ca + t * (worst.a - ca), cb + t * (worst.b - cb), 0};
            q.e = err(q.a, q.b);
            return q;
        };
        const Pt r = at(-1);
        if (r.e < best.e) {
            const Pt e2 = at(-2);
            p[2] = e2.e < r.e ? e2 : r;
        } else if (r.e < mid.e) {
            p[2] = r;
        } else {
            const Pt cc = at(0.5);
            if (cc.e < worst.e) {
                p[2] = cc;
            } else {
                for (int i = 1; i < 3; ++i) {
                    p[i].a = (p[i].a + best.a) / 2;
                    p[i].b = (p[i].b + best.b) / 2;
                    p[i].e = err(p[i].a, p[i].b);
                }
            }
        }
    }
    sort3();
    out.a = float(p[0].a);
    out.b = float(p[0].b);
    out.k = float((1 + p[0].a) / (1 + p[0].b));
}

// Tonehole junction filter: pJ / (a + b) for a shunt hole between two bore segments, open = 0 (closed
// by a finger) .. 1 (fully open). Lengths in metres, c in m/s. Shared by every bore model.
inline void designToneHole(Biquad& filt, double o, double boreRadius, double holeRadius, double chimney, double c,
                           bool radiation, double fs, double fingerLoss = 0.0) {
    // Junction transfer pJ/(a+b) = 1 / (1 + Ys/(2 Y0)), Ys from open/closed parts.
    const double a = boreRadius, b = holeRadius, t = chimney;
    const double Sb = kPi * a * a, Sh = kPi * b * b;
    auto ti = [&](double br) {
        const double d = br / a;
        return br * (0.82 - 0.193 * d - 1.09 * d * d + 1.27 * d * d * d - 0.71 * d * d * d * d);
    };
    const double tauC = (Sh / Sb) * (t + ti(b)) / c;  // closed: Ys/Y0 = s tauC
    // One filter form all the way from open to fully closed. A closed hole is the o -> 0 limit of
    // the open form (the slow pole and the zero at s = 0 meet); switching to a separate first-order
    // closed form dumped the slow pole's stored state into the bore as a click every time a
    // finger closed a hole (decisions.md, 2026-11-07). Below the leak level the slow pole stops at
    // s = -kHoleLeak (inside the unit circle even in float32) and a zero moves from s = 0 to meet
    // it: fully closed, they cancel and the response is the closed hole's, 1 / (1 + s tauC / 2).
    const double oo = o <= 1e-4 ? 0.0 : o;
    const double bo = b * std::sqrt(oo);
    const double So = kPi * bo * bo;
    if (!radiation) {
        const double te = t + ti(bo) + 0.61 * bo;
        const double invTauO = (So / Sb) * c / te;       // open part: Zs/Z0 = s / invTauO
        // H = 2 s / (1/tauO + 2 s + (1-o) s^2 tauC)
        const double leak = 2 * kHoleLeak;
        const double gl = fingerLoss > 0 ? 0.5 * fingerLoss * 4 * oo * (1 - oo) : 0.0, n0 = std::max(0.0, leak - invTauO);
        filt.setAnalog(n0, 2, 0, std::max(invTauO, leak) + gl * n0, 2 + gl * 2, (1.0 - oo) * tauC, fs);
        return;
    }
    // Open part with radiation: inner inertance in series with the radiation
    // impedance of the hole mouth, modelled as its end-correction mass in
    // parallel with rho c / S (Re Z ~ (k b)^2 at low frequency):
    //   Zs/Z0b = s tauI + s tauR / (1 + s tauR)
    const double A = So / Sb;
    const double tauI = (t + ti(bo)) / c;
    const double tauR = 0.61 * bo / c;
    const double t1 = tauI + tauR, t2 = tauI * tauR;
    // H = 1 / (1 + Ys/(2 Y0) + (1-o) s tauC / 2); the closed part's s^3 term is dropped.
    const double leak = 2 * t1 * kHoleLeak;
    const double a0 = std::max(A, leak), b0 = std::max(0.0, leak - A);
    // fingerLoss: a finger part way over the hole leaves a narrow gap whose flow friction soaks up sound (the three-hole
    // pipes, 2026-12-19): a shunt conductance fingerLoss * 4 o (1 - o) times the bore's, none open or closed: H -> N / (D + g N).
    const double gl = fingerLoss > 0 ? 0.5 * fingerLoss * 4 * oo * (1 - oo) : 0.0;
    filt.setAnalog(b0, 2 * t1, 2 * t2, a0 + gl * b0, 2 * t1 + A * tauR + gl * 2 * t1, 2 * t2 + (1.0 - oo) * tauC * t1 + gl * 2 * t2, fs);
}

// ------------------------------------------------------------- geometry

// Up to nine holes: the WARBL has nine sensors (thumb, L1-L3, R1-R4, bell).
// Storage is fixed at kMaxHoles (no heap); Geometry::numHoles says how many are used.
constexpr int kMaxHoles = 9;
// Tapered bore (a conical whistle; JS VW_TAPER_STEP, vwTaperNodes): a chain of short cylinders with a scattering junction
// wherever two meet. kMaxSegs bounds them (a long bore gets longer steps to fit), kMaxProfile the profile's points.
constexpr int kMaxSegs = 24;
constexpr int kMaxProfile = 8;
static_assert(kMaxSegs > kMaxHoles, "a segment each side of every hole");

struct Geometry {
    // Positions in metres measured from the window (top of the bore) toward the foot.
    float boreRadius = 0.0059f;
    float length = 0.2634f;  // window to foot
    int numHoles = 6;                         // holes in use, 0..kMaxHoles
    // Hole centres in bore order (strictly increasing from the window), at least
    // ~2 samples of travel apart (7 mm at 96 kHz). Which WARBL sensor drives which
    // hole is the caller's mapping, not part of the acoustics.
    std::array<float, kMaxHoles> holePos{};
    std::array<float, kMaxHoles> holeRadius{};
    std::array<float, kMaxHoles> chimney{};   // wall thickness at the hole
    float windowLength = 0.005f;             // along the axis
    float windowWidth = 0.0077f;
    float windowWall = 0.002f;
    float windowScale = 1.0f;                // calibration on the window inertance
    // Conical bore: (position, radius) points from the window, straight lines between them. Fewer than two points, or one
    // radius all along, is the cylinder of boreRadius.
    int numProfile = 0;
    std::array<float, kMaxProfile> profileX{};
    std::array<float, kMaxProfile> profileR{};
    float maxStep = 0.02f;                   // the longest cylinder a taper is cut into

    bool tapered() const {
        for (int i = 1; i < numProfile && i < kMaxProfile; ++i)
            if (profileR[i] != profileR[0]) return true;
        return false;
    }
    double radiusAt(double x) const {   // on the profile
        const int n = numProfile < kMaxProfile ? numProfile : kMaxProfile;
        if (x <= profileX[0]) return profileR[0];
        for (int i = 1; i < n; ++i)
            if (x <= profileX[i])
                return profileR[i - 1] + (x - profileX[i - 1]) / (double(profileX[i]) - profileX[i - 1]) *
                                             (double(profileR[i]) - profileR[i - 1]);
        return profileR[n - 1];
    }
};

struct Settings {
    float sampleRate = 96000.f;
    float tempC = 30.f;
    float dispersion = 0.991f;   // boundary-layer slowing of sound in the bore (c_eff = c * dispersion)
    float footLoss = 1.0f;       // extra broadband loss per foot reflection
    bool radiation = true;       // radiation resistance at open holes and window
    float lossRefHz = 0.f;       // >0: per-segment wall loss evaluated at this frequency (0 = off)
    float levelComp = 0.f;       // experimental output levelling (off): see docs/results/2026-11-01-octave-break.md
    float vortexLoss = 0.f;      // nonlinear window loss coefficient (model 2)
    float jetRatio = 1.0f;       // scales jet travel time (window length / convection speed)
    float jetReflection = 1.0f;  // jet receptivity to the window flow (model 2) / bore wave (model 0)
    float jetGain = -100.0f;     // model 2 dipole source gain (sign sets the register phase); ~1 for model 0
    float noiseGain = 0.002f;
    int jetModel = 2;            // 2 = physical flue jet (default); 0 = STK-style; 1 = experimental
    float jetOffset = 0.1f;      // labium offset relative to the jet (models 1, 2)
    float jetCutoffHz = 8000.f;  // jet drive lowpass (fixed), used when jetStrouhal == 0
    float jetStrouhal = 0.2f;    // >0: jet lowpass cutoff = jetStrouhal * U / window length
    int jetLpOrder = 2;          // 1 or 2 poles
    float maxPressurePa = 1500.f; // breath 1.0 corresponds to this mouth pressure
    float breathPower = 1.f;      // mouth pressure = maxPressurePa * breath^breathPower; 2: breath sets the jet's speed (willow)
    float jetDelayRise = 0.003f;  // max lengthening of the jet delay, samples per sample (at 96 kHz)
    float wallLoss = 0.f;         // frequency-dependent viscothermal wall losses: 0 off, 1 physical strength
    bool wallReleaseOnly = false; // experiment: wall losses only while breath is ~0 (note tails)
    bool outputPressure = false;  // true: sound = window pressure; false: its rate of change
    float fingerLoss = 0.f;       // loss while a finger is part way over a hole (0 none; unused)
    float breathOffset = 0.f;     // breath below this gives no pressure (the three-hole pipes use 0.15)
    // breath = breathStart + breathLin x + breathQuad x^2, x = jet speed (of full) above breathFrom; silent under breathStart.
    // 0: breathPower and breathOffset instead (the three-hole pipes use the curve).
    float breathStart = 0.f, breathFrom = 0.f, breathLin = 1.f, breathQuad = 0.f;
    float jetOnset = 0.f;         // F dU part of the jet's flow source, a tongued start's kick (0 off; the pipes use 1)
    int jetPolesOnDeflection = 0; // jetStrouhal poles on the jet's deflection, before the labium (model 2; 0: all on the flow)
    float jetPostRatio = 0.f;     // >0: the split flow's own two poles at this many times the jetStrouhal edge (model 2)
    bool outputFlow = false;      // true: sound = rate of change of the flow out of the window (Generation D, 2026-12-19)
    // The jet's own sound, heard beside the bore's tone and never fed into the bore (the Copeland, 2026-12-31; see the JS).
    float jetEdge = 0.f;          // strength of the jet's flapping across the labium (needs outputFlow); 0 none
    float jetEdgeSkew = 0.f;      // the edge's place in the jet's swing, as a fraction of the swing
    float jetEdgeHz = 2000.f;     // its two-pole lowpass
    float jetHiss = 0.f;          // breath noise, going with the mouth pressure; 0 none
    float jetHissHz = 4000.f;     // its one-pole lowpass
    std::array<float, 7> jetRamp{};  // engine 1.14.0: the jet delay's factor by fingers down (0 to 6); 0 = 1
    float jetRampLo = 80.f, jetRampHi = 240.f;   // model Pa: no factor at or below Lo (soft notes), the whole of it from Hi
};

// ------------------------------------------------------------- model

class Whistle {
public:
    // Bore segments need far less delay than the jet: 1024 samples is 3.6 m of bore at 96 kHz
    // (1.8 m at 192 kHz). With kMaxSegs segments for a conical bore the whole model is about 210 KB.
    static constexpr int kSegN = 1024;
    static constexpr int kJetN = 4096;

    // Returns false (and stays silent) if the geometry can't be modelled: holes must be in bore order
    // strictly inside the bore, and every segment between neighbours must be 2 .. kSegN - 3 samples of
    // travel (about 7 mm at 96 kHz, 14 mm at 48 kHz). Closer holes used to be clamped without warning,
    // which mistunes the instrument.
    bool init(const Geometry& g, const Settings& s) {
        valid_ = false;
        g_ = g;
        s_ = s;
        c_ = 331.3f * std::sqrt((s.tempC + 273.15f) / 273.15f) * s.dispersion;
        rho_ = 1.2041f * 293.15f / (s.tempC + 273.15f);

        nh_ = g.numHoles < 0 ? 0 : (g.numHoles > kMaxHoles ? kMaxHoles : g.numHoles);
        // Segment boundaries: window, holes in bore order, foot.
        float x[kMaxHoles + 2];
        x[0] = 0.f;
        for (int i = 0; i < nh_; ++i) x[i + 1] = g.holePos[i];
        x[nh_ + 1] = g.length;
        bool ok = g.boreRadius > 0.f && g.length > 0.f && s.sampleRate > 0.f;
        // Holes in bore order with room between them, checked before any taper is cut into segments.
        for (int k = 0; k < nh_ + 1; ++k) {
            const float d = (x[k + 1] - x[k]) / c_ * s.sampleRate;
            if (!(d >= 2.f && d <= float(kSegN - 3))) ok = false;
        }
        // The bore's segments: one between neighbouring holes, more where it tapers (JS vwTaperNodes).
        taper_ = ok && g.tapered();
        float nodes[kMaxSegs + 1];
        ns_ = nh_ + 1;
        for (int k = 0; k <= ns_; ++k) nodes[k] = x[k];
        for (int i = 0; i < nh_; ++i) holeNode_[i] = i + 1;
        if (taper_) {
            const double minLen = 2.05 * c_ / s.sampleRate;
            double step = g.maxStep > 0.f ? g.maxStep : 0.02;
            for (;; step *= 1.25) {
                double cut[kMaxSegs + 1] = {0.0};
                int n = 0;
                bool fits = true;
                for (int i = 1; i <= nh_ + 1 && fits; ++i) {
                    const double x0 = x[i - 1], len = double(x[i]) - x0;
                    const double most = std::floor(len / minLen), want = std::ceil(len / step - 1e-3);
                    const int parts = int(std::max(1.0, std::min(want, most)));
                    if (n + parts > kMaxSegs) { fits = false; break; }
                    for (int j = 1; j < parts; ++j) cut[++n] = x0 + len * j / parts;
                    cut[++n] = x[i];
                    if (i <= nh_) holeNode_[i - 1] = n;
                }
                if (fits) {
                    ns_ = n;
                    for (int k = 0; k <= n; ++k) nodes[k] = float(cut[k]);
                    break;
                }
            }
        }
        for (int k = 0; k < ns_; ++k)
            segR_[k] = taper_ ? float(g.radiusAt(0.5 * (double(nodes[k]) + nodes[k + 1]))) : g.boreRadius;
        topR_ = taper_ ? float(g.radiusAt(0.0)) : g.boreRadius;
        footR_ = taper_ ? float(g.radiusAt(g.length)) : g.boreRadius;
        // Each junction's admittance shares (as the chanter's) and each hole's bore radius.
        holeAt_.fill(-1);
        for (int i = 0; i < nh_; ++i)
            if (holeNode_[i] < kMaxSegs) holeAt_[holeNode_[i]] = i;
        for (int n = 1; n < ns_; ++n) {
            const double Y1 = double(segR_[n - 1]) * segR_[n - 1], Y2 = double(segR_[n]) * segR_[n], Yb = 0.5 * (Y1 + Y2);
            k1_[n] = float(Y1 / Yb);
            k2_[n] = float(Y2 / Yb);
            nodeR_[n] = Y1 == Y2 ? segR_[n] : float(std::sqrt(Yb));
        }
        // Visco-thermal wall loss per segment (Benade: alpha ~ 3e-5 sqrt(f) / r per metre),
        // evaluated at lossRefHz and applied as a broadband gain on each pass.
        for (int k = 0; k < ns_; ++k) {
            const float alpha = s.lossRefHz > 0.f ? 3.0e-5f * std::sqrt(s.lossRefHz) / segR_[k] : 0.f;
            segLen_[k] = nodes[k + 1] - nodes[k];
            segDelay_[k] = (nodes[k + 1] - nodes[k]) / c_ * s.sampleRate;
            segGain_[k] = std::exp(-alpha * (nodes[k + 1] - nodes[k]));
        }

        for (auto& d : right_) d.clear();
        for (auto& d : left_) d.clear();
        jetDelay_.clear();
        for (auto& h : holeFilt_) h.reset();
        windowFilt_.reset();
        footFilt_.reset();
        footStop_.reset();
        footLive_ = false;
        footCover_ = footTarget_ = 0.f; footHold_ = 0;
        for (auto& f : wallR_) f.reset();
        for (auto& f : wallL_) f.reset();
        dc_ = DcBlock();
        vWinDc_ = DcBlock();
        topLeak_ = Leak();
        lastWin_ = 0.f;
        breath_ = 0.f; pBreath_ = 0.f;
        wallMix_ = 0.f;
        if (!ok) return false;
        setWallLoss(s.wallLoss, s.wallReleaseOnly);

        designWindow();
        designFoot();
        for (int i = 0; i < nh_; ++i) setOpenness(i, 0.f, true);
        ramp_ = rampTo_ = rampFor();
        rampCoef_ = 1.f - std::exp(-1.f / (0.008f * s.sampleRate));
        noise_ = 22222u;
        etaSeen_ = swing_ = edgeLp_ = edgeLp2_ = hiss_ = 0.f;
        hissNoise_ = 97531u;
        swingDecay_ = std::exp(-1.f / (0.005f * s.sampleRate));
        const auto onePole = [&](float hz) { return 1.f - std::exp(-2.f * kPi * std::min(hz, 0.45f * s.sampleRate) / s.sampleRate); };
        edgeCoef_ = onePole(s.jetEdgeHz);
        hissCoef_ = onePole(s.jetHissHz);
        jetLp_ = 0.f;
        lastTopOut_ = lastSplit_ = lastUjet_ = 0.f;
        lastBreathForLp_ = -1.f;
        jetLp2_ = 0.f;
        etaLp_ = etaLp2_ = lastQ_ = 0.f;
        postCoef_ = 1.f;
        lastBreathForPost_ = -1.f;
        jdSmooth_ = 2000.f;
        jetLpCoef_ = 1.f - std::exp(-2.f * kPi * s.jetCutoffHz / s.sampleRate);
        valid_ = true;
        return true;
    }

    bool valid() const { return valid_; }

    // Wall-loss strength: 0 off, 1 physical. Refits the per-segment filters (not for the audio thread).
    void setWallLoss(float scale, bool releaseOnly) {
        s_.wallLoss = scale > 0.f ? scale : 0.f;
        s_.wallReleaseOnly = releaseOnly;
        if (s_.wallLoss <= 0.f) return;
        for (int k = 0; k < ns_; ++k) {
            OnePole f;
            fitWallLoss(segLen_[k], segR_[k], s_.wallLoss, s_.sampleRate, f);
            for (OnePole* flt : {&wallR_[k], &wallL_[k]}) {
                flt->k = f.k;
                flt->a = f.a;
                flt->b = f.b;
            }
        }
    }

    // 0 = closed by a finger, 1 = fully open. Cheap enough to call every block.
    void setOpenness(int hole, float o, bool force = false) {
        if (hole < 0 || hole >= nh_) return;
        o = o < 0.f ? 0.f : (o > 1.f ? 1.f : o);
        if (!force && std::fabs(o - open_[hole]) < 1e-4f) return;
        open_[hole] = o;
        designHole(hole);
        rampTo_ = rampFor();
    }

    // jetRamp: the factor for this many fingers down, counted from the top hole without a gap. JS rampFor.
    float rampFor() const {
        float down = 0.f, run = 1.f;
        for (int i = 0; i < nh_ && i < 6; ++i) { run *= 1.f - open_[i]; down += run; }
        const int k = std::min((int)std::floor(down), 5);
        const float a = s_.jetRamp[k] > 0.f ? s_.jetRamp[k] : 1.f, b = s_.jetRamp[k + 1] > 0.f ? s_.jetRamp[k + 1] : 1.f;
        return a + (b - a) * std::min(1.f, down - (float)k);
    }

    int numHoles() const { return nh_; }

    // Breath 0..1 (fraction of maxPressurePa).
    void setBreath(float b) {
        breath_ = b < 0.f ? 0.f : b;
        if (s_.breathStart > 0.f) {
            const float x = breath_ > s_.breathStart ? breath_ - s_.breathStart : 0.f, a = s_.breathLin, c = s_.breathQuad;
            blowing_ = breath_ >= s_.breathStart - (blowing_ ? kBreathHold : 0.f);
            const float w = s_.breathFrom + (c > 1e-6f ? (std::sqrt(a * a + 4.f * c * x) - a) / (2.f * c) : x / a);
            pBreath_ = blowing_ ? w * w : 0.f;
            return;
        }
        const float bo = breath_ - s_.breathOffset;   // breathOffset: breath the pipe needs before it feels pressure
        pBreath_ = bo <= 0.f ? 0.f : s_.breathPower == 1.f ? bo : std::pow(bo, s_.breathPower);
    }

    float process() {
        if (!valid_) return 0.f;
        const float fs = s_.sampleRate;
        if (footCover_ != footTarget_) {   // the finger on its way (JS stepFoot)
            if (footHold_ > 0) --footHold_;   // resting half way (JS stepFoot)
            else {
                const float step = 1.f / (kFootRampMs * 0.001f * fs), d = footTarget_ - footCover_;
                float u = std::fabs(d) <= step ? footTarget_ : footCover_ + (d > 0.f ? step : -step);
                if ((footCover_ - 0.5f) * (u - 0.5f) < 0.f || (u == 0.5f && footCover_ != 0.5f)) {
                    u = 0.5f;
                    footHold_ = (int)std::lround(kFootHoldMs * 0.001f * fs);
                }
                footCover_ = u;
            }
        }

        // Read every wave arriving at a boundary this sample.
        float rOut[kMaxSegs], lOut[kMaxSegs];
        const int last = ns_ - 1;
        for (int k = 0; k < ns_; ++k) {
            rOut[k] = segGain_[k] * right_[k].read(segDelay_[k]);
            lOut[k] = segGain_[k] * left_[k].read(segDelay_[k]);
        }
        if (s_.wallLoss > 0.f) {
            // Release-only mode crossfades the losses in over ~10 ms once breath is ~0, and out as soon
            // as it returns.
            float m = 1.f;
            if (s_.wallReleaseOnly) {
                const float target = breath_ < 0.01f ? 1.f : 0.f, step = 1.f / (0.01f * fs);
                const float d = target - wallMix_;
                wallMix_ += d > step ? step : (d < -step ? -step : d);
                m = wallMix_;
            }
            for (int k = 0; k < ns_; ++k) {
                const float r = wallR_[k].process(rOut[k]), l = wallL_[k].process(lOut[k]);
                rOut[k] += m * (r - rOut[k]);
                lOut[k] += m * (l - lOut[k]);
            }
        }

        // Window end: wave returning from the bore, reflected through the
        // window inertance, plus the jet's contribution.
        const float aTop = lOut[0];
        const float pressurePa = pBreath_ * s_.maxPressurePa;
        const float ujet = std::sqrt(2.f * pressurePa / rho_);           // jet speed, m/s
        const float convect = (s_.jetModel == 2 ? 0.4f : 0.5f) * (ujet > 1e-3f ? ujet : 1e-3f);  // disturbance speed
        float jetDelaySamples = s_.jetRatio * (g_.windowLength / convect) * fs;
        jetDelaySamples = jetDelaySamples < 2.f ? 2.f : (jetDelaySamples > 2000.f ? 2000.f : jetDelaySamples);
        // The jet delay may shorten quickly (attacks reach the second register
        // at once) but lengthens only at a limited rate. On a quick release the
        // drive (~ jet speed) falls to zero before the delay sweeps through the
        // lower register's range, so the note stops instead of dropping through
        // the first register with a clank. Slow diminuendos still track.
        if (jetDelaySamples > jdSmooth_ + s_.jetDelayRise) jetDelaySamples = jdSmooth_ + s_.jetDelayRise;
        jdSmooth_ = jetDelaySamples;
        if (ramp_ != rampTo_) {   // jetRamp: eased over a few ms, so a fingering change does not click
            ramp_ += rampCoef_ * (rampTo_ - ramp_);
            if (std::fabs(rampTo_ - ramp_) < 1e-6f) ramp_ = rampTo_;
        }
        if (ramp_ != 1.f) {   // in full only from jetRampHi up, so the softest notes speak as before
            float a = (pressurePa - s_.jetRampLo) / (s_.jetRampHi - s_.jetRampLo);
            a = a < 0.f ? 0.f : (a > 1.f ? 1.f : a);
            jetDelaySamples = std::min(2000.f, jetDelaySamples * (1.f + (ramp_ - 1.f) * a));
        }

        // Jets only amplify over a limited band (see below); with jetStrouhal > 0 the band edge follows jet speed.
        if (s_.jetStrouhal > 0.f && breath_ != lastBreathForLp_) {
            const float fc = s_.jetStrouhal * (ujet > 0.5f ? ujet : 0.5f) / g_.windowLength;
            jetLpCoef_ = 1.f - std::exp(-2.f * kPi * (fc < 0.45f * fs ? fc : 0.45f * fs) / fs);
            lastBreathForLp_ = breath_;
        }
        const int maxPoles = s_.jetLpOrder >= 2 ? 2 : 1;
        int nPre = 0;
        float jet;
        if (s_.jetModel == 0) {
            // STK-style flute jet (Cook): breath minus the returning bore wave
            // passes through the jet delay and a cubic nonlinearity. Breath sets
            // the operating point and, through jet speed, the delay.
            const float pd = pBreath_ * (1.f + s_.noiseGain * white()) - s_.jetReflection * aTop;
            jetDelay_.write(pd);
            float jx = jetDelay_.read(jetDelaySamples);
            jx = jx > 1.f ? 1.f : (jx < -1.f ? -1.f : jx);
            jet = s_.jetGain * (jx * jx * jx - jx);
        } else if (s_.jetModel == 2) {
            // Physical flue jet (after Verge, Fabre, Hirschberg): the acoustic
            // flow through the window deflects the jet (receptivity ~ v / U);
            // the deflection convects to the labium in tau = W / (0.4 U); the
            // labium splits the jet flow (tanh profile, offset = labium
            // misalignment); the injected flow acts as a dipole pressure
            // source ~ dQ/dt with Q ~ U * split. Breath changes the delay, so
            // registers change with steady blowing pressure.
            const float u = ujet > 0.5f ? ujet : 0.5f;
            // The jet responds to acoustic flow, not to a static offset. The bore is
            // lossless at DC (every boundary reflects -1), so any net impulse from
            // the jet would sit there forever and pin the jet to one side: block DC.
            const float vWin = vWinDc_.process(lastTopOut_ - aTop);
            const float deflect = s_.jetReflection * vWin / u + s_.noiseGain * white();
            jetDelay_.write(deflect);
            float eta = jetDelay_.read(jetDelaySamples);
            float etaSeen = eta;
            // jetPolesOnDeflection: the band limit on the jet's deflection, before the labium splits the flow. One pole far
            // below the note (Generation D) makes the jet follow the window flow's integral, its displacement (Fletcher).
            nPre = s_.jetPolesOnDeflection < maxPoles ? s_.jetPolesOnDeflection : maxPoles;
            if (nPre > 0) {
                etaLp_ += jetLpCoef_ * (eta - etaLp_);
                if (nPre > 1) { etaLp2_ += jetLpCoef_ * (etaLp_ - etaLp2_); eta = etaLp2_; } else eta = etaLp_;
                etaSeen = eta;
            }
            etaSeen_ = etaSeen;
            const float F = std::tanh(eta + s_.jetOffset);
            jet = s_.jetGain * ujet * (F - lastSplit_);  // no breath, no jet flow
            // jetOnset: the rest of dQ/dt, F dU, a kick as the jet's speed changes (a tongued start). 0 off.
            if (s_.jetOnset > 0.f) jet += s_.jetOnset * s_.jetGain * F * (ujet - lastUjet_);
            lastUjet_ = ujet;
            lastSplit_ = F;
            // Vortex shedding at the window edges: a nonlinear loss ~ v|v| that
            // limits amplitude (Verge; Fabre & Hirschberg).
            // Written as k v|v| / (1 + k|v|): quadratic at small amplitude,
            // bounded by |v| at large amplitude so it stays numerically passive.
            const float kv = s_.vortexLoss * std::fabs(vWin);
            jet -= 0.5f * vWin * kv / (1.f + kv);
        } else {
            // Experimental: deflection from the window flow, tanh labium split,
            // drive ~ jet speed. Not yet stable on the long fingerings.
            const float deflect = -s_.jetReflection * aTop + s_.noiseGain * white();
            jetDelay_.write(deflect);
            const float jx = jetDelay_.read(jetDelaySamples);
            jet = s_.jetGain * std::sqrt(pBreath_) * std::tanh(jx + s_.jetOffset);
        }
        // Jets only amplify over a limited band; one-pole lowpass on the drive.
        // With jetStrouhal > 0 the band edge follows jet speed (f ~ St U / W):
        // slow jets can't drive high modes, so soft blowing stays in the low register.
        // (Its coefficient is set above, before the jet.) The poles not on the deflection act on the split flow;
        // jetPostRatio > 0 gives the split flow two poles of its own instead, well above the note.
        if (s_.jetPostRatio > 0.f) {
            if (breath_ != lastBreathForPost_) {
                float fc2 = s_.jetPostRatio * s_.jetStrouhal * (ujet > 0.5f ? ujet : 0.5f) / g_.windowLength;
                fc2 = fc2 < 0.45f * fs ? fc2 : 0.45f * fs;
                postCoef_ = 1.f - std::exp(-2.f * kPi * fc2 / fs);
                lastBreathForPost_ = breath_;
            }
            jetLp_ += postCoef_ * (jet - jetLp_);
            jetLp2_ += postCoef_ * (jetLp_ - jetLp2_);
            jet = jetLp2_;
        } else if (maxPoles - nPre > 0) {
            jetLp_ += jetLpCoef_ * (jet - jetLp_);
            if (maxPoles - nPre > 1) { jetLp2_ += jetLpCoef_ * (jetLp_ - jetLp2_); jet = jetLp2_; } else jet = jetLp_;
        }
        // Tiny leak at the window so a static bore pressure decays (mean flow escapes).
        const float pTopOut = topLeak_.process(windowFilt_.process(aTop)) + jet;
        right_[0].write(pTopOut);
        lastTopOut_ = pTopOut;

        // Toneholes: shunt junction between segment k-1 and segment k.
        if (taper_) {
            // A junction at every boundary: where the radius changes it scatters, and a hole there shunts it.
            for (int n = 1; n <= last; ++n) {
                const float a = rOut[n - 1], b = lOut[n];
                const float w = k1_[n] * a + k2_[n] * b;
                const int h = holeAt_[n];
                const float pJ = h < 0 ? w : holeFilt_[h].process(w);
                left_[n - 1].write(pJ - a);
                right_[n].write(pJ - b);
            }
        } else {
            for (int i = 0; i < nh_; ++i) {
                const float a = rOut[i];      // arriving from the window side
                const float b = lOut[i + 1];  // arriving from the foot side
                const float pJ = holeFilt_[i].process(a + b);
                left_[i].write(pJ - a);
                right_[i + 1].write(pJ - b);
            }
        }

        // Foot: unflanged radiation reflectance with lumped losses.
        float rFoot = footFilt_.process(rOut[last]);
        if (footLive_) rFoot += footCover_ * (footStop_.process(rOut[last]) - rFoot);   // JS: the finger's glide
        left_[last].write(s_.footLoss * rFoot);

        // Radiated sound ~ rate of change of window pressure. The source
        // strength grows with jet speed and frequency; levelComp evens that out
        // (a mixing choice, not physics) so low notes aren't buried.
        float pWin = aTop + pTopOut;
        if (s_.outputFlow) {
            // Radiated sound ~ rate of change of the flow out of the window, scaled by the window plug's inertance (tauRad)
            // so it reads in window-pressure units. The bore pressure behind the window is smallest just where the
            // harmonics sit on the bore's resonances, and hid them.
            float q = aTop - pTopOut;
            if (s_.jetEdge != 0.f) {
                const float a = std::fabs(etaSeen_);
                swing_ = a > swing_ ? a : swing_ * swingDecay_;
                const float side = swing_ > 1e-9f ? std::tanh(4.f * (etaSeen_ / swing_ + s_.jetEdgeSkew)) : 0.f;
                edgeLp_ += edgeCoef_ * (s_.jetEdge * ujet * side - edgeLp_);
                edgeLp2_ += edgeCoef_ * (edgeLp_ - edgeLp2_);
                q -= edgeLp2_;
            }
            pWin = tauRad_ * fs * (q - lastQ_);
            lastQ_ = q;
        }
        if (s_.jetHiss > 0.f) {   // its own noise, so that an instrument without it is unchanged sample for sample
            hissNoise_ ^= hissNoise_ << 13;
            hissNoise_ ^= hissNoise_ >> 17;
            hissNoise_ ^= hissNoise_ << 5;
            hiss_ += hissCoef_ * (float(hissNoise_) * (2.f / 4294967295.f) - 1.f - hiss_);
            pWin += s_.jetHiss * pressurePa * hiss_;
        }
        float out = dc_.process(s_.outputPressure ? pWin : pWin - lastWin_);
        lastWin_ = pWin;
        if (s_.levelComp > 0.f) {
            const float drive = (ujet > 0.5f ? ujet : 0.5f) * (s_.sampleRate / jetDelaySamples);
            out /= std::pow(drive, 2.f * s_.levelComp);
        }
        return out;
    }

    float speedOfSound() const { return c_; }

    // Foot end with a finger over it (the willow flute; JS VwWhistle.setFootCover). Open: the open-end reflection,
    // bit-identical to every instrument before it. Stopped: an orifice of area kFootSeal, reflection +1 with the
    // finger's small absorption. While the finger moves (kFootRampMs), the end's reflection glides from one to the
    // other, R = (1 - u) R_open + u R_stopped; half way they nearly cancel, so the end soaks up what reaches it, as a
    // part-covered end's flow friction does (Norm 2026-12-18: a clank lower than the note when the end shut a sounding
    // bore at once). force: there at once. No allocation.
    void setFootCover(float cover, bool force = false) {
        cover = cover < 0.f ? 0.f : (cover > 1.f ? 1.f : cover);
        if (cover > 0.f && !footLive_) { designFootFilter(footStop_, 1.0); footStop_.reset(); footLive_ = true; }
        if (force) { footTarget_ = footCover_ = cover; footHold_ = 0; return; }
        footTarget_ = cover;
    }
    float footCover() const { return footCover_; }

private:
    void designHole(int i) {
        designToneHole(holeFilt_[i], open_[i], nodeR_[holeNode_[i]], g_.holeRadius[i], g_.chimney[i], c_, s_.radiation,
                       s_.sampleRate, s_.fingerLoss);
    }

    void designWindow() {
        // Top end reflectance R = (Zw - Z0)/(Zw + Z0), Zw/Z0 = s tauW.
        const double Sb = kPi * topR_ * topR_;
        const double Sw = g_.windowLength * g_.windowWidth;
        const double rw = std::sqrt(Sw / kPi);
        const double le = g_.windowScale * (g_.windowWall + 1.7 * rw);
        const double tauW = (Sb / Sw) * le / c_;
        tauRad_ = float(tauW);
        if (!s_.radiation) {
            windowFilt_.setAnalog(-1, tauW, 0, 1, tauW, 0, s_.sampleRate);
            return;
        }
        // Same mouth model as the holes: Zw/Z0 = B [s tauWi + s tauWr / (1 + s tauWr)],
        // keeping the total low-frequency inertance equal to tauW.
        const double B = Sb / Sw;
        const double tauWr = 0.61 * rw / c_;
        const double tauWi = (le / c_) - tauWr;
        const double w1 = tauWi + tauWr, w2 = tauWi * tauWr;
        windowFilt_.setAnalog(-1, B * w1 - tauWr, B * w2, 1, B * w1 + tauWr, B * w2, s_.sampleRate);
    }

    void designFoot() { designFootFilter(footFilt_, 0.0); }
    void designFootFilter(Biquad& f, double cov) {
        if (cov > 0.0) {
            const double a = footR_, c = c_;
            const double sq = std::sqrt(std::max(1.0 - cov, kFootSeal));   // orifice radius / bore radius
            const double tl = a * sq / c, tau = 0.5 * (1.2266 * a / (c * sq) - tl), g = 1.0 - kFootAbsorb * cov;
            f.setAnalog(-g, g * tau, 0, 1, tau + tl, tau * tl, s_.sampleRate);
            return;
        }
        // Unflanged pipe reflectance, low-frequency fit:
        //   |R| ~ 1 - (ka)^2/2  -> one-pole lowpass with time constant a/c
        //   phase ~ end correction 0.6133 a -> round-trip delay 1.2266 a/c, split between
        //   the lowpass (a/c) and a first-order allpass (2 tauA).
        const double a = footR_;
        const double tl = a / c_;
        const double tauA = 0.1133 * a / c_;
        // R = -(1 - s tauA) / ((1 + s tauA)(1 + s tl))
        f.setAnalog(-1, tauA, 0, 1, tauA + tl, tauA * tl, s_.sampleRate);
    }

    float white() {  // xorshift, -1..1
        noise_ ^= noise_ << 13;
        noise_ ^= noise_ >> 17;
        noise_ ^= noise_ << 5;
        return float(noise_) * (2.f / 4294967295.f) - 1.f;
    }

    Geometry g_;
    Settings s_;
    float c_ = 343.f, rho_ = 1.2f;
    int nh_ = 0;
    int ns_ = 1;   // bore segments
    bool taper_ = false;
    float topR_ = 0.0059f, footR_ = 0.0059f;
    std::array<DelayLine<kSegN>, kMaxSegs> right_{}, left_{};
    std::array<float, kMaxSegs> segDelay_{};
    std::array<float, kMaxSegs> segGain_{};
    std::array<float, kMaxSegs> segLen_{};
    std::array<float, kMaxSegs> segR_{}, k1_{}, k2_{}, nodeR_{};
    std::array<int, kMaxSegs> holeAt_{};
    std::array<int, kMaxHoles> holeNode_{};
    std::array<OnePole, kMaxSegs> wallR_{}, wallL_{};
    float wallMix_ = 0.f;
    bool valid_ = false;
    std::array<Biquad, kMaxHoles> holeFilt_{};
    std::array<float, kMaxHoles> open_{};
    Biquad windowFilt_, footFilt_, footStop_;
    bool footLive_ = false;
    float footCover_ = 0.f, footTarget_ = 0.f;
    int footHold_ = 0;   // samples left resting half way
    DelayLine<kJetN> jetDelay_;
    DcBlock dc_;
    float breath_ = 0.f, pBreath_ = 0.f, lastWin_ = 0.f;
    static constexpr float kBreathHold = 0.04f;   // JS VW_BREATH_HOLD
    bool blowing_ = false;
    float jetLp_ = 0.f, jetLpCoef_ = 0.f;
    float lastTopOut_ = 0.f, lastSplit_ = 0.f, lastUjet_ = 0.f, lastBreathForLp_ = -1.f, jetLp2_ = 0.f;
    float etaLp_ = 0.f, etaLp2_ = 0.f, postCoef_ = 1.f, lastBreathForPost_ = -1.f, lastQ_ = 0.f, tauRad_ = 0.f;
    DcBlock vWinDc_;
    float jdSmooth_ = 2000.f;
    struct Leak {  // passes AC, lets DC decay with a ~50 ms time constant
        float process(float x) { dc += 0.0002f * (x - dc); return x - 0.0002f * dc; }
        float dc = 0.f;
    } topLeak_;
    uint32_t noise_ = 22222u;
    // the jet's own sound (jetEdge, jetHiss)
    float etaSeen_ = 0.f, swing_ = 0.f, swingDecay_ = 1.f, edgeLp_ = 0.f, edgeLp2_ = 0.f, edgeCoef_ = 0.f;
    float ramp_ = 1.f, rampTo_ = 1.f, rampCoef_ = 1.f;   // jetRamp
    float hiss_ = 0.f, hissCoef_ = 0.f;
    uint32_t hissNoise_ = 97531u;
};

}  // namespace vw
