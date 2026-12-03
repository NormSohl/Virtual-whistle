import os, numpy as np
os.environ["CORNEMUSE"],os.environ["CORNEMUSE_TEMPERAMENT"]="cornemuse_g_staple","just"
import tune.grand_cornemuse as gc, render.cornemuse as cm
g,p=gc.load_geometry(),cm.load_preset(); n=cm.n_holes(g); names=[r["note"] for r in g["chart"]]
f=cm.pitches(g,p,0.47)
x,sr=cm.render(cm.config(g,p,output=0),cm.chart_rows(g,0.47),n)
seg=lambda k: x[int((k+.5)*sr):int((k+.95)*sr)]
def nh(s,f0):
    w=np.hanning(len(s)); X=np.abs(np.fft.rfft(s*w))**2; fr=np.fft.rfftfreq(len(s),1/sr); mask=np.zeros_like(fr,bool)
    for k in range(1,40): mask|=np.abs(fr-k*f0)<0.02*k*f0
    return 10*np.log10(X[(~mask)&(fr>100)&(fr<10000)].sum()/X[mask].sum())
print("roughness (non-harmonic dB, < -30 clean): "+" ".join(f"{nm} {nh(seg(k),f[k]) if f[k]==f[k] else 99:+.0f}" for k,nm in enumerate(names)))
