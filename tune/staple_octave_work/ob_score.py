"""Score the current cornemuse_g_staple files for overblowing (Norm 2026-12-03: up to x xxx oooo overblown).
Prints: first register at 0.47 (worst cents), B/C/A octave flips inside the page range, and for A, B, C the
second-register pitch vs the just octave at bag 0.6-1.0 (--- = still first register)."""
import os, sys
os.environ["CORNEMUSE"], os.environ["CORNEMUSE_TEMPERAMENT"] = "cornemuse_g_staple", "just"
import tune.grand_cornemuse as gc, render.cornemuse as cm
from analysis.pitch import cents
G4 = 391.9954
g, p = gc.load_geometry(), cm.load_preset(); names = [r["note"] for r in g["chart"]]
just = {r["note"]: r["just_cents"] for r in g["chart"]}
tgt = lambda n, reg: G4 * 2 ** ((just[n] + 1200 * reg) / 1200)
lo = {b: cm.pitches(g, p, b) for b in (0.42, 0.47, 0.56)}
first = max((abs(cents(lo[0.47][k], tgt(n, 0))), n) for k, n in enumerate(names) if lo[0.47][k] == lo[0.47][k])
flips = [f"{n}@{b}" for b in (0.42, 0.47, 0.56) for k, n in enumerate(names) if lo[b][k] == lo[b][k] and cents(lo[b][k], tgt(n, 0)) > 600]
out = []
for b in (0.6, 0.65, 0.7, 0.8, 0.9, 1.0):
    f = cm.pitches(g, p, b); row = []
    for n in ("A", "B", "C"):
        k = names.index(n); c = cents(f[k], tgt(n, 1)) if f[k] == f[k] else float("nan")
        row.append("  ---" if c != c or c < -600 else f"{c:+5.0f}")
    out.append(f"{b:.2f}:" + "".join(row))
print(f"first reg worst {first[0]:.0f} c ({first[1]}) | flips in 0.42-0.56: {' '.join(flips) or 'none'} | octave A B C vs just: " + " | ".join(out), flush=True)
