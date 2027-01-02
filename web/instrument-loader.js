// Instrument files (vw-instrument, schema 0.2) -> the play page's VW_INSTRUMENTS entries.
// build.py inlines this after the model files, with the bundled files (data/instruments) as VW_BUILTIN_FILES, so the
// page and its audio worklet build their instruments from the files. Values are stored in the units each engine takes,
// at full precision, so loading copies them (or repeats the engine's own arithmetic) and the sound is bit-identical to
// the hand-written entries in the model files (tools/instruments/null-test.js checks the page's own audio path).
// A downloaded file goes through the same functions: vwInstallInstruments keeps the bundled file whenever another fails.
const VW_SENSORS = ['T', 'L1', 'L2', 'L3', 'R1', 'R2', 'R3', 'R4', 'B'];
const VW_ENGINE_VERSION = '1.14.0';   // 1.14.0: exciter.jet_ramp (each note's break at its own breath); 1.13.0: exciter.jet_edge, jet_hiss (the jet's own sound); 1.12.0: a conical vw.flue/1 bore; 1.11.0: exciter.breath_curve; 1.10.0: controls.sax; 1.9.0: lips.dip's third number (damp); 1.8.0: controls.lips.ramp; 1.7.0: controls.lips (shawms); 1.1.0: vw.flue/1 pipes (thumb-played holes, own wall losses); 1.2.0: a foot a sensor stops (controls.foot); 1.3.0: exciter.breath_power; 1.4.0: exciter.output_pressure, exciter.finger_loss; 1.5.0: exciter.breath_offset, exciter.jet_onset; 1.6.0: exciter.jet_poles_on_deflection, exciter.jet_post_ratio, exciter.output_flow, and a whistle's own output scale
const VW_SCHEMA = [0, 2];   // major.minor of the format this loader reads (any 0.2.x; 0.2.1 added meta.folder; 0.2.3 controls.foot; 0.2.4 meta.page; 0.2.5 exciter.breath_power; 0.2.6 exciter.output_pressure, exciter.finger_loss; 0.2.7 exciter.breath_offset, exciter.jet_onset; 0.2.8 exciter.jet_poles_on_deflection, exciter.jet_post_ratio, exciter.output_flow; 0.2.9 meta.news; 0.2.15 a conical vw.flue/1 bore; 0.2.16 exciter.jet_edge, jet_edge_skew, jet_edge_hz, jet_hiss, jet_hiss_hz; 0.2.17 exciter.jet_ramp, jet_ramp_pa)
const VW_MODELS = ['vw.flue/1', 'vw.reed/1', 'vw.chanter/1'];   // the engines this build can play
// Page keys of the bundled instruments, kept so saved choices, the help notes and the tests still find them.
const VW_PAGE_KEYS = { 'generation-d': 'generationD', 'generation-d-low-c': 'generationDLowC', 'copeland-d': 'copelandD', 'tabor-pipe-d-potter': 'taborPipeD', 'tabor-pipe-d-kennedy': 'taborPipeKennedy', 'tabor-pipe-d-kennedy-authentic': 'taborPipeKennedyMeasured', 'galoubet-a-fabre': 'galoubetFabre', 'galoubet-a-fabre-authentic': 'galoubetFabreMeasured', 'willow-flute-d': 'willowFluteD', 'willow-flute-c': 'willowFluteC', 'duduk-a': 'duduk', 'duduk-a-extended': 'dudukX',
  'cornemuse-23-c': 'cornemuseCOctave', 'cornemuse-23-c-equal': 'cornemuseCOctaveEqual', 'cornemuse-23-c-authentic': 'cornemuseCOctaveAuthentic', 'cornemuse-16-g': 'cornemuseGStaple', 'cornemuse-16-g-equal': 'cornemuseGStapleEqual' };
// Lowest model rate the page runs at (44.1 kHz x 2): hole spacing is checked there.
const VW_MIN_MODEL_RATE = 88200;

// Piecewise-linear table. Past the last x it follows the last segment; the result is held inside the table's y range.
// Each segment is y0 + (y1 - y0) * (x - x0) / (x1 - x0), in that order, so a table repeats the engines' breath maps exactly.
function vwCurve(pts) {
  let lo = Infinity, hi = -Infinity;
  for (const [, y] of pts) { lo = Math.min(lo, y); hi = Math.max(hi, y); }
  return (x) => {
    if (x < pts[0][0]) return pts[0][1];
    let i = 1;
    while (i < pts.length - 1 && !(x < pts[i][0])) i++;
    const x0 = pts[i - 1][0], y0 = pts[i - 1][1], x1 = pts[i][0], y1 = pts[i][1];
    return Math.min(hi, Math.max(lo, y0 + (y1 - y0) * (x - x0) / (x1 - x0)));
  };
}
// Breath: the pad value (0..pad_max) -> the model's breath, through the curve over the normalised pad (0..1).
function vwBreathFn(br) {
  const c = vwCurve(br.curve), pad = br.pad_max;
  return (b) => c(Math.max(0, b) / pad);
}
function vwBreathInverse(br) {   // for drawing the pad's bands
  const c = vwCurve(br.curve.map(([x, y]) => [y, x])), pad = br.pad_max;
  return (y) => c(y) * pad;
}

