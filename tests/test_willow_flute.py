"""Willow flutes in D and C (web/whistle-model.js willowFluteD, willowFluteC): no finger holes, the bell sensor stops the foot.

Checks with the model itself (node): every chart note sounds at the middle of its breath band, within 50 cents of its
name (the natural scale's 7th, 11th and 13th harmonics sit up to ~48 cents off equal temperament); stopping the foot
drops the pipe an octave; an open foot is exactly the pre-willow open end, so every other instrument is unchanged; and
the loader turns away a file whose foot has no sensor of its own or a bad curve. Skips without node.
"""
import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent


def run(js, key="D"):
    if not shutil.which("node"):
        pytest.skip("node not installed")
    env = dict(os.environ, WILLOW=key)
    r = subprocess.run(["node", "-e", js], cwd=ROOT, env=env, capture_output=True, text=True, timeout=600)
    assert r.returncode == 0, r.stdout + r.stderr
    return json.loads(r.stdout)


@pytest.mark.parametrize("key", ["D", "C"])
def test_chart_notes_sound_in_their_bands(key):
    out = run("""
      const T = require('./tune/willow_flute.js');
      const res = T.CHART.map(([note, foot, [lo, hi]]) => {
        const b = (lo + Math.min(hi, 1.25)) / 2, [r] = T.sweep(foot === 'x' ? 1 : 0, T.DEF, [b]);
        return [note, r.f ? (69 + 12 * Math.log2(r.f / 440) - T.noteMidi(note)) * 100 : null];
      });
      console.log(JSON.stringify(res));""", key)
    for note, cents in out:
        assert cents is not None and abs(cents) < 50, (note, cents)


@pytest.mark.parametrize("key", ["D", "C"])
def test_stopped_foot_is_an_octave_down(key):
    # The lowest stable notes: open h2 (D5 or C5) and stopped h3 (A4 or G4) a fifth below it; stopped f0 = open f0 / 2.
    out = run("""
      const T = require('./tune/willow_flute.js');
      const [o] = T.sweep(0, T.DEF, [0.237]), [s] = T.sweep(1, T.DEF, [0.194]);
      console.log(JSON.stringify([o.f / 2, s.f / 3]));""", key)
    open_f0, stopped_f0 = out
    ratio_cents = 1200 * __import__("math").log2(open_f0 / stopped_f0)
    assert abs(ratio_cents - 1200) < 40, ratio_cents


def test_open_foot_is_the_old_open_end():
    out = run("""
      const M = require('./web/whistle-model.js');
      const a = new M.VwWhistle(M.vwGenerationD(), { sampleRate: 96000 }), b = new M.VwWhistle(M.vwGenerationD(), { sampleRate: 96000 });
      b.setFootCover(0.7, true); b.setFootCover(0, true);
      let d = 0; a.setBreath(0.3); b.setBreath(0.3);
      for (let i = 0; i < 20000; i++) d = Math.max(d, Math.abs(a.process() - b.process()));
      console.log(JSON.stringify(d));""")
    assert out == 0


def test_loader_checks_the_foot():
    out = run("""
      const fs = require('fs'), L = require('./web/instrument-loader.js');
      const f = JSON.parse(fs.readFileSync('data/instruments/willow-flute-d.json', 'utf8'));
      const bad = (edit) => { const g = JSON.parse(JSON.stringify(f)); edit(g); return L.vwCheckInstrument(g).length > 0; };
      console.log(JSON.stringify({ good: L.vwCheckInstrument(f), thumb: bad((g) => { g.controls.foot.sensor = 'T'; }),
        curve: bad((g) => { g.controls.foot.curve = [[0, 0], [0, 1]]; }), range: bad((g) => { g.controls.foot.curve[1][1] = 1.5; }),
        power: bad((g) => { g.exciter.breath_power = 0; }), oldEngine: f.engine.min_engine }));""")
    assert out["good"] == []
    assert out["thumb"] and out["curve"] and out["range"] and out["power"]
    assert out["oldEngine"] == "1.3.0"


def test_squared_breath_plays_the_same_pressures():
    # Norm 2026-12-19, wider breath for the low notes: pressure = 2400 Pa x breath^2. At breath b it is the old linear
    # 3000 Pa flute at b^2 / 1.25, so the model plays exactly as before; only where each note sits on the breath moved.
    out = run("""
      const M = require('./web/whistle-model.js');
      const a = new M.VwWhistle(M.vwWillowFluteD(), Object.assign({ sampleRate: 96000 }, M.VW_WILLOW_D_SETTINGS));
      const b = new M.VwWhistle(M.vwWillowFluteD(), { sampleRate: 96000, maxPressurePa: 3000, wallLoss: 1 });
      let d = 0, pk = 0;
      for (let i = 0; i < 96000; i++) {
        const br = 0.2 + 0.6 * i / 96000;
        if (i % 32 === 0) { a.setBreath(br); b.setBreath(br * br / 1.25); }
        const x = a.process(), y = b.process(); d = Math.max(d, Math.abs(x - y)); pk = Math.max(pk, Math.abs(y));
      }
      console.log(JSON.stringify(d / pk));""")
    assert out < 1e-6, out


def test_c_flute_is_a_whole_tone_below_d():
    # The C flute is the D flute scaled by 2^(2/12): its open h4 sounds 200 cents below the D flute's at the same breath.
    out = run("""
      const T = require('./tune/willow_flute.js'), M = require('./web/whistle-model.js');
      const d = Object.assign({}, M.VW_WILLOW_D, { settings: M.VW_WILLOW_D_SETTINGS });
      const c = Object.assign({}, M.VW_WILLOW_C, { settings: M.VW_WILLOW_C_SETTINGS });
      const [a] = T.sweep(0, d, [0.474]), [b] = T.sweep(0, c, [0.474]);
      console.log(JSON.stringify(1200 * Math.log2(a.f / b.f)));""")
    assert abs(out - 200) < 15, out
