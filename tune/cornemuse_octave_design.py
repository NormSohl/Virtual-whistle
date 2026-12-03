"""Grande cornemuse bourbonnaise, 23 pouces (Blanc's name for a C chanter), with a second register: a new fit of the modern-C pipe.

Norm (2026-12-02): the originals overblow by several notes, and that matters. Leave the current models
(data/cornemuse_c, data/cornemuse_g) alone; start a whole new fitting from the same starting point (the
modern-C stage-1 design: Norm's 2005 chanter stretched to C4, tune/presets/cornemuse_c_copy.json), including
a reasonable second octave.

Second-octave target, from fingering charts (docs/results/2026-12-02-cornemuse-octave.md): Jon Swayne's
G chanter (French-influenced) runs F4 to C6, the upper notes by bag pressure on the bottom-octave fingerings;
the Blanc-Dubois Centre bore aims at an octave and a half. On this C pipe: C5 (thumb), then D5, E5, F5 by
overblowing the D4, E4, F4 fingerings.

What makes them overblow (impedance + time-domain sweeps, same results doc): the upper cone and the reed
volume. The reamer's narrow upper cone with a 0.8 cm3 reed leaves D-F's second resonance weak and sharp;
a narrower throat, an upper cone 1-2 mm wider and a 0.48 cm3 reed let C-F jump to their octaves at high bag
pressure. Hole sizes and the foot barely matter.

Stages: 1. the new bore and reed on the stage-1 design; 2. stretch below the socket for C4 (hole 7 open) and
the vents' height for the B-flat sub-tonic 9:8 below; 3. holes to just intervals (tune/cornemuse_holes.py),
fork xoxxoooo at 16:9 via hole 1's size, hole 7's size for exact C4; 4. a register map over bag pressure.

    PYTHONPATH=. .venv/bin/python tune/cornemuse_octave_design.py          # stages 1-3, writes the instrument
    PYTHONPATH=. .venv/bin/python tune/cornemuse_octave_design.py --map    # stage 4 on the written preset
"""
from __future__ import annotations

import contextlib
import copy
import io
import json
import math
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
NAME = "cornemuse_c_octave"
os.environ["CORNEMUSE"] = NAME
C4 = 261.6256
THROAT = 3.4                                   # mm (was 4.0)
UPPER = {1: 5.5, 2: 10.0, 3: 12.5}             # bore point index -> diameter, mm (was 4.5, 8.2, 10.5)
REED_VOLUME = 0.48                             # cm3 (was 0.8)
MAP_BREATHS = [0.40, 0.44, 0.47, 0.50, 0.56, 0.62, 0.68, 0.74, 0.80, 0.86, 0.92]
OVERBLOWN = [  # the second register: the bottom-octave fingering, harder (Swayne: "by increasing the bag pressure")
    {"note": "D''", "pattern": "xxxxxxoo", "thumb": 0.2, "semitones": 14, "just_cents": 1404},   # thumb pinched (Norm: fine)
    {"note": "E''", "pattern": "xxxxxooo", "semitones": 16, "just_cents": 1586},
    {"note": "F''", "pattern": "xxxxoooo", "semitones": 17, "just_cents": 1698},
]


def start() -> tuple[dict, dict]:
    g = json.loads((ROOT / "data/cornemuse_c/geometry.json").read_text())
    p = json.loads((ROOT / "tune/presets/cornemuse_c_copy.json").read_text())
    pts = g["bore"]["points"]
    g["bore"]["throat_diameter"] = THROAT
    pts[0][1] = THROAT
    for i, d in UPPER.items():
        pts[i][1] = d
    g["_note"] = ("Grande cornemuse bourbonnaise, 23 pouces (Blanc's name for a C chanter), with a second register (tune/cornemuse_octave_design.py): "
                  f"the modern-C stage-1 design with a {THROAT} mm throat, the upper cone widened to "
                  f"{', '.join(f'{d} mm at {pts[i][0]:.0f}' for i, d in UPPER.items())}, and a {REED_VOLUME} cm3 reed.")
    g["overblown"] = OVERBLOWN
    g["_overblown_note"] = ("Second-register notes: the bottom-octave fingering at higher bag pressure. Not in 'chart', so "
                            "the hole tuner leaves them alone; checked by --map.")
    p["reed_volume_cm3"] = REED_VOLUME
    p["reed"]["staple_area_mm2"] = round(math.pi * THROAT ** 2 / 4, 3)
    p["_note"] = "Start: cornemuse_c_copy.json with the octave design's reed volume and staple (= throat)."
    return g, p


