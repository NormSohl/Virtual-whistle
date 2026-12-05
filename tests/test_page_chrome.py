"""The built play page makes sound in a real browser, through every instrument switch.

Regression for 2026-12-04 (Norm heard nothing in Chrome while the model tests passed): switching from a whistle
to a reed instrument after sound had played silenced the page until reload. This test builds web/play.html,
serves it on localhost, opens it in headless Chrome (tests/page_audio_check.mjs, Chrome DevTools protocol),
presses Start sound and plays each instrument in an order that has every kind of switch. Each must be audible
and free of NaN, and the page must throw no errors.

Needs node and Chrome (or Chromium); skips without them. CHROME=/path/to/chrome overrides the search.
"""
import functools
import http.server
import json
import os
import shutil
import subprocess
import sys
import threading
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent

# whistle -> reed, reed -> reed, reed -> whistle, whistle -> whistle, both cornemuses, both temperaments
ORDER = ["generationD", "duduk", "generationDLowC", "cornemuseGStaple", "generationD", "dudukX",
         "cornemuseCOctave", "cornemuseCOctaveEqual", "duduk", "cornemuseGStapleEqual", "generationD"]


def find_chrome():
    cands = [os.environ.get("CHROME"),
             "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
             "/Applications/Chromium.app/Contents/MacOS/Chromium",
             shutil.which("google-chrome"), shutil.which("chromium"), shutil.which("chromium-browser")]
    return next((c for c in cands if c and Path(c).exists()), None)


@pytest.fixture(scope="module")
def page_url(tmp_path_factory):
    out = tmp_path_factory.mktemp("site")
    subprocess.run([sys.executable, str(ROOT / "web/build.py")], check=True, capture_output=True)
    shutil.copy(ROOT / "web/play.html", out / "index.html")
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(out))
    handler.log_message = lambda *a: None
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{srv.server_address[1]}/"
    srv.shutdown()


def test_every_instrument_sounds_through_switches(page_url):
    chrome = find_chrome()
    if not shutil.which("node") or not chrome:
        pytest.skip("needs node and Chrome")
    run = subprocess.run(["node", str(ROOT / "tests/page_audio_check.mjs"), chrome, page_url, ",".join(ORDER)],
                         capture_output=True, text=True, timeout=180)
    assert run.returncode == 0, run.stderr
    rep = json.loads(run.stdout)
    assert rep["engine"]["state"] == "running", rep["engine"]
    assert "AudioWorklet" in rep["engine"]["engine"], rep["engine"]
    assert not rep["errors"], rep["errors"]
    prev = None
    for r in rep["results"]:
        where = f"{r['inst']} (after {prev})"
        assert r["selected"] == r["inst"], where
        assert r["nonfinite"] == 0, f"{where}: {r['nonfinite']} NaN samples"
        assert r["rms"] > 0.02, f"{where}: silent (rms {r['rms']:.4f})"
        assert r["headerTop"] >= 0, f"{where}: page top is {r['headerTop']:.0f} px above the window and can't be scrolled to"
        how = " ".join(r["how"])   # Norm 2026-12-04: How to play shows only this instrument's blocks
        assert how, f"{where}: no How to play text"
        if r["inst"].startswith("generation"):
            assert "register" in how and "reed" not in how and "Drones" not in how, (where, how)
        elif r["inst"].startswith("duduk"):
            assert "Dam" in how and "Drones" not in how and "cornemuse" not in how, (where, how)
            assert ("extended" in how) == (r["inst"] == "dudukX"), (where, how)
        else:
            assert "Drones" in how and "Duduk" not in how and "Dam" not in how, (where, how)
            assert ("23 pouces" in how) == ("COctave" in r["inst"]), (where, how)
        prev = r["inst"]
    d = rep["drones"]   # cornemuse drones: two sliders to 1.5, a Mute at the start of each, each drone its own level
    assert d["sliders"] == ["1.5", "1.5"] and d["mutesFirst"] == [True, True], d
    assert d["before"]["level"] > 0 and d["before"]["petitLevel"] > 0, d
    assert d["petitOff"]["petitLevel"] == 0 and d["petitOff"]["level"] > 0, d
    assert d["grandMuted"]["level"] == 0 and d["grandMuted"]["petitLevel"] > 0 and d["label"] == "Muted", d
    assert d["allMuted"] is None and d["after"] == d["before"], d
    assert d["order"][:3] == ["field inst", "field lip-only", "droneBox"], d["order"]   # instrument, its WARBL lip setting, drones
    assert d["top"] == ["chips", "row setup-btns"], d["top"]   # Connect WARBL, Sound, Record under the status chips
    assert d["btns"][:2] == ["midiBtn", "startBtn"], d["btns"]
    assert not d["lipShown"], "the cornemuse has no lip: the Lip control must be hidden"
    b = rep["buttons"]   # sound: unlit 'Start sound' until on, then lit 'Sound off'; WARBL: lit 'Disconnect WARBL'
    assert rep["engine"]["before"] == ["Start sound", False], rep["engine"]
    assert b["soundOn"] == ["Sound off", True] and b["chipOn"] == "Audio on", b
    assert b["soundOff"] == ["Start sound", False] and b["ctxOff"] == "suspended" and b["chipOff"] == "Audio off", b
    assert b["soundAgain"] == ["Sound off", True] and b["ctxAgain"] == "running", b
    assert b["warblOff"] == ["Connect WARBL", False] and b["warblOn"] == ["Disconnect WARBL", True], b
    assert b["warblAfter"] == ["Connect WARBL", False] and b["chipAfter"] == "WARBL not connected", b
