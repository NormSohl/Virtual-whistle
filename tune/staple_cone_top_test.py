"""Conical top for cornemuse_g_staple (2026-12-03): D is quiet because its 2nd bore resonance sits at 2.49 f (no
support for the reed's 2nd harmonic): the top ~78 mm (staple + our own straight taper from the 2.667 mm throat to
the reamer's first point, 3.0 mm at 70.85 mm) is nearly a cylinder. Norm's reamer points stay as measured; only
the throat region and the staple change. Not retuned: per variant, pitch vs as-designed (c), level vs G, reed
closed %, octave jumps, tone gap to track 6 (private JSON), D's 2nd-peak ratio.
    PYTHONPATH=. .venv/bin/python tune/staple_cone_top_test.py REF.json
"""
from __future__ import annotations
import copy, json, os, sys
import numpy as np
os.environ["CORNEMUSE"], os.environ["CORNEMUSE_TEMPERAMENT"] = "cornemuse_g_staple", "just"
import render.cornemuse as cm              # noqa: E402
import tune.grand_cornemuse as gc          # noqa: E402
import tune.staple_impedance as si         # noqa: E402
from analysis.pitch import pitch_track, cents  # noqa: E402
from tune.staple_model_check import profile    # noqa: E402

REAMER_X = 78.043   # profile coordinate of the reamer's first point (3.0 mm), kept


def variant(base, staple_tip, throat):
    """Straight cone from the staple's round start (5.333) through the socket to the reamer's 3.0 mm point."""
    c = copy.deepcopy(base)
    xs = [c[f"prof{i}_x"] for i in range(1, c["prof_n"] + 1)]
    for i, x in enumerate(xs, 1):
        if 5.0 < x < REAMER_X - 0.01:
            # piecewise: staple_tip at 5.333 -> throat at the socket (22.667) -> 3.0 at the reamer point
            if x <= 22.667:
                c[f"prof{i}_d"] = staple_tip + (throat - staple_tip) * (x - 5.333) / (22.667 - 5.333)
            else:
                c[f"prof{i}_d"] = throat + (3.0 - throat) * (x - 22.667) / (REAMER_X - 22.667)
    return c


def measure(g, cfg, ref):
    names = [r["note"] for r in g["chart"]]
    rows = cm.chart_rows(g, 0.47); n = cm.n_holes(g)
    seg = lambda a, k, sr: a[int((k + .5) * sr):int((k + .95) * sr)]
    x1, sr = cm.render(dict(cfg, output=1), rows, n)
    f = []
    for k in range(len(names)):
        tr = pitch_track(seg(x1, k, sr), sr, fmin=250, fmax=2000); v = tr.freqs[~np.isnan(tr.freqs)]
        f.append(float(np.median(v)) if len(v) else float("nan"))
    x0, _ = cm.render(dict(cfg, output=0), rows, n); x2, _ = cm.render(dict(cfg, output=2), rows, n)
    lv = [20 * np.log10(np.sqrt(np.mean(seg(x0, k, sr) ** 2)) + 1e-12) for k in range(len(names))]
    G = names.index("G"); lv = [v - lv[G] for v in lv]
    cl = [np.mean(seg(x2, k, sr) < 0.03) * 100 for k in range(len(names))]
    gaps = [np.mean([ref["prof"][nn][m - 1] - profile(seg(x0, names.index(nn), sr), sr, f[names.index(nn)])[m - 1]
                     for m in range(2, 13) if m not in ref["flag"][nn]]) for nn in ["F", "G", "A", "C", "D", "F'"]]
    return f, lv, cl, float(np.nanmean(gaps))


def main():
    ref = json.load(open(sys.argv[1]))
    g, p = gc.load_geometry(), cm.load_preset(); base = cm.config(g, p, output=0); names = [r["note"] for r in g["chart"]]
    V = [("as designed", base), ("staple 2.0 -> throat 2.667", variant(base, 2.0, 2.667)),
         ("staple 2.0 -> throat 2.4", variant(base, 2.0, 2.4)), ("staple 1.8 -> throat 2.2", variant(base, 1.8, 2.2)),
         ("staple 1.6 -> throat 2.0", variant(base, 1.6, 2.0))]
    f0 = None
    F = np.arange(300., 3500., 0.5)
    for label, cfg in V:
        f, lv, cl, gap = measure(g, cfg, ref)
        if f0 is None: f0 = f
        m = np.abs(si.zin(cfg, gc.openness(g, "xxxooooo"), F)); pk = si.peaks(F, m)
        print(f"== {label}: tone gap {gap:+.1f} dB, D 2nd peak {pk[1][0] / pk[0][0]:.2f}x")
        print("   shift c: " + " ".join(f"{n} {cents(a, b):+.0f}" for n, a, b in zip(names, f, f0)))
        print("   level:   " + " ".join(f"{n} {v:+.0f}" for n, v in zip(names, lv)))
        print("   closed%: " + " ".join(f"{n} {v:.0f}" for n, v in zip(names, cl)), flush=True)


if __name__ == "__main__":
    main()
