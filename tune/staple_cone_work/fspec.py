import os, numpy as np
os.environ["CORNEMUSE"],os.environ["CORNEMUSE_TEMPERAMENT"]="cornemuse_g_staple","just"
import tune.grand_cornemuse as gc, render.cornemuse as cm
g,p=gc.load_geometry(),cm.load_preset(); n=cm.n_holes(g)
fs=dict(zip([r["note"] for r in g["chart"]],cm.pitches(g,p,0.47)))
for nm in ("F","G","F'","D"):
    pat=next(r["pattern"] for r in g["chart"] if r["note"]==nm); o=gc.openness(g,pat)
    rows=[[0]+o+[0.0],[0.05]+o+[max(cm.SQUEEZE,0.47)],[0.15]+o+[max(cm.SQUEEZE,0.47)],[0.25]+o+[0.47],[1.2]+o+[0.47]]
    out=[]
    for mode in (1,0):
        x,sr=cm.render(cm.config(g,p,output=mode),rows,n); s=x[-8192:]; w=np.hanning(8192)
        X=np.abs(np.fft.rfft(s*w)); fr=np.fft.rfftfreq(8192,1/sr); f0=fs[nm]
        hm=[X[np.abs(fr-m*f0)<0.03*m*f0].max() for m in range(1,9)]
        out.append(" ".join(f"{20*np.log10(h/hm[0]):+4.0f}" for h in hm[1:]))
    print(f"{nm:3s} reed pressure h2..h8 vs h1: {out[0]}   | radiated: {out[1]}")
