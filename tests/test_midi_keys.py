"""Plain MIDI keys play the whistles (web/midi-keys.js): at concert pitch, in the right register, one note at a time.
Measured on the built page's own worklet (tests/midi_keys_check.js). A WARBL does not pass through this."""
import json
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent


@pytest.fixture(scope="module")
def report():
    if not shutil.which("node"):
        pytest.skip("needs node")
    subprocess.run([sys.executable, str(ROOT / "web/build.py")], check=True, capture_output=True)
    run = subprocess.run(["node", str(ROOT / "tests/midi_keys_check.js")], check=True, capture_output=True, text=True, timeout=600)
    return json.loads(run.stdout)


def test_keys_are_at_concert_pitch(report):
    bad = [t for t in report["tuning"] if t[3] is None or abs(t[3]) > 6]
    assert not bad, bad


def test_slurs_land_on_the_new_note(report):
    bad = [t for t in report["slurs"] if t[3] is None or abs(t[3]) > 10]
    assert not bad, bad


def test_one_note_at_a_time(report):
    L = report["logic"]
    assert L["before"] is None
    assert (L["newest"], L["back"], L["off"]) == (78, 74, 0)
    assert L["pedalHeld"] and L["pedalUp"] == 0 and L["allOff"] == 0


def test_breath_bend_and_range(report):
    L = report["logic"]
    assert 0 < L["velocity"][0] < L["velocity"][1]
    assert L["breathZero"] == 0 < L["breathFull"]
    assert L["wheel"][0] == L["wheel"][2] < L["wheel"][1]   # the wheel at rest hands breath back to velocity
    assert L["bend"][0] == pytest.approx(200, abs=0.1) and L["bend"][1] == pytest.approx(-200, abs=0.1)
    assert L["fold"] == [84, 84, 72, 98]
    assert L["bent"] == [-1, -1, 1]