def main() -> None:
    out_dir = ROOT / "data" / NAME
    out_dir.mkdir(exist_ok=True)
    G, P = start()
    (out_dir / "geometry.json").write_text(json.dumps(G, indent=2, ensure_ascii=False) + "\n")
    for n in (f"{NAME}_copy.json", f"{NAME}.json"):
        (ROOT / "tune/presets" / n).write_text(json.dumps(P, indent=2) + "\n")

    from analysis.pitch import cents
    from render import cornemuse as cm
    from tune import cornemuse_holes as ch
    from tune import grand_cornemuse as gc

    top = gc.TOP
    P.setdefault("hole_pos", [h["position"] for h in G["holes"]])

    def with_stretch(g0, pre0, s, vent_pos=None):
        g, pre = copy.deepcopy(g0), copy.deepcopy(pre0)
        st = lambda t: top + (t - top) * s
        g["bore"]["points"] = [[st(t) if t > top else t, d] for t, d in g["bore"]["points"]]
        g["length"] = st(g0["length"])
        pre["hole_pos"] = [st(x) for x in pre0["hole_pos"]]
        for h, h0 in zip(g["holes"], g0["holes"]):
            h["position"] = st(h0["position"])
        for v, v0 in zip(g["vents"], g0["vents"]):
            v["position"] = vent_pos if vent_pos is not None else st(v0["position"])
        return g, pre

    def note(g, pre, pats):
        tonic = next(r for r in g["chart"] if r["note"] == "C")
        sub = copy.deepcopy(g)
        sub["chart"] = [tonic] + [{"note": p, "pattern": p, "semitones": 0, "just_cents": 0} for p in pats]
        return cm.pitches(sub, pre, pre["playing_breath"])

    # 2. stretch for C4, vents for the B-flat sub-tonic
    g0, p0 = G, P
    s, vp = 1.0, None
    for _ in range(3):
        def c_err(x):
            g, pre = with_stretch(g0, p0, x, vp)
            return cents(note(g, pre, [])[0], C4)
        a0, e0 = s, c_err(s)
        a1 = a0 * 2 ** (e0 / 1200)
        for _ in range(6):
            e1 = c_err(a1)
            if abs(e1) < 1 or e1 == e0:
                break
            a0, e0, a1 = a1, e1, a1 - e1 * (a1 - a0) / (e1 - e0)
        s = a1
        def b_err(x):
            g, pre = with_stretch(g0, p0, s, x)
            f = note(g, pre, ["xxxxxxxx"])
            return cents(f[1], f[0]) + 204
        b0 = vp if vp is not None else with_stretch(g0, p0, s)[0]["vents"][0]["position"]
        f0 = b_err(b0)
        b1 = b0 + (-8 if f0 < 0 else 8)
        for _ in range(8):
            f1 = b_err(b1)
            if not math.isfinite(f1) or abs(f1) < 2 or f1 == f0:
                break
            b0, f0, b1 = b1, f1, b1 - f1 * (b1 - b0) / (f1 - f0)
        vp = b1
        print(f"  stretch {s:.4f}, vents at {vp:.1f} mm, B-flat {f1:+.0f} c from 9:8", flush=True)
    g, pre = with_stretch(g0, p0, s, vp)
    g["length"] = round(g["length"], 2)
    g["bore"]["points"] = [[round(t, 2), d] for t, d in g["bore"]["points"]]
    for h in g["holes"]:
        h["position"] = round(h["position"], 2)
    g["vents"][0]["position"] = round(vp, 2)
    pre["hole_pos"] = [round(x, 2) for x in pre["hole_pos"]]
    g["tuning_limits"]["last_hole_max"] = round(vp - 20, 1)
    g["_note"] += f" Stretch x{s:.4f} below the socket."
    (out_dir / "geometry.json").write_text(json.dumps(g, indent=2, ensure_ascii=False) + "\n")
    print(f"stretch {s:.4f}: length {g['length']:.1f} mm, vents at {vp:.1f} mm", flush=True)

    # 3. holes, fork, hole 7
    import importlib
    importlib.reload(gc)
    importlib.reload(cm)
    importlib.reload(ch)
    g = gc.load_geometry()
    p_out = ROOT / "tune/presets" / f"{NAME}.json"
    fork = next(r for r in g["chart"] if r.get("fork"))
    tonic = next(r for r in g["chart"] if r["note"] == "C")

    def run_tuner(p):
        tmp = ROOT / "build/octave_start.json"
        tmp.parent.mkdir(exist_ok=True)
        tmp.write_text(json.dumps(p))
        ch.START = tmp
        with contextlib.redirect_stdout(io.StringIO()):
            ch.main()
        return json.loads(p_out.read_text())

    def fork_err(p):
        sub = copy.deepcopy(g); sub["chart"] = [tonic, fork]
        f = cm.pitches(sub, p, p["playing_breath"]); return cents(f[1], f[0]) - 996

    def c_abs(p):
        sub = copy.deepcopy(g); sub["chart"] = [tonic]
        return cents(cm.pitches(sub, p, p["playing_breath"])[0], C4)

    pre.setdefault("fixed_dia", [1])
    for it in range(3):
        pre = run_tuner(pre)
        d0, e0 = pre["hole_dia"][1], fork_err(pre)
        d1 = d0 * (0.92 if e0 > 0 else 1.08)
        for _ in range(4):
            if not math.isfinite(e0):
                break
            pre["hole_dia"][1] = round(d1, 3); pre = run_tuner(pre); e1 = fork_err(pre)
            if not math.isfinite(e1) or abs(e1) < 3 or e1 == e0:
                break
            d0, e0, d1 = d1, e1, max(1.5, d1 - e1 * (d1 - d0) / (e1 - e0))
        h0, c0 = pre["hole_dia"][7], c_abs(pre)
        h1 = h0 * (0.95 if c0 > 0 else 1.05)
        for _ in range(5):
            pre["hole_dia"][7] = round(h1, 3); c1 = c_abs(pre)
            if not math.isfinite(c1) or abs(c1) < 1 or c1 == c0:
                break
            h0, c0, h1 = h1, c1, h1 - c1 * (h1 - h0) / (c1 - c0)
        print(f"iter {it}: hole1 {pre['hole_dia'][1]:.2f} mm, fork {fork_err(pre):+.1f} c, "
              f"C {c_abs(pre):+.1f} c, hole7 {pre['hole_dia'][7]:.2f}", flush=True)
    pre = run_tuner(pre)
    pre["_note"] = ("Grande cornemuse bourbonnaise 23 pouces with a second register, fitted (tune/cornemuse_octave_design.py): "
                    "tonic C4 at A440 (hole 7), just intervals from C, fork xoxxoooo at 16:9 via hole 1's size.")
    p_out.write_text(json.dumps(pre, indent=2) + "\n")
    print("holes", json.dumps({k: pre[k] for k in ("hole_dia", "hole_pos", "vent_dia")}), flush=True)
    register_map()


