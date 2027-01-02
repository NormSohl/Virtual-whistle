"""The iPad app's native engine (ios/VirtualWoodwinds.swiftpm/VWEngine) must play the whistles as the play
page's worklet does: same pitch and level per note, with the page's 128-frame blocks and with the app's
smaller IO buffer (64 frames); and its room reverb must be the page's (same impulse response, same mix)."""
import shutil
import os
import subprocess
from pathlib import Path

import numpy as np
import pytest

from analysis.pitch import cents, pitch_track

ROOT = Path(__file__).resolve().parent.parent
ENGINE = ROOT / "ios/VirtualWoodwinds.swiftpm/VWEngine"
SR = 48000


@pytest.fixture(scope="module")
def harness(tmp_path_factory):
    cxx = shutil.which("clang++") or shutil.which("g++")
    if not cxx:
        pytest.skip("no C++ compiler")
    exe = tmp_path_factory.mktemp("ne") / "harness"
    subprocess.run([cxx, "-std=c++17", "-O2", "-Wall", "-Werror", f"-I{ENGINE / 'include'}",
                    str(ROOT / "tests/native_engine_harness.cpp"), str(ENGINE / "vw_engine.cpp"), "-o", str(exe)], check=True)
    return exe


def test_engine_copy_of_dsp_is_current():
    """ios/sync.py copies dsp/ into the app; a stale copy would play an older model."""
    for h in (ROOT / "dsp").glob("*.hpp"):
        assert (ENGINE / "dsp" / h.name).read_text() == h.read_text(), f"run ios/sync.py ({h.name} differs)"


@pytest.mark.parametrize("inst", ["generation-d", "generation-d-low-c", "tabor-pipe-d-potter", "tabor-pipe-d-kennedy", "willow-flute-d", "willow-flute-c"])
@pytest.mark.parametrize("block", [128, 64])
def test_native_matches_page(harness, tmp_path, inst, block):
    subprocess.run(["node", str(ROOT / "tests/native-engine-ref.js"), str(ROOT / f"data/instruments/{inst}.json"),
                    str(tmp_path), str(SR), "128"], check=True)
    subprocess.run([str(harness), str(tmp_path / "spec.txt"), str(tmp_path / "control.txt"), str(tmp_path / "nat.raw"),
                    str(SR), "128", str(block)], check=True)
    ref = np.fromfile(tmp_path / "ref.raw", np.float32)
    st = np.fromfile(tmp_path / "nat.raw", np.float32).reshape(-1, 2)
    assert np.array_equal(st[:, 0], st[:, 1])   # dry: the same in both channels
    nat = st[:, 0]
    assert len(ref) == len(nat)
    for k in range(4):   # notes 0.8 s each plus 0.15 s release (tests/native-engine-ref.js)
        s = slice(int((k * 0.95 + 0.35) * SR), int((k * 0.95 + 0.75) * SR))
        f = [np.nanmedian(pitch_track(y[s], SR, fmin=350, fmax=4000).freqs) for y in (ref, nat)]
        assert abs(cents(f[1], f[0])) < 0.5, (k, f)
        lv = [20 * np.log10(np.sqrt(np.mean(y[s] ** 2))) for y in (ref, nat)]
        assert abs(lv[1] - lv[0]) < 0.2, (k, lv)
    # Silent between notes (breath 0): the tails die away as on the page.
    tail = slice(int((0.95 - 0.02) * SR), int(0.95 * SR))
    assert np.max(np.abs(nat[tail])) < 0.05


def test_native_bends_keys_as_the_page_does(harness, tmp_path):
    """Plain MIDI keys bend the pitch by reading the model faster or slower: the app's engine as the page's worklet."""
    subprocess.run(["node", str(ROOT / "tests/native-engine-ref.js"), str(ROOT / "data/instruments/generation-d.json"),
                    str(tmp_path), str(SR), "128", "keys"], check=True)
    subprocess.run([str(harness), str(tmp_path / "spec.txt"), str(tmp_path / "control.txt"), str(tmp_path / "nat.raw"),
                    str(SR), "128", "64"], check=True)
    ref = np.fromfile(tmp_path / "ref.raw", np.float32)
    nat = np.fromfile(tmp_path / "nat.raw", np.float32).reshape(-1, 2)[:, 0]
    assert len(ref) == len(nat)
    for k, semis in enumerate([0, -1, 0, 2]):
        s = slice(int((k * 0.95 + 0.35) * SR), int((k * 0.95 + 0.75) * SR))
        f = [np.nanmedian(pitch_track(y[s], SR, fmin=350, fmax=4000).freqs) for y in (ref, nat)]
        assert abs(cents(f[1], f[0])) < 0.5, (k, semis, f)
        lv = [20 * np.log10(np.sqrt(np.mean(y[s] ** 2))) for y in (ref, nat)]
        assert abs(lv[1] - lv[0]) < 0.2, (k, lv)


ROOMS = {"small": (0.45, 0.30, 0.006), "room": (0.8, 0.30, 0.012)}   # web/play.template.html ROOMS


