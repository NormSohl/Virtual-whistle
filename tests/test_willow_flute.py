"""Willow flute in D (web/whistle-model.js willowFluteD): no finger holes, the bell sensor stops the foot.

Checks with the model itself (node): every chart note sounds at the middle of its breath band, within 50 cents of its
name (the natural scale's 7th, 11th and 13th harmonics sit up to ~48 cents off equal temperament); stopping the foot
drops the pipe an octave; an open foot is exactly the pre-willow open end, so every other instrument is unchanged; and
the loader turns away a file whose foot has no sensor of its own or a bad curve. Skips without node.
"""
import json
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent


def run(js):
    if not shutil.which("node"):
        pytest.skip("node not installed")
    r = subprocess.run(["node", "-e", js], cwd=ROOT, capture_output=True, text=True, timeout=600)
    assert r.returncode == 0, r.stdout + r.stderr
    return json.loads(r.stdout)


def test_chart_notes_sound_in_their_bands():
    out = run("""
      const T = require('./tune/willow_flute.js'), M = require('./web/whistle-model.js');
      const res = M.VW_WILLOW_D_CHART.map(([note, foot, [lo, hi]]) => {
        const b = (lo + Math.min(hi, 1.25)) / 2, [r] = T.sweep(foot === 'x' ? 1 : 0, T.DEF, [b]);
        return [note, r.f ? (69 + 12 * Math.log2(r.f / 440) - T.noteMidi(note)) * 100 : null];
      });
      console.log(JSON.stringify(res));""")
    for note, cents in out:
        assert cents is not None and abs(cents) < 50, (note, cents)


def test_stopped_foot_is_an_octave_down():
    # The lowest stable notes: open h2 (D5) and stopped h3 (A4) a fifth below it; stopped f0 = open f0 / 2.
    out = run("""
      const T = require('./tune/willow_flute.js');
      const [o] = T.sweep(0, T.DEF, [0.045]), [s] = T.sweep(1, T.DEF, [0.03]);
      console.log(JSON.stringify([o.f / 2, s.f / 3]));""")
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
        oldEngine: f.engine.min_engine }));""")
    assert out["good"] == []
    assert out["thumb"] and out["curve"] and out["range"]
    assert out["oldEngine"] == "1.2.0"
