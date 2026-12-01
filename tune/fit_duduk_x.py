"""Fit the extended duduk: 7 front fingers + thumb, no lower back hole, accidentals by cross-fingering.

Same reed and 354 x 12 mm bore as the A duduk (tune/presets/duduk_a.json); holes 1-9 get new sizes and
positions so the natural scale AND five forked accidentals play in tune at breath 0.5 P_cr. Small holes
are what make forks work (measured: a fork flattens 10-35 c with the A duduk's 9-11.5 mm holes, 50-160 c
at 5.5 mm), so this departs from the paper's instrument; Duduk (A) is not changed.
Hole 10 (lower back) is never opened; it keeps the A duduk's size and position.

    python -m tune.fit_duduk_x          # writes tune/presets/duduk_x.json
"""
from __future__ import annotations

import json
import math
import subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from scipy.optimize import least_squares

from analysis.pitch import pitch_track
from render.duduk import HOLE_POS, config, load_preset, render

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "tune/presets/duduk_x.json"

# (concert name, MIDI, pattern thumb + L1 L2 L3 R1 R2 R3 R4; thumb x covered / h half / o off; 1 = closed)
CHART = [
    ("E3", 52, "x1111111"), ("G#3", 56, "x1111110"), ("A3", 57, "x1111100"), ("A#3", 58, "x1111011"),
    ("B3", 59, "x1111000"), ("C4", 60, "x1110111"), ("C#4", 61, "x1110000"), ("D4", 62, "x1100000"),
    ("D#4", 63, "x1011111"), ("E4", 64, "x1000000"), ("F4", 65, "x0111111"), ("F#4", 66, "x0000000"),
    ("G4", 67, "h1111111"), ("G#4", 68, "h0000000"), ("A4", 69, "o0000000"),
]
THUMBS = {"x": (0.0, 0.0), "h": (0.0, 1.0), "o": (1.0, 1.0)}
DIA = (3.5, 11.5)
GAP_BACK, GAP_FRONT = 8.0, 8.0   # mm between neighbours in bore order (model needs >= ~6 at 96 kHz; the holes are virtual, fingers are on the WARBL)
EQUAL_W = 0.5                     # cents of cost per mm a hole differs from the mean size (paper: equal holes)
HOLD = 0.8


def holes(pat: str) -> list[float]:
    h1, h2 = THUMBS[pat[0]]
    return [h1, h2] + [0.0 if c == "1" else 1.0 for c in pat[1:]] + [0.0]


def preset_from(x: np.ndarray, base: dict) -> dict:
    p = json.loads(json.dumps(base))
    for k in ("lip_depths_cents", "lip_freq_scale", "raw_peak", "max_abs_cents"):
        p.pop(k, None)
    p["reed_volume"] = float(x[18])
    p["reed_length"] = float(x[19])
    p["length"] = float(x[20])
    p["hole_dia"] = [float(v) for v in x[:9]] + [base["hole_dia"][9]]
    p["hole_shift"] = [float(x[9 + i] - HOLE_POS[i]) for i in range(9)] + [base["hole_shift"][9]]
    return p


def rounded(p: dict) -> dict:
    """To drawing precision (0.001 mm sizes, 0.01 mm positions), as the page and tests use them."""
    p["hole_dia"] = [round(v, 3) for v in p["hole_dia"]]
    p["hole_shift"] = [round(v, 2) for v in p["hole_shift"]]
    for k in ("reed_volume", "reed_length", "length"):
        p[k] = round(p[k], 2)
    return p


def play(p: dict, pats: list[str], breath: float = 0.5) -> list[float]:
    rows, t = [], 0.0
    for pat in pats:
        o = holes(pat)
        rows += [[t] + o + [0.0, 1, 1], [t + 0.01] + o + [breath, 1, 1], [t + HOLD - 0.06] + o + [breath, 1, 1],
                 [t + HOLD - 0.05] + o + [0.0, 1, 1]]
        t += HOLD
    x, sr = render(config(p, output=1), rows)
    out = []
    for k in range(len(pats)):
        f = pitch_track(x[int((k * HOLD + 0.4) * sr):int((k * HOLD + 0.75) * sr)], sr, fmin=100, fmax=1500,
                        frame_s=0.05).freqs
        f = f[~np.isnan(f)]
        out.append(69 + 12 * math.log2(float(np.median(f)) / 440.0) if len(f) else float("nan"))
    return out