const vwSemver = (v) => String(v).split('.').map(Number);
// Instrument file versions are dates, with an optional fourth number for a second change the same day (2026.12.22.1).
function vwOlderFile(a, b) { const x = vwSemver(a), y = vwSemver(b); for (let i = 0; i < 4; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0); return false; }
function vwOlder(a, b) { const x = vwSemver(a), y = vwSemver(b); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0); return false; }

// Can this engine play the file? A list of problems (empty = fine). files: the others by id, for drone parts.
function vwCheckInstrument(f, files = {}, sampleRate = VW_MIN_MODEL_RATE) {
  if (!f || typeof f !== 'object') return ['not an object'];
  if (f.format !== 'vw-instrument') return ['not a vw-instrument file'];
  const sv = vwSemver(f.schema_version);
  if (sv[0] !== VW_SCHEMA[0] || sv[1] !== VW_SCHEMA[1]) return ['schema ' + f.schema_version + ' not understood (this page reads ' + VW_SCHEMA.join('.') + ')'];
  if (!f.engine || !VW_MODELS.includes(f.engine.model)) return ['engine ' + (f.engine && f.engine.model) + ' needs a newer page'];
  if (vwOlder(VW_ENGINE_VERSION, f.engine.min_engine)) return ['needs engine ' + f.engine.min_engine];
  const p = [], num = (v) => typeof v === 'number' && Number.isFinite(v);
  const prof = f.bore && f.bore.profile_mm, model = f.engine.model;
  if (!f.meta || !f.air || !f.exciter || !f.output || !num(f.output.raw_peak)) return ['missing meta, air, exciter or output'];
  if (!Array.isArray(prof) || prof.length < 2 || !prof.every((q) => Array.isArray(q) && num(q[0]) && num(q[1]) && q[1] > 0)) return ['bad bore profile'];
  for (let i = 1; i < prof.length; i++) if (!(prof[i][0] > prof[i - 1][0])) p.push('bore profile not increasing at point ' + i);
  // A conical vw.flue/1 bore (engine 1.12.0): from the window to the foot, at most 8 points (the engines' kMaxProfile).
  if (model === 'vw.flue/1' && new Set(prof.map((q) => q[1])).size !== 1) {
    if (vwOlder(f.engine.min_engine, '1.12.0')) p.push('a conical vw.flue/1 bore needs min_engine 1.12.0');
    if (prof[0][0] !== 0 || prof.length > 8) p.push('a conical vw.flue/1 bore has 2 to 8 points, the first at the window');
  }
  const jr = f.exciter.jet_ramp, jp = f.exciter.jet_ramp_pa;   // engine 1.14.0
  if (jr !== undefined || jp !== undefined) {
    if (vwOlder(f.engine.min_engine, '1.14.0')) p.push('jet_ramp needs min_engine 1.14.0');
    if (!(Array.isArray(jr) && jr.length === 7 && jr.every((v) => num(v) && v >= 0.5 && v <= 2) && Array.isArray(jp) && jp.length === 2 && jp.every(num) && jp[0] >= 0 && jp[1] > jp[0])) p.push('bad jet_ramp');
  }
  if (f.exciter.breath_power !== undefined && !(num(f.exciter.breath_power) && f.exciter.breath_power > 0 && f.exciter.breath_power <= 4)) p.push('bad breath_power');
  if (f.exciter.output_pressure !== undefined && typeof f.exciter.output_pressure !== 'boolean') p.push('bad output_pressure');
  if (f.exciter.finger_loss !== undefined && !(num(f.exciter.finger_loss) && f.exciter.finger_loss >= 0 && f.exciter.finger_loss <= 50)) p.push('bad finger_loss');
  const bc = f.exciter.breath_curve;   // engine 1.11.0
  if (bc !== undefined && !(bc && num(bc.start) && bc.start > 0.04 && bc.start < 1 && num(bc.from) && bc.from >= 0 && bc.from < 1 && num(bc.lin) && bc.lin > 0 && num(bc.quad) && bc.quad >= 0)) p.push('bad breath_curve');
  if (f.exciter.breath_offset !== undefined && !(num(f.exciter.breath_offset) && f.exciter.breath_offset >= 0 && f.exciter.breath_offset < 1)) p.push('bad breath_offset');
  if (f.exciter.jet_onset !== undefined && !(num(f.exciter.jet_onset) && f.exciter.jet_onset >= 0 && f.exciter.jet_onset <= 10)) p.push('bad jet_onset');
  if (f.exciter.jet_poles_on_deflection !== undefined && ![0, 1, 2].includes(f.exciter.jet_poles_on_deflection)) p.push('bad jet_poles_on_deflection');
  if (f.exciter.jet_post_ratio !== undefined && !(num(f.exciter.jet_post_ratio) && f.exciter.jet_post_ratio >= 0 && f.exciter.jet_post_ratio <= 1000)) p.push('bad jet_post_ratio');
  if (f.exciter.output_flow !== undefined && typeof f.exciter.output_flow !== 'boolean') p.push('bad output_flow');
  if (model === 'vw.reed/1' && !(prof.length === 2 && prof[0][0] === 0 && prof[0][1] === 12 && prof[1][1] === 12 && typeof f.bore.reed_section_mm === 'number')) p.push('vw.reed/1 takes a 12 mm cylinder from the body top, below a reed section');
  if (!Array.isArray(f.holes) || !f.holes.every((h) => num(h.pos_mm) && num(h.dia_mm) && h.dia_mm > 0)) p.push('bad holes');
  if (p.length) return p;
  if (model === 'vw.reed/1' && f.holes.some((h) => h.chimney_mm !== 5)) p.push('vw.reed/1 takes 5 mm hole chimneys');
  // Hole spacing at the model rate, as each engine's own check (which would throw): bore segments of at least 2 samples
  // of travel (the chanter 2.05), at most 1021; the duduk's holes sit below its reed section.
  const L = prof[prof.length - 1][0], off = model === 'vw.reed/1' ? f.bore.reed_section_mm : 0;
  const c = 331.3 * Math.sqrt((f.air.temp_c + 273.15) / 273.15) * f.air.dispersion;
  const minMm = (model === 'vw.chanter/1' ? 2.05 : 2) * c / sampleRate * 1000, maxMm = 1021 * c / sampleRate * 1000;
  const x = [0, ...f.holes.map((h) => off + h.pos_mm + (h.shift_mm || 0)), off + L];
  for (let i = 1; i < x.length; i++) {
    const what = i < x.length - 1 ? 'hole ' + f.holes[i - 1].id : 'the foot';
    if (x[i] - x[i - 1] < minMm) p.push(what + ' is ' + (x[i] - x[i - 1]).toFixed(2) + ' mm below the one above; needs ' + minMm.toFixed(2) + ' mm at ' + sampleRate + ' Hz');
    if (x[i] - x[i - 1] > maxMm) p.push(what + ' is too far below the one above for ' + sampleRate + ' Hz');
  }
  if (f.meta.role === 'component') return p;
  const ctl = f.controls || {};
  if (!Array.isArray(ctl.holes) || !ctl.breath || !num(ctl.breath.pad_max)) return p.concat('missing controls');
  for (const m of ctl.holes) {
    if (!f.holes.some((h) => h.id === m.hole)) p.push('control for unknown hole ' + m.hole);
    if (m.sensor && !VW_SENSORS.includes(m.sensor)) p.push('unknown sensor ' + m.sensor);
  }
  for (const h of f.holes) if (!ctl.holes.some((m) => m.hole === h.id)) p.push('hole ' + h.id + ' has no control');
  for (const n of (f.fingerings && f.fingerings.chart) || []) if (!/^[xoh-]{9}$/.test(n.pattern)) p.push('bad pattern for ' + n.note);
  // A foot a sensor stops (engine 1.2.0, the willow flute): one sensor, and a curve from its coverage to the finger's cover.
  if (ctl.foot !== undefined) {
    const ft = ctl.foot, c = ft && ft.curve;
    if (model !== 'vw.flue/1') p.push('only vw.flue/1 takes a stopped foot');
    if (!ft || !VW_SENSORS.includes(ft.sensor) || ft.sensor === 'T' || ctl.holes.some((m) => m.sensor === ft.sensor)) p.push('the foot needs a sensor of its own (not the thumb)');
    if (!Array.isArray(c) || c.length < 2 || !c.every((q) => Array.isArray(q) && num(q[0]) && num(q[1]) && q[1] >= 0 && q[1] <= 1)) p.push('bad foot curve');
    else for (let i = 1; i < c.length; i++) if (!(c[i][0] > c[i - 1][0])) p.push('foot curve not increasing at point ' + i);
  }
  // Lips on a chanter's reed (engine 1.7.0, the shawms): seven holes L1-R4 in order, a relaxed and a firm setting for each
  // number of fingers down (0..7): [resonance_hz, q, opening_m, cavity_cm3, breath].
  if (ctl.lips !== undefined) {
    const l = ctl.lips, fing = ctl.holes.filter((m) => m.sensor), row = (r) => Array.isArray(r) && r.length === 5 && r.every((v) => num(v) && v > 0);
    const pair = (q) => Array.isArray(q) && q.length === 2 && q.every((v) => num(v) && v > 0 && v < 2);
    if (model !== 'vw.chanter/1' || f.drones) p.push('only a chanter without drones takes lips');
    if (fing.map((m) => m.sensor).join() !== 'L1,L2,L3,R1,R2,R3,R4' || f.holes.slice(0, 7).some((h, i) => h.id !== fing[i].hole)) p.push('lips need the holes L1 to R4, in order, first');
    if (!l || !Array.isArray(l.up) || l.up.length !== 8 || !l.up.every((v) => num(v) && v > 0) || !(l.gap > 0 && l.gap < 1) || !num(l.tilt) || !(l.ms >= 1 && l.ms <= 200) || !pair(l.low) || !pair(l.high)
      || !Array.isArray(l.dip) || ![2, 3].includes(l.dip.length) || !(l.dip[0] >= 0 && l.dip[0] <= 1) || !(l.dip[1] >= 0 && l.dip[1] <= 200) || (l.dip.length === 3 && !(l.dip[2] >= 0 && l.dip[2] <= 1))
      || !Array.isArray(l.relaxed) || l.relaxed.length !== 8 || !l.relaxed.every(row) || !Array.isArray(l.firm) || l.firm.length !== 8 || !l.firm.every(row)) p.push('bad lips');
    const eight = (a) => Array.isArray(a) && a.length === 8 && a.every((v) => num(v) && v > 0 && v < 2);
    if (l && l.ramp !== undefined && (!l.ramp || !eight(l.ramp.stop) || !eight(l.ramp.full) || !eight(l.ramp.floor)
      || !l.ramp.full.every((v, i) => v > l.ramp.stop[i]))) p.push('bad breath ramp');
  }
  // A saxophone (engine 1.10.0): pads with the fingers that close them, octave holes on the thumb (see data/instruments/README.md).
  if (ctl.sax !== undefined) {
    const s = ctl.sax, F = VW_SENSORS.slice(1, 8), within = (v, a, b) => num(v) && v >= a && v <= b, list = (a, n, lo, hi) => Array.isArray(a) && a.length === n && a.every((v) => within(v, lo, hi));
    if (model !== 'vw.chanter/1' || f.drones || ctl.lips) p.push('only a chanter without drones or lips takes sax keys');
    const vent = (k) => ctl.holes.filter((m) => m.octave === k).length;
    if (vent('low') !== 1 || vent('high') !== 1) p.push('a sax needs a lower and an upper octave hole');
    if (f.holes.length > 16 || ctl.holes.some((m) => (m.octave !== undefined && !['low', 'high', 'shut'].includes(m.octave)) || (m.sensors && !(Array.isArray(m.sensors) && m.sensors.length && m.sensors.every((q) => F.includes(q)))) || (m.sensor && !F.includes(m.sensor)))) p.push('bad sax pads');
    if (!s || !['covered', 'open'].includes(s.octave_key) || !F.includes(s.high_from) || !list(s.semitones, 10, 0, 24) || !list(s.cavity_low, 10, 0.3, 3) || !list(s.cavity_high, 10, 0.3, 3)
      || !list(s.onset, 2, 0.01, 0.9) || !(s.onset[1] < s.onset[0]) || !list(s.breath, 2, 0.1, 1) || !within(s.breath_slope, -0.05, 0.05) || !within(s.attack_ms, 0.5, 200) || !within(s.release_ms, 0.5, 500)
      || !Array.isArray(s.dip) || s.dip.length !== 2 || !within(s.dip[0], 0, 200) || !within(s.dip[1], 0, 1) || !within(s.rest_damp, 0, 1) || !list(s.bend, 2, 0, 0.6) || !within(s.level_min, 0, 1)) p.push('bad sax settings');
  }
  if (model === 'vw.flue/1' && (ctl.holes.some((m) => m.sensor === 'T') || ctl.foot)) {   // a pipe: every hole on a sensor, a band per note
    if (ctl.holes.some((m) => !m.sensor)) p.push('a pipe plays every hole from a sensor');
    const chart = (f.fingerings && f.fingerings.chart) || [];
    if (!chart.length) p.push('a pipe needs its chart');
    for (const n of chart) if (!(Array.isArray(n.breath_band) && n.breath_band.length === 2 && n.breath_band.every(num) && n.breath_band[0] < n.breath_band[1])) p.push('bad breath band for ' + n.note);
  }
  if (f.drones && f.drones.parts) for (const q of f.drones.parts) {
    const d = files[q.instrument];
    if (!d) p.push('drone ' + q.instrument + ' missing');
    else p.push(...vwCheckInstrument(d, files, sampleRate).map((s) => 'drone ' + q.instrument + ': ' + s));
  }
  return p;
}

