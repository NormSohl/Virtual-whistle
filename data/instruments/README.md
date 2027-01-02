# Instrument data files (draft, format 0.2)

One JSON file per instrument, so a player (the web page, the Daisy, a future iPad app) can take new instruments as data.
Each file describes an instrument for one of the existing engine models; it holds numbers and tables only, no code.

The play page is built from these files: `web/build.py` inlines every file the index lists, and `web/instrument-loader.js`
turns them into the page's instruments. They are the page's built-in set, so it plays with no network at all.

- `node tools/instruments/export.js . data/instruments` writes them from the model files' own data.
- `node tools/instruments/check.js . data/instruments` checks every file and that each instrument built from its file
  matches the model files' hand-written one, field for field and sample for sample.
- `node tools/instruments/fallback-check.js . data/instruments` checks that a bad file from elsewhere leaves the built-in one in place.
- `node tools/instruments/null-test.js before/play.html after/play.html` plays the same performance through two builds of
  the page's audio worklet and compares every sample (used to show that loading from files changed nothing).
- `tests/test_instrument_files.py` runs the first three.

## Files

- `index.json` (`format: vw-index`): every file with id, version, name, folder and page (as the file's), role (`playable` or `component`), model, min_engine, schema_version, url, bytes, sha256.
  Its order is the page's menu order; a folder opens in the menu where its first instrument comes. The folder is in the
  index too, so a catalogue of instruments to download can be shown in its folders before any file is fetched.
- `<id>.json` (`format: vw-instrument`): one instrument. Drones are their own `component` files, used by id.

## Fields

Numbers are full precision, in the units the engine takes (the field name says which: `_mm`, `_m`, `_m2`, `_hz`, `_pa`, `_kpa`, `_cm3`),
so loading copies them and the sound stays bit-identical.

- `schema_version`: this format's version. The loader reads one major.minor (0.2 while it is a draft, any 0.2.x); others are skipped.
  0.2.1 added the optional `meta.folder`; a 0.2.0 file still loads, and an older page reading a 0.2.1 file ignores the folder.
  0.2.2 added three-hole pipes on `vw.flue/1` (engine 1.1.0): a flue hole may be played by the thumb sensor `T`, and then
  every hole needs a sensor and every chart note a `breath_band`; `air.wall_loss_mode: always` keeps the file's own wall
  losses whatever the page's wall setting.
  0.2.3 added `controls.foot` (a foot a sensor stops, the willow flutes). 0.2.4 added the optional `meta.page`.
  0.2.5 added the optional `exciter.breath_power` on `vw.flue/1` (engine 1.3.0): mouth pressure = `max_pressure_pa` x
  breath^`breath_power` (1 if absent). The willow flutes use 2, so breath sets the jet's speed and each harmonic gets
  about the same share of the breath.
  0.2.6 added the optional `exciter.output_pressure` on `vw.flue/1` (engine 1.4.0): true makes the sound the window's
  pressure, not its rate of change (false if absent), and `exciter.finger_loss`: a loss while a finger is part way over a
  hole, a shunt conductance `finger_loss` x 4 o (1 - o) times the bore's (0 if absent). The three-hole pipes use `output_pressure`.
  0.2.7 added the optional `exciter.breath_offset` and `exciter.jet_onset` on `vw.flue/1` (engine 1.5.0): mouth pressure =
  `max_pressure_pa` x (breath - `breath_offset`)^`breath_power`, none below the offset (0 if absent); `jet_onset` scales the
  F dU part of the jet's flow source, a kick as the jet's speed changes (0 if absent). The three-hole pipes use `jet_onset` 1 (and used `breath_offset` 0.15 until 0.2.14).
  0.2.8 added the optional `exciter.jet_poles_on_deflection`, `exciter.jet_post_ratio` and `exciter.output_flow` on
  `vw.flue/1` (engine 1.6.0): how many of the `jet_strouhal` poles act on the jet's deflection before the labium splits the
  flow (0 if absent: all on the split flow); `jet_post_ratio` > 0 gives the split flow two poles of its own at that many
  times the `jet_strouhal` edge (0 if absent); `output_flow` true makes the sound the rate of change of the flow out of the
  window (false if absent). A non-pipe `vw.flue/1` file's `target_peak / raw_peak` now scales its output too (it was always 1).
  Generation D and its low C use all three, refit to Norm's recordings (docs/results/2026-12-19-whistle-jet-refit.md).
  0.2.9 added the optional `meta.news`: one line, at most 160 characters, shown when the instrument is announced as new.
  0.2.10 added the optional `controls.lips` on `vw.chanter/1` (engine 1.7.0): lips that play the reed, two settings (relaxed,
  firm) for each number of fingers down 0 to 7, as [resonance_hz, q, opening_m, cavity_cm3, breath]; the register follows
  breath and lip together (`up` per fingers down, `gap`, `tilt`), the lips take `ms`, and `dip` is a light tongue at a register change.
  0.2.11 added the optional `lips.ramp` (engine 1.8.0): `stop`, `full`, `floor`, 8 numbers each by fingers down. A relaxed note is
  silent under `stop` (of the pad) and as tuned from `full`; between them the reed is starved from `floor` up, soft and flat.
  0.2.12 added an optional third number to `lips.dip` (engine 1.9.0): 0 to 1, scales the waves at both ends of the bore during
  the dip, so a long bore stops ringing with the old note before the new register speaks.
- `id`, `version`: the file's name and its own date version. The exporter gives a changed file a new one (today, then
  `.1`, `.2` for more changes the same day); an older version never replaces a newer one.
