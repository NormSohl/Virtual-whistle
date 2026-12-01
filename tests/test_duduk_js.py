"""The play page's duduk (web/reed-model.js) against the C++ engine (dsp/reed.hpp), and its control layer.

Runs the JS with node, or with macOS JavaScriptCore (jsc) where node isn't installed; skips without either.
"""
import json
import shutil
import subprocess
import tempfile
from pathlib import Path

import numpy as np
import pytest

from analysis.pitch import cents, pitch_track
from render import duduk as d

ROOT = Path(__file__).resolve().parent.parent
JSC = "/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc"


def js_runner():
    if shutil.which("node"):
        return ["node"]
    if Path(JSC).exists():
        return [JSC]
    pytest.skip("no JavaScript engine (node or jsc)")


def run_js(body: str) -> str:
    src = "\n".join((ROOT / f).read_text() for f in ("web/whistle-model.js", "web/reed-model.js"))
    src += "\nconst out = (typeof print === 'function' && typeof console === 'undefined') ? print : console.log;\n" + body
    with tempfile.TemporaryDirectory() as tmp:
        f = Path(tmp) / "t.js"
        f.write_text(src)
        return subprocess.run(js_runner() + [str(f)], check=True, capture_output=True, text=True).stdout


ROWS = d.scale_rows([0, 3, 6, 10], breath=0.55)


def js_render(rows, sr=96000, preset="VW_DUDUK_A"):
    """Same interpolation as render_reed: holes every sample, breath/embouchure every 32 samples."""
    body = f"""
const rows = {json.dumps(rows)};
const m = new VwReedInstrument(vwDudukGeometry({preset}), VW_REED_DEFAULT, {{ sampleRate: {sr} }});
const sr = {sr}, n = Math.floor(rows[rows.length - 1][0] * sr), y = [];
let r = 0;
for (let i = 0; i < n; i++) {{
  const t = i / sr;
  while (r + 1 < rows.length - 1 && rows[r + 1][0] <= t) r++;
  const A = rows[r], B = rows[r + 1], span = B[0] - A[0];
  let u = span > 0 ? (t - A[0]) / span : 0; u = Math.max(0, Math.min(1, u));
  for (let h = 0; h < 10; h++) m.setOpenness(h, A[1 + h] + (B[1 + h] - A[1 + h]) * u);
  if (i % 32 === 0) {{ m.setBreath(A[11] + (B[11] - A[11]) * u); m.setEmbouchure(A[12] + (B[12] - A[12]) * u, A[13] + (B[13] - A[13]) * u); }}
  y.push(m.process().toPrecision(7));
}}
out(y.join('\\n'));
"""
    return np.array([float(v) for v in run_js(body).split()])


def test_js_duduk_matches_cpp():
    x_cpp, sr = d.render(d.config(d.load_preset()), ROWS)
    x_js = js_render(ROWS)
    n = min(len(x_cpp), len(x_js))
    x_cpp, x_js = x_cpp[:n], x_js[:n]
    for k in range(4):
        a, b = int((k * d.HOLD + 0.5) * sr), int((k * d.HOLD + 0.95) * sr)
        fc = np.nanmedian(pitch_track(x_cpp[a:b], sr, fmin=60, fmax=2000, frame_s=0.06).freqs)
        fj = np.nanmedian(pitch_track(x_js[a:b], sr, fmin=60, fmax=2000, frame_s=0.06).freqs)
        assert abs(cents(fj, fc)) < 0.5, (k, fc, fj)
        lc, lj = np.std(x_cpp[a:b]), np.std(x_js[a:b])
        assert abs(20 * np.log10(lj / lc)) < 0.5, (k, lc, lj)


def test_js_preset_matches_the_fitted_preset():
    js = json.loads(run_js("out(JSON.stringify(VW_DUDUK_A));"))
    p = d.load_preset()
    assert js["reedLength"] == p["reed_length"] and js["reedVolume"] == p["reed_volume"]
    assert js["holeDia"] == p["hole_dia"] and js["holeShift"] == p["hole_shift"]
    assert js["holePos"] == d.HOLE_POS
    assert js["lipFreqScale"] == p["lip_freq_scale"] and js["lipDepths"] == p["lip_depths_cents"]
    assert js["rawPeak"] == p["raw_peak"]


def test_breath_map_and_lip_layer():
    res = json.loads(run_js("""
const v = new VwDuduk(96000);
const b = [0, 0.025, 0.05, 0.6, 1.25, 2].map(vwDudukBreath);
const inv = [0.3, 0.5, 1.0].map((x) => vwDudukBreath(vwDudukPageBreath(x)));
v.setOpenness(9, 1); v.setOpenness(8, 1);        // B: bottom two open
const fing = v.fingering();
v.setLip(-1); const down = [v.openScale, v.freqScale];
v.setLip(0.5); const up = [v.openScale, v.freqScale];
v.setLip(0); const rest = [v.openScale, v.freqScale];
out(JSON.stringify({ b, inv, fing, down, up, rest }));
"""))
    assert res["b"][0] == 0 and res["b"][1] < 0.3 and abs(res["b"][2] - 0.30) < 1e-9
    assert res["b"][4] == 1.0 and res["b"][5] == 1.0
    assert np.allclose(res["inv"], [0.3, 0.5, 1.0])
    assert res["fing"] == 2
    assert res["down"] == [1, d.load_preset()["lip_freq_scale"][2][3]]   # B at -200 cents
    assert res["up"] == [0.75, 1] and res["rest"] == [1, 1]