// The picker folder an instrument sits in: meta.folder, a list of folder names from the top (["Duduks"], or
// ["Cornemuses bourbonnaises", "23 pouces (C)"] for a folder inside a folder). Optional since schema 0.2.1; a file
// without one, or with one this page can't use, sits at the top of the menu rather than being turned away.
const VW_FOLDER_DEPTH = 4, VW_FOLDER_NAME_MAX = 60;
function vwFolder(f) {
  const v = f && f.meta && f.meta.folder;
  if (!Array.isArray(v) || !v.length || v.length > VW_FOLDER_DEPTH) return [];
  const names = v.map((n) => (typeof n === 'string' ? n.trim() : ''));
  return names.every((n) => n && n.length <= VW_FOLDER_NAME_MAX) ? names : [];
}

// The instrument's page on sohl.com (meta.page, optional since schema 0.2.4), shown as a link in the Instrument panel.
// Only an https address on sohl.com is used, so a file from elsewhere can't send players to another site; anything
// else gives no link, and the instrument still plays.
const VW_PAGE_HOSTS = ['sohl.com', 'www.sohl.com'];
function vwPage(f) {
  const v = f && f.meta && f.meta.page;
  if (typeof v !== 'string' || v.length > 300) return '';
  let u; try { u = new URL(v); } catch (e) { return ''; }
  return u.protocol === 'https:' && !u.username && !u.password && !u.port && VW_PAGE_HOSTS.includes(u.hostname) ? u.href : '';
}

