// virtual-whistle: pressure-controlled reed exciter, and a plain reed cylinder to test it on.
//
// Duduk step 1 (docs/results/2026-12-01-duduk-reed-cylinder.md). The reed is the "three-equation"
// clarinet-type model used by Maugeais & Dalmont, "What makes the duduk special", Acta Acustica 8:60
// (2024), with their calibrated A-duduk values as defaults:
//   reed:  y'' / wr^2 + y' / (Qr wr) + y = -dp / K      (dp = mouth - mouthpiece pressure)
//   flow:  u = w h sign(dp) sqrt(2 |dp| / rho),  h = H + y  (u = 0 once the reed closes, h <= 0)
//   bore:  p = 2 a + Z0 u                                  (a = wave arriving from the bore)
// The flow equation and the bore are solved together in closed form each sample (a quadratic in
// sqrt|dp|), so no iteration and no flow regularisation are needed. The reed uses the previous
// sample's dp (Guillemain et al. 2005 discretisation), stable while wr << fs.
//
// ReedInstrument puts the exciter at the top of a bore with toneholes (duduk step 2); with no holes it
// is step 1's plain cylinder.
//
// Portable C++17, header-only, no heap allocation and no locks after construction.
#pragma once

#include <array>
#include <cmath>
#include <cstdint>

#include "whistle.hpp"

namespace vw {

struct ReedParams {
    float opening = 0.0003f;     // H, rest opening, m (paper: ~0.3 mm, +-30 %)
    float stiffness = 15.0e6f;   // K, Pa/m (P_cr = K H ~ 4500 Pa)
    float freqHz = 480.f;        // F_r, reed resonance (the duduk's low reed resonance)
    float q = 3.3f;              // Q_r (paper: 2.3 - 3.8)
    float width = 0.018f;        // w, effective reed opening width, m
};

class ReedExciter {
public:
    // z0 = characteristic impedance of the bore at the reed, Pa s / m^3.
    void init(const ReedParams& p, float z0, float rho, float fs) {
        p_ = p;
        z0_ = z0;
        rho_ = rho;
        fs_ = fs;
        sqrt2rho_ = std::sqrt(2.f / rho);
        setScales(1.f, 1.f);
        setCavity(0.f);
        y1_ = y2_ = dp1_ = 0.f;
        u_ = 0.f;
    }

    // Reed cavity (the reed's inner volume V) as a lumped compliance between reed and bore, given as its
    // low-frequency equivalent bore length V / S in seconds of travel (V / (S c)). Unlike extra bore, its
    // equivalent length shrinks as frequency rises (tan(k l) = k V / S). Trapezoidal rule, so the reed and
    // flow are still solved in closed form.
    void setCavity(float travelSeconds) {
        zc_ = travelSeconds > 0.f ? travelSeconds : 0.f;  // Z0 C = V / (S c), seconds
        alpha_ = 1.f / (1.f + 2.f * fs_ * zc_);
        pc1_ = dc1_ = 0.f;
    }

    // Live controls for embouchure: openScale multiplies the rest opening H (lip pressure closes the
    // reed), freqScale multiplies the reed resonance (lip position/pressure changes the vibrating
    // part). K stays fixed, so the closing pressure K H follows the opening.
    void setScales(float openScale, float freqScale) {
        h0_ = p_.opening * (openScale > 0.f ? openScale : 0.f);
        const double w = 2.0 * 3.141592653589793 * double(p_.freqHz) * (freqScale > 0.01f ? freqScale : 0.01f);
        const double fs = fs_;
        const double A = fs * fs / (w * w), B = fs / (2.0 * p_.q * w);
        const double c0 = A + B;
        k1_ = float((2.0 * A - 1.0) / c0);
        k2_ = float((B - A) / c0);
        kp_ = float(-1.0 / (double(p_.stiffness) * c0));
    }

    // Closing pressure at rest opening, Pa: breath is given as a fraction of this.
    float closingPressure() const { return p_.stiffness * p_.opening; }

    // One sample: mouth pressure pm (Pa), wave a arriving from the bore. Returns the wave sent into
    // the bore.
    float process(float pm, float a) {
        // Reed displacement from last sample's pressure difference; it can't pass the lay.
        float y = k1_ * y1_ + k2_ * y2_ + kp_ * dp1_;
        if (y < -h0_) y = -h0_;
        y2_ = y1_;
        y1_ = y;
        const float h = h0_ + y;
        // Mouthpiece pressure is base + zEff u: the bore (p = 2a + Z0 u_bore) behind the cavity, whose flow
        // C dp/dt is discretised with the trapezoidal rule.
        const float base = alpha_ * (2.f * a + zc_ * (2.f * fs_ * pc1_ + dc1_));
        const float zEff = alpha_ * z0_;
        const float q = pm - base;  // dp if no flow
        float dp, u;
        if (h <= 0.f) {
            dp = q;
            u = 0.f;
        } else {
            // dp + Z0 W sqrt(2/rho) sign(dp) sqrt|dp| = q: solve for s = sqrt|dp|.
            const float W = p_.width * h;
            const float beta = zEff * W * sqrt2rho_;
            const float aq = std::fabs(q);
            const float s = 0.5f * (std::sqrt(beta * beta + 4.f * aq) - beta);
            dp = q >= 0.f ? s * s : -s * s;
            u = (q >= 0.f ? 1.f : -1.f) * W * s * sqrt2rho_;
        }
        dp1_ = dp;
        u_ = u;
        const float p = base + zEff * u;
        const float dpdt = 2.f * fs_ * (p - pc1_) - dc1_;
        pc1_ = p;
        dc1_ = dpdt;
        p_mp_ = p;
        return p - a;  // wave sent into the bore
    }

