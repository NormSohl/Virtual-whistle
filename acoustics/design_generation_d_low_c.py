"""Generation D with a low C hole for the R4 little finger.

Generation D's bore (11.8 mm) and six holes stay as calibrated. The body is lengthened and a seventh hole
is added below hole 6, open by default:
- R4 open: every fingering plays as on Generation D (the hole vents the extension, so the six-finger D
  stays where it was);
- R4 closed with all six: a whole tone below that D, in both registers.

Fit (impedance model): body length, hole 7 position and diameter, so that D and E (both registers, R4 open)
match Generation D and low C sits 200 cents below D. Real-time checks and the bore-width study (wider bores
were tried and were less stable): docs/results/2026-11-30-generation-d-low-c.md.

Run:  python -m acoustics.design_generation_d_low_c
"""
from __future__ import annotations

from dataclasses import replace

import numpy as np
from scipy.optimize import minimize

from .calibrate_generation_d import WALL, make
from .whistle import HoleMM, WhistleMM, cents, predict

# Result of main() below, rounded to 0.1 mm (mm from the top of the bore at the window).
LENGTH = 298.2     # was 263.4
R4_POS = 259.6
R4_DIA = 8.4

FINGERINGS = {"D": "xxxxxx", "E": "xxxxxo", "F#": "xxxxoo", "G": "xxxooo", "A": "xxoooo", "B": "xooooo",
              "C#": "oooooo"}


def base() -> WhistleMM:
    return make(263.4, 0.92)   # Generation D as calibrated (render/synth.generation_d_config)


def extended(length: float = LENGTH, pos: float = R4_POS, dia: float = R4_DIA) -> WhistleMM:
    b = base()
    return replace(b, bore_length=length, holes=b.holes + [HoleMM(pos, dia, WALL)])


def errors(w: WhistleMM, ref: dict) -> dict[str, float]:
    """Cents vs Generation D for each fingering with R4 open, and low C vs a whole tone below D."""
    out = {}
    for n, p in FINGERINGS.items():
        for r in (1, 2):
            out[f"{n}/{r}"] = cents(predict(w, p + "o", r), ref[(n, r)])
    for r in (1, 2):
        out[f"C/{r}"] = cents(predict(w, "xxxxxxx", r), ref[("D", r)]) + 200
    return out


def main() -> None:
    b = base()
    ref = {(n, r): predict(b, p, r) for n, p in FINGERINGS.items() for r in (1, 2)}

    def cost(x):
        length, pos, dia = x
        if not (pos > b.holes[-1].position + 8 and length - pos > 8 and 3 < dia < 10):
            return 1e9
        e = errors(extended(length, pos, dia), ref)
        w = {"D": 1.0, "E": 0.5, "C": 1.0}
        return sum((w[k.split("/")[0]] * v) ** 2 for k, v in e.items() if k.split("/")[0] in w)

    best = min((minimize(cost, x0, method="Nelder-Mead", options=dict(xatol=0.05, fatol=0.01, maxiter=300))
                for x0 in ([295, 262, 6.0], [300, 268, 7.0], [305, 275, 8.0])), key=lambda f: f.fun)
    length, pos, dia = best.x
    print(f"length {length:.2f} mm, hole 7 at {pos:.2f} mm, diameter {dia:.2f} mm")
    for k, v in errors(extended(*np.round(best.x, 1)), ref).items():
        print(f"  {k:<5} {v:+5.1f} cents")


if __name__ == "__main__":
    main()