// One line that announces the instrument when it is new (meta.news, optional since schema 0.2.9). Shown as plain text.
const VW_NEWS_MAX = 160;
function vwNews(f) {
  const v = f && f.meta && f.meta.news;
  return typeof v === 'string' && v.trim().length <= VW_NEWS_MAX ? v.trim() : '';
}

// Chart pattern in sensor form (thumb x/h/o, L1..R4 x/o, then the bell) -> the page's chart form (thumb, then 1 = closed).
const vwChartPattern = (s) => s[0] + Array.from(s.slice(1, 8), (c) => (c === 'x' ? '1' : '0')).join('');
// Sensor form -> the duduk's ten model holes, 'x' closed / 'o' open (the keys of its lip fork rows).
const vwDudukHolePattern = (s) => ({ x: 'xx', h: 'xo', o: 'oo' })[s[0]] + s.slice(1, 8) + s[8];

// Chanter or drone data, as VwCornemuse and VwDrone take it.
function vwChanterData(f) {
  const X = f.exciter, prof = f.bore.profile_mm;
  const d = { profX: prof.map((q) => q[0]), profD: prof.map((q) => q[1]), reedVolume: X.cavity_cm3, maxStep: f.bore.max_step_mm, tempC: f.air.temp_c,
    holePos: f.holes.map((h) => h.pos_mm), holeDia: f.holes.map((h) => h.dia_mm), holeWall: f.holes.map((h) => h.chimney_mm),
    reed: { opening: X.opening_m, width: X.width_m, freqHz: X.resonance_hz, q: X.q, stiffness: X.stiffness_pa_per_m, stapleArea: X.staple_area_m2, recovery: X.recovery },
    rawPeak: f.output.raw_peak };
  if (f.meta.note) d.note = f.meta.note;
  if (f.output.fundamental_peak !== undefined) d.h1 = f.output.fundamental_peak;
  return d;
}

