// Parity check: does each format file rebuild today's instrument exactly?
//   node tools/instruments/check.js . data/instruments
const fs = require('fs'), path = require('path'), vm = require('vm');
const repo = process.argv[2], dir = process.argv[3];
const E = require('./engine.js')(repo);
const LD = require('../../web/instrument-loader.js');
const files = Object.fromEntries(fs.readdirSync(dir).filter((f) => f.endsWith('.json') && f !== 'index.json')
  .map((f) => { const o = JSON.parse(fs.readFileSync(path.join(dir, f))); return [o.id, o]; }));
const PAGE = { 'generation-d': 'generationD', 'generation-d-low-c': 'generationDLowC', 'duduk-a': 'duduk', 'duduk-a-extended': 'dudukX',
  'cornemuse-23-c': 'cornemuseCOctave', 'cornemuse-23-c-equal': 'cornemuseCOctaveEqual', 'cornemuse-16-g': 'cornemuseGStaple', 'cornemuse-16-g-equal': 'cornemuseGStapleEqual' };
const DATA = { duduk: E.VW_DUDUK_A, dudukX: E.VW_DUDUK_X, cornemuseCOctave: E.VW_CORNEMUSE_C_STAPLE, cornemuseCOctaveEqual: E.VW_CORNEMUSE_C_STAPLE_EQUAL,
  cornemuseGStaple: E.VW_CORNEMUSE_G_STAPLE, cornemuseGStapleEqual: E.VW_CORNEMUSE_G_STAPLE_EQUAL };
const TRIM = { cornemuseCOctave: 3.0, cornemuseCOctaveEqual: -0.9, cornemuseGStaple: 8.7, cornemuseGStapleEqual: 5.7 };
let fails = 0;
const say = (ok, msg) => { if (!ok) fails++; console.log((ok ? 'ok   ' : 'FAIL ') + msg); };
// Largest relative difference between two values of the same shape (numbers compared, keys of a taken).
function relDiff(a, b, where = '') {
  if (typeof a === 'number') { if (typeof b !== 'number') throw new Error('missing ' + where); return a === b ? 0 : Math.abs(a - b) / Math.max(Math.abs(a), Math.abs(b)); }
  if (typeof a === 'function' || a === undefined || a === null || typeof a !== 'object') return 0;
  let m = 0;
  for (const k of Object.keys(a)) if (k !== 'note' && k !== 'chart' && k !== 'breathFn' && k !== 'drone' && k !== 'petit') m = Math.max(m, relDiff(a[k], b[k], where + '.' + k));
  return m;
}

// The page's own sensor -> slot mapping (dudukOpen) and the cornemuse's slot -> model hole mapping, from the template.
const tpl = fs.readFileSync(path.join(repo, 'web/play.template.html'), 'utf8');
const src = tpl.match(/function dudukOpen\(\) \{[\s\S]*?\n\}/)[0];
function pageSlots(key, thumbCov, fingerCov, bellCov) {
  const c = { VW_INSTRUMENTS: E.VW_INSTRUMENTS, inst: key, thumb: thumbCov, holes: fingerCov, bellCov, Math, Array,
    clamp01: (x) => Math.max(0, Math.min(1, x)), isReed: () => true, bellPlayed: () => E.VW_INSTRUMENTS[key].bell !== false };
  return vm.runInNewContext(src + '; dudukOpen()', c);
}

for (const [id, f] of Object.entries(files)) {
  const probs = LD.check(f, 96000);
  say(!probs.length, `${id}: valid at 96 kHz (the page runs models at 2x a 48 kHz card)${probs.length ? ' -- ' + probs.join('; ') : ''}`);
}
console.log('88.2 kHz:', Object.entries(files).map(([id, f]) => [id, LD.check(f, 88200)]).filter(([, p]) => p.length).map(([id, p]) => id + ': ' + p.join('; ')).join(' | ') || 'all valid');

