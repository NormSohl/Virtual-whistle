# Extended duduk: 7 fingers + thumb, forked accidentals (2026-12-01)

Norm's request: an extended fingering with 3 upper fingers, 4 lower fingers and 1 thumb, so it uses exactly
the WARBL's eight hole sensors and no bell. The gaps in the scale are filled by cross-fingering as far as
possible. The lower back hole (10) is never opened.

Code:
- `tune/duduk_forks.py` surveys every fingering.
- `tune/fit_duduk_x.py` is the fit.
- `tune/duduk_lip.py` now takes a preset path and calibrates fork lip rows.
- Preset: `tune/presets/duduk_x.json`.
- `VW_DUDUK_X` and the `dudukX` instrument are in `web/reed-model.js`. The page takes its keys and note names from the instrument's chart.
- Tests: `tests/test_duduk_x.py`, plus three tests added to `tests/test_duduk_js.py`.

## On Duduk (A), forks don't work

All 384 fingerings were measured at breath 0.44, 0.5 and 0.6: the thumb covered, half or off, times every
combination of the seven fingers (`docs/results/2026-12-01-duduk-a-fork-survey.json`).

Every one of them sounds and holds steady. Every pitch lands within 35 cents of a natural note:
- **Forks:** the best accidental fork, C4 = R1 open with R2-R4 closed, is 34 cents short of a semitone, and the others are 70-90 cents short.
- **Why:** the fitted holes are 9-11.5 mm in a 12 mm bore, so the first open hole cuts the tube almost completely.

**Hole size decides fork depth.** With all holes the same size and not retuned, the five forks flatten by:

| hole diameter | A#3 fork | C4 fork | D#4 fork | F4 fork | G4 fork |
|---|---|---|---|---|---|
| 11.5 mm | -11 | -27 | -13 | -18 | -33 |
| 7 mm | -41 | -61 | -40 | -66 | -102 |
| 5.5 mm | -67 | -83 | -52 | -108 | -160 |

So the extended duduk is a separate instrument with smaller holes, refitted. Duduk (A) is unchanged.

## Chart and fitted result (breath 0.5 P_cr, 96 kHz, 30 C)

The pattern is the thumb, then L1 L2 L3 R1 R2 R3 R4. Thumb: x = covered, h = half off (back hole open),
o = off (back hole and top front hole open). For the fingers, 1 = closed.

| note | pattern | type | 0.44 | 0.5 | 0.6 |
|---|---|---|---|---|---|
| E3 | x1111111 | | +3.6 | +2.9 | +12.9 |
| G#3 | x1111110 | | +1.1 | -0.1 | +16.3 |
| A3 | x1111100 | | -4.6 | +0.4 | +15.9 |
| A#3 | x1111011 | fork | +9.1 | +1.9 | +13.4 |
| B3 | x1111000 | | -10.8 | -2.2 | +4.5 |
| C4 | x1110111 | fork | +4.2 | +2.5 | +4.7 |
| C#4 | x1110000 | | -4.4 | -4.9 | -4.6 |
| D4 | x1100000 | | +7.3 | +3.0 | +6.9 |
| D#4 | x1011111 | fork | -1.8 | +0.5 | +7.8 |
| E4 | x1000000 | | +1.4 | -0.6 | +6.8 |
| F4 | x0111111 | fork | -1.6 | +0.3 | +9.6 |
| F#4 | x0000000 | | -0.3 | -0.5 | +10.8 |
| G4 | h1111111 | fork | +2.0 | +0.2 | +13.0 |
| G#4 | h0000000 | | +6.0 | -0.3 | +14.4 |
| A4 | o0000000 | | +1.5 | -0.8 | +13.2 |

