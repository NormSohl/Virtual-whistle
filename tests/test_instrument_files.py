"""The instrument data files (data/instruments, format vw-instrument 0.1) against the play page's own instruments.

tools/instruments/check.js rebuilds each instrument from its file with web/instrument-loader.js and compares the
engine inputs, breath curve, sensor mapping and a 0.6 s render at 96 kHz with the page's. Skips without node.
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
