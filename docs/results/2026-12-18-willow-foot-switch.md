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
