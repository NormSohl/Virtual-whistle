"""Saxophones (controls.sax, engine 1.10.0): the page and the iPad app's native engine play the same notes, the thumb's octave
key raises a note an octave and brings it back, a slow swell keeps the low octave, and bad settings are refused.
The instrument is made up here: a plain cone with evenly sized holes, not a real or tuned saxophone."""
import json
import math
import shutil
import subprocess
from pathlib import Path

import pytest

from test_shawm_lips import NODE, ROOT, ENGINE


def made_up():
    f = json.loads((ROOT / "data/instruments/cornemuse-16-g.json").read_text())
    f.update(id="test-sax", schema_version="0.2.13")
    f["engine"]["min_engine"] = "1.10.0"
    f["meta"].pop("page", None)
    f.pop("drones", None)
    r1, a = 0.0041, 0.0304
    dia = lambda x: 2 * (r1 + a * x / 1000) * 1000
    f["bore"] = {"origin": "neck", "profile_mm": [[0, dia(0)], [530, dia(530)], [585, 80]], "max_step_mm": 12}
    names = [("OH", 26, 2.0, {"octave": "high"}), ("OL", 118, 2.4, {"octave": "low"}), ("C2", 160, 0, {"sensors": ["L1", "L2"], "octave": "shut"}), ("P1", 184, 0, {"sensor": "L1"}),
             ("P2", 195, 0, {"sensor": "L2"}), ("P3", 230, 0, {"sensor": "L3"}), ("Fs", 280, 0, {"sensors": ["R1", "R2", "R3"]}), ("P4", 293, 0, {"sensor": "R1"}),
             ("P5", 324, 0, {"sensor": "R2"}), ("P6", 341, 0, {"sensor": "R3"}), ("P7", 399, 0, {"sensor": "R4"}), ("V1", 467, 0, {"fixed": 1}), ("V2", 555, 0, {"fixed": 1})]
    f["holes"] = [{"id": n, "pos_mm": x, "dia_mm": d or 0.51 * dia(x), "chimney_mm": 4, "side": "front"} for n, x, d, _ in names]
    f["exciter"].update(opening_m=0.00066, stiffness_pa_per_m=9700 / 0.00066, resonance_hz=1450, q=2.3, width_m=0.007, cavity_cm3=2.0, staple_area_m2=0, recovery=0)
    f["controls"] = {"holes": [{"hole": n, **c} for n, _, _, c in names], "breath": f["controls"]["breath"],
                     "sax": {"octave_key": "covered", "high_from": "L3", "semitones": [13, 12, 11, 9, 7, 6, 5, 4, 2, 0], "cavity_low": [1] * 10, "cavity_high": [1.15] * 10,
                             "onset": [0.1, 0.05], "breath": [0.475, 0.59], "breath_slope": 0.004, "attack_ms": 7, "release_ms": 17, "dip": [15, 0.3], "rest_damp": 0.6,
                             "bend": [0.06, 0.14], "level_min": 0.2}}
    f["fingerings"] = {"chart": [{"note": "C4", "pattern": "oxxxxxxx-"}, {"note": "D5", "pattern": "xxxxxxxo-"}]}
    return f


def test_sax_page_and_app(tmp_path):
    np = pytest.importorskip("numpy")
    from analysis.pitch import cents, pitch_track
    cxx = shutil.which("clang++") or shutil.which("g++")
    if not cxx or not shutil.which("node"):
        pytest.skip("needs a C++ compiler and node")
    subprocess.run(["python3", str(ROOT / "web/build.py")], check=True, capture_output=True)
    (tmp_path / "f.json").write_text(json.dumps(made_up()))
    a, b = NODE.index("const cases"), NODE.index("const problems")
    js = NODE[:a] + """const cases = [(g) => g, (g) => { g.controls.sax.semitones.pop(); }, (g) => { g.controls.sax.onset = [0.05, 0.1]; }, (g) => { g.controls.holes[0].octave = 'low'; },
      (g) => { g.controls.holes[4].sensor = 'T'; }, (g) => { g.controls.sax.octave_key = 'up'; }];\n""" + NODE[b:]
    a, b = js.index("const plan"), js.index("fs.writeFileSync(out + '/control.txt'")
    # [fingers down, octave key, breath, seconds of swell]
    js = js[:a] + """const plan = [[6, 0, 0.5, 0], [6, 1, 0.5, 0], [6, 0, 0.5, 0], [3, 0, 0.4, 0], [3, 1, 0.4, 0], [3, 1, 0, 0], [6, 0, 0.6, 0.4]], y = [], ctl = [];
for (const [k, o, u, swell] of plan) {
  const h = [o ? 0 : 1, o ? 0 : 1, ...Array.from({ length: 7 }, (_, i) => (i < k ? 0 : 1)), 0, 0, 0];
  for (let i = 0; i < 10; i++) w.setOpenness(i, h[i]);
  for (let b = 0; b < 188; b++) {
    const p = swell ? u * Math.min(1, b * 128 / 48000 / swell) : u;
    ctl.push([p * 1.25, ...h, 0, 0, 0, 0, '-'].join(' ')); w.setBreath(p * 1.25); w.setLip(0);
    for (let i = 0; i < 128; i++) y.push((w.process() + w.process()) / 2);
  }
}
""" + js[b:]
    (tmp_path / "t.js").write_text(js)
    r = subprocess.run(["node", str(tmp_path / "t.js"), str(ROOT / "web/play.html"), str(tmp_path / "f.json"), str(tmp_path)], check=True, capture_output=True, text=True)
    p = json.loads(r.stdout)["problems"]
    assert p[0] == 0 and all(n > 0 for n in p[1:]), p
    subprocess.run([cxx, "-std=c++17", "-O2", "-Wall", "-Werror", f"-I{ENGINE / 'include'}", str(ROOT / "tests/native_engine_harness.cpp"), str(ENGINE / "vw_engine.cpp"), "-o", str(tmp_path / "h")], check=True)
    subprocess.run([str(tmp_path / "h"), str(tmp_path / "spec.txt"), str(tmp_path / "control.txt"), str(tmp_path / "n.raw"), "48000", "128", "32"], check=True)
    page = np.fromfile(tmp_path / "page.raw", np.float32).astype(float)
    app = np.fromfile(tmp_path / "n.raw", np.float32).reshape(-1, 2)[:, 0].astype(float)
    n = 188 * 128
    for y in (page, app):
        hz = [np.nanmedian(pitch_track(y[i * n + n // 2:(i + 1) * n - 500], 48000, fmin=200, fmax=1500).freqs) if i != 5 else math.nan for i in range(7)]
        for i, want in enumerate((293.66, 587.33, 293.66, 392.0, 784.0, None, 293.66)):
            if want:
                assert abs(cents(hz[i], want)) < 90, (i, hz)
        assert np.std(y[5 * n + n // 2:6 * n]) < 0.01 * np.std(y[4 * n + n // 2:5 * n])   # no breath, no sound
