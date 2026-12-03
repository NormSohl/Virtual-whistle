# Grande cornemuse bourbonnaise 24 pouces with a second register (2026-12-02)

Norm: the originals overblow by several notes, and that matters. Leave the current models alone and start
a new fit from the same starting point, including a reasonable second octave. New instrument
`data/cornemuse_c_octave/`, built by `tune/cornemuse_octave_design.py`; `cornemuse_c` and `cornemuse_g` are
unchanged.

## 1. How far up: fingering charts

| Source | Instrument | Range | How the top is played |
|---|---|---|---|
| [Jon Swayne, Fingering chart: Chanter in G](https://www.jonswayne.com/resources) (PDF) | Border/student chanter in G, half-closed fingering, lower-thumb hole | F4 to C6 | G5 = thumb open, fingers down; A5, B♭5, B5, C6 = the A4–C5 fingerings with the thumb closed |
| [Jon Swayne, Bagpipes](https://www.jonswayne.com/bagpipes) | Border pipes | "one and a half octaves" | "The upper octave is reached by increasing the bag pressure." |
| Swayne, Pastoral chanter in E♭ chart | Pastoral (bellows) | two octaves, to E♭6 | upper octave by pressure, mixed open/half-closed fingerings |
| [chrisrobertmusictrad, Béchonnet and Centre musettes](https://chrisrobertmusictrad.wordpress.com/articles/la-musette-bechonnet-et-les-musettes-du-centre-france/) | Blanc–Dubois Centre bore (1970s) | "un ambitus d'une octave et demie avec des notes justes et fiables sur la seconde octave" | not described |
| [Keltelec, KCentre](https://www.keltelec.com/kcentre.html) (electronic trainer, 16-pouce) | — | "on peut ainsi jouer à l'octave l'étendue de la main inférieure" | an extra thumb hole slightly above the usual one |
| Bernard Blanc, «La voie des bourbonnaises» (research notes, branch `research/cornemuse-bourbonnaise`) | Grande bourbonnaise | "went up to the octave" | his bores needed much work to overblow |

The Centre France charts on deschosesetdautres.free.fr, cornemuse17.free.fr and cartron.xyz could not be
fetched (TLS certificate mismatch).

**Target for the C pipe:** the octave and a half these sources agree on. C5 with the thumb (already in the
chart), then the lower-hand notes overblown, as on Swayne's chanter: **D5, E5, F5** from the D4, E4, F4
fingerings at higher bag pressure. Top note F5.

## 2. Why the current C pipe doesn't overblow

Bag pressure raised on `cornemuse_c` (fraction of the reed's closing pressure; the page plays 0.42–0.56):
B♭3 and C4 jump to a flat octave at 0.8–0.95; D4 to C5 never jump, up to 1.1.

Impedance model, first two resonances per fingering (octave = second peak vs twice the first; ratio =
|Z| of the second peak over the first):

| | B♭ | C | D | E | F |
|---|---|---|---|---|---|
| `cornemuse_c` octave | −82 c | −75 c | −9 c | +65 c | +110 c |
| `cornemuse_c` ratio | 1.13 | 0.90 | 0.72 | 0.60 | 0.53 |

Sensitivity (C/D/E/F): reed volume and the upper cone move both octave and ratio a lot; hole sizes
(×0.8–×1.4) and the foot hardly at all. A wider upper cone strengthens the second resonance but sends it
sharp; a smaller reed volume or narrower throat pulls it back.

Bore + reed fit in the impedance model (throat, bore at 107/265/346 mm, reed volume; four starts agree):
throat ~3.5 mm, 4.9 / 9.2 / 11.9 mm, 0.48 cm³ gives C–F octaves within ~20 c and ratios 0.97–1.36.

But the time-domain model (the one that plays) disagrees: on that bore its second resonance is weaker
(impulse response: ratio ~0.56 for every note, 70–135 c sharp without the reed volume, which the impulse
mode leaves out). Reed settings (stiffness 45–70 MPa/m, opening 0.225–0.35 mm, Q 6–20, resonance
3.5–5.5 kHz, width 3.5–7 mm, recovery) change nothing about which notes overblow. A grid in the
time-domain model found a bore where C, D, E and F all jump to within 4–15 c of their octaves at 0.85:
**throat 3.4 mm, 5.5 / 10.0 / 12.5 mm, reed 0.48 cm³** (was 4.0 mm, 4.5 / 8.2 / 10.5 mm, 0.8 cm³).

## 3. First fit (`tune/cornemuse_octave_design.py`, run 1)

Stretch ×1.0841 below the socket for C4 (length 720.6 mm, was 667), vents 9.0 mm pair at 557.8 mm for B♭.
Holes refitted to just intervals; fork via hole 1; hole 7 for exact C4.

| | Th | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
|---|---|---|---|---|---|---|---|---|
| position, mm | 192.8 | 217.8 | 225.8 | 260.1 | 339.0 | 377.8 | 421.2 | 457.8 |
| diameter, mm | 3.86 | 4.80 | 3.25 | 3.33 | 4.26 | 7.20 | 6.70 | 4.51 |

Register map, cents above C4 (targets B♭ −204, C 0 … C′ 1200; overblown D″ 1404, E″ 1586, F″ 1698):

| breath | B♭ | C | D | E | F | G | A | B♭′ | B | C′ |
|---|---|---|---|---|---|---|---|---|---|---|
| 0.44 | −206 | 0 | 204 | 386 | 501 | 703 | 884 | 1007 | 1105 | 1200 |
| 0.47 | −209 | 0 | 205 | 387 | 500 | 703 | 886 | 995 | 1104 | 1200 |
| 0.50 | −212 | 0 | 206 | 388 | 498 | 704 | 888 | 990 | 1104 | 1200 |
| 0.56 | −216 | 0 | 207 | 389 | 496 | 706 | 892 | 989 | 1102 | 1199 |
| 0.62 | **1803** | 0 | 208 | 389 | 493 | 707 | 894 | 993 | 1099 | 1199 |
| 0.80 | 1805 | −4 | 208 | 390 | **1699** | **1888** | 900 | 1002 | 1070 | 1198 |
| 0.92 | 1805 | 11 | 210 | 403 | 1698 | 1891 | 904 | 1005 | 1070 | 1198 |

- First register: every note within 7 c of just at 0.44–0.50, B 16 c sharp.
- Overblown: **F″ at 0.80, +1 c**; G″ at 0.80, −14 c (a bonus). D and E do not jump (they did on the
  starting holes), and C stays down.
- Problems: the B♭ sub-tonic jumps (to its twelfth) from 0.62, inside the page's breath range's reach; the
  holes bunched up (1 and 2 only 8 mm apart, the model's limit) and moved far down; the stretched length,
  720.6 mm, is about 26 Bourbonnais pouces, no longer a 24-pouce.

Next: put the overblown notes into the fit (hole positions and the upper bore together), keep B♭ in its
first register to ~0.75, and hold the holes nearer the original layout.

## 4. Norm's decisions, and the pinched thumb (`tune/cornemuse_pinch.py`)

Norm (2026-12-02): the sub-tonic jumping doesn't matter, only the notes that extend the scale; leaving the
reamer profile is fine; a longer chanter if needed, named by Blanc's sizes (a C chanter is a 23-pouce);
pinching the thumb hole is fine.

Run-1 instrument, cents above C4, rows = thumb-hole openness, columns = bag pressure 0.56 / 0.65 / 0.75 / 0.85:

| | thumb | 0.56 | 0.65 | 0.75 | 0.85 |
|---|---|---|---|---|---|
| D″ (1404) | closed | 207 | 208 | 208 | 208 |
| | 0.15 | 1396 | 1401 | 1406 | 1409 |
| | 0.30 | 1398 | 1402 | 1407 | 1411 |
| E″ (1586) | closed | 389 | 389 | 390 | 1603 |
| | 0.15 | 487 | 1621 | 1621 | 1621 |
| F″ (1698) | closed | 496 | 492 | 489 | 1697 |
| | 0.15 | 592 | 647 | 1727 | 1729 |

- **D″: thumb pinched** (15–30 % open), within 8 c of just from 0.56 to 0.85.
- **E″: thumb closed, 0.85**, 17 c sharp (pinched it speaks lower, from 0.65, but 35 c sharp).
- **F″: thumb closed, 0.85**, 1 c flat.

The whole extension D5–F5 plays. Open: E″ 17 c sharp and needs 0.85; the holes still bunch (1 and 2 are 8 mm
apart). The play page caps bag pressure at 0.56, so this instrument needs a wider pad range there.

## 5. Refined fit (runs 2–5)

Norm: close finger holes only if necessary. Changes, each from what the run before showed:

- **Run 2:** front holes at least 16 mm apart (`tuning_limits.gap`), thumb to hole 1 8 mm (`thumb_gap`, new,
  optional in `tune/cornemuse_holes.py`; defaults to `gap`, so the other instruments are unchanged); hole 1
  no longer held for the fork (holding it made the tuner slide hole 1 onto hole 2 to tune B). Holes spread,
  but the wider upper bore left hole 1 and the thumb sharp at the 2005 places, both shrank to 2.5 mm, and C′
  and B went unstable. The B♭ sub-tonic, now overblowing, was misread by the vent tuning (vents 9 → 5.4 mm).
- **Run 3:** hole 1 and the thumb start lower; the B♭ row is `"tune": false` (new, optional: reported, not
  tuned), so the vents stay at the stage-2 design (6.7 mm pair). C′ (all open) still swung −48…+22 c with
  bag pressure.
- **Run 4:** C′ fingered as on Swayne's chanter, thumb off with the tonic fingering below (`oxxxxxxo`):
  steady to ±2 c from 0.40 to 0.92, but +20 c.
- **Run 5:** hole minimum 2.0 mm. The thumb hole shrank to 2.3 mm and C′ stayed +20 c: with the thumb as a
  vent, C′ is the C fingering's own second resonance, a bore property (as the stretch of D″–F″).

Run 5 holes (stretch ×1.0874, length 722.7 mm; vents 6.7 mm pair at 556.8 mm):

| | Th | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
|---|---|---|---|---|---|---|---|---|
| position, mm | 196.0 | 206.8 | 226.4 | 260.8 | 339.9 | 378.9 | 422.4 | 459.1 |
| diameter, mm | 2.30 | 4.38 | 3.34 | 3.29 | 4.41 | 6.10 | 7.10 | 4.72 |

Front holes 19.6 mm apart at the closest (1–2), the thumb 10.9 mm above hole 1.

Register map, cents above C4 (B♭′ column = the old fork `xoxxoooo`):

| breath | B♭ | C | D | E | F | G | A | B♭′ | B | C′ |
|---|---|---|---|---|---|---|---|---|---|---|
| 0.44 | 1024 | 0 | 206 | 388 | 500 | 702 | 882 | 1048 | 1087 | 1221 |
| 0.47 | 1025 | 1 | 207 | 387 | 499 | 703 | 885 | 1045 | 1088 | 1220 |
| 0.50 | 1025 | 1 | 208 | 385 | 497 | 703 | 886 | 1040 | 1089 | 1223 |
| 0.56 | 1026 | 1 | 210 | 382 | 495 | 704 | 890 | 1036 | 1090 | 1221 |
| 0.74 | 1026 | 0 | 213 | 375 | 1692 | 705 | 898 | 1035 | 1096 | 1220 |
| 0.86 | 1025 | −1 | 214 | 372 | 1694 | 707 | 904 | 1036 | 1101 | 1219 |
| target | −204 | 0 | 204 | 386 | 498 | 702 | 884 | 996 | 1088 | 1200 |

Overblown (cents above C4 at 0.56 / 0.65 / 0.75 / 0.85 / 0.95):

| | fingering | target | | | | | |
|---|---|---|---|---|---|---|---|
| D″ | `xxxxxxoo`, thumb pinched 20 % | 1404 | 1403 | 1409 | 1414 | 1417 | 1419 |
| E″ | `xxxxxooo` | 1586 | 382 | 378 | 375 | **1581** | 1581 |
| F″ | `xxxxoooo` | 1698 | 495 | 493 | **1692** | 1694 | 1695 |

Fork survey (thumb closed, hole 1 open, 64 patterns at 0.44/0.47/0.50): nothing near 16:9 (best +18 c,
`xoxoooox`); **`xoxooooo`** (thumb + L2) plays 9:5 (1018) within 1 c, spread 3 c. The chart now uses it;
Norm accepted it (2026-12-02; he had chosen 16:9 on the C pipe, for entremain in F).

Summary: C to B within 5 c of just at 0.44–0.50; C′ steady, +20 c; D″ 0…+15 c pinched; E″ −5 c at 0.85;
F″ −6 c at 0.75; B♭′ (9:5 fork) +1 c. The sub-tonic plays its upper register (Norm: doesn't matter).

Norm (2026-12-02): the 9:5 fork is fine; C′ at +20 c is acceptable for now. Next: the play page (wider
bag-pressure range for this instrument, thumb pinch on the WARBL).
