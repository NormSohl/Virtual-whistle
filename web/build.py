"""Build web/play.html: inline the models (whistle, reed, chanter), the pitch tracker and the bundled instrument
files (data/instruments, read by instrument-loader.js) into the page template, with the instrument picker (web/picker).
The picker's pictures stay files of their own, loaded as they are needed: the page looks for them in pictures/ beside
it (tools/web/publish-page.sh and tools/web/trial.py put web/picker/img there)."""
import hashlib
import json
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
page = (here / "play.template.html").read_text()
for mark, text in [("/*__MODEL__*/", model), ("/*__STREAM__*/", stream),
                   ("/*__PICKER_CSS__*/", "\n" + (picker / "picker.css").read_text()),
                   ("/*__PICKER__*/", "const PICTURES = " + json.dumps(pictures, separators=(",", ":")) + ";\n"
                    + (picker / "picker.js").read_text())]:
    assert mark in page, mark
    page = page.replace(mark, text)
(here / "play.html").write_text(page)
print(f"wrote {here / 'play.html'} ({len(page)} bytes)")
