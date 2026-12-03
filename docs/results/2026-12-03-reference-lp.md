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

- The low notes match; the gap is largest on C, D, F′ (12-18 dB). But see "Tone holes" below: most of it is one
  fixed frequency response, not a per-note effect. (A first argument here, that a microphone couldn't explain
  it, was wrong: it compared harmonics relative to fundamentals at different frequencies.)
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

## Tone holes (first look)
- Where the brightness is lost: at the reed. Pressure at the reed (output=1) is nearly a sine: harmonics 2-8 are
  33-35 dB under h1 on F G A, 35-43 on C D F′. Radiation adds the same ~+26 dB on every note.
- Open-hole lattice cutoff (Benade, rough): G pipe 1.8-3.2 kHz, C pipe 1.0-2.5 kHz: not low.
- Sweeps (G pipe; per note reed brightness / radiated gap to the recording, dB; F A C D F′):

| variant | F | A | C | D | F′ |
|---|---|---|---|---|---|
| published | −33/+3 | −33/+3 | −35/−13 | −42/−16 | −40/−13 |
| bag 0.56 | −33/+2 | −35/+1 | −34/−13 | −40/−15 | −41/−13 |
| bag 0.65 | −35/+0 | −39/−4 | −38/−17 | −41/−16 | −40/−10 |
| holes ×1.4 | −32/+2 | −32/−1 | −37/−22 | −42/−26 | −38/−21 |
| holes ×0.7 | −34/+2 | −34/+5 | −37/−15 | −43/−11 | −38/−8 |
| wall loss ×0.5 | −29/+7 | −32/+6 | −37/−15 | −41/−11 | −40/−10 |

  Hole size, bag pressure and wall loss don't close the upper-note gap (bigger holes make it worse).
