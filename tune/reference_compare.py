"""Tone vs a reference recording of a 16-pouce in G (2026-12-03).

Renders the published 16 pouces (G), just, at bag 0.47 (radiated, what the page plays) and the G drones
(grand G2 + petit G3 8 dB under, as on the page), and prints recording minus model:
  - chanter: harmonics 2-12 against the fundamental, per note (F G A C D F'), the recording's
    drone-coloured harmonics left out;
  - drones: harmonics 2-16 of the drone sound against G2's fundamental (the petit bourdon is in the even ones).

The recording is private (not in the repo): pass the profile JSON made by its measuring script
(cornemuses-lp-digitalization/analysis/ref_profile.py), as for tune/chanter_timbre.py.
    PYTHONPATH=. .venv/bin/python tune/reference_compare.py REF.json
"""
from __future__ import annotations

import json
import os
import sys

import numpy as np

os.environ.setdefault("CORNEMUSE", "cornemuse_g")
os.environ.setdefault("CORNEMUSE_TEMPERAMENT", "just")
import tune.chanter_timbre as ct     # noqa: E402  (renders whichever pipe CORNEMUSE names)
from render import cornemuse as cm   # noqa: E402
from render import drone as dr       # noqa: E402

ct.NOTES = ["F", "G", "A", "C", "D", "F'"]      # in the model's chart and the recording's held notes
ct.TONIC = "G"
DRONE_LEN = {"g": 923.46, "gp": 447.11}           # sounding lengths on the page (render/drone.py output)
PETIT_DB = -8.0                                   # page: petit's fundamental against the grand's
KD = 16


def drone_profile(bag: float = 0.47, hold: float = 3.0) -> np.ndarray:
    out = {}
    for name in ("g", "gp"):
        cfg = dr.cfg_for(name, DRONE_LEN[name]); cfg["output"] = 0
        to_drone = dr.CHANTER_KH / dr.kh(); bd = bag * to_drone
        x, sr = cm.render(cfg, [[0, 0], [0.05, bd], [hold - 0.001, bd]], 0)
        out[name] = x[int(1.5 * sr):int((hold - 0.05) * sr)]
    f0 = dr.DRONES["g"][1]
    def h1(x):
        X = np.abs(np.fft.rfft(x * np.hanning(len(x)))); fr = np.fft.rfftfreq(len(x), 1 / sr)
        return X[np.abs(fr - f0 * (1 if x is out["g"] else 2)) < 2].max()
    n = min(len(out["g"]), len(out["gp"]))
    mix = out["g"][:n] + out["gp"][:n] * (h1(out["g"]) / h1(out["gp"])) * 10 ** (PETIT_DB / 20)
    X = np.abs(np.fft.rfft(mix * np.hanning(n))) ** 2; fr = np.fft.rfftfreq(n, 1 / sr)
    p = np.array([X[np.abs(fr - k * f0) < max(0.01 * k * f0, 2)].max() for k in range(1, KD + 1)])
    return 10 * np.log10(p / p[0])


def main() -> None:
    ref = json.load(open(sys.argv[1]))
    # recording notes are named like the model's chart; Bb has no counterpart (our pipe has B natural)
    ref = dict(ref, notes=[n for n in ct.NOTES if n in ref["prof"]])
    ct.NOTES = ref["notes"]
    _, prof = ct.run({})
    print("CHANTER, dB vs h1 (recording / model / difference); ( ) = drone-coloured in the recording, left out")
    diffs = []
    for n in ref["notes"]:
        r, m = ref["prof"][n], prof.get(n)
        if m is None:
            print(f"  {n}: model note missing"); continue
        cells = []
        for k in range(2, ct.M + 1):
            d = r[k - 1] - m[k - 1]
            if k in ref["flag"][n]:
                cells.append(f"({d:+4.0f})")
            else:
                cells.append(f" {d:+4.0f} "); diffs.append((k, d))
        print(f"  {n:3s} rec " + " ".join(f"{v:+5.0f}" for v in r[1:]))
        print(f"      mod " + " ".join(f"{v:+5.0f}" for v in m[1:ct.M]))
        print(f"      dif " + "".join(cells))
    a = np.array(diffs)
    sel = lambda lo, hi: a[(a[:, 0] >= lo) & (a[:, 0] <= hi), 1].mean()
    print(f"  mean rec-model: h2-12 {a[:,1].mean():+.1f} dB, h2-4 {sel(2,4):+.1f}, h5-8 {sel(5,8):+.1f}, h9-12 {sel(9,12):+.1f}")

    dm = drone_profile(); drr = np.array(ref["drone"]["prof"])
    print("\nDRONES (grand G2 + petit G3), dB vs G2 fundamental, harmonics 2..16")
    print("  rec " + " ".join(f"{v:+5.0f}" for v in drr[1:KD]))
    print("  mod " + " ".join(f"{v:+5.0f}" for v in dm[1:KD]))
    print("  dif " + " ".join(f"{v:+5.0f}" for v in (drr - dm)[1:KD]))
    print(f"  mean rec-model h2-16 {np.mean((drr - dm)[1:KD]):+.1f} dB; odd h3-15 {np.mean((drr - dm)[2:KD:2]):+.1f}; even h2-16 {np.mean((drr - dm)[1:KD:2]):+.1f}")


if __name__ == "__main__":
    main()
