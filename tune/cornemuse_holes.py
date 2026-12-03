"""Grand cornemuse: tune the holes with the reed playing (real-time model, render/cornemuse.py).

Norm (2026-12-02): start from his copy as measured (tune/presets/grand_cornemuse_copy.json), adjust holes
by diameter first, by position only if diameter isn't enough. Stability matters more than accuracy.
Targets are just intervals from C (played against a C drone): F and G must be solid, thirds may lean just.

Each note is set by its open hole nearest the reed (the all-closed B-flat by the bell vents). Bottom up:
secant steps on that hole's diameter at the playing breath, within 2.5 mm .. min(9 mm, 0.85 x bore). If
the diameter limit is reached and the note is still flat (or sharp at 2.5 mm), the hole moves along the
bore instead (secant on position, at least 10 mm from its neighbours). A render that goes silent is
rejected. Two passes (closed holes shift the notes below a little).

    PYTHONPATH=. .venv/bin/python tune/cornemuse_holes.py      # writes tune/presets/grand_cornemuse.json
    CORNEMUSE=cornemuse_g PYTHONPATH=. .venv/bin/python tune/cornemuse_holes.py   # the G pipe
"""
from __future__ import annotations

import copy
import json
import math
from pathlib import Path

import numpy as np

from analysis.pitch import cents
from render import cornemuse as cm
from tune import grand_cornemuse as gc

ROOT = Path(__file__).resolve().parent.parent
START = ROOT / "tune/presets" / f"{gc.INSTRUMENT}_copy.json"
OUT = gc.PRESET
_LIM = gc.load_geometry().get("tuning_limits", {})
DMIN = _LIM.get("dmin", 2.5)      # mm
DCAP = _LIM.get("dcap", 9.0)      # mm
BORE_FRAC = 0.85
GAP = _LIM.get("gap", 10.0)       # mm, closest hole spacing allowed
THUMB_GAP = _LIM.get("thumb_gap", GAP)   # mm, thumb (on the back) to hole 1; defaults to GAP
TOL = 3.0    # cents


def note_error(g: dict, pre: dict, row: dict) -> float:
    """Cents from the just target, relative to the tonic, at the playing breath (nan if either note is silent)."""
    sub = copy.deepcopy(g)
    sub["chart"] = [r for r in g["chart"] if r["note"] == g["tonic"]] + [row]
    try:
        c, f = cm.pitches(sub, pre, pre["playing_breath"])
    except RuntimeError:          # the renderer refuses the geometry (e.g. holes too close): treat as silent
        return float("nan")
    return cents(f, c) - gc.target_cents(row) if np.isfinite(c) and np.isfinite(f) else float("nan")


def control(row: dict) -> tuple[str, int]:
    open_ = [i for i, ch in enumerate(row["pattern"]) if ch == "o"]
    return ("hole", min(open_)) if open_ else ("vent", 0)


def dmax(g, pre, kind, i) -> float:
    pos = pre["hole_pos"][i] if kind == "hole" else g["vents"][i]["position"]
    return min(DCAP, BORE_FRAC * gc.bore_diameter(pos, g))


def secant(f, x0, e0, x1, lo, hi, max_step):
    """Drive f(x) to 0 from (x0, e0) with first try x1, x within [lo, hi]. Returns (x, e). A nan result
    keeps the last good x."""
    best = (x0, e0)
    for _ in range(7):
        x1 = min(max(x1, lo), hi)
        e1 = f(x1)
        if not math.isfinite(e1):
            break
        if abs(e1) < abs(best[1]):
            best = (x1, e1)
        if abs(e1) < TOL or e1 == e0:
            break
        x2 = x1 - e1 * (x1 - x0) / (e1 - e0)
        x2 = min(max(x2, x1 - max_step), x1 + max_step)
        if x2 == x1:
            break
        x0, e0, x1 = x1, e1, x2
    return best


def tune_note(g, pre, row) -> str:
    kind, i = control(row)
    arr = pre["hole_dia"] if kind == "hole" else pre["vent_dia"]
    hi = dmax(g, pre, kind, i)

    def by_d(logd):
        arr[i] = round(math.exp(logd), 3)
        return note_error(g, pre, row)

    e0 = note_error(g, pre, row)
    x0 = math.log(min(arr[i], hi))
    fixed = kind == "hole" and i in pre.get("fixed_dia", [])   # size held (e.g. for a fork); position only
    if abs(e0) >= TOL and not fixed:
        x1 = x0 + (0.06 if e0 < 0 else -0.06)
        x, e = secant(by_d, x0, e0, x1, math.log(DMIN), math.log(hi), 0.25)
        arr[i] = round(math.exp(x), 3)
        e0 = e
    moved = ""
    stuck = (e0 < -TOL and arr[i] >= hi - 0.01) or (e0 > TOL and arr[i] <= DMIN + 0.01) or (fixed and abs(e0) >= TOL)
    if kind == "hole" and stuck:
        pos = pre["hole_pos"]
        lo_p = (pos[i - 1] + (THUMB_GAP if i == 1 else GAP)) if i > 0 else _LIM.get("first_hole_min", gc.TOP + 40)
        hi_p = (pos[i + 1] - (THUMB_GAP if i == 0 else GAP)) if i + 1 < len(pos) else _LIM.get("last_hole_max", 600.0)
        if i == 0:                      # the thumb hole: never below hole 1 (Norm)
            hi_p = min(hi_p, pos[1] - THUMB_GAP)

        def by_p(p):
            pos[i] = round(p, 1)
            arr[i] = round(min(arr[i], dmax(g, pre, kind, i)), 3)
            return note_error(g, pre, row)

        p0 = pos[i]
        p, e = secant(by_p, p0, e0, p0 + (-4 if e0 < 0 else 4), lo_p, hi_p, 15)
        pos[i] = round(p, 1)
        moved = f", moved {p - p0:+.1f} mm to {p:.1f}"
        e0 = e
    name = g["holes"][i]["name"] if kind == "hole" else "vents"
    return f"  {row['note']:3s} {name:5s} {arr[i]:5.2f} mm{moved}  {e0:+5.1f} c"


def main() -> None:
    g = gc.load_geometry()
    pre = json.loads(START.read_text())
    pre.setdefault("vent_dia", [v["diameter"] for v in g.get("vents", [])])
    pre.setdefault("hole_pos", [h["position"] for h in g["holes"]])
    order = [r for r in g["chart"] if r["note"] != g["tonic"] and not r.get("fork") and r.get("tune", True)]   # forks and "tune": false rows are reported, not tuned
    for p in (1, 2):
        print(f"pass {p}")
        for row in order:
            print(tune_note(g, pre, row), flush=True)
    for row in (r for r in g["chart"] if r.get("fork") or not r.get("tune", True)):
        print(f"  {row['note']:3s} held {row['pattern']}  {note_error(g, pre, row):+5.1f} c (not tuned)")
    pre["_note"] = (f"Tuned by tune/cornemuse_holes.py from {START.name} with the reed playing at playing_breath, "
                    f"to just intervals from {g['tonic']}: diameter first, position if needed.")
    OUT.write_text(json.dumps(pre, indent=2) + "\n")
    print(f"wrote {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
