"""cornemuse_g_staple: which reed setting evens the notes out (2026-12-03)? Recordings: F-D within 2 dB of G,
E ~ -5 dB. Per variant (nothing retuned): level vs G at bag 0.47, reed closed % on E and G', register jumps at
bag 0.42 / 0.56, and the largest interval shift (c) against the model as designed.
    PYTHONPATH=. .venv/bin/python tune/staple_reed_evenness.py
"""
from __future__ import annotations
import copy, os
import numpy as np
os.environ["CORNEMUSE"], os.environ["CORNEMUSE_TEMPERAMENT"] = "cornemuse_g_staple", "just"
import render.cornemuse as cm          # noqa: E402
import tune.grand_cornemuse as gc      # noqa: E402
from analysis.pitch import cents       # noqa: E402

SHOW = ["F", "A", "B", "C", "D", "E", "F'", "F#", "G'"]


def main():
    g, p = gc.load_geometry(), cm.load_preset(); names = [r["note"] for r in g["chart"]]
    rp = p["reed"]
    V = [("as designed", {})]
    V += [(f"width x{k}", {"reed_width_mm": rp["reed_width_mm"] * k}) for k in (1.3, 1.6)]
    V += [(f"q {q}", {"reed_q": q}) for q in (6, 25)]
    V += [(f"recovery {r}", {"recovery": r}) for r in (0.5, 0.95)]
    V += [(f"stiffness x{k}", {"reed_stiffness": 55e6 * k}) for k in (0.7, 1.4)]
    base = None
    print("variant          | level vs G dB: " + " ".join(f"{n:>4s}" for n in SHOW) + " | closed E G' | jumps 0.42 / 0.56 | max interval shift")
    for label, ov in V:
        q = copy.deepcopy(p); q["reed"] = dict(rp, **ov)
        rows = cm.chart_rows(g, 0.47)
        x, sr = cm.render(cm.config(g, q, output=0), rows, cm.n_holes(g))
        xo, _ = cm.render(cm.config(g, q, output=2), rows, cm.n_holes(g))
        f = dict(zip(names, cm.pitches(g, q, 0.47)))
        seg = lambda a, k: a[int((k + .5) * sr):int((k + .95) * sr)]
        lv = {n: 20 * np.log10(np.sqrt(np.mean(seg(x, k) ** 2)) + 1e-12) for k, n in enumerate(names)}
        cl = {n: np.mean(seg(xo, names.index(n)) < 0.03) * 100 for n in ("E", "G'")}
        j = []
        for b in (0.42, 0.56):
            fb = dict(zip(names, cm.pitches(g, q, b)))
            j.append(",".join(n for n in names if fb[n] != fb[n] or f[n] != f[n] or abs(cents(fb[n], f[n])) > 300) or "-")
        base = base or f
        iv = {n: cents(f[n], f["G"]) - cents(base[n], base["G"]) for n in names if f[n] == f[n]}
        wn = max(iv, key=lambda n: abs(iv[n]))
        print(f"{label:16s} | " + " ".join(f"{lv[n] - lv['G']:+4.0f}" for n in SHOW) + f" | {cl['E']:3.0f} {cl[chr(71) + chr(39)]:3.0f} | {' / '.join(j):17s} | {iv[wn]:+.0f} ({wn})", flush=True)


if __name__ == "__main__":
    main()
