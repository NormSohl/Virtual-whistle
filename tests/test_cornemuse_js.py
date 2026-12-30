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
         ("cornemuse_c_octave", "just", "VW_CORNEMUSE_C_OCTAVE"),
         ("cornemuse_g_staple", "just", "VW_CORNEMUSE_G_STAPLE"),
         ("cornemuse_c_staple", "just", "VW_CORNEMUSE_C_STAPLE"),
         ("cornemuse_c_staple_authentic", "just", "VW_CORNEMUSE_C_STAPLE_AUTHENTIC")]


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


def _zc_freq(js_body: str) -> list[float]:
    return [float(v) for v in run_js(js_body).split()]


def test_drones_js_match_cpp():
    """The page's drones (web/chanter-model.js) sound the pitch render/drone.py tuned with the C++ model."""
    from render import drone as dr
    body = """
for (const [d, kh] of [[VW_DRONE_C, 16.5e3], [VW_DRONE_G, 11.0e3], [VW_DRONE_CP, 16.5e3], [VW_DRONE_GP, 11.0e3]]) {
  const sr = 96000, m = new VwDrone(sr, d);
  const y = [];
  for (let i = 0; i < 3 * sr; i++) {
    m.setBag((i < 0.15 * sr ? 0.45 : 0.47) * kh);
    const v = m.process();
    if (i >= 1.5 * sr) y.push(v.toPrecision(6));
  }
  out(y.join(' '));
}
"""
    from analysis.pitch import pitch_track
    lines = run_js(body).strip().split("\n")
    for line, name in zip(lines, ("c", "g", "cp", "gp")):
        x = np.array([float(v) for v in line.split()])
        f = float(np.nanmedian(pitch_track(x, 96000, fmin=30, fmax=800, frame_s=0.12).freqs))
        target = dr.DRONES[name][1]
        assert abs(1200 * np.log2(f / target)) < 3, (name, f, target)


def test_duduk_dam_plays_its_note():
    """The dam (a second duduk on one fingering) sounds A3 on the tonic fingering, on both duduks. Norm 2026-12-04,
    as the cornemuse drones: silent until the melody sounds, then held until the melody has been quiet for 1 s."""
    from analysis.pitch import pitch_track
    sr = 96000
    for geo in ("VW_DUDUK_A", "VW_DUDUK_X"):
        body = f"""
const sr = {sr}, w = new VwDuduk(sr, {geo}), y = [];
w.setDrone({{ on: true, level: 1, note: 'x1111100' }});
for (let i = 0; i < 2.6 * sr; i++) {{
  if (i % 128 === 0) w.setBreath(i >= 0.4 * sr && i < 0.8 * sr ? 0.6 : 0);   // the melody: 0.4 s of breath at 0.4 s
  y.push(w.process().toPrecision(6));
}}
out(y.join('\\n'));
"""
        x = np.array([float(v) for v in run_js(body).split()])
        seg = lambda a, b: x[int(a * sr):int(b * sr)]
        rms = lambda v: float(np.sqrt(np.mean(v * v)))
        assert rms(seg(0, 0.38)) < 1e-6, (geo, "dam sounded before the melody", rms(seg(0, 0.38)))
        held = seg(1.1, 1.75)                     # melody stopped at 0.8 s: the dam alone, still held
        assert rms(held) > 0.01, (geo, "dam not held after the melody stopped", rms(held))
        f = float(np.nanmedian(pitch_track(held, sr, fmin=100, fmax=600, frame_s=0.06).freqs))
        assert abs(1200 * np.log2(f / 220.0)) < 40, (geo, f)
        assert rms(seg(2.2, 2.6)) < 0.02 * rms(held), (geo, "dam still sounding 1.4 s after the melody", rms(seg(2.2, 2.6)))


