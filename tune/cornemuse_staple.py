"""Experiment: a real reed staple in place of the lumped reed volume, on copies of the published cornemuses.

Norm (2026-12-02), from experience and his sketch of a low-pitch Irish reed (Egan chanter): a straight
copper staple, 1/8" (3.2 mm) inside, about 30 mm long, flattened at the reed end, its bottom 1/2" (13 mm)
deep in the socket; blades about 25 mm. The published models instead start the bore at a 35 mm socket and
stand in for reed + staple with one lumped volume (fitted: 0.8 cm3 on the C pipes, 0.48 on the overblown).

Here (C pipes; the G pipe takes everything x 2/3, its scale):
  - staple top 17 mm above the chanter top; flattened end 4.7 mm2 (the 3.2 mm tube pressed to ~1.2 mm
    inside, perimeter kept), rounding out to 3.2 mm over 8 mm, then round to the socket bottom at 13 mm;
  - the throat diameter from 13 mm down to where the bore model starts (35 mm), so the bore is unchanged;
  - lumped volume = the inside of the blades only (~0.17 cm3);
  - the reed's narrowest opening (pressure recovery) = the flattened end.
Nothing published changes: this renders both versions and prints the shift per note.

    PYTHONPATH=. .venv/bin/python tune/cornemuse_staple.py [instrument ...]
"""
from __future__ import annotations

import importlib
import json
import os
import sys

import numpy as np

STAPLE = {  # C-pipe values, mm / mm2 / cm3
    "top": -17.0, "flat_area": 4.7, "round_d": 3.2, "round_from": -9.0, "socket": 13.0, "blades_cm3": 0.17,
}
PIPES = {  # instrument dir, temperament, scale of the reed against the C pipe
    "cornemuse_c": ("cornemuse_c", "just", 1.0),
    "cornemuse_c_equal": ("cornemuse_c", "equal", 1.0),
    "cornemuse_c_octave": ("cornemuse_c_octave", "just", 1.0),
    "cornemuse_g": ("cornemuse_g", "just", 2.0 / 3.0),
}


def load(instrument: str, temperament: str):
    os.environ["CORNEMUSE"], os.environ["CORNEMUSE_TEMPERAMENT"] = instrument, temperament
    import tune.grand_cornemuse as gc
    import render.cornemuse as cm
    gc = importlib.reload(gc)
    cm = importlib.reload(cm)
    return gc, cm


def reed(length: float = 30.0, d: float = 3.2, socket: float = 13.0, blades_cm3: float = 0.17,
         gap: float = 1.2, flat_len: float = 8.0) -> dict:
    """A staple of inside diameter d, `length` mm long with its bottom `socket` mm into the chanter, flattened
    at the reed end to `gap` mm inside (perimeter kept: about pi d / 2 wide), round again after flat_len mm."""
    w = np.pi * d / 2.0
    return {"top": socket - length, "flat_area": np.pi / 4.0 * w * gap, "round_d": d,
            "round_from": socket - length + flat_len, "socket": socket, "blades_cm3": blades_cm3}


def staple_config(gc, cm, g: dict, preset: dict, s: float, r: dict | None = None) -> dict:
    """The renderer's config with the staple r (default STAPLE) in front of the bore (lengths scaled by s)."""
    r = r or STAPLE
    cfg = cm.config(g, preset)
    top, sock = r["top"] * s, r["socket"] * s
    d_flat = 2.0 * np.sqrt(r["flat_area"] * s * s / np.pi)
    d_round = r["round_d"] * s
    throat = g["bore"]["throat_diameter"]
    prof = [(top, d_flat), (r["round_from"] * s, d_round), (sock, d_round), (sock + 4.0 * s, throat)]
    if gc.TOP > sock + 4.0 * s:
        prof.append((gc.TOP, throat))
    prof += [(t, gc.bore_diameter(t, g)) for t, _ in g["bore"]["points"] if t > gc.TOP]
    prof = [(x - top, d) for x, d in prof]
    for k in [k for k in cfg if k.startswith("prof")]:
        del cfg[k]
    cfg["prof_n"] = len(prof)
    for i, (x, d) in enumerate(prof, 1):
        cfg[f"prof{i}_x"], cfg[f"prof{i}_d"] = x, d
    for i in range(1, cm.n_holes(g) + 1):
        cfg[f"hole{i}_pos"] += gc.TOP - top          # was measured from the bore start (TOP)
    cfg["reed_volume_cm3"] = r["blades_cm3"] * s ** 3
    cfg["staple_area_mm2"] = r["flat_area"] * s * s
    return cfg


def run(name: str) -> None:
    inst, temp, s = PIPES[name]
    gc, cm = load(inst, temp)
    g, preset = gc.load_geometry(), cm.load_preset()
    breath = preset.get("playing_breath", 0.47)
    rows = cm.chart_rows(g, breath)
    base = cm.measure(*cm.render(dict(cm.config(g, preset), output=1), rows, cm.n_holes(g)), len(g["chart"]))
    new = cm.measure(*cm.render(dict(staple_config(gc, cm, g, preset, s), output=1), rows, cm.n_holes(g)), len(g["chart"]))
    tonic_i = [r["note"] for r in g["chart"]].index(g["tonic"])
    print(f"\n{name} at bag pressure {breath}: published model vs with the staple (cents)")
    print("  note  pattern    shift   interval change (from the tonic)")
    for k, row in enumerate(g["chart"]):
        sh = 1200 * np.log2(new[k] / base[k])
        iv = sh - 1200 * np.log2(new[tonic_i] / base[tonic_i])
        print(f"  {row['note']:4s}  {row['pattern']}  {sh:+6.0f}   {iv:+6.0f}")


if __name__ == "__main__":
    for n in (sys.argv[1:] or list(PIPES)):
        run(n)
