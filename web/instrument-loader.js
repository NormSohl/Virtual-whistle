// Draft loader (not yet used by the play page): a vw-instrument file (format 0.1) -> the inputs today's engine classes take, built with the same
// unit conversions each engine uses now. This is the piece the web page, the Daisy and an iPad app would each have.
const SENS = ['T', 'L1', 'L2', 'L3', 'R1', 'R2', 'R3', 'R4', 'B'];
const ENGINE_VERSION = '1.0.0';
const MODELS = ['vw.flue/1', 'vw.reed/1', 'vw.chanter/1'];   // what this engine build can play

// Piecewise-linear table, held flat beyond its ends (breath curves, sensor curves).
function curveFn(pts) {
  return (x) => {
    if (x <= pts[0][0]) return pts[0][1];
    for (let i = 1; i < pts.length; i++) if (x <= pts[i][0]) return pts[i - 1][1] + (x - pts[i - 1][0]) / (pts[i][0] - pts[i - 1][0]) * (pts[i][1] - pts[i - 1][1]);
    return pts[pts.length - 1][1];
  };
}
const inverse = (pts) => curveFn(pts.map(([a, b]) => [b, a]));
const semver = (v) => v.split('.').map(Number);
const older = (a, b) => { const x = semver(a), y = semver(b); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i]; return false; };

// Checks a file can be played by this engine; returns a list of problems (empty = fine).
function check(f, sampleRate = 48000) {
  const p = [];
  if (f.format !== 'vw-instrument') p.push('not a vw-instrument file');
  if (semver(f.schema_version)[0] !== 0) p.push('schema major version ' + f.schema_version + ' not understood');
  if (!MODELS.includes(f.engine.model)) p.push('engine model ' + f.engine.model + ' needs an app update');
  if (older(ENGINE_VERSION, f.engine.min_engine)) p.push('needs engine ' + f.engine.min_engine);
  const prof = f.bore.profile_mm;
  for (let i = 1; i < prof.length; i++) if (!(prof[i][0] > prof[i - 1][0])) p.push('bore profile not increasing at point ' + i);
  if (f.engine.model !== 'vw.chanter/1' && new Set(prof.map((q) => q[1])).size !== 1) p.push(f.engine.model + ' takes a cylindrical bore only');
  const L = prof[prof.length - 1][0];
  const c = 331.3 * Math.sqrt((f.air.temp_c + 273.15) / 273.15) * f.air.dispersion;
  const minMm = 2.05 * c / sampleRate * 1000;
  const pos = f.holes.map((h) => (h.pos_mm + (h.shift_mm || 0)) + (f.bore.reed_section_mm || 0));
  for (let i = 0; i < pos.length; i++) {
    const prev = i ? pos[i - 1] : 0;
    if (pos[i] - prev < minMm) p.push(`hole ${f.holes[i].id} is ${(pos[i] - prev).toFixed(1)} mm from the one above; needs ${minMm.toFixed(1)} mm at ${sampleRate} Hz`);
  }
  if (pos.length && L - pos[pos.length - 1] < minMm) p.push('last hole too near the foot');
  for (const m of (f.controls && f.controls.holes) || []) {
    if (!f.holes.some((h) => h.id === m.hole)) p.push('control for unknown hole ' + m.hole);
    if (m.sensor && !SENS.includes(m.sensor)) p.push('unknown sensor ' + m.sensor);
  }
  for (const n of (f.fingerings && f.fingerings.chart) || []) if (!/^[xoh-]{9}$/.test(n.pattern)) p.push('bad pattern for ' + n.note);
  return p;
}

// WARBL sensors (0 covered .. 1 open, in SENS order) -> openness of each model hole, in bore order.
function holeOpenness(f, sensors) {
  return f.holes.map((h) => {
    const m = f.controls.holes.find((q) => q.hole === h.id);
    return m.fixed !== undefined ? m.fixed : curveFn(m.curve)(sensors[SENS.indexOf(m.sensor)]);
  });
}

