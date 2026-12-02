# Cornemuse in G, and a forked upper B♭ on the C chanter (2026-12-02)

## Cornemuse in G

The C chanter scaled × 2/3 (`data/cornemuse_g/`), reed scaled with it, holes tuned with
`tune/cornemuse_holes.py` (diameter first, position if needed; limits × 2/3: 2.0–6.0 mm, 7 mm gap).

Copy × 2/3 before tuning, breath 0.47, cents from just: F −30, A −59, B −75, C −51, D +20, E −81,
F♯ −135, G′ −91 (all flat: the scaled copy's holes are too small, as on the C chanter).

Tuned, G = 398 Hz (G4 +26 c at A440):

| breath | F | A | B | C | D | E | F♯ | G′ |
|---|---|---|---|---|---|---|---|---|
| 0.44 | −21 | +7 | +7 | +4 | +5 | +12 | +8 | +15 |
| 0.47 | −22 | +4 | +6 | +3 | 0 | −4 | −2 | −3 |
| 0.50 | −24 | +1 | +5 | +1 | −6 | −15 | −6 | −8 |

| Hole | Scaled copy | Tuned |
|---|---|---|
| Thumb | 2.0 mm at 92.7 | 2.8 at 89.5 |
| 1 | 3.3 at 113.3 | 3.2 at 100.8 (12.5 up) |
| 2 | 3.3 at 134.7 | 3.6 at 122.8 (12 up) |
| 3 | 4.5 at 154.7 | 2.5 at 154.7 |
| 4 | 4.0 at 200.7 | 5.3 at 198.7 |
| 5 | 4.5 at 223.3 | 5.8 at 215.9 (7 up) |
| 6 | 3.3 at 248.7 | 5.4 at 247.7 |
| 7 | 3.3 at 270.0 | 3.3 at 270.0 (reference for G) |
| Vents (pair) | 4.5 | 6.0 each, the cap |

The same holes move as on the C chanter (1, 2 and 5 up; 3 smaller). The F sub-tonic stays 22 c flat with
the vents at their cap, like the C chanter's B♭ (−16 c). E and G′ move most with bag pressure (24–26 c
over ±6 %).

## Upper B♭ on the C chanter (tuned preset)

For entremain in F the chanter needs a B♭ above F; hole 1 gives B♮. Every pattern with the thumb closed
and hole 1 open was played (64 forks, breath 0.44 / 0.47 / 0.50). The best, cents above C:

| Pattern (Th 1–7) | at 0.47 | vs 16:9 (996) | vs 9:5 (1018) | spread |
|---|---|---|---|---|
| `xoxxxxox` | 1029 | +33 | +11 | 11 |
| `xoxxxxoo` | 1039 | +43 | +21 | 7 |
| `xoxxxoxx` | 1033 | +37 | +15 | 22 |

No fork reaches a B♭ that is a pure fourth above F (16:9): the best is 33 c sharp. `xoxxxxox` is a usable
9:5 B♭ (+11 c). A partly covered hole 1 (A fingering with hole 1 about 30 % open) reaches 996 c at 0.47,
but moves about 25 c per 10 % of opening and 20 c across the breath range.

Note: `tests/test_reed_cylinder.py::test_starts_near_a_third_of_closing_pressure` (duduk) fails on main
in the cloud workspace (numpy 2.x, empty array in a max); unrelated to this change. The other 60 tests
pass.
