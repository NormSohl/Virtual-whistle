"""Survey for the extended duduk fingering (7 front + thumb, no bell): every fingering of Duduk (A), measured.

Layout (Norm, 2026-12-01): 3 upper fingers (L1-L3 = holes 3-5), 4 lower (R1-R4 = holes 6-9), one thumb
(hole 2 half off, holes 1+2 fully off). The lower back hole 10 is not played: it stays closed.

    python -m tune.duduk_forks            # measure all 384 fingerings of Duduk (A) -> docs/results/2026-12-01-duduk-a-fork-survey.json
    python -m tune.duduk_forks --report   # chart from the saved measurements

Pattern strings are thumb + L1 L2 L3 R1 R2 R3 R4: thumb 'x' covered, 'h' half, 'o' off; fingers 1 = closed.
"""
from __future__ import annotations

import json
import math
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np

from analysis.pitch import pitch_track
from render.duduk import config, load_preset, render

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "docs/results/2026-12-01-duduk-a-fork-survey.json"
HOLD = 0.8          # s per fingering; each starts from silence (breath attack), measured 0.4-0.75 s
THUMBS = {"x": (0.0, 0.0), "h": (0.0, 1.0), "o": (1.0, 1.0)}   # (hole 1, hole 2) openness
NOTE = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]


def holes(pat: str) -> list[float]:
    h1, h2 = THUMBS[pat[0]]
    return [h1, h2] + [0.0 if c == "1" else 1.0 for c in pat[1:]] + [0.0]


def all_patterns() -> list[str]:
    return [t + format(b, "07b") for t in "xho" for b in range(127, -1, -1)]


def measure(pats: list[str], breath: float) -> list[dict]:
    rows, t = [], 0.0
    for p in pats:
        o = holes(p)
        rows += [[t] + o + [0.0, 1, 1], [t + 0.01] + o + [breath, 1, 1], [t + HOLD - 0.06] + o + [breath, 1, 1],
                 [t + HOLD - 0.05] + o + [0.0, 1, 1]]
        t += HOLD
    x, sr = render(config(load_preset(), output=1), rows)
    out = []
    for k, p in enumerate(pats):
        seg = x[int((k * HOLD + 0.4) * sr):int((k * HOLD + 0.75) * sr)]
        f = pitch_track(seg, sr, fmin=100, fmax=1500, frame_s=0.05).freqs if np.std(seg) > 1e-6 else np.array([])
        f = f[~np.isnan(f)] if len(f) else f
        if len(f) < 3:
            out.append({"pat": p, "hz": None, "spread": None})
            continue
        med = float(np.median(f))
        spread = float(np.max(np.abs(1200 * np.log2(f / med))))
        out.append({"pat": p, "hz": med, "spread": spread})
    return out


def measure_all(pats: list[str], breath: float, chunk: int = 32) -> list[dict]:
    parts = [pats[i:i + chunk] for i in range(0, len(pats), chunk)]
    with ThreadPoolExecutor(8) as ex:
        return [r for part in ex.map(lambda p: measure(p, breath), parts) for r in part]


def midi(hz: float) -> float:
    return 69 + 12 * math.log2(hz / 440.0)


def name(m: int) -> str:
    return f"{NOTE[m % 12]}{m // 12 - 1}"


def main() -> None:
    pats = all_patterns()
    data = {}
    for b in (0.44, 0.5, 0.6):
        data[str(b)] = measure_all(pats, b)
        print(f"breath {b}: {sum(r['hz'] is not None for r in data[str(b)])}/{len(pats)} sound", flush=True)
    OUT.write_text(json.dumps(data, indent=1))


def report() -> None:
    data = json.loads(OUT.read_text())
    by = {b: {r["pat"]: r for r in rows} for b, rows in data.items()}
    near = {}
    for p, r in by["0.5"].items():
        if r["hz"] is None or r["spread"] > 15:
            continue
        m = midi(r["hz"])
        n = round(m)
        others = [by[b][p]["hz"] for b in ("0.44", "0.6")]
        if any(h is None for h in others):
            continue
        swing = max(abs(1200 * math.log2(h / r["hz"])) for h in others)
        near.setdefault(n, []).append((abs(m - n) * 100, (m - n) * 100, swing, p))
    for n in sorted(near):
        best = sorted(near[n])[:6]
        print(f"{name(n):>4}: " + "  ".join(f"{p} {c:+.0f}c (±{s:.0f})" for _, c, s, p in best))


if __name__ == "__main__":
    report() if "--report" in sys.argv else main()
