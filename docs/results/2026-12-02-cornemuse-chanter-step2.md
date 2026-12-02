# Grand cornemuse chanter, step 2: steady pitch against bag pressure (2026-12-02)

Follows [step 1](2026-12-02-cornemuse-chanter-step1.md). Geometry: all eight holes from Norm's copy
(Th 3, 1 5, 2 5, 3 6.8, 4 6, 5 6.8, 6 5, 7 5 mm), bell flare from 60 mm above the end to 28 mm, reed
volume 0.59 cm³. Pitch measured with the reed playing, mouthpiece pressure, 0.5–0.95 s of each note
after a squeeze to start.

## Why the pitch jumped

The impedance model's overtone peaks don't line up with the first peak:

- **Lower hand (C, D, F):** the second peak is 4–13 % flat of an octave and about as tall as the first.
  It pulls the note down: C plays ~175 c below its first peak.
- **Upper hand (G, A, B, C′):** the second peak is 9–34 % sharp and the higher peaks are weak. Nothing
  holds the note in place, so it hops between regimes as the pressure changes.

These come from the geometry (the 4 mm throat and slow cone at the top), not the reed.

## What was tried

| Change | Result |
|---|---|
| Reed Q 12 → 6 → 3 | No change: the reed resonance is far above the notes |
| No pressure recovery | No change |
| Reed volume 0.3–1.3 cm³ | Moves things, no setting steady everywhere |
| Staple as a 30–55 mm conical tube | Worse: octave jumps on C, D, E, B |
| Effective tip width 10 → 7 → 5 → 3.5 mm | 5 mm: every note steady (below) |

The fair test is ±10 % around one playing pressure: Carral measured ~20 c per 10 % on a real chanter,
and a piper holds the bag steady. A full 2:1 sweep is asking too much.

## Result: 5 mm effective tip width

5 mm is the eye-shaped opening of a reed head ~8–10 mm wide, times a jet contraction of about 0.6. It is
now the default in `dsp/chanter.hpp`. At 0.45–0.55 of the closing pressure:

- **Spread:** every note within 33 c (hole 3 at 6.8) or 24 c (at 5.0); all nine sound.
- **Scale in cents from C (C 272 Hz), natural fingerings:**

  | Hole 3 | B♭ | D | E | F | G | A | B | C′ |
  |---|---|---|---|---|---|---|---|---|
  | 6.8 mm | −182 | −35 | −53 | −9 | +160 | +15 | −35 | +1 |
  | 5.0 mm | −183 | −34 | −51 | −6 | +107 | +9 | −45 | −5 |
  | 4.0 mm | −183 | −34 | −51 | −5 | +55 | +8 | −48 | −8 |

## G is forked

G (`xxxooooo`, hole 3 opened) stays sharp at any hole 3 size. With hole 3 at 5 mm it sounds G♯ (+807 c).
Forks, in cents from C:

| Fingering | Hole 3 6.8 | Hole 3 5.0 |
|---|---|---|
| xxxooooo | +860 | +807 (G♯) |
| xxxoxooo | +855 | +771 |
| xxxoxxoo | +765 | **+673 (G −27)** |
| xxxoxxxo | +754 | +647 (F♯ +47) |

Each held within 13 c with hole 3 at 5 mm. So the model favours Norm's earlier 5 mm for hole 3, with G
forked. The chart isn't changed until Norm confirms how G is fingered.

## Still open

- **Hole 3:** 5 or 6.8 mm?
- **G's fingering.**
- **B♭** is ~180 c flat (it sounds about A); the bell flare is assumed straight.
- **D and E** are 35–50 c flat.
- **Starting:** the model still needs a squeeze to start and doesn't keep playing below that.
