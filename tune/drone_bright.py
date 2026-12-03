"""Brighter grand bourdon (2026-12-02): the published drone reed (closing pressure 19 kPa) hums almost
sinusoidally at playing pressure; the drone in a Blanc cornemuse recording (Folkways/UNESCO 'Bagpipes of
Central France', 'Sur le Pont d'Auron', private copy, not in the repo) is bright: odd harmonics 3/7/11/13 at
0/-11/-12/-15 dB against the fundamental (the even ones carry a petit bourdon an octave up).
Sweeps the drone reed and prints, per bag pressure (fraction of the chanter's 16.5 kPa), the pitch error and
the odd-harmonic profile.

    PYTHONPATH=. .venv/bin/python tune/drone_bright.py
"""
from __future__ import annotations

import sys

import numpy as np

from render import cornemuse as cm
from render import drone as dr

TARGET = {3: 0.0, 7: -11.0, 11: -12.0, 13: -15.0}    # dB against h1, from the recording
OUTPUT = 0                                          # 0 radiated (what the page plays), 1 reed-end pressure
BAGS = [0.30, 0.42, 0.47, 0.56, 0.75, 0.95]


def harmonics(x: np.ndarray, sr: int, f0: float, ks=(1, 2, 3, 5, 7, 9, 11, 13)) -> dict:
    n = len(x); w = np.hanning(n); p = np.abs(np.fft.rfft(x * w)) ** 2; fr = np.fft.rfftfreq(n, 1 / sr)
    out = {}
    for k in ks:
        m = (fr > k * f0 * 0.98) & (fr < k * f0 * 1.02)
        out[k] = p[m].max() if m.any() else 1e-30
    return {k: 10 * np.log10(out[k] / out[1]) for k in ks} | {"rms": float(np.sqrt(np.mean(x ** 2)))}


def run(reed: dict, length: float, s: float = 1.0, f_target: float = dr.DRONES["c"][1], hold: float = 1.5):
    saved = dict(dr.REED); dr.REED.update(reed)
    try:
        cfg = dr.config(length, s); cfg["output"] = OUTPUT
        to_drone = dr.CHANTER_KH / dr.kh()
        rows, t = [], 0.0
        for b in BAGS:
            bd = b * to_drone
            rows += [[t, 0.0], [t + 0.03, bd], [t + hold - 0.001, bd]]
            t += hold
        x, sr = cm.render(cfg, rows, 0)
        from analysis.pitch import pitch_track
        res = []
        for k, b in enumerate(BAGS):
            seg = x[int((k * hold + 0.7) * sr):int((k + 1) * hold * sr - 0.02 * sr)]
            if np.std(seg) < 1e-6:
                res.append((b, None)); continue
            f = np.nanmedian(pitch_track(seg, sr, fmin=30, fmax=800, frame_s=0.12).freqs)
            res.append((b, f, harmonics(seg, sr, f)))
        return res
    finally:
        dr.REED.clear(); dr.REED.update(saved)


def show(label: str, res, f_target: float = dr.DRONES["c"][1]) -> None:
    print(f"\n{label}")
    print("  bag   cents    rms     h2    h3    h5    h7    h9   h11   h13")
    for r in res:
        if r[1] is None or r[1] != r[1]:
            print(f"  {r[0]:.2f}   silent"); continue
        b, f, h = r
        print(f"  {b:.2f}  {1200*np.log2(f/f_target):+6.1f}  {h['rms']:6.2f}  " + " ".join(f"{h[k]:5.0f}" for k in (2, 3, 5, 7, 9, 11, 13)))


if __name__ == "__main__":
    L = 1399.77
    base = {k: dr.REED[k] for k in ("reed_opening_mm", "reed_stiffness")}
    show("published: closing 19 kPa", run({}, L))
    for kpa in [float(a) for a in sys.argv[1:]] or [14.0, 11.0, 9.0]:
        show(f"closing {kpa} kPa (opening 0.4 mm)", run({"reed_stiffness": kpa * 1e3 / 0.4e-3}, L))
