// Writes every instrument on the play page (and the drones they use) in the draft vw-instrument format 0.2.
//   node tools/instruments/export.js . data/instruments
// Values are read from the page's own model files (engine.js) and play.template.html, not retyped.
const fs = require('fs'), path = require('path'), vm = require('vm');
const repo = process.argv[2], out = process.argv[3];
const E = require('./engine.js')(repo);
const tpl = fs.readFileSync(path.join(repo, 'web/play.template.html'), 'utf8');
const grab = (name) => { const m = tpl.match(new RegExp('const ' + name + ' = ([\\s\\S]*?\\n[\\]}]);')); return vm.runInNewContext('(' + m[1] + ')'); };
const REG = grab('REG'), NOTES = grab('NOTES');
const SCHEMA = '0.2.8', ENGINE = '1.0.0';   // 0.2.1: optional meta.folder; 0.2.2: pipes (thumb-played flue holes, breath_band, wall_loss_mode 'always'); 0.2.3: controls.foot (a foot a sensor stops); 0.2.4: optional meta.page; 0.2.5: optional exciter.breath_power; 0.2.6: optional exciter.output_pressure, exciter.finger_loss; 0.2.7: optional exciter.breath_offset, exciter.jet_onset; 0.2.8: optional exciter.jet_poles_on_deflection, exciter.jet_post_ratio, exciter.output_flow
const SENS = ['T', 'L1', 'L2', 'L3', 'R1', 'R2', 'R3', 'R4', 'B'];
const files = [];
// A file's version changes whenever anything else in it does: the app compares versions, so a changed file under an old
// version could be taken for an old one. Unchanged files keep the version they have in data/instruments; a changed one
// gets today's date, with a number after it for a second change the same day. The versions below are for new files.
const known = (id) => { try { return JSON.parse(fs.readFileSync(path.join(repo, 'data/instruments', id + '.json'), 'utf8')); } catch (e) { return null; } };
function stamp(o) {
  const old = known(o.id);
  if (!old) return o;
  const same = JSON.stringify(Object.assign({}, old, { version: 0 })) === JSON.stringify(Object.assign({}, o, { version: 0 }));
  if (same) { o.version = old.version; return o; }
  const now = new Date(), day = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('.');
  const [y, m, d, n] = old.version.split('.');
  const oldDay = [y, m, d].join('.');
  o.version = oldDay < day ? day : oldDay + '.' + ((+n || 0) + 1);
  return o;
}
// Numbers are written at full precision (JSON keeps every double exactly), in the units each engine takes, so the page
// loads exactly the values it played before. Short arrays on one line.
const DUDUK_BREATH = vm.runInNewContext('(' + tpl.match(/const DUDUK_BREATH = (\{[\s\S]*?\});/)[1] + ')', { vwDudukBreath: null, vwDudukPageBreath: null });
function fmt(v, ind = '') {
  const flat = (a) => Array.isArray(a) && a.every((x) => x === null || typeof x !== 'object' || (Array.isArray(x) && x.every((y) => typeof y !== 'object' || y === null)));
  if (Array.isArray(v)) {
    const line = (a) => (Array.isArray(a) ? '[' + a.map(line).join(', ') + ']' : JSON.stringify(a));
    if (flat(v) && line(v).length < 110) return line(v);
    return '[\n' + v.map((x) => ind + '  ' + fmt(x, ind + '  ')).join(',\n') + '\n' + ind + ']';
  }
  if (v && typeof v === 'object') {
    const one = JSON.stringify(v);
    if (one.length < 100 && !Object.values(v).some((x) => x && typeof x === 'object' && !flat(x))) return '{' + Object.entries(v).map(([k, x]) => JSON.stringify(k) + ': ' + fmt(x, ind)).join(', ') + '}';
    return '{\n' + Object.entries(v).map(([k, x]) => ind + '  ' + JSON.stringify(k) + ': ' + fmt(x, ind + '  ')).join(',\n') + '\n' + ind + '}';
  }
  return JSON.stringify(v);
}
// The picker's folders: each playable instrument's folder path from the top (meta.folder). Variations of one
// instrument share a folder; a nested folder is a longer path. Components (drones) have none.
const FOLDERS = {
  'generation-d': ['Whistles'], 'generation-d-low-c': ['Whistles'], 'copeland-d': ['Whistles'],
  'tabor-pipe-d-potter': ['Three-hole pipes'],
  'tabor-pipe-d-kennedy': ['Three-hole pipes'],
  'galoubet-a-fabre': ['Three-hole pipes'],
  'galoubet-a-fabre-authentic': ['Three-hole pipes'],
  'tabor-pipe-d-kennedy-authentic': ['Three-hole pipes'],
  'willow-flute-d': ['Overtone flutes'], 'willow-flute-c': ['Overtone flutes'],
  'duduk-a': ['Duduks'], 'duduk-a-extended': ['Duduks'],
  'cornemuse-23-c': ['Cornemuses bourbonnaises', '23 pouces (C)'], 'cornemuse-23-c-equal': ['Cornemuses bourbonnaises', '23 pouces (C)'],
  'cornemuse-23-c-authentic': ['Cornemuses bourbonnaises', '23 pouces (C)'],
  'cornemuse-16-g': ['Cornemuses bourbonnaises', '16 pouces (G)'], 'cornemuse-16-g-equal': ['Cornemuses bourbonnaises', '16 pouces (G)'],
};
// Each playable instrument's page on sohl.com (meta.page, schema 0.2.4): its folder's page, at the instrument's own
// section where it has one (Norm 2026-12-17: a link from each instrument to its page). The anchors are the ids Hugo
// gives those pages' headings; a renamed heading still opens the page, at the top.
const VW_SITE = 'https://www.sohl.com/2026/11/30/playing-virtual-woodwind/';
// The line that announces a new instrument at the top of the page (meta.news, at most 160 characters). Give one to each
// new instrument; the ones without came before announcements.
const NEWS = { 'copeland-d': "Copeland D: a first model of Norm's silver conical whistle, from its measurements." };
const PAGES = {
  'generation-d': 'whistles/#generation-d', 'copeland-d': 'whistles/#copeland-d', 'generation-d-low-c': 'whistles/#generation-d--low-c-r4',
  'tabor-pipe-d-potter': 'three-hole-pipes/#ivory-tabor-pipe-in-d-by-potter',
  'tabor-pipe-d-kennedy': 'three-hole-pipes/#kennedy-bampton-pipe-in-d',
  'galoubet-a-fabre': 'three-hole-pipes/#galoubet-in-a-by-m-fabre',
  'galoubet-a-fabre-authentic': 'three-hole-pipes/#galoubet-in-a-by-m-fabre',
  'tabor-pipe-d-kennedy-authentic': 'three-hole-pipes/#kennedy-bampton-pipe-in-d',
  'willow-flute-d': 'overtone-flutes/#willow-flute-in-d-seljefl%C3%B8yte', 'willow-flute-c': 'overtone-flutes/#willow-flute-in-c-seljefl%C3%B8yte',
  'duduk-a': 'duduks/#duduk-a', 'duduk-a-extended': 'duduks/#duduk-a-extended',
  'cornemuse-23-c': 'cornemuses/#23-pouces-c', 'cornemuse-23-c-equal': 'cornemuses/#23-pouces-c',
  'cornemuse-23-c-authentic': 'cornemuses/#23-pouces-c',
  'cornemuse-16-g': 'cornemuses/#16-pouces-g', 'cornemuse-16-g-equal': 'cornemuses/#16-pouces-g',
};
const write = (o) => {
  if (FOLDERS[o.id]) o.meta = Object.fromEntries(Object.entries(o.meta).flatMap(([k, v]) => (k === 'name' ? [[k, v], ['folder', FOLDERS[o.id]]] : [[k, v]])));
  if (PAGES[o.id]) o.meta = Object.fromEntries(Object.entries(o.meta).flatMap(([k, v]) => (k === 'folder' ? [[k, v], ['page', VW_SITE + PAGES[o.id]]] : [[k, v]])));
  if (o.exciter && o.exciter.breath_curve) o.schema_version = '0.2.14';   // 0.2.14: exciter.breath_curve
  if (NEWS[o.id]) { o.meta.news = NEWS[o.id]; o.schema_version = '0.2.9'; }
  if (o.engine.model === 'vw.flue/1' && new Set(o.bore.profile_mm.map((q) => q[1])).size > 1) o.schema_version = '0.2.15';   // a conical bore
  if (o.exciter && o.exciter.jet_edge) o.schema_version = '0.2.16';   // 0.2.16: exciter.jet_edge, jet_hiss
  if (o.exciter && o.exciter.jet_ramp) o.schema_version = '0.2.17';   // 0.2.17: exciter.jet_ramp
  stamp(o);
  fs.writeFileSync(path.join(out, o.id + '.json'), fmt(o) + '\n'); files.push(o);
};
const head = (id, version, model, meta) => ({ format: 'vw-instrument', schema_version: SCHEMA, id, version,
  engine: { model, min_engine: ENGINE }, meta: Object.assign({ a4_hz: 440 }, meta) });

