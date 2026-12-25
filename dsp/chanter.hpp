// virtual-whistle: bagpipe chanter: a stiff cane double reed on a conical bore.
//
// Grand cornemuse step 1 (data/grand_cornemuse/README.md). Kept separate from reed.hpp on purpose: the
// duduk's reed is a large, soft, flattened reed with a low resonance (480 Hz) that pulls the pitch and
// answers the lips; a chanter reed is a small, stiff double reed on a narrow conical staple, resonating
// far above the notes it plays (Carral 2005: 4.2-4.8 kHz, Q ~ 12), blown by a steady bag with no lips.
//
// Reed (DoubleReed): one-mass oscillator for the blade tips, measured values from Carral, "Relationship
// between the physical parameters of musical wind instruments and the psychoacoustic attributes of the
// produced sound", PhD thesis, Edinburgh 2005, Table 7.1-7.2 (Scottish Border chanter, cane reed):
//   y'' / wr^2 + y' / (Q wr) + y = -dp / k      k = stiffness per unit area, Pa/m
// Flow (Almeida, Vergez & Causse, "Quasi-static non-linear characteristics of double-reed instruments",
// JASA 2007): Bernoulli jet through the tip opening S = w h, then partial pressure recovery Cp in the
// conical staple (a diffuser) of constriction area Sc:
//   dp = rho/2 u^2 (1/S^2 - Cp/Sc^2)
// i.e. an effective opening S_eff = 1 / sqrt(1/S^2 - Cp/Sc^2) in the plain Bernoulli law; solved in
// closed form with the bore each sample, as the duduk's exciter is.
//
// Bore (ChanterBore): piecewise-cylindrical segments following a radius profile (a cone becomes short
// steps), joined by pressure-continuity junctions (Kelly-Lochbaum, with area change); a tonehole sits at
// a junction. Unflanged open foot. Same tonehole and wall-loss filters as the whistle.
//
// Portable C++17, header-only, no heap allocation and no locks after construction.
#pragma once

#include <array>
#include <cmath>
#include <cstdint>

#include "whistle.hpp"

namespace vw {

struct DoubleReedParams {
    float opening = 0.0003f;      // H, tip opening at rest, m (Carral: 0.225-0.35 mm)
    float stiffness = 55.0e6f;    // k, Pa/m (Carral: 45-70 MPa/m); closing pressure k H ~ 16.5 kPa
    float freqHz = 4500.f;        // reed resonance (Carral: 4.2-4.8 kHz)
    float q = 12.f;               // resonance / 3 dB bandwidth (Carral: 300-400 Hz at ~4.5 kHz)
    float width = 0.005f;         // effective tip width, m: S = width * h. Eye-shaped opening (pi/4 x head width) times a
                                  // jet contraction ~0.6; 5 mm holds every note within ~30 c over +-10 % bag pressure,
                                  // 10 mm (no contraction) jumps registers (results 2026-12-02 step 2)
    float stapleArea = 8.0e-6f;   // staple constriction cross-section Sc, m^2 (3.2 mm ID)
    float recovery = 0.8f;        // pressure recovery coefficient Cp in the staple (Almeida et al.: 0.8, oboe)
    float stiffening = 0.f;       // reed scraped thin at the tip, thick at the root (Norm 2026-12-03): it closes from the tip
                                  // and stiffens as it closes. Extra restoring pressure stiffening * k H * u^3, u = closed
                                  // fraction of the rest opening. 0 = uniform reed (the published models).
    float stiffeningOnset = 0.f;  // closed fraction where the stiffening starts; u is then measured from here
                                  // (Avanzini & van Walstijn 2004: a tapered reed is ~linear until late, then stiffens
                                  // steeply as it curls). 0 = from the start (as the plain `stiffening`).
    float curlFreqRise = 0.f;     // reed resonance x (1 + curlFreqRise * c^1) as it curls (c = 0..1 past the onset):
                                  // a shorter, lighter part is left free (same source). 0 = fixed resonance.
    float pressureStiffening = 0.f; // van Walstijn & Avanzini 2007 (Acta Acustica 93:435), clarinet reed curling onto the lay:
                                  // stiffness per area flat up to a knee, then rising ~linearly with the pressure across the
                                  // reed (their Fig. 3: x2.8 from ~0.5 to ~2.7 x k H); constant mass, so the resonance rises
                                  // as sqrt. Slope per k H of pressure past the knee; 0 = constant stiffness (published).
    float pressureKnee = 0.5f;    // where that rise starts, as a fraction of k H
    float pumpWidth = 0.f;        // reed-induced flow u_r = S_r dy/dt (same source, eq. 6): S_r = pumpWidth x tip width x
                                  // an effective length; given here as the area S_r in m^2 directly. 0 = off (published).
    float leak = 0.f;             // opening (fraction of rest) the flow still sees when the blades meet: a double reed
                                  // never seals; its edges keep leaking (Almeida, Vergez & Causse 2007: ~10 % of the
                                  // peak flow). 0 = seals (the published models).
};

class DoubleReed {
public:
    void init(const DoubleReedParams& p, float z0, float rho, float fs) {
        p_ = p;
        z0_ = z0;
        rho_ = rho;
        fs_ = fs;
        sqrt2rho_ = std::sqrt(2.f / rho);
        // Bilinear-style coefficients of the oscillator, driven by last sample's dp.
        w_ = 2.0 * 3.141592653589793 * double(p.freqHz);
        coeffs(w_, k1_, k2_, kp_);
        invSc2_ = p.stapleArea > 0.f ? p.recovery / (p.stapleArea * p.stapleArea) : 0.f;
        setCavity(0.f);
        y1_ = y2_ = dp1_ = u_ = 0.f;
    }

