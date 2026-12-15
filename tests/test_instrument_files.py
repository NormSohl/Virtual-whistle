"""The instrument data files (data/instruments, format vw-instrument 0.2), which the play page is built from.

tools/instruments/check.js builds each instrument from its file with web/instrument-loader.js, as the page does, and
compares every field the page reads and a 0.6 s render at 96 kHz (bit for bit) with the model files' hand-written
entries; fallback-check.js feeds the loader bad files and checks the bundled ones stay. Skips without node.
"""
import shutil
import subprocess
import tempfile
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent


def node():
    if not shutil.which("node"):
        pytest.skip("node not installed")
    return "node"


def test_files_match_page():
    r = subprocess.run([node(), "tools/instruments/check.js", ".", "data/instruments"], cwd=ROOT, capture_output=True, text=True)
    assert r.returncode == 0, r.stdout + r.stderr


def test_files_up_to_date():
    # The files are written from the page's model files; a change there without a re-export shows up here.
    with tempfile.TemporaryDirectory() as tmp:
        subprocess.run([node(), "tools/instruments/export.js", ".", tmp], cwd=ROOT, check=True, capture_output=True)
        for f in sorted(Path(tmp).iterdir()):
            assert f.read_text() == (ROOT / "data/instruments" / f.name).read_text(), f"{f.name} is out of date: run node tools/instruments/export.js . data/instruments"


def test_bad_files_fall_back_to_builtin():
    r = subprocess.run([node(), "tools/instruments/fallback-check.js", ".", "data/instruments"], cwd=ROOT, capture_output=True, text=True)
    assert r.returncode == 0, r.stdout + r.stderr


def test_page_is_built_from_files():
    page = (ROOT / "web/play.html").read_text()
    assert page.count("const VW_BUILTIN_FILES = [") == 2   # the page's script and the audio worklet's copy
    assert page.count("vwInstallInstruments(VW_INSTRUMENTS, VW_BUILTIN_FILES, vwExtraFiles())") == 2


def test_server_files_reach_page_and_worklet():
    r = subprocess.run([node(), "tools/instruments/extra-files-check.js", "."], cwd=ROOT, capture_output=True, text=True)
    assert r.returncode == 0, r.stdout + r.stderr