def register_map() -> None:
    """Every chart fingering at each bag pressure in MAP_BREATHS: cents above C4 (a jump of ~1200 = overblown)."""
    import numpy as np
    from analysis.pitch import cents, pitch_track
    from render import cornemuse as cm
    from tune import grand_cornemuse as gc
    g = gc.load_geometry()
    pre = json.loads((ROOT / "tune/presets" / f"{NAME}.json").read_text())
    print("cents above C4\nbreath " + " ".join(f"{r['note']:>5}" for r in g["chart"]))
    for b in MAP_BREATHS:
        x, sr = cm.render(cm.config(g, pre, None, output=1), cm.chart_rows(g, b), cm.n_holes(g))
        row = []
        for k in range(len(g["chart"])):
            seg = x[int((k + .5) * sr):int((k + .95) * sr)]
            f = pitch_track(seg, sr, fmin=60, fmax=4000, frame_s=0.06).freqs
            f = float(np.nanmedian(f)) if np.any(~np.isnan(f)) and np.std(seg) > 1 else float("nan")
            row.append("   --" if not np.isfinite(f) else f"{cents(f, C4):5.0f}")
        print(f"{b:5.2f}  " + " ".join(row), flush=True)
    print("targets " + " ".join(f"{r['just_cents']:5.0f}" for r in g["chart"]) + "   overblown: "
          + ", ".join(f"{r['note']} {r['just_cents']}" for r in g["overblown"]))


if __name__ == "__main__":
    register_map() if "--map" in sys.argv else main()
