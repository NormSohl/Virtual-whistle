"""A conical bore on the flue model (engine 1.12.0, for the Copeland).

A taper is a chain of short cylinders with a scattering junction wherever two
meet (web/whistle-model.js, dsp/whistle.hpp). Checks: the two engines agree on
a tapered whistle, one radius all along is the plain cylinder sample for
sample, the instrument loader takes a conical file, and the real-time bore
resonates where the impedance model says (skipped without scipy).
Needs g++ and node.
"""
import json
import subprocess
import tempfile
from pathlib import Path

import numpy as np
import pytest

from analysis.pitch import cents, pitch_track

ROOT = Path(__file__).resolve().parent.parent
MODEL = ROOT / "web" / "whistle-model.js"
LENGTH, TOP, FOOT, FLAT = 260.0, 13.0, 10.0, 70.0       # mm: a test taper, not a measured instrument
POS = [101.0, 124.0, 147.0, 170.0, 188.0, 215.0]        # holes, mm from the window
DIA = [5.6, 6.9, 7.0, 5.0, 8.0, 5.8]
PROFILE = [(0.0, TOP), (FLAT, TOP), (LENGTH, FOOT)]     # (mm from the window, bore diameter mm)


def geometry(profile=PROFILE, bore=TOP):
    g = {"boreRadius": bore / 2000, "length": LENGTH / 1000, "holePos": [p / 1000 for p in POS],
         "holeRadius": [d / 2000 for d in DIA], "chimney": [0.0004] * 6,
         "windowLength": 0.0045, "windowWidth": 0.010, "windowWall": 0.002, "windowScale": 0.92}
    if profile:
        g["profile"] = [[x / 1000, d / 2000] for x, d in profile]
    return g


def control(path):
    rows, t = ["t,o1,o2,o3,o4,o5,o6,breath"], 0.0
    for pattern in ([0] * 6, [0, 0, 0, 1, 1, 1], [1] * 6):
        o = ",".join(map(str, pattern))
        rows += [f"{t},{o},0", f"{t + 0.05},{o},0.4", f"{t + 0.4},{o},0.4", f"{t + 0.45},{o},0"]
        t += 0.5
    path.write_text("\n".join(rows) + "\n")


def render_js(tmp, name, g):
    geo = tmp / f"{name}.json"
    geo.write_text(json.dumps(g))
    out = tmp / f"{name}.raw"
    subprocess.run(["node", str(ROOT / "web" / "render-node.js"), str(tmp / "c.csv"), str(out), str(geo)], check=True)
    return np.fromfile(out, dtype=np.float32)


def test_one_radius_is_the_cylinder():
    with tempfile.TemporaryDirectory() as d:
        tmp = Path(d)
        control(tmp / "c.csv")
        plain = render_js(tmp, "plain", geometry(None))
        flat = render_js(tmp, "flat", geometry([(0.0, TOP), (LENGTH, TOP)]))
        taper = render_js(tmp, "taper", geometry())
    assert np.array_equal(plain, flat)
    assert not np.array_equal(plain, taper)


def test_engines_agree_on_a_taper():
    with tempfile.TemporaryDirectory() as d:
        tmp = Path(d)
        control(tmp / "c.csv")
        js = render_js(tmp, "taper", geometry())
        exe = tmp / "render"
        subprocess.run(["g++", "-std=c++17", "-O2", "-o", str(exe), str(ROOT / "render" / "render.cpp")], check=True)
        cfg = {"length": LENGTH, "bore_diameter": TOP, "num_holes": 6, "window_length": 4.5, "window_width": 10,
               "window_wall": 2, "window_scale": 0.92, "num_profile": len(PROFILE)}
        for i, (p, dia) in enumerate(zip(POS, DIA), 1):
            cfg |= {f"hole{i}_pos": p, f"hole{i}_dia": dia, f"hole{i}_wall": 0.4}
        for i, (x, dia) in enumerate(PROFILE, 1):
            cfg |= {f"profile{i}_pos": x, f"profile{i}_dia": dia}
        (tmp / "c.cfg").write_text("".join(f"{k} = {v}\n" for k, v in cfg.items()))
        subprocess.run([str(exe), str(tmp / "c.cfg"), str(tmp / "c.csv"), str(tmp / "c.wav")], check=True,
                       capture_output=True)
        cpp = np.frombuffer((tmp / "c.wav").read_bytes()[44:], dtype=np.float32)   # peak-normalised
    # Float and double rounding move the waveforms apart a little, so compare pitches, as the other parity tests do.
    for k in range(3):                                            # the three notes, 0.5 s apart
        span = slice(int((k * 0.5 + 0.2) * 96000), int((k * 0.5 + 0.4) * 96000))
        f_js, f_cpp = (float(np.nanmedian(pitch_track(x[span], 96000, fmin=400, fmax=4000).freqs)) for x in (js, cpp))
        assert abs(cents(f_cpp, f_js)) < 0.5