// One playable file -> a VW_INSTRUMENTS entry, with the fields the model files' own entries have (the page reads those).
function vwPageEntry(f, files = {}) {
  const model = f.engine.model, ctl = f.controls, prof = f.bore.profile_mm, X = f.exciter, out = f.output;
  const holes = ctl.holes.filter((m) => { const i = VW_SENSORS.indexOf(m.sensor); return i >= 1 && i <= 7; }).length;
  const tracker = out.pitch_tracker || {};
  const rawGain = out.target_peak / out.raw_peak;
  if (model === 'vw.flue/1') {
    const L = prof[prof.length - 1][0], d = prof[0][1];
    // A pipe (engine 1.1.0): a hole played by the thumb sensor. Its holes follow their sensors, and its chart, one
    // breath band per note, drives the page's note keys, names and pad bands.
    // A foot a sensor stops (engine 1.2.0) makes a pipe too, with the foot's chart letter after the holes'.
    const pipe = ctl.holes.some((m) => m.sensor === 'T') || !!ctl.foot;
    const extra = {};
    if (pipe) {
      extra.sensors = f.holes.map((h) => ctl.holes.find((m) => m.hole === h.id).sensor);
      if (ctl.foot) extra.foot = { sensor: ctl.foot.sensor, curve: ctl.foot.curve };
      const cols = extra.sensors.concat(ctl.foot ? [ctl.foot.sensor] : []);
      extra.pipeChart = f.fingerings.chart.map((n) => [n.note, cols.map((s) => n.pattern[VW_SENSORS.indexOf(s)]).join(''), n.breath_band]);
    }
    // Wall losses all the time (wall_loss_mode 'always'): the instrument keeps its own settings and gain in every page mode.
    const own = f.air.wall_loss_mode === 'always';
    if (own) { extra.ownVoice = true; extra.rawGain = rawGain; }
    else if (rawGain !== 1) extra.rawGain = rawGain;   // a whistle's own output scale on the page's wall-mode presets (engine 1.6.0)
    return Object.assign({ name: f.meta.name, folder: vwFolder(f), page: vwPage(f), holes, midiNote: out.midi_center_note, tracker,
      geometry: () => ({
        boreRadius: d / 2 / 1000, length: L / 1000,
        holePos: f.holes.map((h) => h.pos_mm / 1000), holeRadius: f.holes.map((h) => h.dia_mm / 2 / 1000), chimney: f.holes.map((h) => h.chimney_mm / 1000),
        windowLength: X.window_length_mm / 1000, windowWidth: X.window_width_mm / 1000, windowWall: X.window_wall_mm / 1000, windowScale: X.window_scale,
        ...(prof.some((q) => q[1] !== d) ? { profile: prof.map((q) => [q[0] / 1000, q[1] / 2 / 1000]) } : {}) }),
      settings: { tempC: f.air.temp_c, dispersion: f.air.dispersion, footLoss: X.foot_loss, radiation: X.radiation, jetRatio: X.jet_ratio,
        jetReflection: X.jet_reflection, jetGain: X.jet_gain, noiseGain: X.noise_gain, jetOffset: X.jet_offset, jetStrouhal: X.jet_strouhal,
        jetLpOrder: X.jet_lowpass_order, maxPressurePa: X.max_pressure_pa, jetDelayRise: X.jet_delay_rise, jetCutoffHz: X.jet_cutoff_hz,
        ...(X.breath_power !== undefined ? { breathPower: X.breath_power } : {}),
        ...(X.output_pressure ? { outputPressure: true } : {}),
        ...(X.finger_loss ? { fingerLoss: X.finger_loss } : {}),
        ...(X.breath_offset ? { breathOffset: X.breath_offset } : {}),
        ...(X.breath_curve ? { breathStart: X.breath_curve.start, breathFrom: X.breath_curve.from, breathLin: X.breath_curve.lin, breathQuad: X.breath_curve.quad } : {}),
        ...(X.jet_onset ? { jetOnset: X.jet_onset } : {}),
        ...(X.jet_poles_on_deflection ? { jetPolesOnDeflection: X.jet_poles_on_deflection } : {}),
        ...(X.jet_post_ratio ? { jetPostRatio: X.jet_post_ratio } : {}),
        ...(X.output_flow ? { outputFlow: true } : {}),
        ...(X.jet_edge ? { jetEdge: X.jet_edge, jetEdgeSkew: X.jet_edge_skew, jetEdgeHz: X.jet_edge_hz } : {}),
        ...(X.jet_hiss ? { jetHiss: X.jet_hiss, jetHissHz: X.jet_hiss_hz } : {}),
        ...(X.jet_ramp ? { jetRamp: X.jet_ramp.slice(), jetRampLo: X.jet_ramp_pa[0], jetRampHi: X.jet_ramp_pa[1] } : {}),
        ...(own ? { wallLoss: f.air.wall_loss } : {}) } }, extra);
  }
  const br = ctl.breath, breathFn = vwBreathFn(br);
  const e = { name: f.meta.name, folder: vwFolder(f), page: vwPage(f), holes, reed: true };
  const bell = ctl.holes.some((m) => m.sensor === 'B');
  if (!bell) e.bell = false;
  e.midiNote = out.midi_center_note;
  const fg = f.fingerings || {};
  // The page's chart form has no bell, so an instrument that plays its bell keeps the page's own note list.
  if (!bell && fg.chart) e.chart = fg.chart.map((n) => [n.note, vwChartPattern(n.pattern)]);
  if (fg.thumb && fg.thumb.mode === 'linear') { e.thumbLinear = true; e.thumbHalf = fg.thumb.half_cover; }
  e.breathMap = { model: breathFn, page: vwBreathInverse(br), kPa: br.closing_kpa, bands: br.bands };
  e.tracker = tracker;
  if (model === 'vw.reed/1') {
    const lip = ctl.lip;
    const p = { reedLength: f.bore.reed_section_mm, reedVolume: X.cavity_length_mm, length: prof[1][0],
      holePos: f.holes.map((h) => h.pos_mm), holeDia: f.holes.map((h) => h.dia_mm), holeShift: f.holes.map((h) => h.shift_mm || 0),
      lipDepths: lip.depths_cents, lipFreqScale: lip.freq_scale_by_natural_fingering,
      lipFork: Object.fromEntries(Object.entries(lip.freq_scale_by_pattern || {}).map(([k, v]) => [vwDudukHolePattern(k), v])),
      rawPeak: out.raw_peak,
      reed: { opening: X.opening_m, stiffness: X.stiffness_pa_per_m, freqHz: X.resonance_hz, q: X.q, width: X.width_m }, breathFn };
    e.lip = true;
    if (f.drones) {
      e.drones = [['off', 'Off']].concat(f.drones.notes.map((n) => [vwChartPattern(n.pattern), n.label]));
      e.droneDefault = vwChartPattern(f.drones.default_pattern);
    }
    e.make = (sampleRate) => ({ w: new VwDuduk(sampleRate, p), rawGain });
    e.native = () => vwNativeDuduk(p, br, rawGain) + vwNativeWarbl(e);
    return e;
  }
  // vw.chanter/1: a cornemuse chanter; its drones come from their own files.
  const d = vwChanterData(f);
  d.fingerHoles = ctl.holes.filter((m) => m.sensor).length;
  d.breathFn = breathFn;
  if (ctl.lips) {
    const l = ctl.lips, si = (r) => [r[0], r[1], r[2], r[3] * 1e-6, r[4]];
    d.padMax = br.pad_max;
    d.lips = { up: l.up, gap: l.gap, tilt: l.tilt, ms: l.ms, low: l.low, high: l.high, dip: l.dip, ramp: l.ramp || null, rows: l.relaxed.map((r, i) => si(r).concat(si(l.firm[i]))) };
    e.lip = true; e.lipKind = 'register';
    e.make = (sampleRate) => ({ w: new VwShawm(sampleRate, d), rawGain });
    e.native = () => vwNativeShawm(d, br, rawGain) + vwNativeWarbl(e);
    return e;
  }
  if (ctl.sax) {
    const s = ctl.sax, F = VW_SENSORS.slice(1, 8), by = (h) => ctl.holes.find((m) => m.hole === h.id);
    d.padMax = br.pad_max; d.fingerHoles = 7;
    d.sax = { pads: f.holes.map((h) => { const m = by(h), k = m.sensors || (m.sensor ? [m.sensor] : []); return { mask: k.reduce((a, q) => a | 1 << F.indexOf(q), 0), shut: m.octave === 'shut', vent: m.octave === 'low' ? 1 : m.octave === 'high' ? 2 : 0 }; }),
      first: f.holes.findIndex((h) => !['low', 'high'].includes(by(h).octave)), covered: s.octave_key === 'covered', highFrom: F.indexOf(s.high_from),
      semis: s.semitones, low: s.cavity_low, high: s.cavity_high, onset: s.onset, breath: s.breath, slope: s.breath_slope, attack: s.attack_ms, release: s.release_ms,
      dip: s.dip, restDamp: s.rest_damp, bend: s.bend, level: s.level_min };
    e.lip = true; e.lipKind = 'sax';
    e.make = (sampleRate) => ({ w: new VwSax(sampleRate, d), rawGain });
    e.native = () => vwNativeSax(d, br, rawGain) + vwNativeWarbl(e);
    return e;
  }
  if (f.drones) {
    const part = (k) => f.drones.parts.find((q) => q.key === k);
    const grand = part('level'), petit = part('petitLevel');
    d.drone = vwChanterData(files[grand.instrument]);
    if (petit) d.petit = vwChanterData(files[petit.instrument]);
    d.droneTrim = Math.pow(10, f.drones.trim_db / 20);
    e.droneParts = f.drones.parts.map((q) => [q.key, q.label]);
    e.droneLevel = grand.default_level; e.droneMax = grand.max_level;
  }
  e.make = (sampleRate) => ({ w: new VwCornemuse(sampleRate, d), rawGain });
  e.native = () => vwNativeCornemuse(d, br, rawGain) + vwNativeWarbl(e);
  return e;
}

