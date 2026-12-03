"""What would put D's 2nd bore resonance back near 2f? (2026-12-03.) cornemuse_g_staple, D = xxxooooo: change one
thing at a time in the render config and read the input impedance at the reed: the 2nd peak's ratio to the 1st,
and |Z| at 2f and 3f relative to the 1st peak (the support the reed's 2nd/3rd harmonics get).
    PYTHONPATH=. .venv/bin/python tune/staple_d_impedance_sweep.py
"""
from __future__ import annotations
import copy, os
import numpy as np
os.environ["CORNEMUSE"] = "cornemuse_g_staple"
import render.cornemuse as cm              # noqa: E402
import tune.grand_cornemuse as gc          # noqa: E402
import tune.staple_impedance as si         # noqa: E402

F = np.arange(300.0, 3500.0, 0.5)


def row(label, cfg, pattern="xxxooooo", g=None):
    o = gc.openness(g, pattern)
    m = np.abs(si.zin(cfg, o, F)); pk = si.peaks(F, m); f1, m1 = pk[0][0], pk[0][1]
    at = lambda n: 20 * np.log10(m[np.argmin(abs(F - n * f1))] / m1)
    sec = pk[1] if len(pk) > 1 else (np.nan, np.nan, 0)
    print(f"{label:36s} | f1 {f1:6.1f} | 2nd peak {sec[0] / f1:4.2f}x {20 * np.log10(sec[1] / m1):+4.0f} dB | |Z| at 2f {at(2):+4.0f}  3f {at(3):+4.0f}")


def main():
    g, p = gc.load_geometry(), cm.load_preset(); base = cm.config(g, p, output=0)
    for n in ("G", "A", "C"):
        row(f"(reference: {n})", base, next(r["pattern"] for r in g["chart"] if r["note"] == n), g)
    row("D as designed", base, g=g)
    row("D, Norm's old fork xxxoxxoo", base, "xxxoxxoo", g)
    for pat in ("xxxoxooo", "xxxooxoo", "xxxoooxo", "xxxooxxo"):
        row(f"D, fork {pat}", base, pat, g)
    for k, lab in ((4, "hole 4"), (5, "hole 5"), (6, "hole 6"), (7, "hole 7")):
        for s in (0.7, 1.4):
            c = copy.deepcopy(base); c[f"hole{k}_dia"] *= s; row(f"{lab} dia x{s}", c, g=g)
    for d in (-30, -15, +15):
        c = copy.deepcopy(base); c["hole5_pos"] += d; c["hole6_pos"] += d; c["hole7_pos"] += d
        row(f"holes 5-7 moved {d:+d} mm", c, g=g)
    for d in (-20, +20):
        c = copy.deepcopy(base); c["hole5_pos"] += d; row(f"hole 5 moved {d:+d} mm", c, g=g)
    for s in (0.5, 2.0):
        c = copy.deepcopy(base); c["reed_volume_cm3"] *= s; row(f"blade volume x{s}", c, g=g)
    for s in (0.85, 1.2):   # upper bore wider/narrower between the staple and hole 4
        c = copy.deepcopy(base)
        for i in range(1, c["prof_n"] + 1):
            if 34 < c[f"prof{i}_x"] < 175: c[f"prof{i}_d"] *= s
        row(f"upper bore (35-175 mm) dia x{s}", c, g=g)


if __name__ == "__main__":
    main()
