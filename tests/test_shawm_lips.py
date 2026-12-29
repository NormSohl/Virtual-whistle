"""Lips that play a chanter's reed (controls.lips, engine 1.7.0, the shawms): the page and the iPad app's native engine
must play the same notes, a held note must change register with breath or lip and come back, and bad lips are refused.
The instrument is made up here, from the 16 pouces cornemuse without its thumb hole; it is not a real shawm."""
import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
ENGINE = ROOT / "ios/VirtualWoodwinds.swiftpm/VWEngine"


def made_up(dip=(0, 8)):
    f = json.loads((ROOT / "data/instruments/cornemuse-16-g.json").read_text())
    f.update(id="test-shawm", schema_version="0.2.10")
    f["engine"]["min_engine"] = "1.7.0"
    f["meta"].pop("page", None)
    f.pop("drones", None)
    f["holes"] = [h for h in f["holes"] if h["id"] != "Th"]
    c = f["controls"]
    c["holes"] = [h for h in c["holes"] if h["hole"] != "Th"]
    x = f["exciter"]
    row = lambda hz, q, b: [hz, q, x["opening_m"], x["cavity_cm3"], b]
    c["lips"] = {"up": [0.62] * 6 + [0.7, 0.62], "gap": 0.12, "tilt": 0.45, "ms": 12, "dip": list(dip), "low": [0.45, 0.5], "high": [0.8, 0.9],
                 "relaxed": [row(6750, 12, 1)] * 8, "firm": [[1100, 6, 0.0002, 0.05, 1]] * 8}
    f["fingerings"] = {"chart": [{"note": "G4", "pattern": "xxxxxxxx-"}, {"note": "A4", "pattern": "xxxxxxxo-"}]}
    return f


NODE = r"""
const fs = require('fs'), vm = require('vm');
const [page, inst, out] = process.argv.slice(2);
const html = fs.readFileSync(page, 'utf8'), model = html.match(/id="modelSrc">([\s\S]*?)<\/script>/)[1];
const c = { console, URL }; vm.createContext(c);
vm.runInContext(model + '\nthis.check = vwCheckInstrument; this.entry = vwPageEntry;', c);
const f = JSON.parse(fs.readFileSync(inst, 'utf8'));
const cases = [(g) => g, (g) => { g.controls.lips.firm = g.controls.lips.firm.slice(1); }, (g) => { g.controls.lips.gap = 0; }, (g) => { g.controls.lips.dip = [2, 8]; }, (g) => { g.controls.lips.dip = [0, 8, 1.5]; }, (g) => { g.controls.holes[0].sensor = 'T'; }];
const problems = cases.map((fn) => { const g = JSON.parse(JSON.stringify(f)); fn(g); return c.check(g).length; });
const e = c.entry(f), fs96 = 96000, { w } = e.make(fs96);
fs.writeFileSync(out + '/spec.txt', e.native());
// The worklet's control layer isn't needed: breath and lip are set once per 128-frame block, held long enough to settle.
const plan = [[7, 0.3, 0], [6, 0.3, 0], [6, 0.9, 0], [6, 0.3, 0], [6, 0.45, 0.8], [6, 0.4, 0]], y = [], ctl = [];
for (const [k, u, lip] of plan) {
  const h = [0, 0, ...Array.from({ length: 7 }, (_, i) => (i < k ? 0 : 1)), 0, 0, 0];
  for (let i = 0; i < 10; i++) w.setOpenness(i, h[i]);
  for (let b = 0; b < 188; b++) {
    ctl.push([u * 1.25, ...h, lip, 0, 0, 0, '-'].join(' '));
    w.setBreath(u * 1.25); w.setLip(lip);
    for (let i = 0; i < 128; i++) y.push((w.process() + w.process()) / 2);
  }
}
fs.writeFileSync(out + '/control.txt', ctl.join('\n') + '\n');
fs.writeFileSync(out + '/page.raw', Buffer.from(new Float32Array(y).buffer));
console.log(JSON.stringify({ problems, lip: e.lipKind }));
"""


