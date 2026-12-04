"""cornemuse_g_staple with the blades as a tube (Norm 2026-12-03): for each blade length / leftover volume,
run tune/cornemuse_g_staple_design.py from the copy preset, then tune/staple_model_check.py, and keep each
result in build/blade_variants/<name>/ (preset + geometry + check output). The model's own files end up as the
last variant run; pick one and copy it back (or rerun the design with it).
    PYTHONPATH=. .venv/bin/python tune/blade_tube_variants.py REF.json
"""
from __future__ import annotations
import json, shutil, subprocess, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
COPY = ROOT / "tune/presets/cornemuse_g_staple_copy.json"
K = 2 / 3
VARIANTS = [  # blade length (C size mm), tip area as a fraction of the staple's flat end, leftover volume (this pipe, cm3)
    (12, 1.0, 0.04), (18, 1.0, 0.04), (18, 1.0, 0.02), (25, 1.0, 0.04), (18, 0.6, 0.04),
]


def main():
    ref = sys.argv[1]
    orig = COPY.read_text()
    env = {"PYTHONPATH": ".", "PATH": "/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin"}
    try:
        for L, tipf, lump in VARIANTS:
            name = f"blades{L}_tip{tipf}_v{lump}"
            p = json.loads(orig); r = p["staple_reed"]
            r.update(blades_len=round(L * K, 3), blades_tip_area=round(r["flat_area"] * tipf, 3), blades_cm3=lump)
            COPY.write_text(json.dumps(p, indent=2) + "\n")
            out = ROOT / "build/blade_variants" / name; out.mkdir(parents=True, exist_ok=True)
            d = subprocess.run([".venv/bin/python", "tune/cornemuse_g_staple_design.py"], cwd=ROOT, env=env, capture_output=True, text=True)
            c = subprocess.run([".venv/bin/python", "tune/staple_model_check.py", ref], cwd=ROOT, env=env, capture_output=True, text=True) if d.returncode == 0 else d
            (out / "log.txt").write_text(d.stdout[-600:] + d.stderr[-1500:] + "\n" + (c.stdout if c is not d else ""))
            for f in ("tune/presets/cornemuse_g_staple.json", "data/cornemuse_g_staple/geometry.json"):
                shutil.copy(ROOT / f, out / Path(f).name)
            print(f"===== {name}\n" + (out / "log.txt").read_text(), flush=True)
    finally:
        COPY.write_text(orig)


if __name__ == "__main__":
    main()
