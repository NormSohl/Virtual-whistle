"""Harmonic balance of each overblown note (h2..h5 vs h1, dB) at bag 0.85, the audio output.
    CORNEMUSE=<model> PYTHONPATH=. python tune/staple_octave_work/ob_harm.py"""
import numpy as np, tune.grand_cornemuse as gc, render.cornemuse as cm
from analysis.pitch import cents, pitch_track
g, p = gc.load_geometry(), cm.load_preset(); n = cm.n_holes(g); HZ = {"C": 261.6256, "G": 391.9954}[g["tonic"]]
for r in p.get("overblown", g.get("overblown", [])):
    o = gc.openness(g, r["pattern"]); o[0] = max(o[0], r.get("thumb", 0.0)); b = 0.85; st = max(cm.SQUEEZE, b)
    x, sr = cm.render(cm.config(g, p, output=0), [[0] + o + [0.0], [.05] + o + [st], [.15] + o + [st], [.25] + o + [b], [1.5] + o + [b]], n)
    m = x[int(.6 * sr):int(1.4 * sr)]; f0 = float(np.nanmedian(pitch_track(m, sr, fmin=100, fmax=2500, frame_s=0.04).freqs))
    F = np.abs(np.fft.rfft(m * np.hanning(len(m)))); fq = np.fft.rfftfreq(len(m), 1 / sr)
    h = [F[np.abs(fq - k * f0) < f0 * 0.04].max() for k in range(1, 6)]
    print(f"{r['note']} {r['pattern']} thumb {r.get('thumb', 0)}: {cents(f0, HZ * 2 ** (r['just_cents'] / 1200)):+.0f} c, "
          f"h2..h5 {[round(float(20 * np.log10(v / h[0])), 1) for v in h[1:]]}")