const FS = 96000, N = Math.round(0.6 * FS);
for (const [id, key] of Object.entries(PAGE)) {
  const f = files[id], b = LD.build(f, files), I = E.VW_INSTRUMENTS[key];
  // 1. engine inputs
  if (b.model === 'flue') {
    say(relDiff(I.geometry(), b.geometry) < 1e-12, `${id}: geometry matches (to rounding) ${key}.geometry()`);
    const s0 = Object.assign({}, E.VW_DEFAULT_SETTINGS); delete s0.sampleRate; delete s0.wallReleaseOnly;
    say(relDiff(s0, b.settings) === 0, `${id}: jet and air settings identical to the page defaults`);
  } else if (b.model === 'reed') {
    const d = relDiff(DATA[key], b.p);
    say(d < 1e-8, `${id}: duduk data match (largest relative difference ${d.toExponential(1)})`);
    say(relDiff(E.VW_REED_DEFAULT, b.reed) < 1e-12, `${id}: reed = VW_REED_DEFAULT (today's VwDuduk can't take other reed values)`);
  } else {
    const want = Object.assign({}, DATA[key], { reed: Object.assign({}, E.VW_DOUBLE_REED_DEFAULT, DATA[key].reed), droneTrim: Math.pow(10, TRIM[key] / 20) });
    const d = relDiff(want, b.d);
    const isG = I.midiNote === 67;
    const dd = Math.max(relDiff(isG ? E.VW_DRONE_G : E.VW_DRONE_C, b.d.drone), relDiff(isG ? E.VW_DRONE_GP : E.VW_DRONE_CP, b.d.petit));
    say(d < 1e-8 && dd < 1e-8, `${id}: chanter, reed and drone data match (largest relative difference ${Math.max(d, dd).toExponential(1)})`);
  }
  // 2. breath curve against the page's function
  if (b.model !== 'flue') {
    const fn = b.model === 'reed' ? E.vwDudukBreath : E.vwCornemuseOctBreath;
    let m = 0; for (let x = 0; x <= 1.3; x += 0.001) m = Math.max(m, Math.abs(fn(x) - LD.curveFn(f.controls.breath.curve)(x)));
    say(m < 1e-12, `${id}: breath curve = page breath map (largest difference ${m.toExponential(1)})`);
  }
  // 3. sensor mapping against the page (reed instruments; the whistle maps holes 1:1)
  if (b.model !== 'flue') {
    let m = 0;
    for (let t = 0; t <= 1.0001; t += 0.05) for (let r = 0; r < 64; r++) {
      const fin = Array.from({ length: 7 }, (_, i) => ((r * 2654435761 + i * 40503) >>> 0) % 5 / 4), bell = r % 2;
      const sensors = [1 - t, ...fin.map((c) => 1 - c), 1 - bell];
      const mine = LD.holeOpenness(f, sensors);
      const slots = pageSlots(key, t, fin, bell);
      const page = b.model === 'reed' ? slots : [slots[1], ...slots.slice(2, 9), ...mine.slice(8).map(() => 1)];
      for (let i = 0; i < mine.length; i++) m = Math.max(m, Math.abs(mine[i] - page[i]));
    }
    say(m < 1e-12, `${id}: sensor -> hole mapping = page (largest difference ${m.toExponential(1)})`);
  }
  // 4. render: the page's instrument vs the one built from the file, same control script
  let A, B;
  if (b.model === 'flue') {
    A = E.vwMakeVariant('release', FS, key).w;
    B = new E.VwWhistle(b.geometry, Object.assign({ sampleRate: FS }, b.settings)); B.setWallLoss(b.wall.scale, b.wall.releaseOnly);
  } else if (b.model === 'reed') {
    A = I.make(FS).w; B = new E.VwDuduk(FS, b.p);
    for (const w of [A, B]) w.setDrone({ on: true, level: 0.6, note: 'x1111100' });
  } else {
    A = I.make(FS).w; B = new E.VwCornemuse(FS, b.d);
    for (const w of [A, B]) w.setDrone({ on: true, level: 0.5, petitLevel: 0.5 });
  }
  const chart = f.fingerings.chart;
  let peak = 0, diff = 0;
  for (let n = 0; n < N; n++) {
    if (n % 128 === 0) {
      const k = Math.min(chart.length - 1, Math.floor(n / N * 4) * 2), pat = chart[k].pattern;
      const br = Math.min(1, n / (0.05 * FS)) * (b.model === 'flue' ? 0.3 : 0.5);
      for (const w of [A, B]) {
        if (b.model === 'flue') for (let i = 0; i < w.nh; i++) w.setOpenness(i, pat[1 + i] === 'o' ? 1 : 0);
        else {
          const cov = [...pat.slice(1, 8)].map((c) => (c === 'x' ? 1 : 0)), th = pat[0] === 'x' ? 1 : pat[0] === 'h' ? 0.5 : 0;
          const s = pageSlots(key, th, cov, 1);
          for (let i = 0; i < 10; i++) w.setOpenness(i, s[i]);
          if (w.setLip) w.setLip(n > N / 2 ? -0.5 : 0);
        }
        w.setBreath(br);
      }
    }
    const a = A.process(), c = B.process();
    peak = Math.max(peak, Math.abs(a)); diff = Math.max(diff, Math.abs(a - c));
  }
  const rel = diff / peak;
  say(peak > 0 && rel < 1e-6, `${id}: 0.6 s render, file vs page: ${diff === 0 ? 'identical' : 'largest difference ' + (20 * Math.log10(rel)).toFixed(0) + ' dB under the peak'}`);
}
console.log(fails ? fails + ' failed' : 'all passed');
process.exit(fails ? 1 : 0);