def test_loader_takes_a_conical_whistle():
    script = """
const m = require('./web/whistle-model.js'), l = require('./web/instrument-loader.js');
Object.assign(global, m);
const f = require('./data/instruments/generation-d.json');
const cone = JSON.parse(JSON.stringify(f));
cone.bore.profile_mm = [[0, 13], [70, 13], [263.4, 10]];
cone.engine.min_engine = '1.6.0';
delete cone.exciter.jet_ramp; delete cone.exciter.jet_ramp_pa;   // which need 1.14.0
const old = l.vwCheckInstrument(cone);
cone.engine.min_engine = '1.12.0'; cone.schema_version = '0.2.15';
const now = l.vwCheckInstrument(cone);
const g = l.vwPageEntry(cone).geometry();
console.log(JSON.stringify({ old, now, profile: g.profile, plain: l.vwPageEntry(f).geometry().profile || null,
  segments: new m.VwWhistle(g, { sampleRate: 96000 }).ns }));
"""
    r = subprocess.run(["node", "-e", script], cwd=ROOT, check=True, capture_output=True, text=True)
    out = json.loads(r.stdout)
    assert any("1.12.0" in p for p in out["old"])
    assert out["now"] == []
    assert out["profile"][-1] == pytest.approx([0.2634, 0.005])
    assert out["plain"] is None
    assert 7 < out["segments"] <= 24


def test_taper_resonates_where_the_impedance_model_says():
    pytest.importorskip("scipy")
    from acoustics import tmm
    from acoustics.whistle import HoleMM, WhistleMM

    script = """
const M = require('./web/whistle-model.js'), g = JSON.parse(process.argv[1]);
const fs = 96000, N = 1 << 16, out = [];
for (const open of [[0,0,0,0,0,0], [0,0,0,1,1,1], [1,1,1,1,1,1]]) {
  const w = new M.VwWhistle(g, { jetGain: 0, noiseGain: 0 });
  open.forEach((o, i) => w.setOpenness(i, o, true));
  w.right.forEach((d, i) => d.write(i ? 0 : 1)); w.left.forEach((d) => d.write(0));
  const x = new Float64Array(N);
  for (let n = 0; n < N; n++) { w.process(); x[n] = w.lOut[0] * Math.exp(-n / 6000) * Math.min(1, n / 20); }
  const mag = (f) => { let re = 0, im = 0, a = 1, b = 0; const c = Math.cos(2*Math.PI*f/fs), s = Math.sin(2*Math.PI*f/fs);
    for (let n = 0; n < N; n++) { re += x[n]*a; im += x[n]*b; const t = a*c - b*s; b = a*s + b*c; a = t; } return Math.hypot(re, im); };
  let top = 0; for (let f = 350; f < 4000; f += 10) top = Math.max(top, mag(f));
  let p2 = mag(346), p1 = mag(348), f = 350;
  for (; f < 4500; f += 2) { const p = mag(f); if (p1 > p2 && p1 >= p && p1 > 0.15 * top) break; p2 = p1; p1 = p; }
  let lo = f - 4, hi = f;
  for (let k = 0; k < 20; k++) { const a = lo + (hi - lo) / 3, b = hi - (hi - lo) / 3; if (mag(a) < mag(b)) lo = a; else hi = b; }
  out.push((lo + hi) / 2);
}
console.log(JSON.stringify(out));
"""
    c = 331.3 * np.sqrt((30 + 273.15) / 273.15) * 0.991     # the real-time model's speed of sound
    air_c = 273.15 * (c / 331.3) ** 2 - 273.15

    def cents_off(profile, bore):
        r = subprocess.run(["node", "-e", script, json.dumps(geometry(profile, bore))], cwd=ROOT, check=True,
                           capture_output=True, text=True)
        w = WhistleMM(LENGTH, bore, [HoleMM(p, d, 0.4) for p, d in zip(POS, DIA)], 4.5, 10.0, 2.0, 0.92, air_c,
                      profile)
        b, h, win, air = w.to_model()
        pred = [tmm.playing_frequencies(b, h, p, win, air, fmin=350, n_registers=1)[0]
                for p in ([0] * 6, [0, 0, 0, 1, 1, 1], [1] * 6)]
        return 1200 * np.log2(np.array(json.loads(r.stdout)) / np.array(pred))

    # The taper is as close to the impedance model as a cylinder is, though it moves the pitches by 70 cents and more.
    assert np.all(np.abs(cents_off(PROFILE, TOP) - cents_off(None, 11.5)) < 5)
