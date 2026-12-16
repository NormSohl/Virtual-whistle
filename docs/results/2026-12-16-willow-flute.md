# Willow flute in D (seljefløyte / sälgflöjt / videflöjt), 2026-12-16

Norm: add the Scandinavian willow flute, played only with a finger over the bottom end, on the WARBL bell sensor. The
sound he wants is Styrbjörn Bergelt's videflöjt on "Tagelharpa och videflöjt" (MNW, 1979). Bergelt's own building
notes are in that LP's booklet (sections Byggandet, Naturskalan, Videflöjten), not online; Norm will send photos.
Until then this flute uses typical sizes.

## Instrument

| | |
|---|---|
| window to foot | 565 mm (open fundamental near D4, so the playing range starts at D5) |
| bore | 14 mm, straight (willow bark tube; sizes found: 8 to 16 mm, 40 to 80 cm long) |
| window | 5.0 x 10.0 mm, labium wall 2.0 mm |
| jet | the default (Generation D) jet; max pressure 3000 Pa (page 1.0) |
| wall losses | full, always (rough bark; also keeps the stopped series clean at the top) |
| finger holes | none |

Bobinska and Buikis ("A mathematical model for a willow flute", Norm's link) model the same flute as a 1D pipe whose
end condition (1 - h) p + h p_x = 0 slides from open (h = 0) to closed (h = 1); their flute in C is about 656 mm long,
which fits 565 mm in D. They give no bore and no curve for partial cover.

## Model change: a foot a finger stops

`VwWhistle.setFootCover(cover)`: the foot reflection is now that of an orifice of open area 1 - cover (a fraction of
the bore's), reflection (-1 + s tau) / (1 + s (tau + tl) + s^2 tau tl) with tl = a sqrt(o) / c and
tau = (1.2266 a / (c sqrt(o)) - tl) / 2, so the low-frequency delay is twice the orifice's end correction. At cover 0
it is exactly the old open end (bit-identical: null test, every instrument); as the cover goes to 1 the reflection goes
to +1 (minimum open area 1e-8). A finger is soft, so a covered end reflects 97 % (VW_FOOT_ABSORB 0.03, scaled by the
cover): without it the stopped series, played loud and then softer, fell into a rough multiphonic and then noise
between page breath 0.83 and 0.2; with it each harmonic steps down to the next.

The pitch only moves when the end is nearly covered (cover 0.9: F#6 -41; 0.99: F6 +4; 0.9999: E6 +37; 1: E6 +22, at
page breath 0.3), so the file's foot curve maps the bell sensor's coverage c to the cover 1 - (1 - c)^4, which spreads
the slide over the sensor.

## Notes (page breath, a fraction of 3000 Pa; upward breath staircase, 0.01 steps of 0.25 s at 96 kHz)

Each note checked at the middle of its band with a fresh flute (`node tune/willow_flute.js check`):

| note | foot | harmonic | band | heard |
|---|---|---|---|---|
| A4 | stopped | 3 | 0.02-0.04 | -4 c |
| D5 | open | 2 | 0.03-0.06 | -29 c |
| F#5 | stopped | 5 | 0.05-0.09 | -24 c |
| A5 | open | 3 | 0.07-0.13 | -18 c |
| C6 | stopped | 7 | 0.10-0.17 | -35 c |
| D6 | open | 4 | 0.14-0.22 | -10 c |
| E6 | stopped | 9 | 0.18-0.26 | +7 c |
| F#6 | open | 5 | 0.23-0.32 | -20 c |
| G#6 | stopped | 11 | 0.28-0.38 | -38 c |
| A6 | open | 6 | 0.33-0.45 | +2 c |
| B6 | stopped | 13 | 0.39-0.52 | -47 c |
| C7 | open | 7 | 0.46-0.60 | -27 c |
| C#7 | stopped | 15 | 0.53-0.68 | +8 c |
| D7 | open | 8 | 0.61-0.81 | +11 c |
| D#7 | stopped | 17 | 0.69-0.87 | +27 c |
| E7 | open | 9 | 0.82-0.98 | +20 c |
| F7 | stopped | 19 | 0.88-1.09 | +21 c |
| F#7 | open | 10 | 0.99-1.23 | +15 c |
| G7 | stopped | 21 | 1.10-1.25 | -6 c |

The cents are against equal temperament and are mostly the natural scale itself: the 7th harmonic is 31 c flat, the
11th 49 c flat, the 13th 59 c flat. The series is also slightly stretched (low harmonics flat, high ones sharp), as on
real end-blown pipes. A tongued natural scale up and down (33 notes, `render`) plays every note as named.

Going down without tonguing, a harmonic holds well below its band (open D7: from 0.61 up, but held down to 0.35), as
on real overtone flutes; the page's bands are where each note starts.

Loudness follows pressure: raw peak 7 at A4, 141 at A6, 718 at F7 and 930 at G7 (raw_peak 400, target 1100, so the top notes meet the soft limit, as on the pipes).

## Page and WARBL

Bell sensor = the finger on the foot (analog coverage from the sensor stream through the curve; the stock CC stream
gives open or stopped); tap the bell on screen to toggle. Other sensors are ignored. One key per note sets the foot;
breath picks the note. The worklet glides the foot like a finger (vwFingerStep). Not yet: the recorder doesn't record
the foot, and the iPad's native C++ engine (dsp/whistle.hpp) doesn't have the stopped foot.
