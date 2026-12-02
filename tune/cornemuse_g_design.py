"""Cornemuse in modern G: the modern-C cornemuse (data/cornemuse_c) scaled a fifth up, then refitted the same way.

Every length and diameter x 2/3 (the reed too: tip width and opening x 2/3, resonance x 3/2, volume x (2/3)^3,
staple opening = the throat). Then, as for the C pipe (Norm 2026-12-02): the stretch below the socket sets
the tonic (hole 7 open) to G4 = 392.00 Hz at A440, the vents' height sets the F sub-tonic 9:8 below, the holes
are refitted to just intervals from G (tune/cornemuse_holes.py), the fork xoxxoooo is set to 16:9 (F above C)
by hole 1's size (held, fixed_dia), and hole 7's size makes the tonic exact.

    PYTHONPATH=. .venv/bin/python tune/cornemuse_g_design.py
"""
from __future__ import annotations

import contextlib
import copy
import io
import json
import math
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
K = 2 / 3
G4 = 391.9954
SOCKET_C = 35.0


def scaled() -> tuple[dict, dict]:
    g = json.loads((ROOT / "data/cornemuse_c/geometry.json").read_text())
    p = json.loads((ROOT / "tune/presets/cornemuse_c.json").read_text())
    r = lambda x: round(x * K, 3)
    G = copy.deepcopy(g)
    G["_note"] = ("Cornemuse in modern G (tune/cornemuse_g_design.py): the modern-C cornemuse (data/cornemuse_c) x 2/3, "
                  "then stretched below the socket so hole 7 open plays G4 at A440, and refitted.")
    G["length"] = r(g["length"])
    G["throat_top"] = r(SOCKET_C)
    G["body_od"] = r(g["body_od"])
    G["bore"] = {"throat_diameter": r(g["bore"]["throat_diameter"]), "points": [[r(t), r(d)] for t, d in g["bore"]["points"]]}
    for h in G["holes"]:
        h["position"] = r(h["position"])
        for k in ("traced_diameter", "copy_diameter"):
            if k in h:
                h[k] = r(h[k])
    for v in G["vents"]:
        v["position"] = r(v["position"])
        v["diameter"] = r(v["diameter"])
    names = {"Bb": "F", "C": "G", "D": "A", "E": "B", "F": "C", "G": "D", "A": "E", "Bb'": "F'", "B": "F#", "C'": "G'"}
    G["chart"] = [dict(row, note=names[row["note"]]) for row in g["chart"]]
    for row in G["chart"]:
        if row.get("fork"):
            row["_note"] = "Forked F above C (thumb, holes 2 and 3 down), 16:9 from G: as the C pipe's B-flat fork."
    G["tonic"] = "G"
    G["_chart_note"] = ("The C pipe's chart a fifth up: F sub-tonic all closed, G = hole 7 open (tonic G4 at A440), one hole "
                        "at a time, thumb = G'; fork xoxxoooo = F'. Targets just from G.")
    G["tuning_limits"] = {"dmin": 1.7, "dcap": 6.0, "gap": 7.0, "first_hole_min": round(SOCKET_C * K + 27, 1),
                          "last_hole_max": round(G["vents"][0]["position"] - 13, 1),
                          "_note": "tune/cornemuse_holes.py limits, the C pipe's x 2/3."}
    P = {"hole_dia": [r(d) for d in p["hole_dia"]], "hole_pos": [r(x) for x in p["hole_pos"]],
         "vent_dia": [r(d) for d in p["vent_dia"]], "reed_volume_cm3": round(p["reed_volume_cm3"] * K ** 3, 4),
         "playing_breath": p["playing_breath"], "fixed_dia": p.get("fixed_dia", []),
         "reed": {"reed_width_mm": round(5.0 * K, 3), "reed_opening_mm": round(0.3 * K, 3), "reed_freq_hz": 4500 / K,
                  "staple_area_mm2": round(p["reed"]["staple_area_mm2"] * K * K, 3),
                  "_note": "The C pipe's reed x 2/3 (width, opening), resonance x 3/2; staple opening = throat."}}
    # The model needs >= ~7.3 mm between holes at 96 kHz (two samples of travel); scaled, the thumb sits 6.7 mm
    # above hole 1, so it goes 8 mm above (it is on the back; its size is refitted for G').
    P["hole_pos"][0] = round(P["hole_pos"][1] - 8.0, 3)
    G["tuning_limits"]["gap"] = 8.0
    return G, P


