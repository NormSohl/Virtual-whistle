"""Staple model (cornemuse_g_staple): which staple / blade volume / reed opening keeps the low notes in their
register? Per variant (nothing retuned): F and G fundamental strength (mean h2-4 dB vs h1; the record has
-5 / -1), notes that jump register (> 300 c) at bag 0.42 / 0.47 / 0.56 / 0.65, worst pitch spread 0.42-0.56,
tone gap to a recorded 16-pouce (private JSON).
    PYTHONPATH=. .venv/bin/python tune/staple_reed_sweep.py REF.json
"""
from __future__ import annotations
import copy, json, math, os, sys
import numpy as np
os.environ["CORNEMUSE"], os.environ["CORNEMUSE_TEMPERAMENT"] = "cornemuse_g_staple", "just"
import render.cornemuse as cm          # noqa: E402
import tune.grand_cornemuse as gc      # noqa: E402
from tune.staple_model_check import profile  # noqa: E402

K = 2 / 3
BAGS = [0.42, 0.47, 0.56, 0.65]


def variant(p, blades=None, d=None, opening=None):
    q = copy.deepcopy(p); r = q["staple_reed"]
    if blades is not None:
        r["blades_cm3"] = round(blades * K ** 3, 4)
    if d is not None:
        w = math.pi * d / 2
        r.update(round_d=d * K, flat_area=math.pi / 4 * w * 1.2 * K * K)
    if opening is not None:
        q["reed"]["reed_opening_mm"] = opening
    return q


def main():
    ref = json.load(open(sys.argv[1]))
    g, p = gc.load_geometry(), cm.load_preset(); names = [r["note"] for r in g["chart"]]
    base = dict(zip(names, cm.pitches(g, p, 0.47)))
    V = [("tuned (blades 0.35, 3.2 mm)", {})]
    V += [(f"blades {b}", {"blades": b}) for b in (0.25, 0.5, 0.7, 1.0)]
    V += [(f"staple {d} mm", {"d": d}) for d in (2.6, 4.0)]
    V += [("staple 4.0 mm, blades 0.5", {"d": 4.0, "blades": 0.5}), ("staple 4.0 mm, blades 0.7", {"d": 4.0, "blades": 0.7})]
    V += [(f"reed opening {o} mm", {"opening": o}) for o in (0.15, 0.25)]
    print("variant (C-pipe sizes)          F h2-4  G h2-4 | jumps at bag 0.42/0.47/0.56/0.65 | spread c | tone gap F G A C D F' (mean)")
    for label, kw in V:
        q = variant(p, **kw); jumps, fs = [], {}
        for b in BAGS:
            f = dict(zip(names, cm.pitches(g, q, b))); fs[b] = f      # pitch at the reed (radiated: weak h1 fools the tracker)
            jumps.append(",".join(n for n in names if f[n] != f[n] or abs(1200 * math.log2(f[n] / base[n])) > 300) or "-")
            if b == 0.47:
                x, sr = cm.render(cm.config(g, q, output=0), cm.chart_rows(g, b), cm.n_holes(g))
                prof = {n: profile(x[int((names.index(n) + .5) * sr):int((names.index(n) + .95) * sr)], sr, f[n]) for n in names if f[n] == f[n]}
        spr = max((abs(1200 * math.log2(fs[0.42][n] / fs[0.56][n])), n) for n in names
                  if all(fs[b][n] == fs[b][n] for b in (0.42, 0.56)) and abs(1200 * math.log2(fs[0.42][n] / fs[0.56][n])) < 300)
        gaps = [np.mean([ref["prof"][n][m - 1] - prof[n][m - 1] for m in range(2, 13) if m not in ref["flag"][n]]) if n in prof else float("nan")
                for n in ["F", "G", "A", "C", "D", "F'"]]
        h = lambda n: np.mean(prof[n][1:4]) if n in prof else float("nan")
        print(f"{label:31s} {h('F'):+6.0f}  {h('G'):+6.0f} | {' / '.join(jumps):40s} | {spr[0]:4.0f} {spr[1]:3s}| "
              + " ".join(f"{v:+3.0f}" for v in gaps) + f" ({np.nanmean(gaps):+.1f})", flush=True)


if __name__ == "__main__":
    main()
