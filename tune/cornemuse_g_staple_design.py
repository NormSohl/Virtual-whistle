"""16 pouces (G) with a real reed staple (new model, 2026-12-03; the published cornemuse_g is untouched).

Starts from data/cornemuse_g + tune/presets/cornemuse_g_staple_copy.json (the published G preset plus
'staple_reed'), then the same steps as tune/cornemuse_g_design.py: stretch the bore below the throat so
hole 7 open plays G4 at A440, set the vents' height for the F sub-tonic 9:8 below, refit the holes to just
intervals from G (tune/cornemuse_holes.py), hole 1's size for the fork xoxxoooo at 16:9, hole 7's size for
an exact tonic. Writes data/cornemuse_g_staple/geometry.json and tune/presets/cornemuse_g_staple.json.

    PYTHONPATH=. .venv/bin/python tune/cornemuse_g_staple_design.py
"""
from __future__ import annotations

import contextlib
import copy
import importlib
import io
import json
import os
from pathlib import Path

MODEL = os.environ.get("STAPLE_MODEL", "cornemuse_g_staple")   # cornemuse_c_staple: the same recipe at C size (2026-12-03)
SPEC = {"cornemuse_g_staple": dict(base="cornemuse_g", tonic="G", hz=391.9954, top="G'"),
        "cornemuse_c_staple": dict(base="cornemuse_c", tonic="C", hz=261.6256, top="C'")}[MODEL]
os.environ["CORNEMUSE"], os.environ["CORNEMUSE_TEMPERAMENT"] = MODEL, "just"
ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "data" / MODEL
G4 = SPEC["hz"]   # the tonic at A440 (G4, or C4 for the C pipe)

from analysis.pitch import cents            # noqa: E402
from render import cornemuse as cm          # noqa: E402
from tune import cornemuse_holes as ch      # noqa: E402
from tune import grand_cornemuse as gc      # noqa: E402


def with_stretch(g0, p0, s, vent_pos=None):
    g, pre = copy.deepcopy(g0), copy.deepcopy(p0)
    top = gc.TOP
    st = lambda t: top + (t - top) * s
    g["bore"]["points"] = [[st(t) if t > top else t, d] for t, d in g["bore"]["points"]]
    g["length"] = st(g0["length"])
    pre["hole_pos"] = [st(x) for x in p0["hole_pos"]]
    for v, v0 in zip(g["vents"], g0["vents"]):
        v["position"] = vent_pos if vent_pos is not None else st(v0["position"])
    return g, pre


def pitch_of(g, pre, pats):
    tonic = next(r for r in g["chart"] if r["note"] == SPEC["tonic"])
    sub = copy.deepcopy(g)
    sub["chart"] = [tonic] + [{"note": p, "pattern": p, "semitones": 0, "just_cents": 0} for p in pats]
    return cm.pitches(sub, pre, pre["playing_breath"])


def secant(f, x0, x1, tol, it=8):
    e0 = f(x0)
    for _ in range(it):
        e1 = f(x1)
        if abs(e1) < tol or e1 == e0:
            break
        x0, e0, x1 = x1, e1, x1 - e1 * (x1 - x0) / (e1 - e0)
    return x1


