# Grand cornemuse: holes tuned with the reed playing (2026-12-02)

Norm's brief:
- Start from his copy as measured, adjusting hole diameter first and position only if that isn't enough.
- Stability matters more than accuracy.
- Targets are just intervals from C (played against a C drone). F and G must be solid; thirds may lean
  just.

Chart: B♭ all closed (vents), C = hole 7, then one hole at a time; G = `xxxooooo` (fork `xxxoxxoo` also
usable).

Tool: `tune/cornemuse_holes.py`, starting from `tune/presets/grand_cornemuse_copy.json` and writing
`tune/presets/grand_cornemuse.json`. Reed volume 0.8 cm³, playing breath 0.47 of the closing pressure;
spread measured at ±6 %.

## Copy as measured

C 268 Hz (+39 c from C4). Cents from just:

| B♭ | D | E | F | G | A | B | C′ |
|---|---|---|---|---|---|---|---|
| −27 | −59 | −71 | −51 | +28 | −69 | −125 | −82 |

## Tuned

C 267 Hz (+35 c from C4).

| | B♭ | C | D | E | F | G | A | B | C′ |
|---|---|---|---|---|---|---|---|---|---|
| cents from just | −16 | 0 | −3 | +1 | −3 | 0 | −3 | −2 | −3 |
| spread, c | 1 | 2 | 2 | 1 | 0 | 4 | 16 | 8 | 13 |

| Hole | Copy | Tuned |
|---|---|---|
| Thumb | 3.0 mm at 139 | 4.5 mm at 136 (moved 3 mm up) |
| 1 | 5.0 at 170 | 4.8 at 152 (moved 18 up) |
| 2 | 5.0 at 202 | 5.6 at 187 (moved 15 up) |
| 3 | 6.7 at 232 | 3.8 at 232 |
| 4 | 6.0 at 301 | 8.1 at 299 (2 up) |
| 5 | 6.8 at 335 | 8.2 at 323 (12 up) |
| 6 | 5.0 at 373 | 7.4 at 373 |
| 7 | 5.0 at 405 | 5.0 at 405 (reference for C) |
| Vents (pair) | 6.7 | 9.0 each, the cap |

Diameters are limited to 85 % of the local bore and 9 mm. E, A and B could not reach pitch by diameter
alone, so holes 5, 2 and 1 moved up. B♭ stays 16 c flat with the vents at the cap; a larger vent or a
vent moved up would fix it.

Hole 3 had to shrink to 3.8 mm for G: the copy's 6.7 mm plays G 28 c sharp. That agrees with Norm's note
that the original's holes were enlarged by later players.