// The same reed instruments as text for the iPad app's native engine (vw_engine_load in vw_engine.h): the numbers
// the JS engines are built from, lengths in metres. The engine plays the page's control layer (VwDuduk,
// VwCornemuse) on the C++ models.
// How the app fingers the ten hole slots from the WARBL it reads itself (the page's dudukOpen): thumb mode, bell played.
const vwNativeWarbl = (e) => 'warbl ' + (e.thumbLinear ? 1 : 0) + ' ' + (e.bell === false ? 0 : 1) + '\n';
const vwNativeBreath = (br) => 'breath ' + [br.pad_max].concat(...br.curve).join(' ');
function vwNativeDuduk(p, br, rawGain) {
  const g = vwDudukGeometry(p), r = p.reed || VW_REED_DEFAULT, n = Math.min(VW_MAX_REED_HOLES, g.holePos.length);
  const L = ['kind duduk', 'gain ' + rawGain, vwNativeBreath(br),
    'bore ' + [g.boreRadius, g.length, g.reedLength, g.reedVolume].join(' ')];
  for (let i = 0; i < n; i++) L.push('hole ' + [g.holePos[i], g.holeRadius[i], g.chimney[i]].join(' '));
  L.push('reed ' + [r.opening, r.stiffness, r.freqHz, r.q, r.width].join(' '));
  L.push('lipDepths ' + p.lipDepths.join(' '));
  for (const row of p.lipFreqScale) L.push('lipRow ' + row.join(' '));
  for (const [k, row] of Object.entries(p.lipFork || {})) L.push('fork ' + k + ' ' + row.join(' '));
  return L.join('\n') + '\n';
}
function vwNativeShawm(d, br, rawGain) {
  const l = d.lips;
  return vwNativeCornemuse(d, br, rawGain).replace('kind cornemuse', 'kind shawm')
    + 'lipsUp ' + l.up.join(' ') + '\n' + (l.ramp ? 'lipsRamp ' + [...l.ramp.stop, ...l.ramp.full, ...l.ramp.floor].join(' ') + '\n' : '') + 'lips ' + [l.gap, l.tilt, l.ms, ...l.low, ...l.high, l.dip[0], l.dip[1]].join(' ') + '\n' + (l.dip.length > 2 ? 'lipsDamp ' + l.dip[2] + '\n' : '') + l.rows.map((r) => 'lipsRow ' + r.join(' ') + '\n').join('');
}
function vwNativeSax(d, br, rawGain) {
  const s = d.sax;
  return vwNativeCornemuse(d, br, rawGain).replace('kind cornemuse', 'kind sax')
    + s.pads.map((q) => 'saxPad ' + [q.mask, q.shut ? 1 : 0, q.vent].join(' ') + '\n').join('')
    + [s.semis, s.low, s.high].map((r, i) => 'saxRow ' + i + ' ' + r.join(' ') + '\n').join('')
    + 'sax ' + [s.first, s.highFrom, s.covered ? 1 : 0, ...s.onset, ...s.breath, s.slope, s.attack, s.release, ...s.dip, s.restDamp, ...s.bend, s.level].join(' ') + '\n';
}
function vwNativeCornemuse(d, br, rawGain) {
  const mm = 1e-3;
  const pipe = (name, q) => {
    const r = Object.assign({}, VW_DOUBLE_REED_DEFAULT, q.reed || {});
    const L = ['part ' + name, 'temp ' + q.tempC, 'profile ' + q.profX.map((x, i) => x * mm + ' ' + q.profD[i] / 2 * mm).join(' '),
      'cavity ' + q.reedVolume * 1e-6 + ' ' + q.maxStep * mm];
    q.holePos.forEach((x, i) => L.push('hole ' + [x * mm, q.holeDia[i] / 2 * mm, q.holeWall[i] * mm].join(' ')));
    L.push('dreed ' + [r.opening, r.stiffness, r.freqHz, r.q, r.width, r.stapleArea, r.recovery].join(' '));
    L.push('peak ' + q.rawPeak + ' ' + (q.h1 || 0));
    return L;
  };
  let L = ['kind cornemuse', 'gain ' + rawGain, vwNativeBreath(br), 'fingers ' + d.fingerHoles, 'trim ' + (d.droneTrim || 1)];
  L = L.concat(pipe('main', d));
  if (d.drone) L = L.concat(pipe('drone', d.drone));
  if (d.petit) L = L.concat(pipe('petit', d.petit));
  return L.join('\n') + '\n';
}

