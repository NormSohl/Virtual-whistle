"""The iPad app reads the WARBL itself (dsp/warbl.hpp, through vw_warbl in the native engine), so it must turn
every message into the same whistle controls the play page does (web/warbl-stream.js and the page's
onStreamMessage / onMidi), and the engine must play those controls exactly as if the page had sent them."""
import json
import shutil
import subprocess
from pathlib import Path

import numpy as np
import pytest

ROOT = Path(__file__).resolve().parents[1]
ENGINE = ROOT / "ios/VirtualWoodwinds.swiftpm/VWEngine"

# Messages packed as the firmware packs them, and the controls the page makes of them.
JS = r"""
const WS = require(process.argv[1]);
function pack(fields) {
  const out = []; let bitsInByte = 0;
  for (const [value, bits] of fields) {
    for (let b = bits - 1; b >= 0; b--) {
      if (bitsInByte === 0) out.push(0);
      out[out.length - 1] |= (Math.floor(value / 2 ** b) & 1) << (6 - bitsInByte);
      bitsInByte = (bitsInByte + 1) % 7;
    }
  }
  return out;
}
const msg = (type, fields) => [0xF0, 0x00, 0x03, 0x0F, 0x03, type, ...pack(fields), 0xF7];
const BITS = [7, 6, 5, 4, 3, 2, 1], MAX = 1.25;
const baseline = [10, 20, 30, 40, 50, 60, 70, 80, 90];
const covered = [10, 420, 530, 640, 750, 860, 970, 1000, 900];
const ambient = 1600;
const info = msg(0x10, [[48, 16], ...baseline.map((v) => [v, 16]), ...covered.map((v) => [v, 16]), [400, 16], [2, 16], [3, 16], [2, 16], [ambient, 16]]);
const frame = (seq, holes, p) => msg(0x01, [[seq, 14], [seq * 64, 21], ...holes.map((h) => [h, 10]), [p, 14],
  [0, 16], [0, 16], [0, 16], [0, 16], [0, 9], [0, 7]]);
const batch = (seq, list) => msg(0x02, [[seq, 14], [1000, 21], [1000 + 64 * (list.length - 1), 21], [list.length, 5],
  [0, 16], [0, 16], [0, 16], [0, 16], [1, 7], ...list.flatMap(([hs, p]) => [[p, 14], ...hs.map((h) => [h, 10])])]);
const hex = (d) => d.map((b) => b.toString(16).padStart(2, '0')).join('');

// The page: onStreamMessage with info, freshest sample.
function pageStream(d, cfg) {
  const t = WS.messageType(d);
  if (t === null || t === WS.INFO) return null;
  const m = t === WS.FRAME ? WS.decodeFrame(d) : WS.decodeBatch(d);
  const f = m.samples[m.samples.length - 1], inf = WS.decodeInfo(info);
  const open = BITS.map((bit) => 1 - WS.coverage(inf, f.holes[bit], bit));
  const pa = WS.gatePa(Math.max(0, WS.pressurePa(inf, f.pressure)), cfg.gate) * cfg.gain;
  return [...open, Math.min(MAX, pa / 1500), WS.coverage(inf, f.holes[8], 8), WS.coverage(inf, f.holes[0], 0)];   // thumb, bell
}
const out = { stream: [], cc: [] };
const cfgs = [{ gain: 0.75, gate: 8 }, { gain: 0.75 / 1.5, gate: 8 }, { gain: 0.75, gate: 12 }];
const rnd = (() => { let s = 7; return () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648; })();
const add = (list, src, cfg, d, expect) => list.push({ line: `${src} ${cfg.gain} ${cfg.gate} ${MAX} ${hex(d)}`, expect });

// Stream: a frame before calibration changes nothing; then frames and batches; another input and other SysEx
// are ignored.
add(out.stream, 1, cfgs[0], frame(1, baseline, ambient + 500), null);
add(out.stream, 1, cfgs[0], info, null);
let seq = 2;
for (let k = 0; k < 60; k++) {
  const cfg = cfgs[k % 3];
  const hs = covered.map((c, i) => Math.round(baseline[i] - 30 + rnd() * (c - baseline[i] + 60)));
  const pa = [0, 3, 8.5, 10, 15, 17, 30, 400, 3000][k % 9] + rnd();
  const p = Math.max(0, Math.round(ambient + pa * 2.184 - (k % 11 === 0 ? 40 : 0)));
  if (k % 5 === 4) {
    const list = [[hs.map((h) => Math.max(0, h - 5)), p], [hs, p]];
    const d = batch(seq % 16384, list); seq += 2;
    add(out.stream, 1, cfg, d, pageStream(d, cfg));
  } else {
    const d = frame(seq++ % 16384, hs.map((h) => Math.max(0, Math.min(1023, h))), Math.min(16383, p));
    add(out.stream, 1, cfg, d, pageStream(d, cfg));
  }
  if (k === 10) add(out.stream, 2, cfg, frame(9, baseline, ambient + 900), null);              // second input
  if (k === 20) add(out.stream, 1, cfg, [0xF0, 0x7D, 0x01, 0x02, 0xF7], null);                // not ours
  if (k === 30) add(out.stream, 1, cfg, [0xB6, 115, 0], null);                                // CCs once streaming
}

// Older firmware: Config Tool CCs on channel 7 (onMidi).
let msb = 0, lsb = 0, amb = null; const holes = [1, 1, 1, 1, 1, 1, 1]; let breath = 0, thumb = 1, bell = 1;
const ccCfg = cfgs[1];
const cc = (d1, d2) => {
  let changed = false;
  if (d1 === 114) msb = d2;
  else if (d1 === 115) { const c = (msb << 7) | d2; BITS.forEach((bit, i) => { holes[i] = 1 - ((c >> bit) & 1); }); thumb = (c >> 8) & 1; bell = c & 1; changed = true; }
  else if (d1 === 116) lsb = d2;
  else if (d1 === 118) {
    const sensor = (d2 << 7) | lsb; if (amb === null) amb = sensor;
    breath = Math.max(0, Math.min(MAX, WS.gatePa(Math.max(0, (sensor - amb) * 100 / 13.65), ccCfg.gate) * ccCfg.gain / 1500)); changed = true;
  }
  add(out.cc, 1, ccCfg, [0xB6, d1, d2], changed ? [...holes, breath, thumb, bell] : null);
};
cc(116, 40); cc(118, 3);                       // ambient 424
cc(114, 1); cc(115, 0b1010101);
for (let k = 0; k < 40; k++) {
  cc(114, Math.floor(rnd() * 4)); cc(115, Math.floor(rnd() * 128));
  const s = 424 + Math.floor(rnd() * 600); cc(116, s & 127); cc(118, s >> 7);
}
add(out.cc, 1, ccCfg, [0xB5, 115, 3], null);   // another channel
console.log(JSON.stringify(out));
"""


