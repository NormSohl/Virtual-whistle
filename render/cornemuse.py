"""Grand cornemuse chanter (step 1): drive the real-time chanter model (dsp/chanter.hpp) and compare its
playing pitch with the impedance model (tune/grand_cornemuse.py) for the same geometry.

    python -m render.cornemuse [breath]      # pitch table, every chart fingering
"""
from __future__ import annotations

import json
import math
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np

from analysis.pitch import cents, load_audio, pitch_track
from tune import grand_cornemuse as gc

ROOT = Path(__file__).resolve().parent.parent
BIN = ROOT / "build/render_chanter"
HOLD = 1.0  # s per note; pitch measured over 0.5-0.95 s


def build() -> None:
    src = ROOT / "render/render_chanter.cpp"
    deps = [src, ROOT / "dsp/chanter.hpp", ROOT / "dsp/whistle.hpp"]
    if not BIN.exists() or BIN.stat().st_mtime < max(p.stat().st_mtime for p in deps):
        BIN.parent.mkdir(exist_ok=True)
        subprocess.run(["g++", "-std=c++17", "-O2", "-o", str(BIN), str(src)], check=True)


def load_preset() -> dict:
    return json.loads(gc.PRESET.read_text())


def config(g: dict, preset: dict, staple: tuple[float, float] | None = None, **overrides) -> dict:
    """staple: (length mm, tip diameter mm): a conical staple from the reed tips down to the throat,
    as a tube in the bore; None (or the preset's) keeps only the lumped reed volume."""
    staple = staple if staple is not None else tuple(preset.get("staple", (0.0, 0.0)))
    ls, dt = staple if staple and staple[0] > 0 else (0.0, 0.0)
    pts = [p for p in g["bore"]["points"] if p[0] >= gc.TOP]
    prof = ([(0.0, dt)] if ls > 0 else []) + [(t - gc.TOP + ls, gc.bore_diameter(t, g)) for t, _ in pts]
    cfg = {"sample_rate": 96000, "temp_c": gc.AIR.temp_c, "reed_volume_cm3": preset["reed_volume_cm3"],
           "prof_n": len(prof), "num_holes": n_holes(g), "normalize": 0}
    for i, (x, d) in enumerate(prof, 1):
        cfg[f"prof{i}_x"], cfg[f"prof{i}_d"] = x, d
    pos = preset.get("hole_pos") or [h["position"] for h in g["holes"]]
    places = list(zip(pos, preset["hole_dia"])) + gc.vent_holes(g, preset)
    for i, (t, d) in enumerate(places, 1):
        cfg[f"hole{i}_pos"] = t - gc.TOP + ls
        cfg[f"hole{i}_dia"] = d
        cfg[f"hole{i}_wall"] = (g["body_od"] - gc.bore_diameter(t, g)) / 2
    cfg.update(preset.get("reed", {}))   # per-instrument reed settings (e.g. the G chanter's smaller reed)
    if preset.get("staple_reed"):        # only the staple models (e.g. cornemuse_g_staple) have this
        apply_staple_reed(cfg, g, preset["staple_reed"])
    cfg.update(overrides)
    return cfg


def apply_staple_reed(cfg: dict, g: dict, r: dict) -> None:
    """A real reed staple in front of the bore instead of the lumped reed volume (tune/cornemuse_staple.py,
    2026-12-02; staple models since 2026-12-03). r, in this pipe's own mm / mm2 / cm3, positions from the chanter
    top: top (staple's reed end, negative = above the chanter), flat_area (flattened reed end, also the
    pressure-recovery opening), round_d / round_from (round again from there), socket (staple bottom, in the
    chanter), blades_cm3 (the lumped volume left: inside the blades). The throat runs from the socket bottom
    (+4 mm) to where the bore model starts, so the bore below is unchanged. Optional blades_len / blades_tip_area: the
    blades as a tube above the staple, narrowing to the tip (then blades_cm3 is only what is left over)."""
    top, sock = r["top"], r["socket"]
    d_flat = 2.0 * math.sqrt(r["flat_area"] / math.pi)
    throat = r.get("throat_d", g["bore"]["throat_diameter"])   # optional: narrower throat, conical top (2026-12-03)
    sock_d = r.get("socket_d", r["round_d"])                     # optional: staple tapering round_d -> socket_d
    prof = [(top, d_flat), (r["round_from"], r["round_d"]), (sock, sock_d), (sock + r.get("socket_taper", 4.0), throat)]
    if r.get("blades_len", 0) > 0:      # blades as a tube narrowing to the tip (Norm 2026-12-03: the reed continues the taper)
        top = top - r["blades_len"]
        prof.insert(0, (top, 2.0 * math.sqrt(r["blades_tip_area"] / math.pi)))
    if gc.TOP > prof[-1][0]:
        prof.append((gc.TOP, throat))
    prof += [(t, gc.bore_diameter(t, g)) for t, _ in g["bore"]["points"] if t > gc.TOP]
    prof = [(x - top, d) for x, d in prof]
    for k in [k for k in cfg if k.startswith("prof")]:
        del cfg[k]
    cfg["prof_n"] = len(prof)
    for i, (x, d) in enumerate(prof, 1):
        cfg[f"prof{i}_x"], cfg[f"prof{i}_d"] = x, d
    for i in range(1, cfg["num_holes"] + 1):
        cfg[f"hole{i}_pos"] += gc.TOP - top
    cfg["reed_volume_cm3"] = r["blades_cm3"]
    cfg["staple_area_mm2"] = r["flat_area"]


