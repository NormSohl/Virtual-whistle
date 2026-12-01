# Generation D + low C (R4): design and bore-width study (2026-11-30)

Norm asked for a new instrument on the play page: Generation D with a low C hole for the R4 little finger,
the body lengthened, and a slightly wider bore tried at the same time, keeping whichever is most stable.

## Result

Generation D's bore (11.8 mm) and six holes unchanged; body lengthened from 263.4 to **298.2 mm** (window
to foot); hole 7 (R4) **8.4 mm** at **259.6 mm** from the window (34 mm below hole 6, 38.6 mm above the
foot). R4 rests off its hole; closing it with all six plays low C. Fit: `python -m acoustics.design_generation_d_low_c`.

Impedance model, cents vs Generation D (R4 open) and vs 200 cents below D (low C):

| | D | E | F#-C# | low C |
|---|---|---|---|---|
| 1st register | +0.7 | +0.1 | 0.0 | +0.5 |
| 2nd register | -1.0 | -0.2 | -0.1 to 0.0 | -0.8 |

Real-time engine (C++, tongued notes at the scale breaths), cents vs Generation D: D -1.3 / -2.8 (registers
1 / 2), E -0.2 / -0.5, F#-C# within 0.1. Low C: -198.5 cents below the model's D at breath 0.10, -202.0 below D'
at 0.34. C++ and JS (play page) agree within 0.04 cents on low C, low C' and G (run with macOS JavaScriptCore;
node is not installed on the Mac).

Low C register windows (breath as a fraction of 1500 Pa, tongued starts): first register 0.05-0.12,
second 0.14-0.44, third above ~0.45. D on the same instrument: 0.07-0.15 / 0.18-0.55. Low C breaks to the
octave a little earlier than D, as a longer tube does. These are the page's breath bands for low C.

## Bore-width study

For each bore, the impedance model refitted body length, all seven hole positions, hole 7's diameter and a
common scale on the six finger-hole diameters (wider whistles have larger holes), to Generation D's scale plus
low C. All fits land within 4 cents. Each was then played in the real-time engine: a tongued note at every
breath from 0.02 to 0.89 (steps of 0.015) on all eight notes. Window = longest run within 50 cents of the
note; slope = pitch rise per doubling of breath, fitted over the middle 60% of the window.

| Bore mm | Body mm | Hole 7 mm | Holes x | Slope reg 1 (mean / max) | Slope reg 2 (mean / max) | Narrowest window reg 1 / 2 | Off-note starts | Worst tuning |
|---|---|---|---|---|---|---|---|---|
| 11.8 (Gen D) | 298.1 | 7.8 | 1.00 | 7.7 / 11.6 | 9.6 / 17.7 | x2.38 / x1.51 | 22 | C#' -11 |
| 12.2 | 296.8 | 8.2 | 1.02 | 8.3 / 12.9 | 10.2 / 18.3 | x2.38 / x1.51 | 23 | C#' -12 |
| 12.6 | 295.5 | 8.6 | 1.03 | 8.9 / 12.5 | 10.8 / 18.9 | x2.38 / x1.51 | 19 | C#' -14 |
| 13.0 | 294.2 | 9.2 | 1.05 | 9.6 / 14.2 | 11.7 / 19.6 | x2.38 / x1.47 | 23 | C#' -15 |
| 13.4 | 292.9 | 10.2 | 1.07 | 9.8 / 13.4 | 11.9 / 20.1 | x2.38 / x1.47 | 20 | C#' -16 |
| 13.8 | 291.7 | 11.4 | 1.10 | 9.0 / 13.3 | 12.7 / 21.0 | x2.74 / x1.47 | 14 | C#' -17, low octave up to -6 |

(Generation D itself, for reference: slope 8.0 / 10.1, windows x2.38 / x1.47, C#' -11.)

- Where each note speaks and breaks hardly moves with bore width: in this model the windows are set by the
  jet and window, which stay Generation D's.
- Pitch rises more with breath as the bore widens (second register +32% from 11.8 to 13.8 mm), and tuning
  drifts flat (worst on C#', which Generation D already plays flat).
- Only 13.8 mm gains anything: low C and D start one breath step softer and there are fewer off-note starts.

**Chosen: 11.8 mm** (Generation D's bore, lengthened): the steadiest pitch and the best tuning, with windows as
good as the others. Caveat: the model's jet does not change with the bore, so whatever a wider bore does
through the jet/window match on a real whistle (a stronger low end, typically) is not in this study.
