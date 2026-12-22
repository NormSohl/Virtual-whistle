#!/bin/bash
# Try the iPad app's downloads for real. Run on the Mac:
#   bash tools/instruments/test-download.sh on    adds a test whistle and a damaged file to the server
#   bash tools/instruments/test-download.sh off   takes them away and publishes the real list again
# Anyone with the app gets the test whistle while it is on.
set -euo pipefail
cd "$(dirname "$0")/../.."
TO=/opt/media/files/whistle/instruments
case "${1:-}" in
on)
  OUT=$(mktemp -d)
  node tools/instruments/make-download-test.js . "$OUT/t"
  rsync -a "$OUT/t/download-test.json" "$OUT/t/download-test-damaged.json" "sohl-server:$TO/"
  rsync -a "$OUT/t/index.json" "sohl-server:$TO/index.json"
  ssh sohl-server "chmod -R a+rX $TO"
  curl -fsS https://woodwind.sohl.com/instruments/index.json | cmp - "$OUT/t/index.json"
  echo "Test whistle is ON. Turn it off with: bash tools/instruments/test-download.sh off";;
off)
  bash tools/instruments/publish.sh
  ssh sohl-server "rm -f $TO/download-test.json $TO/download-test-damaged.json"
  echo "Test whistle is OFF.";;
*) echo "Say on or off"; exit 1;;
esac