def test_lip_bends_every_note_about_the_same():
    src = (ROOT / "web/pitch-tracker.js").read_text() + r"""
const sr = 96000, res = [];
for (const n of [0, 5, 10]) {
  const row = [];
  for (const L of [0, -0.5, -1]) {
    const w = new VwDuduk(sr);
    for (let i = 0; i < 10; i++) w.setOpenness(i, i >= 10 - n ? 1 : 0, true);
    const tr = new VwPitchTracker(sr, { fmin: 60, fmax: 1500, window: 0.02 });
    const blk = 128, buf = new Float32Array(blk), fs = [];
    for (let b = 0; b < Math.round(0.7 * sr / blk); b++) {
      w.setBreath(vwDudukPageBreath(0.5)); w.setLip(L);
      for (let k = 0; k < blk; k++) buf[k] = 0.01 * w.process();
      tr.push(buf, 1);
      if (b * blk > 0.4 * sr && tr.gate) fs.push(tr.f);
    }
    fs.sort((a, b) => a - b); row.push(fs[Math.floor(fs.length / 2)] || 0);
  }
  res.push(row);
}
out(JSON.stringify(res));
"""
    for f0, half, full in json.loads(run_js(src)):
        assert abs(cents(half, f0) + 100) < 10 and abs(cents(full, f0) + 200) < 15, (f0, half, full)


# ---------------------------------------------------------------- the extended duduk (VW_DUDUK_X)
X_PRESET = ROOT / "tune/presets/duduk_x.json"


def test_js_extended_preset_matches_the_fitted_preset():
    js = json.loads(run_js("out(JSON.stringify(VW_DUDUK_X));"))
    p = json.loads(X_PRESET.read_text())
    assert js["reedLength"] == p["reed_length"] and js["reedVolume"] == p["reed_volume"] and js["length"] == p["length"]
    assert js["holeDia"] == p["hole_dia"] and js["holeShift"] == p["hole_shift"] and js["holePos"] == d.HOLE_POS
    assert js["lipFreqScale"] == p["lip_freq_scale"] and js["lipDepths"] == p["lip_depths_cents"]
    assert js["rawPeak"] == p["raw_peak"]
    assert js["chart"] == [[c["name"], c["pattern"]] for c in p["chart"]]
    assert js["lipFork"] == p["lip_fork_scale"]


def test_js_extended_matches_cpp_on_forks():
    from tune.fit_duduk_x import holes
    pats = ["x1111111", "x1110111", "x0111111", "h1111111"]   # E3 and three forks
    rows, t = [], 0.0
    for pat in pats:
        o = holes(pat)
        rows += [[t] + o + [0.55, 1, 1], [t + d.HOLD - 0.001] + o + [0.55, 1, 1]]
        t += d.HOLD
    x_cpp, sr = d.render(d.config(json.loads(X_PRESET.read_text())), rows)
    x_js = js_render(rows, preset="VW_DUDUK_X")
    for k in range(len(pats)):
        a, b = int((k * d.HOLD + 0.5) * sr), int((k * d.HOLD + 0.95) * sr)
        fc = np.nanmedian(pitch_track(x_cpp[a:b], sr, fmin=60, fmax=2000, frame_s=0.06).freqs)
        fj = np.nanmedian(pitch_track(x_js[a:b], sr, fmin=60, fmax=2000, frame_s=0.06).freqs)
        assert abs(cents(fj, fc)) < 0.5, (pats[k], fc, fj)


def test_lip_bends_extended_forks_about_the_same():
    src = (ROOT / "web/pitch-tracker.js").read_text() + r"""
const sr = 96000, res = [];
const th = { x: [0, 0], h: [0, 1], o: [1, 1] };
for (const pat of ['x1111111', 'x1111011', 'x1110111', 'x1011111', 'x0111111', 'h1111111', 'o0000000']) {
  const o = [...th[pat[0]], ...[...pat.slice(1)].map((c) => (c === '1' ? 0 : 1)), 0];
  const row = [];
  for (const L of [0, -0.5, -1]) {
    const w = new VwDuduk(sr, VW_DUDUK_X);
    for (let i = 0; i < 10; i++) w.setOpenness(i, o[i], true);
    const tr = new VwPitchTracker(sr, { fmin: 60, fmax: 1500, window: 0.02 });
    const blk = 128, buf = new Float32Array(blk), fs = [];
    for (let b = 0; b < Math.round(0.7 * sr / blk); b++) {
      w.setBreath(vwDudukPageBreath(0.5)); w.setLip(L);
      for (let k = 0; k < blk; k++) buf[k] = 0.01 * w.process();
      tr.push(buf, 1);
      if (b * blk > 0.4 * sr && tr.gate) fs.push(tr.f);
    }
    fs.sort((a, b) => a - b); row.push(fs[Math.floor(fs.length / 2)] || 0);
  }
  res.push([pat, ...row]);
}
out(JSON.stringify(res));
"""
    res = json.loads(run_js(src))
    print(*(f"{p} {cents(h, f0):+.0f} {cents(f, f0):+.0f}" for p, f0, h, f in res), sep="\n")
    for pat, f0, half, full in res:
        assert abs(cents(half, f0) + 100) < 10 and abs(cents(full, f0) + 200) < 25, (pat, f0, half, full)
