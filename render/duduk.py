"""A duduk (duduk step 2): geometry, fingerings and tuning targets, and a driver for the reed renderer.

Geometry from Maugeais & Dalmont, "What makes the duduk special", Acta Acustica 8:60 (2024), Fig. 1
(A duduk, maker Simon): 354 mm body, 12 mm bore, hole centres from the top of the body. Holes are
numbered top to bottom as in the paper: 1 = front 45, 2 = back thumb 57.3, 3-9 = front, 10 = lower back.
Hole sizes aren't given; effective diameters are fitted (tune/fit_duduk.py) with a 5 mm chimney, and a
hole that can't get big enough moves up a few mm from the drawing (hole_shift).

    python -m render.duduk            # pitch table for the current preset, every fingering
"""
from __future__ import annotations

import json
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np

from analysis.pitch import cents, load_audio, pitch_track

ROOT = Path(__file__).resolve().parent.parent
BIN = ROOT / "build/render_reed"
PRESET = ROOT / "tune/presets/duduk_a.json"

HOLE_POS = [45.0, 57.3, 79.2, 111.2, 143.2, 170.7, 201.2, 231.7, 260.1, 297.6]
WALL = 5.0  # (22 - 12) / 2

# Natural fingering: each step opens the next hole up from the bottom. (written name, concert Hz)
TARGETS = [
    ("G-1", 164.81), ("A", 185.00), ("B", 207.65), ("C", 220.00), ("D", 246.94), ("E", 277.18),
    ("F", 293.66), ("G", 329.63), ("A+1", 369.99), ("B+1", 415.30), ("C+1", 440.00),
]


def openness(n_open: int) -> list[float]:
    """Openness of holes 1-10 with the bottom n_open holes open."""
    return [1.0 if i >= 10 - n_open else 0.0 for i in range(10)]


def build() -> None:
    src = ROOT / "render/render_reed.cpp"
    deps = [src, ROOT / "dsp/reed.hpp", ROOT / "dsp/whistle.hpp"]
    if not BIN.exists() or BIN.stat().st_mtime < max(p.stat().st_mtime for p in deps):
        BIN.parent.mkdir(exist_ok=True)
        subprocess.run(["g++", "-std=c++17", "-O2", "-o", str(BIN), str(src)], check=True)


def default_preset() -> dict:
    return {"reed_length": 0.0, "reed_volume": 0.0, "hole_dia": [9.0] * 10, "hole_shift": [0.0] * 10}


def load_preset() -> dict:
    return json.loads(PRESET.read_text()) if PRESET.exists() else default_preset()


def config(preset: dict, **overrides) -> dict:
    cfg = {"sample_rate": 96000, "temp_c": 30.0, "bore_diameter": 12.0, "length": preset.get("length", 354.0),
           "reed_length": preset.get("reed_length", 0.0), "reed_volume": preset.get("reed_volume", 0.0),
           "num_holes": 10, "normalize": 0}
    shift = preset.get("hole_shift", [0.0] * 10)  # mm toward the foot (negative = up)
    for i, (p, s, d) in enumerate(zip(HOLE_POS, shift, preset["hole_dia"]), 1):
        cfg[f"hole{i}_pos"], cfg[f"hole{i}_dia"], cfg[f"hole{i}_wall"] = p + s, d, WALL
    cfg.update(overrides)
    return cfg


def render(cfg: dict, rows: list[list[float]]) -> tuple[np.ndarray, int]:
    """rows: [t, o1..o10, breath, open, freq]."""
    build()
    with tempfile.TemporaryDirectory() as d:
        d = Path(d)
        (d / "c.txt").write_text("".join(f"{k} = {v}\n" for k, v in cfg.items()))
        head = "t," + ",".join(f"o{i}" for i in range(1, 11)) + ",breath,open,freq\n"
        (d / "c.csv").write_text(head + "".join(",".join(f"{v:g}" for v in r) + "\n" for r in rows))
        subprocess.run([str(BIN), str(d / "c.txt"), str(d / "c.csv"), str(d / "o.wav")], check=True,
                       capture_output=True)
        return load_audio(str(d / "o.wav"))


HOLD = 1.0  # s per note; pitch measured over 0.5-0.95 s of each


def scale_rows(fingerings: list[int], breath: float = 0.5, open_: float = 1.0, freq: float = 1.0):
    rows, t = [], 0.0
    for n in fingerings:
        o = openness(n)
        rows += [[t] + o + [breath, open_, freq], [t + HOLD - 0.001] + o + [breath, open_, freq]]
        t += HOLD
    return rows


def measure(x: np.ndarray, sr: int, count: int) -> list[float]:
    out = []
    for k in range(count):
        seg = x[int((k * HOLD + 0.5) * sr):int((k * HOLD + 0.95) * sr)]
        if np.std(seg) < 1e-9:
            out.append(float("nan"))
            continue
        f = pitch_track(seg, sr, fmin=60, fmax=2000, frame_s=0.06).freqs
        out.append(float(np.nanmedian(f)) if np.any(~np.isnan(f)) else float("nan"))
    return out


def pitches(preset: dict, breath: float = 0.5, open_: float = 1.0, freq: float = 1.0, **overrides) -> list[float]:
    """Playing frequency of every fingering (0 .. 10 holes open), mouthpiece pressure."""
    x, sr = render(config(preset, output=1, **overrides), scale_rows(list(range(11)), breath, open_, freq))
    return measure(x, sr, 11)


def main() -> None:
    preset = load_preset()
    breath = float(sys.argv[1]) if len(sys.argv) > 1 else 0.5
    print(f"# preset reed volume {preset.get('reed_volume', 0):.1f} mm, reed length {preset.get('reed_length', 0):.1f} mm, holes "
          + " ".join(f"{d:.2f}" for d in preset["hole_dia"]) + f", breath {breath}")
    for (name, target), f in zip(TARGETS, pitches(preset, breath)):
        print(f"{name:>4} {target:7.2f} Hz  model {f:7.2f} Hz  {cents(f, target):+7.1f} c")


if __name__ == "__main__":
    main()
