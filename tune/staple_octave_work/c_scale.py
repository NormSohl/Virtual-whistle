"""C staple model with the G staple/throat/blades scaled by k (Norm: bores scale less than lengths).
Writes the copy preset, runs the design, checks. args: k"""
import json, sys, subprocess, os
k = float(sys.argv[1]); ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "../.."))
gs = json.load(open(f"{ROOT}/tune/presets/cornemuse_g_staple_copy.json"))["staple_reed"]
p = f"{ROOT}/tune/presets/cornemuse_c_staple_copy.json"; d = json.load(open(p)); r = d["staple_reed"]
for kk in ("round_d", "socket_d", "throat_d"):
    r[kk] = round(gs[kk] * k, 3)
r["flat_area"] = round(gs["flat_area"] * k * k, 3)                 # cross-sections with the diameters
r["blades_cm3"] = float(sys.argv[2]) if len(sys.argv) > 2 else round(gs["blades_cm3"] * k * k * 1.5, 3)   # area x length, or given
r["_note"] = (f"The 16 pouces' cone-shaped staple at C size: lengths x 3/2, diameters x {k} (Norm: bores scale less than "
              f"lengths): {r['round_d']} mm where it turns round, {r['socket_d']} mm at the socket bottom, {r['throat_d']} mm throat.")
d["design"]["bore_top_points"][0][1] = r["throat_d"]
json.dump(d, open(p, "w"), indent=2); open(p, "a").write("\n")
env = dict(os.environ, PYTHONPATH=ROOT, STAPLE_MODEL="cornemuse_c_staple")
out = subprocess.run([f"{ROOT}/.venv/bin/python", "tune/cornemuse_g_staple_design.py"], cwd=ROOT, env=env, capture_output=True, text=True).stdout
print(f"k={k}", {x: r[x] for x in ("round_d", "socket_d", "throat_d", "blades_cm3", "flat_area")}); print([l for l in out.splitlines() if l.startswith("final")][-1][:160])
env["CORNEMUSE"] = "cornemuse_c_staple"
print(subprocess.run([f"{ROOT}/.venv/bin/python", "tune/staple_octave_work/check_model.py"], cwd=ROOT, env=env, capture_output=True, text=True).stdout)
