"""Cornemuse in modern C: Norm's grand cornemuse chanter stretched so its tonic is C4 at A440.

Norm (2026-12-02): start from his chanter's 2005 measurements (not the copy); the bore tapers straight from
the start of the reamer cone up to the throat at the reed socket (no cylindrical section); the staple's
opening matches that throat, whose size is varied; the length and every hole position are scaled together
until the tonic (hole 7 open, six fingers + thumb down) is C4 = 261.63 Hz and the all-closed seven-finger
note is the B-flat sub-tonic (9:8 below, set by the bell vents). Then the holes are refitted.

Stage 1 (this script): for each throat size, find the stretch s and the vent size, then check both notes
over bag pressure 0.40-0.55. Writes data/cornemuse_c/geometry.json and tune/presets/cornemuse_c_copy.json
for the chosen throat.

    PYTHONPATH=. .venv/bin/python tune/cornemuse_c_design.py [throat_mm ...]       # sweep
    PYTHONPATH=. .venv/bin/python tune/cornemuse_c_design.py --write 4.5           # write that design
"""
from __future__ import annotations

import copy
import json
import math
import sys
from pathlib import Path

import numpy as np

from analysis.pitch import cents
from render import cornemuse as cm

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "data/grand_cornemuse/geometry.json"
OUT_DIR = ROOT / "data/cornemuse_c"
C4 = 261.6256
SOCKET = 35.0                 # reed socket depth, mm: not stretched (same reed)
TAPER_START = 103.0           # where the reamer cone starts on the original (mm from the top)
REED_VOLUME = 0.8             # cm3
BREATH = 0.47
HOLE7 = 6.0                   # traced 6.5; Norm 2005: real throats "a bit smaller"
SHRINK = 6.0 / 6.5            # same factor for the other holes' starting sizes
VENT_DIA = 6.7               # the copy's two bell vents (the 2005 notes record none); their height is solved


def design(src: dict, throat: float, s: float, vent_pos: float | None = None) -> dict:
    """The original chanter stretched by s below the socket, with a straight taper from TAPER_START up to the
    throat."""
    g = copy.deepcopy(src)
    stretch = lambda t: SOCKET + (t - SOCKET) * s
    cone = [p for p in src["bore"]["points"] if p[0] >= TAPER_START]
    g["bore"] = {"throat_diameter": throat,
                 "points": [[SOCKET, throat]] + [[round(stretch(t), 2), d] for t, d in cone]}
    g["length"] = round(stretch(src["length"]), 2)
    for h in g["holes"]:
        h["position"] = round(stretch(h["position"]), 2)
    for v in g["vents"]:
        v["position"] = round(vent_pos if vent_pos is not None else stretch(v["position"]), 2)
    return g


def preset(src: dict, throat: float, vent: float = VENT_DIA) -> dict:
    dia = [round(h["traced_diameter"] * SHRINK, 2) for h in src["holes"]]
    dia[-1] = HOLE7
    return {"hole_dia": dia, "reed_volume_cm3": REED_VOLUME, "playing_breath": BREATH, "vent_dia": [vent],
            "reed": {"staple_area_mm2": round(math.pi * throat ** 2 / 4, 3),
                     "_note": "staple opening = the throat at the socket (Norm)"}}


def two_notes(g: dict, pre: dict, breath: float) -> tuple[float, float]:
    """(B-flat, C) in Hz: all closed, hole 7 open."""
    sub = copy.deepcopy(g)
    sub["chart"] = [r for r in g["chart"] if r["pattern"] in ("xxxxxxxx", "xxxxxxxo")]
    sub["chart"].sort(key=lambda r: r["pattern"].count("o"))
    f = cm.pitches(sub, pre, breath)
    return f[0], f[1]


def solve(src: dict, throat: float) -> tuple[float, float, dict, dict]:
    """Stretch s for C4, then the vents' height for a B-flat 9:8 below C (vents 6.7 mm, the copy's)."""
    s, vp = 1.03, None
    pre = preset(src, throat)
    for _ in range(3):
        def c_err(x):
            return cents(two_notes(design(src, throat, x, vp), pre, BREATH)[1], C4)
        s0, e0 = s, c_err(s)
        s1 = s0 * 2 ** (e0 / 1200)
        for _ in range(6):
            e1 = c_err(s1)
            if not math.isfinite(e1) or abs(e1) < 1:
                break
            s0, e0, s1 = s1, e1, s1 - e1 * (s1 - s0) / (e1 - e0)
        s = s1
        hole7 = SOCKET + (src["holes"][-1]["position"] - SOCKET) * s
        end = SOCKET + (src["length"] - SOCKET) * s
        def b_err(x):
            bb, c = two_notes(design(src, throat, s, x), pre, BREATH)
            return cents(bb, c) + 204
        x0 = vp if vp is not None else SOCKET + (src["vents"][0]["position"] - SOCKET) * s
        f0 = b_err(x0)
        x1 = x0 + (-10 if f0 < 0 else 10)
        for _ in range(8):
            x1 = min(max(x1, hole7 + 25), end - 15)
            f1 = b_err(x1)
            if not math.isfinite(f1) or abs(f1) < 2 or f1 == f0:
                break
            x0, f0, x1 = x1, f1, x1 - f1 * (x1 - x0) / (f1 - f0)
        vp = x1
    return s, vp, design(src, throat, s, vp), pre

def report(throat: float, s: float, vent: float, g: dict, pre: dict) -> None:
    rows = {b: two_notes(g, pre, b) for b in (0.40, 0.44, 0.47, 0.50, 0.55)}
    bb, c = rows[0.47]
    cs = " ".join(f"{cents(x[1], C4):+.0f}" for x in rows.values())
    bs = " ".join(f"{cents(x[0], x[1]) + 204:+.0f}" for x in rows.values())
    print(f"throat {throat:4.2f} mm: stretch {s:.4f} (length {g['length']:.1f} mm), vents at {vent:.1f} mm | "
          f"C vs C4 at 0.40..0.55: {cs} | B-flat vs 9:8: {bs}", flush=True)


def main() -> None:
    src = json.loads(SRC.read_text())
    args = sys.argv[1:]
    if args and args[0] == "--write":
        throat = float(args[1])
        s, vent, g, pre = solve(src, throat)
        report(throat, s, vent, g, pre)
        g["_note"] = (f"Cornemuse in modern C (tune/cornemuse_c_design.py): Norm's grand cornemuse chanter, 2005 "
                      f"measurements, stretched x{s:.4f} below the 35 mm socket so hole 7 open plays C4 at A440; bore "
                      f"tapers straight from the reamer cone up to a {throat} mm throat; staple opening = throat.")
        g.pop("_holes_note", None)
        OUT_DIR.mkdir(exist_ok=True)
        (OUT_DIR / "geometry.json").write_text(json.dumps(g, indent=2, ensure_ascii=False) + "\n")
        pre["_note"] = "Stage 1 of the modern-C design: stretch and vents set for C and B-flat; other holes = 2005 traced x 6/6.5."
        for name in ("cornemuse_c_copy.json", "cornemuse_c.json"):
            (ROOT / "tune/presets" / name).write_text(json.dumps(pre, indent=2) + "\n")
        print("wrote data/cornemuse_c/geometry.json, tune/presets/cornemuse_c_copy.json")
        return
    for throat in [float(a) for a in args] or [3.5, 4.0, 4.5, 5.0]:
        s, vent, g, pre = solve(src, throat)
        report(throat, s, vent, g, pre)


if __name__ == "__main__":
    main()
