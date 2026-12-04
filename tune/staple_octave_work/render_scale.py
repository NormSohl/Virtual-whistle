"""Full-scale clip: the chart at bag 0.47, then each overblown note attacked at bag 0.85 after a short silence
(in the model a held low note does not jump when squeezed: it must start high). Prints the overblown pitches. args: out.wav"""
import sys, numpy as np, wave
import tune.grand_cornemuse as gc, render.cornemuse as cm
from analysis.pitch import cents
T = gc.TEMPERAMENT; g, p = gc.load_geometry(), cm.load_preset(); n = cm.n_holes(g)
HZ = {"C": 261.6256, "G": 391.9954}[g["tonic"]]; tc = lambda r: r["semitones"] * 100 if T == "equal" else r["just_cents"]
ob = p.get("overblown", g.get("overblown", []))
rows, t, marks = [], 0.0, []
def seg(o, b, dur, start=False):
    global t
    if start:
        rows.extend([[t] + o + [0.0], [t + .05] + o + [max(cm.SQUEEZE, b)], [t + .15] + o + [max(cm.SQUEEZE, b)]])
    rows.extend([[t + .25 if start else t + .03] + o + [b], [t + dur - .001] + o + [b]]); t += dur
for r in g["chart"]:
    seg(gc.openness(g, r["pattern"]), 0.47, cm.HOLD, True); seg(gc.openness(g, r["pattern"]), 0.0, 0.0 + 0.002)
for r in ob:
    o = gc.openness(g, r["pattern"]); o2 = list(o); o2[0] = max(o2[0], r.get("thumb", 0.0))
    rows.append([t] + o2 + [0.0]); t += 0.3                      # a breath's silence, then attack at the high pressure
    marks.append(t); seg(o2, 0.85, cm.HOLD, True)
x, sr = cm.render(cm.config(g, p, output=1), rows, n)
from analysis.pitch import pitch_track
for r, m in zip(ob, marks):
    s = x[int((m + .5) * sr):int((m + .95) * sr)]; f = pitch_track(s, sr, fmin=100, fmax=2000, frame_s=0.06).freqs
    print(r["note"], f"{cents(float(np.nanmedian(f)), HZ * 2 ** (tc(r) / 1200)):+.0f} c")
x, sr = cm.render(cm.config(g, p, output=0), rows, n); x = x / np.max(np.abs(x)) * 0.8
w = wave.open(sys.argv[1], 'wb'); w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr); w.writeframes((x * 32767).astype('<i2').tobytes()); w.close()
