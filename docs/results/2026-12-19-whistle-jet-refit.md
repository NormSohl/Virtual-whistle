# Generation D: whistlesim's three points, and a jet refit (2026-12-19)

Norm shared a Chiff and Fipple post about whistlesim with three ideas (clicks on note changes, tone that doesn't change
with breath, a weak bottom note) and asked to check the whistles, then to refit the jet.

## 1. Clicks on note changes: none
Page-like renders (48 kHz out, model at 96 kHz, 128-sample blocks, breath ramp per block, fingers by `vwFingerStep`,
WARBL frames every 2 ms, a moving finger at half cover for one frame): every neighbouring pair both ways, both
registers, breaths at 30 and 70 % of the chart bands' overlap; slurs, a 30 ms breath gap, a dip to 30 %, and a release
just before the fingers move. No bursts above the held note's own high band (at most +8 dB over it, which sits
15 to 25 dB under the note), no stray tones above the second register's own noise. Same after the refit. The lossy
finger is not needed on the whistles.

## 2. Tone with breath, and the refit
Norm's sweep recording (`data/generation_d/recordings/2026-11-01_halfholes_cnat_sweeps.m4a`), median harmonics re the
fundamental: the real whistle's tone barely changes with breath, but it is far brighter than the model was, and the model
had almost none of its even harmonics. Middle of each chart band (2nd / 3rd / 4th harmonic, dB re the fundamental;
level change from 30 to 70 % of the band):

| Note | Real | Before | After | Level, before | Level, after |
|---|---|---|---|---|---|
| D | -15 / -8 / -17 | -68 / -15 / -82 | -12 / -15 / -34 | -2.2 | +1.2 |
| D' | -14 / -16 / -19 | -82 / -26 / -93 | -34 / -36 / -56 | -0.9 | +0.7 |
| G | -13 / -6 / -22 | -62 / -14 / -61 | -23 / -15 / -57 | -1.6 | +0.1 |
| G' | -15 / -17 / -31 | -88 / -35 / -88 | -48 / -36 / -37 | -1.3 | 0.0 |
| B | -9 / -19 / -12 | -65 / -27 / -75 | -27 / -27 / -42 | -4.1 | -1.2 |
| B' | -9 / -32 / -33 | -76 / -44 / -75 | -29 / -29 / -29 | -0.2 | +0.3 |
| C# | -6 / -11 / -14 | -78 / -30 / -87 | -33 / -44 / -56 | -0.9 | +0.4 |
| C#' | -8 / -29 / -34 | -82 / -35 / -80 | -43 / -31 / -30 | +2.3 | +2.4 |

Why the model was dull:
- Its sound was the bore pressure at the window, which is smallest at the bore's resonances, where the harmonics sit.
  Radiated sound goes with the rate of change of the flow out of the window (`outputFlow`).
- The jet was deeply saturated (a square split), so the labium offset hardly mattered and no even harmonics formed. A
  real jet follows the acoustic displacement, the integral of the window flow (Fletcher): one `jetStrouhal` pole on the
  deflection, far below the note (`jetPolesOnDeflection` 1), with the jet's receptivity refit.
- The band limit's two poles sat on the split flow at about the note's own frequency, so they took the harmonics off.
  The split flow now has two poles of its own at 38 times that edge (`jetPostRatio`).

Tried and dropped: a jet that thins as it speeds up (the post's pressure-dependent offset; no effect on a saturated jet),
both band-limit poles on the deflection (subharmonics), sound from the open holes and the foot as well (the second
register's fundamental nearly cancelled, and too much above 10 kHz).

The refit (Nelder-Mead over the jet's receptivity, offset, gain, band edge, travel time and post ratio): each register
inside its chart band at every breath tried, pitches within a few cents, the recording's harmonics, nothing above 10 kHz
above the recording's level, loudness rising with breath. Scale tuning against Norm's takes: 10.4 cents rms, 21.6 max
(10.3 and 23.0 before). The refit jet runs close to its threshold, so notes start with the jet's onset kick
(`jetOnset` 1, as on the three-hole pipes); without it a low D from silence took seconds to grow out of the noise.

Left: the 2nd harmonic is still weaker than real on the notes with many open holes (B, C#) and in the second register.

## 3. The bottom note
Pitch is right (low D 599-600 Hz, his recordings 593-598). The low D is about 11 dB under G in the model, before and
after; his recordings have about 6.5 dB. Generation D's tuning comes from the measured whistle, not an optimiser, so
the post's point about tuning pulling the bottom register doesn't apply. Not fixed here.

## Clips (`/mnt/project-files/whistle-check/`)
- `generation-d-scale-and-swells-BEFORE.wav`, `-AFTER.wav`: first-register scale, second-register scale, then a breath
  swell on G and on low D, page-like, loudness matched.
- `your-generation-d-recording-G-B-D.wav`: excerpts of his own sweep recording, for comparison.
