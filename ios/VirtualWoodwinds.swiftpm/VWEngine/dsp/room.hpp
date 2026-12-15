// Room reverb: the play page's synthetic room (web/play.template.html, roomImpulse and its ConvolverNode),
// for the native engines (the iPad app now, the Daisy later).
//
// RoomImpulse builds the page's impulse response bit for bit in double precision: filtered noise that
// darkens as it dies, after a pre-delay, unit energy per channel. RoomConvolver runs it on a mono input
// with uniformly partitioned FFT convolution (overlap-save). The partition is no longer than the
// pre-delay, whose samples are all zero, so the wet sound costs no delay: the dry sound is not convolved
// here at all, and the first wet sample is due a whole partition after its input.
//
// Memory is allocated in init() only (main thread); process() allocates nothing and takes no locks.
#pragma once

#include <cmath>
#include <complex>
#include <cstdint>
#include <vector>

namespace vw {

struct RoomSpec {
    double t60 = 0.45;   // seconds to die away by 60 dB
    double wet = 0.30;   // wet level (the IR has unit energy, so wet is the rms ratio)
    double pre = 0.006;  // pre-delay, seconds
};

// The page's roomImpulse(sr, r): two channels, seed shared and carried from left to right.
inline void roomImpulse(double sr, const RoomSpec& r, std::vector<float>& left, std::vector<float>& right) {
    const int n = (int)std::ceil((r.pre + r.t60) * sr), p0 = (int)std::lround(r.pre * sr);
    // The page's generator in JS numbers: the product is rounded to a double before ">>> 0" wraps it,
    // so plain uint32 arithmetic would give other noise.
    double seed = 12345;
    auto rnd = [&seed]() { seed = std::fmod(seed * 1103515245.0 + 12345.0, 4294967296.0); return seed / 2147483648.0 - 1; };
    for (int c = 0; c < 2; ++c) {
        std::vector<float>& x = c == 0 ? left : right;
        x.assign(n, 0.f);
        std::vector<double> xd(n, 0.0);
        double lp = 0, e2 = 0;
        for (int i = p0; i < n; ++i) {
            const double t = (double)(i - p0) / sr;
            const double fc = 7000 * std::pow(600.0 / 7000, std::fmin(1.0, t / r.t60));
            const double a = std::exp(-2 * M_PI * fc / sr);
            lp = a * lp + (1 - a) * rnd();
            const float xi = (float)(lp * std::exp(-6.91 * t / r.t60) * std::fmin(1.0, t / 0.002));   // the page stores float32
            xd[i] = xi;
            e2 += (double)xi * xi;
        }
        const double k = 1 / std::sqrt(e2);
        for (int i = p0; i < n; ++i) x[i] = (float)(xd[i] * k);
    }
}

class RoomConvolver {
public:
    static constexpr int kB = 256, kN = 2 * kB;   // partition and FFT size

    // False when the pre-delay is shorter than a partition (the wet sound would come late).
    bool init(double sampleRate, const RoomSpec& r) {
        wet_ = (float)r.wet;
        if (std::lround(r.pre * sampleRate) < kB) return false;
        std::vector<float> ir[2];
        roomImpulse(sampleRate, r, ir[0], ir[1]);
        const int len = (int)ir[0].size() - kB;   // first kB samples are zero (pre-delay): dropped
        parts_ = (len + kB - 1) / kB;
        makeTwiddles();
        for (int c = 0; c < 2; ++c) {
            H_[c].assign((size_t)parts_ * kN, {0.f, 0.f});
            for (int p = 0; p < parts_; ++p) {
                Cx* h = &H_[c][(size_t)p * kN];
                for (int i = 0; i < kB; ++i) {
                    const int k = kB + p * kB + i;
                    h[i] = {k < (int)ir[c].size() ? ir[c][k] : 0.f, 0.f};
                }
                fft(h, false);
            }
        }
        fdl_.assign((size_t)parts_ * kN, {0.f, 0.f});
        in_.assign(kN, 0.f);
        work_.assign(kN, {0.f, 0.f});
        acc_.assign(kN, {0.f, 0.f});
        out_[0].assign(kB, 0.f);
        out_[1].assign(kB, 0.f);
        pos_ = 0;
        head_ = 0;
        return true;
    }

    float wet() const { return wet_; }

    // One sample in (mono), the wet sound out (left, right), unscaled by wet().
    void process(float x, float& l, float& r) {
        l = out_[0][pos_];
        r = out_[1][pos_];
        in_[kB + pos_] = x;
        if (++pos_ == kB) { pos_ = 0; block(); }
    }

private:
    using Cx = std::complex<float>;

    void block() {
        // Input spectrum of the last two partitions into the frequency delay line.
        head_ = (head_ + parts_ - 1) % parts_;
        Cx* X = &fdl_[(size_t)head_ * kN];
        for (int i = 0; i < kN; ++i) X[i] = {in_[i], 0.f};
        fft(X, false);
        for (int i = 0; i < kB; ++i) in_[i] = in_[kB + i];
        for (int c = 0; c < 2; ++c) {
            for (int i = 0; i < kN; ++i) acc_[i] = {0.f, 0.f};
            for (int p = 0; p < parts_; ++p) {
                const Cx* Xp = &fdl_[(size_t)((head_ + p) % parts_) * kN];
                const Cx* Hp = &H_[c][(size_t)p * kN];
                for (int i = 0; i < kN; ++i) acc_[i] += Xp[i] * Hp[i];
            }
            for (int i = 0; i < kN; ++i) work_[i] = acc_[i];
            fft(work_.data(), true);
            for (int i = 0; i < kB; ++i) out_[c][i] = work_[kB + i].real() / kN;
        }
    }

    void makeTwiddles() {
        tw_.resize(kN / 2);
        for (int i = 0; i < kN / 2; ++i) tw_[i] = std::polar(1.0f, (float)(-2 * M_PI * i / kN));
    }

    void fft(Cx* a, bool inverse) const {   // in place, radix 2
        for (int i = 1, j = 0; i < kN; ++i) {
            int bit = kN >> 1;
            for (; j & bit; bit >>= 1) j ^= bit;
            j ^= bit;
            if (i < j) std::swap(a[i], a[j]);
        }
        for (int len = 2; len <= kN; len <<= 1) {
            const int step = kN / len;
            for (int i = 0; i < kN; i += len) {
                for (int k = 0; k < len / 2; ++k) {
                    Cx w = tw_[k * step];
                    if (inverse) w = std::conj(w);
                    const Cx u = a[i + k], v = a[i + k + len / 2] * w;
                    a[i + k] = u + v;
                    a[i + k + len / 2] = u - v;
                }
            }
        }
    }

    float wet_ = 0.f;
    int parts_ = 0, pos_ = 0, head_ = 0;
    std::vector<Cx> H_[2], fdl_, work_, acc_, tw_;
    std::vector<float> in_, out_[2];
};

}  // namespace vw
