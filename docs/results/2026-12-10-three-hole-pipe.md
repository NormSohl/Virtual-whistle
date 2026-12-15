# Three-hole pipe: French and English fingering (prototype, 2026-12-10)

Norm's request: a three-hole pipe with French and English fingering. Prototype on the whistle engine
(`web/whistle-model.js`, unchanged); fit, checks and renders in `tune/three_hole_pipe.js`. Not on the play page yet.

## The two fingerings
Both pipes: two front holes (index, middle) and a thumb hole on the back, the thumb hole nearest the window.
Played from the 2nd harmonic up; the scale comes from overblowing, one breath window per register.
The difference is the step the thumb hole gives:

- **French** (Provençal galoubet): tone, tone, tone, then a semitone at the register change.
- **English** (English tabor pipe): tone, tone, semitone (the thumb gives the semitone), then a tone at the register change.

Patterns: thumb, index, middle; x closed, o open. Register = harmonic of that fingering.

| Pattern | French, galoubet in B♭ (all closed E♭) | English, tabor pipe in D (all closed D) |
|---|---|---|
| x x x | E♭6 (2), B♭6 (3), E♭7 (4), G7 (5) | D6 (2), A6 (3) |
| x x o | F6 (2), C7 (3), F7 (4) | E6 (2), B6 (3), E7 (4) |
| x o o | G6 (2), D7 (3), G7 (4) | F♯6 (2), C♯7 (3), F♯7 (4) |
| o o o | A6 (2), A7 (4) | G6 (2), D7 (3), G7 (4) |

Accidentals by half-holing (continuous on the WARBL). E7 on the galoubet (o o o, 3rd harmonic) is left out of the chart.

## WARBL mapping (proposed)
Left hand, as a taborer holds the pipe: WARBL **thumb** = thumb hole, **L1** = index hole, **L2** = middle hole.
L3, the right hand and the bell are ignored. Breath picks the register.

## Geometry (estimates, not a measured instrument)
7.2 mm cylindrical bore, 3 mm wall at the holes, window 3.0 x 5.0 mm, 1.5 mm labium wall. Length and holes fitted
against the real-time model (each chart note in tune at the middle of its breath window):

| | Window to foot | Thumb / index / middle hole centre from the foot | Diameters |
|---|---|---|---|
| French (B♭) | 259.4 mm | 85.3 / 59.9 / 38.1 mm | 4.9 / 6.3 / 5.3 mm |
| English (D) | 273.2 mm | 73.0 / 60.1 / 37.2 mm | 4.5 / 5.7 / 4.9 mm |

Bore:length about 1:36 (French) and 1:38 (English).

## Results (`node tune/three_hole_pipe.js eval french|english`; breath as a fraction of 1500 Pa)
French: E♭6 -16 c (0.12-0.24), F6 +5, G6 +3, A6 0, B♭6 0 (0.32-0.44), C7 +3, D7 +3, E♭7 +7 (0.52-0.72), F7 -1,
G7 -4/-7 (0.72-1), A7 +8 (0.88-1). B♭7 (6th harmonic of E♭) not reached at full breath.

English: D6 +3 (0.08-0.24), E6 +4, F♯6 -4, G6 -9, A6 +15 (0.28-0.44), B6 -3, C♯7 -3, D7 -5 (o o o), E7 -9,
F♯7 -18 (0.68-0.96), G7 -13 (0.72-1). A7 only at full breath.

Tongued scale renders (breath to zero for 35 ms between notes), YIN on the output, middle of each note:
French within -16..+15 c, English within -20..+17 c, the same going up and down.

Half-holes at 0.5 coverage lower a note by about 35-50 c (not yet a semitone): the half-hole depth for each
accidental still has to be found.

## Limits and open items
- The pipe's upper harmonics come out sharp on a straight cylinder (impedance model: 3rd harmonic +20 c, 4th +30 c
  relative to the 2nd); the fit trades them off. A real galoubet's bore may be shaped to correct this; measuring
  Norm's galoubet would settle it.
- The top notes need nearly full breath (1500 Pa); B♭7 on the galoubet needs more. A higher maxPressurePa for this
  instrument, or the Blowing effort setting, would bring them in.
- Pitch tracker for MIDI out: its fmax is 3200 Hz; this pipe plays up to ~3.5 kHz (needs a per-instrument tracker setting).
- Strong breath hysteresis (a register holds on the way down); tonguing each note resets it, as players do.

