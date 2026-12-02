# Grand cornemuse: the unmeasured top of the bore (2026-12-02)

Above about 83 mm from the chanter top the reamer doesn't reach, so the bore there (the pilot hole) is
unknown; the model uses 4.0 mm straight from the throat (35 mm) to 83 mm, from the 2005 throat reading.
Norm asked for tests varying it.

Method: the bore from 35 to 83 mm replaced by each shape below (joining the reamer cone where that is
wider); finger holes kept at the chanter's positions, only their diameters tuned
(`tune/cornemuse_holes.py` with position moves switched off) to just intervals from C at breath 0.47;
then every chart note played at bag pressures 0.40, 0.44, 0.47, 0.50, 0.55. "Jumping" = notes that leave
their register (> 300 c) anywhere in that range; spread = most any note moves over 0.44–0.50. The fork
row is left out of rms/worst.

| Top bore 35 → 83 mm | Reed, cm³ | Tonic | rms | worst | jumping | spread |
|---|---|---|---|---|---|---|
| 3.5 straight | 0.6 | C4 +91 | 22 | 57 | 0 | 26 |
| 3.5 straight | 0.8 | C4 +24 | 60 | 140 | 1 | 25 |
| 3.5 straight | 1.0 | C4 −43 | 95 | 197 | 1 | 81 |
| **4.0 straight (current)** | 0.6 | C4 +92 | 19 | 47 | 1 | 1138 |
| **4.0 straight (current)** | 0.8 | C4 +32 | 46 | 115 | 1 | 22 |
| **4.0 straight (current)** | 1.0 | C4 −17 | 82 | 176 | 1 | 21 |
| 4.5 straight | 0.8 | C4 +41 | 26 | 55 | 0 | 17 |
| 4.5 straight | 1.0 | C4 −4 | 50 | 110 | 0 | 16 |
| 4.76 straight (3/16 in) | 0.8 | C4 +40 | 25 | 51 | 0 | 17 |
| 4.76 straight (3/16 in) | 1.0 | C4 0 | 46 | 82 | 0 | 15 |
| 4.76 straight (3/16 in) | 1.2 | C4 −39 | 71 | 128 | 0 | 15 |
| 5.0 straight | 1.0 | C4 −4 | 48 | 88 | 0 | 14 |
| 5.0 straight | 1.4 | C4 −75 | 88 | 137 | 0 | 12 |
| 5.5 straight | 1.0 | C4 −25 | 56 | 111 | 0 | 12 |
| 5.5 straight | 1.4 | C4 −81 | 81 | 141 | 0 | 9 |
| 3.5 → 4.5 taper | 0.6 | C4 +120 | 13 | 37 | 0 | 18 |
| 3.5 → 4.5 taper | 0.8 | C4 +52 | 19 | 43 | 0 | 22 |
| 3.5 → 4.5 taper | 1.0 | C4 +1 | 46 | 109 | 0 | 18 |
| 4.0 → 4.76 taper | 0.8 | C4 +56 | 18 | 43 | 0 | 18 |
| 4.0 → 4.76 taper | 1.0 | C4 +7 | 35 | 73 | 0 | 15 |
| 4.0 → 4.76 taper | 1.2 | C4 −31 | 62 | 128 | 0 | 15 |
| 4.5 → 5.5 taper | 1.0 | C4 +1 | 49 | 95 | 0 | 11 |
| 4.5 → 5.5 taper | 1.4 | C4 −65 | 73 | 127 | 0 | 11 |

(cents; rms and worst from just, at 0.47.)

## What it shows

- **The current 4.0 mm straight section is the least steady:** at every reed volume one note (the B♭
  sub-tonic) leaves its register somewhere in 0.40–0.55. Every wider or tapered top makes all notes stay
  in register.
- **Wider is steadier:** spread falls from ~22 c (4.0) to 9–15 c (4.76–5.5).
- **A top that widens (taper) tunes best** with the holes where they are: 3.5 → 4.5 or 4.0 → 4.76 reach
  18–19 c rms at 0.8 cm³ (tonic about C4 +50) and 35 c rms at 1.0 cm³ (tonic C4 +7).
- **No shape reaches B with the holes in place:** every combination that brings the tonic below C4 −30
  leaves the scale 60–90 c rms off. The top of the bore changes steadiness and the fit around C, not the
  conclusion of the bigger-reed test: with the original hole positions this chanter sits near C.
- The geometry isn't changed: these are approximations until the copy's top bore is measured (drill bits
  pushed in from the reed end: 9/64 in = 3.57 mm, 5/32 in = 3.97 mm, 3/16 in = 4.76 mm).
