"""C staple model (x1.5 staple) with the bore below the throat narrowed by k; design, check, legato. args: k"""
import json, sys, subprocess, os
k = float(sys.argv[1]); ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "../.."))
p = f"{ROOT}/tune/presets/cornemuse_c_staple_copy.json"; d = json.load(open(p))
d["design"]["bore_dia_scale"] = k
json.dump(d, open(p, "w"), indent=2); open(p, "a").write("\n")
env = dict(os.environ, PYTHONPATH=ROOT, STAPLE_MODEL="cornemuse_c_staple", CORNEMUSE="cornemuse_c_staple")
run = lambda *a: subprocess.run([f"{ROOT}/.venv/bin/python", *a], cwd=ROOT, env=env, capture_output=True, text=True).stdout
print(f"bore x{k}:", [l for l in run("tune/cornemuse_g_staple_design.py").splitlines() if l.startswith("final")][-1][:150])
print(run("tune/staple_octave_work/check_model.py"), run("tune/staple_octave_work/legato.py", "0.85"))
