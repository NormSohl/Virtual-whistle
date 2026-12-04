// Offline renderer for the bagpipe chanter (dsp/chanter.hpp): config + control script -> mono float WAV.
//
//   render_chanter config.txt control.csv out.wav
//
// config.txt: key = value lines, lengths in millimetres from the top of the bore (the reed end):
//   prof_n (2..16), profN_x, profN_d (bore diameter profile, straight lines between; last x = length),
//   max_step (15), reed_volume_cm3 (reed + staple), sample_rate (96000), temp_c (25), dispersion (0.991),
//   wall_loss (1), noise (0), reed_opening_mm (0.3), reed_stiffness (55e6 Pa/m), reed_freq_hz (4500),
//   reed_q (12), reed_width_mm (5), staple_area_mm2 (8), recovery (0.8),
//   num_holes (0..12), holeN_pos, holeN_dia, holeN_wall, radiation (1),
//   output (0: radiated sound; 1: reed-end pressure, Pa), normalize (1)
// control.csv: header "t,o1..oN,breath" (o = hole openness 0 closed .. 1 open; breath = bag pressure as a
//   fraction of the reed's closing pressure k H), values interpolated linearly between rows.
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <map>
#include <sstream>
#include <string>
#include <vector>

#include "../dsp/chanter.hpp"

namespace {

std::map<std::string, double> readConfig(const char* path) {
    std::map<std::string, double> m;
    std::ifstream f(path);
    std::string line;
    while (std::getline(f, line)) {
        auto hash = line.find('#');
        if (hash != std::string::npos) line = line.substr(0, hash);
        auto eq = line.find('=');
        if (eq == std::string::npos) continue;
        std::string k = line.substr(0, eq), v = line.substr(eq + 1);
        auto trim = [](std::string& s) {
            s.erase(0, s.find_first_not_of(" \t\r"));
            s.erase(s.find_last_not_of(" \t\r") + 1);
        };
        trim(k);
        trim(v);
        if (!k.empty()) m[k] = std::atof(v.c_str());
    }
    return m;
}

struct Row {
    double t = 0;
    float o[vw::kChanterMaxHoles] = {};
    float breath = 0, open = 1, freq = 1;
};

// Columns are found by name; missing open/freq default to 1, missing holes stay closed.
std::vector<Row> readControl(const char* path, int& nHoleCols) {
    std::vector<Row> rows;
    std::ifstream f(path);
    std::string line;
    std::getline(f, line);
    std::vector<std::string> cols;
    {
        std::stringstream hs(line);
        std::string c;
        while (std::getline(hs, c, ',')) {
            c.erase(c.find_last_not_of(" \t\r") + 1);
            cols.push_back(c);
        }
    }
    nHoleCols = 0;
    for (auto& c : cols)
        if (c.size() > 1 && c[0] == 'o' && c != "open") ++nHoleCols;
    while (std::getline(f, line)) {
        if (line.empty() || line == "\r") continue;
        std::stringstream ss(line);
        std::string cell;
        Row r;
        for (size_t c = 0; c < cols.size() && std::getline(ss, cell, ','); ++c) {
            const double v = std::atof(cell.c_str());
            const std::string& n = cols[c];
            if (n == "t") r.t = v;
            else if (n == "breath") r.breath = float(v);
            else if (n == "open") r.open = float(v);
            else if (n == "freq") r.freq = float(v);
            else if (n.size() > 1 && n[0] == 'o') {
                const int k = std::atoi(n.c_str() + 1) - 1;
                if (k >= 0 && k < vw::kChanterMaxHoles) r.o[k] = float(v);
            }
        }
        rows.push_back(r);
    }
    return rows;
}

void writeWav(const char* path, const std::vector<float>& x, int sr) {
    FILE* f = std::fopen(path, "wb");
    if (!f) {
        std::perror(path);
        std::exit(1);
    }
    const uint32_t dataBytes = uint32_t(x.size() * 4);
    auto u32 = [&](uint32_t v) { std::fwrite(&v, 4, 1, f); };
    auto u16 = [&](uint16_t v) { std::fwrite(&v, 2, 1, f); };
    std::fwrite("RIFF", 1, 4, f);
    u32(36 + dataBytes);
    std::fwrite("WAVEfmt ", 1, 8, f);
    u32(16);
    u16(3);  // IEEE float
    u16(1);
    u32(uint32_t(sr));
    u32(uint32_t(sr) * 4);
    u16(4);
    u16(32);
    std::fwrite("data", 1, 4, f);
    u32(dataBytes);
    std::fwrite(x.data(), 4, x.size(), f);
    std::fclose(f);
}

}  // namespace