@pytest.fixture(scope="module")
def harness(tmp_path_factory):
    cxx = shutil.which("clang++") or shutil.which("g++")
    if not cxx:
        pytest.skip("no C++ compiler")
    exe = tmp_path_factory.mktemp("wn") / "harness"
    subprocess.run([cxx, "-std=c++17", "-O2", "-Wall", "-Werror", f"-I{ENGINE / 'include'}", f"-I{ENGINE}",
                    str(ROOT / "tests/warbl_native_harness.cpp"), str(ENGINE / "vw_engine.cpp"), "-o", str(exe)], check=True)
    return exe


@pytest.fixture(scope="module")
def cases():
    out = subprocess.run(["node", "-e", JS, str(ROOT / "web/warbl-stream.js")], check=True, capture_output=True, text=True).stdout
    return json.loads(out)


def decode(harness, tmp_path, items):
    f = tmp_path / "m.txt"
    f.write_text("\n".join(c["line"] for c in items) + "\n")
    return subprocess.run([str(harness), "decode", str(f)], check=True, capture_output=True, text=True).stdout.splitlines()


@pytest.mark.parametrize("kind", ["stream", "cc"])
def test_app_reads_the_warbl_as_the_page_does(harness, tmp_path, cases, kind):
    items = cases[kind]
    got = decode(harness, tmp_path, items)
    assert len(got) == len(items)
    changed = 0
    for i, (c, g) in enumerate(zip(items, got)):
        if c["expect"] is None:
            assert g == "-", f"message {i} should change nothing: {c['line']}"
            continue
        changed += 1
        vals = [float(x) for x in g.split()]
        np.testing.assert_allclose(vals, c["expect"], atol=2e-7, err_msg=f"message {i}: {c['line']}")
    assert changed > 30
    if kind == "stream":   # the gate and the cap were reached
        breaths = [c["expect"][7] for c in items if c["expect"]]
        assert min(breaths) == 0 and max(breaths) == 1.25 and any(0 < b < 0.02 for b in breaths)


