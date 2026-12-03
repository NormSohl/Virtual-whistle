# Drones refitted to a recording: brighter grand bourdon, petit bourdon, loudness scale (2026-12-02)

Reference: a solo Blanc cornemuse (Norm: made by Blanc, intended equal tempered), "Sur le Pont d'Auron",
Folkways/UNESCO "Bagpipes of Central France" (1989). Private copy for measurement only: not in the repo,
not published. In D (D4 291.5 Hz, about A = 435), one tone above our 23 pouces.

## What the recording showed
- Chanter, held notes, cents above D4: 208 397 499 701 892 995 1111 1211 (2nd..octave, incl. C natural).
  Against our equal 23 pouces at its tuning pressure (0.47): within ~7 c rms; no single bag pressure in the
  model reproduces the recording's +10 c on the 2nd/7th/octave, so not changed. Held notes move only 3-11 c.
- Drones: grand bourdon D2 (72.9 Hz) and a petit bourdon an octave up (D3): the 2nd harmonic wanders
  +-1 c around 2 x f1 and its level wobbles twice as much as h1/h3, while h3 is locked within 0.2 c.
- The grand bourdon is bright: odd harmonics 3/7/11/13 at 0/-11/-12/-15 dB against h1 (radiated, room and
  mic included; h11/h13 only 5-10 dB over the background). Ours (radiated) was -23/-48/-77/-77 at bag 0.47.

## Refit (tune/drone_bright.py; render/drone.py)
- Lower closing pressure alone (19 -> 9 kPa) didn't brighten it. Wider reed + stiffer, less damped tongue
  did; 8 mm and wider were brighter still but jumped to a higher mode at some pressures.
- Chosen: 6 mm wide, opening 0.4 mm, closing 11 kPa (x 2/3 on the G pipe), tongue 2.5 kHz Q 10. Radiated
  h3/h7/h11 about -5/-26/-27 dB at playing pressure (from -23/-48/-77). Still duller than the recording above
  h7. Estimates, not measured.
- Pitch (C2), cents over bag 0.30..0.95: +26 +15 +1 0 +4 +8 +12 +14 +15. Within 4 c over the normal band
  (0.42-0.56); sharp when squeezed hard (the old reed stayed within 5 c everywhere).
- Petit bourdon: half the length, bore and reed x 0.75 (not measured), same closing pressure. C3 675 mm,
  G3 447 mm; grand C2 1382 mm, G2 923 mm. JS drones match C++ within 0.4 c (tests).
- Page starts (JS, 90 starts: C, G and overblown pipes, page breath 0.35-1.25, instant/50 ms/300 ms
  squeeze): no mode jumps. C and G pipes: drones within 4.5 c at every pad pressure. Overblown pipe: within
  2 c in its steadiest band, +13..+18 c at the squeezed top (its chanter's first register barely moves).

## Loudness
Recording: grand bourdon about 15-19 dB under the chanter (rms; 19 matching the fundamental, ~15 matching
the total, ours being a little duller). Slider rescaled for the cornemuses: 0.5 = that balance (default),
each 0.25 about 6 dB, 1 = +12 dB. Old default 0.6 was about as loud as the chanter. Petit bourdon 8 dB
under the grand (fundamentals). Drones menu: Off / Grand bourdon / Grand + petit bourdon; default Grand + petit
(Norm, as Blanc made them; his own original has no petit). Saved settings reset (new storage key). Duduk dam unchanged.
