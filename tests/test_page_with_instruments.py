"""The web page can carry instrument files that are not built into it (tools/web/page-with-instruments.js), and the page marks
instruments not yet signed off, and MIDI out, as under development (Norm 2026-12-29)."""
import json
import os
import shutil
import subprocess

import pytest

ROOT = __import__("pathlib").Path(__file__).resolve().parent.parent
pytestmark = pytest.mark.skipif(not shutil.which("node"), reason="needs node")


def run(*args):
    return subprocess.run(["node", "tools/web/page-with-instruments.js", *map(str, args)], cwd=ROOT, capture_output=True, text=True)


def test_adds_private_files_and_skips_the_pages_own(tmp_path):
    whistle = json.loads((ROOT / "data/instruments/generation-d.json").read_text())
    priv = tmp_path / "priv"; priv.mkdir()
    new = dict(whistle, id="private-test", version="2099.01.01", meta=dict(whistle["meta"], name="Private test"))
    (priv / "private-test.json").write_text(json.dumps(new))
    (priv / "generation-d.json").write_text(json.dumps(whistle))          # the page has its own: left out
    (priv / "notes.json").write_text(json.dumps({"list": [1, 2]}))          # not an instrument: left out
    out = tmp_path / "index.html"
    r = run("web/play.html", out, priv)
    assert r.returncode == 0, r.stdout + r.stderr
    assert "Private test" in r.stdout and "1 instrument file(s) added" in r.stdout
    html = out.read_text()
    assert html.count("window.VW_EXTRA_FILES = had.concat") == 1 and '"id":"private-test"' in html and html.index("VW_EXTRA_FILES") < html.index("<script type=\"text/plain\"")


def test_stops_on_a_broken_file(tmp_path):
    priv = tmp_path / "priv"; priv.mkdir()
    (priv / "bad.json").write_text("{not json")
    r = run("web/play.html", tmp_path / "index.html", priv)
    assert r.returncode == 1 and "not valid JSON" in r.stderr and not (tmp_path / "index.html").exists()


def test_under_development_marks_are_in_the_page():
    t = (ROOT / "web/play.template.html").read_text()
    assert "MIDI out <span class=\"dev-tag\">(under development)</span>" in t and 'id="midiOutBody" hidden' in t
    signed = t.split("const VW_SIGNED_OFF = [", 1)[1].split("];", 1)[0]
    ids = [x.strip().strip("'") for x in signed.replace("\n", " ").split(",") if x.strip()]
    for i in ids:                                    # every signed-off id names a real file (no typos)
        assert (ROOT / "data/instruments" / f"{i}.json").exists(), i


def test_only_leaves_off_unapproved_files(tmp_path):
    """publish-page.sh names the instruments approved for the public page; anything else in the folder stays off."""
    whistle = json.loads((ROOT / "data/instruments/generation-d.json").read_text())
    priv = tmp_path / "priv"; priv.mkdir()
    for i in ("yes-one", "not-this"):
        (priv / f"{i}.json").write_text(json.dumps(dict(whistle, id=i, meta=dict(whistle["meta"], name=i))))
    out = tmp_path / "index.html"
    r = subprocess.run(["node", "tools/web/page-with-instruments.js", "web/play.html", str(out), str(priv)], cwd=ROOT,
                       capture_output=True, text=True, env={**os.environ, "VW_ONLY": "^yes-"})
    assert r.returncode == 0, r.stdout + r.stderr
    assert "left off: not-this" in r.stdout and "1 instrument file(s) added" in r.stdout
    assert '"id":"yes-one"' in out.read_text() and '"id":"not-this"' not in out.read_text()


def test_the_17_listed_shawm_and_sax_files_are_what_gets_added(tmp_path):
    """data/instruments/extra-files.txt: what publish-page.sh and the iPad install add to the page."""
    folder = ROOT / "data/instruments"
    names = (folder / "extra-files.txt").read_text().split()
    listed = {e["url"] for e in json.loads((folder / "index.json").read_text())["instruments"]}
    assert len(names) == len(set(names)) == 17 and not listed & set(names)
    # the iPad install reads the whole folder, so nothing else outside the index may be in it
    assert {p.name for p in folder.glob("*.json")} - listed - {"index.json"} == set(names)
    r = run("web/play.html", tmp_path / "index.html", folder)
    assert r.returncode == 0, r.stdout + r.stderr
    assert "17 instrument file(s) added" in r.stdout