    float flow() const { return u_; }
    float mouthpiecePressure() const { return p_mp_; }  // Pa
    float opening() const { return h0_ + y1_; }

private:
    ReedParams p_;
    float z0_ = 1.f, rho_ = 1.2f, fs_ = 96000.f, sqrt2rho_ = 1.f;
    float h0_ = 0.0003f;
    float k1_ = 0, k2_ = 0, kp_ = 0;
    float y1_ = 0, y2_ = 0, dp1_ = 0, u_ = 0, p_mp_ = 0;
    float zc_ = 0, alpha_ = 1, pc1_ = 0, dc1_ = 0;  // reed cavity
};

// Bore for a reed instrument: reed at the top, an equivalent reed length (the reed's inner volume as
// extra bore), then up to kMaxReedHoles toneholes and an unflanged open foot. No holes and no reed
// length is the plain cylinder of step 1.
constexpr int kMaxReedHoles = 12;

struct ReedGeometry {
    float boreRadius = 0.006f;  // 12 mm bore (duduk body, Maugeais & Dalmont Fig. 1)
    float length = 0.354f;      // top of the body to the foot
    float reedLength = 0.f;     // extra bore above the body (reed channel as a cylinder), m
    float reedVolume = 0.f;     // reed cavity as a lumped volume, given as its equivalent length V / S, m
    int numHoles = 0;
    // Hole centres from the top of the body, in bore order, at least ~2 samples of travel apart
    // (7 mm at 96 kHz; the duduk's two top holes are 12.3 mm apart, so it needs >= ~57 kHz).
    std::array<float, kMaxReedHoles> holePos{};
    std::array<float, kMaxReedHoles> holeRadius{};
    std::array<float, kMaxReedHoles> chimney{};
};

struct ReedSettings {
    float sampleRate = 96000.f;
    float tempC = 30.f;
    float dispersion = 0.991f;  // as the whistle: boundary-layer slowing of sound in the bore
    float wallLoss = 1.f;       // viscothermal wall losses, 1 = physical strength, 0 = off
    float noise = 0.f;          // breath noise, fraction of mouth pressure (0 = clean, for tests)
    bool radiation = true;      // radiation resistance at open holes
    bool mouthpieceOut = false; // output mouthpiece pressure (Pa) instead of the radiated sound
};

class ReedInstrument {
public:
    static constexpr int kSegN = 1024;

    // Returns false (and stays silent) if the geometry can't be modelled: holes in bore order inside
    // the body, every segment 2 .. kSegN - 3 samples of travel.
    bool init(const ReedGeometry& g, const ReedParams& rp, const ReedSettings& s) {
        valid_ = false;
        g_ = g;
        s_ = s;
        c_ = 331.3f * std::sqrt((s.tempC + 273.15f) / 273.15f) * s.dispersion;
        rho_ = 1.2041f * 293.15f / (s.tempC + 273.15f);
        z0_ = rho_ * c_ / (kPi * g.boreRadius * g.boreRadius);
        nh_ = g.numHoles < 0 ? 0 : (g.numHoles > kMaxReedHoles ? kMaxReedHoles : g.numHoles);
        float x[kMaxReedHoles + 2];
        x[0] = 0.f;
        for (int i = 0; i < nh_; ++i) x[i + 1] = g.reedLength + g.holePos[i];
        x[nh_ + 1] = g.reedLength + g.length;
        bool ok = g.boreRadius > 0.f && g.length > 0.f && s.sampleRate > 0.f;
        for (int k = 0; k < nh_ + 1; ++k) {
            segLen_[k] = x[k + 1] - x[k];
            segDelay_[k] = segLen_[k] / c_ * s.sampleRate;
            if (!(segDelay_[k] >= 2.f && segDelay_[k] <= float(kSegN - 3))) ok = false;
        }
        for (auto& d : right_) d.clear();
        for (auto& d : left_) d.clear();
        for (auto& f : wallR_) f.reset();
        for (auto& f : wallL_) f.reset();
        for (auto& h : holeFilt_) h.reset();
        footFilt_.reset();
        out_ = DcBlock();
        lastU_ = 0.f;
        breath_ = 0.f;
        noise_ = 22222u;
        if (!ok) return false;
        if (s.wallLoss > 0.f)
            for (int k = 0; k < nh_ + 1; ++k) {
                fitWallLoss(segLen_[k], g.boreRadius, s.wallLoss, s.sampleRate, wallR_[k]);
                wallL_[k] = wallR_[k];
            }
        for (int i = 0; i < nh_; ++i) setOpenness(i, 0.f, true);
        // Unflanged foot, same reflectance as the whistle's (Whistle::designFoot).
        const double a = g.boreRadius, tl = a / c_, tauA = 0.1133 * a / c_;
        footFilt_.setAnalog(-1, tauA, 0, 1, tauA + tl, tauA * tl, s.sampleRate);
        reed_.init(rp, z0_, rho_, s.sampleRate);
        reed_.setCavity(g.reedVolume / c_);
        valid_ = true;
        return true;
    }

