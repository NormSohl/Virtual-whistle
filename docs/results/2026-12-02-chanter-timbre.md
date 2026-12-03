# Chanter tone vs a Blanc cornemuse recording: reed sweep (2026-12-02)

Reference: the Blanc cornemuse recording of docs/results/2026-12-02-drones-bright.md (private, not in the
repo). Held notes E F# G A B C# (over a D tonic) against our 23 pouces (C), equal tempered, D..B, at bag 0.47,
radiated sound; harmonics 2-12 against the fundamental, harmonics that land on strong drone harmonics left
out. tune/chanter_timbre.py (takes the reference profile JSON made from the recording).

## Result: our chanter is ~11 dB duller, and the reed can't fix it
Recording minus model, mean dB over harmonics 2-12 / 2-4 / 9-12, and how far tuning moves (no retuning):

| variant | all | 2-4 | 9-12 | tonic c | worst interval c |
|---|---|---|---|---|---|
| published | +11.2 | +10.0 | +14.2 | 0 | 0 |
| tongue 3000 Hz (4500) | +9.6 | +9.5 | +11.7 | -1 | 3 |
| tongue 6000 Hz | +11.6 | +10.2 | +14.8 | 0 | 1 |
| Q 6 / Q 25 (12) | +11.1 / +11.2 | | | | 2 / 1 |
| width 7 mm (5) | unstable: D jumps register | | | | |
| width 3.5 mm | +14.7 | | | +2 | 41 |
| opening 0.4 mm (0.3) | +8.5 | +8.1 | +10.4 | -1 | 11 |
| opening 0.5 mm | +7.0 | +7.3 | +8.4 | -2 | 24 |
| opening 0.4 + 3000 Hz | +7.6 | +8.3 | +9.0 | -3 | 14 |
| recovery 0.4 / 0 (0.8) | +11.2 / +11.3 | | | 0 | 0 |
| bag 0.56 / 0.65 / 0.75 | +10.6 / +11.9 / +12.1 | | | +1..+4 | 13 / 20 / 33 |

Outside the reed:

| variant | all | tonic c | worst interval c |
|---|---|---|---|
| wall loss x0.5 | +8.7 | +16 | 27 |
| no wall loss | -1.5 | +31 | G jumps register |
| no hole radiation filter | +10.9 | 0 | 0 |
| cone steps 7.5 / 30 mm (15) | +11.1 / +12.0 | 0 / -2 | 1 / 3 |

- Reed values move the tone by at most 3-4 dB (a wider opening), and that moves intervals 11-24 c: a full
  retune of five pipes for a third of the gap. Not worth it on this evidence.
- Only the wall losses close the gap, and they're the textbook formula (alpha = 3e-5 sqrt(f) / a). The
  per-segment one-pole fit is close to it (a little too lossy at 1-4 kHz, too little at the fundamental:
  worth perhaps 1 dB, since halving all losses gains only 2.5).
- The drone shows the same pattern in the same recording (refit drone still 10-15 dB duller above h7). Two
  different instruments short by the same amount points to something common: the recording chain (close
  microphone, room) and/or something both models lack (a real reed slamming shut harder, turbulent losses).
  This recording alone can't tell them apart.

## Options (Norm to choose)
1. Leave as is.
2. A fixed brightening filter on the page's output (chanter and drones), fitted to this recording's average
   (~+10 dB over harmonics 2-12): matches the recording, no effect on tuning or playing; not physics.
3. A second recording (different player, microphone, room) to see whether the gap is the recording's.
