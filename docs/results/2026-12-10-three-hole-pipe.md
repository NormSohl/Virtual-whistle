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
