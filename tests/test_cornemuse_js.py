"""The play page's cornemuse (web/chanter-model.js) against the C++ chanter (dsp/chanter.hpp).

Runs the JS with node, or with macOS JavaScriptCore (jsc) where node isn't installed; skips without either.
"""
import json
import os
import shutil
import subprocess
import tempfile
from pathlib import Path

import numpy as np
import pytest

from analysis.pitch import cents, pitch_track

ROOT = Path(__file__).resolve().parent.parent
JSC = "/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc"


def js_runner():
    if shutil.which("node"):
        return ["node"]
    if Path(JSC).exists():
        return [JSC]
    pytest.skip("no JavaScript engine (node or jsc)")


def run_js(body: str) -> str:
    src = "\n".join((ROOT / f).read_text() for f in ("web/whistle-model.js", "web/reed-model.js", "web/chanter-model.js"))
    src += "\nconst out = (typeof print === 'function' && typeof console === 'undefined') ? print : console.log;\n" + body
    with tempfile.TemporaryDirectory() as tmp:
        f = Path(tmp) / "t.js"
        f.write_text(src)
        return subprocess.run(js_runner() + [str(f)], check=True, capture_output=True, text=True).stdout


def cornemuse(name, temperament="just"):
    os.environ["CORNEMUSE"] = name
    os.environ["CORNEMUSE_TEMPERAMENT"] = temperament
    import importlib
    from tune import grand_cornemuse as gc
    from render import cornemuse as cm
    importlib.reload(gc)
    importlib.reload(cm)
    return gc, cm


PIPES = [("cornemuse_c", "just", "VW_CORNEMUSE_C"), ("cornemuse_c", "equal", "VW_CORNEMUSE_C_EQUAL"),
         ("cornemuse_g", "just", "VW_CORNEMUSE_G"), ("cornemuse_g", "equal", "VW_CORNEMUSE_G_EQUAL"),
         ("cornemuse_c_octave", "just", "VW_CORNEMUSE_C_OCTAVE")]


@pytest.fixture(params=PIPES, ids=[p[2] for p in PIPES])
def pipe(request):
    inst, temp, js = request.param
    gc, cm = cornemuse(inst, temp)
    yield gc, cm, js
    cornemuse("grand_cornemuse")


@pytest.fixture
def c_pipe():
    gc, cm = cornemuse("cornemuse_c")
    yield gc, cm
    cornemuse("grand_cornemuse")


def test_data_matches_preset(pipe):
    gc, cm, js = pipe
    from tune.export_cornemuse_js import data
    want = data(gc.load_geometry(), cm.load_preset())
    got = json.loads(run_js(f"out(JSON.stringify({js}));"))
    for k in ("profX", "profD", "holePos", "holeDia", "holeWall"):
        assert np.allclose(got[k], want[k], atol=1e-4), k
    assert got["chart"] == want["chart"]
    assert got["reedVolume"] == pytest.approx(want["reedVolume"])


def test_js_matches_cpp_pitch(pipe):
    """Same chart rows through both engines: every note within 2 cents."""
    gc, cm, js = pipe
    g, pre = gc.load_geometry(), cm.load_preset()
    rows = cm.chart_rows(g, 0.47)
    x, sr = cm.render(cm.config(g, pre), rows, cm.n_holes(g))
    body = f"""
const d = {js}, rows = {json.dumps(rows)};
const m = new VwChanter(d, Object.assign({{}}, VW_DOUBLE_REED_DEFAULT, d.reed), {{ sampleRate: {sr}, tempC: d.tempC }});
const sr = {sr}, n = Math.floor(rows[rows.length - 1][0] * sr), y = [], nh = m.nh;
let r = 0;
for (let i = 0; i < n; i++) {{
  const t = i / sr;
  while (r + 1 < rows.length - 1 && rows[r + 1][0] <= t) r++;
  const A = rows[r], B = rows[r + 1], span = B[0] - A[0];
  let u = span > 0 ? (t - A[0]) / span : 0; u = Math.max(0, Math.min(1, u));
  for (let h = 0; h < nh; h++) m.setOpenness(h, A[1 + h] + (B[1 + h] - A[1 + h]) * u);
  if (i % 32 === 0) m.setBreath(A[1 + nh] + (B[1 + nh] - A[1 + nh]) * u);
  y.push(m.process().toPrecision(7));
}}
out(y.join('\\n'));
"""
    y = np.array([float(v) for v in run_js(body).split()])
    fc, fj = cm.measure(x, sr, len(g["chart"])), cm.measure(y, sr, len(g["chart"]))
    for r, a, b in zip(g["chart"], fc, fj):
        assert abs(cents(b, a)) < 2, (r["note"], a, b)


