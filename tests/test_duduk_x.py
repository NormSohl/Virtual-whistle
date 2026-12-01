"""The extended duduk: 7 front fingers + thumb, no lower back hole, forked accidentals
(tune/presets/duduk_x.json, docs/results/2026-12-01-duduk-extended.md)."""
import json

from tune.fit_duduk_x import CHART, OUT, holes, play

P = json.loads(OUT.read_text())
PATS = [c[2] for c in CHART]


def err(m):
    return [100 * (v - c[1]) for v, c in zip(m, CHART)]


def test_chart_plays_in_tune():
    e = err(play(P, PATS))
    assert max(abs(x) for x in e) < 6.0, e


def test_forks_hold_over_the_middle_breath_range():
    for b in (0.44, 0.6):
        e = err(play(P, PATS, breath=b))
        assert max(abs(x) for x in e) < 20.0, (b, e)


def test_preset_chart_matches_the_fit_chart():
    assert [(c["name"], c["midi"], c["pattern"]) for c in P["chart"]] == [tuple(c) for c in CHART]
    assert all(h == 0.0 for h in [holes(p)[9] for p in PATS])   # the lower back hole never opens


def test_r4_half_hole_fills_the_low_gap():
    # E3 (52) to G#3 (56) by opening R4 part way: rises steadily through F3, F#3 and G3.
    from render.duduk import config, render
    import math
    import numpy as np
    from analysis.pitch import pitch_track
    opens = [0.0, 0.05, 0.15, 0.3, 1.0]
    rows, t = [], 0.0
    for o in opens:
        v = holes("x1111111")
        v[8] = o
        rows += [[t] + v + [0.0, 1, 1], [t + 0.01] + v + [0.5, 1, 1], [t + 0.74] + v + [0.5, 1, 1], [t + 0.75] + v + [0.0, 1, 1]]
        t += 0.8
    x, sr = render(config(P, output=1), rows)
    m = []
    for k in range(len(opens)):
        f = pitch_track(x[int((k * 0.8 + 0.4) * sr):int((k * 0.8 + 0.75) * sr)], sr, fmin=100, fmax=1500, frame_s=0.05).freqs
        m.append(69 + 12 * math.log2(float(np.nanmedian(f)) / 440))
    assert all(b > a for a, b in zip(m, m[1:])), m
    assert m[0] < 52.2 and m[-1] > 55.8 and 52.6 < m[1] < 53.5 and 53.5 < m[2] < 54.5 and 54.5 < m[3] < 55.4, m
