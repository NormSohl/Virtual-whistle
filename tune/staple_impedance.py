"""Input impedance of every cornemuse_g_staple fingering at the reed (2026-12-03, Norm: "start it": what makes D
quiet?). Built straight from the render config (staple profile, holes, vents, lumped blade volume), with the
repo's transfer-matrix code (acoustics/tmm.py). Per note: first peak (Hz, |Z| in MOhm-ish units relative to F,
Q), and the peaks near 2f and 3f: how far off-harmonic (cents) and how high relative to the first. A reed that
claps shut leans on its harmonics, so a note whose upper resonances sit off 2f/3f or low gets weak.
    PYTHONPATH=. .venv/bin/python tune/staple_impedance.py
"""
from __future__ import annotations
import os
import numpy as np
os.environ["CORNEMUSE"] = os.environ.get("CORNEMUSE", "cornemuse_g_staple")
import render.cornemuse as cm              # noqa: E402
import tune.grand_cornemuse as gc          # noqa: E402
from acoustics.tmm import Bore, Hole, bore_input_impedance  # noqa: E402

STEP = 0.5  # mm


def model(cfg):
    xs = [cfg[f"prof{i}_x"] for i in range(1, cfg["prof_n"] + 1)]
    ds = [cfg[f"prof{i}_d"] for i in range(1, cfg["prof_n"] + 1)]
    edges = np.arange(0.0, xs[-1], STEP)
    bore = Bore(length=xs[-1] / 1000, sections=[(x / 1000, np.interp(x + STEP / 2, xs, ds) / 2000) for x in edges])
    holes = [Hole(position=cfg[f"hole{i}_pos"] / 1000, radius=cfg[f"hole{i}_dia"] / 2000, chimney=cfg[f"hole{i}_wall"] / 1000)
             for i in range(1, cfg["num_holes"] + 1)]
    return bore, holes


def zin(cfg, o, f):
    bore, holes = model(cfg)
    om = 2 * np.pi * f
    Z = bore_input_impedance(om, bore, holes, o, gc.AIR)
    Yv = 1j * om * (cfg["reed_volume_cm3"] * 1e-6) / (gc.AIR.rho * gc.AIR.c ** 2)
    return 1 / (1 / Z + Yv)


def peaks(f, m):
    i = np.where((m[1:-1] > m[:-2]) & (m[1:-1] >= m[2:]))[0] + 1
    return [(f[k], m[k], k) for k in i if m[k] > 0.05 * m.max()]


def q_of(f, m, k):
    half = m[k] / np.sqrt(2); lo = k; hi = k
    while lo > 0 and m[lo] > half: lo -= 1
    while hi < len(m) - 1 and m[hi] > half: hi += 1
    return f[k] / max(f[hi] - f[lo], 1e-9)


def describe(cfg, o, f, ref):
    m = np.abs(zin(cfg, o, f)); pk = peaks(f, m)
    f1, m1, k1 = pk[0]
    out = [f1, 20 * np.log10(m1 / ref), q_of(f, m, k1)]
    for n in (2, 3, 4):
        near = [p for p in pk[1:] if abs(1200 * np.log2(p[0] / (n * f1))) < 350]
        if near:
            p = min(near, key=lambda p: abs(np.log2(p[0] / (n * f1))))
            out += [1200 * np.log2(p[0] / (n * f1)), 20 * np.log10(p[1] / m1)]
        else:
            out += [np.nan, np.nan]
    out.append(20 * np.log10(np.mean([m[np.argmin(abs(f - n * f1))] for n in range(2, 7)]) / m1))
    return out


def main():
    g, p = gc.load_geometry(), cm.load_preset(); cfg = cm.config(g, p, output=0)
    f = np.arange(200.0, 6000.0, 0.5)
    ref = np.abs(zin(cfg, gc.openness(g, "xxxxxxxx"), f)).max()
    print("note pattern   | f1 Hz  |Z1| dB vs F  Q   | 2nd peak: c off 2f, dB vs 1st | 3rd: c, dB | 4th: c, dB | mean |Z| at 2f..6f dB vs 1st")
    for r in g["chart"]:
        d = describe(cfg, gc.openness(g, r["pattern"]), f, ref)
        print(f"{r['note']:3s} {r['pattern']}  | {d[0]:6.1f} {d[1]:+6.1f} {d[2]:5.1f} | {d[3]:+5.0f} {d[4]:+6.1f}            | {d[5]:+5.0f} {d[6]:+5.1f} |"
              f" {d[7]:+5.0f} {d[8]:+5.1f} | {d[9]:+6.1f}")


if __name__ == "__main__":
    main()