    // Reed + staple volume as a lumped compliance, given as V / (S c) seconds (S = bore area at the reed).
    void setCavity(float travelSeconds) {
        zc_ = travelSeconds > 0.f ? travelSeconds : 0.f;
        alpha_ = 1.f / (1.f + 2.f * fs_ * zc_);
        pc1_ = dc1_ = 0.f;
    }

    float closingPressure() const { return p_.stiffness * p_.opening; }

    // The lips on the reed while it plays (the shawms, 2026-12-23): opening (m), resonance (Hz), q, cavity (seconds
    // of travel). The closing pressure stays: lips that narrow the slit stiffen the reed as much.
    void setLips(float opening, float freqHz, float q, float travelSeconds) {
        const float kH = closingPressure();
        p_.opening = opening;
        p_.stiffness = kH / opening;
        p_.freqHz = freqHz;
        p_.q = q;
        w_ = 2.0 * 3.141592653589793 * double(freqHz);
        coeffs(w_, k1_, k2_, kp_);
        zc_ = travelSeconds;
        alpha_ = 1.f / (1.f + 2.f * fs_ * zc_);
    }

    void coeffs(double w, float& k1, float& k2, float& kp, double stiffness = 0.0) const {
        const double A = double(fs_) * fs_ / (w * w), B = double(fs_) / (2.0 * p_.q * w);
        const double c0 = A + B;
        k1 = float((2.0 * A - 1.0) / c0);
        k2 = float((B - A) / c0);
        kp = float(-1.0 / ((stiffness > 0.0 ? stiffness : double(p_.stiffness)) * c0));
    }

    float process(float pm, float a) {
        float drive = dp1_;
        float k1 = k1_, k2 = k2_, kp = kp_;
        if ((p_.stiffening > 0.f || p_.curlFreqRise > 0.f) && y1_ < 0.f) {
            const float u = -y1_ / p_.opening;
            const float c = u > p_.stiffeningOnset ? (u - p_.stiffeningOnset) / (1.f - p_.stiffeningOnset) : 0.f;
            drive -= p_.stiffening * p_.stiffness * p_.opening * c * c * c;
            if (p_.curlFreqRise > 0.f && c > 0.f) coeffs(w_ * (1.0 + double(p_.curlFreqRise) * c), k1, k2, kp);
        }
        if (p_.pressureStiffening > 0.f) {
            const float x = dp1_ / (p_.stiffness * p_.opening) - p_.pressureKnee;
            if (x > 0.f) {
                const double r = 1.0 + double(p_.pressureStiffening) * x;     // stiffness ratio; mass constant
                coeffs(w_ * std::sqrt(r), k1, k2, kp, double(p_.stiffness) * r);
            }
        }
        float y = k1 * y1_ + k2 * y2_ + kp * drive;
        if (y < -p_.opening) y = -p_.opening;
        y2_ = y1_;
        y1_ = y;
        float h = p_.opening + y;
        if (p_.leak > 0.f && h < p_.leak * p_.opening) h = p_.leak * p_.opening;
        float base = alpha_ * (2.f * a + zc_ * (2.f * fs_ * pc1_ + dc1_));
        const float zEff = alpha_ * z0_;
        float ur = 0.f;
        if (p_.pumpWidth > 0.f) {            // blades closing (y falling) push air into the bore
            ur = -p_.pumpWidth * (y1_ - y2_) * fs_;
            base += zEff * ur;
        }
        const float q = pm - base;
        float dp, u;
        if (h <= 0.f) {
            dp = q;
            u = 0.f;
        } else {
            const float S = p_.width * h;
            float inv = 1.f / (S * S) - invSc2_;
            const float floorInv = 0.1f / (S * S);       // recovery can never undo more than 90 % of the jet loss
            if (inv < floorInv) inv = floorInv;
            const float Seff = 1.f / std::sqrt(inv);
            const float beta = zEff * Seff * sqrt2rho_;
            const float s = 0.5f * (std::sqrt(beta * beta + 4.f * std::fabs(q)) - beta);
            dp = q >= 0.f ? s * s : -s * s;
            u = (q >= 0.f ? 1.f : -1.f) * Seff * s * sqrt2rho_;
        }
        dp1_ = dp;
        u_ = u + ur;
        const float p = base + zEff * u;
        const float dpdt = 2.f * fs_ * (p - pc1_) - dc1_;
        pc1_ = p;
        dc1_ = dpdt;
        pmp_ = p;
        return p - a;
    }