def test_drone_slider_reaches_1_5_on_cornemuses_only():
    """Norm 2026-12-04: louder drones. Cornemuse sliders go to 1.5 (+7 dB over 1); the duduk dam stays at 1."""
    out = json.loads(run_js("""
const r = {};
for (const [k, v] of Object.entries(VW_INSTRUMENTS)) if (v.drones || v.droneParts) r[k] = v.droneMax || 1;
out(JSON.stringify([r, vwDroneGain(1.5, 1, 1) / vwDroneGain(1, 1, 1)]));
"""))
    maxes, ratio = out
    assert maxes and all(m == (1.5 if k.startswith("cornemuse") else 1) for k, m in maxes.items()), maxes
    assert 20 * np.log10(ratio) == pytest.approx(7.04, abs=0.01)


def test_each_drone_has_its_own_level():
    """Norm 2026-12-04: a slider per drone. Equal settings keep the old 'both' balance (petit VW_PETIT_DB under
    the grand); either drone at 0 is off; the old { note } form still works."""
    out = json.loads(run_js("""
const d = Object.assign({}, VW_CORNEMUSE_C_STAPLE, { drone: VW_DRONE_C, petit: VW_DRONE_CP });
const w = new VwCornemuse(96000, d), st = (c) => { w.setDrone(c); return [!!w.drone, !!w.petit, w.droneAmp, w.petitAmp]; };
out(JSON.stringify({
  both: st({ on: true, level: 0.7, petitLevel: 0.7 }), old: st({ on: true, level: 0.7, note: 'both' }),
  grand: st({ on: true, level: 0.7, petitLevel: 0 }), petit: st({ on: true, level: 0, petitLevel: 0.7 }),
  oldGrand: st({ on: true, level: 0.7, note: 'bourdon' }), louder: st({ on: true, level: 0.7, petitLevel: 1.4 }), off: st(null) }));
"""))
    assert out["both"] == pytest.approx(out["old"])
    assert out["grand"][:2] == [True, False] and out["oldGrand"][:2] == [True, False]
    assert out["petit"][:2] == [False, True] and out["petit"][3] == pytest.approx(out["both"][3])
    assert out["louder"][3] == pytest.approx(4 * out["both"][3])   # square law: twice the setting, +12 dB
    assert out["off"][:2] == [False, False]


def test_drone_default_is_the_blanc_balance():
    """Norm 2026-12-04: the default (0.5) is the Blanc recording's balance: grand bourdon 15-19 dB under the chanter
    (rms; docs/results/2026-12-02-drones-bright.md). Each page pipe, averaged over its first-register notes at bag
    0.47, must sit within 1 dB of -17 (the per-pipe droneTrimDb in web/chanter-model.js puts it there)."""
    out = json.loads(run_js("""
function slots(pat) { const o = new Array(10).fill(0); o[1] = pat[0] === 'x' ? 0 : 1; for (let i = 0; i < 7; i++) o[2 + i] = pat[1 + i] === '1' ? 0 : 1; return o; }
const r = {};
for (const [k, I] of Object.entries(VW_INSTRUMENTS)) {
  if (!I.droneParts) continue;
  let pc = 0, pd = 0;
  for (const [n, pat] of I.chart.slice(0, I.chart.length - 3)) {   // the last three are overblown
    const w = I.make(96000).w, s = slots(pat);
    for (let i = 0; i < 10; i++) w.setOpenness(i, s[i], true);
    w.setDrone({ on: true, level: I.droneLevel, petitLevel: 0 });
    const pb = I.breathMap.page(0.47);
    for (let i = 0; i < 96000; i++) { if (i % 32 === 0) w.setBreath(Math.min(pb, pb * i / 4800)); const x = w.process(); if (i >= 48000) { pc += w.dry * w.dry; pd += (x - w.dry) ** 2; } }
  }
  r[k] = [I.droneLevel, 10 * Math.log10(pd / pc)];
}
out(JSON.stringify(r));
"""))
    assert len(out) == 5, out
    for k, (default, db) in out.items():
        assert default == 0.5, k
        assert abs(db + 17) < 1, f"{k}: grand bourdon {db:+.1f} dB vs chanter at the default"
