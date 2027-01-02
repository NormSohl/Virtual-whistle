// The native engine's safety net (vw_engine_health): an instrument that blows up (inf or NaN) is silenced, the
// room stays clean, and a fresh copy of an instrument plays again, as the app's watchdog does it.
//   native_health_harness good_spec.txt param value  (the wild copy sets param to value; prints one line; exit 0 when all hold)
#include <cmath>
#include <cstdlib>
#include <cstdio>
#include <fstream>
#include <sstream>
#include <string>
#include <vector>

#include "vw_engine.h"

static bool load(vw_engine* e, const char* path, const char* wild = nullptr, double wildValue = 0) {
    std::ifstream spec(path);
    std::string line;
    bool ok = false;
    while (std::getline(spec, line)) {
        std::istringstream s(line);
        std::string op; s >> op;
        if (op == "begin") vw_engine_flue_begin(e);
        else if (op == "param") { std::string k; double v; s >> k >> v; if (wild && k == wild) v = wildValue; vw_engine_flue_param(e, k.c_str(), v); }
        else if (op == "hole") { int i; double p, r, c; s >> i >> p >> r >> c; vw_engine_flue_hole(e, i, p, r, c); }
        else if (op == "commit") { double g, sc; int w; s >> g >> w >> sc; ok = vw_engine_flue_commit(e, g, w, sc) == 1; }
    }
    return ok;
}

int main(int argc, char** argv) {
    if (argc < 4) return 2;
    const double sr = 48000;
    vw_engine* e = vw_engine_create(sr);
    if (!vw_engine_set_room(e, 0.45, 0.3, 0.006)) return 2;
    std::vector<float> l(64), r(64);
    auto run = [&](double seconds, double& peak, bool& finite) {
        peak = 0; finite = true;
        for (int b = 0; b < (int)(seconds * sr / 64); ++b) {
            vw_engine_render(e, l.data(), r.data(), 64);
            vw_engine_collect(e);
            for (int k = 0; k < 64; ++k) {
                if (!std::isfinite(l[k]) || !std::isfinite(r[k])) finite = false;
                else peak = std::fmax(peak, std::fabs(l[k]));
            }
        }
    };
    vw_engine_set_breath(e, 0.6f);
    for (int i = 0; i < 12; ++i) vw_engine_set_hole(e, i, 0.f);
    double p0, p1, p2; bool f0, f1, f2;
    if (!load(e, argv[1], argv[2], std::atof(argv[3]))) { std::printf("the wild copy was refused\n"); return 3; }
    run(1.0, p0, f0);
    uint64_t frames = 0;
    const int h = vw_engine_health(e, &frames);
    run(0.3, p1, f1);
    if (!load(e, argv[1])) return 2;              // the watchdog: a fresh copy of a sane instrument
    double pSwap; bool fSwap;
    run(0.1, pSwap, fSwap);                       // the old copy may still play the block before the swap
    vw_engine_health(e, nullptr);
    run(1.4, p2, f2);
    f2 = f2 && fSwap;
    const int h2 = vw_engine_health(e, nullptr);
    std::printf("blown: finite %d peak %.3g health %d frames %llu | after: finite %d peak %.3g | fresh: finite %d peak %.3g health %d\n",
                f0, p0, h, (unsigned long long)frames, f1, p1, f2, p2, h2);
    vw_engine_destroy(e);
    const bool ok = f0 && f1 && f2 && (h & 1) && frames >= (uint64_t)(0.99 * sr) && p2 > 0.01 && h2 == 0;
    return ok ? 0 : 1;
}
