"""Build web/play.html: inline the models (whistle, reed) and the pitch tracker into the page template."""
from pathlib import Path

here = Path(__file__).resolve().parent
model = "\n".join((here / f).read_text() for f in ("whistle-model.js", "reed-model.js", "chanter-model.js", "pitch-tracker.js"))
stream = (here / "warbl-stream.js").read_text()
page = (here / "play.template.html").read_text().replace("/*__MODEL__*/", model).replace("/*__STREAM__*/", stream)
(here / "play.html").write_text(page)
print(f"wrote {here / 'play.html'} ({len(page)} bytes)")
