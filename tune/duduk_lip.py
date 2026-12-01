"""Calibrate the duduk's lip control (duduk step 3) and its output level, from the real-time model.

Lip bends drive the reed resonance F_r (docs/decisions.md, 2026-12-01). The same F_r scale bends E3 by
-18 cents and A4 by -904, so the play page needs, per fingering, the F_r scale that gives each bend depth.
For every natural fingering this sweeps F_r scale at breath 0.5 P_cr and records the scales that bend by
-50, -100, -150 and -200 cents (linear interpolation in the sweep). Also measures the radiated peak at
full breath, for the page's output gain. Writes both into tune/presets/duduk_a.json.

python -m tune.duduk_lip
"""
from __future__ import annotations

import json

import numpy as np

from analysis.pitch import cents
from render import duduk as d

DEPTHS = [50.0, 100.0, 150.0, 200.0]
SCALES = [1.0, 0.95, 0.9, 0.85, 0.8, 0.75, 0.7, 0.65, 0.6, 0.55, 0.5, 0.45, 0.4, 0.37, 0.34, 0.31, 0.28, 0.25]


def main() -> None:
    p = d.load_preset()
    rows = {s: d.pitches(p, freq=s) for s in SCALES}
    table = []
    for k, (name, _) in enumerate(d.TARGETS):
        f0 = rows[1.0][k]
        bend = np.array([cents(rows[s][k], f0) for s in SCALES])
        out = []
        for depth in DEPTHS:
            # first crossing of -depth going down the sweep
            i = next((j for j in range(1, len(SCALES)) if bend[j] <= -depth), None)
            if i is None:
                out.append(None)
                continue
            a, b = bend[i - 1], bend[i]
            t = (-depth - a) / (b - a)
            out.append(round(SCALES[i - 1] + t * (SCALES[i] - SCALES[i - 1]), 4))
        table.append(out)
        print(f"{name:>4} " + " ".join(f"{v:+6.0f}" for v in bend) + "  ->  " + " ".join(str(v) for v in out))
    # Output level: radiated, raw (normalize 0), full and middle breath, every fingering.
    x, sr = d.render(d.config(p), d.scale_rows(list(range(11)), breath=1.0))
    peak = float(np.max(np.abs(x[int(0.3 * sr):])))
    x2, _ = d.render(d.config(p), d.scale_rows(list(range(11)), breath=0.5))
    print(f"raw radiated peak: {peak:.4g} at breath 1.0, {np.max(np.abs(x2[int(0.3 * sr):])):.4g} at 0.5")
    p["lip_depths_cents"] = DEPTHS
    p["lip_freq_scale"] = table
    p["raw_peak"] = round(peak, 4)
    d.PRESET.write_text(json.dumps(p, indent=2) + "\n")
    print(f"wrote {d.PRESET}")


if __name__ == "__main__":
    main()
