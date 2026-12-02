# Cornemuse in modern C (2026-12-02)

## 1. Stretch, throat and vents (`tune/cornemuse_c_design.py`)

Holes at the 2005 traced sizes × 6/6.5 (hole 7: 6.0 mm), reed 0.8 cm³, staple opening = throat area. For each
throat, the stretch below the 35 mm socket sets C (hole 7 open) to C4; the bell vents (6.7 mm pair, the
copy's) are moved to set the all-closed B♭ 9:8 below C. Then both notes over bag pressure 0.40–0.55:

| Throat | Stretch | Length | Vents at | C vs C4, 0.40 … 0.55 | B♭ vs 9:8 |
|---|---|---|---|---|---|
| 3.5 mm | 1.040 | 659 mm | (vents at size cap) | −3 … +1156 (jumps at 0.55) | jumps at 0.50 |
| **4.0 mm** | **1.054** | **667 mm** | **510 mm** | **+2 … −1** | **0 … +1** |
| 4.5 mm | 1.044 | 662 mm | 507 mm | +5 … −4 | −1 … +1 |
| 5.0 mm | 1.035 | 656 mm | 501 mm | +6 … −4 | −2 … +1 |

4.0 mm is the steadiest; chosen.

## 2. Holes fitted, with a three-finger B♭ fork

`tune/cornemuse_holes.py` (diameter first, position if needed), plus:
- **B♭ fork `xoxxoooo`** (thumb, holes 2 and 3 down), target 16:9 above C (a pure fourth above F, for
  entremain in F). Two- and three-finger forks on the first fit were 48–79 c sharp. A small hole 1 vents
  less, so closing holes 2–3 below it pulls the pitch down further: hole 1 held at 3.0 mm (`fixed_dia`) and
  moved up to keep B in tune, which needs the thumb hole higher.
- **Hole 7** then sized for C4 exactly.

| | Th | 1 | 2 | 3 | 4 | 5 | 6 | 7 | vents |
|---|---|---|---|---|---|---|---|---|---|
| 2005 position, mm | 139 | 170 | 202 | 232 | 301 | 335 | 373 | 405 | (copy 525) |
| Fitted position | 132.8 | 142.8 | 185.7 | 227.2 | 299.6 | 325.4 | 375.2 | 425.0 | 509.7 |
| Fitted diameter | 2.6 | 3.0 | 4.3 | 4.7 | 4.7 | 5.4 | 6.2 | 5.0 | 4.4 pair |

Length 667 mm (5 % longer). Holes 3–6 end up within 10 mm of the original's positions; hole 1 moves 27 mm up
for the fork.

## 3. Result

C = 261.5 Hz (−0.8 c from C4 at A440). Cents from just (B♭′ = the fork, from 16:9):

| breath | B♭ | C | D | E | F | G | A | B♭′ | B | C′ | C drift |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 0.40 | jumps | 0 | −4 | +1 | +2 | +4 | +20 | +26 | +28 | +16 | −2 |
| 0.44 | +2 | 0 | −3 | −1 | 0 | +4 | +10 | +10 | +13 | +5 | −1 |
| 0.47 | 0 | 0 | −2 | −2 | −2 | +3 | −1 | −1 | 0 | −2 | 0 |
| 0.50 | −1 | 0 | −1 | −2 | −4 | 0 | −7 | −4 | −6 | −5 | +1 |
| 0.55 | −3 | 0 | +1 | −3 | −7 | −8 | −9 | −3 | −8 | −5 | +1 |

Every note within 3 c of just at the playing breath, the fork included. Over 0.44–0.50 the top notes move
most (A 17 c, B 19 c, fork 14 c). The B♭ sub-tonic jumps an octave at 0.40 (bag pressure too low); fine
from 0.44 up.

## G pipe (modern G, `tune/cornemuse_g_design.py`)

The modern-C pipe × 2/3 (reed scaled too), then refitted: stretch 0.9945 (length 442.6 mm), vents at
336.3 mm, hole 1 2.39 mm (fork), hole 7 3.95 mm. G = 391.6 Hz (−1.6 c from G4). Cents from just (F′ = fork,
from 16:9):

| breath | F | G | A | B | C | D | E | F′ | F♯ | G′ |
|---|---|---|---|---|---|---|---|---|---|---|
| 0.40 | +1 | 0 | −5 | −2 | −48 | +5 | +20 | +24 | +5 | +15 |
| 0.44 | +1 | 0 | −4 | −1 | +5 | +3 | +10 | +10 | +2 | +7 |
| 0.47 | +2 | 0 | −2 | 0 | +1 | −2 | −2 | −3 | 0 | −2 |
| 0.50 | +2 | 0 | −1 | 0 | −6 | −7 | −11 | −2 | +1 | −4 |
| 0.55 | +3 | 0 | −1 | −2 | −23 | −13 | −16 | +12 | +3 | +4 |

Every note within 3 c at the playing breath; C moves most at the edges of the pressure range.

## On the play page

`web/chanter-model.js` ports `dsp/chanter.hpp` to JavaScript; `tests/test_cornemuse_js.py` checks it plays
the C pipe's chart within 2 c of the C++ engine. The page's pad is bag pressure: the first 4 % ramps to 0.42
of the closing pressure, the rest spreads 0.42–0.56 (from silence it starts and plays C4 within 1.2 c at soft,
middle and hard settings). Thumb half off opens the thumb hole; the bell isn't played; no lip.

## Equal-tempered versions (`tune/cornemuse_fit.py`)

Each pipe also comes in equal temperament, for playing with fixed-pitch instruments (in the spirit of
Blanc's 1970s bore). Same body, throat, reed and fingering; only the hole sizes and positions differ.
Fitted with `CORNEMUSE_TEMPERAMENT=equal` (targets 100 c per semitone instead of the chart's just
intervals): hole tuner, then hole 1 for the fork and hole 7 for the tonic, three rounds. Presets:
`tune/presets/cornemuse_c_equal.json`, `cornemuse_g_equal.json`.

Error in cents against each pipe's own target (A440 tonic), breath 0.47, C++ model:

| Pipe | low | tonic | 2 | 3 | 4 | 5 | 6 | fork | 7 | octave |
|---|---|---|---|---|---|---|---|---|---|---|
| C, just | B♭ 0 | C −1 | D −3 | E −2 | F −3 | G +2 | A −2 | B♭′ −2 | B 0 | C′ −3 |
| C, equal | B♭ 0 | C +1 | D +1 | E −1 | F +3 | G +1 | A 0 | B♭′ +1 | B 0 | C′ +1 |
| G, just | F 0 | G −2 | A −4 | B −2 | C 0 | D −4 | E −3 | F′ −5 | F♯ −1 | G′ −3 |
| G, equal | F −2 | G 0 | A +2 | B −2 | C 0 | D −1 | E −2 | F′ 0 | F♯ 0 | G′ 0 |

Thumb hole (Norm): it is on the back, so it may sit anywhere at or above hole 1, never below; its height
matters for how the octave speaks. A sweep on the C equal pipe (thumb 134 → 95 mm, each refitted for C′ and
B): the higher the thumb, the more C′ wanders with breath (spread 4 c at 134 mm, 25 c at 115, 40+ c sharp
at 95). The first fit's B, 8 c flat, came from the tuner keeping hole 1 10 mm from the thumb where the model
needs only 8. Final: thumb 130 mm (2.2 mm), hole 1 at 141.3 mm (2.94 mm), fitted together for C′, B and the
fork; C′ spread over breath 0.42–0.56 is about 10 c, as before. All four are on the play page and match the C++
model within 2 c (`tests/test_cornemuse_js.py`).
