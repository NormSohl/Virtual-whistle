"""Build web/play.html: inline the models (whistle, reed, chanter), the pitch tracker and the bundled instrument
files (data/instruments, read by instrument-loader.js) into the page template."""
import json
from pathlib import Path

here = Path(__file__).resolve().parent
data = here.parent / "data" / "instruments"
# The page's built-in instruments: every file the index lists, in its order (the page's menu order).
index = json.loads((data / "index.json").read_text())
# Compact JSON: every number keeps its exact value (Python and JS both write the shortest form that reads back the same).
files = ",\n".join(json.dumps(json.loads((data / e["url"]).read_text()), separators=(",", ":"), ensure_ascii=False)
                   for e in index["instruments"])
builtin = "const VW_BUILTIN_FILES = [\n" + files + "\n];"
model = "\n".join([*((here / f).read_text() for f in ("whistle-model.js", "reed-model.js", "chanter-model.js", "pitch-tracker.js")),
                   builtin, (here / "instrument-loader.js").read_text()])
stream = (here / "warbl-stream.js").read_text()
page = (here / "play.template.html").read_text().replace("/*__MODEL__*/", model).replace("/*__STREAM__*/", stream)
(here / "play.html").write_text(page)
print(f"wrote {here / 'play.html'} ({len(page)} bytes)")
