"""Wall friction on the 16 pouces (G) (2026-12-03): brightness vs a recorded 16-pouce (private profile JSON,
as tune/reference_compare.py), tuning moves and steadiness, per wall-loss scale. Nothing retuned.
    PYTHONPATH=. .venv/bin/python tune/wall_loss_sweep.py REF.json [scales...]
"""
from __future__ import annotations
import json, os, sys
import numpy as np
os.environ.setdefault("CORNEMUSE", "cornemuse_g")
os.environ.setdefault("CORNEMUSE_TEMPERAMENT", "just")
import render.cornemuse as cm          # noqa: E402
import tune.grand_cornemuse as gc      # noqa: E402
from tune.chanter_timbre import profile  # noqa: E402

NOTES = ["F", "G", "A", "C", "D", "F'"]
BAGS = [0.42, 0.47, 0.56]


def run(ref, wl, base=None):
    g, pre = gc.load_geometry(), cm.load_preset(); names = [r["note"] for r in g["chart"]]
    fs, prof = {}, {}
    for b in BAGS:
        x, sr = cm.render(cm.config(g, pre, output=0, wall_loss=wl), cm.chart_rows(g, b), cm.n_holes(g))
        f = cm.measure(x, sr, len(names)); fs[b] = dict(zip(names, f))
        if b == 0.47:
            prof = {n: profile(x[int((k*cm.HOLD+0.5)*sr):int((k*cm.HOLD+0.95)*sr)], sr, f[k])
                    for k, n in enumerate(names) if f[k] == f[k]}
    d = [ref["prof"][n][m-1] - prof[n][m-1] for n in NOTES for m in range(2, 13) if m not in ref["flag"][n] and n in prof]
    per = {n: np.mean([ref["prof"][n][m-1] - prof[n][m-1] for m in range(2, 13) if m not in ref["flag"][n]]) for n in NOTES if n in prof}
    f47 = fs[0.47]
    spread = {n: 1200*np.log2(max(fs[b][n] for b in BAGS)/min(fs[b][n] for b in BAGS)) for n in names if all(fs[b][n] == fs[b][n] for b in BAGS)}
    missing = [n for n in names if any(fs[b][n] != fs[b][n] for b in BAGS)]
    return f47, np.mean(d), per, spread, missing


if __name__ == "__main__":
    ref = json.load(open(sys.argv[1]))
    scales = [float(v) for v in sys.argv[2:]] or [1.0, 0.7, 0.5, 0.3, 0.0]
    base = None
    print("wall  gap h2-12 (rec-model dB): all | F G A C D F'  | tonic c  worst interval move c | max pitch spread over bag 0.42-0.56 c (note) | silent/unstable")
    for wl in scales:
        f, gap, per, spread, missing = run(ref, wl)
        base = base or f
        ton = 1200*np.log2(f["G"]/base["G"])
        mv = {n: 1200*np.log2(f[n]/base[n]) - ton for n in f if n != "G" and f[n] == f[n] and base[n] == base[n]}
        wn = max(mv, key=lambda n: abs(mv[n]))
        sn = max(spread, key=spread.get)
        print(f"{wl:4.2f}  {gap:+5.1f} | " + " ".join(f"{per[n]:+4.0f}" for n in NOTES) +
              f" | {ton:+6.1f}  {mv[wn]:+6.1f} ({wn}) | {spread[sn]:5.1f} ({sn}) | {missing or '-'}", flush=True)