// ------------------------------------------------------------------ whistles (engine vw.flue/1)
const S = E.VW_DEFAULT_SETTINGS;
function whistle(id, name, g6, lowC, desc) {
  const top = 263.4, edge = [144.65, 123.6, 100.65, 79.5, 60.15, 35.0], dia = [4.45, 5.8, 5.1, 4.75, 6.0, 6.0];
  const holes = edge.map((e, i) => ({ id: String(i + 1), pos_mm: top - (e + dia[i] / 2), dia_mm: dia[i], chimney_mm: 0.4, side: 'front' }));
  let length = top;
  if (lowC) { holes.push({ id: 'R4', pos_mm: 259.6, dia_mm: 8.4, chimney_mm: 0.4, side: 'front' }); length = 298.2; }
  const fingers = lowC ? 7 : 6;
  const pat = (p) => '-' + p.padEnd(7, '-') + '-';
  const chart = NOTES.filter(([, p]) => p.length === 6 || lowC).map(([n, p]) => {
    const r = REG[p];
    return { note: n, pattern: pat(p), breath_bands: r };   // [first register, second register], page breath
  });
  const s = Object.assign({}, S, E.VW_GENERATION_D_SETTINGS);   // the jet refit to Norm's recordings (2026-12-19)
  return Object.assign(head(id, '2027.01.02', 'vw.flue/1', { name, family: 'whistle', tuning: 'as measured', description: desc }), {
    engine: { model: 'vw.flue/1', min_engine: '1.14.0' },   // 1.14.0 jet_ramp
    air: { temp_c: s.tempC, dispersion: s.dispersion, wall_loss: 1, wall_loss_mode: 'release_only' },
    bore: { origin: 'window', profile_mm: [[0, 11.8], [length, 11.8]] },
    holes,
    exciter: { type: 'jet', window_length_mm: 5.0, window_width_mm: 7.7, window_wall_mm: 2.0, window_scale: 0.92,
      max_pressure_pa: s.maxPressurePa, jet_ratio: s.jetRatio, jet_reflection: s.jetReflection, jet_gain: s.jetGain,
      noise_gain: s.noiseGain, jet_offset: s.jetOffset, jet_strouhal: s.jetStrouhal, jet_lowpass_order: s.jetLpOrder,
      jet_cutoff_hz: s.jetCutoffHz, jet_delay_rise: s.jetDelayRise, foot_loss: s.footLoss, radiation: s.radiation,
      // engine 1.6.0: jet_poles_on_deflection (jet_strouhal poles before the labium), jet_post_ratio (the split flow's own
      // poles, at that many times the jet_strouhal edge), output_flow (sound = rate of change of the window's flow)
      output_pressure: s.outputPressure, jet_onset: s.jetOnset, jet_poles_on_deflection: s.jetPolesOnDeflection, jet_post_ratio: s.jetPostRatio, output_flow: s.outputFlow,
      // engine 1.14.0: the jet delay's factor by fingers down (0 to 6), so each note breaks into the octave at its own breath
      jet_ramp: s.jetRamp.slice(), jet_ramp_pa: [s.jetRampLo, s.jetRampHi] },
    controls: {
      holes: holes.map((h, i) => ({ hole: h.id, sensor: SENS[1 + i], curve: [[0, 0], [1, 1]] })),
      breath: { unit: 'max_pressure', gate_pa: 8, pad_max: 1.25 },   // no curve: the pad value goes to the jet as is
    },
    fingerings: { notation: 'warbl9', chart },
    output: { raw_peak: E.VW_GENERATION_D_RAW_PEAK, target_peak: 1100, pitch_tracker: {}, midi_center_note: 86 },
  });
}
write(whistle('generation-d', 'Generation D', null, false, "Norm's Generation D penny whistle, from the calibrated impedance model."));
write(whistle('generation-d-low-c', 'Generation D + low C (R4)', null, true, 'Generation D lengthened with a low C hole for the R4 little finger (open by default).'));
// Copeland D (engine 1.12.0, a conical bore): Norm's measurements (web/whistle-model.js VW_COPELAND_D), Generation D's jet.
// Breath bands: where each note sounds in its own register in the real-time model (2026-12-31).
{
  const vwCopelandScale = 0.90;   // as vwCopelandD's windowScale
  const t = E.VW_COPELAND_D, o = whistle('copeland-d', 'Copeland D', null, false, "Norm's silver Copeland whistle in D, conical, from his measurements, tuned to a recording of it.");
  const bands = [[[0.05, 0.18], [0.20, 0.54]], [[0.05, 0.21], [0.23, 0.64]], [[0.07, 0.25], [0.27, 0.77]], [[0.07, 0.28], [0.30, 0.87]],
    [[0.09, 0.34], [0.35, 0.95]], [[0.11, 0.39], [0.43, 1.03]], [[0.13, 0.49], [0.65, 1.09]], [null, [0.15, 0.51]]];
  o.bore = { origin: 'window', profile_mm: t.profile.map((q) => q.slice()) };
  o.holes = t.edge.map((e, i) => ({ id: String(i + 1), pos_mm: t.length - (e + t.dia[i] / 2), dia_mm: t.dia[i], chimney_mm: t.wall, side: 'front' }));
  const v = E.VW_COPELAND_D_VOICE;   // engine 1.13.0: the jet's edge tone and breath noise, heard beside the bore's tone
  Object.assign(o.exciter, { window_length_mm: 4.5, window_width_mm: 10, window_scale: vwCopelandScale,
    jet_edge: v.jetEdge, jet_edge_skew: v.jetEdgeSkew, jet_edge_hz: v.jetEdgeHz, jet_hiss: v.jetHiss, jet_hiss_hz: v.jetHissHz });
  o.fingerings.chart = o.fingerings.chart.map((n, i) => Object.assign(n, { breath_bands: bands[i] }));
  o.output.raw_peak = E.VW_COPELAND_D_RAW_PEAK;
  write(o);
}

