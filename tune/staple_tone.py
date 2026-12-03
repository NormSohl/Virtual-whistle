"""Reed staple and tone (2026-12-03): on the 16 pouces (G), a real staple in front of the bore (as
tune/cornemuse_staple.py, x 2/3) instead of the lumped reed volume. Per variant: brightness at the reed
(mean h2-8 dB vs h1), radiated gap to a recorded 16-pouce (private profile JSON), which notes leave their
register (> 300 c from the published pitch), and the pitch shifts. Nothing retuned.
    PYTHONPATH=. .venv/bin/python tune/staple_tone.py REF.json
"""
from __future__ import annotations
import json, sys
import numpy as np
import tune.cornemuse_staple as st

gc, cm = st.load("cornemuse_g", "just")
NOTES = ["F", "G", "A", "C", "D", "F'"]


def profile(seg, sr, f0, M=12):
    n = int(0.2 * sr); acc = np.zeros(M); fr = np.fft.rfftfreq(n, 1 / sr)
    for j in range(0, len(seg) - n, n // 2):
        p = np.abs(np.fft.rfft(seg[j:j + n] * np.hanning(n))) ** 2
        acc += [p[np.abs(fr - m * f0) < max(0.01 * m * f0, 8)].max() for m in range(1, M + 1)]
    return 10 * np.log10(acc / acc[0])


def main():
    ref = json.load(open(sys.argv[1]))
    g, pre = gc.load_geometry(), cm.load_preset(); names = [r["note"] for r in g["chart"]]
    rows = cm.chart_rows(g, 0.47); base = {}
    variants = [("published (lumped volume)", cm.config(g, pre))]
    for blades in (0.17, 0.25, 0.35, 0.5):
        variants.append((f"staple 30x3.2, blades {blades}", st.staple_config(gc, cm, g, pre, 2 / 3, st.reed(blades_cm3=blades))))
    for length in (40.0, 22.0):
        variants.append((f"staple {length:.0f}x3.2, blades 0.25", st.staple_config(gc, cm, g, pre, 2 / 3, st.reed(length=length, blades_cm3=0.25))))
    print("(C-pipe sizes, x 2/3 on this pipe). per note: reed brightness / radiated gap to the recording (dB)")
    print(" " * 32 + "   ".join(f"{n:^7s}" for n in NOTES) + " | mean gap | out of register")
    for label, cfg in variants:
        out = {o: cm.render(dict(cfg, output=o), rows, cm.n_holes(g)) for o in (1, 0)}
        x, sr = out[0]; f = dict(zip(names, cm.measure(x, sr, len(names))))
        if not base: base.update(f)
        xr = out[1][0]; cells, gaps = [], []
        jumped = [n for n in names if f[n] != f[n] or abs(1200 * np.log2(f[n] / base[n])) > 300]
        for n in NOTES:
            if n in jumped: cells.append("  jump  "); continue
            k = names.index(n)
            pr = profile(xr[int((k + 0.5) * sr):int((k + 0.95) * sr)], sr, f[n])
            pm = profile(x[int((k + 0.5) * sr):int((k + 0.95) * sr)], sr, f[n])
            d = np.mean([ref["prof"][n][m - 1] - pm[m - 1] for m in range(2, 13) if m not in ref["flag"][n]]); gaps.append(d)
            cells.append(f"{np.mean(pr[1:8]):+4.0f}/{d:+3.0f}")
        print(f"{label:31s} " + " ".join(cells) + f" | {np.mean(gaps) if gaps else float('nan'):+6.1f}   | {' '.join(jumped) or '-'}", flush=True)


if __name__ == "__main__":
    main()
