"""Duduk step 2: the reed on the A-duduk bore with ten holes, fitted preset tune/presets/duduk_a.json
(docs/results/2026-12-01-duduk-holes.md)."""
import subprocess
import tempfile
from pathlib import Path

import numpy as np

from analysis.pitch import cents
from render import duduk as d


def test_preset_plays_the_a_duduk_scale():
    f = d.pitches(d.load_preset())
    err = [cents(x, t) for x, (_, t) in zip(f, d.TARGETS)]
    assert max(abs(e) for e in err) < 3.0, err


def test_pitch_stays_close_over_the_middle_breath_range():
    p = d.load_preset()
    for b in (0.44, 0.6):
        err = [cents(x, t) for x, (_, t) in zip(d.pitches(p, breath=b), d.TARGETS)]
        assert max(abs(e) for e in err) < 20.0, (b, err)


def test_h1_dominates_mouthpiece_on_every_fingering():
    p = d.load_preset()
    x, sr = d.render(d.config(p, output=1), d.scale_rows(list(range(11))))
    f0 = d.measure(x, sr, 11)
    for k, f in enumerate(f0):
        seg = x[int((k * d.HOLD + 0.5) * sr):int((k * d.HOLD + 0.95) * sr)]
        X = np.abs(np.fft.rfft(seg * np.hanning(len(seg))))
        fr = np.fft.rfftfreq(len(seg), 1 / sr)
        h = [20 * np.log10(X[(fr > f * j * 0.97) & (fr < f * j * 1.03)].max()) for j in range(1, 6)]
        assert max(h[1:]) - h[0] < -10.0, (k, [v - h[0] for v in h])


def test_slurred_scale_stays_finite_and_in_tune():
    p = d.load_preset()
    rows, t = [[0.0] + d.openness(0) + [0.55, 1, 1]], 0.0
    for a, b in zip(range(10), range(1, 11)):
        rows += [[t + 0.5] + d.openness(a) + [0.55, 1, 1], [t + 0.53] + d.openness(b) + [0.55, 1, 1]]
        t += 0.53
    rows.append([t + 0.5] + d.openness(10) + [0.55, 1, 1])
    x, sr = d.render(d.config(p), rows)
    assert np.all(np.isfinite(x))
    from analysis.pitch import pitch_track
    for k in range(11):
        a = k * 0.53 + 0.2
        f = np.nanmedian(pitch_track(x[int(a * sr):int((a + 0.25) * sr)], sr, fmin=60, fmax=2000, frame_s=0.06).freqs)
        assert abs(cents(f, d.TARGETS[k][1])) < 15.0, k


def test_renderer_rejects_hole_count_mismatch():
    d.build()
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        (tmp / "c.txt").write_text("".join(f"{k} = {v}\n" for k, v in d.config(d.load_preset()).items()))
        (tmp / "c.csv").write_text("t,o1,o2,breath\n0,0,0,0.5\n0.1,0,0,0.5\n")
        r = subprocess.run([str(d.BIN), str(tmp / "c.txt"), str(tmp / "c.csv"), str(tmp / "o.wav")],
                           capture_output=True, text=True)
        assert r.returncode != 0 and "hole columns" in r.stderr
