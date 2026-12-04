"""Legato among the overblown notes: one attack, then finger changes at steady bag pressure (no breaks).
Prints each segment's pitch vs its target (a fall to the low octave shows as about -1200).
    CORNEMUSE=<model> PYTHONPATH=. python tune/staple_octave_work/legato.py [bag] [out.wav]"""
import sys, numpy as np, wave
import tune.grand_cornemuse as gc, render.cornemuse as cm
from analysis.pitch import cents, pitch_track
T = gc.TEMPERAMENT; g, p = gc.load_geometry(), cm.load_preset(); n = cm.n_holes(g)
HZ = {"C": 261.6256, "G": 391.9954}[g["tonic"]]; tc = lambda r: r["semitones"] * 100 if T == "equal" else r["just_cents"]
ob = {r["note"]: r for r in p.get("overblown", g.get("overblown", []))}
names = list(ob); order = [0, 1, 2, 1, 0, 2, 0, 2, 1, 0] if len(names) == 3 else list(range(len(names)))
b = float(sys.argv[1]) if len(sys.argv) > 1 else 0.85; SEG = 0.6; SL = 0.012   # finger-change slide, s
def op(r):
    o = gc.openness(g, r["pattern"]); o[0] = max(o[0], r.get("thumb", 0.0)); return o
rows, t = [], 0.0; seq = [ob[names[i]] for i in order]
o = op(seq[0]); rows += [[0.0] + o + [0.0], [.05] + o + [max(cm.SQUEEZE, b)], [.15] + o + [max(cm.SQUEEZE, b)], [.25] + o + [b]]
starts = [0.0]; t = SEG + 0.25
for r in seq[1:]:
    rows.append([t] + o + [b]); o = op(r); rows.append([t + SL] + o + [b]); starts.append(t); t += SEG
rows.append([t] + o + [b])
x, sr = cm.render(cm.config(g, p, output=1), rows, n)
out = []
for r, s0 in zip(seq, starts):
    s = x[int((s0 + (0.3 if s0 == 0 else 0.15)) * sr):int((s0 + (0.8 if s0 == 0 else SEG - 0.02)) * sr)]
    f = np.nanmedian(pitch_track(s, sr, fmin=100, fmax=2500, frame_s=0.06).freqs)
    out.append(f"{r['note']} {cents(float(f), HZ * 2 ** (tc(r) / 1200)):+.0f}")
print(f"bag {b}: " + " | ".join(out))
if len(sys.argv) > 2:
    x, sr = cm.render(cm.config(g, p, output=0), rows, n); x = x / np.max(np.abs(x)) * 0.8
    w = wave.open(sys.argv[2], 'wb'); w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr); w.writeframes((x * 32767).astype('<i2').tobytes()); w.close()
