"""The page's finger rule (web/whistle-model.js vwFingerStep): fast, but gentle near closed."""
import json
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent


def test_finger_rule_timing():
    if not shutil.which("node"):
        pytest.skip("no node")
    js = f"""
const m = require({json.dumps(str(ROOT / 'web/whistle-model.js'))});
const fs = 96000, st = m.vwFingerSteps(fs);
const time = (c, t) => {{ let n = 0; while (c !== t && n < fs) {{ c = m.vwFingerStep(c, t, st); n++; }} return n / fs * 1000; }};
let c = 1, n85 = 0; while (c > 0.15) {{ c = m.vwFingerStep(c, 0, st); n85++; }}
console.log(JSON.stringify([time(1, 0), time(0, 1), n85 / fs * 1000, time(0.5, 0.6), m.vwFingerStep(0.5, 0.5, st)]));
"""
    close, open_, to85, small, held = json.loads(subprocess.run(["node", "-e", js], capture_output=True, text=True, check=True).stdout)
    assert to85 == pytest.approx(1.7, abs=0.05)        # 85 % of the travel in 1.7 ms
    assert close == pytest.approx(5.7, abs=0.05)       # fully closed 4 ms later
    assert open_ == pytest.approx(5.7, abs=0.05)
    assert small == pytest.approx(0.2, abs=0.02)       # 10 % of travel away from closed: 0.2 ms
    assert held == 0.5
