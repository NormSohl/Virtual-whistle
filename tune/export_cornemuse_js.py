"""Write the cornemuse data the play page uses into web/chanter-model.js, from the instrument's geometry and
preset (the same config the C++ renderer gets), then rebuild web/play.html.

    CORNEMUSE=cornemuse_c PYTHONPATH=. .venv/bin/python tune/export_cornemuse_js.py
    CORNEMUSE=cornemuse_c CORNEMUSE_TEMPERAMENT=equal PYTHONPATH=. .venv/bin/python tune/export_cornemuse_js.py
"""
from __future__ import annotations

import json
import re
import subprocess
import sys
from pathlib import Path

import numpy as np

from render import cornemuse as cm
from tune import grand_cornemuse as gc

ROOT = Path(__file__).resolve().parent.parent
JS = ROOT / "web/chanter-model.js"
NAMES = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"]
TONIC_MIDI = {"C": 60, "G": 67}
JS_NAME = {"cornemuse_c": "VW_CORNEMUSE_C", "cornemuse_g": "VW_CORNEMUSE_G", "cornemuse_c_octave": "VW_CORNEMUSE_C_OCTAVE",
           "cornemuse_g_staple": "VW_CORNEMUSE_G_STAPLE", "cornemuse_c_staple": "VW_CORNEMUSE_C_STAPLE",
           "cornemuse_c_staple_authentic": "VW_CORNEMUSE_C_STAPLE_AUTHENTIC"}
HI_BREATH = 0.56   # top of the page's breath range (web/chanter-model.js)
HI_BREATH_BY = {"cornemuse_c_octave": 0.95, "cornemuse_g_staple": 0.95, "cornemuse_c_staple": 0.95,
                "cornemuse_c_staple_authentic": 0.95}   # the overblown pipe's pad reaches its second register


def data(g: dict, pre: dict) -> dict:
    cfg = cm.config(g, pre)
    n = cfg["prof_n"]
    nh = cfg["num_holes"]
    tonic = TONIC_MIDI[g["tonic"]]
    chart = []
    for r in g["chart"]:
        if r["note"] in pre.get("chart_skip", []):   # a note this preset does not name (it would sound out of tune)
            continue
        p = r["pattern"]
        name = NAMES[(tonic + r["semitones"]) % 12] + str((tonic + r["semitones"]) // 12 - 1)
        chart.append([name, p[0] + "".join("1" if c == "x" else "0" for c in p[1:])])
    # raw output peak over the chart at the top of the breath range (C++ engine): the page's level match
    # second-register notes (cornemuse_c_octave): the bottom-octave fingering, thumb 'h' when pinched; the
    # page shows them as keys after the chart (the bag pressure picks the register)
    for r in pre.get("overblown", g.get("overblown", [])):   # a preset may override (cornemuse_g_staple_equal: B5 unpinched)
        p = r["pattern"]
        name = NAMES[(tonic + r["semitones"]) % 12] + str((tonic + r["semitones"]) // 12 - 1)
        th = "h" if r.get("thumb", 0.0) > 0 else p[0]
        chart.append([name, th + "".join("1" if c == "x" else "0" for c in p[1:])])
    rows = cm.chart_rows(g, HI_BREATH_BY.get(gc.INSTRUMENT, HI_BREATH))
    x, _ = cm.render(cm.config(g, pre), rows, cm.n_holes(g))
    reed = {"opening": cfg.get("reed_opening_mm", 0.3) * 1e-3, "width": cfg.get("reed_width_mm", 5.0) * 1e-3,
            "stapleArea": cfg.get("staple_area_mm2", 8.0) * 1e-6}
    for k, j in (("reed_stiffness", "stiffness"), ("reed_freq_hz", "freqHz"), ("reed_q", "q"), ("recovery", "recovery")):
        if k in cfg:
            reed[j] = cfg[k]
    r6 = lambda v: round(float(v), 6)
    return {
        "profX": [r6(cfg[f"prof{i}_x"]) for i in range(1, n + 1)],
        "profD": [r6(cfg[f"prof{i}_d"]) for i in range(1, n + 1)],
        "reedVolume": r6(cfg["reed_volume_cm3"]), "maxStep": 15, "tempC": cfg["temp_c"],
        "holePos": [r6(cfg[f"hole{i}_pos"]) for i in range(1, nh + 1)],
        "holeDia": [r6(cfg[f"hole{i}_dia"]) for i in range(1, nh + 1)],
        "holeWall": [r6(cfg[f"hole{i}_wall"]) for i in range(1, nh + 1)],
        "fingerHoles": len(g["holes"]), "reed": reed, "chart": chart,
        # a preset may pin the level match (raw_peak): the chart run can hold a click at a note boundary that is
        # not in playing, which would turn the whole pipe down
        "rawPeak": r6(pre.get("raw_peak", np.max(np.abs(x)))),
    }


def main() -> None:
    name = JS_NAME[gc.INSTRUMENT] + ("" if gc.TEMPERAMENT == "just" else "_" + gc.TEMPERAMENT.upper())
    d = data(gc.load_geometry(), cm.load_preset())
    src = JS.read_text()
    head = "// ---------------------------------------------------------------- instrument data (tune/export_cornemuse_js.py)\n"
    tail = "// ---------------------------------------------------------------- end of generated data"
    i, j = src.index(head) + len(head), src.index(tail)
    block = src[i:j]
    entries = dict(re.findall(r"^const (VW_CORNEMUSE_\w+) = (.*);$", block, re.M))
    entries[name] = json.dumps(d)
    def src_note(k):
        base = next(v for v in sorted(JS_NAME.values(), key=len, reverse=True) if k.startswith(v))
        inst = next(i for i, v in JS_NAME.items() if v == base)
        return f"data/{inst}/ + tune/presets/{inst}{k[len(base):].lower()}.json"
    block = "".join(f"// {k}: {src_note(k)}\nconst {k} = {v};\n" for k, v in sorted(entries.items()))
    JS.write_text(src[:i] + block + src[j:])
    print(f"wrote {name} into {JS.relative_to(ROOT)} (raw peak {d['rawPeak']:.3g})")
    subprocess.run([sys.executable, str(ROOT / "web/build.py")], check=True)


if __name__ == "__main__":
    main()
