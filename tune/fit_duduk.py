"""Fit the duduk's reed cavity volume and ten effective hole diameters to the A-duduk targets
(render.duduk.TARGETS), with the real-time model itself (reed coupled, breath 0.5 P_cr, rest embouchure).

Each fingering's pitch is set mainly by one parameter: all closed by the reed volume, "bottom n open" by
hole 11 - n. So the fit is Newton steps on each, with a numerical slope, sweeping until every note is
within tolerance. The reed channel length stays at its
starting value; hole positions stay at the paper's drawing. Writes tune/presets/duduk_a.json.

python -m tune.fit_duduk [max_sweeps]
"""
from __future__ import annotations

import json
import sys

import numpy as np

from analysis.pitch import cents
from render import duduk as d

DIA_MIN, DIA_MAX = 3.0, 11.5   # mm; the bore is 12
MAX_SHIFT = 8.0                # mm a hole may move up from the drawing once it is at DIA_MAX
TOL = 1.0                     # cents


def moving(p: dict, k: int) -> bool:
    """A hole moves (instead of growing) once it is at DIA_MAX or has already moved."""
    return k > 0 and (p["hole_dia"][10 - k] >= DIA_MAX or p["hole_shift"][10 - k] != 0.0)


def param(p: dict, k: int) -> float:
    if k == 0:
        return p["reed_volume"]
    return -p["hole_shift"][10 - k] if moving(p, k) else p["hole_dia"][10 - k]


def set_param(p: dict, k: int, v: float) -> None:
    if k == 0:
        p["reed_volume"] = float(np.clip(v, 20.0, 300.0))
    elif moving(p, k):
        # v = mm moved up; moving back below 0 hands control back to the diameter
        p["hole_shift"][10 - k] = -float(np.clip(v, 0.0, MAX_SHIFT))
        if v < 0:
            p["hole_shift"][10 - k] = 0.0
            p["hole_dia"][10 - k] = DIA_MAX - 0.01
    else:
        p["hole_dia"][10 - k] = float(np.clip(v, DIA_MIN, DIA_MAX))


def errors(p: dict) -> np.ndarray:
    return np.array([cents(f, t) for f, (_, t) in zip(d.pitches(p), d.TARGETS)])


def main() -> None:
    sweeps = int(sys.argv[1]) if len(sys.argv) > 1 else 8
    p = d.load_preset() if d.PRESET.exists() else d.default_preset()
    p.setdefault("hole_shift", [0.0] * 10)
    if not d.PRESET.exists():
        # Best fit with one common hole size (reed channel, cavity and diameter by Nelder-Mead, 16 cents
        # rms): the paper says all holes are the same size, so per-hole sizes start there.
        p.update(reed_length=53.0, reed_volume=63.8, hole_dia=[10.4] * 10)
    e = errors(p)
    print("start  " + " ".join(f"{v:+6.1f}" for v in e), flush=True)
    for sweep in range(sweeps):
        if np.all(np.abs(e) < TOL):
            break
        # Bottom up: the reed volume first, then the lowest open hole of each longer fingering.
        for k in range(11):
            if abs(e[k]) < TOL:
                continue
            v = param(p, k)
            h = 2.0 if k == 0 else (0.5 if moving(p, k) else 0.15)
            q = json.loads(json.dumps(p))
            set_param(q, k, v + h)
            if param(q, k) == v:   # at a bound: step the other way
                set_param(q, k, v - h)
            slope = (errors(q)[k] - e[k]) / (param(q, k) - v)
            if not np.isfinite(slope) or abs(slope) < 1e-3:
                print(f"  param {k}: no usable slope ({slope})", flush=True)
                continue
            set_param(p, k, v - 0.8 * e[k] / slope)
            e = errors(p)
        print(f"sweep {sweep + 1}  " + " ".join(f"{v:+6.1f}" for v in e)
              + f"   reed vol {p['reed_volume']:.1f} holes " + " ".join(f"{x:.2f}" for x in p["hole_dia"])
              + " shift " + " ".join(f"{x:+.1f}" for x in p["hole_shift"]), flush=True)
    d.PRESET.parent.mkdir(exist_ok=True)
    out = {"reed_length": p["reed_length"], "reed_volume": round(p["reed_volume"], 2), "hole_dia": [round(x, 3) for x in p["hole_dia"]],
           "hole_shift": [round(x, 2) for x in p["hole_shift"]],
           "max_abs_cents": round(float(np.max(np.abs(e))), 2),
           "note": "Fitted by tune/fit_duduk.py at breath 0.5 P_cr, rest embouchure, 96 kHz, 30 C."}
    d.PRESET.write_text(json.dumps(out, indent=2) + "\n")
    print(f"wrote {d.PRESET}")


if __name__ == "__main__":
    main()