def residuals(x: np.ndarray, base: dict) -> np.ndarray:
    p = preset_from(x, base)
    try:
        m = play(p, [c[2] for c in CHART])
    except subprocess.CalledProcessError:   # the renderer refuses overlapping holes
        m = [float("nan")] * len(CHART)
    err = [100 * (v - c[1]) if np.isfinite(v) else 600.0 for v, c in zip(m, CHART)]
    d = x[:9]
    equal = list(EQUAL_W * (d - d.mean()))
    pos = x[9:18]
    gaps = []
    for i in range(8):
        need = GAP_FRONT if i >= 2 else GAP_BACK
        if i == 1:                       # hole 2 (back) to hole 3 (front)
            need = GAP_BACK
        gaps.append(50.0 * max(0.0, need - (pos[i + 1] - pos[i])))
    gaps.append(50.0 * max(0.0, GAP_FRONT - (pos[2] - pos[0])))   # holes 1 and 3: both front
    return np.array(err + equal + gaps)


def jac(x: np.ndarray, base: dict) -> np.ndarray:
    steps = np.r_[np.full(9, 0.1), np.full(9, 0.5), 1.0, 0.5, 0.5]
    r0 = residuals(x, base)

    def col(i):
        y = x.copy()
        y[i] += steps[i]
        return (residuals(y, base) - r0) / steps[i]
    with ThreadPoolExecutor(8) as ex:
        return np.array(list(ex.map(col, range(len(x))))).T


def main() -> None:
    base = load_preset()
    if OUT.exists():   # continue from the last fit
        q = json.loads(OUT.read_text())
        x0 = np.r_[q["hole_dia"][:9], [a + s for a, s in zip(HOLE_POS, q["hole_shift"][:9])], q["reed_volume"], q["reed_length"], q.get("length", 354.0)]
    else:              # small equal holes, a little above the drawing
        x0 = np.r_[np.full(9, 6.5), np.array(HOLE_POS[:9]) - 12.0, base["reed_volume"], base["reed_length"], 354.0]
    # each hole stays within 70 mm above / 10 mm below the drawing; hole 9 clears the fixed hole 10
    lo = np.r_[np.full(9, DIA[0]), np.maximum(25.0, np.array(HOLE_POS[:9]) - 70.0), 20.0, 30.0, 330.0]
    hi = np.r_[np.full(9, DIA[1]), np.minimum(np.array(HOLE_POS[:9]) + 10.0, HOLE_POS[9] - 12.0), 300.0, 80.0, 380.0]
    r = residuals(x0, base)
    print("start", " ".join(f"{v:+.0f}" for v in r[:15]), flush=True)
    it = [0]

    def fun(x):
        r = residuals(x, base)
        it[0] += 1
        print(f"eval {it[0]}: rms {np.sqrt(np.mean(r[:15] ** 2)):.1f} c, max {np.max(np.abs(r[:15])):.1f}", flush=True)
        return r
    sol = least_squares(fun, x0, jac=lambda x: jac(x, base), bounds=(lo, hi), x_scale=np.r_[np.full(9, 1.0), np.full(9, 5.0), 10.0, 5.0, 5.0],
                        max_nfev=80, xtol=1e-4, ftol=1e-4)
    p = rounded(preset_from(sol.x, base))
    m = play(p, [c[2] for c in CHART])
    p["chart"] = [{"name": n, "midi": mi, "pattern": pat, "cents": round(100 * (v - mi), 1)} for (n, mi, pat), v in zip(CHART, m)]
    p["note"] = "Extended duduk (7 front + thumb, no lower back hole), forked accidentals; fitted by tune/fit_duduk_x.py at breath 0.5 P_cr."
    OUT.write_text(json.dumps(p, indent=2))
    for c in p["chart"]:
        print(f"{c['name']:>4} {c['pattern']} {c['cents']:+.1f} c")
    print("dia", " ".join(f"{v:.2f}" for v in p["hole_dia"][:9]))
    print("pos", " ".join(f"{a + s:.1f}" for a, s in zip(HOLE_POS, p["hole_shift"][:9])))


if __name__ == "__main__":
    main()