@pytest.mark.parametrize("dip", [(0, 8), (0, 20, 0.3)])   # the third number, damp, is engine 1.9.0
def test_lips_page_and_app(tmp_path, dip):
    np = pytest.importorskip("numpy")
    from analysis.pitch import cents, pitch_track
    cxx = shutil.which("clang++") or shutil.which("g++")
    if not cxx or not shutil.which("node"):
        pytest.skip("needs a C++ compiler and node")
    subprocess.run(["python3", str(ROOT / "web/build.py")], check=True, capture_output=True)
    (tmp_path / "f.json").write_text(json.dumps(made_up(dip)))
    (tmp_path / "t.js").write_text(NODE)
    r = subprocess.run(["node", str(tmp_path / "t.js"), str(ROOT / "web/play.html"), str(tmp_path / "f.json"), str(tmp_path)],
                       check=True, capture_output=True, text=True)
    got = json.loads(r.stdout)
    assert got["lip"] == "register" and got["problems"][0] == 0 and all(n > 0 for n in got["problems"][1:]), got
    subprocess.run([cxx, "-std=c++17", "-O2", "-Wall", "-Werror", f"-I{ENGINE / 'include'}", str(ROOT / "tests/native_engine_harness.cpp"),
                    str(ENGINE / "vw_engine.cpp"), "-o", str(tmp_path / "h")], check=True)
    subprocess.run([str(tmp_path / "h"), str(tmp_path / "spec.txt"), str(tmp_path / "control.txt"), str(tmp_path / "n.raw"), "48000", "128", "32"], check=True)
    page = np.fromfile(tmp_path / "page.raw", np.float32).astype(float)
    app = np.fromfile(tmp_path / "n.raw", np.float32).reshape(-1, 2)[:, 0].astype(float)
    n = 188 * 128
    f = [[np.nanmedian(pitch_track(y[i * n + n // 2:(i + 1) * n - 500], 48000, fmin=200, fmax=2500).freqs) for i in range(6)] for y in (page, app)]
    for a, b in zip(*f):
        assert abs(cents(b, a)) < 2, f
    low = f[1][1]
    for i, ratio in ((2, 2), (3, 1), (4, 2), (5, 1)):
        assert abs(cents(f[1][i], low * ratio)) < 80, (i, f[1])


def test_breath_ramp(tmp_path):
    """controls.lips.ramp (engine 1.8.0): on the same light breath a note low in the ramp sounds and one high in it does not."""
    np = pytest.importorskip("numpy")
    cxx = shutil.which("clang++") or shutil.which("g++")
    if not cxx or not shutil.which("node"):
        pytest.skip("needs a C++ compiler and node")
    subprocess.run(["python3", str(ROOT / "web/build.py")], check=True, capture_output=True)
    f = made_up()
    stop = [0.40, 0.40, 0.38, 0.35, 0.3, 0.25, 0.22, 0.1]
    f["controls"]["lips"]["ramp"] = {"stop": stop, "full": [s + 0.1 for s in stop], "floor": [0.2] * 8}
    (tmp_path / "f.json").write_text(json.dumps(f))
    (tmp_path / "t.js").write_text(NODE.replace("[[7, 0.3, 0], [6, 0.3, 0], [6, 0.9, 0], [6, 0.3, 0], [6, 0.45, 0.8], [6, 0.4, 0]]", "[[7, 0.25, 0], [2, 0, 0], [2, 0.25, 0], [2, 0.55, 0]]")
                                    .replace("(g) => { g.controls.lips.dip = [2, 8]; }", "(g) => { g.controls.lips.ramp.full[3] = 0.1; }"))
    r = subprocess.run(["node", str(tmp_path / "t.js"), str(ROOT / "web/play.html"), str(tmp_path / "f.json"), str(tmp_path)], check=True, capture_output=True, text=True)
    p = json.loads(r.stdout)["problems"]
    assert p[0] == 0 and all(n > 0 for n in p[1:]), p
    subprocess.run([cxx, "-std=c++17", "-O2", f"-I{ENGINE / 'include'}", str(ROOT / "tests/native_engine_harness.cpp"), str(ENGINE / "vw_engine.cpp"), "-o", str(tmp_path / "h")], check=True)
    subprocess.run([str(tmp_path / "h"), str(tmp_path / "spec.txt"), str(tmp_path / "control.txt"), str(tmp_path / "n.raw"), "48000", "128", "32"], check=True)
    n = 188 * 128
    for y in (np.fromfile(tmp_path / "page.raw", np.float32).astype(float), np.fromfile(tmp_path / "n.raw", np.float32).reshape(-1, 2)[:, 0].astype(float)):
        lv = [np.std(y[i * n + n // 2:(i + 1) * n - 500]) for i in range(4)]
        assert lv[0] > 50 * lv[2] and lv[3] > 50 * lv[2], lv


def test_app_refuses_half_a_set_of_lips():
    src = (ENGINE / "vw_engine.cpp").read_text()
    assert re.search(r"lips\.rows != 8", src)
