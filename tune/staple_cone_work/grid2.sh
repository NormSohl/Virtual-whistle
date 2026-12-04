#!/bin/zsh
# Norm 2026-12-03: bore 3.5-4 mm at the socket bottom, narrowing to his reamer's 3.0 at 70.85, reamer below unchanged.
cd ~/projects/Virtual-whistle
REF=/private/tmp/claude-501/-Users-normansohl/b418d6f1-3724-44d3-a67a-49b936deae0a/scratchpad/ref6.json
OUT=/private/tmp/claude-501/-Users-normansohl/b418d6f1-3724-44d3-a67a-49b936deae0a/scratchpad/socket_clips
mkdir -p $OUT
run() {  # name throat blades
  echo "######## $1: throat $2 from the socket bottom, blades $3"
  git show HEAD:tune/presets/cornemuse_g_staple_copy.json | .venv/bin/python -c "
import json,sys; d=json.load(sys.stdin); r=d['staple_reed']; r.update(throat_d=$2, blades_cm3=$3)
json.dump(d,open('tune/presets/cornemuse_g_staple_copy.json','w'),indent=2)"
  PLAIN_G_HIGH=1 FIRST_HOLE_MIN=32 PYTHONPATH=. .venv/bin/python tune/cornemuse_g_staple_design.py 2>&1 | grep -v Warn | tail -1
  PYTHONPATH=. .venv/bin/python tune/staple_model_check.py $REF 2>&1 | grep -v Warn
  PYTHONPATH=. .venv/bin/python build/score.py 2>&1 | grep -v Warn
  PYTHONPATH=. .venv/bin/python - $OUT/$1.wav <<'PY' 2>&1 | grep -v Warn
import os, sys, numpy as np, wave
os.environ["CORNEMUSE"],os.environ["CORNEMUSE_TEMPERAMENT"]="cornemuse_g_staple","just"
import tune.grand_cornemuse as gc, render.cornemuse as cm
g,p=gc.load_geometry(),cm.load_preset(); n=cm.n_holes(g)
x,sr=cm.render(cm.config(g,p,output=0),cm.chart_rows(g,0.47),n)
x=x/np.max(np.abs(x))*0.8; w=wave.open(sys.argv[1],'wb'); w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr)
w.writeframes((x*32767).astype('<i2').tobytes()); w.close(); print("wrote", sys.argv[1], "notes:", " ".join(r["note"] for r in g["chart"]))
PY
  mkdir -p build/grid2/$1 && cp tune/presets/cornemuse_g_staple.json tune/presets/cornemuse_g_staple_copy.json data/cornemuse_g_staple/geometry.json build/grid2/$1/
}
run t35_b148 3.5 0.1481
run t40_b148 4.0 0.1481
run t35_b10 3.5 0.10
run t40_b10 4.0 0.10
git checkout -q tune/presets/cornemuse_g_staple.json tune/presets/cornemuse_g_staple_copy.json data/cornemuse_g_staple/geometry.json
echo "######## current model, for comparison"
PYTHONPATH=. .venv/bin/python build/score.py 2>&1 | grep -v Warn
git status --short