- `engine.model`: `vw.flue/1` (whistle, web/whistle-model.js), `vw.reed/1` (duduk, web/reed-model.js), `vw.chanter/1` (cornemuse chanter and drones, web/chanter-model.js). A model whose sound changes gets a new number. `engine.min_engine`: oldest engine build that plays the file.
- `meta`: name, family, tuning, A4 pitch, description; `role: component` for a part such as a drone.
  `folder` (optional, 0.2.1): where the instrument sits in the picker, as a list of folder names from the top, so variations
  of one instrument sit together: `["Duduks"]`, or `["Cornemuses bourbonnaises", "23 pouces (C)"]` for a folder inside a
  folder (at most 4 deep, names up to 60 characters). No folder, or one the loader can't use, puts the instrument at the
  top level of the menu; it is still played. Components have none.
  `page` (optional, 0.2.4): the instrument's page on sohl.com, at its own section where it has one
  (`https://www.sohl.com/2026/11/30/playing-virtual-woodwind/duduks/#duduk-a`). The play page shows it as a link under the
  menu in the Instrument panel, opening in a new tab. Only an https address on sohl.com or www.sohl.com is used; any
  other gives no link, and the instrument still plays. Components have none.
- `air`: temperature, dispersion, wall loss and its mode (`always`, 0.2.2: the file's wall loss is used as is, and the
  instrument is level-matched by its own `output.raw_peak`).
