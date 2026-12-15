// The app's own WARBL reading (dsp/warbl.hpp, vw_warbl in vw_engine.h), driven offline.
//   warbl_native_harness decode <messages.txt>
//     each line "source gain gate max hex-bytes"; prints the controls after each message that changes them
//     ("open0..open6 breath"), else "-".
//   warbl_native_harness reed <spec.txt> <messages.txt> <slots.txt> <out.raw>
//     a reed instrument (vw_engine_load text): once with the ten hole slots in slots.txt and the last message's
//     breath set by hand, once with the WARBL read by the app (the page's controls all closed, no breath).
//     A flue spec (engine calls, as for engine) works too, with one slot per hole: a pipe's sensor map.
//   warbl_native_harness engine <spec.txt> <messages.txt> <out.raw>
//     plays the spec twice: once with the controls of the last message set by hand, once with the WARBL read by
//     the app; out.raw holds both renders (float32 left channel, one after the other), then prints the stats.
#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <sstream>
#include <string>
#include <vector>

#include "vw_engine.h"
#include "dsp/warbl.hpp"

struct Msg { int source; double gain, gate, max; std::vector<uint8_t> bytes; };

static std::vector<Msg> readMessages(const char* path) {
    std::vector<Msg> v;
    std::ifstream f(path);
    std::string line;
    while (std::getline(f, line)) {
        std::istringstream s(line);
        Msg m; std::string hex;
        s >> m.source >> m.gain >> m.gate >> m.max >> hex;
        for (size_t i = 0; i + 1 < hex.size(); i += 2) m.bytes.push_back((uint8_t)std::strtol(hex.substr(i, 2).c_str(), nullptr, 16));
        v.push_back(m);
    }
    return v;
}

static void loadSpec(vw_engine* e, const char* path) {
    std::ifstream spec(path);
    std::string line;
    while (std::getline(spec, line)) {
        std::istringstream s(line);
        std::string op; s >> op;
        if (op == "begin") vw_engine_flue_begin(e);
        else if (op == "param") { std::string k; double v; s >> k >> v; vw_engine_flue_param(e, k.c_str(), v); }
        else if (op == "hole") { int i; double p, r, c; s >> i >> p >> r >> c; vw_engine_flue_hole(e, i, p, r, c); }
        else if (op == "commit") { double g, sc; int w; s >> g >> w >> sc; vw_engine_flue_commit(e, g, w, sc); }
    }
}