// ------------------------------------------------------------------ three-hole pipes (engine vw.flue/1, engine 1.1.0)
function pipe(id, key, version, meta, t, settings, rawPeak, chart) {
  const I = E.VW_INSTRUMENTS[key], s = Object.assign({}, S, settings);
  const ids = ['thumb', 'index', 'middle'], sides = ['back', 'front', 'front'];
  const holes = t.fromFoot.map((p, i) => ({ id: ids[i], pos_mm: t.length - p, dia_mm: t.dia[i], chimney_mm: t.wall, side: sides[i] }));
  const sensorPattern = (p3) => { const a = Array(9).fill('-'); I.sensors.forEach((sn, i) => { a[SENS.indexOf(sn)] = p3[i]; }); return a.join(''); };
  return Object.assign(head(id, version, 'vw.flue/1', meta), {
    engine: { model: 'vw.flue/1', min_engine: s.breathStart ? '1.11.0' : s.breathOffset || s.jetOnset ? '1.5.0' : s.outputPressure || s.fingerLoss ? '1.4.0' : s.breathPower !== 1 ? '1.3.0' : '1.1.0' },
    air: { temp_c: s.tempC, dispersion: s.dispersion, wall_loss: s.wallLoss, wall_loss_mode: 'always' },
    bore: { origin: 'window', profile_mm: [[0, t.bore], [t.length, t.bore]] },
    holes,
    exciter: { type: 'jet', window_length_mm: t.window[0], window_width_mm: t.window[1], window_wall_mm: t.window[2], window_scale: 1,
      max_pressure_pa: s.maxPressurePa, jet_ratio: s.jetRatio, jet_reflection: s.jetReflection, jet_gain: s.jetGain,
      noise_gain: s.noiseGain, jet_offset: s.jetOffset, jet_strouhal: s.jetStrouhal, jet_lowpass_order: s.jetLpOrder,
      jet_cutoff_hz: s.jetCutoffHz, jet_delay_rise: s.jetDelayRise, foot_loss: s.footLoss, radiation: s.radiation,
      // engine 1.3.0: mouth pressure = max_pressure_pa * breath^breath_power; 1.4.0 output_pressure: sound = window pressure, finger_loss: loss while a finger is part way over a hole
      ...(s.breathStart ? {} : { breath_power: s.breathPower }), output_pressure: s.outputPressure, finger_loss: s.fingerLoss,
      ...(s.breathStart ? { breath_curve: { start: s.breathStart, from: s.breathFrom, lin: s.breathLin, quad: s.breathQuad } } : { breath_offset: s.breathOffset }), jet_onset: s.jetOnset },
    controls: {
      holes: holes.map((h, i) => ({ hole: h.id, sensor: I.sensors[i], curve: [[0, 0], [1, 1]] })),
      breath: { unit: 'max_pressure', gate_pa: 8, pad_max: 1.25 },   // no curve: the pad value goes to the jet as is
    },
    // One breath band per note (page breath, a fraction of 1500 Pa at the WARBL, before breath_power), in scale order; a fingering plays a note per register.
    fingerings: { notation: 'warbl9', chart: chart.map(([note, p3, band]) => ({ note, pattern: sensorPattern(p3), breath_band: band })) },
    output: { raw_peak: rawPeak, target_peak: 1100, pitch_tracker: I.tracker, midi_center_note: I.midiNote },
  });
}
write(pipe('tabor-pipe-d-potter', 'taborPipeD', '2026.12.14',
  { name: E.VW_INSTRUMENTS.taborPipeD.name, family: 'three-hole pipe', tuning: 'English fingering, A = 440',
    description: 'English tabor pipe in D after the ivory pipe by Potter (Library of Congress, Dayton C. Miller Collection, DCM 1339), sized from its photographs.' },
  E.VW_TABOR_D, E.VW_TABOR_D_SETTINGS, E.VW_TABOR_D_RAW_PEAK, E.VW_TABOR_D_CHART));
