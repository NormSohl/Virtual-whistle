"""The iPad app's native engine must play the duduks and cornemuses as the play page does: the built page's own audio
worklet (tests/native-reed-ref.js) and the native engine (tests/native_engine_harness.cpp) play the same performance
(notes, lip bends, then the dam or drones, their hold after the melody stops), and each part's pitch and level must
match. The engine runs in float32 and the page in float64, so the samples differ slightly; the notes must not."""
import json
import shutil
import subprocess
from pathlib import Path

import numpy as np
import pytest

from analysis.pitch import cents, pitch_track

ROOT = Path(__file__).resolve().parent.parent
ENGINE = ROOT / "ios/VirtualWoodwinds.swiftpm/VWEngine"
KEYS = ["duduk", "dudukX", "cornemuseCOctave", "cornemuseCOctaveEqual", "cornemuseCOctaveAuthentic", "cornemuseGStaple", "cornemuseGStapleEqual"]


@pytest.fixture(scope="module")
def built(tmp_path_factory):
    cxx = shutil.which("clang++") or shutil.which("g++")
    if not cxx or not shutil.which("node"):
        pytest.skip("needs a C++ compiler and node")
    d = tmp_path_factory.mktemp("nr")
    subprocess.run([cxx, "-std=c++17", "-O2", "-Wall", "-Werror", f"-I{ENGINE / 'include'}",
                    str(ROOT / "tests/native_engine_harness.cpp"), str(ENGINE / "vw_engine.cpp"), "-o", str(d / "harness")], check=True)
    subprocess.run(["python3", str(ROOT / "web/build.py")], check=True, capture_output=True)
    return d / "harness", ROOT / "web/play.html"


@pytest.mark.parametrize("key", KEYS)
@pytest.mark.parametrize("sr,block", [(48000, 32), (48000, 128), (44100, 64)])
def test_native_reed_matches_page(built, tmp_path, key, sr, block):
    harness, page = built
    subprocess.run(["node", str(ROOT / "tests/native-reed-ref.js"), str(page), key, str(tmp_path), str(sr)], check=True)
    subprocess.run([str(harness), str(tmp_path / "spec.txt"), str(tmp_path / "control.txt"), str(tmp_path / "nat.raw"),
                    str(sr), "128", str(block)], check=True)
    ref = np.fromfile(tmp_path / "ref.raw", np.float32).astype(np.float64)
    st = np.fromfile(tmp_path / "nat.raw", np.float32).reshape(-1, 2)
    assert np.array_equal(st[:, 0], st[:, 1])
    nat = st[:, 0].astype(np.float64)
    assert len(ref) == len(nat)
    for name, t0, dur in json.loads((tmp_path / "plan.json").read_text()):
        if name.startswith("rest"):
            continue
        a, b = (t0 + 0.3, t0 + 0.9) if name == "droneHold" else (t0 + 0.35, t0 + min(dur, 0.8) - 0.05)
        s = slice(int(a * sr), int(b * sr))
        f = [np.nanmedian(pitch_track(y[s], sr, fmin=60, fmax=2000).freqs) for y in (ref, nat)]
        lv = [20 * np.log10(np.sqrt(np.mean(y[s] ** 2))) for y in (ref, nat)]
        assert abs(cents(f[1], f[0])) < (1.5 if name == "droneHold" else 0.5), (name, f)
        assert abs(lv[1] - lv[0]) < (0.3 if name == "droneHold" else 0.15), (name, lv)
    # The dam or drones hold 1 s after the breath stops, then fade in 0.1 s: silent before the next note.
    name, t0, dur = next(p for p in json.loads((tmp_path / "plan.json").read_text()) if p[0] == "droneHold")
    end = slice(int((t0 + 1.11) * sr), int((t0 + 1.14) * sr))
    assert np.max(np.abs(nat[end])) < 1e-3 and np.max(np.abs(ref[end])) < 1e-3


def test_load_refuses_what_it_does_not_know(built, tmp_path):
    harness, page = built
    subprocess.run(["node", str(ROOT / "tests/native-reed-ref.js"), str(page), "duduk", str(tmp_path)], check=True)
    good = (tmp_path / "spec.txt").read_text()
    for bad in (good.replace("kind duduk", "kind shawm"), good + "staple 1 2\n",
                "\n".join(l for l in good.splitlines() if not l.startswith("lipRow 0.5076")) + "\n",
                "\n".join(l for l in good.splitlines() if not l.startswith("hole ")) + "\n"):
        (tmp_path / "bad.txt").write_text(bad)
        r = subprocess.run([str(harness), str(tmp_path / "bad.txt"), str(tmp_path / "control.txt"), str(tmp_path / "x.raw"), "48000", "128"],
                           capture_output=True, text=True)
        assert r.returncode == 1 and "load refused" in r.stderr