def page_impulse(tmp_path, t60, pre):
    """The page's own roomImpulse(), run in node."""
    js = (tmp_path / "ir.js")
    js.write_text("""
const fs = require('fs'); const [tpl, sr, t60, pre, out] = process.argv.slice(2);
const ctx = { createBuffer: (c, n) => { const ch = [...Array(c)].map(() => new Float32Array(n)); return { getChannelData: (i) => ch[i], ch }; } };
const m = fs.readFileSync(tpl, 'utf8').match(/function roomImpulse[\\s\\S]*?\\n}\\n/)[0];
const b = new Function('ctx', m + ';return roomImpulse;')(ctx)(Number(sr), { t60: Number(t60), wet: 0.3, pre: Number(pre) });
fs.writeFileSync(out, Buffer.concat(b.ch.map((x) => Buffer.from(x.buffer))));
""")
    subprocess.run(["node", str(js), str(ROOT / "web/play.template.html"), str(SR), str(t60), str(pre), str(tmp_path / "ir.raw")], check=True)
    ir = np.fromfile(tmp_path / "ir.raw", np.float32)
    return ir[: len(ir) // 2], ir[len(ir) // 2:]


@pytest.mark.parametrize("name", list(ROOMS))
def test_native_room_matches_page(harness, tmp_path, name):
    from scipy.signal import fftconvolve
    t60, wet, pre = ROOMS[name]
    subprocess.run(["node", str(ROOT / "tests/native-engine-ref.js"), str(ROOT / "data/instruments/generation-d.json"),
                    str(tmp_path), str(SR), "128"], check=True)
    run = lambda out, *room: subprocess.run([str(harness), str(tmp_path / "spec.txt"), str(tmp_path / "control.txt"),
                                             str(tmp_path / out), str(SR), "128", "64", *map(str, room)], check=True)
    run("dry.raw")
    run("nat.raw", t60, wet, pre)
    # The native dry sound (the same run without the room) is the reference here: its pitch and level are
    # checked against the page above, and its samples don't line up with the page's at 64-frame blocks.
    ref = np.fromfile(tmp_path / "dry.raw", np.float32).reshape(-1, 2)[:, 0].astype(np.float64)
    nat = np.fromfile(tmp_path / "nat.raw", np.float32).reshape(-1, 2)
    irl, irr = page_impulse(tmp_path, t60, pre)
    s = slice(int(0.6 * SR), len(ref))   # after the wet sound has faded in
    for ch, ir in ((0, irl), (1, irr)):
        want = ref + wet * fftconvolve(ref, ir.astype(np.float64))[: len(ref)]
        err = nat[s, ch] - want[s]
        assert np.sqrt(np.mean(err ** 2)) < 1e-3 * np.sqrt(np.mean(want[s] ** 2)), ch


def test_play_recorder_keeps_what_it_played(harness, tmp_path):
    """The app's play recorder (vw_engine_rec_*, 2027-01-01): the recorded sound is the instrument's output sample
    for sample, and the control rows (every 2 ms) hold the breath and holes it was asked for and played."""
    subprocess.run(["node", str(ROOT / "tests/native-engine-ref.js"), str(ROOT / "data/instruments/generation-d.json"),
                    str(tmp_path), str(SR), "128"], check=True)
    env = dict(os.environ, VW_REC=str(tmp_path / "take"))
    subprocess.run([str(harness), str(tmp_path / "spec.txt"), str(tmp_path / "control.txt"), str(tmp_path / "nat.raw"),
                    str(SR), "128", "64"], check=True, env=env)
    nat = np.fromfile(tmp_path / "nat.raw", np.float32).reshape(-1, 2)[:, 0]
    rec = np.fromfile(tmp_path / "take.audio", np.float32)
    assert len(rec) == len(nat) and np.array_equal(rec, nat)
    rows = np.fromfile(tmp_path / "take.rows", np.float32).reshape(-1, 28)
    gap = np.diff(rows[:, 0])
    assert gap.min() >= 0.002 - 1e-6 and gap.max() <= 0.003 and rows[-1, 0] > len(nat) / SR - 0.01   # every 2 ms, or the next block
    assert np.all(rows[:, 1] == 6)
    ctl = np.loadtxt(tmp_path / "control.txt", usecols=range(13))
    i = ((np.rint(rows[:, 0] * SR) - 1) // 128).astype(int)       # the control block each row was taken in
    ok = i < len(ctl)
    assert np.allclose(rows[ok, 3], ctl[i[ok], 0], atol=1e-6)    # breath asked for
    assert np.allclose(rows[ok, 16:22], ctl[i[ok], 1:7], atol=1e-6)   # holes asked for


def test_a_blown_up_instrument_is_silenced_and_can_play_again(tmp_path):
    """Norm 2027-01-01: the app's sound stopped while the page said Audio on, and switching instruments stayed silent.
    One non-finite sample used to reach the room reverb and silence every later instrument. Now the engine silences
    the blown-up instrument, keeps the room clean, tells the app (vw_engine_health), and a fresh copy plays."""
    cxx = shutil.which("clang++") or shutil.which("g++")
    if not cxx:
        pytest.skip("no C++ compiler")
    exe = tmp_path / "health"
    subprocess.run([cxx, "-std=c++17", "-O2", "-Wall", "-Werror", f"-I{ENGINE / 'include'}",
                    str(ROOT / "tests/native_health_harness.cpp"), str(ENGINE / "vw_engine.cpp"), "-o", str(exe)], check=True)
    subprocess.run(["node", str(ROOT / "tests/native-engine-ref.js"), str(ROOT / "data/instruments/tabor-pipe-d-potter.json"),
                    str(tmp_path), str(SR), "128"], check=True)
    # A negative foot loss makes the bore's loop gain exceed one, so the model runs away to inf and NaN.
    r = subprocess.run([str(exe), str(tmp_path / "spec.txt"), "footLoss", "-5"], capture_output=True, text=True)
    assert r.returncode == 0, r.stdout + r.stderr
