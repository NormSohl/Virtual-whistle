"""Which hole makes the warble? (Norm: "a lower finger shading the note below the sounding one".) On a model
(default cornemuse_g_staple), hold A or D 3 s at bag 0.47 and from 0.8 s swing one hole's openness at 5.5 Hz:
an open hole shaded (1 -> 1-depth) or a closed hole lifted (0 -> depth). Same measures as tune/vibrato_test.py.
Recording (track 6): A 11.6 c, harmonics h1..h8 0.7 4.3 2.4 0.8 5.5 3.1 6.6 3.2 dB; D 2.6 c, 2.0 4.1 1.6 1.3 2.5 1.7 1.3 2.1.
    CORNEMUSE=cornemuse_g_staple PYTHONPATH=. .venv/bin/python tune/vibrato_holes_test.py
"""
from __future__ import annotations
import os
import numpy as np
os.environ.setdefault("CORNEMUSE", "cornemuse_g_staple")
os.environ.setdefault("CORNEMUSE_TEMPERAMENT", "just")
import render.cornemuse as cm          # noqa: E402
import tune.grand_cornemuse as gc      # noqa: E402
from tune.vibrato_test import BREATH, RATE, HOLD, H, mod  # noqa: E402
from analysis.pitch import pitch_track  # noqa: E402

def rows_for(o, idx, depth):
    start = max(cm.SQUEEZE, BREATH)
    r = [[0.0] + o + [0.0], [0.05] + o + [start], [0.15] + o + [start], [0.25] + o + [BREATH]]
    for t in np.arange(0.8, HOLD, 0.005):
        q = list(o); w = depth * 0.5 * (1 - np.cos(2 * np.pi * RATE * (t - 0.8)))
        q[idx] = o[idx] - w if o[idx] > 0.5 else o[idx] + w
        r.append([float(t)] + q + [BREATH])
    return r

def main():
    g, p = gc.load_geometry(), cm.load_preset(); by = {r["note"]: r for r in g["chart"]}
    cfg = cm.config(g, p, output=0)
    print(f"{os.environ['CORNEMUSE']}: note, hole (index from the thumb = 0), action, depth | pitch rms c | harmonic level rms dB h1..h8 | mean h2-8")
    for note in ("A", "D"):
        o = gc.openness(g, by[note]["pattern"])
        print(f"{note} pattern {by[note]['pattern']}")
        for idx in range(1, 8):
            act = "shade" if o[idx] > 0.5 else "lift"
            for depth in ((0.3, 0.6, 1.0) if act == "shade" else (0.15, 0.3)):
                x, sr = cm.render(cfg, rows_for(o, idx, depth), cm.n_holes(g))
                seg = x[int(1.0 * sr):int(2.9 * sr)]
                tr = pitch_track(seg, sr, fmin=200, fmax=1500); f = tr.freqs[~np.isnan(tr.freqs)]
                if len(f) < 10:
                    print(f"  hole {idx} {act} {depth:4.2f} | silent"); continue
                f0 = float(np.median(f)); c = 1200 * np.log2(f / f0)
                if np.percentile(c, 95) - np.percentile(c, 5) > 600:
                    print(f"  hole {idx} {act} {depth:4.2f} | jumps register"); continue
                W = int(0.046 * sr); HOP = int(0.005 * sr); w = np.hanning(W); fw = np.fft.rfftfreq(W, 1 / sr)
                env = np.array([[np.abs(np.fft.rfft(seg[j:j + W] * w))[np.abs(fw - m * f0) < 0.03 * m * f0].max()
                                 for m in range(1, H + 1)] for j in range(0, len(seg) - W, HOP)])
                hr = [mod(20 * np.log10(env[:, m] + 1e-12), sr / HOP) for m in range(H)]
                print(f"  hole {idx} {act} {depth:4.2f} | {mod(c, 100.0):6.1f} | " + " ".join(f"{v:3.1f}" for v in hr) + f" | {np.mean(hr[1:]):.1f}", flush=True)

if __name__ == "__main__":
    main()
