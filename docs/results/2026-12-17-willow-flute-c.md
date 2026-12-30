# Willow flute in C (2026-12-17)

Norm asked for two willow flutes: the one in D, and "one in C based on the study", the example flute in Bobinska and
Buikis, "A mathematical model for a willow flute": 656 mm long, in C.

## Sizes

The study gives the length and the key, but no bore or window. So the C flute is the D flute (docs/results/2026-12-16-willow-flute.md)
scaled up by a whole tone, 2^(2/12) = 1.1225:

| | D flute | C flute |
|---|---|---|
| Window to foot | 565 mm | 634 mm (the study's 656 mm less about 22 mm of head above the window) |
| Bore | 14 mm | 15.7 mm |
| Window (length x width, wall) | 5.0 x 10.0, 2.0 mm | 5.6 x 11.2, 2.2 mm |

With the study's 656 mm as the sounding length (window to foot), the model plays about a semitone flat of C (open h2 near B4):
our length counts from the window, and the end corrections lengthen it acoustically.

Scaled whole, every note sounds a whole tone below the D flute at the same breath (tests/test_willow_flute.py), so the
chart is the D chart transposed with the same bands, settings and loudness.

## Notes (`WILLOW=C node tune/willow_flute.js check`, 96 kHz, each note at the middle of its band)

Cents from the note's equal-tempered name:

| Open | | Stopped | |
|---|---|---|---|
| C5 | -29 | G4 | -3 |
| G5 | -19 | E5 | -24 |
| C6 | -11 | Bb5 | -34 |
| E6 | -20 | D6 | +8 |
| G6 | +3 | F#6 | -37 |
| Bb6 | -24 | A6 | -45 |
| C7 | +10 | B6 | +9 |
| D7 | +25 | C#7 | +24 |
| E7 | +13 | Eb7 | +26 |
| | | F7 | +4 |

Worst 45 cents (A6, the stopped 13th harmonic, -59 cents in pure natural tuning). The study's own figures for its open
series: E6 -14 cents, Bb6 -31 cents; the model gives -20 and -24.

The tongued natural scale up and down (33 notes) renders every note right.
