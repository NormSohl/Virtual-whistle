"""Grand cornemuse chanter: impedance model on Norm's measured reamer bore.

Speculative instrument (see data/grand_cornemuse/README.md). Chanter 635 mm,
reed socket 0-35 mm, 4 mm throat drilled from 35 mm until the reamer takes
over; the reamer is two straight cones (Norm's caliper readings: 16.0 mm at
the foot line, 10.5 mm at the middle line 305 mm up; the narrow half tapers
to about 4.5 mm at the tip, read from a photo).

A reed instrument plays near the maxima of the input impedance seen by the
reed. The reed and staple are a lumped volume in parallel at the top of the
bore (they stand in for the missing apex of the cone).

Run:  PYTHONPATH=. .venv/bin/python tune/grand_cornemuse.py [--fit]
"""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path

import numpy as np
from scipy.optimize import least_squares

from acoustics.tmm import Air, Bore, Hole, bore_input_impedance

ROOT = Path(__file__).resolve().parent.parent
# Which cornemuse: grand_cornemuse (Norm's chanter in C, the default) or cornemuse_g (the same chanter
# scaled a fifth up, in G). Set CORNEMUSE=cornemuse_g to work on the G pipe.
INSTRUMENT = os.environ.get("CORNEMUSE", "grand_cornemuse")
# Tuning targets: "just" (intervals against the drone, the chart's just_cents; the default) or "equal"
# (equal temperament, 100 c a semitone). Each has its own preset: <instrument>.json / <instrument>_equal.json.
TEMPERAMENT = os.environ.get("CORNEMUSE_TEMPERAMENT", "just")
DATA = ROOT / "data" / INSTRUMENT
PRESET = ROOT / "tune" / "presets" / (f"{INSTRUMENT}.json" if TEMPERAMENT == "just" else f"{INSTRUMENT}_{TEMPERAMENT}.json")


def target_cents(row: dict) -> float:
    """A chart row's target, cents above the tonic, in the selected temperament."""
    return row["just_cents"] if TEMPERAMENT == "just" else 100.0 * row["semitones"]

AIR = Air(temp_c=20.0)
_G = json.loads((DATA / "geometry.json").read_text())
TOP = float(_G.get("throat_top", 35.0))   # throat: the bore model starts here (mm from the chanter top)
LENGTH = float(_G["length"])
STEP = 5.0          # cylinder segment length for the cones, mm


def load_geometry() -> dict:
    return json.loads((DATA / "geometry.json").read_text())


def bore_diameter(t: float, g: dict) -> float:
    """Bore diameter (mm) at t mm from the chanter top."""
    pts = g["bore"]["points"]                       # [[t_mm, d_mm], ...] top to foot
    d = float(np.interp(t, [p[0] for p in pts], [p[1] for p in pts]))
    return max(d, g["bore"]["throat_diameter"])


def make_bore(g: dict) -> Bore:
    edges = np.arange(TOP, LENGTH, STEP)
    sections = [((x - TOP) / 1000.0, bore_diameter(x + STEP / 2, g) / 2000.0) for x in edges]
    return Bore(length=(LENGTH - TOP) / 1000.0, sections=sections)


def vent_holes(g: dict, preset: dict | None = None) -> list[tuple[float, float]]:
    """Always-open vent holes as (position mm, diameter mm); a pair at one height is one hole of the
    combined area. A preset's "vent_dia" (one per vent entry, per hole) overrides the measured size."""
    sizes = (preset or {}).get("vent_dia") or [v["diameter"] for v in g.get("vents", [])]
    return [(v["position"], d * v.get("count", 1) ** 0.5) for v, d in zip(g.get("vents", []), sizes)]


def openness(g: dict, pattern: str) -> list[float]:
    """Finger holes from the chart pattern (x closed, o open), then the vents, always open."""
    return [1.0 if c == "o" else 0.0 for c in pattern] + [1.0] * len(vent_holes(g))


def make_holes(g: dict, diameters: list[float], preset: dict | None = None) -> list[Hole]:
    """Finger holes then vents; a preset's "hole_pos" / "vent_dia" override the measured ones."""
    holes = []
    pos = (preset or {}).get("hole_pos") or [h["position"] for h in g["holes"]]
    places = list(zip(pos, diameters)) + vent_holes(g, preset)
    for t, d in places:
        wall = (g["body_od"] - bore_diameter(t, g)) / 2.0
        holes.append(Hole(position=(t - TOP) / 1000.0, radius=d / 2000.0, chimney=wall / 1000.0))
    return holes


