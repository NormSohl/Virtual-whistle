"""Probe: a larger first open hole, moved to keep the low note in tune, vs the overblown octave.
args: variant dir, note, hole index. Prints octave cents vs just at bag 0.7-1.0 for each size."""
import os, sys, json, copy
os.environ["CORNEMUSE"], os.environ["CORNEMUSE_TEMPERAMENT"] = "cornemuse_g_staple", "just"
import tune.grand_cornemuse as gc, render.cornemuse as cm
from analysis.pitch import cents
G4 = 391.9954
vd, note, hi = sys.argv[1], sys.argv[2], int(sys.argv[3])
g = json.load(open(f"{vd}/geometry.json")); p = json.load(open(f"{vd}/cornemuse_g_staple.json"))
row = next(r for r in g["chart"] if r["note"] == note); g1 = copy.deepcopy(g); g1["chart"] = [row]
tgt = G4 * 2 ** (row["just_cents"] / 1200)
f_at = lambda pp, b: cm.pitches(g1, pp, b)[0]
d0, x0 = p["hole_dia"][hi], p["hole_pos"][hi]
for scale in (1.0, 1.25, 1.5, 1.8):
    pp = copy.deepcopy(p); pp["hole_dia"][hi] = d0 * scale
    xa, ea = x0, cents(f_at(pp, 0.47), tgt)
    xb = xa + 4.0; eb = cents(f_at(dict(pp, hole_pos=pp["hole_pos"][:hi] + [xb] + pp["hole_pos"][hi+1:]), 0.47), tgt)
    for _ in range(5):   # secant on position for the low note
        if abs(eb) < 2 or eb == ea: break
        xa, ea, xb = xb, eb, xb - eb * (xb - xa) / (eb - ea)
        pp["hole_pos"][hi] = xb; eb = cents(f_at(pp, 0.47), tgt)
    pp["hole_pos"][hi] = xb
    octs = []
    for b in (0.7, 0.8, 0.9, 1.0):
        f = f_at(pp, b); c = cents(f, 2 * tgt) if f == f else float("nan")
        octs.append("  ---" if c != c or c < -600 else f"{c:+5.0f}")
    print(f"{note} hole{hi} {pp['hole_dia'][hi]:.2f} mm at {xb:.1f} (low {eb:+.0f} c) | octave @0.7-1.0: {' '.join(octs)}", flush=True)
