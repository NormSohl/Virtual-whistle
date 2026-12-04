"""Thumb pinch on the overblown A, B, C of the current cornemuse_g_staple files: octave pitch vs just
(cents; --- = not in the second register) for thumb openness 0 / 0.15 / 0.3 / 0.5 at bag 0.6-1.0."""
import os
os.environ["CORNEMUSE"], os.environ["CORNEMUSE_TEMPERAMENT"] = "cornemuse_g_staple", "just"
import tune.grand_cornemuse as gc, render.cornemuse as cm
from analysis.pitch import cents
G4 = 391.9954
g, p = gc.load_geometry(), cm.load_preset(); n = cm.n_holes(g)
rows_by = {r["note"]: r for r in g["chart"]}
combos = [(nt, th) for nt in ("A", "B", "C") for th in (0.0, 0.15, 0.3, 0.5)]
print("bag  " + " ".join(f"{nt}/{th:<4}" for nt, th in combos))
for b in (0.6, 0.7, 0.8, 0.9, 1.0):
    rows, t = [], 0.0
    for nt, th in combos:
        o = gc.openness(g, rows_by[nt]["pattern"]); o[0] = th
        st = max(cm.SQUEEZE, b)
        rows += [[t] + o + [0.0], [t + .05] + o + [st], [t + .15] + o + [st], [t + .25] + o + [b], [t + cm.HOLD - .001] + o + [b]]
        t += cm.HOLD
    x, sr = cm.render(cm.config(g, p, output=1), rows, n)
    f = cm.measure(x, sr, len(combos)); out = []
    for (nt, th), fr in zip(combos, f):
        c = cents(fr, G4 * 2 ** ((rows_by[nt]["just_cents"] + 1200) / 1200)) if fr == fr else float("nan")
        out.append("   ---" if c != c or c < -600 else f"{c:+6.0f}")
    print(f"{b:.1f} " + " ".join(f"{s:>7}" for s in out), flush=True)