def main() -> None:
    os.environ["CORNEMUSE"] = "cornemuse_g"
    out_dir = ROOT / "data/cornemuse_g"
    G, P = scaled()
    (out_dir / "geometry.json").write_text(json.dumps(G, indent=2, ensure_ascii=False) + "\n")
    for n in ("cornemuse_g_copy.json", "cornemuse_g.json"):
        (ROOT / "tune/presets" / n).write_text(json.dumps(P, indent=2) + "\n")

    from analysis.pitch import cents
    from render import cornemuse as cm
    from tune import cornemuse_holes as ch
    from tune import grand_cornemuse as gc

    top = gc.TOP

    def with_stretch(g0, pre0, s, vent_pos=None):
        g, pre = copy.deepcopy(g0), copy.deepcopy(pre0)
        st = lambda t: top + (t - top) * s
        g["bore"]["points"] = [[st(t) if t > top else t, d] for t, d in g["bore"]["points"]]
        g["length"] = st(g0["length"])
        pre["hole_pos"] = [st(x) for x in pre0["hole_pos"]]
        for v, v0 in zip(g["vents"], g0["vents"]):
            v["position"] = vent_pos if vent_pos is not None else st(v0["position"])
        return g, pre

    def note(g, pre, pats):
        tonic = next(r for r in g["chart"] if r["note"] == "G")
        sub = copy.deepcopy(g)
        sub["chart"] = [tonic] + [{"note": p, "pattern": p, "semitones": 0, "just_cents": 0} for p in pats]
        return cm.pitches(sub, pre, pre["playing_breath"])

    # 1. stretch for G4, vents for the F sub-tonic
    g0, p0 = G, P
    s, vp = 1.0, None
    for _ in range(3):
        def c_err(x):
            g, pre = with_stretch(g0, p0, x, vp)
            return cents(note(g, pre, [])[0], G4)
        a0, e0 = s, c_err(s)
        a1 = a0 * 2 ** (e0 / 1200)
        for _ in range(6):
            e1 = c_err(a1)
            if abs(e1) < 1 or e1 == e0:
                break
            a0, e0, a1 = a1, e1, a1 - e1 * (a1 - a0) / (e1 - e0)
        s = a1
        def f_err(x):
            g, pre = with_stretch(g0, p0, s, x)
            f = note(g, pre, ["xxxxxxxx"])
            return cents(f[1], f[0]) + 204
        b0 = vp if vp is not None else with_stretch(g0, p0, s)[0]["vents"][0]["position"]
        f0 = f_err(b0)
        b1 = b0 + (-6 if f0 < 0 else 6)
        for _ in range(8):
            f1 = f_err(b1)
            if abs(f1) < 2 or f1 == f0:
                break
            b0, f0, b1 = b1, f1, b1 - f1 * (b1 - b0) / (f1 - f0)
        vp = b1
    g, pre = with_stretch(g0, p0, s, vp)
    g["length"] = round(g["length"], 2)
    g["bore"]["points"] = [[round(t, 2), d] for t, d in g["bore"]["points"]]
    g["vents"][0]["position"] = round(vp, 2)
    pre["hole_pos"] = [round(x, 2) for x in pre["hole_pos"]]
    g["tuning_limits"]["last_hole_max"] = round(vp - 13, 1)
    g["_note"] += f" Stretch x{s:.4f}."
    (out_dir / "geometry.json").write_text(json.dumps(g, indent=2, ensure_ascii=False) + "\n")
    print(f"stretch {s:.4f}: length {g['length']:.1f} mm, vents at {vp:.1f} mm", flush=True)

    # 2. holes, fork, hole 7
    import importlib
    importlib.reload(gc)
    importlib.reload(cm)
    importlib.reload(ch)
    g = gc.load_geometry()
    P_OUT = ch.ROOT / "tune/presets/cornemuse_g.json"
    fork = next(r for r in g["chart"] if r.get("fork"))
    tonic = next(r for r in g["chart"] if r["note"] == "G")

    def run_tuner(p):
        tmp = ch.ROOT / "build/g_start.json"
        tmp.parent.mkdir(exist_ok=True)
        tmp.write_text(json.dumps(p))
        ch.START = tmp
        with contextlib.redirect_stdout(io.StringIO()):
            ch.main()
        return json.loads(P_OUT.read_text())

    def fork_err(p):
        sub = copy.deepcopy(g); sub["chart"] = [tonic, fork]
        f = cm.pitches(sub, p, p["playing_breath"]); return cents(f[1], f[0]) - 996

    def g_abs(p):
        sub = copy.deepcopy(g); sub["chart"] = [tonic]
        return cents(cm.pitches(sub, p, p["playing_breath"])[0], G4)

    for it in range(3):
        pre = run_tuner(pre)
        d0, e0 = pre["hole_dia"][1], fork_err(pre)
        d1 = d0 * (0.92 if e0 > 0 else 1.08)
        for _ in range(4):
            pre["hole_dia"][1] = round(d1, 3); pre = run_tuner(pre); e1 = fork_err(pre)
            if abs(e1) < 3 or e1 == e0:
                break
            d0, e0, d1 = d1, e1, max(1.5, d1 - e1 * (d1 - d0) / (e1 - e0))
        h0, c0 = pre["hole_dia"][7], g_abs(pre)
        h1 = h0 * (0.95 if c0 > 0 else 1.05)
        for _ in range(5):
            pre["hole_dia"][7] = round(h1, 3); c1 = g_abs(pre)
            if abs(c1) < 1 or c1 == c0:
                break
            h0, c0, h1 = h1, c1, h1 - c1 * (h1 - h0) / (c1 - c0)
        print(f"iter {it}: hole1 {pre['hole_dia'][1]:.2f} mm, fork {fork_err(pre):+.1f} c, G {g_abs(pre):+.1f} c, hole7 {pre['hole_dia'][7]:.2f}", flush=True)
    pre = run_tuner(pre)
    pre["_note"] = ("Cornemuse in modern G, fitted: tonic G4 at A440 (hole 7), just intervals from G, fork xoxxoooo at 16:9 "
                    "via hole 1's size (fixed_dia).")
    P_OUT.write_text(json.dumps(pre, indent=2) + "\n")
    print("final: fork", round(fork_err(pre), 1), "G", round(g_abs(pre), 1),
          json.dumps({k: pre[k] for k in ("hole_dia", "hole_pos", "vent_dia")}))


if __name__ == "__main__":
    main()