write(pipe('tabor-pipe-d-kennedy', 'taborPipeKennedy', '2026.12.14',
  { name: E.VW_INSTRUMENTS.taborPipeKennedy.name, family: 'three-hole pipe', tuning: 'English fingering, A = 440',
    description: "English morris tabor pipe after the Kennedy family's 'Bampton' pipe (Vaughan Williams Memorial Library), from Richard Sermon's measurements (Folk Music Journal, 2021), refit to play in tune." },
  E.VW_TABOR_KENNEDY, E.VW_TABOR_KENNEDY_SETTINGS, E.VW_TABOR_KENNEDY_RAW_PEAK, E.VW_TABOR_KENNEDY_CHART));
write(pipe('tabor-pipe-d-kennedy-authentic', 'taborPipeKennedyMeasured', '2026.12.18',
  { name: E.VW_INSTRUMENTS.taborPipeKennedyMeasured.name, family: 'three-hole pipe', tuning: 'English fingering, its own pitch and temperament',
    description: "English morris tabor pipe after the Kennedy family's 'Bampton' pipe (Vaughan Williams Memorial Library), at Richard Sermon's measured sizes (Folk Music Journal, 2021), not refit." },
  E.VW_TABOR_KENNEDY_MEASURED, E.VW_TABOR_KENNEDY_SETTINGS, E.VW_TABOR_KENNEDY_MEASURED_RAW_PEAK, E.VW_TABOR_KENNEDY_MEASURED_CHART));
