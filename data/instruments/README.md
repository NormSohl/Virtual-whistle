# Instrument data files (draft, format 0.1)

One JSON file per instrument, so a player (the web page, the Daisy, a future iPad app) can take new instruments as data.
Each file describes an instrument for one of the existing engine models; it holds numbers and tables only, no code.
Written from the play page's own model files by `node tools/instruments/export.js . data/instruments`;
`node tools/instruments/check.js . data/instruments` (and `tests/test_instrument_files.py`) rebuilds each one with
`web/instrument-loader.js` and checks it against the page. The page does not load these files yet.

## Files

- `index.json` (`format: vw-index`): every file with id, version, name, role (`playable` or `component`), model, min_engine, url, bytes, sha256.
- `<id>.json` (`format: vw-instrument`): one instrument. Drones are their own `component` files, used by id.

## Fields

Units: mm, Pa, Hz, cm³, °C, cents. Numbers to 9 significant digits.

- `schema_version`: semver of this format. A minor step only adds optional fields; a major step means older players skip the file.
- `id`, `version`: the file's name and its own date version.
- `engine.model`: `vw.flue/1` (whistle, web/whistle-model.js), `vw.reed/1` (duduk, web/reed-model.js), `vw.chanter/1` (cornemuse chanter and drones, web/chanter-model.js). A model whose sound changes gets a new number. `engine.min_engine`: oldest engine build that plays the file.
- `meta`: name, family, tuning, A4 pitch, description.
- `air`: temperature, dispersion, wall loss and its mode.
- `bore`: `profile_mm` as [position, diameter] points from `origin`; `max_step_mm` (chanter); `reed_section_mm` (duduk).
- `holes`: id, position, diameter, chimney, optional fitted `shift_mm`, side.
- `exciter`: `type` `jet`, `reed` or `staple_reed`, with its parameters.
- `controls.holes`: which WARBL sensor opens each hole, through a curve, or a fixed openness.
- `controls.breath`: unit, gate (Pa), pad range, breath curve.
- `controls.lip`: lip bend tables (duduk).
- `fingerings`: `pinch_open` for a half-covered thumb; `chart` of notes, each with a pattern and its breath bands.
- `drones`: kind (`dam` or `bourdons`), the drone files used, levels, hold and fade times, trim in dB.
- `output`: raw peak for level matching, target peak, pitch tracker range, MIDI center note.

Curves are lists of [x, y] points: straight between points, flat past the ends.

Fingering patterns (`warbl9`) are nine characters in the order T L1 L2 L3 R1 R2 R3 R4 B (thumb, left, right, bell):
`x` covered, `o` open, `h` half, `-` either.
