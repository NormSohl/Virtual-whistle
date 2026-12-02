"""Grand cornemuse chanter, step 1 (docs/results/2026-12-02-cornemuse-chanter-step1.md)."""
import numpy as np

from analysis.pitch import cents
from render import cornemuse as cm
from tune import grand_cornemuse as gc


def _first_peak(x, sr, lo=120.0):
    X = np.abs(np.fft.rfft(x, 8 * len(x)))
    f = np.fft.rfftfreq(8 * len(x), 1 / sr)
    sel = f > lo
    f, m = f[sel], X[sel]
    for i in range(1, len(f) - 1):
        if m[i] > m[i - 1] and m[i] >= m[i + 1] and m[i] > 0.3 * m.max():
            return f[i]
    return float("nan")


def test_bore_matches_impedance_model():
    """Flow impulse into the stepped conical bore: first resonance within 30 c of the impedance model."""
    g, pre = gc.load_geometry(), cm.load_preset()
    bore, holes = gc.make_bore(g), gc.make_holes(g, pre["hole_dia"])
    for row in g["chart"][::2]:
        op = gc.openness(g, row["pattern"])
        x, sr = cm.render(cm.config(g, pre, impulse=1, dispersion=1.0, reed_volume_cm3=0),
                          [[0] + op + [0], [1] + op + [0]], cm.n_holes(g))
        assert abs(cents(_first_peak(x, sr), gc.sounding(bore, holes, op, 1e-9))) < 30, row["note"]


def test_every_note_holds_pitch_over_bag_pressure():
    """Carral: a real chanter moves ~20 c for a 10 % change in bag pressure. At 0.45-0.55 of the closing
    pressure around the playing breath every chart note sounds and moves at most 60 c (no register jumps;
    A, the least steady, moves ~50)."""
    g, pre = gc.load_geometry(), cm.load_preset()
    b0 = pre["playing_breath"]
    P = np.array([cm.pitches(g, pre, b) for b in (0.91 * b0, b0, 1.09 * b0)])
    assert np.all(np.isfinite(P)), P
    spread = 1200 * np.log2(P.max(axis=0) / P.min(axis=0))
    assert spread.max() < 60, dict(zip([r["note"] for r in g["chart"]], spread.round()))