int main(int argc, char** argv) {
    if (argc != 4) {
        std::fprintf(stderr, "usage: %s config.txt control.csv out.wav\n", argv[0]);
        return 2;
    }
    auto cfg = readConfig(argv[1]);
    auto get = [&](const char* k, double def) { return cfg.count(k) ? cfg[k] : def; };
    const double mm = 1e-3;
    char k[32];

    vw::ChanterGeometry g;
    g.numProfile = int(get("prof_n", 0));
    if (g.numProfile < 2 || g.numProfile > vw::kChanterMaxProfile) {
        std::fprintf(stderr, "prof_n must be 2..%d\n", vw::kChanterMaxProfile);
        return 2;
    }
    for (int i = 0; i < g.numProfile; ++i) {
        std::snprintf(k, sizeof k, "prof%d_x", i + 1);
        g.profX[i] = float(get(k, 0) * mm);
        std::snprintf(k, sizeof k, "prof%d_d", i + 1);
        g.profR[i] = float(get(k, 10) / 2 * mm);
    }
    g.maxStep = float(get("max_step", 15) * mm);
    g.reedVolume = float(get("reed_volume_cm3", 0.0) * 1e-6);
    g.numHoles = int(get("num_holes", 0));
    if (g.numHoles < 0 || g.numHoles > vw::kChanterMaxHoles) {
        std::fprintf(stderr, "num_holes must be 0..%d\n", vw::kChanterMaxHoles);
        return 2;
    }
    for (int i = 0; i < g.numHoles; ++i) {
        std::snprintf(k, sizeof k, "hole%d_pos", i + 1);
        g.holePos[i] = float(get(k, 0) * mm);
        std::snprintf(k, sizeof k, "hole%d_dia", i + 1);
        g.holeRadius[i] = float(get(k, 6.0) / 2 * mm);
        std::snprintf(k, sizeof k, "hole%d_wall", i + 1);
        g.chimney[i] = float(get(k, 8.0) * mm);
    }

    vw::DoubleReedParams rp;
    rp.opening = float(get("reed_opening_mm", 0.3) * mm);
    rp.stiffness = float(get("reed_stiffness", rp.stiffness));
    rp.freqHz = float(get("reed_freq_hz", rp.freqHz));
    rp.q = float(get("reed_q", rp.q));
    rp.width = float(get("reed_width_mm", 5.0) * mm);
    rp.stapleArea = float(get("staple_area_mm2", 8.0) * 1e-6);
    rp.recovery = float(get("recovery", rp.recovery));
    rp.stiffening = float(get("reed_stiffening", rp.stiffening));
    rp.stiffeningOnset = float(get("reed_stiffening_onset", rp.stiffeningOnset));
    rp.curlFreqRise = float(get("reed_curl_freq_rise", rp.curlFreqRise));
    rp.leak = float(get("reed_leak", rp.leak));
    rp.pressureStiffening = float(get("reed_pressure_stiffening", rp.pressureStiffening));
    rp.pressureKnee = float(get("reed_pressure_knee", rp.pressureKnee));
    rp.pumpWidth = float(get("reed_pump_area_mm2", 0.0) * 1e-6);

    vw::ChanterSettings s;
    s.sampleRate = float(get("sample_rate", 96000));
    s.tempC = float(get("temp_c", s.tempC));
    s.dispersion = float(get("dispersion", s.dispersion));
    s.wallLoss = float(get("wall_loss", s.wallLoss));
    s.noise = float(get("noise", s.noise));
    s.mouthpieceOut = get("output", 0) != 0;
    const int outMode = int(get("output", 0));   // 0 radiated, 1 mouthpiece pressure, 2 reed opening, 3 reed flow
    s.radiation = get("radiation", 1) != 0;

    int nHoleCols = 0;
    auto rows = readControl(argv[2], nHoleCols);
    if (rows.size() < 2) {
        std::fprintf(stderr, "control file needs at least two rows\n");
        return 2;
    }
    if (nHoleCols != g.numHoles) {
        std::fprintf(stderr, "control file has %d hole columns, config has num_holes = %d\n", nHoleCols, g.numHoles);
        return 2;
    }
    static vw::Chanter m;
    if (!m.init(g, rp, s)) {
        std::fprintf(stderr, "geometry can't be modelled\n");
        return 2;
    }

    const int sr = int(s.sampleRate);
    if (get("impulse", 0) != 0) {
        // Bore check: holes fixed at the first control row, unit flow impulse at the top, 0.5 s of the
        // pressure response (raw Pa per m^3/s * sample) written out.
        for (int h = 0; h < g.numHoles; ++h) m.setOpenness(h, rows[0].o[h], true);
        std::vector<float> ir(size_t(sr / 2));
        for (size_t i = 0; i < ir.size(); ++i) {
            m.setFlowDrive(true, i == 0 ? 1e-6f : 0.f);
            ir[i] = m.process() * 1e-6f;
        }
        writeWav(argv[3], ir, sr);
        return 0;
    }
    const size_t n = size_t(rows.back().t * sr);
    std::vector<float> out(n);
    size_t r = 0;
    for (size_t i = 0; i < n; ++i) {
        const double t = double(i) / sr;
        while (r + 1 < rows.size() - 1 && rows[r + 1].t <= t) ++r;
        const Row& A = rows[r];
        const Row& B = rows[r + 1];
        const double span = B.t - A.t;
        float u = span > 0 ? float((t - A.t) / span) : 0.f;
        u = u < 0 ? 0 : (u > 1 ? 1 : u);
        for (int h = 0; h < g.numHoles; ++h) m.setOpenness(h, A.o[h] + (B.o[h] - A.o[h]) * u);
        if (i % 32 == 0) m.setBreath(A.breath + (B.breath - A.breath) * u);
        out[i] = m.process();
        if (outMode == 2) out[i] = m.reed().opening() / rp.opening;   // reed tip opening / rest opening (diagnostic)
        else if (outMode == 3) out[i] = m.reed().flow() * 1e3f;       // volume flow through the reed, L/s (diagnostic)
    }
    float peak = 1e-12f;
    for (float v : out) peak = std::fabs(v) > peak ? std::fabs(v) : peak;
    if (get("normalize", 1) != 0) {
        const float gain = 0.707f / peak;
        for (float& v : out) v *= gain;
    }
    writeWav(argv[3], out, sr);
    std::fprintf(stderr, "wrote %s: %.2f s at %d Hz, %d segments, closing pressure %.0f Pa, raw peak %.3g\n",
                 argv[3], rows.back().t, sr, m.numSegments(), m.closingPressure(), peak);
    return 0;
}