write(pipe('galoubet-a-fabre', 'galoubetFabre', '2026.12.18',
  { name: E.VW_INSTRUMENTS.galoubetFabre.name, family: 'three-hole pipe', tuning: 'French fingering, A = 440',
    description: 'Provençal galoubet in A after a pipe by M. Fabre of Barjols, from its owner\'s measurements, refit to play in tune.' },
  E.VW_GALOUBET_FABRE, E.VW_GALOUBET_FABRE_SETTINGS, E.VW_GALOUBET_FABRE_RAW_PEAK, E.VW_GALOUBET_FABRE_CHART));
write(pipe('galoubet-a-fabre-authentic', 'galoubetFabreMeasured', '2026.12.18',
  { name: E.VW_INSTRUMENTS.galoubetFabreMeasured.name, family: 'three-hole pipe', tuning: 'French fingering, its own pitch and temperament (A about 432)',
    description: 'Provençal galoubet in A after a pipe by M. Fabre of Barjols, at its owner\'s measured sizes, not refit.' },
  E.VW_GALOUBET_FABRE_MEASURED, E.VW_GALOUBET_FABRE_SETTINGS, E.VW_GALOUBET_FABRE_MEASURED_RAW_PEAK, E.VW_GALOUBET_FABRE_MEASURED_CHART));

// ------------------------------------------------------------------ willow flute (engine vw.flue/1, engine 1.3.0)
// No finger holes: the bell sensor stops the foot (controls.foot), breath picks the harmonic.
function willow(id, key, version, meta, t, settings, rawPeak, chart) {
  const I = E.VW_INSTRUMENTS[key], s = Object.assign({}, S, settings), fi = SENS.indexOf(I.foot.sensor);
  const pat = (c) => { const a = Array(9).fill('-'); a[fi] = c; return a.join(''); };
  return Object.assign(head(id, version, 'vw.flue/1', meta), {
    engine: { model: 'vw.flue/1', min_engine: '1.3.0' },   // 1.2.0 the foot, 1.3.0 breath_power
    air: { temp_c: s.tempC, dispersion: s.dispersion, wall_loss: s.wallLoss, wall_loss_mode: 'always' },
    bore: { origin: 'window', profile_mm: [[0, t.bore], [t.length, t.bore]] },
    holes: [],
    exciter: { type: 'jet', window_length_mm: t.window[0], window_width_mm: t.window[1], window_wall_mm: t.window[2], window_scale: 1,
      max_pressure_pa: s.maxPressurePa, jet_ratio: s.jetRatio, jet_reflection: s.jetReflection, jet_gain: s.jetGain,
      noise_gain: s.noiseGain, jet_offset: s.jetOffset, jet_strouhal: s.jetStrouhal, jet_lowpass_order: s.jetLpOrder,
      jet_cutoff_hz: s.jetCutoffHz, jet_delay_rise: s.jetDelayRise, foot_loss: s.footLoss, radiation: s.radiation,
      breath_power: s.breathPower },   // mouth pressure = max_pressure_pa x breath^breath_power
    controls: {
      holes: [],
      foot: { sensor: I.foot.sensor, curve: I.foot.curve },   // sensor coverage -> the finger's cover of the foot
      breath: { unit: 'max_pressure', gate_pa: 8, pad_max: 1.25 },
    },
    // One breath band per note, in breath order; the bell letter: 'x' stopped, 'o' open.
    fingerings: { notation: 'warbl9', chart: chart.map(([note, c, band]) => ({ note, pattern: pat(c), breath_band: band })) },
    output: { raw_peak: rawPeak, target_peak: 1100, pitch_tracker: I.tracker, midi_center_note: I.midiNote },
  });
}
write(willow('willow-flute-d', 'willowFluteD', '2026.12.19',
  { name: E.VW_INSTRUMENTS.willowFluteD.name, family: 'willow flute', tuning: 'natural (harmonic series), A = 440',
    description: 'Scandinavian willow flute (seljefløyte, sälgflöjt, videflöjt) in D: no finger holes; a finger over the foot (the bell sensor) stops it, and breath picks the harmonic. Typical sizes for now.' },
  E.VW_WILLOW_D, E.VW_WILLOW_D_SETTINGS, E.VW_WILLOW_D_RAW_PEAK, E.VW_WILLOW_D_CHART));