def n_holes(g: dict) -> int:
    return len(g["holes"]) + len(gc.vent_holes(g))


def render(cfg: dict, rows: list[list[float]], n_holes: int) -> tuple[np.ndarray, int]:
    build()
    with tempfile.TemporaryDirectory() as d:
        d = Path(d)
        (d / "c.txt").write_text("".join(f"{k} = {v}\n" for k, v in cfg.items()))
        head = ",".join(["t"] + [f"o{i}" for i in range(1, n_holes + 1)] + ["breath"]) + "\n"
        (d / "c.csv").write_text(head + "".join(",".join(f"{v:g}" for v in r) + "\n" for r in rows))
        r = subprocess.run([str(BIN), str(d / "c.txt"), str(d / "c.csv"), str(d / "o.wav")], capture_output=True, text=True)
        if r.returncode:
            raise RuntimeError(r.stderr)
        return load_audio(str(d / "o.wav"))


SQUEEZE = 0.45  # start of every note: the bag is squeezed to start the reed (Carral: starts ~6 kPa, plays ~3.7)


def chart_rows(g: dict, breath: float, squeeze: float = SQUEEZE) -> list[list[float]]:
    """Each note: silence 0.05 s, squeeze to start, settle to `breath` by 0.25 s, hold."""
    rows, t = [], 0.0
    for row in g["chart"]:
        o = gc.openness(g, row["pattern"])
        start = max(squeeze, breath)
        rows += [[t] + o + [0.0], [t + 0.05] + o + [start], [t + 0.15] + o + [start],
                 [t + 0.25] + o + [breath], [t + HOLD - 0.001] + o + [breath]]
        t += HOLD
    return rows


def legato_rows(g: dict, breath: float, squeeze: float = SQUEEZE) -> list[list[float]]:
    """As a piper plays: one start (squeeze, settle) on the first fingering, then every fingering in turn
    at a steady bag pressure, changed in 5 ms, no stops. Note k sits in [k*HOLD, (k+1)*HOLD)."""
    rows, t = [], 0.0
    first = gc.openness(g, g["chart"][0]["pattern"])
    start = max(squeeze, breath)
    rows += [[0.0] + first + [0.0], [0.05] + first + [start], [0.15] + first + [start], [0.25] + first + [breath]]
    for k, row in enumerate(g["chart"]):
        o = gc.openness(g, row["pattern"])
        if k:
            rows.append([k * HOLD + 0.005] + o + [breath])
        rows.append([(k + 1) * HOLD - 0.001] + o + [breath])
    return rows


def measure(x: np.ndarray, sr: int, count: int) -> list[float]:
    out = []
    for k in range(count):
        seg = x[int((k * HOLD + 0.5) * sr):int((k * HOLD + 0.95) * sr)]
        if np.std(seg) < 1e-6:
            out.append(float("nan"))
            continue
        f = pitch_track(seg, sr, fmin=100, fmax=2000, frame_s=0.06).freqs
        out.append(float(np.nanmedian(f)) if np.any(~np.isnan(f)) else float("nan"))
    return out


def pitches(g: dict, preset: dict, breath: float, staple=None, legato: bool = False, **overrides) -> list[float]:
    rows = legato_rows(g, breath) if legato else chart_rows(g, breath)
    x, sr = render(config(g, preset, staple, output=1, **overrides), rows, n_holes(g))
    return measure(x, sr, len(g["chart"]))


def main() -> None:
    g, preset = gc.load_geometry(), load_preset()
    breath = float(sys.argv[1]) if len(sys.argv) > 1 else preset.get("playing_breath", 0.44)
    tmm = dict(gc.predict(g, preset["hole_dia"], preset["reed_volume_cm3"]))
    got = pitches(g, preset, breath)
    print(f"# breath {breath} of the closing pressure; impedance model vs real-time model")
    for row, f in zip(g["chart"], got):
        t = tmm[row["note"]]
        print(f"{row['note']:3s} {row['pattern']}  impedance {t:7.1f} Hz  real-time {f:7.1f} Hz  {cents(f, t):+7.1f} c")


if __name__ == "__main__":
    main()
