#!/bin/zsh
# Norm 2026-12-03: one straight cone from 3.0 at the socket bottom to the reamer's middle line (7.0 mm at G size), below unchanged.
cd ~/projects/Virtual-whistle
sed -e 's/^run t35_b148.*//' -e 's/^run t40.*//' -e 's/^run t35_b10.*//' -e 's/grid2/grid3/g' -e '/^git checkout/,$d' build/grid2.sh > build/_grid3_body.sh
.venv/bin/python - <<'PY'
import json; p='data/cornemuse_g/geometry.json'; g=json.load(open(p))
g['bore']['points']=[[23.33,3.0]]+[pt for pt in g['bore']['points'] if pt[0]>=229.0]
json.dump(g,open(p,'w'),indent=2); print(g['bore']['points'])
PY
source build/_grid3_body.sh
run cone_mid_b148 3.0 0.1481
run cone_mid_b10 3.0 0.10
git checkout -q data/cornemuse_g/geometry.json tune/presets/cornemuse_g_staple.json tune/presets/cornemuse_g_staple_copy.json data/cornemuse_g_staple/geometry.json
git status --short