// Build an entry's engine once at the page's lowest model rate (throws if the engine refuses it).
const vwTryBuild = (e) => (e.make ? e.make(VW_MIN_MODEL_RATE) : new VwWhistle(e.geometry(), Object.assign({ sampleRate: VW_MIN_MODEL_RATE }, e.settings)));

// Fill VW_INSTRUMENTS from the files. builtin: the files shipped with the page. extra: files from elsewhere (a download,
// a cache). An extra file replaces the bundled one with its id only when it, and every drone it names, passes
// vwCheckInstrument and builds; otherwise the bundled file stays. Returns { used: { key: 'builtin' | 'extra' }, problems }.
function vwInstallInstruments(target, builtin, extra = []) {
  const report = { used: {}, problems: [], older: [] };   // older: files left out because the bundled one is newer
  const byId = {};
  for (const f of builtin) byId[f.id] = f;
  const pool = Object.assign({}, byId);
  for (const f of extra) {
    const id = f && typeof f.id === 'string' ? f.id : '?';
    if (byId[id] && JSON.stringify(f) === JSON.stringify(byId[id])) continue;   // the same as the bundled file
    if (byId[id] && vwOlderFile(f.version, byId[id].version)) { report.older.push(id); continue; }   // an app update brought a newer one
    const trial = Object.assign({}, pool, { [id]: f });
    let probs;
    try { probs = vwCheckInstrument(f, trial); } catch (err) { probs = ['unreadable: ' + err.message]; }
    if (!probs.length && f.meta.role !== 'component') {
      try { vwTryBuild(vwPageEntry(f, trial)); } catch (err) { probs = ['does not build: ' + err.message]; }
    }
    if (probs.length) report.problems.push({ id, problems: probs });
    else pool[id] = f;
  }
  const entries = {};
  for (const f of Object.values(pool)) {
    if (f.meta.role === 'component') continue;
    const key = VW_PAGE_KEYS[f.id] || f.id;
    try {
      const e = vwPageEntry(f, pool);
      const fromElsewhere = (id) => pool[id] !== byId[id];
      if (fromElsewhere(f.id) || (f.drones && (f.drones.parts || []).some((q) => fromElsewhere(q.instrument)))) vwTryBuild(e);   // bundled-only entries are tested in the repo
      if (vwNews(f)) e.news = vwNews(f);
      entries[key] = e; report.used[key] = pool[f.id] === byId[f.id] ? 'builtin' : 'extra';
    } catch (err) {
      report.problems.push({ id: f.id, problems: ['does not build: ' + err.message] });
      if (byId[f.id]) { entries[key] = vwPageEntry(byId[f.id], byId); report.used[key] = 'builtin'; }
    }
  }
  for (const k of Object.keys(target)) delete target[k];
  for (const f of builtin) { const k = VW_PAGE_KEYS[f.id] || f.id; if (entries[k]) target[k] = entries[k]; }   // bundled order first
  for (const [k, v] of Object.entries(entries)) if (!(k in target)) target[k] = v;
  return report;
}

