# Duduk step 2: ten holes, reed coupled, tuned to the A duduk (2026-12-01)

Step 2 of the duduk plan: the step-1 reed (`dsp/reed.hpp`, paper's calibrated values) at the top of the
A-duduk bore from Maugeais & Dalmont (2024) Fig. 1 (354 mm body, 12 mm bore, ten holes at the drawing's
positions, 5 mm chimneys), tuned with the real-time model itself to the plan's targets (E3-A4, natural
fingering, each step opens the next hole up from the bottom).

Code: `ReedInstrument` in `dsp/reed.hpp` (replaces step 1's `ReedCylinder`; with no holes it is that
cylinder, and the step-1 tests still pass on it); tonehole filter now a shared `designToneHole` in
`dsp/whistle.hpp` (whistle output byte-identical before/after). Driver `render/duduk.py`
(`python -m render.duduk [breath]` prints the pitch table), fit `tune/fit_duduk.py`, preset
`tune/presets/duduk_a.json`, tests `tests/test_duduk.py`.

## The reed adds length, and it isn't just more tube

354 mm of body can't play E3 (needs ~525 mm of quarter-wave). The reed's inner volume adds the rest:

- As extra **cylinder** only (~109 mm): low notes fit, but five holes hit the 11.5 mm limit and the top
  notes stay 56-59 cents flat.
- As a lumped **cavity** only (V/S ~ 144 mm): its equivalent length shrinks with frequency, so the top
  goes sharp instead; fitting pushes the top holes down to 3-5 mm and three lower holes still can't
  reach their notes (-31 to -55 cents).
- **Both** (new `reedVolume` in the exciter, a trapezoidal compliance between reed and bore, still solved
  in closed form): with ONE common hole size for all ten holes, Nelder-Mead finds channel 53 mm, cavity
  64 mm, holes 10.3-10.5 mm, 16 cents rms over all 11 notes, from two different starts. The paper says all
  holes are the same size, so this is the physically consistent starting point.

## Fitted preset (breath 0.5 P_cr, rest embouchure, 96 kHz, 30 C)

Reed channel 53.0 mm + cavity 63.9 mm. Hole effective diameters, top to bottom (mm): 9.54, 11.50, 9.72,
11.50, 8.78, 11.50, 10.95, 6.79, 11.50, 9.90. Three holes needed small moves up from the drawing once at
11.5 mm: hole 2 0.4 mm, hole 6 4.5 mm, hole 9 1.8 mm. Effective diameters fold in the undercut; they are
not drill sizes.

All 11 notes within 1.0 cent of target (E3 +0.3 ... A4 +0.2).

## Checks away from the fitting point

**Breath.** Pitch vs breath is smooth; the low notes dip to a minimum near 0.5 P_cr (where the reed
starts beating) and rise either side; high notes rise steadily above 0.4:

| breath | E3 | C#4 | A4 |
|---|---|---|---|
| 0.36 | +47 | -4 | -10 |
| 0.44 | +14 | -2 | +3 |
| 0.52 | +2 | -2 | 0 |
| 0.60 | +10 | +1 | +14 |
| 0.80 | +33 | +8 | +61 |
| 1.00 | +49 | +13 | +106 |

All fingerings within 20 cents at 0.44 and 0.6. Every fingering sounds from 0.32 up. A real duduk player
corrects this with the lips; on the WARBL that is a step-3 mapping decision (embouchure following breath).

**Bend.** Fixed F_r scale 0.55 (264 Hz) bends -18 cents on E3 but -904 on A4: once the reed resonance
falls below the note, the reed takes over. Step 3 should scale the lip control per note (F_r relative to
the playing frequency) rather than one fixed range.

**Timbre (mouthpiece).** H1 dominant on every note. H3 -14 to -16 dB on the low six notes, fading to
-46 to -52 dB on the top three, as the paper describes. Radiated (sum of hole and foot flow, d/dt): H3 -2 to
-5 dB on low notes, -20 to -39 on high; H4 on B+1 is -3.8 dB. Radiated brightness is not yet compared with
any recording (step 4).

**Slurs.** Scale up and down with 30 ms finger changes at breath 0.55: finite, every note within 7 cents,
no outsized sample jumps at the changes (largest step 2.5x the 99.9th percentile).

**Sample rate.** 192 kHz agrees with 96 kHz within 0.1 cent on every note. **48 kHz can't run this
instrument:** holes 1 and 2 are 12.3 mm apart, under the 2-sample minimum segment (14 mm at 48 kHz); the
renderer refuses it. The Daisy at 96 kHz is fine.

Nobody has listened to it yet; these are measurements only.

## Open

- Targets are the plan's inferred A-duduk scale (octave 3 from body length); the paper's own Table 1
  frequencies couldn't be fetched (publisher blocks automated access). If Norm can paste them, refit.
- Channel/cavity split (53/64) is inferred from tuning alone, not measured.
