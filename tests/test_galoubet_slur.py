"""The galoubet's slur across its register break (Norm, 2027-01-01: "Have to tongue to keep it stable"): from G#6
(all open) to A6 (all closed) and back must land on the right note without tonguing, on both galoubet versions."""
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent

JS = r"""
const wm = require(process.argv[1]);
const I = wm.VW_INSTRUMENTS[process.argv[2]], sr = 96000, steps = wm.vwFingerSteps(sr);
const w = new wm.VwWhistle(I.geometry(), I.settings), h = [0, 0, 0];
let tgt = [0, 0, 0], y = [], b = 0, tb = 0;
function run(sec) {
  for (let i = 0; i < sec * sr; i++) {
    if (i % 256 === 0) { const d = tb - b, s = (256 / sr / 0.008) * Math.max(0.3, d > 0 ? tb : b); b += Math.abs(d) <= s ? d : Math.sign(d) * s; w.setBreath(b); }
    for (let k = 0; k < 3; k++) if (tgt[k] !== h[k]) { h[k] = wm.vwFingerStep(h[k], tgt[k], steps); w.setOpenness(k, h[k]); }
    y.push(w.process());
  }
}
// Frequency of the last 40 ms, from upward zero crossings of the autocorrelation peak.
function pitch() {
  const x = y.slice(-4096), N = 1024; let best = 0, lag = 0;
  const r = (L) => { let s = 0, a = 0, c = 0; for (let i = 0; i < N * 3; i++) { s += x[i] * x[i + L]; a += x[i] * x[i]; c += x[i + L] * x[i + L]; } return s / Math.sqrt(a * c); };
  const v = []; for (let L = 24; L <= 200; L++) v.push([L, r(L)]);
  const top = Math.max(...v.map((p) => p[1]));
  for (let i = 1; i < v.length - 1; i++) if (v[i][1] > 0.85 * top && v[i][1] >= v[i - 1][1] && v[i][1] >= v[i + 1][1]) return sr / v[i][0];
  return 0;
}
const out = [];
// Up: G#6 tongued at breath 0.44, then close all three.
tgt = [1, 1, 1]; for (let k = 0; k < 3; k++) { h[k] = 1; w.setOpenness(k, 1, true); }
tb = 0.44; run(0.35); out.push(pitch()); tgt = [0, 0, 0]; run(0.3); out.push(pitch());
// Down: breath up to 0.52 on the A, then open all three.
tb = 0.52; run(0.2); out.push(pitch()); tgt = [1, 1, 1]; run(0.3); out.push(pitch());
console.log(out.join(' '));
"""


@pytest.mark.parametrize("inst", ["galoubetFabre", "galoubetFabreMeasured"])
def test_slur_across_the_register_break(inst):
    r = subprocess.run(["node", "-e", JS, str(ROOT / "web/whistle-model.js"), inst], check=True, capture_output=True, text=True)
    g1, a1, a2, g2 = (float(v) for v in r.stdout.split())
    for f, want in ((g1, 1661.2), (a1, 1760.0), (a2, 1760.0), (g2, 1661.2)):
        assert abs(f / want - 1) < 0.035, (f, want)