def main() -> None:
    g0 = json.loads((ROOT / "data" / SPEC["base"] / "geometry.json").read_text())   # always from the published pipe
    g0["_note"] = ("Staple model (2026-12-03, NEW; the published cornemuse_g is untouched): data/cornemuse_g with a real "
                   "reed staple in front of the bore instead of the lumped reed volume (preset 'staple_reed', "
                   "render/cornemuse.py apply_staple_reed). Earlier note: " + g0["_note"])
    FORKS = {  # forks only where the plain fingering fails (Norm: "don't keep my fork unless necessary").
               # Norm 2026-12-03: no forked D or E ("drop my D fork, that's an error"; "drop the E fork").
    }
    p0 = json.loads((ROOT / "tune/presets" / f"{MODEL}_copy.json").read_text())
    design = p0.get("design", {})   # Norm's choices kept in the preset (2026-12-03); env vars still override
    if design.get("bore_top_points"):   # Norm 2026-12-03: one straight cone from the socket to the reamer's middle line
        cut = max(t for t, _ in design["bore_top_points"])
        g0["bore"]["points"] = design["bore_top_points"] + [pt for pt in g0["bore"]["points"] if pt[0] > cut]
        g0["_note"] += " Top bore: " + design.get("_note", str(design["bore_top_points"]))
    if design.get("bore_dia_scale"):   # Norm 2026-12-03: bores scale less than lengths; narrow the bore below the throat
        k, t0 = design["bore_dia_scale"], g0["bore"]["points"][0][0]
        g0["bore"]["points"] = [[t, round(d * k, 3) if t > t0 else d] for t, d in g0["bore"]["points"]]
        g0["_note"] += f" Bore below the throat x {k}."
    if design.get("first_hole_min") and not os.environ.get("FIRST_HOLE_MIN"):
        os.environ["FIRST_HOLE_MIN"] = str(design["first_hole_min"])
    if not (os.environ.get("PLAIN_G_HIGH") or design.get("plain_g_high")):   # Norm 2026-12-03: "G without a fork is ok" (set PLAIN_G_HIGH=1)
        FORKS[SPEC["top"]] = ("oxxooooo", "Forked G' (o xxo oooo): plain oooooooo -11 dB vs G; fork -5 dB.")
    if design.get("g_high_pattern"):   # Norm 2026-12-03: G' with the upper-hand middle finger down for balance
        FORKS[SPEC["top"]] = (design["g_high_pattern"], design.get("g_high_note", "G' with a balance finger down."))
    if design.get("overblown"):   # second-register notes (Norm 2026-12-03: up to x xxx oooo overblown), page keys
        g0["overblown"] = design["overblown"]
    for note, pat in design.get("patterns", {}).items():   # Norm 2026-12-03: balance finger on F# (x oxo oooo)
        FORKS[note] = (pat, f"{note} = {pat[0]} {pat[1:4]} {pat[4:]} (Norm, balance finger).")
    for row in g0["chart"]:
        if row["note"] in FORKS:
            row["pattern"], row["_note"] = FORKS[row["note"]]
    # 1. stretch for G4, vents for F
    s, vp = 1.0, None
    for _ in range(3):
        s = secant(lambda x: cents(pitch_of(*with_stretch(g0, p0, x, vp), [])[0], G4), s, s * 0.98, 1.0)
        def f_err(x):
            try:
                f = pitch_of(*with_stretch(g0, p0, s, x), ["xxxxxxxx"])
            except RuntimeError:          # geometry refused (vent past the end, too close to a hole)
                return float("nan")
            e = cents(f[1], f[0]) + 204
            return e if abs(e) < 300 else float("nan")    # F out of its register: not a solution
        gs, _ = with_stretch(g0, p0, s)
        lo = max(gs_h for gs_h in with_stretch(g0, p0, s)[1]["hole_pos"]) + 15.0
        hi = gs["length"] - 8.0
        xs = [lo + i * (hi - lo) / 12 for i in range(13)]
        es = [f_err(x) for x in xs]
        ok = [(x, e) for x, e in zip(xs, es) if e == e]
        if not ok:
            raise SystemExit(f"stretch {s:.4f}: F out of register at every vent height")
        vp = min(ok, key=lambda t: abs(t[1]))[0]
        pairs = [(xs[i], es[i], xs[i + 1], es[i + 1]) for i in range(12)
                 if es[i] == es[i] and es[i + 1] == es[i + 1] and es[i] * es[i + 1] < 0]
        if pairs:                             # regula falsi inside the bracket nearest the best point
            xa, ea, xb, eb = min(pairs, key=lambda q: abs((q[0] + q[2]) / 2 - vp))
            for _ in range(8):
                xm = xa - ea * (xb - xa) / (eb - ea); em = f_err(xm)
                if em != em:
                    break
                vp = xm
                if abs(em) < 2.0:
                    break
                if em * ea < 0:
                    xb, eb = xm, em
                else:
                    xa, ea = xm, em
        print(f"  stretch {s:.4f}: vents at {vp:.1f} mm (F {f_err(vp):+.1f} c)", flush=True)
    g, pre = with_stretch(g0, p0, s, vp)
    g["length"] = round(g["length"], 2)
    g["bore"]["points"] = [[round(t, 2), d] for t, d in g["bore"]["points"]]
    g["vents"][0]["position"] = round(vp, 2)
    pre["hole_pos"] = [round(x, 2) for x in pre["hole_pos"]]
    # F# (plain, hole 1) is tuned by hole 1's place (its size is held for the F' fork); the thumb starts as high
    # as allowed so hole 1 has room to move up.
    if os.environ.get("FIRST_HOLE_MIN"):   # Norm 2026-12-03: the thumb hole / hole 1 may sit closer to the reed
        g["tuning_limits"]["first_hole_min"] = float(os.environ["FIRST_HOLE_MIN"])
    pre["hole_pos"][0] = g["tuning_limits"]["first_hole_min"]
    for i, d in design.get("hole_dia_fixed", {}).items():   # a hole held at a size (moved instead): for the octaves
        pre["hole_dia"][int(i)] = d
        pre["fixed_dia"] = sorted(set(pre.get("fixed_dia", [])) | {int(i)})
    for i, dx in design.get("hole_pos_nudge", {}).items():   # start a hole lower (mm) so its neighbour has room
        pre["hole_pos"][int(i)] = round(pre["hole_pos"][int(i)] + dx, 2)
    g["tuning_limits"]["last_hole_max"] = round(vp - 13, 1)
    if design.get("dmin"):   # smallest hole the fitter may use (the thumb hole on a narrow-staple C)
        g["tuning_limits"]["dmin"] = design["dmin"]
    g["_note"] += f" Staple design: stretch x{s:.4f} below the throat, vents at {vp:.1f} mm."
    (OUT_DIR / "geometry.json").write_text(json.dumps(g, indent=2, ensure_ascii=False) + "\n")
    print(f"stretch {s:.4f}: length {g['length']:.1f} mm, vents at {vp:.1f} mm", flush=True)

    # 2. holes, fork (hole 1), tonic (hole 7)
    for mod in (gc, cm, ch):
        importlib.reload(mod)
    g = gc.load_geometry()
    fork = next(r for r in g["chart"] if r.get("fork"))
    tonic = next(r for r in g["chart"] if r["note"] == SPEC["tonic"])

    def run_tuner(p):
        tmp = ROOT / "build/g_staple_start.json"; tmp.parent.mkdir(exist_ok=True)
        tmp.write_text(json.dumps(p)); ch.START = tmp
        with contextlib.redirect_stdout(io.StringIO()):
            ch.main()
        return json.loads(gc.PRESET.read_text())

    def fork_err(p):
        sub = copy.deepcopy(g); sub["chart"] = [tonic, fork]
        f = cm.pitches(sub, p, p["playing_breath"]); return cents(f[1], f[0]) - 996

    def g_abs(p):
        sub = copy.deepcopy(g); sub["chart"] = [tonic]
        return cents(cm.pitches(sub, p, p["playing_breath"])[0], G4)

    for it in range(3):
        pre = run_tuner(pre)
        state = {"p": pre}
        def fe(d):
            q = dict(state["p"]); q["hole_dia"] = list(q["hole_dia"]); q["hole_dia"][1] = round(max(1.5, d), 3)
            state["p"] = run_tuner(q); return fork_err(state["p"])
        if design.get("fork_fit", True):   # off: hole 1 keeps its size; the F' fork is chosen afterwards
            d0 = pre["hole_dia"][1]
            d = secant(fe, d0, d0 * (0.92 if fork_err(pre) > 0 else 1.08), 3.0, 4)
            q = dict(pre); q["hole_dia"] = list(pre["hole_dia"]); q["hole_dia"][1] = round(max(1.5, d), 3)
            pre = q
        pre = run_tuner(pre)
        def he(h):
            pre["hole_dia"][7] = round(h, 3); return g_abs(pre)
        h0 = pre["hole_dia"][7]
        pre["hole_dia"][7] = round(secant(he, h0, h0 * (0.95 if g_abs(pre) > 0 else 1.05), 1.0, 5), 3)
        print(f"iter {it}: hole1 {pre['hole_dia'][1]:.2f} mm, fork {fork_err(pre):+.1f} c, G {g_abs(pre):+.1f} c, "
              f"hole7 {pre['hole_dia'][7]:.2f}", flush=True)
    pre = run_tuner(pre)
    pre["_note"] = ("16 pouces (G) with a real reed staple, fitted (tune/cornemuse_g_staple_design.py): tonic G4 at A440 "
                    "(hole 7), just intervals from G, fork xoxxoooo at 16:9 via hole 1's size (fixed_dia).")
    gc.PRESET.write_text(json.dumps(pre, indent=2) + "\n")
    print("final: fork", round(fork_err(pre), 1), "G", round(g_abs(pre), 1),
          json.dumps({k: pre[k] for k in ("hole_dia", "hole_pos", "vent_dia")}))


if __name__ == "__main__":
    main()