write(willow('willow-flute-c', 'willowFluteC', '2026.12.19',
  { name: E.VW_INSTRUMENTS.willowFluteC.name, family: 'willow flute', tuning: 'natural (harmonic series), A = 440',
    description: 'Scandinavian willow flute in C, after the 656 mm example flute of Bobinska and Buikis, "A mathematical model for a willow flute": no finger holes; a finger over the foot (the bell sensor) stops it, and breath picks the harmonic. Bore and window scaled from the D flute.' },
  E.VW_WILLOW_C, E.VW_WILLOW_C_SETTINGS, E.VW_WILLOW_C_RAW_PEAK, E.VW_WILLOW_C_CHART));

// ------------------------------------------------------------------ duduks (engine vw.reed/1)
const R = E.VW_REED_DEFAULT;
const toSensors = (p10) => { const t = { xx: 'x', xo: 'h', oo: 'o' }[p10.slice(0, 2)] || '?'; return t + p10.slice(2, 9) + p10[9]; };
const chartToSensors = (c, bell) => c[0] + [...c.slice(1)].map((b) => (b === '1' ? 'x' : 'o')).join('') + bell;
function duduk(id, name, p, extended, desc) {
  const holeIds = ['top', 'Th', 'L1', 'L2', 'L3', 'R1', 'R2', 'R3', 'R4', 'back'];
  const holes = p.holePos.map((x, i) => ({ id: holeIds[i], pos_mm: x, shift_mm: p.holeShift[i], dia_mm: p.holeDia[i], chimney_mm: 5, side: i === 1 || i === 9 ? 'back' : 'front' }));
  const natural = [['E3', 0], ['F#3', 1], ['G#3', 2], ['A3', 3], ['B3', 4], ['C#4', 5], ['D4', 6], ['E4', 7], ['F#4', 8], ['G#4', 9], ['A4', 10]]
    .map(([nm, n]) => ({ note: nm, pattern: toSensors(Array.from({ length: 10 }, (_, i) => (i >= 10 - n ? 'o' : 'x')).join('')) }));
  const chart = extended ? p.chart.map(([nm, c]) => ({ note: nm, pattern: chartToSensors(c, '-') })) : natural;
  const map = [
    { hole: 'top', sensor: 'T', curve: [[0.75, 0], [1, 1]] },   // a full thumb lift also opens the top front hole
    { hole: 'Th', sensor: 'T', curve: [[0, 0], [0.5, 1]] },     // half off already opens the back thumb hole
    ...['L1', 'L2', 'L3', 'R1', 'R2', 'R3', 'R4'].map((s) => ({ hole: s, sensor: s, curve: [[0, 0], [1, 1]] })),
    extended ? { hole: 'back', fixed: 0 } : { hole: 'back', sensor: 'B', curve: [[0, 0], [1, 1]] },
  ];
  return Object.assign(head(id, extended ? '2026.12.01' : '2026.12.01', 'vw.reed/1', { name, family: 'duduk', tuning: extended ? 'natural scale plus forks' : 'natural scale', description: desc }), {
    air: { temp_c: 30, dispersion: 0.991, wall_loss: 1 },
    bore: { origin: 'body top', profile_mm: [[0, 12], [p.length || 354, 12]], reed_section_mm: p.reedLength },   // holes from the body top
    holes,
    exciter: { type: 'reed', opening_m: R.opening, stiffness_pa_per_m: R.stiffness, resonance_hz: R.freqHz, q: R.q, width_m: R.width,
      cavity_length_mm: p.reedVolume },   // the reed's cavity as a length of 12 mm bore
    controls: {
      holes: map,
      // curve over the normalised pad (0..1), as vwDudukBreath: 0.30 at the onset, then up to 1
      breath: { unit: 'closing_pressure', closing_kpa: DUDUK_BREATH.kPa, gate_pa: 12, pad_max: E.VW_DUDUK_PAD_MAX,
        curve: [[0, 0], [E.VW_DUDUK_ONSET, 0.30], [1, 1]], bands: DUDUK_BREATH.bands },
      lip: { type: 'reed_resonance', max_down_cents: E.VW_DUDUK_LIP_CENTS, up_opening_scale: 0.5, depths_cents: p.lipDepths,
        freq_scale_by_natural_fingering: p.lipFreqScale,
        freq_scale_by_pattern: Object.fromEntries(Object.entries(p.lipFork || {}).map(([k, v]) => [toSensors(k), v])) },
    },
    fingerings: { notation: 'warbl9', chart },
    drones: { kind: 'dam', label: 'Dam volume', default_level: 0.6, max_level: 1,
      notes: E.VW_DAM_NOTES.filter(([v]) => v !== 'off').map(([v, l]) => ({ pattern: chartToSensors(v, '-'), label: l })),
      default_pattern: chartToSensors('x1111100', '-'), breath: E.VW_DAM_BREATH, starts_at: E.VW_DAM_START, hold_s: E.VW_DAM_HOLD_S },
    output: { raw_peak: p.rawPeak, target_peak: 1100, pitch_tracker: { fmin: 140, fmax: 1000, window: 0.008 }, midi_center_note: 60 },
  });
}
write(duduk('duduk-a', 'Duduk (A)', E.VW_DUDUK_A, false, 'Duduk in A after Maugeais & Dalmont (2024); reed and holes fitted with the C++ model.'));
write(duduk('duduk-a-extended', 'Duduk (A), extended', E.VW_DUDUK_X, true, 'Seven front fingers and thumb, no lower back hole; accidentals by cross-fingering.'));

