"""Generation D + low C (R4 hole 7): Generation D's scale with R4 open, a whole tone below D with it closed,
and the same sound from the C++ engine and the JS port the play page runs."""
import json
import subprocess
import tempfile
from pathlib import Path

import numpy as np

from acoustics import design_generation_d_low_c as lowc
from acoustics.whistle import predict
from analysis.pitch import cents, load_audio, pitch_track
from render import synth

ROOT = Path(__file__).resolve().parent.parent
PLAN = [("xxxxxx", 0.10), ("xxxooo", 0.17), ("oooooo", 0.32), ("xxxxxx", 0.42)]   # D, G, C#, D'


def test_impedance_model_keeps_the_scale_and_puts_c_a_whole_tone_below_d():
    b = lowc.base()
    ref = {(n, r): predict(b, p, r) for n, p in lowc.FINGERINGS.items() for r in (1, 2)}
    e = lowc.errors(lowc.extended(), ref)
    assert all(abs(v) < 2 for v in e.values()), e


def rows(r4_open: float, plan=PLAN):
    out, spans, t = [], [], 0.0
    for pat, b in plan:
        r, t1 = synth.note_rows(t, pat, b, hold=0.8)
        out += [x[:7] + [r4_open] + x[7:] for x in r]
        spans.append((t + 0.35, t + 0.75))
        t = t1
    return out, spans


def medians(x, sr, spans):
    tr = pitch_track(x, sr, fmin=250, fmax=4000)
    return [float(np.median(tr.freqs[(tr.times >= a) & (tr.times <= b) & ~np.isnan(tr.freqs)])) for a, b in spans]


def cpp(cfg, r, spans, name):
    x, sr = load_audio(str(synth.render(cfg, r, name)))
    return medians(x, sr, spans)


def test_realtime_r4_open_plays_generation_d_and_closed_plays_low_c():
    base_rows, spans = [], None
    t, base_rows, spans6 = 0.0, [], []
    for pat, b in PLAN:
        r, t1 = synth.note_rows(t, pat, b, hold=0.8)
        base_rows += r
        spans6.append((t + 0.35, t + 0.75))
        t = t1
    f_base = cpp(synth.generation_d_config(), base_rows, spans6, "t_lowc_base")
    r, spans = rows(1.0)
    f_open = cpp(synth.generation_d_low_c_config(), r, spans, "t_lowc_open")
    err = [cents(a, b) for a, b in zip(f_open, f_base)]
    assert all(abs(e) < 4 for e in err), err
    r, spans = rows(0.0, [("xxxxxx", 0.09), ("xxxxxx", 0.30)])
    f_c = cpp(synth.generation_d_low_c_config(), r, spans, "t_lowc_closed")
    c = [cents(f_c[0], f_base[0]), cents(f_c[1], f_base[3])]   # vs D and D'
    assert all(abs(x + 200) < 5 for x in c), c


def test_cpp_and_js_agree_on_the_low_c_instrument():
    r, spans = rows(0.0, [("xxxxxx", 0.09), ("xxxxxx", 0.30), ("xxxooo", 0.17)])
    fc = cpp(synth.generation_d_low_c_config(), r, spans, "t_lowc_parity")
    with tempfile.TemporaryDirectory() as d:
        d = Path(d)
        g = subprocess.run(["node", "-e", "process.stdout.write(JSON.stringify(require('./web/whistle-model.js')"
                            ".vwGenerationDLowC()))"], cwd=ROOT, check=True, capture_output=True, text=True).stdout
        (d / "g.json").write_text(g)
        synth.write_control(r, d / "c.csv")
        subprocess.run(["node", str(ROOT / "web/render-node.js"), str(d / "c.csv"), str(d / "o.raw"),
                        str(d / "g.json")], check=True)
        fj = medians(np.fromfile(d / "o.raw", dtype=np.float32), 96000, spans)
    errs = [cents(a, b) for a, b in zip(fc, fj)]
    assert all(abs(e) < 0.5 for e in errs), errs
