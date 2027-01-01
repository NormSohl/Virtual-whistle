"""The play page's AudioWorklet survives an instrument switch (web/play.template.html, class WhistleProc).

Regression for 2026-12-04: after a switch the worklet runs a block or more with the new instrument but the old
instrument's finger message. A whistle message has 7 holes and a duduk or cornemuse has 10, so holes 8-10 had
no target, became NaN and silenced every model chosen after that until the page was reloaded.

Runs the worklet code itself under node with stubs for the AudioWorklet globals; skips without node.
"""
import shutil
import subprocess
import tempfile
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent

HARNESS = r"""
globalThis.sampleRate = 48000; globalThis.currentFrame = 0;
class AudioWorkletProcessor { constructor() { this.port = { postMessage() {} }; } }
/*MODEL*/
/*PROC*/
const P = new WhistleProc();
const send = (m) => P.port.onmessage({ data: m });
function blocks(n) {
  let bad = 0, peak = 0;
  for (let b = 0; b < n; b++) {
    const o = [[new Float32Array(128), new Float32Array(128)]];
    P.process([], o);
    for (const x of o[0][0]) { if (!Number.isFinite(x)) bad++; else peak = Math.max(peak, Math.abs(x)); }
  }
  return { bad, peak };
}
const whistleHoles = [0, 0, 0, 0, 0, 0, 1];
const reedHoles = new Array(10).fill(0);
const results = {};
const order = ['generationD', 'duduk', 'generationDLowC', 'cornemuseGStaple', 'generationD', 'dudukX', 'cornemuseCOctave'];
let prevHoles = null;
for (const inst of order) {
  const holes = inst.startsWith('generation') ? whistleHoles : reedHoles;
  send({ wall: 'release', inst });
  // The new instrument's finger message arrives late: a few blocks run with the old one.
  if (prevHoles) { send({ holes: prevHoles, breath: 0, lip: 0, drone: null }); blocks(4); }
  send({ holes, breath: 0.5, lip: 0, drone: null });
  results[inst + '@' + Object.keys(results).length] = blocks(375);   // 1 s
  send({ holes, breath: 0, lip: 0, drone: null }); blocks(150);
  prevHoles = holes;
}
console.log(JSON.stringify(results));
"""


def test_every_switch_keeps_sounding():
    if not shutil.which("node"):
        pytest.skip("node not installed")
    page = (ROOT / "web/play.template.html").read_text()
    start = page.index("const PROC = `") + len("const PROC = `")
    end = page.index("registerProcessor('whistle', WhistleProc);")
    model = "\n".join((ROOT / "web" / f).read_text()
                      for f in ("whistle-model.js", "reed-model.js", "chanter-model.js", "pitch-tracker.js", "midi-keys.js"))
    src = HARNESS.replace("/*MODEL*/", model).replace("/*PROC*/", page[start:end])
    with tempfile.TemporaryDirectory() as tmp:
        f = Path(tmp) / "switch.js"
        f.write_text(src)
        out = subprocess.run(["node", str(f)], check=True, capture_output=True, text=True, timeout=600).stdout
    import json
    results = json.loads(out)
    for name, r in results.items():
        assert r["bad"] == 0, f"{name}: {r['bad']} non-finite samples after the switch"
        assert r["peak"] > 0.05, f"{name}: silent after the switch (peak {r['peak']:.4f})"
