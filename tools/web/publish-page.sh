#!/bin/bash
# Publish the play page on woodwind.sohl.com from a commit on GitHub, with the shawm and saxophone files of that
# commit (data/instruments, listed in extra-files.txt) added to it. Run on the Mac, which has the server's SSH key:
#   bash publish-page.sh <commit> <dated folder, e.g. 2026-12-29>
# Takes this script's helper from the same commit, so it can run from anywhere. Nothing goes live if a step fails.
set -euo pipefail
COMMIT=$1; DATED=$2; shift 2
[[ "$COMMIT" =~ ^[0-9a-f]{40}$ ]] || { echo "Stopped: give the commit's full 40-character hash"; exit 1; }
[[ "$DATED" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}[a-z]?$ ]] || { echo "Stopped: the dated folder looks like 2026-12-29"; exit 1; }
RAW=https://raw.githubusercontent.com/NormSohl/Virtual-whistle/$COMMIT
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
curl -fsSL -o "$TMP/play.html" "$RAW/web/play.html"
curl -fsSL -o "$TMP/page-with-instruments.js" "$RAW/tools/web/page-with-instruments.js"
# The picker's pictures sit beside the page, in pictures/.
mkdir "$TMP/pictures"
PICTURES=$(grep -oE '"pictures/[a-z0-9-]+\.webp' "$TMP/play.html" | sed 's#.*/##' | sort -u)
[ -n "$PICTURES" ] || { echo "Stopped: the page names no pictures"; exit 1; }
for p in $PICTURES; do curl -fsSL -o "$TMP/pictures/$p" "$RAW/web/picker/img/$p"; done
# The shawm and saxophone files come from the same commit, and from nowhere else.
[ $# -eq 0 ] || echo "Note: instrument folders given on the command line are no longer read; the files on GitHub are used."
mkdir "$TMP/instruments"
curl -fsSL -o "$TMP/extra-files.txt" "$RAW/data/instruments/extra-files.txt"
while read -r f; do curl -fsSL -o "$TMP/instruments/$f" "$RAW/data/instruments/$f"; done < "$TMP/extra-files.txt"
# Only the instruments Norm has approved for the public page go up: the five shawm sizes and the
# B flat soprano, C soprano, alto, tenor and baritone saxes. Anything else there is left off.
APPROVED='^(shawm-(treble|alto|tenor|bass|great-bass)(-ramp)?-(440|466)(-ramp)?|sax-(c-soprano|bb-soprano|alto|tenor|baritone))$'
EXPECT=17
echo "Shawms and saxophones added:"
VW_ONLY="$APPROVED" node "$TMP/page-with-instruments.js" "$TMP/play.html" "$TMP/index.html" "$TMP/instruments" | tee "$TMP/added.txt"
grep -qx "$EXPECT instrument file(s) added to the page" "$TMP/added.txt" || { echo "Stopped: expected $EXPECT approved instruments. Nothing was published. Tell Claude."; exit 1; }
SUM=$(shasum -a 256 "$TMP/index.html" | cut -c1-16)
ssh sohl-server "mkdir -p /opt/media/files/whistle/$DATED"
rsync -a "$TMP/pictures/" "sohl-server:/opt/media/files/whistle/$DATED/pictures/"
rsync -a "$TMP/pictures/" sohl-server:/opt/media/files/whistle/pictures/     # before the page that needs them
rsync -a "$TMP/index.html" "sohl-server:/opt/media/files/whistle/$DATED/index.html"
rsync -a "$TMP/index.html" sohl-server:/opt/media/files/whistle/index.html
ssh sohl-server 'chmod -R a+rX /opt/media/files/whistle'
[ "$(curl -fsS https://woodwind.sohl.com/ | shasum -a 256 | cut -c1-16)" = "$SUM" ]
[ "$(curl -fsS "https://woodwind.sohl.com/$DATED/" | shasum -a 256 | cut -c1-16)" = "$SUM" ]
FIRST=$(echo "$PICTURES" | head -1)
[ "$(curl -fsS "https://woodwind.sohl.com/pictures/$FIRST" | shasum -a 256 | cut -c1-16)" = "$(shasum -a 256 "$TMP/pictures/$FIRST" | cut -c1-16)" ]
echo "Published and live: https://woodwind.sohl.com/ and https://woodwind.sohl.com/$DATED/"