def test_engine_plays_the_apps_reading_as_page_controls(harness, tmp_path, cases):
    """With the WARBL read by the app, the engine plays exactly what the same controls set by hand play; the
    delay to the sound is measured; switched off, the page's controls (and their delay) count again."""
    subprocess.run(["node", str(ROOT / "tests/native-engine-ref.js"), str(ROOT / "data/instruments/generation-d.json"),
                    str(tmp_path), "48000", "128"], check=True, capture_output=True)
    stream = [c for c in cases["stream"] if c["line"].startswith("1 ")]
    played = [c for c in stream if c["expect"] and c["expect"][7] > 0.2]
    msgs = [stream[1]["line"], played[0]["line"]]   # INFO, then a sounding frame
    (tmp_path / "m.txt").write_text("\n".join(msgs) + "\n")
    out = subprocess.run([str(harness), "engine", str(tmp_path / "spec.txt"), str(tmp_path / "m.txt"), str(tmp_path / "o.raw")],
                         check=True, capture_output=True, text=True).stdout.split("\n")
    x = np.fromfile(tmp_path / "o.raw", dtype=np.float32)
    a, b = x[: len(x) // 2], x[len(x) // 2:]
    assert np.sqrt(np.mean(a[len(a) // 2:] ** 2)) > 1e-3, "the frame's breath should sound"
    np.testing.assert_array_equal(a, b)
    samples, measured, mean, mx, by_app, calibrated = out[0].split()
    assert int(by_app) == 1 and int(calibrated) == 1 and int(measured) > 100
    assert 0 <= float(mean) < 5 and float(mx) < 100
    samples, measured, mean, mx, by_app, calibrated = out[1].split()
    assert int(by_app) == 0 and int(measured) == 1 and abs(float(mean) - 3.0) < 1.0


@pytest.mark.parametrize("key", ["duduk", "dudukX", "cornemuseCOctave"])
def test_app_fingers_the_reeds_as_the_page_does(harness, tmp_path, cases, key):
    """For the duduks and cornemuses the app turns the WARBL's thumb, fingers and bell into the page's ten hole
    slots (dudukOpen: a split thumb, or the overblown cornemuse's linear pinch; the bell only where it's played),
    so the engine plays the same as with those slots set by hand. Half-covered holes and thumb included."""
    subprocess.run(["python3", str(ROOT / "web/build.py")], check=True, capture_output=True)
    subprocess.run(["node", str(ROOT / "tests/native-reed-ref.js"), str(ROOT / "web/play.html"), key, str(tmp_path)],
                   check=True, capture_output=True)
    spec = (tmp_path / "spec.txt").read_text()
    flags = next(l.split()[1:] for l in spec.splitlines() if l.startswith("warbl "))
    linear, bell_played = flags[0] == "1", flags[1] == "1"
    assert linear == key.startswith("cornemuse") and bell_played == (key == "duduk")
    stream = [c for c in cases["stream"] if c["line"].startswith("1 ")]
    tried = 0
    for c in stream:
        x = c["expect"]
        if not x or x[7] < 0.2 or not (0.05 < x[8] < 0.95):   # sounding, thumb part covered: every branch counts
            continue
        tried += 1
        opn, thumb, bell = x[:7], x[8], x[9]
        u = 1 - thumb
        clip = lambda v: min(1.0, max(0.0, v))
        slots = [0.0, clip(u)] if linear else [clip((u - 0.75) / 0.25), clip(u / 0.5)]
        slots += opn + [1 - bell if bell_played else 0.0]
        (tmp_path / "m.txt").write_text(stream[1]["line"] + "\n" + c["line"] + "\n")

        def play(sl):
            (tmp_path / "slots.txt").write_text(" ".join(f"{v:.9g}" for v in sl) + "\n")
            subprocess.run([str(harness), "reed", str(tmp_path / "spec.txt"), str(tmp_path / "m.txt"), str(tmp_path / "slots.txt"),
                            str(tmp_path / "o.raw")], check=True)
            y = np.fromfile(tmp_path / "o.raw", dtype=np.float32).astype(np.float64)
            return y[: len(y) // 2], y[len(y) // 2:]

        a, b = play(slots)
        assert np.sqrt(np.mean(a[len(a) // 2:] ** 2)) > 1e-3, "the frame's breath should sound"
        # float32 rounding of the slots (the hand values pass through text) leaves differences of -50 to -70 dB
        assert np.max(np.abs(a - b)) < 5e-3 * np.max(np.abs(a)), f"{key}: {c['line']}"
        if tried == 1:   # and the check tells fingerings apart: one finger moved a quarter is far off
            wrong = list(slots); wrong[4] = clip(wrong[4] + (0.25 if wrong[4] < 0.5 else -0.25))
            a2, _ = play(wrong)
            assert np.max(np.abs(a2 - b)) > 0.05 * np.max(np.abs(a))
        if tried == 3:
            break
    assert tried == 3


@pytest.mark.parametrize("pipe", ["tabor-pipe-d-potter", "tabor-pipe-d-kennedy"])
def test_app_fingers_the_pipe_as_the_page_does(harness, tmp_path, cases, pipe):
    """A three-hole pipe plays hole by sensor (the page's pipeOpen): thumb hole = 1 - thumb, then L1 and L2.
    The app's own WARBL reading plays the same as those three openings set by hand; the other fingers do nothing."""
    subprocess.run(["node", str(ROOT / "tests/native-engine-ref.js"), str(ROOT / f"data/instruments/{pipe}.json"),
                    str(tmp_path), "48000", "128"], check=True, capture_output=True)
    spec = (tmp_path / "spec.txt").read_text()
    assert "param sensor0 0" in spec and "param sensor1 1" in spec and "param sensor2 2" in spec
    stream = [c for c in cases["stream"] if c["line"].startswith("1 ")]
    # The pipe sounds from its lowest breath band up (with breath_power 2, 2026-12-19, that is near page breath 0.25).
    f = json.loads((ROOT / f"data/instruments/{pipe}.json").read_text())
    least = min(n["breath_band"][0] for n in f["fingerings"]["chart"])
    tried = 0
    for c in stream:
        x = c["expect"]
        if not x or x[7] < max(0.2, least):
            continue
        tried += 1
        slots = [min(1.0, max(0.0, 1 - x[8])), x[0], x[1]]
        (tmp_path / "m.txt").write_text(stream[1]["line"] + "\n" + c["line"] + "\n")

        def play(sl):
            (tmp_path / "slots.txt").write_text(" ".join(f"{v:.9g}" for v in sl) + "\n")
            subprocess.run([str(harness), "reed", str(tmp_path / "spec.txt"), str(tmp_path / "m.txt"), str(tmp_path / "slots.txt"),
                            str(tmp_path / "o.raw")], check=True)
            y = np.fromfile(tmp_path / "o.raw", dtype=np.float32).astype(np.float64)
            return y[: len(y) // 2], y[len(y) // 2:]

        a, b = play(slots)
        assert np.sqrt(np.mean(a[len(a) // 2:] ** 2)) > 1e-3, "the frame's breath should sound"
        assert np.max(np.abs(a - b)) < 5e-3 * np.max(np.abs(a)), c["line"]
        if tried == 1:   # a wrong thumb is far off, so the check tells fingerings apart
            a2, _ = play([1 - slots[0], slots[1], slots[2]])
            assert np.max(np.abs(a2 - b)) > 0.05 * np.max(np.abs(a))
        if tried == 3:
            break
    assert tried == 3