def z_reed(f: np.ndarray, bore: Bore, holes: list[Hole], openness: list[float], volume_cm3: float) -> np.ndarray:
    om = 2 * np.pi * f
    Z = bore_input_impedance(om, bore, holes, openness, AIR)
    Yv = 1j * om * (volume_cm3 * 1e-6) / (AIR.rho * AIR.c ** 2)
    return 1.0 / (1.0 / Z + Yv)


def sounding(bore: Bore, holes: list[Hole], openness: list[float], volume_cm3: float,
             fmin: float = 120.0, fmax: float = 1400.0) -> float:
    """Frequency of the first impedance peak (the note the reed plays)."""
    f = np.arange(fmin, fmax, 1.0)
    m = np.abs(z_reed(f, bore, holes, openness, volume_cm3))
    for i in range(1, len(f) - 1):
        if m[i] > m[i - 1] and m[i] >= m[i + 1] and m[i] > 0.3 * m.max():
            ff = np.linspace(f[i - 1], f[i + 1], 81)
            mm = np.abs(z_reed(ff, bore, holes, openness, volume_cm3))
            return float(ff[np.argmax(mm)])
    return float("nan")


def cents(f: float, ref: float) -> float:
    return 1200.0 * np.log2(f / ref)


def predict(g: dict, diameters: list[float], volume_cm3: float) -> list[tuple[str, float]]:
    bore = make_bore(g)
    holes = make_holes(g, diameters)
    out = []
    for row in g["chart"]:
        op = openness(g, row["pattern"])
        out.append((row["note"], sounding(bore, holes, op, volume_cm3)))
    return out


def report(g: dict, diameters: list[float], volume_cm3: float, title: str) -> list[float]:
    pred = predict(g, diameters, volume_cm3)
    tonic = dict(pred)[g["tonic"]]
    print(f"\n{title}: reed volume {volume_cm3:.2f} cm3, holes {', '.join(f'{d:.1f}' for d in diameters)}")
    print(f"  {g['tonic']} sounds {tonic:.1f} Hz = {cents(tonic, 261.6256):+.0f} c from C4 at A440")
    errs = []
    for (note, f), row in zip(pred, g["chart"]):
        want = row["semitones"] * 100.0
        got = cents(f, tonic)
        errs.append(got - want)
        print(f"  {note:4s} {row['pattern']}  {f:7.1f} Hz  {got - want:+6.0f} c")
    return errs


def fit(g: dict) -> tuple[list[float], float]:
    # A hole measured on Norm's copy is held at that size; the rest may only shrink from the tracing.
    traced = [h.get("copy_diameter", h["traced_diameter"]) for h in g["holes"]]
    fixed = ["copy_diameter" in h for h in g["holes"]]
    names = [h["name"] for h in g["holes"]]
    target = {r["note"]: r["semitones"] * 100.0 for r in g["chart"]}

    def resid(x):
        d, v = list(x[:-1]), x[-1]
        pred = predict(g, d, v)
        tonic = dict(pred)[g["tonic"]]
        skip = {r["note"] for r in g["chart"] if r.get("fit") is False} | {g["tonic"]}
        r = [cents(f, tonic) - target[n] for n, f in pred if n not in skip]
        r = [1e3 if not np.isfinite(e) else e for e in r]
        # keep holes near their traced size (throats are a bit smaller, never larger)
        r += [3.0 * (di - ti) for di, ti in zip(d, traced)]
        return np.array(r)

    x0 = traced + [g["reed_volume_start"]]
    lo = [t - 0.01 if f else 0.4 * t for t, f in zip(traced, fixed)] + [0.1]
    hi = [t + 0.01 if f else t for t, f in zip(traced, fixed)] + [4.0]
    sol = least_squares(resid, x0, bounds=(lo, hi), diff_step=1e-3)
    d, v = list(sol.x[:-1]), float(sol.x[-1])
    for n, t, di, f in zip(names, traced, d, fixed):
        print(f"  hole {n}: {'copy' if f else 'traced'} {t:.1f} -> {di:.2f} mm")
    return d, v


def main() -> None:
    g = load_geometry()
    traced = [h["traced_diameter"] for h in g["holes"]]
    report(g, traced, g["reed_volume_start"], "Traced holes, starting reed volume")
    if "--fit" in sys.argv:
        # Note: the first-peak fit does not predict the reed's pitch (docs/results/2026-12-02-cornemuse-chanter-step2.md);
        # the preset's reed volume is now chosen with render/cornemuse.py. This overwrites it.
        d, v = fit(g)
        report(g, d, v, "Fitted")
        PRESET.write_text(json.dumps({"_note": "written by tune/grand_cornemuse.py --fit (impedance model, 20 C)",
                                      "hole_dia": [round(x, 3) for x in d], "reed_volume_cm3": round(v, 4)},
                                     indent=2) + "\n")
        print(f"wrote {PRESET.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
