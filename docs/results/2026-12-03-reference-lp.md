# 16 pouces (G) vs a recorded 16-pouce: tone, drones, finger vibrato (2026-12-03)

Reference: track 6 ("Tout le long des bois d'Ardennes") of Norm's own LP, Jean Blanchard & Éric Montbel,
*Cornemuses* (Hexagone 883 038, 1980): one 16-pouce musette in G (Bernard Blanc's workshop), no other
instruments (Norm confirmed by ear). Private: the audio and its profile JSON are not in this repo; they live in
the cornemuses-lp-digitalization project (analysis/ref_profile.py, warble.py, warble_cause.py).
Norm: "this is what we want it to sound like". It replaces the Folkways recording as the reference.

## The recording
- Drone G2 99.6 Hz (A ≈ 447), bright: h2/h3/h4 −5/−6/−11 dB vs h1; strong even harmonics, likely a petit bourdon.
- Chanter near-just against the drone (held notes, cents above the drone's G): F −208, A +200, B♭ +309,
  C +493, D +701, F′ +997. Chanter 11 dB louder than the drones (rms); its fundamental 5 dB under the drone's.
- Upper notes are very bright: on B♭, C, D, F′ harmonics 2-4 are 7-14 dB above the fundamental.

## Tone: rec − model (tune/reference_compare.py; pipe just, bag 0.47, radiated)
Mean over harmonics 2-12, drone-coloured harmonics left out:

| note | F | G | A | C | D | F′ | all |
|---|---|---|---|---|---|---|---|
| dB | −3 | +3 | −1 | +18 | +18 | +12 | +7.8 |

- The low notes match; the gap opens as holes open (C, D, F′ 12-18 dB too dull). Not the recording chain:
  at the same frequency (1195 Hz) the recording's D (h2) is 21 dB brighter than ours, its G (h3) 7 dB duller.
  A microphone or room can't do both. Points at the open tone holes (sizes, radiation, lattice cutoff).
- Drones (grand + petit, as on the page): mean −2.6 dB over h2-16, so about right overall; single harmonics
  ±5-16 dB off.

## The warble Norm likes: finger vibrato
Norm: a lower finger shading the hole below the sounding note. Measured on held notes ≥ 0.8 s:

| note | pitch rms | rate | harmonic level wobble h1..h8, dB rms |
|---|---|---|---|
| A | 11.6 c | 5.1 Hz | 0.7 4.3 2.4 0.8 5.5 3.1 6.6 3.2 |
| B♭ | 5.8 c | 5.8 Hz | 1.0 0.5 1.3 1.7 1.5 3.7 1.7 2.1 |
| D | 2.6 c | 6.0 Hz | 2.0 4.1 1.6 1.3 2.5 1.7 1.3 2.1 |
| F, G | ~1 c | none | ≤ 0.5 (G h7 3.4: slow beat with the drone) |

- Every harmonic wobbles at the vibrato rate, not at its predicted beat with the drone: not beating.
- Not bag pulsing (Norm: no one plays that way; the data agree): harmonic levels don't rise together with the fundamental. Each harmonic moves with the
  pitch with its own sign, the same on every repeat (D: h2 +0.9, h3 −0.8, h8 −0.8 correlation with pitch, 10 of
  10 notes). That is the hole shading changing the instrument's response (maybe helped by the room).

Model (tune/vibrato_test.py): the first open hole's openness swung at 5.5 Hz between 1 and 1 − depth:

| note | depth | pitch rms | harmonic level wobble h1..h8, dB rms |
|---|---|---|---|
| A | 0.5 | 11.9 c | 0.2 0.5 1.0 2.3 0.5 2.1 1.2 1.5 |
| D | 0.15 | 2.7 c | 0.0 0.0 0.3 1.4 0.3 0.4 0.5 1.1 |

- The pitch side comes free: the WARBL senses partial cover, and shading a hole by 15-50 % gives the
  recording's pitch swing. The tone side is 2-8× too small at the same pitch swing.

## Next (Norm to choose)
1. Tone holes: why open holes dull the sound so much, and why shading one changes the tone so little (hole
   radiation, partial-cover model, hole sizes against a real 16-pouce). One cause may explain both findings.
2. A room (reverb) on the page: cheap, adds some lushness to vibrato; doesn't fix the dull upper notes.
3. Drones: refit harmonic by harmonic to this recording (smaller gap).
