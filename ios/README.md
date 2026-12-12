# Virtual Woodwinds for iPad

The play page (`web/play.html`) as an iPad app, playable from a WARBL plugged into the iPad's USB-C port.

Safari and every iPad browser view (WKWebView) lack Web MIDI, so the page can't reach the WARBL there. The app
loads the page in a web view and gives it Web MIDI itself: `midi-shim.js` (injected at document start) provides
`navigator.requestMIDIAccess` with SysEx, and `MIDIEngine.swift` passes the WARBL's messages both ways through
CoreMIDI. The page itself is unchanged.

- `VirtualWoodwinds.swiftpm/`: the app. Opens in Swift Playgrounds on the iPad (tap Run) or in Xcode on a Mac.
  - `App.swift`: app entry, audio session (plays with the silent switch on), screen kept awake.
  - `PlayView.swift`: the web view, the bridge between the page and CoreMIDI, links open in Safari.
  - `MIDIEngine.swift`: CoreMIDI: every source listened to, SysEx put back together across packets, sends.
  - `MIDIShim.swift`: generated from `midi-shim.js`.
  - `Resources/play.html`: the bundled page, so the app works with no network.
- `midi-shim.js`: the Web MIDI shim (source of truth).
- `sync.py`: after `web/build.py`, copies the page into the app and regenerates `MIDIShim.swift`.
- `tests/shim-check.mjs`: the real page with the shim and a simulated WARBL (2 ms sensor frames) in jsdom.

Update the app after a page change:

    python3 web/build.py && python3 ios/sync.py
