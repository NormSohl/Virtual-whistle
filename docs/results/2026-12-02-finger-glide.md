# Finger glide: 15 ms down to 2 ms (2026-12-02)

Norm: "That is the whole point of this model, to eliminate this sort of delay." Since 2026-11-01 every hole
change was rate-limited to its full travel in 15 ms, also on top of the WARBL sensor stream (500 frames/s),
where the finger already supplies the motion. A fast lift or press lagged by up to ~10 ms.

## Why it was there
Added 2026-11-01 (Claude, browser port): instant hole changes click. Kept for the sensor stream on 2026-11-09
after a 3 ms glide gave a −8 dB click when closing hole 6. The click is the hole filter changing fast near
closed, a model defect, not something a finger does.

## Measurement (`analysis/finger_click.js`)
Hold a note, switch one hole at once (open↔closed), host rule applied every model sample at 96 kHz; peak of
the >10 kHz band in the 60 ms after the change, re the new note's peak, power-averaged over four start
phases. Whistle (generation D): every hole, breath 0.35 / 0.6 / 0.9. Cornemuse (C): every hole, 0.44 / 0.47 /
0.52. Compared with the old 15 ms glide.

| Rule | Whistle, closing / opening (worst vs old) | Cornemuse, closing (mean / worst) | Cornemuse, opening (worst) |
|---|---|---|---|
| linear, 2 ms | soft top holes up to +14 dB | — | — |
| 2 ms, last 15 % over 2 ms | +2 / +1 dB | +0.5 / +7 dB | +4 dB |
| **2 ms, 15 % nearest closed over 4 ms** | within ±2 dB | **−1.8 / +2 dB** | +5 dB (one case, −27 dB re note) |

Also tried: the hole filter as a state-variable filter (same response held): +20 to +50 dB clicks, because
its output gains blow up as a hole closes. Dropped.

## Rule now (`vwFingerStep`, web/whistle-model.js)
A hole may move its whole travel in 2 ms (one sensor frame). The 15 % of travel nearest closed takes 4 ms,
opening or closing. A hole snapping shut: 85 % closed in 1.7 ms, fully closed in 5.7 ms (was 15 ms, with
half the travel taking 7.5 ms). Applied in the page's AudioWorklet and ScriptProcessor engines and in
`web/track-node.js`. Breath stays at 8 ms.

Next: Norm plays it with the sensor stream and records a take; the closing transient is judged by ear and by
the same measurement on the take.
