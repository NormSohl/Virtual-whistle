#!/bin/bash
# Build the iPad app from a commit on GitHub, with the shawm and saxophone files of that commit (data/instruments)
# added to its page, and install it on Norm's iPad. Run on the Mac:
#   bash install-with-private.sh <commit> [folder of newer files to try on the iPad]
# A file from that folder is used only if it is new, or has a newer version than the one on GitHub.
# Moves ~/projects/Virtual-whistle-ipad to that commit (fast-forward only), keeping Norm's local signing line in
# Package.swift. The files go into the app's page only while it builds; afterwards the page is put back.
set -uo pipefail
COMMIT=${1:-}; FROM=${2:-}
W="$HOME/projects/Virtual-whistle-ipad"; A="$W/ios/VirtualWoodwinds.swiftpm"; P="$A/Resources/play.html"
stop() { echo "$1 Nothing was installed. Tell Claude."; exit 1; }
[[ "$COMMIT" =~ ^[0-9a-f]{40}$ ]] || stop "Give the commit's full 40-character hash."
[ -z "$FROM" ] || [ -d "$FROM" ] || stop "No folder $FROM (is the NAS mounted?)."
[ -d "$A" ] || stop "App folder not found."
[ -x "$HOME/bin/woodwinds-ipad.sh" ] || stop "$HOME/bin/woodwinds-ipad.sh is missing or not executable."
cd "$W" || stop "Could not open $W."
KEEP="$(mktemp -d)"
cp -p "$A/Package.swift" "$KEEP/Package.swift" || stop "Could not keep a copy of Package.swift."
grep -q 'teamIdentifier: "342G7AUKSH"' "$KEEP/Package.swift" || stop "The signing line is not in Package.swift."
echo "Getting $COMMIT ..."
git fetch -q origin || stop "Could not fetch from GitHub."
git cat-file -e "$COMMIT^{commit}" 2>/dev/null || stop "Commit $COMMIT is not on GitHub."
git checkout -q -- ios/VirtualWoodwinds.swiftpm/Package.swift
# The bundled page is generated; an older install may have left it changed, which would block the move.
git checkout -q -- ios/VirtualWoodwinds.swiftpm/Resources/play.html
if ! git merge -q --ff-only "$COMMIT"; then
  cp -p "$KEEP/Package.swift" "$A/Package.swift"
  stop "The Mac's copy has other changes, so it could not move to $COMMIT."
fi
cp -p "$KEEP/Package.swift" "$A/Package.swift"
echo "Checked out: $(git rev-parse --short HEAD), signing line kept."
cp -p "$P" "$KEEP/play.html"
back() { cp -p "$KEEP/play.html" "$P"; echo "Page put back."; }
trap back EXIT
echo "Shawms and saxophones added to the app's page:"
node tools/web/page-with-instruments.js "$KEEP/play.html" "$P" "$W/data/instruments" ${FROM:+"$FROM"} || stop "An instrument file did not pass its check."
"$HOME/bin/woodwinds-ipad.sh"
