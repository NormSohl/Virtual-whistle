"""Put together the built play page and its pictures in one folder, to try the page before it is published.

    python3 web/build.py && python3 tools/web/trial.py <folder>

The folder holds index.html and pictures/, as woodwind.sohl.com would. Differences from the published page: no visitor
statistics, a line that says it is a trial, and only the built-in instruments (the shawms and saxophones
(data/instruments-extra) are added when the page is published, by publish-page.sh).
"""
import re
import shutil
import sys
from pathlib import Path

web = Path(__file__).resolve().parent.parent.parent / "web"
out = Path(sys.argv[1])
page = (web / "play.html").read_text(encoding="utf-8")
page, n = re.subn(r'<script defer src="https://stats\.sohl\.com/[^>]*></script>\n', "", page)
assert n == 1, "the statistics line was not found"
page = "<!-- A trial copy, not the published page. -->\n" + page.replace("<title>Virtual Woodwinds</title>", "<title>Virtual Woodwinds trial</title>\n"
                    '<meta name="claude:search" content="A trial copy of a play page for virtual woodwind instruments: a row of '
                    'instrument family pictures, the instruments of the family picked, and a bar with a breath control for playing.">', 1)
page = page.replace('<div class="sub">', '<div class="sub"><b>Trial copy, not published.</b> ', 1)
names = sorted(set(re.findall(r'"pictures/([a-z0-9-]+\.webp)\?', page)))
(out / "pictures").mkdir(parents=True, exist_ok=True)
(out / "index.html").write_text(page, encoding="utf-8")
for name in names:
    shutil.copyfile(web / "picker" / "img" / name, out / "pictures" / name)
print(f"{out}: index.html and {len(names)} pictures")