## 2026-12-11: English pipe refit to the Henry Potter pipe

Norm picked the English pipe in D (the morris key) and asked for a straight bore sized from his bore:length ratios.
Sizes from photos of the Henry Potter ivory pipe (Library of Congress DCM 1339), scaled to its 313.5 mm length
(measured by the Mac session from Norm's NAS files, about ±0.5 mm on positions, ±0.3 mm on diameters):

| | Photo | Model (fitted) |
|---|---|---|
| Labium to foot | ~279 mm | 273.8 mm |
| Index hole centre from foot | 62.0 mm | 63.2 mm |
| Middle hole centre from foot | 41.1 mm | 39.8 mm |
| Index hole diameter | 6.4 x 6.1 mm (likely ~0.5 mm small) | 7.0 mm |
| Middle hole diameter | 7.3 x 6.7 mm (likely ~0.5 mm small) | 6.4 mm |
| Thumb hole | not visible | 75.6 mm from foot, 5.7 mm |
| Bore | not measurable; 8.0 mm from Norm's ratios (sounding length / bore 31.5-38) | 8.0 mm straight |
| Outside diameter at the holes | 13.9-14.1 mm | 3 mm wall |

The fit was held near the photo sizes and fitted the thumb hole freely. Same holes, same wall and window as before.

Results (`node tune/three_hole_pipe.js eval english`): D6 -27 (breath 0.08-0.2), E6 +6, F♯6 -2, G6 -7, A6 -10
(0.28-0.4), B6 -1, C♯7 +3, D7 +3 (o o o), E7 +2, F♯7 -2, G7 +3, and A7 on x x x is now reached (+11, 0.88-1).
Tongued scale up and down, YIN on the output: -27.4 +6.4 -0.3 -5.2 +3.8 -1.5 +5.0 +3.1 +7.9 -1.0 +3.6 -0.9 +7.8
+3.1 +4.8 -1.4 -0.1 -5.0 -0.5 +6.3 -27.2 cents. Every note but the bottom D is within 8 cents; the bottom D stays
27 cents flat at every breath tried (0.10-0.14). The wider 8 mm bore removed most of the upper-register stretch the
7.2 mm estimate had (F♯7 -18 and G7 -13 before).

The fitted middle hole (6.4 mm) is about 1 mm smaller than the photo, beyond the photo's error; the rest are
within it. The two front holes sit at 0.13 and 0.20 of the length from the foot and the labium at 0.89, the same as
the Louis & Co. "after Bampton" pipe photographed on the NAS.

## 2026-12-14: English pipe sound (Norm: the clip was shrill and a little unstable; the real pipe played sweetly)

Measured on the 2026-12-11 clip: A6 wavered 115 cents peak to peak (register flipping), the 2nd harmonic sat 42-84 dB
below the fundamental, and breath noise only 14-20 dB down on the upper notes. Changes, English pipe only:

- Jet: the generationDWall preset (fitted to Norm's Generation D recordings, 2026-11-07) in place of the default jet.
- Wall losses: 1.0, full theoretical viscothermal losses. Norm: the bore is polished ivory, extremely smooth and dense,
  so no extra roughness loss; the model's walls are already rigid.
- Window: 8.0 mm wide as in the photo (was 5.0); length 2.4 mm (not visible; 3.0 left the top A out of reach).
- Refit with those settings: length 277.9 mm (photo ~279), holes 77.5 / 63.4 / 39.6 mm from the foot (photo front
  holes 62.0 / 41.1), diameters 5.0 / 6.5 / 6.3 mm. The middle hole is still ~1 mm under the photo.

Tongued scale (`render english`), per note: tuning, then 2nd harmonic and noise relative to the fundamental:

| | D6 | E6 | F♯6 | G6 | A6 | B6 | C♯7 | D7 | E7 | F♯7 | G7 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| cents | -18 | +6 | -3 | +4 | 0 | +7 | +7 | +7 | +10 | -4 | 0 |
| 2nd harmonic, dB | -13 | -23 | -26 | -24 | -13 | -26 | -24 | -37 | -23 | -25 | -16 |
| noise, dB | -53 | -65 | -67 | -67 | -63 | -67 | -66 | -70 | -63 | -62 | -66 |

Every note now holds steady (pitch spread under 2 cents) except the bottom D, which moves about 17 cents. The level
rises about 28 dB from the bottom D to the top G (14 dB before), so the low notes are quiet. The galoubet is
unchanged (render sample-identical).
