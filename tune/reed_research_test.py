"""Reed settings from the literature on cornemuse_g_staple (2026-12-03), nothing retuned:
  leak (Almeida, Vergez & Causse 2007: a double reed never seals, ~10 % of the peak flow leaks),
  curling (Avanzini & van Walstijn 2004: ~linear until late, then steep stiffening; the free part shortens, so the
  resonance rises). Per variant: worst pitch drift over bag 0.42-0.56 (vs 0.47, intervals from G), largest interval
  shift at 0.47 vs as designed, levels vs G, reed closed %, tone gap to a recorded 16-pouce (private JSON).
    PYTHONPATH=. .venv/bin/python tune/reed_research_test.py REF.json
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
CURL = {"reed_stiffening_onset": 0.7}
VARIANTS = [
    ("as designed", {}),
    ("leak 0.05", {"reed_leak": 0.05}),
    ("leak 0.10", {"reed_leak": 0.10}),
    ("curl: stiffen 1 from 70 %", dict(CURL, reed_stiffening=1.0)),
    ("curl: stiffen 2 from 70 %", dict(CURL, reed_stiffening=2.0)),
    ("curl 1 + resonance x2", dict(CURL, reed_stiffening=1.0, reed_curl_freq_rise=1.0)),
    ("curl 2 + resonance x2", dict(CURL, reed_stiffening=2.0, reed_curl_freq_rise=1.0)),
    ("leak 0.1 + curl 1 + res x2", dict(CURL, reed_leak=0.1, reed_stiffening=1.0, reed_curl_freq_rise=1.0)),
]


def main():
    ref = json.load(open(sys.argv[1]))
    g, p = gc.load_geometry(), cm.load_preset(); names = [r["note"] for r in g["chart"]]
    base = None
    print("variant                      | worst drift 0.42-0.56 (c)        | max shift | levels vs G (min..max) | closed % low/high notes | tone gap")
    for label, ov in VARIANTS:
        q = copy.deepcopy(p); q["reed"] = dict(p["reed"], **ov)
        f = {b: dict(zip(names, cm.pitches(g, q, b))) for b in BAGS}
        iv = lambda b, n: cents(f[b][n], f[b]["G"]) if f[b][n] == f[b][n] and f[b]["G"] == f[b]["G"] else float("nan")
        if base is None:
            base = {n: iv(0.47, n) for n in names}
        drift = sorted(((max(abs(iv(b, n) - iv(0.47, n)) for b in BAGS) if all(iv(b, n) == iv(b, n) for b in BAGS) else 9999, n) for n in names), reverse=True)
        shift = max(((abs(iv(0.47, n) - base[n]), n) for n in names if iv(0.47, n) == iv(0.47, n)))
        rows = cm.chart_rows(g, 0.47)
        x, sr = cm.render(cm.config(g, q, output=0), rows, cm.n_holes(g))
        xo, _ = cm.render(cm.config(g, q, output=2), rows, cm.n_holes(g))
        seg = lambda a, k: a[int((k + .5) * sr):int((k + .95) * sr)]
        lv = [20 * np.log10(np.sqrt(np.mean(seg(x, k) ** 2)) + 1e-12) for k in range(len(names))]
        lv = [v - lv[names.index("G")] for v in lv]
        cl = [np.mean(seg(xo, k) < 0.03) * 100 for k in range(len(names))]
        lo = np.mean([cl[names.index(n)] for n in ("F", "G", "A", "B", "C")]); hi = np.mean([cl[names.index(n)] for n in ("D", "E", "F'", "F#", "G'")])
        gaps = [np.mean([ref["prof"][n][m - 1] - profile(seg(x, names.index(n)), sr, f[0.47][n])[m - 1] for m in range(2, 13) if m not in ref["flag"][n]])
                for n in ["F", "G", "A", "C", "D", "F'"] if f[0.47][n] == f[0.47][n]]
        print(f"{label:28s} | " + ", ".join(f"{n} {v:.0f}" for v, n in drift[:3]).ljust(32) + f" | {shift[0]:4.0f} {shift[1]:3s}| {min(lv):+3.0f}..{max(lv):+3.0f}"
              f"             | {lo:3.0f} / {hi:3.0f}               | {np.mean(gaps):+5.1f}", flush=True)


if __name__ == "__main__":
    main()
