"""Reed stiffening (Norm 2026-12-03: a reed is thin at the tip, stiff at the root, so it stiffens as it closes) on
cornemuse_g_staple, nothing retuned. Per amount: pitch drift over bag 0.42-0.56 on C, D, E, G' (relative to G),
interval shift at 0.47 vs uniform, level vs G, reed closed %, tone gap to a recorded 16-pouce (private JSON).
    PYTHONPATH=. .venv/bin/python tune/reed_stiffening_test.py REF.json [amounts...]
First run (0, 0.5): at 0.5 the reed never closes at bag 0.47 and the tone is nearly a sine.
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
WATCH = ["C", "D", "E", "G'"]


def main():
    ref = json.load(open(sys.argv[1]))
    g, p = gc.load_geometry(), cm.load_preset(); names = [r["note"] for r in g["chart"]]
    base = None
    for s in [float(v) for v in sys.argv[2:]] or (0.0, 0.1, 0.2, 0.3):
        q = copy.deepcopy(p); q["reed"] = dict(p["reed"], reed_stiffening=s)
        f = {b: dict(zip(names, cm.pitches(g, q, b))) for b in BAGS}
        iv = lambda b, n: cents(f[b][n], f[b]["G"])
        base = base or {n: iv(0.47, n) for n in names}
        rows = cm.chart_rows(g, 0.47)
        x, sr = cm.render(cm.config(g, q, output=0), rows, cm.n_holes(g))
        xo, _ = cm.render(cm.config(g, q, output=2), rows, cm.n_holes(g))
        seg = lambda a, k: a[int((k + .5) * sr):int((k + .95) * sr)]
        lv = {n: 20 * np.log10(np.sqrt(np.mean(seg(x, k) ** 2)) + 1e-12) for k, n in enumerate(names)}
        cl = {n: np.mean(seg(xo, k) < 0.03) * 100 for k, n in enumerate(names)}
        gaps = []
        for n in ["F", "G", "A", "C", "D", "F'"]:
            k = names.index(n)
            if f[0.47][n] != f[0.47][n]:
                continue
            pm = profile(seg(x, k), sr, f[0.47][n])
            gaps.append(np.mean([ref["prof"][n][m - 1] - pm[m - 1] for m in range(2, 13) if m not in ref["flag"][n]]))
        print(f"\nstiffening {s}: tone gap F G A C D F' " + " ".join(f"{v:+.0f}" for v in gaps) + f" (mean {np.mean(gaps):+.1f} dB)")
        print("  note | interval vs uniform @0.47 | drift vs 0.47 at bag " + " ".join(map(str, BAGS)) + " | level vs G | closed %")
        for n in names:
            ok = all(f[b][n] == f[b][n] for b in BAGS)
            dr = " ".join(f"{iv(b, n) - iv(0.47, n):+5.0f}" for b in BAGS) if ok else "  (silent somewhere)"
            print(f"  {n:4s} | {iv(0.47, n) - base[n]:+6.0f} | {dr} | {lv[n] - lv['G']:+4.0f} | {cl[n]:3.0f}", flush=True)


if __name__ == "__main__":
    main()