The 0.44, 0.5 and 0.6 columns are cents at each breath.
- **Overall:** 2.0 cents rms at breath 0.5, worst C#4 at -4.9. Within 17 cents at 0.44 and 0.6. Duduk (A) is within 20 cents there.
- **Steadiness:** the pitch varies by no more than 0.1 cent over a held note on any fingering.
- **Full breath:** at 0.8 the top notes go +40 to +58 cents sharp, as on Duduk (A).
- **Below G#3:** E3 to G#3 has no fork, because there is no open hole below R4 to close. Half-holing R4 fills it:

| R4 open | 0 | 4 % | 7 % | 15 % | 30 % | 100 % |
|---|---|---|---|---|---|---|
| plays | E3 | F3 -12 c | F3 +32 c | F#3 +10 c | G3 -12 c | G#3 |

The R4 sweep is at breath 0.5.
- **Earlier:** on Duduk (A), F3 needs about 2 % open.
- **The lip:** it covers the same notes from G#3: -100 cents gives G3, -200 gives F#3.
- **Not reached:** nothing above A4.

## Geometry

The fit is a least-squares fit (`scipy least_squares`, with a Jacobian taken in parallel) over 21 parameters:
- nine hole diameters,
- nine hole positions,
- reed cavity volume and channel length,
- body length.

The cost is the 15 chart errors, plus 0.5 cents per mm that a hole differs from the mean size (the paper's
holes are all the same size), plus spacing penalties.

| hole | 1 | 2 (thumb) | 3 L1 | 4 L2 | 5 L3 | 6 R1 | 7 R2 | 8 R3 | 9 R4 |
|---|---|---|---|---|---|---|---|---|---|
| diameter mm | 7.09 | 7.61 | 6.31 | 5.36 | 6.85 | 4.73 | 4.81 | 6.04 | 7.33 |
| position mm | 33.5 | 41.8 | 62.4 | 86.9 | 128.8 | 136.8 | 177.0 | 226.3 | 244.5 |

- Reed channel 58.3 mm and cavity 69.0 mm. Duduk (A): 53.0 and 63.9.
- Body 355.3 mm. Duduk (A): 354.
- Hole 10 keeps Duduk (A)'s size and position and stays closed.

Holes 5 and 6 (L3, R1) are only 8 mm apart. The C4 fork needs a small R1 hole high up, and C#4 needs it
not too flat. Holding them 18 mm apart left C#4 at -22 cents and E3 at +14 cents (8.6 cents rms). These
holes are virtual, and the fingers are on the WARBL, so the only hard limit is the model's: about 6 mm at
96 kHz. Freeing the body length is what fixed E3: +8 cents went to +3.

## Lip

`tune/duduk_lip.py` calibrates an F_r row for each natural fingering, as for Duduk (A). On a fork, those
rows bent too little: -57 to -83 cents at half lip where the target is -100. A fork plays about a semitone
below the natural note that shares its top open hole, so the same reed setting bends it less.

Each fork now has its own row, `lip_fork_scale`, keyed by the ten holes. `VwDuduk.setLip` uses that row
when the holes match the fork exactly, and the natural interpolation otherwise.

Measured in JS with the page's pitch tracker, every fork bends:
- -97 to -100 cents at half lip,
- -181 to -200 cents at full lip.

## Checks

- The JS engine matches C++ within 0.5 cents on E3 and three forks.
- The JS preset is checked against `duduk_x.json`, including the chart and the fork lip rows.
- All 59 tests pass. Use `PATH=~/.local/node/bin:$PATH`, because several whistle tests call `node`.
- **Headless Chrome:**
  - The instrument menu has "Duduk (A), extended".
  - It has 15 note keys, and each one sets its pattern and lights up with its own name.
  - The bell is not played: a tap leaves hole 10 closed.
  - Duduk (A) keeps its 11 keys and its working bell.

## Not checked

- No one has heard it. The page's audio for this instrument has not been run in a browser, only the same engine in jsc and node.
- The forks' timbre has not been compared with the natural notes.
- The tilt direction for the lip is still a guess, from step 3.
