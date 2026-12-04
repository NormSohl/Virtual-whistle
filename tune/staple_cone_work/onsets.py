import os, sys, numpy as np
os.environ["CORNEMUSE"],os.environ["CORNEMUSE_TEMPERAMENT"]="cornemuse_g_staple","just"
import tune.grand_cornemuse as gc, render.cornemuse as cm
from analysis.pitch import pitch_track
g,p=gc.load_geometry(),cm.load_preset(); cfg=cm.config(g,p,output=0); n=cm.n_holes(g)
print("note | first pitch ms | settled (+-20 c) ms | onset excursion c | steady h2..h6 vs h1 dB | last-0.3s pitch wobble c")
for r in g["chart"]:
    o=gc.openness(g,r["pattern"])
    rows=[[0]+o+[0.0],[0.05]+o+[max(cm.SQUEEZE,0.47)],[0.15]+o+[max(cm.SQUEEZE,0.47)],[0.25]+o+[0.47],[1.2]+o+[0.47]]
    x,sr=cm.render(cfg,rows,n); s=x[int(0.05*sr):]
    tr=pitch_track(s,sr,fmin=150,fmax=2500); f=tr.freqs; t=np.linspace(0,len(s)/sr,len(f))
    ok=~np.isnan(f); fs=np.median(f[ok][-len(f[ok])//3:]); c=1200*np.log2(f/fs)
    first=t[ok][0]
    idx=[i for i in range(len(c)) if ok[i]]
    settle=next((t[i] for i in idx if np.all(np.abs(c[i:][ok[i:]])<20)), np.nan)
    exc=np.nanmax(np.abs(c[(t<settle)&ok])) if np.any((t<settle)&ok) else 0
    w=np.hanning(8192); X=np.abs(np.fft.rfft(s[-8192:]*w)); fr=np.fft.rfftfreq(8192,1/sr)
    hm=[X[np.abs(fr-m*fs)<0.03*m*fs].max() for m in range(1,7)]
    wob=np.nanstd(c[t>t[-1]-0.3])
    print(f"{r['note']:3s} | {first*1000:5.0f} | {settle*1000:5.0f} | {exc:5.0f} | "+" ".join(f"{20*np.log10(h/hm[0]):+4.0f}" for h in hm[1:])+f" | {wob:4.1f}")