// ------------------------------------------------------------------ drones and cornemuses (engine vw.chanter/1)
const D = E.VW_DOUBLE_REED_DEFAULT;
const reedOut = (r) => ({ type: 'staple_reed', opening_m: r.opening, stiffness_pa_per_m: r.stiffness, resonance_hz: r.freqHz, q: r.q,
  width_m: r.width, staple_area_m2: r.stapleArea, recovery: r.recovery });
function drone(id, d, name) {
  const r = Object.assign({}, D, d.reed);
  return Object.assign(head(id, '2026.12.04', 'vw.chanter/1', { name, family: 'drone', role: 'component', note: d.note }), {
    air: { temp_c: d.tempC, dispersion: 0.991, wall_loss: 1 },
    bore: { origin: 'reed tip', profile_mm: d.profX.map((x, i) => [x, d.profD[i]]), max_step_mm: d.maxStep },
    holes: [],
    exciter: Object.assign(reedOut(r), { cavity_cm3: d.reedVolume }),
    output: { raw_peak: d.rawPeak, fundamental_peak: d.h1 },
  });
}
write(drone('drone-grand-c2', E.VW_DRONE_C, 'Grand bourdon (C2)'));
write(drone('drone-grand-g2', E.VW_DRONE_G, 'Grand bourdon (G2)'));
write(drone('drone-petit-c3', E.VW_DRONE_CP, 'Petit bourdon (C3)'));
write(drone('drone-petit-g3', E.VW_DRONE_GP, 'Petit bourdon (G3)'));

