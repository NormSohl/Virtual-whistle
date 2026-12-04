"""van Walstijn & Avanzini 2007 lumped reed on cornemuse_g_staple (2026-12-03), nothing retuned: stiffness rising with
the pressure across the reed past a knee (resonance up with it, mass constant), and the flow the moving blades pump.
Per variant: worst pitch drift over bag 0.42-0.56, D's level and every level vs G, reed closed %, tone gap to a
recorded 16-pouce (private JSON), and G's brightness change from bag 0.42 to 0.56 (paper: brighter as you blow
harder, gradually; mean h2-8 dB vs h1).
    PYTHONPATH=. .venv/bin/python tune/reed_lumped_test.py REF.json
"""
from __future__ import annotations
import copy, json, os, sys
import numpy as np
os.environ["CORNEMUSE"], os.environ["CORNEMUSE_TEMPERAMENT"] = "cornemuse_g_staple", "just"
import render.cornemuse as cm              # noqa: E402
import tune.grand_cornemuse as gc          # noqa: E402
from analysis.pitch import cents           # noqa: E402
from tune.staple_model_check import profile  # noqa: E402

BAGS = [0.42, 0.47, 0.50, 0.53, 0.56]
VARIANTS = [
    ("as designed", {}),
    ("paper: slope 0.83, knee 0.5", {"reed_pressure_stiffening": 0.83}),
    ("slope 0.4", {"reed_pressure_stiffening": 0.4}),
    ("slope 1.6", {"reed_pressure_stiffening": 1.6}),
    ("slope 0.83, knee 0.3", {"reed_pressure_stiffening": 0.83, "reed_pressure_knee": 0.3}),
    ("pump 10 mm2", {"reed_pump_area_mm2": 10}),
    ("pump 30 mm2", {"reed_pump_area_mm2": 30}),
    ("paper + pump 10", {"reed_pressure_stiffening": 0.83, "reed_pump_area_mm2": 10}),
    ("paper + pump 30", {"reed_pressure_stiffening": 0.83, "reed_pump_area_mm2": 30}),
]


def main():
    ref = json.load(open(sys.argv[1]))
    g, p = gc.load_geometry(), cm.load_preset(); names = [r["note"] for r in g["chart"]]
    base = None
    print("variant                     | worst drift (c)            | max shift | D  levels min..max | closed lo/hi | tone gap | G brighter 0.42->0.56")
    for label, ov in [v for v in VARIANTS if not sys.argv[2:] or v[0] in sys.argv[2:] or v[0] == "as designed"]:
        q = copy.deepcopy(p); q["reed"] = dict(p["reed"], **ov)
        f = {b: dict(zip(names, cm.pitches(g, q, b))) for b in BAGS}
        ok = lambda b, n: f[b][n] == f[b][n] and f[b]["G"] == f[b]["G"]
        iv = lambda b, n: cents(f[b][n], f[b]["G"]) if ok(b, n) else float("nan")
        if base is None:
            base = {n: iv(0.47, n) for n in names}
        drift = sorted(((max(abs(iv(b, n) - iv(0.47, n)) for b in BAGS) if all(ok(b, n) for b in BAGS) else 9999, n) for n in names), reverse=True)
        shift = max([(abs(iv(0.47, n) - base[n]), n) for n in names if ok(0.47, n)] or [(9999, "all")])
        seg = lambda a, k, sr: a[int((k + .5) * sr):int((k + .95) * sr)]
        x, sr = cm.render(cm.config(g, q, output=0), cm.chart_rows(g, 0.47), cm.n_holes(g))
        xo, _ = cm.render(cm.config(g, q, output=2), cm.chart_rows(g, 0.47), cm.n_holes(g))
        lv = [20 * np.log10(np.sqrt(np.mean(seg(x, k, sr) ** 2)) + 1e-12) for k in range(len(names))]
        lv = [v - lv[names.index("G")] for v in lv]
        cl = [np.mean(seg(xo, k, sr) < 0.03) * 100 for k in range(len(names))]
        lo = np.mean([cl[names.index(n)] for n in ("F", "G", "A", "B", "C")]); hi = np.mean([cl[names.index(n)] for n in ("D", "E", "F'", "F#", "G'")])
        gaps = [np.mean([ref["prof"][n][m - 1] - profile(seg(x, names.index(n), sr), sr, f[0.47][n])[m - 1] for m in range(2, 13) if m not in ref["flag"][n]])
                for n in ["F", "G", "A", "C", "D", "F'"] if f[0.47][n] == f[0.47][n]]
        br = []
        for b in (0.42, 0.56):
            xb, _ = cm.render(cm.config(g, q, output=0), cm.chart_rows(g, b), cm.n_holes(g))
            k = names.index("G"); br.append(np.mean(profile(seg(xb, k, sr), sr, f[b]["G"])[1:8]))
        print(f"{label:27s} | " + ", ".join(f"{n} {v:.0f}" for v, n in drift[:3]).ljust(26) + f" | {shift[0]:4.0f} {shift[1]:3s}| {lv[names.index('D')]:+3.0f} {min(lv):+3.0f}..{max(lv):+3.0f}"
              f"     | {lo:3.0f}/{hi:3.0f}      | {np.mean(gaps):+5.1f}    | {br[1] - br[0]:+5.1f} dB", flush=True)


if __name__ == "__main__":
    main()
