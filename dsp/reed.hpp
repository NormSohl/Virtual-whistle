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
// ReedCylinder is only the test instrument for step 1: one bore segment, wall losses, unflanged
// foot. Step 2 puts the same exciter at the top of a bore with toneholes.
//
// Portable C++17, header-only, no heap allocation and no locks after construction.
#pragma once

#include <cmath>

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
        y1_ = y2_ = dp1_ = 0.f;
        u_ = 0.f;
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
        const float q = pm - 2.f * a;  // dp if no flow
        float dp, u;
        if (h <= 0.f) {
            dp = q;
            u = 0.f;
        } else {
            // dp + Z0 W sqrt(2/rho) sign(dp) sqrt|dp| = q: solve for s = sqrt|dp|.
            const float W = p_.width * h;
            const float beta = z0_ * W * sqrt2rho_;
            const float aq = std::fabs(q);
            const float s = 0.5f * (std::sqrt(beta * beta + 4.f * aq) - beta);
            dp = q >= 0.f ? s * s : -s * s;
            u = (q >= 0.f ? 1.f : -1.f) * W * s * sqrt2rho_;
        }
        dp1_ = dp;
        u_ = u;
        p_mp_ = 2.f * a + z0_ * u;
        return a + z0_ * u;  // b = p - a, p = 2a + Z0 u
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
};

struct CylinderGeometry {
    float boreRadius = 0.006f;  // 12 mm bore (duduk body, Maugeais & Dalmont Fig. 1)
    float length = 0.354f;      // reed end to foot
};

struct ReedSettings {
    float sampleRate = 96000.f;
    float tempC = 30.f;
    float dispersion = 0.991f;  // as the whistle: boundary-layer slowing of sound in the bore
    float wallLoss = 1.f;       // viscothermal wall losses, 1 = physical strength, 0 = off
    float noise = 0.f;          // breath noise, fraction of mouth pressure (0 = clean, for tests)
    bool mouthpieceOut = false; // output mouthpiece pressure (Pa) instead of the radiated sound
};

class ReedCylinder {
public:
    static constexpr int kN = 1024;

    bool init(const CylinderGeometry& g, const ReedParams& rp, const ReedSettings& s) {
        g_ = g;
        s_ = s;
        c_ = 331.3f * std::sqrt((s.tempC + 273.15f) / 273.15f) * s.dispersion;
        rho_ = 1.2041f * 293.15f / (s.tempC + 273.15f);
        z0_ = rho_ * c_ / (kPi * g.boreRadius * g.boreRadius);
        delay_ = g.length / c_ * s.sampleRate;
        right_.clear();
        left_.clear();
        wallR_.reset();
        wallL_.reset();
        footFilt_.reset();
        out_ = DcBlock();
        lastU_ = 0.f;
        breath_ = 0.f;
        noise_ = 22222u;
        valid_ = g.boreRadius > 0.f && delay_ >= 2.f && delay_ <= float(kN - 3);
        if (!valid_) return false;
        if (s.wallLoss > 0.f) {
            fitWallLoss(g.length, g.boreRadius, s.wallLoss, s.sampleRate, wallR_);
            wallL_ = wallR_;
        }
        // Unflanged foot, same reflectance as the whistle's (Whistle::designFoot).
        const double a = g.boreRadius, tl = a / c_, tauA = 0.1133 * a / c_;
        footFilt_.setAnalog(-1, tauA, 0, 1, tauA + tl, tauA * tl, s.sampleRate);
        reed_.init(rp, z0_, rho_, s.sampleRate);
        return true;
    }

    bool valid() const { return valid_; }
    // Breath as a fraction of the reed's closing pressure at rest opening (K H).
    void setBreath(float b) { breath_ = b < 0.f ? 0.f : b; }
    void setEmbouchure(float openScale, float freqScale) { reed_.setScales(openScale, freqScale); }
    const ReedExciter& reed() const { return reed_; }
    float speedOfSound() const { return c_; }
    float closingPressure() const { return reed_.closingPressure(); }

    float process() {
        if (!valid_) return 0.f;
        float aTop = left_.read(delay_);
        float aFoot = right_.read(delay_);
        if (s_.wallLoss > 0.f) {
            aTop = wallL_.process(aTop);
            aFoot = wallR_.process(aFoot);
        }
        float pm = breath_ * reed_.closingPressure();
        if (s_.noise > 0.f) pm *= 1.f + s_.noise * white();
        right_.write(reed_.process(pm, aTop));
        const float refl = footFilt_.process(aFoot);
        left_.write(refl);
        // Radiated sound ~ d/dt of the flow leaving the foot (pressure units, scaled by Z0).
        const float uFoot = aFoot - refl;
        const float y = out_.process(uFoot - lastU_);
        lastU_ = uFoot;
        return s_.mouthpieceOut ? reed_.mouthpiecePressure() : y;
    }

private:
    float white() {
        noise_ ^= noise_ << 13;
        noise_ ^= noise_ >> 17;
        noise_ ^= noise_ << 5;
        return float(noise_) * (2.f / 4294967295.f) - 1.f;
    }

    CylinderGeometry g_;
    ReedSettings s_;
    ReedExciter reed_;
    float c_ = 343.f, rho_ = 1.2f, z0_ = 1.f, delay_ = 2.f;
    DelayLine<kN> right_, left_;
    OnePole wallR_, wallL_;
    Biquad footFilt_;
    DcBlock out_;
    float lastU_ = 0.f, breath_ = 0.f;
    bool valid_ = false;
    uint32_t noise_ = 22222u;
};

}  // namespace vw
