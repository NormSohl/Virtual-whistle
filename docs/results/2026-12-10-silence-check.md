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
Control layer, not the acoustics and not USB. The page passes the pressure reading straight on (`max(0, p - ambient) / 2.184`), so a count of jitter becomes 0.46 Pa of breath, switching on and off every 2 ms frame. The reed instruments' breath maps climb steeply near zero (the first 4 % of the pad goes to 30 % of the duduk's closing pressure, 42 % of the cornemuse's), the worklet reaches each new breath within one 128-sample block, and reed flow goes as the square root of pressure, steepest at zero. Each jitter step lands in the bore as a pressure step, and the output (the derivative of the radiated flow) turns it into a click. The whistle's jet takes the same tiny breath, but breath only sets the jet speed, which multiplies the change in the jet's deflection; that deflection is driven by the pipe's own sound, silent at rest. What is left goes through the 2nd-order jet lowpass, about 20 Hz at that speed (Strouhal 0.2, jet speed floored at 0.5 m/s, 5 mm window), so nothing comes out.

## Fix
`WarblStream.gatePa(pa, g)` (web/warbl-stream.js), applied to both WARBL paths on the page: under g at the WARBL, no breath; g to 2g eased in (pressure x smoothstep, no step and no kink); 2g and up unchanged. No smoothing in time, so no added delay. g is 8 Pa for the whistles (they sound from about 16 Pa: Generation D all covered, gate off, -76 dBFS at 16 Pa, -56 at 20) and 12 Pa for the duduks and cornemuses (cornemuse in G sounds from about 80 Pa; duduk all covered still silent at 120 Pa), so tuning, register breaks and attacks are untouched (tests/test_warbl_stream.py::test_breath_gate). With the gate, 144 of 162 runs are digital silence and the rest are below -180 dBFS (the 3 s after a note on the duduks, the dam's tail), including the ambient offsets up to 5 Pa. No NaN, no subnormal numbers.

## Resting drift, and what was tried and left out
`--offsets`: a resting WARBL whose ambient reading is off by 0-12 Pa, with normal jitter (an offset is a steady faint breath; with the jitter on top it crackles like the rest case), plus a slow swell (0-100 Pa over 1 s) and a quick attack (500 Pa within 20 ms). rms dBFS, duduk; the cornemuse in G gives the same pattern.

| gate | silent up to | 8 Pa | 10 Pa | 11 Pa | swell peak | attack to -30 dBFS |
|---|---|---|---|---|---|---|
| 8 Pa | 6 Pa | -71 | -54 | -53 | -34 | 2.6 ms |
| 12 Pa (reeds now) | 10 Pa | silent | silent | -92 | -36 | 2.6 ms |
| hysteresis, open 12, close 6 | 10 Pa | silent | silent | -55 | **-21** | 2.6 ms |

Hysteresis holds the same drift but steps from 0 to its opening pressure as it opens, a click on a slow swell; left out. A 12 Pa gate for the whistles would cut into their softest low notes; left at 8.

Breath ramped per model sample instead of stepped per 128-sample block (the worklet sets breath once a block; fingers ramp per sample): with the gate off, rest crackle 21 dB quieter (duduk -79 dBFS, cornemuse in G -88), with a 40 Hz breath lowpass as well 28-31 dB quieter. Left out: with the gate the rest is silent anyway, the ramp delays the breath by up to one block (2.7 ms) and the 40 Hz lowpass adds about 4 ms to attacks, and the dam and drone fades count time in setBreath calls, so per-sample calls would need model changes.

## Fingers at rest
`--fingers`: breath at rest with normal jitter for 17 s while the fingers move: still, four held fingerings, a slow slide through half-holes, a wobbling half-hole, an 8 per second trill, fast random fingers, still. Before the gate the crackle is there throughout and the fingers only colour it: it rings the bore, so its spectrum follows the fingering (cornemuse in G strongest near 1.3 kHz with no hole or two holes open, near 3.5 kHz with three or five open; duduk 2.0-3.2 kHz), level within 2-3 dB (duduk -58 to -60 dBFS, cornemuse in G -65 to -68.5). Norm (2026-12-10): the clips match what he hears. With the pressure sensor perfectly still (`--still-breath`) the moving fingers give digital silence on all 8 instruments, and with the gate every section is digital silence on all 8.

Results: `2026-12-10-silence-check/before-gate.json`, `with-gate.json` (rerun after the harness fix below).

Harness fix (2026-12-10, same day): the first runs sent the duduks and cornemuses their holes in the whistle's order (the instrument table, not the instrument's entry, reached the hole mapping), so their fingers and thumb were scrambled. Rest results are the same either way (the rest clip Norm matched, duduk -57.9 dBFS, reads -58.0 with the fix); the per-fingering spectra and the played notes in the clips changed, and every number here is from the fixed rerun.

## Rerun
    node web/silence-check.js /tmp/silence-check              # with the gate (as the page now is)
    node web/silence-check.js /tmp/silence-check --no-gate    # the page as it was
    node web/silence-check.js /tmp/clips --demo [--no-gate]   # listening clips: rest, a note, rest
    node web/silence-check.js /tmp/clips --fingers [--no-gate] [--still-breath]   # fingers moving at rest
    node web/silence-check.js /tmp/o --offsets 0,6,8,10,11 [--gate 8 | --hyst 6,12]  # resting drift, swell, attack

## Open
The jitter size (sd 1 count) is an estimate. A take recorded on the page with `?rec`, WARBL at rest for 10 s, would pin the real figure and show whether the gates leave enough margin when the ambient reading drifts. If drift past 10 Pa shows up, re-zeroing the ambient while nobody blows is the next step.
