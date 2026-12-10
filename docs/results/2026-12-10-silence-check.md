# Silence check: the engine with nobody blowing (2026-12-10)

Norm heard noise from the play page with the WARBL connected and not played, even in a clean studio, and suspected the engine rather than the USB line. `web/silence-check.js` runs the page's own audio code offline (the model files as `web/build.py` inlines them and the AudioWorklet processor taken straight from `web/play.template.html`), driven by a simulated WARBL: nine 10-bit hole readings and 14-bit pressure every 2 ms, decoded with the page's own `warbl-stream.js` calibration, breath gain and hole order. No MIDI, no USB, no browser.

Every instrument on the page, every drone setting (cornemuses: both drones, grand muted, both muted; duduks: dam on, dam off), each for 9 cases: sensors perfectly still, normal jitter (pressure sd 1 count = 0.46 Pa, holes sd 2 counts), pressure jitter alone, hole jitter alone, ambient off by 2 Pa still and jittering, ambient off by 5 Pa, fingers moving with no breath, and the 3 s after a blown note. Measured at the speakers' feed (after the soft limiter, before the room reverb, which adds no sound of its own).

## Before the fix (the live page, build fb0ca82)
- Sensors perfectly still, or fingers moving with no breath: digital silence on every instrument. The engine itself makes no sound at rest.
- With a still WARBL's normal pressure jitter, every reed instrument crackles: duduks about -58 dBFS rms with clicks peaking near -33 dBFS; cornemuses -63 to -68 dBFS rms, peaks -38 to -45 dBFS. A played note is about -16 to -20 dBFS rms, so the crackle is roughly 40 dB under a note, with clicks only 15-20 dB under it. The same with drones on, muted or off: the drones are not the source.
- Hole jitter alone: silence. A steady ambient offset alone: silence. Pressure jitter alone: the full crackle.
- Whistles (Generation D, + low C): at most -87 dBFS rms (low C, ambient 5 Pa off), inaudible.
- No NaN, no subnormal numbers, no instability in any run.

## Cause
Control layer, not the acoustics and not USB. The page passes the pressure reading straight on (`max(0, p - ambient) / 2.184`), so a count of jitter becomes 0.46 Pa of breath, switching on and off every 2 ms frame. The reed instruments' breath maps climb steeply near zero (the first 4 % of the pad goes to 30 % of the duduk's closing pressure, 42 % of the cornemuse's), the worklet reaches each new breath within one 128-sample block, and reed flow goes as the square root of pressure, steepest at zero. Each jitter step lands in the bore as a pressure step, and the output (the derivative of the radiated flow) turns it into a click. The whistle's jet takes the same tiny breath but its 2nd-order jet lowpass sits near 20-100 Hz at that speed, so nothing comes out.

## Fix
`WarblStream.gatePa` (web/warbl-stream.js), applied to both WARBL paths on the page: under 8 Pa at the WARBL, no breath; 8-16 Pa eased in (pressure x smoothstep, no step and no kink); 16 Pa and up unchanged. The softest notes need about 100 Pa at the WARBL, so tuning, register breaks and attacks are untouched (tests/test_warbl_stream.py::test_breath_gate). With the gate, all 162 runs are digital silence or below -175 dBFS, including the ambient offsets up to 5 Pa.

Results: `2026-12-10-silence-check/before-gate.json`, `with-gate.json`.

## Rerun
    node web/silence-check.js /tmp/silence-check              # with the gate (as the page now is)
    node web/silence-check.js /tmp/silence-check --no-gate    # the page as it was
    node web/silence-check.js /tmp/clips --demo [--no-gate]   # listening clips: rest, a note, rest

## Open
The jitter size (sd 1 count) is an estimate. A take recorded on the page with `?rec`, WARBL at rest for 10 s, would pin the real figure and show whether 8 Pa leaves enough margin when the ambient reading drifts.