- `bore`: `profile_mm` as [position, diameter] points from `origin`; `max_step_mm` (chanter); `reed_section_mm` (duduk, above its body; the duduk's holes are measured from the body top).
- `holes`: id, position, diameter, chimney, optional fitted `shift_mm`, side.
- `exciter`: `type` `jet`, `reed` or `staple_reed`, with its parameters (the duduk's reed cavity as `cavity_length_mm` of its 12 mm bore).
- `controls.holes`: which WARBL sensor opens each hole, through a curve, or a fixed openness.
- `controls.breath`: unit, gate (Pa), pad range (`pad_max`), closing pressure (kPa) and the pad's bands; `curve` maps the pad, normalised to 0..1, to the model's breath. Whistles have no curve: the pad value goes to the jet as is.
- `controls.lip`: lip bend tables (duduk).
- `fingerings`: `chart` of notes, each with a pattern (and breath bands for the whistles; a three-hole pipe gives each
  note's `breath_band` as [low, high] in pad units, since its registers depend on the fingering); `thumb.mode: linear` with `half_cover` for the cornemuse thumb pinch.
- `drones`: kind (`dam` or `bourdons`), the drone files used, levels, hold and fade times, trim in dB.
- `output`: raw peak for level matching, target peak, pitch tracker range, MIDI center note.

Curves are lists of [x, y] points, straight between points. Past the last point a curve follows its last segment, held
inside its y range; each segment is worked out as y0 + (y1 - y0) · (x - x0) / (x1 - x0), so a breath curve gives exactly
the numbers the engines' own breath functions give.

Fingering patterns (`warbl9`) are nine characters in the order T L1 L2 L3 R1 R2 R3 R4 B (thumb, left, right, bell):
`x` covered, `o` open, `h` half, `-` either.

- 0.2.14 added the optional `exciter.breath_curve` on `vw.flue/1` (engine 1.11.0), in place of `breath_power` and
  `breath_offset`: { `start`, `from`, `lin`, `quad` }. breath = `start` + `lin` x + `quad` x^2, where x is the jet's speed
  (a fraction of the speed at `max_pressure_pa`) above `from`; the pipe is silent under `start` (a sounding note holds 0.04
  further down). It skips the registers under the first one played and shares out the breath among the rest. The
  three-hole pipes use it.
- 0.2.13 added `controls.sax` (engine 1.10.0), a saxophone on `vw.chanter/1`. In `controls.holes` a pad may name several fingers
  that each close it (`sensors`), `octave: "low"` / `"high"` marks the two octave holes, `"shut"` a pad the octave key closes, and
  `fixed: 1` a vent. `controls.sax`: `octave_key` (`covered`: on while the thumb hole is covered, or `open`), `high_from` (the finger
  whose lifting changes to the upper octave hole), `semitones`, `cavity_low`, `cavity_high` (10 numbers, for the first open pad from the
  top: its note, and the scale of the mouthpiece volume in each octave), `onset` (pad on, off), `breath` and `breath_slope` (reed
  pressure over the pad, in closing pressures), `attack_ms`, `release_ms`, `dip` (ms, damp) at a register change, `rest_damp`,
  `bend` (lip up, down) and `level_min` (loudness of the lightest breath). A note starts only past the onset and then as from the
  tongue: a swell from nothing would jump up an octave.

## Downloads to the iPad app

`bash tools/instruments/publish.sh` (on the Mac) puts these files at https://woodwind.sohl.com/instruments/. The app asks
for the list at every launch and downloads what changed (ios/VirtualWoodwinds.swiftpm/InstrumentStore.swift). It takes
only files its engine can play; when an instrument's new version needs a newer app, it keeps the last one it could play.

## When a file from elsewhere is wrong

`vwInstallInstruments(VW_INSTRUMENTS, builtin, extra)` takes the bundled files and any others (a download or a cache).
Another file replaces the bundled one with the same id only if it, and every drone it names, passes `vwCheckInstrument`
(format, schema, engine model and version, numbers, bore, hole spacing at 88.2 kHz, controls) and its engine builds;
otherwise the bundled one stays and the reason is returned. A new id joins the end of the menu.

## Shawms and saxophones

The shawm and saxophone files are here too (Norm, 2026-12-31, on making them public: "All, treble too"). They are not
in `index.json`, so they are not built into the play page; `extra-files.txt` lists them. `tools/web/publish-page.sh`
adds them to the page it puts on woodwind.sohl.com, and `tools/ipad/install-with-private.sh` to the iPad app's page,
both with `node tools/web/page-with-instruments.js <play.html> <out.html> <folder ...>`; both run on the Mac.
Some follow museum instruments through measured drawings in private sources.

- 0.2.15 lets a `vw.flue/1` file's `bore.profile_mm` taper (engine 1.12.0, a conical whistle): 2 to 8 [position, diameter]
  points from the window to the foot, straight lines between them. The engines cut it into cylinders of at most 20 mm with
  a scattering junction wherever two meet. A file with one diameter all along plays exactly as before.
- 0.2.16 added the optional `exciter.jet_edge`, `jet_edge_skew`, `jet_edge_hz`, `jet_hiss` and `jet_hiss_hz` on `vw.flue/1`
  (engine 1.13.0): the jet's edge tone and breath noise, radiated from the window beside the bore's tone and never fed into
  the bore, so pitch and registers don't change. `jet_edge` needs `output_flow`. The Copeland uses them.
- 0.2.17 added the optional `exciter.jet_ramp` (seven factors on the jet delay, by fingers down from the top, 0 to 6) and
  `exciter.jet_ramp_pa` (no factor at or below the first model pressure, all of it from the second) on `vw.flue/1`
  (engine 1.14.0): each note breaks into the octave at its own breath.