    float flow() const { return u_; }
    float mouthpiecePressure() const { return pmp_; }
    float opening() const { return p_.opening + y1_; }

private:
    DoubleReedParams p_;
    float z0_ = 1.f, rho_ = 1.2f, fs_ = 96000.f, sqrt2rho_ = 1.f, invSc2_ = 0.f;
    float k1_ = 0, k2_ = 0, kp_ = 0;
    double w_ = 1.0;
    float y1_ = 0, y2_ = 0, dp1_ = 0, u_ = 0, pmp_ = 0;
    float zc_ = 0, alpha_ = 1, pc1_ = 0, dc1_ = 0;
};

constexpr int kChanterMaxHoles = 12;
constexpr int kChanterMaxProfile = 40;
constexpr int kChanterMaxSeg = 96;

struct ChanterGeometry {
    // Bore profile from the reed end (top of the bore, x = 0) to the foot: points (x m, radius m), straight
    // lines between, at least two points; the last point's x is the bore length.
    int numProfile = 0;
    std::array<float, kChanterMaxProfile> profX{}, profR{};
    float reedVolume = 0.f;      // reed + staple volume, m^3 (stands in for the missing apex of the cone)
    float maxStep = 0.015f;      // longest cylinder step, m
    int numHoles = 0;
    std::array<float, kChanterMaxHoles> holePos{};    // m from the top of the bore, in bore order
    std::array<float, kChanterMaxHoles> holeRadius{};
    std::array<float, kChanterMaxHoles> chimney{};
    // Join the two segments at a node with no hole where the bore is the same on both sides (it scatters
    // nothing), as the page's VwChanter does (2026-12-04, for CPU): the drones' cylindrical joints become a few
    // long segments. Off by default, so offline renders keep the grid they were tuned on.
    bool mergeCylinders = false;
};

struct ChanterSettings {
    float sampleRate = 96000.f;
    float tempC = 25.f;
    float dispersion = 0.991f;   // as the whistle and duduk
    float wallLoss = 1.f;
    float noise = 0.f;
    bool radiation = true;
    bool mouthpieceOut = false;
};

class Chanter {
public:
    static constexpr int kSegN = 256;

