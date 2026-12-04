"""Sweep reed blades / throat / cone end on the staple model, retune each, score overblowing. Restores the files."""
import json, subprocess, sys, os
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "../.."))
COPY = os.path.join(ROOT, "tune/presets/cornemuse_g_staple_copy.json")
FILES = ["tune/presets/cornemuse_g_staple.json", "tune/presets/cornemuse_g_staple_copy.json", "data/cornemuse_g_staple/geometry.json"]
base = json.load(open(COPY))
env = dict(os.environ, PYTHONPATH=ROOT)
py = os.path.join(ROOT, ".venv/bin/python")
variants = [json.loads(a) for a in sys.argv[1:]]
try:
    for v in variants:
        d = json.loads(json.dumps(base))
        d["staple_reed"].update({k: v[k] for k in ("blades_cm3", "throat_d", "round_d", "socket_d") if k in v})
        if "cone_end" in v:
            d["design"]["bore_top_points"] = [[23.33, v.get("throat_d", 3.0)], v["cone_end"]]
        if "patterns" in v:
            d["design"]["patterns"] = v["patterns"]
        if "fork_fit" in v:
            d["design"]["fork_fit"] = v["fork_fit"]
        if "fixed" in v:
            d["design"]["hole_dia_fixed"] = v["fixed"]
        if "nudge" in v:
            d["design"]["hole_pos_nudge"] = v["nudge"]
        json.dump(d, open(COPY, "w"), indent=2)
        r = subprocess.run([py, "tune/cornemuse_g_staple_design.py"], cwd=ROOT, env=env, capture_output=True, text=True)
        fin = [l for l in r.stdout.splitlines() if l.startswith("final")]
        s = subprocess.run([py, "tune/staple_octave_work/ob_score.py"], cwd=ROOT, env=env, capture_output=True, text=True)
        print(json.dumps(v), "\n   ", (fin or ["design failed: " + r.stderr[-200:]])[0][:60], "\n   ", s.stdout.strip() or s.stderr[-300:], flush=True)
        tag = "_".join(f"{k}{v[k]}" for k in sorted(v)).replace(" ", "")
        dst = os.path.join(ROOT, "build/ob", tag); os.makedirs(dst, exist_ok=True)
        for f in FILES: subprocess.run(["cp", os.path.join(ROOT, f), dst])
finally:
    subprocess.run(["git", "checkout", "-q"] + FILES, cwd=ROOT)
