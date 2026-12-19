# Willow flute: a clean switch of the foot (2026-12-18)

Norm, playing the willow flute in the iPad app: "a clanking noise while switching with the bell".

## Cause

The model let the foot pass slowly through every cover between open and stopped, as the bell sensor's reading moved.
A finger takes 10 to 50 ms to cover the end, and the sensor's reading rises over that time. While the end is partly
covered, the foot's reflection is open for the low partials and stopped for the high ones, so the pipe's resonances no
longer line up. The jet then jumps up to a high partial (3 to 7 kHz) and often stays there after the end is shut: a
squeal, or a clatter of jumps. Instant switching did not squeal but clicked a little.

## Fix

1. **The page (and the iPad app) treat the foot as a switch with a dead band:** shut once the bell reads 60 % covered,
   open again below 40 %. A finger on its way, or a sensor hovering near its threshold, can't hold the end part shut.
2. **The model moves the foot to its new cover in 2 ms** (`VW_FOOT_RAMP_MS`, one step a sample), fast enough to get past
   the squealing region, slow enough not to click.

Half-covering the end no longer bends the note; the help text says so.

## Check

JS model, bell coverage ramped over 10, 20 or 40 ms, six switches, 20 ms windows in the 300 ms after each switch whose
strongest partial is above 2.5 kHz (90 windows a cell):

| ramp | breath 0.12 | 0.18 | 0.25 | 0.35 | 0.5 |
|---|---|---|---|---|---|
| before, 10 ms | 0 | 4 | 39 | 0 | 41 |
| before, 20 ms | 0 | 8 | 42 | 0 | 42 |
| before, 40 ms | 0 | 4 | 42 | 0 | 42 |
| after, 10 ms | 3 | 1 | 0 | 2 | 0 |
| after, 20 ms | 0 | 1 | 0 | 0 | 1 |
| after, 40 ms | 2 | 1 | 0 | 1 | 0 |

Native engine (ipad-native, same switch): a 1 to 3 ms move of the foot gave no squeal at breaths 0.12 to 0.5, with
sample-to-sample steps 1.2 to 2 times the steady note's; instant switching up to 2.7 times, and at breath 0.25 it stuck
on a 4 kHz squeal. Every other instrument renders bit-identically; the willow flute's chart check is unchanged
(tune/willow_flute.js: worst 47 cents, as before).

## The low burst (Norm, Dec 18 evening): a finger that absorbs on its way

After the switch Norm still heard "a burst of sound lower in frequency than the played note". His iPad screen recording
(C flute) shows it at every switch: a lower note first, strongest when opening at a soft breath (E5 to G5 with C5
sounding about 150 ms, about 11 dB below the note). The cause: the end changed from open to stopped (or back) in 2 ms, so
the old note survived the change and broke into the neighbouring resonances of the new pipe, the lower ones first.

A real finger is soft and leaks while it closes, so half way it neither reflects nor seals: the end soaks up the sound.
The model now does the same. The foot's reflection is a mix of the open end's and the stopped end's,
R = (1 - u) R_open + u R_stopped, and the finger's cover u glides over 10 ms (`VW_FOOT_RAMP_MS`, C++ `kFootRampMs`).
Half way the reflection is close to zero. A crossfade between two whole pipes also cured it, but Norm turned it down as
covering the problem up rather than fixing the model.

The glide alone left the old note alive long enough at some breaths to slide into the nearest new note, which on
opening was a register too high (C flute: G5 where C5 belongs). So the finger now rests half way for 5 ms
(`VW_FOOT_HOLD_MS`, C++ `kFootHoldMs`), a little over one round trip of the bore.

Page-like simulation (latch, the page's 2 ms finger step), ten switches each, the loudest 5 ms of sound below the new note
in the 200 ms after a switch, closing / opening, dB against the note; then how many switches land on the right note:

| | C 0.055 | C 0.08 | C 0.11 | D 0.25 |
|---|---|---|---|---|
| on the iPad now (switch + 2 ms) | -11.5 / -29.7, 9 | -23 / -18, 10 | -19.5 / -27.5, 9 | about -28, 10 |
| glide 10 ms | -34 / -45, 5 | -40 / -41, 10 | -35 / -46, 5 | -48 / -50, 10 |
| glide 10 ms + 5 ms rest | -36 / -52, 10 | -44 / -40, 10 | -46 / -51, 10 | -48 / -48, 10 |

(Breaths as fractions of 3000 Pa, before the squared breath below.) The D flute at 0.18, 0.35 and 0.5 lands on the same
notes as the two-pipe crossfade at every switch (spectral peaks; the pitch tracker's octave slips make its count read
5 to 7); its closing at 0.18 still has a quiet lower blip, about -29 dB. Fed the same WARBL stream, the native engine
lands on the same notes as the page at every switch tested. Clips: willow-c-switch-final.wav (C flute, soft then medium).

## Wider breath for the low notes (Norm, Dec 19)

"Can you extend the curve of the low notes to have a wider breath pressure range?" With mouth pressure in step with the
WARBL's breath, the lowest notes sat in its bottom few tens of pascals: A4 (stopped) about 30 Pa wide, D5 about 45.
Each harmonic of a flue pipe starts when the jet's speed is in step with its pitch, and the jet's speed goes with the
square root of the pressure, so the notes crowd at the bottom of a pressure scale and spread evenly on a speed scale.
The willow flutes now take mouth pressure = 2400 Pa x breath^2 (`breathPower: 2`, file `exciter.breath_power`, format
0.2.5, engine 1.3.0). The pad's top, 1.25, is still 3750 Pa, and at any breath the model plays the pressure the old
flute played at breath^2 / 1.25, so the sound of each note is unchanged (tests/test_willow_flute.py checks this to
1e-6); only where it sits on the breath has moved. The chart bands are the old ones on the new scale, sqrt(1.25 b).

A slow breath rise, 0 to 1200 Pa of WARBL pressure over 10 s, D flute, where each note holds (mouth Pa):

| note | before | after |
|---|---|---|
| A4 (stopped) | 24-59 | 191-335 |
| D5 | 41-101 | 264-438 |
| F#5 (stopped) | 77-150 | 365-528 |
| A5 | 113-203 | 450-618 |
| D6 | 215-306 | 629-761 |

The low notes hold over 2.5 to 4 times the breath. The middle notes now need more breath than before (D7 from about
1310 Pa, was 915); the top notes stay where they were, at the top of the pad. The softest breath now also gives the open
flute's own lowest note, D4 (113-227 Pa), which was squeezed into the first 40 Pa before. Clips:
willow-d-low-notes-before.wav and -after.wav (the open flute, then stopped).
