#!/bin/bash
# Publish the instrument files (data/instruments) for the iPad app: https://woodwind.sohl.com/instruments/
# Run on the Mac, which has the server's SSH key:  bash tools/instruments/publish.sh
# Checks every file first. The list (index.json) goes last, so it never names a file that isn't there yet.
# Publish an instrument's sohl.com section before its file: the app's How to play link goes there.
set -euo pipefail
cd "$(dirname "$0")/../.."
FROM=data/instruments
TO=/opt/media/files/whistle/instruments
node tools/instruments/check.js . "$FROM" >/dev/null || { echo "Not published: an instrument file failed its check (node tools/instruments/check.js . $FROM)"; exit 1; }
ssh sohl-server "mkdir -p $TO"
rsync -a --exclude index.json --include '*.json' --exclude '*' "$FROM/" "sohl-server:$TO/"
rsync -a "$FROM/index.json" "sohl-server:$TO/index.json"
ssh sohl-server "chmod -R a+rX $TO"
curl -fsS https://woodwind.sohl.com/instruments/index.json | cmp - "$FROM/index.json"
echo "Published: https://woodwind.sohl.com/instruments/index.json"
