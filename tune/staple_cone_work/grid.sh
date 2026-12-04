#!/bin/zsh
cd ~/projects/Virtual-whistle
REF=/private/tmp/claude-501/-Users-normansohl/b418d6f1-3724-44d3-a67a-49b936deae0a/scratchpad/ref6.json
run() {  # name round socket blades
  echo "######## $1: staple $2 -> $3, throat $3, blades $4"
  .venv/bin/python - "$2" "$3" "$4" <<'PY'
import json, sys
d=json.load(open('build/cone_top3/cornemuse_g_staple_copy.json')); r=d['staple_reed']
r.update(round_d=float(sys.argv[1]), socket_d=float(sys.argv[2]), throat_d=float(sys.argv[2]), blades_cm3=float(sys.argv[3]))
json.dump(d,open('tune/presets/cornemuse_g_staple_copy.json','w'),indent=2)
PY
  PLAIN_G_HIGH=1 FIRST_HOLE_MIN=32 PYTHONPATH=. .venv/bin/python tune/cornemuse_g_staple_design.py 2>&1 | grep -v Warn | tail -1
  PYTHONPATH=. .venv/bin/python tune/staple_model_check.py $REF 2>&1 | grep -v Warn
  PYTHONPATH=. .venv/bin/python build/score.py 2>&1 | grep -v Warn
  mkdir -p build/grid/$1 && cp tune/presets/cornemuse_g_staple.json tune/presets/cornemuse_g_staple_copy.json data/cornemuse_g_staple/geometry.json build/grid/$1/
}
run gentle_b10 2.1 2.45 0.10
run gentle_b12 2.1 2.45 0.12
run half_b10 2.35 2.55 0.10
run half_b12 2.35 2.55 0.12
run straight_b10 2.667 2.667 0.10
git checkout -q tune/presets/cornemuse_g_staple.json tune/presets/cornemuse_g_staple_copy.json data/cornemuse_g_staple/geometry.json
echo "######## current model, for comparison"
PYTHONPATH=. .venv/bin/python build/score.py 2>&1 | grep -v Warn
git status --short
