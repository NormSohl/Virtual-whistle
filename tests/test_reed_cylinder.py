"""Duduk step 1: the reed exciter on a plain 354 x 12 mm cylinder (dsp/reed.hpp).

Checks the three step-1 goals with the paper's calibrated A-duduk reed
(docs/results/2026-12-01-duduk-reed-cylinder.md):
(1) it starts near a third of the closing pressure and not below a quarter,
(2) lowering the reed resonance bends the pitch down by about 200 cents,
(3) H1 dominates the mouthpiece pressure, every other harmonic at least 10 dB down;
and that pitch doesn't depend on the sample rate.
"""
import subprocess
import tempfile
from pathlib import Path

import numpy as np

from analysis.pitch import cents, load_audio, pitch_track

ROOT = Path(__file__).resolve().parent.parent
BIN = ROOT / "build/render_reed"


def build() -> None:
    src = ROOT / "render/render_reed.cpp"
    deps = [src, ROOT / "dsp/reed.hpp", ROOT / "dsp/whistle.hpp"]
    if not BIN.exists() or BIN.stat().st_mtime < max(p.stat().st_mtime for p in deps):
        BIN.parent.mkdir(exist_ok=True)
        subprocess.run(["g++", "-std=c++17", "-O2", "-o", str(BIN), str(src)], check=True)


def render(rows: list[tuple], sample_rate: int = 96000) -> tuple[np.ndarray, int]:
    """rows: (t, breath, open, freq). Returns mouthpiece pressure in Pa."""
    build()
    with tempfile.TemporaryDirectory() as d:
        d = Path(d)
        (d / "c.txt").write_text(f"normalize = 0\noutput = 1\nsample_rate = {sample_rate}\n")
        (d / "c.csv").write_text("t,breath,open,freq\n" + "".join(",".join(map(str, r)) + "\n" for r in rows))
        subprocess.run([str(BIN), str(d / "c.txt"), str(d / "c.csv"), str(d / "o.wav")], check=True,
                       capture_output=True)
        return load_audio(d / "o.wav")


def hold(breath: float, freq: float = 1.0, dur: float = 1.2) -> list[tuple]:
    return [(0, breath, 1, freq), (dur, breath, 1, freq)]


def analyse(x: np.ndarray, sr: int, a: float = 0.6, b: float = 1.15):
    seg = x[int(a * sr):int(b * sr)]
    f0 = float(np.nanmedian(pitch_track(seg, sr, fmin=60, fmax=2000, frame_s=0.06).freqs))
    X = np.abs(np.fft.rfft(seg * np.hanning(len(seg))))
    fr = np.fft.rfftfreq(len(seg), 1 / sr)
    h = [20 * np.log10(X[(fr > f0 * k * 0.97) & (fr < f0 * k * 1.03)].max() + 1e-12) for k in range(1, 7)]
    return f0, [v - h[0] for v in h[1:]], float(np.std(seg))


def test_starts_near_a_third_of_closing_pressure():
    _, _, quiet = analyse(*render(hold(0.25)))
    _, _, loud = analyse(*render(hold(0.35)))
    assert quiet < 1.0          # Pa: silent at 0.25 P_cr
    assert loud > 500.0         # Pa: oscillating at 0.35 P_cr


def test_reed_resonance_bends_pitch():
    f_norm, _, _ = analyse(*render(hold(0.5, 1.0)))
    f_low, _, _ = analyse(*render(hold(0.5, 0.55)))
    bend = cents(f_low, f_norm)
    assert 220 < f_norm < 240
    assert -240 < bend < -180   # paper: ~230 cents of lip bend on one note


def test_h1_dominates_mouthpiece_pressure():
    for breath in (0.4, 0.5, 0.7, 1.0):
        _, rel, _ = analyse(*render(hold(breath)))
        assert max(rel) < -10.0, (breath, rel)


def test_pitch_independent_of_sample_rate():
    f = [analyse(*render(hold(0.5), sr))[0] for sr in (48000, 96000, 192000)]
    assert max(abs(cents(v, f[1])) for v in f) < 2.0
