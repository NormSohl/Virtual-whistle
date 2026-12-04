import copy, os, numpy as np
os.environ["CORNEMUSE"],os.environ["CORNEMUSE_TEMPERAMENT"]="cornemuse_g_staple","just"
import tune.grand_cornemuse as gc, render.cornemuse as cm
from analysis.pitch import cents
g,p=gc.load_geometry(),cm.load_preset(); n=cm.n_holes(g); names=[r["note"] for r in g["chart"]]
V=[("gentler cone as is",{},{}),("opening 0.15",{"reed_opening_mm":0.15},{}),("opening 0.25",{"reed_opening_mm":0.25},{}),
   ("reed res 5000",{"reed_freq_hz":5000},{}),("reed res 9000",{"reed_freq_hz":9000},{}),("reed Q 6",{"reed_q":6},{}),("reed Q 20",{"reed_q":20},{}),
   ("width 2.8",{"reed_width_mm":2.8},{}),("width 4.0",{"reed_width_mm":4.0},{}),
   ("blades 0.10 cm3",{},{"blades_cm3":0.10}),("blades 0.22 cm3",{},{"blades_cm3":0.22})]
def spec(x,sr,f0,k):
    s=x[int((k+.5)*sr):int((k+.95)*sr)]; w=np.hanning(len(s)); X=np.abs(np.fft.rfft(s*w)); fr=np.fft.rfftfreq(len(s),1/sr)
    return [X[np.abs(fr-m*f0)<0.03*m*f0].max() for m in (1,2)]
print("variant              | F reed h2-h1 dB | F at bag 0.56 c | levels vs G: F D E F' G'")
for lab,rd,sd in V:
    q=copy.deepcopy(p); q["reed"]=dict(p["reed"],**rd); q["staple_reed"]=dict(p["staple_reed"],**sd)
    f=dict(zip(names,cm.pitches(g,q,0.47))); fh=dict(zip(names,cm.pitches(g,q,0.56)))
    x1,sr=cm.render(cm.config(g,q,output=1),cm.chart_rows(g,0.47),n); x0,_=cm.render(cm.config(g,q,output=0),cm.chart_rows(g,0.47),n)
    h=spec(x1,sr,f["F"],names.index("F"))
    lv=[20*np.log10(np.sqrt(np.mean(x0[int((k+.5)*sr):int((k+.95)*sr)]**2))+1e-12) for k in range(len(names))]; G=lv[names.index("G")]
    print(f"{lab:20s} | {20*np.log10(h[1]/h[0]):+5.0f}           | {cents(fh['F'],f['F']):+6.0f}          | "+" ".join(f"{nm} {lv[names.index(nm)]-G:+.0f}" for nm in ("F","D","E","F'","G'")),flush=True)
