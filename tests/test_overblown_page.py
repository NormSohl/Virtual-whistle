"""The overblown notes as the play page plays them (Norm, 2026-12-04: "the overblown notes work well, need
practice just like the real thing"). Locks that in.

Drives the page's own instrument (vwMakeVariant -> VwCornemuse: page hole slots, the pipe's breath map and bag)
the way a player does: squeeze the bag to the top of the pad for 0.1 s, then hold the note's pressure. Each
overblown note must sound in the second register, within 25 c of just intonation.

Measured 2026-12-04 (cents from just), squeeze attack:
  23 pouces (C), cornemuse_c_staple: D'' -4/-2/+1, E'' -16/-12/-8, F'' +5/+7/+8 at bag 0.75/0.85/0.95
  16 pouces (G), cornemuse_g_staple: A'' -5/(falls back)/+4, B'' (falls back)/+11/+17, C'' +5/+7/+9
A gentle 50 ms ramp often stays in the low register (that is the practice part), so only the squeeze is
tested; the G pipe's fall-backs are left out and listed above.
"""
import json
import shutil

import numpy as np
import pytest

from analysis.pitch import cents, pitch_track
from tests.test_cornemuse_js import run_js

ROOT_HZ = {"C": 261.6256, "G": 391.9954}

CASES = [  # page key, geometry, overblown note, bag pressures it must hold at
    ("cornemuseCOctave", "cornemuse_c_staple", "D''", (0.75, 0.85, 0.95)),
    ("cornemuseCOctave", "cornemuse_c_staple", "E''", (0.75, 0.85, 0.95)),
    ("cornemuseCOctave", "cornemuse_c_staple", "F''", (0.75, 0.85, 0.95)),
    ("cornemuseCOctaveAuthentic", "cornemuse_c_staple_authentic", "D''", (0.75, 0.85, 0.95)),
    ("cornemuseCOctaveAuthentic", "cornemuse_c_staple_authentic", "E''", (0.75, 0.85, 0.95)),
    ("cornemuseCOctaveAuthentic", "cornemuse_c_staple_authentic", "F''", (0.75, 0.85, 0.95)),
    ("cornemuseGStaple", "cornemuse_g_staple", "A''", (0.75, 0.95)),
    ("cornemuseGStaple", "cornemuse_g_staple", "B''", (0.85, 0.95)),
    ("cornemuseGStaple", "cornemuse_g_staple", "C''", (0.75, 0.85, 0.95)),
]


def page_slots(pattern: str, thumb):
    """The page's 10 hole slots: 1 = thumb, 2-8 = L1-R4 (1 = open); pattern is thumb + 7 fingers, 'x' = closed."""
    o = [0.0] * 10
    o[1] = float(thumb) if thumb is not None else (0.0 if pattern[0] == "x" else 1.0)
    for i, c in enumerate(pattern[1:8]):
        o[2 + i] = 0.0 if c == "x" else 1.0
    return o


def play(inst: str, slots, bags) -> list[np.ndarray]:
    """One second per bag pressure, each from a fresh instrument; returns the last half of each."""
    body = f"""
const I = VW_INSTRUMENTS[{json.dumps(inst)}], s = {json.dumps(slots)}, bags = {json.dumps(list(bags))};
const res = [];
for (const bag of bags) {{
  const w = vwMakeVariant('release', 96000, {json.dumps(inst)}).w;
  for (let i = 0; i < 10; i++) w.setOpenness(i, s[i], true);
  const hold = I.breathMap.page(bag), top = I.breathMap.page(0.95), n = 96000, y = new Array(n / 2);
  for (let i = 0; i < n; i++) {{
    if (i % 32 === 0) w.setBreath(i < 9600 ? top : hold);
    const v = w.process();
    if (i >= n / 2) y[i - n / 2] = v.toPrecision(6);
  }}
  res.push(y.join(' '));
}}
out(res.join('\\n'));
"""
    return [np.array([float(v) for v in line.split()]) for line in run_js(body).strip().split("\n")]


@pytest.mark.parametrize("inst,data,note,bags", CASES, ids=[f"{c[0]}-{c[2]}" for c in CASES])
def test_overblown_note_speaks(inst, data, note, bags):
    if not shutil.which("node"):
        pytest.skip("node not installed")
    from pathlib import Path
    g = json.loads((Path(__file__).resolve().parent.parent / "data" / data / "geometry.json").read_text())
    row = next(r for r in g["overblown"] if r["note"] == note)
    target = ROOT_HZ[g["tonic"]] * 2 ** (row["just_cents"] / 1200)
    for bag, y in zip(bags, play(inst, page_slots(row["pattern"], row.get("thumb")), bags)):
        t = pitch_track(y, 96000, fmin=200, fmax=2400)
        f = t.freqs[np.isfinite(t.freqs)]
        assert len(f), f"{note} at bag {bag}: no pitch"
        c = cents(float(np.median(f)), target)
        assert abs(c) < 25, f"{note} at bag {bag}: {c:+.0f} c from just (fell back to the low register if near -1200)"
