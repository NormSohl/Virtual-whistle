// Offline renderer for the reed cylinder (duduk step 1): config + control script -> mono float WAV.
//
//   render_reed config.txt control.csv out.wav
//
// config.txt: key = value lines. Lengths in millimetres:
//   bore_diameter (12), length (354), sample_rate (96000), temp_c (30), dispersion (0.991),
//   wall_loss (1), noise (0), reed_opening_mm (0.3), reed_stiffness (15e6 Pa/m), reed_freq_hz (480),
//   reed_q (3.3), reed_width_mm (18),
//   output (0: radiated sound; 1: mouthpiece pressure, Pa), normalize (1: peak to -3 dBFS; 0: raw model output)
// control.csv: header "t,breath,open,freq", values interpolated linearly between rows.
//   breath = mouth pressure as a fraction of the closing pressure K H; open, freq = scales on the
//   reed's rest opening and resonance frequency (1 = as configured).
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <map>
#include <sstream>
#include <string>
#include <vector>

#include "../dsp/reed.hpp"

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
    double t;
    float breath, open, freq;
};

std::vector<Row> readControl(const char* path) {
    std::vector<Row> rows;
    std::ifstream f(path);
    std::string line;
    std::getline(f, line);  // header
    while (std::getline(f, line)) {
        if (line.empty()) continue;
        std::stringstream ss(line);
        std::string cell;
        Row r{0, 0, 1, 1};
        float* dst[] = {nullptr, &r.breath, &r.open, &r.freq};
        for (int c = 0; c < 4 && std::getline(ss, cell, ','); ++c) {
            if (c == 0)
                r.t = std::atof(cell.c_str());
            else
                *dst[c] = float(std::atof(cell.c_str()));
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

    vw::CylinderGeometry g;
    g.boreRadius = float(get("bore_diameter", 12.0) / 2 * mm);
    g.length = float(get("length", 354.0) * mm);

    vw::ReedParams rp;
    rp.opening = float(get("reed_opening_mm", 0.3) * mm);
    rp.stiffness = float(get("reed_stiffness", rp.stiffness));
    rp.freqHz = float(get("reed_freq_hz", rp.freqHz));
    rp.q = float(get("reed_q", rp.q));
    rp.width = float(get("reed_width_mm", 18.0) * mm);

    vw::ReedSettings s;
    s.sampleRate = float(get("sample_rate", 96000));
    s.tempC = float(get("temp_c", s.tempC));
    s.dispersion = float(get("dispersion", s.dispersion));
    s.wallLoss = float(get("wall_loss", s.wallLoss));
    s.noise = float(get("noise", s.noise));
    s.mouthpieceOut = get("output", 0) != 0;

    auto rows = readControl(argv[2]);
    if (rows.size() < 2) {
        std::fprintf(stderr, "control file needs at least two rows\n");
        return 2;
    }
    static vw::ReedCylinder m;
    if (!m.init(g, rp, s)) {
        std::fprintf(stderr, "geometry can't be modelled\n");
        return 2;
    }

    const int sr = int(s.sampleRate);
    const size_t n = size_t(rows.back().t * sr);
    std::vector<float> out(n);
    const int block = 32;
    size_t r = 0;
    for (size_t i = 0; i < n; ++i) {
        const double t = double(i) / sr;
        while (r + 1 < rows.size() - 1 && rows[r + 1].t <= t) ++r;
        const Row& A = rows[r];
        const Row& B = rows[r + 1];
        const double span = B.t - A.t;
        float u = span > 0 ? float((t - A.t) / span) : 0.f;
        u = u < 0 ? 0 : (u > 1 ? 1 : u);
        if (i % block == 0) {
            m.setBreath(A.breath + (B.breath - A.breath) * u);
            m.setEmbouchure(A.open + (B.open - A.open) * u, A.freq + (B.freq - A.freq) * u);
        }
        out[i] = m.process();
    }
    float peak = 1e-12f;
    for (float v : out) peak = std::fabs(v) > peak ? std::fabs(v) : peak;
    if (get("normalize", 1) != 0) {
        const float gain = 0.707f / peak;
        for (float& v : out) v *= gain;
    }
    writeWav(argv[3], out, sr);
    std::fprintf(stderr, "wrote %s: %.2f s at %d Hz, c_eff %.1f m/s, P_cr %.0f Pa, raw peak %.3g\n", argv[3],
                 rows.back().t, sr, m.speedOfSound(), m.closingPressure(), peak);
    return 0;
}
