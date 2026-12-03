"""Chanter tone vs a recording (2026-12-02): sweep the double reed's values on the 23 pouces (C), equal
tempered, at its playing pressure, and print per variant (a) the chanter's harmonic profile against a
recorded Blanc cornemuse (the recording's notes E F# G A B C# over a D tonic, against our D4..B4 one tone
lower), (b) how far the tuning moves (tonic and intervals, cents). Nothing is retuned.

The recording is private (not in the repo): pass the reference profile JSON made by the measuring script,
    PYTHONPATH=. .venv/bin/python tune/chanter_timbre.py REF.json
"""
from __future__ import annotations

import json
import os
import sys

import numpy as np

os.environ.setdefault("CORNEMUSE", "cornemuse_c")
os.environ.setdefault("CORNEMUSE_TEMPERAMENT", "equal")
import render.cornemuse as cm          # noqa: E402
import tune.grand_cornemuse as gc      # noqa: E402

M = 12
NOTES = ["D", "E", "F", "G", "A", "B"]       # against the recording's E F# G A B C#
BREATH = 0.47
TONIC = "C"


def profile(seg: np.ndarray, sr: int, f0: float) -> np.ndarray:
    n = int(0.2 * sr); acc = np.zeros(M)
    for j in range(0, len(seg) - n, n // 2):
        p = np.abs(np.fft.rfft(seg[j:j + n] * np.hanning(n))) ** 2; fr = np.fft.rfftfreq(n, 1 / sr)
        acc += [p[(fr > m * f0 * 0.99) & (fr < m * f0 * 1.01)].max() for m in range(1, M + 1)]
    return 10 * np.log10(acc / acc[0])


def run(overrides: dict):
    g, preset = gc.load_geometry(), cm.load_preset()
    cfg = cm.config(g, preset, output=0, **overrides)
    x, sr = cm.render(cfg, cm.chart_rows(g, BREATH), cm.n_holes(g))
    names = [r["note"] for r in g["chart"]]
    f = cm.measure(x, sr, len(names))
    prof = {}
    for k, nm in enumerate(names):
        if nm in NOTES and f[k] == f[k]:
            prof[nm] = profile(x[int((k * cm.HOLD + 0.5) * sr):int((k * cm.HOLD + 0.95) * sr)], sr, f[k])
    return dict(zip(names, f)), prof


def compare(ref: dict, prof: dict) -> tuple[float, float, float]:
    """Mean (rec - model) dB over harmonics 2-12, excluding the recording's drone-collided ones; also by
    band 2-4 and 9-12."""
    d_all, d_lo, d_hi = [], [], []
    for rn, mn in zip(ref["notes"], NOTES):
        if mn not in prof:
            continue
        for m in range(2, M + 1):
            if m in ref["flag"][rn]:
                continue
            d = ref["prof"][rn][m - 1] - prof[mn][m - 1]
            d_all.append(d); (d_lo if m <= 4 else d_hi if m >= 9 else []).append(d)
    return float(np.mean(d_all)), float(np.mean(d_lo)), float(np.mean(d_hi))


VARIANTS = [
    ("published", {}),
    ("tongue 3000 Hz", {"reed_freq_hz": 3000.0}),
    ("tongue 6000 Hz", {"reed_freq_hz": 6000.0}),
    ("Q 6", {"reed_q": 6.0}),
    ("Q 25", {"reed_q": 25.0}),
    ("width 7 mm", {"reed_width_mm": 7.0}),
    ("width 3.5 mm", {"reed_width_mm": 3.5}),
    ("opening 0.4 mm", {"reed_opening_mm": 0.4}),
    ("recovery 0.4", {"recovery": 0.4}),
    ("recovery 0", {"recovery": 0.0}),
]

if __name__ == "__main__":
    ref = json.load(open(sys.argv[1]))
    base_f, _ = run({})
    print(f"rec - model, dB (mean over harmonics 2-12 / 2-4 / 9-12); tuning moves (cents) at bag {BREATH}")
    print("variant              all    2-4   9-12   tonic   worst interval   per note D..B (interval change)")
    for label, ov in (VARIANTS if len(sys.argv) < 3 else [v for v in VARIANTS if v[0] in sys.argv[2:]]):
        f, prof = run(ov)
        a, lo, hi = compare(ref, prof)
        ton = 1200 * np.log2(f[TONIC] / base_f[TONIC])
        iv = [1200 * np.log2(f[n] / base_f[n]) - ton for n in base_f if n != TONIC and f[n] == f[n]]
        per = " ".join(f"{1200*np.log2(f[n]/base_f[n]) - ton:+4.0f}" for n in NOTES)
        print(f"{label:18s} {a:+6.1f} {lo:+6.1f} {hi:+6.1f}  {ton:+6.1f}   {max(abs(v) for v in iv):6.1f}         {per}", flush=True)
