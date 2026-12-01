# Duduk step 1: reed exciter on a plain cylinder (2026-12-01)

Step 1 of the duduk plan (Hub row, "Duduk data plan"): a pressure-controlled reed on a plain
354 x 12 mm cylinder, checked for three things: it starts, it bends, H1 dominates.

## Model

`dsp/reed.hpp`: the "three-equation" clarinet-type reed of Maugeais & Dalmont, "What makes the duduk
special", Acta Acustica 8:60 (2024), with their calibrated A-duduk values as defaults: H = 0.3 mm,
K = 15 MPa/m (P_cr = K H = 4500 Pa), F_r = 480 Hz, Q_r = 3.3, w = 18 mm. Flow and bore are solved
together in closed form each sample (a quadratic in sqrt|dp|), so no iteration and no flow
regularisation. `ReedCylinder` is the test instrument only: one waveguide segment, the whistle's wall
losses and unflanged foot. Breath is a fraction of P_cr. Two live embouchure controls: `open` scales H,
`freq` scales F_r.

Renderer: `build/render_reed` (`render/render_reed.cpp`), control columns `t,breath,open,freq`;
`output = 1` writes mouthpiece pressure in Pa (what the paper's spectra describe) instead of the
radiated sound. Test: `tests/test_reed_cylinder.py`.

## Results (30 C, 96 kHz, mouthpiece pressure)

**Starts.** Slow breath ramp up: oscillation starts at 0.31 P_cr (~1.4 kPa) and jumps straight to
~700 Pa rms; ramping down, it stops at 0.28 P_cr. Near the 1/3 P_cr expected for a clarinet-type reed
with losses, with a small hysteresis.

**Pitch.** 227-233 Hz from breath 0.4 to 1.0 (+28 cents over that range), against 244 Hz for the bare
quarter-wave tube: the reed's compliance lowers it, as expected.

**Bends.** Lip control has to act on the reed resonance, not only the opening:

| control (breath 0.5) | range | pitch change |
|---|---|---|
| opening H scale | 1.3 to 0.35 | -9 to +43 cents (~50 total) |
| resonance F_r scale | 1.0 to 0.55 (480 to 264 Hz) | -16 to -211 cents |
| resonance F_r scale | 0.45 (216 Hz) | -319 cents |

The paper measured ~230 cents of lip bend on one note; F_r scale 1.0 -> 0.55 gives 195 cents relative to
the rest setting. This is the duduk's low reed resonance doing what the paper says it does.

**H1 dominant.** Mouthpiece pressure, H2..H6 relative to H1 (dB), F_r scale 1:

| breath | H2 | H3 | H4 | H5 | H6 |
|---|---|---|---|---|---|
| 0.35 | -38.5 | -24.6 | -64.2 | -59.9 | -76.2 |
| 0.5 | -37.5 | -14.9 | -41.3 | -32.6 | -43.3 |
| 0.7 | -46.8 | -12.6 | -44.8 | -24.2 | -52.3 |
| 1.0 | -53.3 | -13.1 | -49.4 | -22.0 | -48.5 |

Every harmonic is at least 12.6 dB below H1, H3 the strongest (odd harmonics, closed cylinder), matching
the paper's "H1 dominant, H3 strong on low notes". Bending down with F_r brings H2 up (to about -20 dB) and
H3 down.

The radiated output (differentiated foot flow) is brighter: H3 only 2.6-4.8 dB below H1, because
radiation lifts each harmonic by ~6 dB per octave. A plain cylinder has no tonehole lattice to roll the
upper harmonics off, so the radiated timbre is not a step-1 target; it gets judged in step 2.

**Sample rate.** 48, 96 and 192 kHz agree within 0.1 Hz on pitch and 0.2 dB on harmonics, at rest and
bent.

Claude can't hear: the above are measurements only. Nobody has listened to it yet.

## Next (step 2)

Add the ten holes from the paper's Fig. 1 (9 mm, 5 mm chimney to start), couple the reed, and fit
effective hole diameters to the A-duduk targets E3-A4. Lip mapping for the WARBL (step 3) should drive
F_r (with H along for the ride), since H alone bends only ~50 cents.
