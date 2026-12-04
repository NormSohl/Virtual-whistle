"""Low register at bag 0.42/0.47/0.56 and the overblown rows at 0.65-0.95 for any cornemuse model.
    CORNEMUSE=cornemuse_c_staple [CORNEMUSE_TEMPERAMENT=equal] PYTHONPATH=. python tune/staple_octave_work/check_model.py"""
import os
import tune.grand_cornemuse as gc, render.cornemuse as cm
from analysis.pitch import cents
T = gc.TEMPERAMENT; g, p = gc.load_geometry(), cm.load_preset(); n = cm.n_holes(g)
HZ = {"C": 261.6256, "G": 391.9954}[g["tonic"]]
tc = lambda r: r["semitones"] * 100 if T == "equal" else r["just_cents"]
names = [r["note"] for r in g["chart"]]
for b in (0.42, 0.47, 0.56):
    f = cm.pitches(g, p, b)
    print(f"low {b}: " + " ".join(f"{nm} {cents(x, HZ * 2 ** (tc(r) / 1200)):+.0f}" for nm, r, x in zip(names, g["chart"], f)), flush=True)
ob = p.get("overblown", g.get("overblown", []))
for b in (0.65, 0.75, 0.85, 0.95):
    rows, t = [], 0.0
    for r in ob:
        o = gc.openness(g, r["pattern"]); o[0] = max(o[0], r.get("thumb", 0.0)); st = max(cm.SQUEEZE, b)
        rows += [[t] + o + [0.0], [t + .05] + o + [st], [t + .15] + o + [st], [t + .25] + o + [b], [t + cm.HOLD - .001] + o + [b]]; t += cm.HOLD
    x, sr = cm.render(cm.config(g, p, output=1), rows, n); f = cm.measure(x, sr, len(ob))
    print(f"over {b}: " + " ".join(f"{r['note']} {cents(fr, HZ * 2 ** (tc(r) / 1200)):+.0f}" for r, fr in zip(ob, f)), flush=True)