function cornemuse(id, name, d, key, tuning, isG, trimDb, thumbHalf, description) {
  const r = Object.assign({}, D, d.reed);
  const holeIds = ['Th', 'L1', 'L2', 'L3', 'R1', 'R2', 'R3', 'R4'];
  const holes = d.holePos.map((x, i) => ({ id: i < d.fingerHoles ? holeIds[i] : 'vent' + (i - d.fingerHoles + 1), pos_mm: x, dia_mm: d.holeDia[i], chimney_mm: d.holeWall[i], side: i === 0 ? 'back' : 'front' }));
  const map = holes.map((h, i) => (i < d.fingerHoles ? { hole: h.id, sensor: SENS[i], curve: [[0, 0], [1, 1]] } : { hole: h.id, fixed: 1 }));
  const I = E.VW_INSTRUMENTS[key];
  const cr = I.breathMap;
  return Object.assign(head(id, '2026.12.04', 'vw.chanter/1', { name, family: 'cornemuse', tuning, description: description || (isG ? 'The 16 pouces (G) on a cone-shaped reed staple; A5, B5 and C6 overblown.' : 'The 23 pouces (C) on a cone-shaped reed staple; D5, E5 and F5 overblown.') }), {
    air: { temp_c: d.tempC, dispersion: 0.991, wall_loss: 1 },
    bore: { origin: 'reed tip', profile_mm: d.profX.map((x, i) => [x, d.profD[i]]), max_step_mm: d.maxStep },
    holes,
    exciter: Object.assign(reedOut(r), { cavity_cm3: d.reedVolume }),
    controls: {
      holes: map,
      // curve over the normalised pad (0..1), as vwCornemuseOctBreath
      breath: { unit: 'closing_pressure', closing_kpa: cr.kPa, gate_pa: 12, pad_max: E.VW_DUDUK_PAD_MAX,
        curve: [[0, 0], [E.VW_CORNEMUSE_ONSET, E.VW_CORNEMUSE_LO], [1, E.VW_CORNEMUSE_OCT_HI]], bands: cr.bands },
    },
    fingerings: { notation: 'warbl9', thumb: { mode: 'linear', half_cover: thumbHalf }, chart: d.chart.map(([nm, c]) => ({ note: nm, pattern: chartToSensors(c, '-') })) },
    drones: { kind: 'bourdons', trim_db: trimDb, balance_ref: E.VW_DRONE_REF, bag: { starts_at: E.VW_DRONE_BAG[0], hold_between: [E.VW_DRONE_BAG[1], E.VW_DRONE_BAG[2]], hold_s: E.VW_DRONE_HOLD_S, fade_s: E.VW_DRONE_FADE_S },
      parts: [
        { key: 'level', instrument: isG ? 'drone-grand-g2' : 'drone-grand-c2', label: 'Grand bourdon (' + (isG ? 'G2' : 'C2') + ')', default_level: 0.5, max_level: 1.5, rel_db: 0 },
        { key: 'petitLevel', instrument: isG ? 'drone-petit-g3' : 'drone-petit-c3', label: 'Petit bourdon (' + (isG ? 'G3' : 'C3') + ')', default_level: 0.5, max_level: 1.5, rel_db: E.VW_PETIT_DB, match_fundamental: true },
      ] },
    output: { raw_peak: d.rawPeak, target_peak: 1100, pitch_tracker: I.tracker, midi_center_note: I.midiNote },
  });
}
write(cornemuse('cornemuse-23-c', 'Grande cornemuse bourbonnaise, 23 pouces (C)', E.VW_CORNEMUSE_C_STAPLE, 'cornemuseCOctave', 'just (against the drones)', false, 3.0, 0.6));
write(cornemuse('cornemuse-23-c-equal', 'Grande cornemuse bourbonnaise, 23 pouces (C), equal tempered', E.VW_CORNEMUSE_C_STAPLE_EQUAL, 'cornemuseCOctaveEqual', 'equal', false, -0.9, 0.6));
write(cornemuse('cornemuse-23-c-authentic', 'Grande cornemuse bourbonnaise, 23 pouces (C), authentic', E.VW_CORNEMUSE_C_STAPLE_AUTHENTIC, 'cornemuseCOctaveAuthentic', 'just (against the drones)', false, 3.0, 0.6,
  'As the 23 pouces (C), with the low note about 3/4 tone under the tonic and a forked minor sixth.'));
write(cornemuse('cornemuse-16-g', 'Cornemuse bourbonnaise, 16 pouces (G)', E.VW_CORNEMUSE_G_STAPLE, 'cornemuseGStaple', 'just (against the drones)', true, 8.7, 0.8));
write(cornemuse('cornemuse-16-g-equal', 'Cornemuse bourbonnaise, 16 pouces (G), equal tempered', E.VW_CORNEMUSE_G_STAPLE_EQUAL, 'cornemuseGStapleEqual', 'equal', true, 5.7, 0.8));

// ------------------------------------------------------------------ index
const crypto = require('crypto');
const index = { format: 'vw-index', schema_version: SCHEMA, updated: files.map((o) => o.version.split('.').slice(0, 3).join('-')).sort().pop(), instruments: files.map((o) => {
  const buf = fs.readFileSync(path.join(out, o.id + '.json'));
  return { id: o.id, version: o.version, name: o.meta.name, ...(o.meta.folder ? { folder: o.meta.folder } : {}), ...(o.meta.page ? { page: o.meta.page } : {}), role: o.meta.role || 'playable', schema_version: o.schema_version, model: o.engine.model, min_engine: o.engine.min_engine,
    url: o.id + '.json', bytes: buf.length, sha256: crypto.createHash('sha256').update(buf).digest('hex') };
}) };
fs.writeFileSync(path.join(out, 'index.json'), fmt(index) + '\n');
console.log(files.length, 'instruments written; index.json');