// Extra files come from outside the page: the iPad app defines VW_EXTRA_FILES (its checked copy of the files
// downloaded from the server, ios/.../InstrumentStore.swift) before the page runs, and the page passes the same
// list on to its AudioWorklet, so both install the same instruments. Without it the page plays its bundled files.
const vwExtraFiles = () => (typeof VW_EXTRA_FILES !== 'undefined' && Array.isArray(VW_EXTRA_FILES) ? VW_EXTRA_FILES : []);
const VW_INSTALL_REPORT = (typeof VW_BUILTIN_FILES !== 'undefined' && typeof VW_INSTRUMENTS !== 'undefined')
  ? vwInstallInstruments(VW_INSTRUMENTS, VW_BUILTIN_FILES, vwExtraFiles()) : { used: {}, problems: [], older: [] };

if (typeof module !== 'undefined') module.exports = { VW_SENSORS, VW_ENGINE_VERSION, VW_SCHEMA, VW_MODELS, VW_PAGE_KEYS, VW_MIN_MODEL_RATE, vwCurve, vwBreathFn, vwBreathInverse, vwCheckInstrument, vwOlderFile, vwFolder, vwPage, vwNews, vwPageEntry, vwInstallInstruments, vwExtraFiles, VW_INSTALL_REPORT, vwChartPattern, vwDudukHolePattern, vwNativeDuduk, vwNativeCornemuse };
