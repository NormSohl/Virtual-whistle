import os, copy, numpy as np
os.environ["CORNEMUSE"],os.environ["CORNEMUSE_TEMPERAMENT"]="cornemuse_g_staple","just"
import tune.grand_cornemuse as gc, render.cornemuse as cm
from analysis.pitch import cents
g,p=gc.load_geometry(),cm.load_preset(); n=cm.n_holes(g)
T={"E":(884,["xxoooooo","xxoxoooo","xxooxooo","xxoooxoo","xxooooxo"]),
   "F'":(996,["xoxxoooo","xoxxxooo","xoxxoxoo","xoxoxooo","xooxoooo","xoxxxxoo"]),
   "G'":(1200,["oxxooooo","oooooooo","oxoooooo","ooxooooo","oxxxoooo","oxxoxooo"])}
pats=[pt for _,(c,ps) in T.items() for pt in ps]
sub=copy.deepcopy(g); tonic=next(r for r in g["chart"] if r["note"]=="G")
sub["chart"]=[tonic]+[{"note":pt,"pattern":pt,"semitones":0,"just_cents":0} for pt in pats]
f=cm.pitches(sub,p,0.47); fl=cm.pitches(sub,p,0.42); fh=cm.pitches(sub,p,0.56)
x,sr=cm.render(cm.config(sub,p,output=0),cm.chart_rows(sub,0.47),n)
seg=lambda k: x[int((k+.5)*sr):int((k+.95)*sr)]
lv=[20*np.log10(np.sqrt(np.mean(seg(k)**2))+1e-12) for k in range(len(pats)+1)]
def nh(s,f0):
    w=np.hanning(len(s)); X=np.abs(np.fft.rfft(s*w))**2; fr=np.fft.rfftfreq(len(s),1/sr); mask=np.zeros_like(fr,bool)
    for k in range(1,40): mask|=np.abs(fr-k*f0)<0.02*k*f0
    return 10*np.log10(X[(~mask)&(fr>100)&(fr<10000)].sum()/X[mask].sum())
k=1
print("note pattern   | c from just @0.47 | drift 0.42/0.56 | level vs G | non-harmonic dB")
for nm,(c,ps) in T.items():
    for pt in ps:
        e=cents(f[k],f[0])-c
        print(f"{nm:3s} {pt} | {e:+6.0f} | {cents(fl[k],f[k]) if fl[k]==fl[k] else float('nan'):+5.0f} / {cents(fh[k],f[k]) if fh[k]==fh[k] else float('nan'):+5.0f} | {lv[k]-lv[0]:+4.0f} | {nh(seg(k),f[k]) if f[k]==f[k] else float('nan'):+4.0f}",flush=True)
        k+=1