    bool init(const ChanterGeometry& g, const DoubleReedParams& rp, const ChanterSettings& s) {
        valid_ = false;
        g_ = g;
        s_ = s;
        c_ = 331.3f * std::sqrt((s.tempC + 273.15f) / 273.15f) * s.dispersion;
        rho_ = 1.2041f * 293.15f / (s.tempC + 273.15f);
        nh_ = g.numHoles < 0 ? 0 : (g.numHoles > kChanterMaxHoles ? kChanterMaxHoles : g.numHoles);
        if (g.numProfile < 2 || g.numProfile > kChanterMaxProfile || s.sampleRate <= 0.f) return false;
        const float L = g.profX[g.numProfile - 1];
        const float minLen = 2.05f * c_ / s.sampleRate;  // every segment >= ~2 samples of travel
        // Nodes: every hole, plus grid points no closer than minLen to a hole or to each other.
        float nodes[kChanterMaxSeg + 1];
        int nn = 0;
        nodes[nn++] = 0.f;
        int hi = 0;
        const float step = g.maxStep > minLen ? g.maxStep : minLen;
        float x = 0.f;
        while (true) {
            const float next = x + step;
            // place holes that fall before the next grid point
            while (hi < nh_ && g.holePos[hi] < next) {
                if (g.holePos[hi] - nodes[nn - 1] < minLen || L - g.holePos[hi] < minLen) return false;
                if (nn >= kChanterMaxSeg) return false;
                holeNode_[hi] = nn;
                nodes[nn++] = g.holePos[hi];
                ++hi;
            }
            if (next >= L - minLen) break;
            const float nextHole = hi < nh_ ? g.holePos[hi] : 1e9f;
            if (next - nodes[nn - 1] >= minLen && nextHole - next >= minLen) {
                if (nn >= kChanterMaxSeg) return false;
                nodes[nn++] = next;
            }
            x = next;
        }
        if (hi != nh_) return false;
        nodes[nn++] = L;
        if (g.mergeCylinders) {   // web/chanter-model.js, the same test in the same order
            bool isHole[kChanterMaxSeg + 1] = {};
            for (int i = 0; i < nh_; ++i) isHole[holeNode_[i]] = true;
            int keep[kChanterMaxSeg + 1], nk = 0;
            keep[nk++] = 0;
            for (int k = 1; k < nn - 1; ++k) {
                const int prev = keep[nk - 1];
                const float rL = radiusAt(0.5f * (nodes[k - 1] + nodes[k])), rR = radiusAt(0.5f * (nodes[k] + nodes[k + 1]));
                if (isHole[k] || rL != rR || radiusAt(0.5f * (nodes[prev] + nodes[k + 1])) != rR) keep[nk++] = k;
            }
            keep[nk++] = nn - 1;
            int remap[kChanterMaxSeg + 1] = {};
            for (int j = 0; j < nk; ++j) remap[keep[j]] = j;
            for (int i = 0; i < nh_; ++i) holeNode_[i] = remap[holeNode_[i]];
            for (int j = 0; j < nk; ++j) nodes[j] = nodes[keep[j]];
            nn = nk;
        }
        ns_ = nn - 1;
        for (int k = 0; k < ns_; ++k) {
            segLen_[k] = nodes[k + 1] - nodes[k];
            segDelay_[k] = segLen_[k] / c_ * s.sampleRate;
            if (!(segDelay_[k] >= 2.f && segDelay_[k] <= float(kSegN - 3))) return false;
            radius_[k] = radiusAt(0.5f * (nodes[k] + nodes[k + 1]));
            Y_[k] = kPi * radius_[k] * radius_[k];  // admittance ~ area (common rho c dropped)
        }
        for (auto& d : right_) d.clear();
        for (auto& d : left_) d.clear();
        for (auto& f : wallR_) f.reset();
        for (auto& f : wallL_) f.reset();
        for (auto& h : holeFilt_) h.reset();
        footFilt_.reset();
        out_ = DcBlock();
        lastU_ = breath_ = 0.f;
        damp_ = 1.f;
        noise_ = 22222u;
        if (s.wallLoss > 0.f)
            for (int k = 0; k < ns_; ++k) {
                fitWallLoss(segLen_[k], radius_[k], s.wallLoss, s.sampleRate, wallR_[k]);
                wallL_[k] = wallR_[k];
            }
        for (int i = 0; i < nh_; ++i) setOpenness(i, 0.f, true);
        const double a = radius_[ns_ - 1], tl = a / c_, tauA = 0.1133 * a / c_;
        footFilt_.setAnalog(-1, tauA, 0, 1, tauA + tl, tauA * tl, s.sampleRate);
        const float S0 = kPi * radius_[0] * radius_[0];
        z0_ = rho_ * c_ / S0;
        reed_.init(rp, z0_, rho_, s.sampleRate);
        reed_.setCavity(g.reedVolume / (S0 * c_));
        valid_ = true;
        return true;
    }

    bool valid() const { return valid_; }
    int numSegments() const { return ns_; }
    int numHoles() const { return nh_; }
    float closingPressure() const { return reed_.closingPressure(); }
    const DoubleReed& reed() const { return reed_; }
    // Test mode: drive the bore with a volume flow (m^3/s) instead of the reed; process() then returns the
    // pressure at the top of the bore (Pa). Used to check the bore's input impedance against the
    // impedance model.
    void setFlowDrive(bool on, float u = 0.f) {
        flowMode_ = on;
        flowIn_ = u;
    }
    void setLips(float opening, float freqHz, float q, float volume) {   // volume in m^3, as reedVolume
        reed_.setLips(opening, freqHz, q, volume / (kPi * radius_[0] * radius_[0] * c_));
    }
    float openness(int hole) const { return hole >= 0 && hole < nh_ ? open_[hole] : 0.f; }
    // Bag pressure as a fraction of the reed's closing pressure k H.
    void setBreath(float b) { breath_ = b < 0.f ? 0.f : b; }
    void setDamp(float d) { damp_ = d; }   // 1 = none; scales the waves at both ends of the bore
    void setOpenness(int hole, float o, bool force = false) {
        if (hole < 0 || hole >= nh_) return;
        o = o < 0.f ? 0.f : (o > 1.f ? 1.f : o);
        if (!force && std::fabs(o - open_[hole]) < 1e-4f) return;
        open_[hole] = o;
        const int n = holeNode_[hole];  // junction between segments n-1 and n
        const float aEq = std::sqrt(0.5f * (radius_[n - 1] * radius_[n - 1] + radius_[n] * radius_[n]));
        designToneHole(holeFilt_[hole], o, aEq, g_.holeRadius[hole], g_.chimney[hole], c_, s_.radiation, s_.sampleRate);
    }

