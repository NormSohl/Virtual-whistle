"""Check a cornemuse model (default the new cornemuse_g_staple): per note, cents from just (from G4 = 392 Hz)
at bag 0.42 / 0.47 / 0.56 and legato at 0.47; reed closed fraction (output 2 < 0.03) at each bag; tone gap to a
recorded 16-pouce (private profile JSON, optional).
    CORNEMUSE=cornemuse_g_staple PYTHONPATH=. .venv/bin/python tune/staple_model_check.py [REF.json]
"""
from __future__ import annotations
import json, os, sys
import numpy as np
os.environ.setdefault("CORNEMUSE", "cornemuse_g_staple")
os.environ.setdefault("CORNEMUSE_TEMPERAMENT", "just")
import render.cornemuse as cm          # noqa: E402
import tune.grand_cornemuse as gc      # noqa: E402
from analysis.pitch import cents       # noqa: E402

BAGS = [0.42, 0.47, 0.56]


def profile(seg, sr, f0, M=12):   # as tune/staple_tone.py (not imported: it switches the instrument on import)
    if not f0 == f0:              # silent / unmeasured note
        return np.full(M, np.nan)
    n = int(0.2 * sr); acc = np.zeros(M); fr = np.fft.rfftfreq(n, 1 / sr)
    for j in range(0, len(seg) - n, n // 2):
        q = np.abs(np.fft.rfft(seg[j:j + n] * np.hanning(n))) ** 2
        acc += [q[np.abs(fr - m * f0) < max(0.01 * m * f0, 8)].max() for m in range(1, M + 1)]
    return 10 * np.log10(acc / acc[0])


def main():
    g, p = gc.load_geometry(), cm.load_preset(); names = [r["note"] for r in g["chart"]]
    G4 = 391.9954; rows = {b: cm.chart_rows(g, b) for b in BAGS}
    f = {b: cm.pitches(g, p, b) for b in BAGS}; leg = cm.pitches(g, p, 0.47, legato=True)
    xr, srr = cm.render(cm.config(g, p, output=0), rows[0.47], cm.n_holes(g))
    lv = [20 * np.log10(np.sqrt(np.mean(xr[int((k + .5) * srr):int((k + .95) * srr)] ** 2)) + 1e-12) for k in range(len(names))]
    lv = [v - lv[names.index(g["tonic"])] for v in lv]
    closed = {}
    for b in BAGS:
        xo, sr = cm.render(cm.config(g, p, output=2), rows[b], cm.n_holes(g))
        closed[b] = [np.mean(xo[int((k + 0.5) * sr):int((k + 0.95) * sr)] < 0.03) * 100 for k in range(len(names))]
    print(f"{os.environ['CORNEMUSE']}: cents from just (G4 392) | legato 0.47 | reed closed % of cycle")
    print("note  " + "  ".join(f"{b:5.2f}" for b in BAGS) + "  legato |  " + "  ".join(f"{b:4.2f}" for b in BAGS) + " | level vs tonic dB (0.47)")
    for k, r in enumerate(g["chart"]):
        t = G4 * 2 ** (r["just_cents"] / 1200)
        c = lambda v: f"{cents(v, t):+6.0f}" if v == v else "   ---"
        print(f"{r['note']:4s} " + " ".join(c(f[b][k]) for b in BAGS) + f"  {c(leg[k])} | " + " ".join(f"{closed[b][k]:5.0f}" for b in BAGS) + f" | {lv[k]:+5.0f}")
    if len(sys.argv) > 1:
        ref = json.load(open(sys.argv[1]))
        x, sr = cm.render(cm.config(g, p, output=0), rows[0.47], cm.n_holes(g)); fr = dict(zip(names, f[0.47]))
        gaps = {}
        for n in ["F", "G", "A", "C", "D", "F'"]:
            k = names.index(n); pm = profile(x[int((k + 0.5) * sr):int((k + 0.95) * sr)], sr, fr[n])
            gaps[n] = np.mean([ref["prof"][n][m - 1] - pm[m - 1] for m in range(2, 13) if m not in ref["flag"][n]])
        print("tone gap to the recording, h2-12 rec-model dB: " + " ".join(f"{n} {v:+.0f}" for n, v in gaps.items())
              + f" | mean {np.mean(list(gaps.values())):+.1f}")


if __name__ == "__main__":
    main()
