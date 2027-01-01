// Drives the iPad app's native engine (vw_engine.h) offline with the spec and controls that
// tests/native-engine-ref.js (whistles) or tests/native-reed-ref.js (reeds) writes, so its output can be checked against the page's worklet.
//   native_engine_harness spec.txt control.txt out.raw sampleRate block [renderBlock [t60 wet pre]]
// out.raw: float32 stereo, interleaved.
#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <sstream>
#include <string>
#include <vector>

#include "vw_engine.h"

int main(int argc, char** argv) {
    if (argc < 6) { std::fprintf(stderr, "usage: spec control out sr block\n"); return 2; }
    const double sr = std::atof(argv[4]);
    const int ctlBlock = std::atoi(argv[5]);
    vw_engine* e = vw_engine_create(sr);
    std::ifstream spec(argv[1]);
    std::string line;
    // A reed instrument's spec is the text for vw_engine_load (it starts with "kind").
    std::stringstream whole;
    whole << spec.rdbuf();
    const std::string text = whole.str();
    if (text.rfind("kind ", 0) == 0 && !vw_engine_load(e, text.c_str())) { std::fprintf(stderr, "load refused\n"); return 1; }
    spec.clear();
    spec.seekg(0);
    while (std::getline(spec, line)) {
        std::istringstream s(line);
        std::string op; s >> op;
        if (op == "begin") vw_engine_flue_begin(e);
        else if (op == "param") { std::string k; double v; s >> k >> v; vw_engine_flue_param(e, k.c_str(), v); }
        else if (op == "hole") { int i; double p, r, c; s >> i >> p >> r >> c; vw_engine_flue_hole(e, i, p, r, c); }
        else if (op == "commit") { double g, sc; int w; s >> g >> w >> sc; if (!vw_engine_flue_commit(e, g, w, sc)) { std::fprintf(stderr, "commit refused\n"); return 1; } }
    }
    // Controls are given per ctlBlock samples (the page's block); the engine renders in its own block size,
    // which may be smaller (the app's ~64-frame IO buffer). argv[6] optional: render block.
    const int rb = argc > 6 ? std::atoi(argv[6]) : ctlBlock;
    if (argc > 9 && !vw_engine_set_room(e, std::atof(argv[7]), std::atof(argv[8]), std::atof(argv[9]))) {
        std::fprintf(stderr, "room refused\n");
        return 1;
    }
    // VW_REC=<path>: run the play recorder over the whole take, then write <path>.audio and <path>.rows (float32).
    const char* recPath = std::getenv("VW_REC");
    if (recPath) vw_engine_rec_start(e, 60);
    std::ifstream ctl(argv[2]);
    std::vector<float> out, bl(rb), br(rb);
    while (std::getline(ctl, line)) {
        std::istringstream s(line);
        float b; s >> b;
        vw_engine_set_breath(e, b);
        for (int i = 0; i < 12; ++i) { float o; s >> o; vw_engine_set_hole(e, i, o); }
        // Plain MIDI keys (tests/native-engine-ref.js ... keys): "ratio <pitch ratio>".
        {
            const auto at = s.tellg();
            std::string word; double r;
            if (s >> word && word == "ratio" && s >> r) vw_engine_set_ratio(e, (float)r);
            else { s.clear(); s.seekg(at); }
        }
        // Reeds (tests/native-reed-ref.js): lip, then the drone settings (dam note or -).
        float lip; int on; double level, petit; std::string note;
        if (s >> lip >> on >> level >> petit >> note) {
            vw_engine_set_lip(e, lip);
            vw_engine_set_drone(e, on, level, petit, note == "-" ? nullptr : note.c_str());
        }
        for (int done = 0; done < ctlBlock; done += rb) {
            vw_engine_render(e, bl.data(), br.data(), rb);
            for (int k = 0; k < rb; ++k) { out.push_back(bl[k]); out.push_back(br[k]); }
        }
        vw_engine_collect(e);
    }
    if (recPath) {
        const int n = vw_engine_rec_stop(e);
        std::vector<float> a(n), rows((size_t)(60 / 0.002 + 16) * VW_REC_COLS);
        vw_engine_rec_audio(e, a.data(), n);
        const int nr = vw_engine_rec_rows(e, rows.data(), (int)(rows.size() / VW_REC_COLS));
        std::FILE* fa = std::fopen((std::string(recPath) + ".audio").c_str(), "wb");
        std::fwrite(a.data(), sizeof(float), a.size(), fa); std::fclose(fa);
        std::FILE* fr = std::fopen((std::string(recPath) + ".rows").c_str(), "wb");
        std::fwrite(rows.data(), sizeof(float), (size_t)nr * VW_REC_COLS, fr); std::fclose(fr);
        vw_engine_rec_free(e);
    }
    std::FILE* f = std::fopen(argv[3], "wb");
    std::fwrite(out.data(), sizeof(float), out.size(), f);
    std::fclose(f);
    vw_engine_destroy(e);
    return 0;
}
