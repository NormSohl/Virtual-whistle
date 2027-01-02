"""Build web/play.html: inline the models (whistle, reed, chanter), the pitch tracker and the bundled instrument
files (data/instruments, read by instrument-loader.js) into the page template, with the instrument picker (web/picker).
The picker's pictures stay files of their own, loaded as they are needed: the page looks for them in pictures/ beside
it (tools/web/publish-page.sh and tools/web/trial.py put web/picker/img there)."""
import hashlib
import html
import importlib.util
import json
import re
import struct
from pathlib import Path

here = Path(__file__).resolve().parent
data = here.parent / "data" / "instruments"
# The page's built-in instruments: every file the index lists, in its order (the page's menu order).
index = json.loads((data / "index.json").read_text())
# Compact JSON: every number keeps its exact value (Python and JS both write the shortest form that reads back the same).
files = ",\n".join(json.dumps(json.loads((data / e["url"]).read_text()), separators=(",", ":"), ensure_ascii=False)
                   for e in index["instruments"])
builtin = "const VW_BUILTIN_FILES = [\n" + files + "\n];"
model = "\n".join([*((here / f).read_text() for f in ("whistle-model.js", "reed-model.js", "chanter-model.js", "pitch-tracker.js", "midi-keys.js")),
                   builtin, (here / "instrument-loader.js").read_text()])
stream = (here / "warbl-stream.js").read_text()
picker = here / "picker"


def webp_size(b):
    """Width and height, so the page can leave room for a picture that hasn't arrived yet."""
    kind = b[12:16]
    if kind == b"VP8X":
        return 1 + int.from_bytes(b[24:27], "little"), 1 + int.from_bytes(b[27:30], "little")
    if kind == b"VP8L":
        n = int.from_bytes(b[21:25], "little")
        return 1 + (n & 0x3FFF), 1 + (n >> 14 & 0x3FFF)
    assert kind == b"VP8 ", "not a WebP picture"
    return tuple(v & 0x3FFF for v in struct.unpack("<HH", b[26:30]))


# The address carries a mark of the picture's contents, so a changed picture is fetched again.
pictures = {f.stem: ["pictures/%s?v=%s" % (f.name, hashlib.sha256(f.read_bytes()).hexdigest()[:8]), *webp_size(f.read_bytes())]
            for f in sorted((picker / "img").glob("*.webp"))}
# The picker's How to play, Differences and Sources: the same files in docs/instruments that the sohl.com pages are
# built from (read with that builder's own functions, so a reference is written once and cited the same way).
spec = importlib.util.spec_from_file_location("page_text", here.parent / "tools" / "instruments" / "build-page-text.py")
page_text = importlib.util.module_from_spec(spec)
spec.loader.exec_module(page_text)


def inline(line):
    line = html.escape(line, quote=False)
    line = re.sub(r"\[([^\]]+)\]\(([^)\s]+)\)", lambda m: '<a href="%s" target="_blank" rel="noopener">%s</a>'
                  % (("https://www.sohl.com" if m[2].startswith("/") else "") + m[2].replace('"', "%22"), m[1]), line)
    line = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", line)
    line = re.sub(r"(?<![\w*])\*(?!\s)(.+?)(?<!\s)\*(?![\w*])", r"<em>\1</em>", line)
    assert "[@" not in line, "a reference was not cited as a list line: " + line
    return line


def to_html(body):
    """Paragraphs and "- " lists, which is all the instrument files use."""
    out = []
    for block in re.split(r"\n[ \t]*\n", body.strip()):
        lines = [x.strip() for x in block.split("\n") if x.strip()]
        items = [x[2:] for x in lines if x.startswith("- ")]
        words = [x for x in lines if not x.startswith("- ")]
        if words:
            out.append("<p>" + inline(" ".join(words)) + "</p>")
        if items:
            out.append("<ul>" + "".join("<li>" + inline(x) + "</li>" for x in items) + "</ul>")
    return "".join(out)


def instrument_text():
    refs, used, shared, cards = page_text.references(), set(), {}, {}
    for path in sorted((page_text.SOURCE / "pages").glob("*.md")):
        meta, parts = page_text.sections(path, page_text.PAGE_SECTIONS, refs, used)
        shared[meta["page"]] = parts
    for path in sorted(page_text.SOURCE.glob("*.md")):
        if path.name.startswith("_") or path.name in ("README.md", "references.md"):
            continue
        meta, parts = page_text.sections(path, page_text.SECTIONS, refs, used)
        cards[path.stem] = (meta, parts)
    # the Generation D extended to low C is a button on the Generation D card, so its words go on that card
    extra = {"generation-d": ("Extended to low C", cards.pop("generation-d-low-c", None))}
    out = {}
    for ident, (meta, parts) in cards.items():
        common, title, more = shared[meta["page"]], *extra.get(ident, ("", None))
        card = {}
        for key in ("how", "differs", "sources"):
            body = parts.get(key, "")
            added = more[1].get(key, "") if more else ""
            text = to_html(body) if body else ""
            if added:
                text += "<h4>" + title + "</h4>" + to_html(added)
            whole = common.get(key, "")
            if whole:
                # a reference the instrument already cites is not listed again under the family's
                listed = {x for x in (body + "\n" + added).split("\n") if x.startswith("- ")}
                cited = {x.split(":** ", 1)[-1] for x in listed}
                whole = "\n".join(x for x in whole.split("\n")
                                  if not (x.startswith("- ") and x.split(":** ", 1)[-1] in cited))
                text += to_html(whole)
            if text:
                card[key] = text
        out[ident] = card
    return out


page = (here / "play.template.html").read_text()
for mark, text in [("/*__MODEL__*/", model), ("/*__STREAM__*/", stream),
                   ("/*__PICKER_CSS__*/", "\n" + (picker / "picker.css").read_text()),
                   ("/*__PICKER__*/", "const PICTURES = " + json.dumps(pictures, separators=(",", ":")) + ";\n"
                    + "const TEXT = " + json.dumps(instrument_text(), separators=(",", ":"), ensure_ascii=False).replace("</", "<\\/") + ";\n"
                    + (picker / "picker.js").read_text())]:
    assert mark in page, mark
    page = page.replace(mark, text)
(here / "play.html").write_text(page)
print(f"wrote {here / 'play.html'} ({len(page)} bytes)")
