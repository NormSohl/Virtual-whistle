"""New instruments are announced at the top of the page and in the menu (Norm 2026-12-21), checked in headless Chrome.

Needs node and Chrome (or Chromium); skips without them.
"""
import shutil
import subprocess

import pytest

from test_page_chrome import ROOT, find_chrome, page_url  # noqa: F401  (page_url is a fixture)


def test_new_instruments_are_announced(page_url, tmp_path):  # noqa: F811
    chrome = find_chrome()
    if not shutil.which("node") or not chrome:
        pytest.skip("needs node and Chrome")
    subprocess.run(["node", "tools/instruments/make-download-test.js", ".", str(tmp_path / "t")], cwd=ROOT, check=True)
    r = subprocess.run(["node", "tests/new_instruments_check.mjs", chrome, page_url, str(tmp_path / "t/download-test.json"), str(tmp_path / "new.png")],
                       cwd=ROOT, capture_output=True, text=True, timeout=120)
    assert r.returncode == 0, r.stdout + r.stderr
