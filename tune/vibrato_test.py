"""Finger vibrato on the 16 pouces (G) (2026-12-03): does shading the first open hole on and off reproduce
the warble of a recorded 16-pouce (track 6 of Norm's 1980 'Cornemuses' LP, private)?

Recording, held notes (analysis/warble.py there): A: pitch +-15 c at 5.1 Hz, harmonic levels
wobble 0.7-6.6 dB rms (h1..h8: 0.7 4.3 2.4 0.8 5.5 3.1 6.6 3.2); Bb: 8 c at 5.8 Hz; D: 3 c at 6.0 Hz
(h1..h8: 2.0 4.1 1.6 1.3 2.5 1.7 1.3 2.1). All harmonics at the vibrato rate, not at the drone beats.

Here: the note held 3 s at bag 0.47; from 0.8 s the first open hole's openness swings sinusoidally at
5.5 Hz between 1 and 1 - depth. Same measures as the recording: pitch rms / depth, harmonic level rms.
    PYTHONPATH=. .venv/bin/python tune/vibrato_test.py
"""
from __future__ import annotations

import os

import numpy as np

os.environ.setdefault("CORNEMUSE", "cornemuse_g")
os.environ.setdefault("CORNEMUSE_TEMPERAMENT", "just")
import render.cornemuse as cm         # noqa: E402
import tune.grand_cornemuse as gc     # noqa: E402
from analysis.pitch import pitch_track  # noqa: E402

BREATH, RATE, HOLD, H = 0.47, 5.5, 3.0, 8
CASES = [("A", 6), ("D", 3)]            # note, index of its first open hole (shaded)
DEPTHS = [0.0, 0.15, 0.3, 0.5]


def rows_for(o: list[float], idx: int, depth: float) -> list[list[float]]:
    start = max(cm.SQUEEZE, BREATH)
    r = [[0.0] + o + [0.0], [0.05] + o + [start], [0.15] + o + [start], [0.25] + o + [BREATH]]
    for t in np.arange(0.8, HOLD, 0.005):
        q = list(o); q[idx] = 1 - depth * 0.5 * (1 - np.cos(2 * np.pi * RATE * (t - 0.8)))
        r.append([float(t)] + q + [BREATH])
    return r


def mod(sig, rate):
    t = np.arange(len(sig)) / rate
    s = sig - np.polyval(np.polyfit(t, sig, 1), t)
    return float(np.sqrt(np.mean(s ** 2)))


def main() -> None:
    g, preset = gc.load_geometry(), cm.load_preset()
    cfg = cm.config(g, preset, output=0)
    by = {r["note"]: r for r in g["chart"]}
    print(f"bag {BREATH}, {RATE} Hz shading of the first open hole; measured over 1.0-2.9 s")
    print("note depth  pitch rms c  (swing c)  mean shift c | harmonic level rms dB h1..h8")
    for note, idx in CASES:
        o = gc.openness(g, by[note]["pattern"])
        base = None
        for depth in DEPTHS:
            x, sr = cm.render(cfg, rows_for(o, idx, depth), cm.n_holes(g))
            seg = x[int(1.0 * sr):int(2.9 * sr)]
            tr = pitch_track(seg, sr, fmin=200, fmax=1500)
            f = tr.freqs[~np.isnan(tr.freqs)]; f0 = float(np.median(f))
            base = base or f0
            c = 1200 * np.log2(f / f0); prms = mod(c, 100.0)
            W = int(0.046 * sr); HOP = int(0.005 * sr); w = np.hanning(W); fw = np.fft.rfftfreq(W, 1 / sr)
            env = np.array([[np.abs(np.fft.rfft(seg[j:j + W] * w))[np.abs(fw - m * f0) < 0.03 * m * f0].max()
                             for m in range(1, H + 1)] for j in range(0, len(seg) - W, HOP)])
            env = 20 * np.log10(env + 1e-12)
            hr = [mod(env[:, m], sr / HOP) for m in range(H)]
            print(f"{note:4s} {depth:4.2f}   {prms:6.1f}     ({np.percentile(c,95)-np.percentile(c,5):5.1f})   "
                  f"{1200*np.log2(f0/base):+6.1f}    | " + " ".join(f"{v:3.1f}" for v in hr), flush=True)


if __name__ == "__main__":
    main()