- One fixed smooth response (1/3-octave, interpolated) plus a level per note fits rec − model with 6.0 dB
  residual rms over 72 harmonics (11.1 dB before): about −4 dB at 600-950 Hz, +10 at 1.2-1.9 kHz, +13 above
  3.8 kHz. Most of the gap is a fixed colour (room/microphone and/or something the model lacks everywhere, such
  as the reed's own tone), as the Folkways recording suggested (~11 dB everywhere). Not a per-note hole effect.

## Next (Norm to choose)
1. Partial cover: model a shaded hole as a finger hovering over it (added inertance of the gap under the finger)
   instead of a smaller hole, and check the tone wobble against the recording (2-8x short now).
2b. A fixed tone filter on the page fitted to this recording (the response above): brings the colour, no
   effect on tuning or playing; not physics. With a second recording (Folkways) it could be split into room vs
   instrument.
2. A room (reverb) on the page: cheap, adds some lushness to vibrato; doesn't fix the dull upper notes.
3. Drones: refit harmonic by harmonic to this recording (smaller gap).

## Wall friction (tune/wall_loss_sweep.py; G pipe, bag 0.47, nothing retuned)

| wall loss | gap h2-12 all | F | G | A | C | D | F′ | tonic | worst interval | steadiness |
|---|---|---|---|---|---|---|---|---|---|---|
| 1.0 | +7.8 | −3 | +3 | −1 | +18 | +17 | +13 | 0 | 0 | ok (E spreads 39 c over bag 0.42-0.56) |
| 0.7 | +6.3 | −7 | +3 | −3 | +16 | +14 | +14 | +20 c | +13 c (C) | ok |
| 0.5 | +4.9 | −7 | 0 | −2 | +14 | +13 | +12 | +35 c | −19 c (F♯) | ok |
| 0.3 | | | | | | | | +51 c | | D jumps an octave |
| 0 | | | | | | | | +74 c | | D jumps an octave |

Halving friction gains 3-5 dB on the upper notes, overshoots the low F, needs a retune, and below 0.5 D is
unstable. It brightens everything alike; the gap has a shape (1.2-1.9 kHz, above 3.8 kHz). A small lever
here, unlike on the whistle. A/B renders (scale, 1.0 vs 0.5, same loudness) sent to Norm to judge by ear.

## The reed: a real staple brings the buzz back (tune/staple_tone.py)
Norm: a real reed crowed on its own sounds like a crow, much brighter than a sine.
- The model reed does beat: closed 24-26 % of each cycle on F/A, 7-10 % on D/F′ (new diagnostic outputs in
  render_chanter: output 2 = reed opening / rest opening, 3 = reed flow). Yet the pressure at the reed is nearly
  a sine: the lumped reed volume (one compliance) swallows the flow pulses. Crow test (the reed on a bare
  45 × 2.7 mm staple): ~1 kHz, h2..h8 −15 to −40 dB radiated: brighter, still far from a real crow.
- The staple of tune/cornemuse_staple.py (Norm's Irish-style 3.2 mm copper tube, × 2/3 on this pipe) in place of
  the lumped volume, nothing retuned (C-pipe sizes; per note reed brightness h2-8 / radiated gap to the recording):

| reed | F | G | A | C | D | F′ | mean gap | out of register |
|---|---|---|---|---|---|---|---|---|
| published (lumped) | −33/−3 | −34/+3 | −33/−1 | −35/+18 | −42/+17 | −40/+13 | +7.8 | – |
| staple 30, blades 0.17 | −22/−9 | −23/−8 | −22/−9 | −25/+7 | −22/+1 | jump | −3.4 | E F′ F♯ |
| staple 30, blades 0.25 | −22/−8 | −24/−7 | −24/−8 | −26/+10 | −25/+4 | −26/+1 | −1.5 | E F♯ |
| staple 30, blades 0.35 | −22/−9 | −26/−5 | −25/−6 | −25/+9 | −31/+7 | −27/+1 | −0.5 | E G′ |
| staple 30, blades 0.5 | | −30/−2 | −28/−2 | −26/+10 | −33/+12 | −31/+6 | | E F♯ G′ (F odd) |
| staple 40, blades 0.25 | −21/−8 | −24/−8 | −23/−9 | −27/+8 | −28/+3 | −26/−3 | −2.5 | F♯ G′ |
| staple 22, blades 0.25 | −22/−8 | −24/−7 | −23/−8 | −26/+9 | −25/+5 | jump | −1.9 | E F′ F♯ G′ |

  The staple lifts the reed's harmonics 10-20 dB and closes the mean gap; what is left has the fixed-colour shape
  (low notes now brighter than the record, C/D still short). Cost, as in PR #9: the top notes (E, F♯, G′) leave
  their register and every note moves (up to ~130 c), so adopting it means redesigning the G pipe around the
  staple (throat / upper bore, then holes). A/B scale renders (published vs staple 30 × 3.2, blades 0.35) sent to
  Norm.

## New model cornemuse_g_staple (branch cornemuse-g-staple)
Norm: make it a new model, don't touch the working ones. Staple 4.0 mm inside, blades 0.5 cm3 (C size, x 2/3),
redesigned (tune/cornemuse_g_staple_design.py: stretch x0.913, holes refitted) and checked
(tune/staple_model_check.py): within 3 c at bag 0.47 (F# −19), no register jumps 0.42-0.56; tone gap mean +2.8 dB.
Norm likes it, except one very quiet note: D, 12 dB under G (published 8). Not fixed by hole 3's place/size,
the reed's opening or resonance, the staple's width or blade volume, or the taper length (Norm: the flattened end
makes the staple a taper; longer taper shifts the top notes up to +117 c and loosens F, D unchanged).
Blades modelled as a tube (continuing the taper to the tip, small lumped volume left) do even the levels (D −4..0
dB vs G) but, unretuned, notes move 100-1800 c and several jump register at 0.42/0.56. Promising, needs a redesign.

### Forked D in (eaa3192) and other forks tried
Norm: D on a real 16-pouce is most likely x xxo xxoo (here `xxxoxxoo`). In the chart and redesigned: D +2 dB vs G
(plain fingering −12), reed closed 24 % (8), within 1 c at 0.47 and steady to bag 0.50; falls −13 c at 0.53 and
−76 at 0.56. Probed on the redesigned pipe, nothing retuned (cents vs just at bag 0.42 / 0.47 / 0.56; level vs G):
- E: plain `xxoooooo` +32/+1/−15, −9 dB; `xxoxxooo` −6/−29/−23, −3 dB, reed closed 21 %: louder and steadier, flat.
- F♯: plain `xooooooo` −19/−44/−46 (hole 1's size is held for the F′ fork); `xooxoooo` −11/−15/−12.
- G′: plain `oooooooo` +15/−1/+50, −11 dB; `oxxooooo` −29/−40/−9, −5 dB; others −12 to −7 dB.
Which of these a piper really uses is Norm's call (the chart is also what the WARBL fingers).

### Evenness (Norm: tonic-scale notes take no cross fingering; E, F#, G' stay plain; D keeps his fork)
Level vs G in the recordings (chanter above 300 Hz, median over held notes): track 6 F −1.4, A +0.2, B♭ −1.9,
C −1.9, D −1.6 dB; track 15 (16-pouce, 0-65 s) D −3.7, E −4.9 (one note), F′ 0. The model (cornemuse_g_staple,
bag 0.47): A −2, B −4, C −5, D +2, E −9, F′ 0, F♯ −1, G′ −11 (published cornemuse_g: E −10, G′ −5).
Hole 2 bigger and lower (E) or a bigger thumb hole (G′) make them no louder (E −13 dB, G′ −11 to −13).
The quiet notes are those where the reed barely closes at bag 0.47 (E 4 %, G′ 10 %).

### Reed stiffening (Norm: a reed is scraped thin at the tip, stiff at the root; tune/reed_stiffening_test.py)
New optional DoubleReed setting `stiffening` (render key `reed_stiffening`, C++ only, not yet in the JS page model):
extra restoring pressure stiffening × kH × u³, u = closed fraction of the rest opening. Off (0) renders every pipe
byte-identically. On cornemuse_g_staple, nothing retuned, bag 0.47:

| stiffening | D drift at bag 0.56 | G′ drift at 0.56 | reed closed on D / E | tone gap mean |
|---|---|---|---|---|
| 0 | −75 c | −30 c | 23 / 11 % | +1.6 dB |
| 0.05 | −53 | −23 | 20 / 0 | +3.7 |
| 0.1 | −27 | −15 | 17 / 0 | +10.8 |
| 0.2 | +17 | +2 | 0 / 0 | +10.7 |
| 0.5 | +36 | +36 | 0 / 0 (no note closes) | +42 |

It steadies the pitch against bag pressure, but the reed stops clapping shut (E first) and the tone dulls. A real
reed still claps shut at its tip: a single-mass reed can't close at the tip while the root stays stiff, and a
stiffer reed would also be blown harder (the bag pressure here is a fraction of the uniform reed's closing pressure).

Stiffening with the bag raised until the reed claps shut again (Norm: try it), same relative range (−11 % to +19 %):

| stiffening, bag | worst pitch drift over the range | tone gap mean | levels vs G |
|---|---|---|---|
| 0, 0.47 (as designed) | D 75, G′ 30, E 18 c | +1.6 dB | −6..+2 |
| 0.05, 0.52 | F 115, D 84, G′ 29 c | +2.4 | −6..+1 |
| 0.1, 0.56 | F 119, D 64, C 35 c | +3.8 | −7..0 |
| 0.2, 0.62 | F 1197 (octave), C 44, D 40 c | +2.3 | −8..0 |

At 0.05 and bag 0.52 every note closes 16-27 % (more even than now), but once blown hard enough to close, the
stiffened reed drifts as much as the uniform one and the low F becomes unsteady at the top of the range. Not adopted.

### Reed models from the literature (Norm: look at research; tune/reed_research_test.py)
Read: Almeida, Vergez & Caussé, "Quasi-static non-linear characteristics of double-reed instruments"
(arXiv physics/0607011; measured cane oboe reeds): the elementary model (linear spring + Bernoulli) fits once
pressure recovery in the conical staple is added (Cp 0.8, as here); a real double reed never seals (residual flow
~10 % of the peak, through channels at the blade edges); hysteresis between rising and falling pressure.
Avanzini & van Walstijn, Acta Acustica 90 (2004) 537-547 (clarinet reed as a bar of varying thickness curling onto
the lay): stiffness ~constant until late, then rising steeply (~3x) near closure; the tip stops gradually and
complete closure is not obtained; the free part shortens, so it resonates higher.
New optional DoubleReed settings (off = byte-identical renders, checked): `stiffeningOnset`, `curlFreqRise`,
`leak` (render keys reed_stiffening_onset, reed_curl_freq_rise, reed_leak). On cornemuse_g_staple, bag 0.47:

| variant | worst drift 0.42-0.56 | levels vs G | reed closed low / high notes | tone gap |
|---|---|---|---|---|
| as designed | D 75, G′ 30 c | −6..+2 | 24 / 16 % | +1.6 dB |
| leak 0.05 | F 119, D 72 c | −6..+1 | 23 / 15 | +3.9 |
| leak 0.10 | F octave, D 56 c | −7..0 | 19 / 11 | +3.2 |
| stiffen 1 from 70 % closed | D 23, C 20 c (F an octave up) | −9..0 | 0 / 0 | +11.1 |
| stiffen 2 from 70 % | C 25, D 22 c (F octave) | −10..0 | 0 / 0 | +10.8 |
| stiffen 1 + resonance ×2 | D 38, C 36 c (F octave) | −11..+1 | 1 / 0 | +11.7 |
| leak 0.1 + stiffen 1 + res ×2 | D 69, C 68 c (F octave) | −10..+1 | 1 / 0 | +12.1 |

Same pattern as before: anything that keeps the reed from slamming shut steadies the pitch but dulls the tone and
makes the low F leave its register; the leak alone loosens the low F. None adopted; the settings stay, off.

### Finger vibrato on cornemuse_g_staple (tune/vibrato_test.py, tune/vibrato_holes_test.py)
Tone wobble per pitch wobble (mean h2-8 dB rms ÷ pitch rms c): recording A 3.7 dB / 11.6 c = 0.32; D 2.1 / 2.6 = 0.8.
- First open hole shaded (as on the published pipe): A 0.11-0.12, D ~0.13: the staple changes nothing here.
- A, hole 7 (the next open hole down) shaded fully: 5.3 c, 2.9 dB (0.55; h3 4.8, h7 5.7 dB vs recording 2.4, 6.6).
  Shaded 0.6: 0.4 c, 0.9 dB. So on A the lower hole gives the recording's kind of warble: tone moves, pitch barely.
- D (fork xxxoxxoo): every hole tried gives 0.11-0.15 (hole 3 or 6 shaded, 4 or 5 lifted, 7 shaded); lifting 4/5
  by 15 % already moves the pitch 27 c. Recording's D (2.6 c, 2.1 dB) not reached by any single hole.
- Lifting a closed finger above the open hole (A: holes 1-5) moves the pitch 27-120 c: not a vibrato.

### The chanter as a whole (on the play page, not published)
- Lower-hole vibrato across the scale (next open hole down covered fully and released, 5.5 Hz; dB of tone wobble
  per cent of pitch wobble; recording A 0.32): A 0.55, B 0.38, C 0.51, E 0.59, F′ 0.16, F♯ 0.12, G′ 0.21 (64 c);
  D (fork) jumps register when hole 6 is covered fully (0.6 cover: 31 c, fine). F and G have no lower open hole.
- On the play page as a new instrument, "Cornemuse 16 pouces (G), staple reed (new, in development)"
  (VW_CORNEMUSE_G_STAPLE; tune/export_cornemuse_js.py). Its pad tops out at bag 0.52 (D sags above). The JS
  engine matches the C++ within 2 c on every note (tests/test_cornemuse_js.py). Full suite: 79 passed (with node on
  PATH: ~/.local/node/bin). The published instruments' page data is unchanged.

### Norm: no D or E fork ("drop my D fork, that's an error"; "drop the E fork")
Redesigned with plain D (xxxooooo) and E (xxoooooo), forked G′ kept: within 3 c at bag 0.47 and legato; levels vs G
F +1, A −3, B −4, C −5, D −12, E −7, F′ −2, F♯ −8, G′ −7 dB; reed closed on D 7 %. D sags 28 c at bag 0.56 (fork:
74), so the page's pad is back to the standard 0.42-0.56. Tone gap +2.8 dB. The quiet D is open again.

### The fuller reed of van Walstijn & Avanzini 2007 (Part II), on the plain-D model, nothing retuned
Their lumped reed: stiffness per area flat to a knee, then rising with the pressure across the reed (x2.8 by
~2.7 kH, their Fig. 3; resonance rises with it, mass constant), plus the flow the moving reed pumps (u_r = S_r dy/dt).
tune/reed_lumped_test.py; settings `reed_pressure_stiffening`, `reed_pressure_knee`, `reed_pump_area_mm2`, all off.
- Pressure stiffening (slope 0.4-1.6, knee 0.3-0.5): D -12 -> -5 dB, but the reed never closes (0 %), tone 15-17 dB
  duller than track 6, low F jumps an octave, and with a steep slope or low knee no note holds a pitch. Same failure as
  the earlier stiffening/curling tries: what makes D louder here is the reed no longer clapping shut.
- Pumped flow (S_r 10-30 mm2): D unchanged (-12), notes shift up to 160 c, tone 1.6-2 dB duller.
- Both: D -4/-5 but reed never closes, dull.
Their model is a clarinet reed curling onto a lay; a double reed closes on itself, so the curve may not carry over.
Conclusion: the reed model doesn't fix the quiet D without losing the closing that makes the tone. Not adopted;
published and staple renders unchanged (byte-identical with the settings off).

### Why D is quiet: the bore's 2nd resonance (impedance, tune/staple_impedance.py, staple_d_impedance_sweep.py)
- At the reed D is only -4 dB vs G (same as the published pipe) and the reed swings fully: the loss is in the
  harmonics. D's reed-pressure h2 is 26 dB below G's, because D's 2nd bore resonance sits at 2.49 f (nothing at 2f:
  |Z(2f)| -43 dB vs the 1st peak). The published pipe has the same (2.45 f); its G is duller, so D reads -7 there.
- Holes below hole 4 (size, place, forks other than Norm's old one) change nothing. What moves it is the top of the
  pipe: a wider/more conical bore above hole 4. The top 78 mm (cylindrical staple + our shallow taper 2.667->3.0 mm
  from the throat to the reamer's first point) acts nearly as a cylinder on a short note.
- Conical top, reamer points kept (tune/staple_cone_top_test.py, not retuned): staple tip/throat 1.8/2.2 mm: D -12 ->
  -7 dB, D 2nd peak 2.23 f, reed closes 25 % on D, tone gap +0.6; but E, F#, G' 2-3 dB quieter and pitches move
  up to 200 c (would need a redesign). 2.0/2.67: D unchanged. Not adopted yet.

### Conical top, full redesign (Norm: option 1) — tried, not adopted yet
Staple 1.8 -> 2.2 mm, throat 2.2 mm, straight to the reamer's 3.0 mm point (kept); everything retuned
(new `staple_reed` keys `socket_d`, `throat_d` in render/cornemuse.py; files in build/cone_top/, not in the model).
- D fixed: -12 -> -7 dB vs G, steady over bag 0.42-0.56, reed closes 26 %. Low notes steady except F.
- But F# and G' come out 93 c flat: hole 1 would have to sit above the thumb hole limit (its size is held for
  the F' fork). F# -13 dB. F jumps an octave at bag 0.56, E -177 c there. Holes 2-3 moved ~30 mm.
- The staple model with the cylindrical top stays as it was (renders byte-identical).
- Rerun with the thumb hole free (Norm: "yes", it may sit closer to the reed; FIRST_HOLE_MIN=32): thumb at 36.4 mm,
  hole 1 at 63.2 (pipe coords). All notes within 4 c at bag 0.47 and legato. Levels vs G: F +2 A -3 B -6 C -4 D -6
  E -10 F' -9 F# -9 G' -3 (cylindrical top: D -12, F' -2, E -7). But F jumps an octave at bag 0.56, and at 0.42 E is
  69 c sharp and G' 97 c sharp (reed not closing). Files build/cone_top2/; scale clip sent to Norm. Not adopted yet.
- Gentler cone (staple 2.1 -> 2.45, throat 2.45, thumb free; build/cone_top3/): in tune at 0.47; levels vs G F +4 A 0
  B -1 C -4 D -6 E -10 F' -7 F# -4 G' -2. Norm on the steeper cone: "some sound good, but the edges are just bad".
  The edges, measured (solo notes): low F's fundamental weak (h2-h6 18-26 dB above h1, harsh), starts an octave up
  for ~70 ms and flips there at bag 0.56: aligning the upper resonances for D also makes F's 2nd resonance as strong
  as its 1st. E also has a weak fundamental. Both cones; the cylindrical model's F has the onset blip only.
- Norm on the gentler cone: "both Fs are harsh, others sound good". Low F: in the cones the reed itself leans to the
  octave (reed-pressure h2 +15 dB over h1 at 2.1/2.45; +5 at a half cone 2.35/2.55; -4 with the straight top).
  F' is the same in every version (reed h2 -17). Cylindrical top redesigned with the thumb free: holes barely move,
  D still -12, so the cone (not the holes) lifts D. Half cone: D only -10, F already harsh (build/cone_half/).
  Within this reed/bore, what lifts D pushes low F toward its octave faster than it helps D.
- Norm: no second vent pair on real chanters he knows of, so none invented. Reed settings instead (build/reed_for_f.py,
  gentler cone): only smaller blades (0.10 cm3, was 0.148) stop low F's octave lean. Redesigned with them
  (build/cone_blades/): F clean (reed h2 -4 dB, as the straight-top model), levels vs G F -1 A -1 B +2 C -2 D -3
  E -8 F' -5 F# -5 G' -4 (10 dB spread; straight top 14). But E is +65 c and won't tune (pitch barely follows hole 2's
  size, jumps when it moves: pulled by another resonance), and G flips to its octave at bag 0.56. Clip sent to Norm.
- Norm on cone + small blades: low F OK now; high E, F', G' sound bad. Measured: F' rough (non-harmonic -15 dB),
  E pulled by a 2.37 f resonance (stuck +65 c, no fingering fixes it), G' fork has a strong 1.5 f resonance.
  Norm: "G without a fork is ok", and he'd prefer G' with a single finger down below (which finger not yet said).
- PAUSED (Norm, out of tokens): the next step is a batch of full redesigns, tune/staple_cone_work/grid.sh
  (cones x blade sizes, plain G', scored by staple_model_check + score.py). Copy it to build/ and run there.
  Variant files for the cone + small blades and gentler cone are in tune/staple_cone_work/.