    float process() {
        if (!valid_) return 0.f;
        float rOut[kChanterMaxSeg], lOut[kChanterMaxSeg];
        for (int k = 0; k < ns_; ++k) {
            rOut[k] = right_[k].read(segDelay_[k]);
            lOut[k] = left_[k].read(segDelay_[k]);
            if (s_.wallLoss > 0.f) {
                rOut[k] = wallR_[k].process(rOut[k]);
                lOut[k] = wallL_[k].process(lOut[k]);
            }
        }
        float pTop = 0.f;
        if (flowMode_) {
            pTop = 2.f * lOut[0] + z0_ * flowIn_;
            right_[0].write(pTop - lOut[0]);
        } else {
            float pm = breath_ * reed_.closingPressure();
            if (s_.noise > 0.f) pm *= 1.f + s_.noise * white();
            right_[0].write(reed_.process(pm, lOut[0]) * damp_);
        }
        float uOut = 0.f;
        int hole = 0;
        for (int n = 1; n < ns_; ++n) {
            const float a = rOut[n - 1], b = lOut[n];
            const float Y1 = Y_[n - 1], Y2 = Y_[n], Yb = 0.5f * (Y1 + Y2);
            const float w = (Y1 * a + Y2 * b) / Yb;  // = a + b when the areas match
            float pJ = w;
            if (hole < nh_ && holeNode_[hole] == n) {
                pJ = holeFilt_[hole].process(w);
                uOut += (w - pJ) * Yb / Y_[0];
                ++hole;
            }
            left_[n - 1].write(pJ - a);
            right_[n].write(pJ - b);
        }
        const float aFoot = rOut[ns_ - 1];
        const float refl = footFilt_.process(aFoot);
        left_[ns_ - 1].write(refl * damp_);
        uOut += (aFoot - refl) * Y_[ns_ - 1] / Y_[0];
        const float y = out_.process(uOut - lastU_);
        lastU_ = uOut;
        if (flowMode_) return pTop;
        return s_.mouthpieceOut ? reed_.mouthpiecePressure() : y;
    }

private:
    float radiusAt(float x) const {
        const int n = g_.numProfile;
        if (x <= g_.profX[0]) return g_.profR[0];
        for (int i = 1; i < n; ++i)
            if (x <= g_.profX[i]) {
                const float t = (x - g_.profX[i - 1]) / (g_.profX[i] - g_.profX[i - 1]);
                return g_.profR[i - 1] + t * (g_.profR[i] - g_.profR[i - 1]);
            }
        return g_.profR[n - 1];
    }
    float white() {
        noise_ ^= noise_ << 13;
        noise_ ^= noise_ >> 17;
        noise_ ^= noise_ << 5;
        return float(noise_) * (2.f / 4294967295.f) - 1.f;
    }

    ChanterGeometry g_;
    ChanterSettings s_;
    DoubleReed reed_;
    float c_ = 343.f, rho_ = 1.2f, z0_ = 1.f, flowIn_ = 0.f;
    bool flowMode_ = false;
    int nh_ = 0, ns_ = 0;
    std::array<DelayLine<kSegN>, kChanterMaxSeg> right_{}, left_{};
    std::array<float, kChanterMaxSeg> segDelay_{}, segLen_{}, radius_{}, Y_{};
    std::array<OnePole, kChanterMaxSeg> wallR_{}, wallL_{};
    std::array<Biquad, kChanterMaxHoles> holeFilt_{};
    std::array<int, kChanterMaxHoles> holeNode_{};
    std::array<float, kChanterMaxHoles> open_{};
    Biquad footFilt_;
    DcBlock out_;
    float lastU_ = 0.f, breath_ = 0.f, damp_ = 1.f;
    bool valid_ = false;
    uint32_t noise_ = 22222u;
};

}  // namespace vw
