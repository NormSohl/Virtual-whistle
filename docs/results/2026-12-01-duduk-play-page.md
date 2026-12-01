# Duduk step 3: WARBL map and the duduk on the play page (2026-12-01)

Step 3 of the duduk plan: the fitted A duduk (step 2) playable on the play page from the WARBL, touch or
mouse, as a third instrument ("Duduk (A)"). Not published to woodwind.sohl.com yet (step 5).

## What's new

- `web/reed-model.js`: JavaScript port of `dsp/reed.hpp` (reed exciter, reed instrument) and the duduk's
  control layer `VwDuduk` (breath map, lip). Inlined into the page by `web/build.py`.
- `tune/duduk_lip.py`: lip calibration and output level, written into `tune/presets/duduk_a.json`.
- `tests/test_duduk_js.py`: JS vs C++, preset numbers, breath map, lip. Runs with node or macOS jsc.

## WARBL map (decided 2026-12-01, thumb-lift version)

| duduk hole (top to bottom) | WARBL |
|---|---|
| 1 top front | thumb fully off (coverage below 0.25 opens it) |
| 2 back (thumb) | thumb half off or more (opens fully at half) |
| 3-9 front | L1 L2 L3 R1 R2 R3 R4 |
| 10 lower back | bell sensor (covered = closed) |

On screen the thumb and bell sensors become playable for the duduk: the thumb cycles covered, half off,
off; the bell toggles. Note keys E3 ... A4 (concert names) set the natural fingerings. Older firmware
(on/off holes) gives the thumb only covered or off, so G#4 (thumb half off) needs the sensor stream.

## Breath

The page's breath (fraction of 1500 Pa, pad 0..1.25, WARBL pressure x 0.75 as for the whistles) maps to
mouth pressure as a fraction of the reed's closing pressure (4500 Pa): the first 4 % of the pad ramps to
0.30, just under the reed's threshold (0.31), and the rest spreads 0.30..1.0. So the duduk starts at about
the same light breath as the whistle. The pad shows "sounds" (0.31-1.0, 1.4-4.5 kPa in the reed) and
"steadiest pitch" (0.44-0.60). Pitch still moves with breath as measured in step 2 (low notes sharp when
soft, high notes sharp when hard); no correction yet.

## Lip

Lip -1..1 from a spring-back slider plus WARBL tilt (Y, elevation; 30 degrees = full; tilting the end down
bends down; inverted or off in a menu). Down drives the reed resonance through a per-fingering table
(F_r scale for -50/-100/-150/-200 cents, from the C++ model at breath 0.5) so every note bends alike. Up
closes the reed (opening x 0.5 at +1).

Measured through the JS control layer (breath 0.5, pitch tracker on the model):

| | lip -0.25 | -0.5 | -0.75 | -1 | +0.5 | +1 |
|---|---|---|---|---|---|---|
| E3 | -49 | -100 | -150 | -200 | +28 | +61 |
| C#4 | -50 | -100 | -150 | -199 | +13 | +29 |
| A4 | -50 | -98 | -148 | -194 | +55 | +159 |

Down is even across all 11 notes (within 6 cents of the target depth). Up is uneven (+29 to +159 at +1).
Between lip 0 and -0.25 on E3/F#3 the pitch first rises up to ~20 cents before falling (the reed sweep
does this; the table goes straight from F_r scale 1 to the -50 cent point).

## MIDI out

The duduk holds C4 (60) instead of D6, so the default +-12 bend covers E3-A4 plus lip bends. The pitch
tracker uses 140-1000 Hz and an 8 ms window for the duduk (the whistles keep 450-3200 Hz, 5.3 ms).

## Checks

- **JS = C++:** same control script, pitch within 0.001 Hz on four notes, level within 0.01 dB (jsc).
- **Page loop in jsc** (model 96 kHz, output 48 kHz, gain, tracker): tracker within 0.1 cent of the model on
  all 11 notes; output peak 0.39 before the soft limiter at breath 0.5; model + tracker 12.6x real time.
- **Headless Chrome, real time** (AudioWorklet at 96 kHz model rate): E3 164.84, A3 220.06, C#4 277.03,
  G#4 415.10, A4 440.07 Hz; thumb cycle F#4 / G#4 / A4; lip -1 = -200 cents; slider springs back;
  switching back to Generation D still plays. MIDI out (fake port): one note-on/off for C4, bends -8.0 to
  +9.0 semitones over a slur E3-A4 with a lip bend. Record writes a WAV and a CSV
  `t,o1..o10,breath,open,freq` (render/render_reed's format). Same with the ScriptProcessor fallback.
- **WARBL paths without hardware:** older-firmware bitmask (all covered E3, bell open F#3, + R4 G#3, all
  off A4); tilt 0/-15/-30/-45 degrees = lip 0/-0.5/-1/-1; lip source Off ignores tilt.
- Whistle C++ output byte-identical; whistle JS untouched except `vwMakeVariant` handing other engines off.

Not yet tried with a real WARBL, and nobody has listened to it.
