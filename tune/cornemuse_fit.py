"""Refit a cornemuse's holes in one temperament, keeping its bore, length and vent height.

Starts from the instrument's just preset (tune/presets/<instrument>.json) and repeats, three times: the
holes to the targets (tune/cornemuse_holes.py), hole 1's size (held, fixed_dia) for the fork row, and hole 7's
size so the tonic is exact at A440 (C4 or G4). Writes the selected temperament's preset.

    CORNEMUSE=cornemuse_c CORNEMUSE_TEMPERAMENT=equal PYTHONPATH=. .venv/bin/python tune/cornemuse_fit.py
"""
from __future__ import annotations

import contextlib
import copy
import io
import json

from analysis.pitch import cents
from render import cornemuse as cm
from tune import cornemuse_holes as ch
from tune import grand_cornemuse as gc

TONIC_HZ = {"C": 261.6256, "G": 391.9954}


def main() -> None:
    g = gc.load_geometry()
    tonic = next(r for r in g["chart"] if r["note"] == g["tonic"])
    fork = next((r for r in g["chart"] if r.get("fork")), None)
    hz = TONIC_HZ[g["tonic"]]
    start = ch.ROOT / "tune/presets" / f"{gc.INSTRUMENT}.json"
    pre = json.loads(start.read_text())
    if len(__import__("sys").argv) > 1:          # optional: a thumb-hole position to start from (mm)
        pre["hole_pos"][0] = float(__import__("sys").argv[1])

    def run_tuner(p):
        tmp = ch.ROOT / "build/fit_start.json"
        tmp.parent.mkdir(exist_ok=True)
        tmp.write_text(json.dumps(p))
        ch.START = tmp
        with contextlib.redirect_stdout(io.StringIO()):
            ch.main()
        return json.loads(gc.PRESET.read_text())

    def two(p, row):
        sub = copy.deepcopy(g)
        sub["chart"] = [tonic] + ([row] if row else [])
        return cm.pitches(sub, p, p["playing_breath"])

    fork_err = lambda p: (lambda f: cents(f[1], f[0]) - gc.target_cents(fork))(two(p, fork))
    tonic_err = lambda p: cents(two(p, None)[0], hz)

    for it in range(3):
        pre = run_tuner(pre)
        if fork is not None:
            d0, e0 = pre["hole_dia"][1], fork_err(pre)
            d1 = d0 * (0.92 if e0 > 0 else 1.08)
            for _ in range(4):
                pre["hole_dia"][1] = round(d1, 3)
                pre = run_tuner(pre)
                e1 = fork_err(pre)
                if abs(e1) < 3 or e1 == e0:
                    break
                d0, e0, d1 = d1, e1, max(1.5, d1 - e1 * (d1 - d0) / (e1 - e0))
        h0, c0 = pre["hole_dia"][7], tonic_err(pre)
        h1 = h0 * (0.95 if c0 > 0 else 1.05)
        for _ in range(5):
            pre["hole_dia"][7] = round(h1, 3)
            c1 = tonic_err(pre)
            if abs(c1) < 1 or c1 == c0:
                break
            h0, c0, h1 = h1, c1, h1 - c1 * (h1 - h0) / (c1 - c0)
        print(f"iter {it}: hole1 {pre['hole_dia'][1]:.2f}, fork {fork_err(pre) if fork else 0:+.1f} c, "
              f"tonic {tonic_err(pre):+.1f} c, hole7 {pre['hole_dia'][7]:.2f}", flush=True)
    pre = run_tuner(pre)
    pre["_note"] = (f"{gc.INSTRUMENT}, {gc.TEMPERAMENT} temperament (tune/cornemuse_fit.py from {start.name}): tonic "
                    f"{g['tonic']} at A440 via hole 7, fork via hole 1's size (fixed_dia), other holes to the targets.")
    gc.PRESET.write_text(json.dumps(pre, indent=2) + "\n")
    print(f"wrote {gc.PRESET.relative_to(ch.ROOT)}")


if __name__ == "__main__":
    main()