    bool valid() const { return valid_; }
    int numHoles() const { return nh_; }
    // Breath as a fraction of the reed's closing pressure at rest opening (K H).
    void setBreath(float b) { breath_ = b < 0.f ? 0.f : b; }
    void setEmbouchure(float openScale, float freqScale) { reed_.setScales(openScale, freqScale); }
    // 0 = closed, 1 = fully open. Cheap enough to call every sample while a finger moves.
    void setOpenness(int hole, float o, bool force = false) {
        if (hole < 0 || hole >= nh_) return;
        o = o < 0.f ? 0.f : (o > 1.f ? 1.f : o);
        if (!force && std::fabs(o - open_[hole]) < 1e-4f) return;
        open_[hole] = o;
        designToneHole(holeFilt_[hole], o, g_.boreRadius, g_.holeRadius[hole], g_.chimney[hole], c_, s_.radiation,
                       s_.sampleRate);
    }
    float openness(int hole) const { return hole >= 0 && hole < nh_ ? open_[hole] : 0.f; }
    const ReedExciter& reed() const { return reed_; }
    float speedOfSound() const { return c_; }
    float closingPressure() const { return reed_.closingPressure(); }

    float process() {
        if (!valid_) return 0.f;
        float rOut[kMaxReedHoles + 1], lOut[kMaxReedHoles + 1];
        for (int k = 0; k < nh_ + 1; ++k) {
            rOut[k] = right_[k].read(segDelay_[k]);
            lOut[k] = left_[k].read(segDelay_[k]);
            if (s_.wallLoss > 0.f) {
                rOut[k] = wallR_[k].process(rOut[k]);
                lOut[k] = wallL_[k].process(lOut[k]);
            }
        }
        float pm = breath_ * reed_.closingPressure();
        if (s_.noise > 0.f) pm *= 1.f + s_.noise * white();
        right_[0].write(reed_.process(pm, lOut[0]));
        // Toneholes: shunt junctions. Flow out of a hole ~ (a + b - pJ) in pressure-wave units.
        float uOut = 0.f;
        for (int i = 0; i < nh_; ++i) {
            const float a = rOut[i], b = lOut[i + 1];
            const float pJ = holeFilt_[i].process(a + b);
            left_[i].write(pJ - a);
            right_[i + 1].write(pJ - b);
            uOut += a + b - pJ;
        }
        const float aFoot = rOut[nh_];
        const float refl = footFilt_.process(aFoot);
        left_[nh_].write(refl);
        uOut += aFoot - refl;
        // Radiated sound ~ d/dt of the total flow leaving holes and foot (all treated as one monopole).
        const float y = out_.process(uOut - lastU_);
        lastU_ = uOut;
        return s_.mouthpieceOut ? reed_.mouthpiecePressure() : y;
    }

private:
    float white() {
        noise_ ^= noise_ << 13;
        noise_ ^= noise_ >> 17;
        noise_ ^= noise_ << 5;
        return float(noise_) * (2.f / 4294967295.f) - 1.f;
    }

    ReedGeometry g_;
    ReedSettings s_;
    ReedExciter reed_;
    float c_ = 343.f, rho_ = 1.2f, z0_ = 1.f;
    int nh_ = 0;
    std::array<DelayLine<kSegN>, kMaxReedHoles + 1> right_{}, left_{};
    std::array<float, kMaxReedHoles + 1> segDelay_{}, segLen_{};
    std::array<OnePole, kMaxReedHoles + 1> wallR_{}, wallL_{};
    std::array<Biquad, kMaxReedHoles> holeFilt_{};
    std::array<float, kMaxReedHoles> open_{};
    Biquad footFilt_;
    DcBlock out_;
    float lastU_ = 0.f, breath_ = 0.f;
    bool valid_ = false;
    uint32_t noise_ = 22222u;
};

}  // namespace vw