int main(int argc, char** argv) {
    if (argc >= 3 && std::string(argv[1]) == "decode") {
        vw::WarblInput in;
        vw::WarblControls c;
        int seqs[16], n = 0;
        for (const Msg& m : readMessages(argv[2])) {
            vw::WarblConfig cfg; cfg.breathGain = m.gain; cfg.gatePa = m.gate; cfg.maxBreath = m.max;
            if (in.feed(m.source, m.bytes.data(), (int)m.bytes.size(), cfg, c, seqs, n) == vw::WarblInput::kControls) {
                for (float o : c.open) std::printf("%.9g ", o);
                std::printf("%.9g %.9g %.9g\n", c.breath, c.thumb, c.bell);
            } else std::printf("-\n");
        }
        return 0;
    }
    if (argc >= 6 && std::string(argv[1]) == "reed") {
        const int sr = 48000, block = 64, blocks = sr / block / 2;
        std::vector<Msg> msgs = readMessages(argv[3]);
        vw::WarblInput in; vw::WarblControls c; int seqs[16], n = 0;
        vw::WarblConfig cfg; cfg.breathGain = msgs.back().gain; cfg.gatePa = msgs.back().gate; cfg.maxBreath = msgs.back().max;
        for (const Msg& m : msgs) in.feed(m.source, m.bytes.data(), (int)m.bytes.size(), cfg, c, seqs, n);
        std::ifstream sf(argv[2]); std::stringstream ss; ss << sf.rdbuf(); const std::string text = ss.str();
        std::ifstream slf(argv[4]); std::vector<double> slots; double sv;
        while (slf >> sv) slots.push_back(sv);
        const int ns = (int)slots.size();
        const bool flue = text.rfind("begin", 0) == 0;
        auto load = [&](vw_engine* x) { if (flue) { loadSpec(x, argv[2]); return 1; } return vw_engine_load(x, text.c_str()); };
        std::vector<float> out, l(block), r(block);
        vw_engine* a = vw_engine_create(sr);
        for (int i = 0; i < ns; ++i) vw_engine_set_hole(a, i, slots[i]);
        vw_engine_set_breath(a, c.breath);
        if (!load(a)) { std::fprintf(stderr, "load refused\n"); return 1; }
        for (int b = 0; b < blocks; ++b) { vw_engine_render(a, l.data(), r.data(), block); out.insert(out.end(), l.begin(), l.end()); }
        vw_engine* e = vw_engine_create(sr);
        vw_warbl* w = vw_warbl_create();
        vw_warbl_config(w, 1, cfg.breathGain, cfg.gatePa, cfg.maxBreath);
        vw_engine_attach_warbl(e, w);
        for (int i = 0; i < ns; ++i) vw_engine_set_hole(e, i, 0);
        vw_engine_set_breath(e, 0);
        if (!load(e)) { std::fprintf(stderr, "load refused\n"); return 1; }
        for (const Msg& m : msgs) vw_warbl_feed(w, m.source, m.bytes.data(), (int)m.bytes.size());
        for (int b = 0; b < blocks; ++b) {
            if (b % 2 == 0) { const Msg& m = msgs.back(); vw_warbl_feed(w, m.source, m.bytes.data(), (int)m.bytes.size()); }
            vw_engine_render(e, l.data(), r.data(), block);
            out.insert(out.end(), l.begin(), l.end());
        }
        std::FILE* f = std::fopen(argv[5], "wb");
        std::fwrite(out.data(), sizeof(float), out.size(), f);
        std::fclose(f);
        vw_engine_destroy(a); vw_engine_destroy(e);
        return 0;
    }
    if (argc >= 5 && std::string(argv[1]) == "engine") {
        const int sr = 48000, block = 64, blocks = sr / block / 2;   // half a second
        std::vector<Msg> msgs = readMessages(argv[3]);
        // controls of the messages, decoded the same way, set by hand
        vw::WarblInput in; vw::WarblControls c; int seqs[16], n = 0;
        vw::WarblConfig cfg; cfg.breathGain = msgs.back().gain; cfg.gatePa = msgs.back().gate; cfg.maxBreath = msgs.back().max;
        for (const Msg& m : msgs) in.feed(m.source, m.bytes.data(), (int)m.bytes.size(), cfg, c, seqs, n);
        std::vector<float> out, l(block), r(block);
        vw_engine* a = vw_engine_create(sr);
        loadSpec(a, argv[2]);
        for (int i = 0; i < 7; ++i) vw_engine_set_hole(a, i, c.open[i]);
        vw_engine_set_breath(a, c.breath);
        for (int b = 0; b < blocks; ++b) { vw_engine_render(a, l.data(), r.data(), block); out.insert(out.end(), l.begin(), l.end()); }
        // the same through the app's reading: page controls say something else (all closed, no breath)
        vw_engine* e = vw_engine_create(sr);
        vw_warbl* w = vw_warbl_create();
        vw_warbl_config(w, 1, cfg.breathGain, cfg.gatePa, cfg.maxBreath);
        vw_engine_attach_warbl(e, w);
        loadSpec(e, argv[2]);
        for (int i = 0; i < 7; ++i) vw_engine_set_hole(e, i, 0);
        vw_engine_set_breath(e, 0);
        vw_warbl_stats st;
        vw_warbl_stats_read(w, &st);
        for (const Msg& m : msgs) vw_warbl_feed(w, m.source, m.bytes.data(), (int)m.bytes.size());
        for (int b = 0; b < blocks; ++b) {
            // the WARBL keeps sending its last message (it streams every 2 ms), so it stays live
            if (b % 2 == 0) { const Msg& m = msgs.back(); vw_warbl_feed(w, m.source, m.bytes.data(), (int)m.bytes.size()); }
            vw_engine_render(e, l.data(), r.data(), block);
            out.insert(out.end(), l.begin(), l.end());
        }
        vw_warbl_stats_read(w, &st);
        std::printf("%d %d %.4f %.4f %d %d\n", st.samples, st.measured, st.meanMs, st.maxMs, st.byApp, st.calibrated);
        // switched off: the page's controls play again
        vw_warbl_config(w, 0, cfg.breathGain, cfg.gatePa, cfg.maxBreath);
        vw_warbl_mark_page(w, -1, 3.0);
        vw_engine_render(e, l.data(), r.data(), block);
        vw_warbl_stats_read(w, &st);
        std::printf("%d %d %.4f %.4f %d %d\n", st.samples, st.measured, st.meanMs, st.maxMs, st.byApp, st.calibrated);
        std::FILE* f = std::fopen(argv[4], "wb");
        std::fwrite(out.data(), sizeof(float), out.size(), f);
        std::fclose(f);
        vw_engine_destroy(a); vw_engine_destroy(e);
        return 0;
    }
    std::fprintf(stderr, "usage: decode messages.txt | engine spec.txt messages.txt out.raw\n");
    return 2;
}
