# Grand cornemuse chanter, step 1: double reed on the measured conical bore (2026-12-02)

Speculative chanter (see `data/grand_cornemuse/README.md`). New real-time model `dsp/chanter.hpp`,
renderer `render/render_chanter.cpp` (`build/render_chanter`), driver `render/cornemuse.py`. The duduk's
`dsp/reed.hpp` is untouched: Norm asked for a separate reed model, since the two reeds are mechanically
very different.

## Model

- **Reed:** a stiff cane double reed, one-mass oscillator. Values from Carral 2005 (Edinburgh thesis,
  Scottish Border chanter, Tables 7.1–7.2):
  - stiffness 55 MPa/m;
  - tip opening 0.3 mm, so the closing pressure is k H = 16.5 kPa;
  - resonance 4.5 kHz, Q 12.
- **Flow:** Bernoulli at the tips, then pressure recovery in the conical staple (Almeida et al. 2007),
  Cp 0.8 with an 8 mm² staple constriction (3.2 mm ID).
- **Tip opening:** effective width 10 mm (π/4 × a 12.7 mm uilleann reed head).
- **Bore:** cylinder steps of up to 15 mm following the reamer profile, joined by junctions that conserve
  pressure across the area change. Toneholes sit at junctions; their filters are designed for the mean
  area on each side.
- **Reed + staple volume:** a lumped compliance, 0.73 cm³ from the impedance fit.

## Results (96 kHz, 20 °C, fitted holes from `tune/presets/grand_cornemuse.json`)

- **Bore check:** a flow impulse into the bore, with no reed and no volume, against the impedance model.
  Every chart fingering's first resonance is within 0 to −23 c (dispersion 1.0). With the whistle's
  dispersion of 0.991 it is −16 to −39 c. The bore and holes are good enough to tune on.
- **Starting:** steady bag pressure needs at least 0.30 k H (~5 kPa; Carral's reed starts at ~6 kPa).
  - With a squeeze to 0.45 at the start of each note, the model still won't hold a note below 0.30.
  - Carral's reed went on playing at ~3.7 kPa (~60 % of its starting pressure); the model doesn't yet.
- **Pitch is not yet stable with bag pressure.** C plays 267 Hz at 0.30 k H and 244 Hz at 0.35. A and B
  swap places at 0.30 (493 / 484 Hz). The impedance model's first peaks:

  | | B♭ | C | D | E | F | G | A | B | C′ |
  |---|---|---|---|---|---|---|---|---|---|
  | Impedance model, Hz | 206 | 271 | 305 | 338 | 360 | 410 | 457 | 502 | 545 |

  Only B♭ agrees closely at every pressure. The reed doesn't simply sit on the first impedance peak:
  in a conical bore the overtone peaks (not lined up by the impedance fit) pull it, and some fingerings
  jump between regimes.

## Next

1. Find why the pitch jumps with pressure: the reed parameters (opening, width, damping), the staple
   (a lumped volume now; a short conical tube may be closer), and a pitch track through each note.
2. Then tune the holes with the real-time model, as the duduk was, at a steady playing pressure.
3. Then the play page.
