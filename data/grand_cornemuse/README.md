# Grand cornemuse chanter (speculative)

An 18th-century French grand cornemuse in a private collection, documented by
Norm in 2005: <https://www.sohl.com/2005/06/15/a-french-grand-cornemuse-18th-c-private-collection/>.
The chanter is original; Norm made a flamed-maple copy of it in the late 1980s
with a reamer he made for it. This model is speculative: the original's bore
was never measured directly, and nobody has recorded it playing.

## Sources for `geometry.json`

- **Length, holes, outside:** Norm's 2005 notes (mm from the chanter top).
  Hole diameters are from tracings; Norm noted the real throats are "a bit
  smaller". Hole 5 is oval (9 × 12), modelled as an equal-area circle. Hole
  7 is doubled, one side plugged with wax, so one hole is modelled. Body OD
  about 28 mm (from the tracing).
- **Bore:** Norm's reamer (2026-12-02).
  - Caliper: 16.0 mm at the foot line (the chanter's foot) and 10.5 mm at the
    middle line.
  - From photos: the middle line is about 305 mm above the foot line, and the
    tip about 582 mm above it. The narrow half tapers to about 4.5 mm at the
    tip, a photo estimate of about ±0.5 mm.
  - The reamer is two straight cones that meet at the middle line. Its tip
    stops below the 4 mm throat, which starts 35 mm from the top.
  - The inside of the bell (OD 66) is unknown, so the model uses 16 mm to the
    end.
- **Reed:** not modelled yet. Measured chanter-reed parameters (Carral 2005,
  Edinburgh thesis, Scottish Border chanter; open at
  <https://era.ed.ac.uk/handle/1842/10862>) are listed in the Hub row's
  "Grand cornemuse (speculative) plan".

## Chart

Norm's earlier chart: B♭ subtonic all closed, C = hole 7 open, natural
opening upward, thumb open = C′. Only intervals are fitted, not absolute
pitch.

## First result (2026-12-02, `tune/grand_cornemuse.py`)

- **Traced holes, reed volume 0.7 cm³:** C sounds 269 Hz (+48 c from C4). C to
  F are within 41 c, but from G up the notes are 140–280 c sharp: opening
  hole 3 jumps too far.
- **Fitted (holes may only shrink):** C to C′ within 5 c and B♭ 29 c flat,
  with a reed volume of 1.29 cm³ and C at 250 Hz.
  - Holes in mm (traced → fitted): Th 5.0 → 2.6, 1 6.0 → 5.7, 2 7.0 → 5.2,
    3 8.5 → 4.0, 4 9.0 → 7.7, 5 10.4 → 10.4, 6 8.5 → 5.8, 7 6.5 → 4.3.
  - That is much smaller than traced at Th, 3, 6 and 7. Either the throats
    really are that small, or the narrow half of the bore or the chart is
    off. The hole sizes on Norm's copy would settle it.

## Hole 3 from Norm's copy (2026-12-02)

Norm drilled hole 3 on his copy at 5 mm, close to the 4.0 mm the fit asked
for, so the 2005 tracings overstate the throats. With hole 3 held at 5 mm
and the others free to shrink:

- **Scale:** C to C′ within 21 c (G +21, B −16, E −14, the rest within 5). B♭
  is 25 c flat.
- **Fit values:** reed volume 1.41 cm³. Holes in mm: Th 3.1, 1 6.0, 2 6.2,
  3 5.0 (fixed), 4 8.1, 5 10.4, 6 6.2, 7 4.3.
- **Pitch:** C sounds 246 Hz, about B3 (−103 c from C4 at A440).
- **Still open:** the copy's other hole sizes would fix the rest; the thumb
  (3.1 vs 5.0 traced) and hole 7 (4.3 vs 6.5) move most.

## The holes were enlarged after the chanter was made

Norm (2026-12-02): the original's finger holes are almost certainly larger
than first made; there are signs of modification by later users. So the 2005
tracings show the holes as modified, and the fitted (smaller) sizes are
estimates of the holes as made. Norm's copy (hole 3 drilled 5 mm) is his
reconstruction of the original. Enlarging a hole raises its note, so later
players were probably sharpening flat notes or raising the chanter's pitch;
with the traced sizes the model plays G and above 140–280 c sharp, which
suggests they also used a different reed or fingering. The model targets the
chanter as made.

## Narrow half of the reamer (2026-12-02)

Norm measured the reamer 100 mm from its point and wrote ".5". Read as 5.0 mm,
the chanter came out near D4 with a 0.33 cm³ reed and B♭ 341 c flat. Read as
6.5 mm (which matches the photo), it is the better chanter, so 6.5 is in
`geometry.json`, marked unconfirmed until Norm rechecks.

Current fit (6.5 mm; hole 3 fixed at the copy's 5 mm; the rest may only
shrink):

- **Scale:** C to C′ within 22 c (G +22, E −21, D +10, the rest within 8).
  B♭ is 61 c flat.
- **Fit values:** reed volume 1.17 cm³. Holes in mm: Th 2.5, 1 5.6, 2 5.6,
  3 5.0, 4 9.0, 5 10.4, 6 7.2, 7 4.7.
- **Pitch:** C sounds 255 Hz (−42 c from C4).

## Caliper readings on the narrow half (2026-12-02, supersede the above)

The reamer is about 4.5 mm at 50 mm from its point and about 8.2 mm at 200 mm,
so the earlier ".5" at 100 mm was probably 5.5. Above about 83 mm from the
chanter top the reamer is under 4 mm, so the bore there is the unreamed
pilot, whose size is unknown (Norm); the 2005 throat reading of about 4 mm
is used.

Current fit (hole 3 fixed at the copy's 5 mm; the rest may only shrink):

- **Scale:** C to C′ within 31 c (B −31, G +18, C′ +14, E −12, D +10, the rest
  within 7). B♭ is 72 c flat.
- **Fit values:** reed volume 0.73 cm³, close to an uilleann C reed and
  staple. Holes in mm: Th 3.4, 1 5.7, 2 6.9, 3 5.0, 4 9.0, 5 10.4, 6 6.2,
  7 4.5.
- **Pitch:** C sounds 270 Hz (+58 c from C4 at A440).

## Thumb, hole 7 and bell from Norm's copy (2026-12-02)

Norm's copy has the thumb hole at 3 mm and hole 7 at about 5 mm (the fit had asked for 3.4 and 4.5), so
three holes are now held at the copy's sizes: Th 3, 3 5, 7 5. The bell is 28 mm inside at the end. How
long the flare is isn't known; a straight flare from the reamer line at 605 mm to 28 mm at 635 is
assumed.

Current fit (the other five holes may only shrink):

- **Scale:** C to C′ within 32 c (E −32, F −18, B −18, C′ +18, G +14, A +9, D +6). B♭ is 63 c flat.
- **Fit values:** reed volume 0.61 cm³. Holes in mm: Th 3.0, 1 5.6, 2 6.5, 3 5.0, 4 9.0, 5 10.4,
  6 7.5, 7 5.0. Holes 4 and 5 stay at their traced sizes.
- **Pitch:** C sounds 280 Hz (+120 c from C4 at A440): the flare shortens the instrument. Absolute
  pitch isn't fitted; a bigger reed lowers it.

## All holes from Norm's copy, bell flare 60 mm (2026-12-02)

Norm's copy, mm: Th 3, 1 5, 2 5, 3 6.8, 4 6, 5 6.8, 6 5, 7 5. This full list has hole 3 at 6.8, but an
earlier answer said 5 (asked). The taper meets the bell flare 60 mm from the end (575 from the top),
widening to 28 mm. Nothing in the bore or the holes is fitted now; only the reed volume.

- **With hole 3 at 6.8:** best reed 0.55 cm³, C 285 Hz.

  | | D | E | F | G | A | B | C′ | rms |
  |---|---|---|---|---|---|---|---|---|
  | cents | −42 | −69 | −48 | +61 | −2 | −15 | +35 | 45 |

- **With hole 3 at 5.0:** rms 40 c. G +12, the rest about the same.
- **Both:** B♭ is 44 c flat. D, E and F (holes 6, 5, 4 open) are 40–70 c flat with the copy's hole
  sizes, so in the model those holes act too small. Open questions: are the copy's holes undercut, are
  its hole positions the original's, and does the copy play in tune with this fingering?

## Chart corrected; hole 3 = 6.7 mm (2026-12-02)

Norm: G is thumb + three left-hand fingers (`xxxxoooo`). So the all-closed note is C; the earlier
chart (B♭ subtonic, C = hole 7 open) was one step off. Now C D E F G A B C′ D′, opening one hole at a
time from the bottom. Hole 3 on the copy is 6.7 mm (confirmed).

The impedance fit's first-peak pitch doesn't predict the reed (step 2), so the reed volume (0.7 cm³)
was chosen with the reed playing. At 0.45–0.55 of the closing pressure every note is within 20 c, and
in cents from target, measured from D: C −178, E −43, F +38, G −21, A +92, B −36, C′ +12, D′ −40.
Open: the all-closed C is too flat (vent holes in the bell? flare shape?), and A (hole 3, 69 mm above
hole 4) is sharp.

## Bell vent holes (2026-12-02)

Norm: two vent holes on opposite sides of the bell, 6.7 mm, centreline 110 mm from the bell end (525
from the top), always open. The model has them as one hole of the combined area (9.5 mm), since the two
sit at the same height. They fix the low C: from 178 c flat to within ~40 c.

With the reed playing, reed volume 0.65 cm³ at 0.40–0.48 of the closing pressure: no register jumps.
Above ~0.65 cm³ (or a harder squeeze) the low C overblows to its octave. In cents from target, measured
from C at 0.44:

| D | E | F | G | A | B | C′ | D′ |
|---|---|---|---|---|---|---|---|
| +35 | −21 | +63 | −3 | +160 | +16 | +75 | +12 |

A (hole 3 opened) is still the outlier and the least steady (50 c across the range). Open: are the 2005
hole positions right on the copy, especially hole 3 at 232 mm?

## Hole positions checked; reed volume 0.8 cm³ (2026-12-02)

Norm's photos of his copy against a rule from the reed end: holes 1–3 at ~172, ~201, ~233 mm, within
2–3 mm of the 2005 positions (170, 202, 232). So hole 3 isn't misplaced; the wide G→A step is in the
geometry.

A larger reed volume narrows that step, but the low C then overblows to its octave in a pocket of bag
pressure (fundamental 60–90 dB below the octave: real, not a tracker error). Legato playing (one start,
fingers changed at steady pressure) gives the same pitches as restarting each note.

| Reed volume, cm³ | Bag pressures where low C stays down |
|---|---|
| 0.65 | 0.34–0.50 |
| 0.70 | 0.34–0.48 |
| 0.75 | 0.34–0.36 and 0.44–0.48 |
| 0.80 | 0.34 and 0.44–0.50 |
| 0.90 | 0.34–0.36 and 0.44–0.52 |

Chosen: 0.8 cm³ at 0.47 (0.44–0.50, every note within 22 c). Cents from target, from C (C ≈ 233 Hz,
B♭3):

| D | E | F | G | A | B | C′ | D′ |
|---|---|---|---|---|---|---|---|
| +31 | −24 | +46 | −22 | +61 | −54 | −5 | −50 |

The steps that are off: G→A is 283 c and A→B only 85 c.

## All hole positions checked on Norm's copy (2026-12-02)

Norm's top-down photos with the rule laid along the chanter. The rule's zero is at the reed end (within
~2 mm) for holes 1–4. For the lower holes the rule was moved down, so only the spacings are read; hole 4
ties the two together.

| | 1 | 2 | 3 | 4 | 5 | 6 | 7 | vents |
|---|---|---|---|---|---|---|---|---|
| Copy, mm from top | ~172 | ~200 | ~228–233 | ~296–301 | +34 | +37 | +33 | +121 |
| 2005 notes | 170 | 202 | 232 | 301 | +34 | +38 | +32 | +120 |

(The lower rows are spacings from the hole before.) Everything agrees within ~3 mm, so the 2005
positions stay. Hole 7 is doubled on the copy too, the twin on the other side plugged. The thumb hole
wasn't in view. The sharp A is not a misplaced hole.