def test_page_interface_maps_thumb_and_fingers(c_pipe):
    """The page's 10 duduk-shaped holes: slot 1 = thumb, 2-8 = L1-R4; slot 0 and 9 are ignored; vents open."""
    out = run_js("""
const w = new VwCornemuse(96000, VW_CORNEMUSE_C);
for (let i = 0; i < 10; i++) w.setOpenness(i, 1, true);
const a = Array.from(w.m.open);
for (let i = 0; i < 10; i++) w.setOpenness(i, 0, true);
w.setOpenness(1, 1); w.setOpenness(8, 1);
out(JSON.stringify([a, Array.from(w.m.open), vwCornemuseBreath(0), vwCornemuseBreath(1.25)]));
""")
    all_open, thumb_r4, b0, b1 = json.loads(out)
    assert all_open == [1] * 9
    assert thumb_r4 == [1, 0, 0, 0, 0, 0, 0, 1, 1]
    assert b0 == 0 and b1 == pytest.approx(0.56)


def test_overblown_pad_reaches_second_register():
    """The overblown pipe's pad runs to 0.95 of the closing pressure; the other pipes stay at 0.56."""
    out = run_js("out(JSON.stringify([vwCornemuseOctBreath(0), vwCornemuseOctBreath(1.25), vwCornemuseBreath(1.25)]));")
    b0, top, other = json.loads(out)
    assert b0 == 0 and top == pytest.approx(0.95) and other == pytest.approx(0.56)


def test_js_overblows_like_cpp():
    """E4 and F4 fingerings at bag pressure 0.85 on the overblown pipe: both engines jump to E5/F5, within 2 c."""
    gc, cm = cornemuse("cornemuse_c_octave")
    try:
        g, pre = gc.load_geometry(), cm.load_preset()
        g["chart"] = [r for r in g["chart"] if r["note"] in ("E", "F")]
        rows = cm.chart_rows(g, 0.85)
        x, sr = cm.render(cm.config(g, pre), rows, cm.n_holes(g))
        body = f"""
const d = VW_CORNEMUSE_C_OCTAVE, rows = {json.dumps(rows)};
const m = new VwChanter(d, Object.assign({{}}, VW_DOUBLE_REED_DEFAULT, d.reed), {{ sampleRate: {sr}, tempC: d.tempC }});
const sr = {sr}, n = Math.floor(rows[rows.length - 1][0] * sr), y = [], nh = m.nh;
let r = 0;
for (let i = 0; i < n; i++) {{
  const t = i / sr;
  while (r + 1 < rows.length - 1 && rows[r + 1][0] <= t) r++;
  const A = rows[r], B = rows[r + 1], span = B[0] - A[0];
  let u = span > 0 ? (t - A[0]) / span : 0; u = Math.max(0, Math.min(1, u));
  for (let h = 0; h < nh; h++) m.setOpenness(h, A[1 + h] + (B[1 + h] - A[1 + h]) * u);
  if (i % 32 === 0) m.setBreath(A[1 + nh] + (B[1 + nh] - A[1 + nh]) * u);
  y.push(m.process().toPrecision(7));
}}
out(y.join('\\n'));
"""
        y = np.array([float(v) for v in run_js(body).split()])
        fc, fj = cm.measure(x, sr, 2), cm.measure(y, sr, 2)
        tonic = 261.6256
        for (name, target), a, b in zip((("E5", 1586), ("F5", 1698)), fc, fj):
            assert abs(cents(a, tonic) - target) < 20, (name, cents(a, tonic))
            assert abs(cents(b, a)) < 2, (name, a, b)
    finally:
        cornemuse("grand_cornemuse")
