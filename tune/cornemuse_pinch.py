"""Overblown notes with the thumb hole partly open (pinched): cents above C4 per (thumb openness, breath).

    CORNEMUSE=cornemuse_c_octave PYTHONPATH=. .venv/bin/python tune/cornemuse_pinch.py cornemuse_c_octave
"""
import json, sys, numpy as np
from concurrent.futures import ThreadPoolExecutor
from render import cornemuse as cm
from tune import grand_cornemuse as gc
from analysis.pitch import pitch_track, cents
C4 = 261.6256
g = gc.load_geometry(); pre = json.load(open(f"tune/presets/{sys.argv[1]}.json"))
NOTES = {"D''": ("xxxxxxoo", 1404), "E''": ("xxxxxooo", 1586), "F''": ("xxxxoooo", 1698)}
THUMB = [0.0, 0.15, 0.3, 0.5]; BREATHS = [0.56, 0.65, 0.75, 0.85]
def play(pattern, th, b):
    o = gc.openness(g, pattern); o[0] = th
    start = max(cm.SQUEEZE, b)
    rows = [[0]+o+[0], [0.05]+o+[start], [0.15]+o+[start], [0.25]+o+[b], [0.999]+o+[b]]
    x, sr = cm.render(cm.config(g, pre, None, output=1), rows, cm.n_holes(g))
    s = x[int(.5*sr):int(.95*sr)]; f = pitch_track(s, sr, fmin=60, fmax=4000, frame_s=0.06).freqs
    return cents(np.nanmedian(f), C4) if np.any(~np.isnan(f)) and np.std(s) > 1 else np.nan
for n, (pat, tgt) in NOTES.items():
    jobs = [(th, b) for th in THUMB for b in BREATHS]
    with ThreadPoolExecutor(8) as ex:
        res = list(ex.map(lambda tb: play(pat, *tb), jobs))
    print(f"{n} (target {tgt}) rows = thumb openness, cols = breath {BREATHS}")
    for i, th in enumerate(THUMB):
        print(f"  {th:4.2f}  " + "  ".join(f"{v:5.0f}" if np.isfinite(v) else "   --" for v in res[i*len(BREATHS):(i+1)*len(BREATHS)]))
