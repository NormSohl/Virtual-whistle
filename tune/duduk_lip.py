"""Calibrate the duduk's lip control (duduk step 3) and its output level, from the real-time model.

Lip bends drive the reed resonance F_r (docs/decisions.md, 2026-12-01). The same F_r scale bends E3 by
-18 cents and A4 by -904, so the play page needs, per fingering, the F_r scale that gives each bend depth.
For every natural fingering this sweeps F_r scale at breath 0.5 P_cr and records the scales that bend by
-50, -100, -150 and -200 cents (linear interpolation in the sweep). Also measures the radiated peak at
full breath, for the page's output gain. Writes both into the preset (default tune/presets/duduk_a.json).

python -m tune.duduk_lip [preset.json]
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np

from analysis.pitch import cents
from render import duduk as d

DEPTHS = [50.0, 100.0, 150.0, 200.0]
SCALES = [1.0, 0.95, 0.9, 0.85, 0.8, 0.75, 0.7, 0.65, 0.6, 0.55, 0.5, 0.45, 0.4, 0.37, 0.34, 0.31, 0.28, 0.25]


def scales_for(bend: np.ndarray) -> list:
    """F_r scales giving each depth: first crossing of -depth going down the sweep, linear in between."""
    out = []
    for depth in DEPTHS:
        i = next((j for j in range(1, len(SCALES)) if bend[j] <= -depth), None)
        if i is None:
            out.append(None)
            continue
        a, b = bend[i - 1], bend[i]
        t = (-depth - a) / (b - a)
        out.append(round(SCALES[i - 1] + t * (SCALES[i] - SCALES[i - 1]), 4))
    return out


def fork_rows(p: dict) -> dict:
    """Own lip rows for a chart's cross-fingerings (extended duduk): a fork plays about a semitone below the
    natural note with the same top open hole, so that note's row bends it too little. Keyed by the ten
    holes' pattern, 'x' closed / 'o' open, as the page's VwDuduk looks it up."""
    from tune.fit_duduk_x import HOLD, holes
    def is_fork(pat: str) -> bool:   # a closed hole below the top open one (hole 10 never opens here)
        o = holes(pat)[:9]
        top = next((i for i, v in enumerate(o) if v), None)
        return top is not None and not all(o[top:])
    forks = [c for c in p.get("chart", []) if is_fork(c["pattern"])]
    if not forks:
        return {}
    meas = {}
    for s in SCALES:
        rows, t = [], 0.0
        for c in forks:
            o = holes(c["pattern"])
            rows += [[t] + o + [0.5, 1, s], [t + d.HOLD - 0.001] + o + [0.5, 1, s]]
            t += d.HOLD
        x, sr = d.render(d.config(p, output=1), rows)
        meas[s] = d.measure(x, sr, len(forks))
    out = {}
    for k, c in enumerate(forks):
        bend = np.array([cents(meas[s][k], meas[1.0][k]) for s in SCALES])
        key = "".join("o" if v else "x" for v in holes(c["pattern"]))
        out[key] = scales_for(bend)
        print(f"{c['name']:>4} fork " + " ".join(f"{v:+6.0f}" for v in bend) + "  ->  " + " ".join(str(v) for v in out[key]))
    return out


def main() -> None:
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else d.PRESET
    p = json.loads(path.read_text())
    rows = {s: d.pitches(p, freq=s) for s in SCALES}
    table = []
    for k, (name, _) in enumerate(d.TARGETS):
        f0 = rows[1.0][k]
        bend = np.array([cents(rows[s][k], f0) for s in SCALES])
        out = scales_for(bend)
        table.append(out)
        print(f"{name:>4} " + " ".join(f"{v:+6.0f}" for v in bend) + "  ->  " + " ".join(str(v) for v in out))
    forks = fork_rows(p)
    # Output level: radiated, raw (normalize 0), full and middle breath, every fingering.
    x, sr = d.render(d.config(p), d.scale_rows(list(range(11)), breath=1.0))
    peak = float(np.max(np.abs(x[int(0.3 * sr):])))
    x2, _ = d.render(d.config(p), d.scale_rows(list(range(11)), breath=0.5))
    print(f"raw radiated peak: {peak:.4g} at breath 1.0, {np.max(np.abs(x2[int(0.3 * sr):])):.4g} at 0.5")
    p["lip_depths_cents"] = DEPTHS
    p["lip_freq_scale"] = table
    if forks:
        p["lip_fork_scale"] = forks
    p["raw_peak"] = round(peak, 4)
    path.write_text(json.dumps(p, indent=2) + "\n")
    print(f"wrote {path}")


if __name__ == "__main__":
    main()
