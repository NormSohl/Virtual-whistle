import sys, numpy as np
import tune.grand_cornemuse as gc, render.cornemuse as cm
from analysis.pitch import cents, pitch_track
g,p=gc.load_geometry(),cm.load_preset(); n=cm.n_holes(g)
ob={r["note"]:r for r in g["overblown"]}
for nm in ob:
    r=ob[nm]; o=gc.openness(g,r["pattern"]); o[0]=max(o[0],r.get("thumb",0)); b=0.85
    rows=[[0]+o+[0.0],[.05]+o+[max(cm.SQUEEZE,b)],[.15]+o+[max(cm.SQUEEZE,b)],[.25]+o+[b],[1.5]+o+[b]]
    x,sr=cm.render(cm.config(g,p,output=0),rows,n)
    tgt=261.6256*2**(r["just_cents"]/1200)
    pt=pitch_track(x,sr,fmin=100,fmax=2500,frame_s=0.04)
    fr=np.array(pt.freqs); c=[cents(f,tgt) if f==f and f>0 else np.nan for f in fr]
    mid=x[int(.5*sr):int(1.4*sr)]; 
    F=np.abs(np.fft.rfft(mid*np.hanning(len(mid)))); fq=np.fft.rfftfreq(len(mid),1/sr)
    f0=np.nanmedian(fr[len(fr)//3:]); h=[F[np.abs(fq-k*f0)<f0*0.04].max() for k in range(1,9)]
    sub=F[np.abs(fq-f0/2)<f0*0.04].max(); tot=np.sum(F**2); harm=sum(F[np.abs(fq-k*f0)<f0*0.03].__pow__(2).sum() for k in range(1,30))
    env=np.abs(mid).reshape(-1,int(sr*0.01))[:, :].max(1) if len(mid)%int(sr*0.01)==0 else None
    am=np.std(np.abs(mid[:len(mid)//480*480]).reshape(-1,480).max(1))/np.mean(np.abs(mid[:len(mid)//480*480]).reshape(-1,480).max(1))
    h=[float(v) for v in h]
    print(f"{nm} thumb {r.get('thumb',0)}: pitch c over time {[round(v) for v in c[::max(1,len(c)//12)]]}  pitch sd {np.nanstd(c[len(c)//3:]):.1f}c  "
          f"harm dB {[round(20*np.log10(v/h[0]),1) for v in h]}  subharm {20*np.log10(sub/h[0]):.1f} dB  noise {10*np.log10(max(1e-12,1-harm/tot)):.1f} dB  ampwobble {am:.3f}")