// Engine inputs, per model. Conversions follow each engine as it is today (whistle /1000, duduk *1e-3 inside, chanter mm).
function build(f, files) {
  const X = f.exciter, prof = f.bore.profile_mm, L = prof[prof.length - 1][0];
  if (f.engine.model === 'vw.flue/1') {
    const d = prof[0][1];
    return { model: 'flue', geometry: {
      boreRadius: d / 2 / 1000, length: L / 1000,
      holePos: f.holes.map((h) => h.pos_mm / 1000), holeRadius: f.holes.map((h) => h.dia_mm / 2 / 1000), chimney: f.holes.map((h) => h.chimney_mm / 1000),
      windowLength: X.window_length_mm / 1000, windowWidth: X.window_width_mm / 1000, windowWall: X.window_wall_mm / 1000, windowScale: X.window_scale },
      settings: { tempC: f.air.temp_c, dispersion: f.air.dispersion, footLoss: X.foot_loss, radiation: X.radiation, jetRatio: X.jet_ratio,
        jetReflection: X.jet_reflection, jetGain: X.jet_gain, noiseGain: X.noise_gain, jetOffset: X.jet_offset, jetStrouhal: X.jet_strouhal,
        jetLpOrder: X.jet_lowpass_order, maxPressurePa: X.max_pressure_pa, jetDelayRise: X.jet_delay_rise, jetCutoffHz: X.jet_cutoff_hz, wallLoss: 0 },
      wall: { scale: f.air.wall_loss, releaseOnly: f.air.wall_loss_mode === 'release_only' }, rawGain: f.output.target_peak / f.output.raw_peak };
  }
  if (f.engine.model === 'vw.reed/1') {
    const r = prof[0][1] / 2, area = Math.PI * r * r, lip = f.controls.lip;
    const toModel = (s) => ({ x: 'xx', h: 'xo', o: 'oo' })[s[0]] + s.slice(1, 8) + s[8];
    return { model: 'reed', p: {
      reedLength: f.bore.reed_section_mm, reedVolume: X.cavity_cm3 * 1000 / area, length: L - f.bore.reed_section_mm,
      holePos: f.holes.map((h) => h.pos_mm), holeDia: f.holes.map((h) => h.dia_mm), holeShift: f.holes.map((h) => h.shift_mm || 0),
      lipDepths: lip.depths_cents, lipFreqScale: lip.freq_scale_by_natural_fingering,
      lipFork: Object.fromEntries(Object.entries(lip.freq_scale_by_pattern).map(([k, v]) => [toModel(k), v])), rawPeak: f.output.raw_peak },
      reed: { opening: X.opening_mm / 1000, stiffness: X.stiffness_pa_per_m, freqHz: X.resonance_hz, q: X.q, width: X.width_mm / 1000 },
      breath: curveFn(f.controls.breath.curve), rawGain: f.output.target_peak / f.output.raw_peak };
  }
  if (f.engine.model === 'vw.chanter/1') {
    const reedSI = { opening: X.opening_mm / 1000, stiffness: X.stiffness_pa_per_m, freqHz: X.resonance_hz, q: X.q, width: X.width_mm / 1000,
      stapleArea: X.staple_area_mm2 / 1e6, recovery: X.recovery };
    const d = { profX: prof.map((q) => q[0]), profD: prof.map((q) => q[1]), reedVolume: X.cavity_cm3, maxStep: f.bore.max_step_mm, tempC: f.air.temp_c,
      holePos: f.holes.map((h) => h.pos_mm), holeDia: f.holes.map((h) => h.dia_mm), holeWall: f.holes.map((h) => h.chimney_mm),
      fingerHoles: f.controls ? f.controls.holes.filter((m) => m.sensor).length : 0, reed: reedSI, rawPeak: f.output.raw_peak };
    if (f.output.fundamental_peak) d.h1 = f.output.fundamental_peak;
    if (f.drones && files) {
      const part = (k) => f.drones.parts.find((q) => q.key === k);
      d.drone = build(files[part('level').instrument]).d; d.drone.note = files[part('level').instrument].meta.note;
      d.petit = build(files[part('petitLevel').instrument]).d; d.petit.note = files[part('petitLevel').instrument].meta.note;
      d.droneTrim = Math.pow(10, f.drones.trim_db / 20);
    }
    if (f.controls) d.breathFn = curveFn(f.controls.breath.curve);
    return { model: 'chanter', d, rawGain: f.output.target_peak / f.output.raw_peak };
  }
  throw new Error('unknown model ' + f.engine.model);
}

if (typeof module !== 'undefined') module.exports = { SENS, ENGINE_VERSION, MODELS, curveFn, inverse, check, holeOpenness, build };
