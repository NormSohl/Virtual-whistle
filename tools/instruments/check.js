// Parity check: do the instrument files rebuild today's instruments exactly?
//   node tools/instruments/check.js . data/instruments
// Two copies of the page's models: one with the model files' own hand-written VW_INSTRUMENTS entries, one with the
// entries web/instrument-loader.js builds from the files (as the page now does). Every field the page reads must match,
// and the same control script must render bit-identical audio. tools/instruments/null-test.js runs the built page's
// own audio worklet the same way.
const fs = require('fs'), path = require('path'), vm = require('vm');
const repo = process.argv[2], dir = process.argv[3];
const engine = require('./engine.js');
const E0 = engine(repo), E1 = engine(repo, dir);
const files = Object.fromEntries(E1.VW_BUILTIN_FILES.map((f) => [f.id, f]));
let fails = 0;
const say = (ok, msg) => { if (!ok) fails++; console.log((ok ? 'ok   ' : 'FAIL ') + msg); };
// Exact equality of data (numbers compared as doubles: JSON keeps every double exactly).
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// 1. Every file passes the loader's checks at the page's lowest model rate (44.1 kHz x 2) and at 96 kHz.
for (const [id, f] of Object.entries(files)) {
  const p = [...E1.vwCheckInstrument(f, files, 88200), ...E1.vwCheckInstrument(f, files, 96000)];
  say(!p.length, `${id}: passes the loader's checks at 88.2 and 96 kHz${p.length ? ' -- ' + p.join('; ') : ''}`);
}

// 2. Same instruments, same menu order, same fields.
const tpl = fs.readFileSync(path.join(repo, 'web/play.template.html'), 'utf8');
const DUDUK_BREATH = vm.runInNewContext('(' + tpl.match(/const DUDUK_BREATH = (\{[\s\S]*?\});/)[1] + ')', { vwDudukBreath: E0.vwDudukBreath, vwDudukPageBreath: E0.vwDudukPageBreath });
const keys0 = Object.keys(E0.VW_INSTRUMENTS), keys1 = Object.keys(E1.VW_INSTRUMENTS);
say(same(keys0, keys1), `menu: ${keys1.join(', ')}`);
const FIELDS = ['name', 'holes', 'sensors', 'pipeChart', 'ownVoice', 'rawGain', 'reed', 'lip', 'bell', 'chart', 'thumbLinear', 'thumbHalf', 'drones', 'droneDefault', 'droneParts', 'droneLevel', 'droneMax'];
const grid = []; for (let i = 0; i <= 14000; i++) grid.push(i / 10000); grid.push(0.05, 0.0499999, 0.0500001, 1.25, 1.2500001, 1.3, -0.1);
for (const key of keys0) {
  const A = E0.VW_INSTRUMENTS[key], B = E1.VW_INSTRUMENTS[key];
  if (!B) { say(false, key + ': missing'); continue; }
  const bad = FIELDS.filter((k) => !same(A[k], B[k]));
  if ((A.midiNote || 86) !== (B.midiNote || 86)) bad.push('midiNote');
  if (!same(A.tracker || {}, B.tracker || {})) bad.push('tracker');
  if (A.reed) {   // the page uses VW_INSTRUMENTS[inst].breathMap || DUDUK_BREATH
    const a = A.breathMap || DUDUK_BREATH, b = B.breathMap;
    if (a.kPa !== b.kPa || !same(a.bands, b.bands)) bad.push('breathMap kPa/bands');
    const mism = grid.filter((x) => a.model(x) !== b.model(x)).length;
    if (mism) bad.push(`breath map (${mism} of ${grid.length} pad values differ)`);
    let pg = 0; for (let y = 0; y <= b.model(1.25); y += 0.001) pg = Math.max(pg, Math.abs(a.page(y) - b.page(y)));   // over the breath range
    if (pg > 1e-12) bad.push('pad band positions ' + pg.toExponential(1));
  } else {
    if (!same(A.geometry(), B.geometry())) bad.push('geometry');
    for (const mode of ['off', 'release', 'retuned']) {
      const a = E0.vwMakeVariant(mode, 96000, key), b = E1.vwMakeVariant(mode, 96000, key);
      if (!same(a.w.s, b.w.s) || a.rawGain !== b.rawGain) bad.push(mode + ' settings');
    }
  }
  say(!bad.length, `${key}: page fields identical${bad.length ? ' except ' + bad.join(', ') : A.reed ? ' (breath map exact at ' + grid.length + ' pad values)' : ''}`);
}

// 3. The files' sensor -> hole curves give the page's own mapping (dudukOpen), for an app without the page's code.
const SENS = ['T', 'L1', 'L2', 'L3', 'R1', 'R2', 'R3', 'R4', 'B'];
const curve = (pts) => (x) => { if (x <= pts[0][0]) return pts[0][1]; for (let i = 1; i < pts.length; i++) if (x <= pts[i][0]) return pts[i - 1][1] + (x - pts[i - 1][0]) / (pts[i][0] - pts[i - 1][0]) * (pts[i][1] - pts[i - 1][1]); return pts[pts.length - 1][1]; };
const holeOpenness = (f, s) => f.holes.map((h) => { const m = f.controls.holes.find((q) => q.hole === h.id); return m.fixed !== undefined ? m.fixed : curve(m.curve)(s[SENS.indexOf(m.sensor)]); });
const openSrc = tpl.match(/function dudukOpen\(\) \{[\s\S]*?\n\}/)[0];
const pageSlots = (key, t, fin, bell) => vm.runInNewContext(openSrc + '; dudukOpen()', { VW_INSTRUMENTS: E0.VW_INSTRUMENTS, inst: key, thumb: t, holes: fin, bellCov: bell, Math, Array,
  clamp01: (x) => Math.max(0, Math.min(1, x)), isReed: () => true, bellPlayed: () => E0.VW_INSTRUMENTS[key].bell !== false });
for (const [id, key] of Object.entries(E1.VW_PAGE_KEYS)) {
  const f = files[id];
  if (!E0.VW_INSTRUMENTS[key].reed) continue;
  let m = 0;
  for (let t = 0; t <= 1.0001; t += 0.05) for (let r = 0; r < 64; r++) {
    const fin = Array.from({ length: 7 }, (_, i) => ((r * 2654435761 + i * 40503) >>> 0) % 5 / 4), bell = r % 2;
    const mine = holeOpenness(f, [1 - t, ...fin.map((c) => 1 - c), 1 - bell]);
    const slots = pageSlots(key, t, fin, bell);
    const page = f.engine.model === 'vw.reed/1' ? slots : [slots[1], ...slots.slice(2, 9), ...mine.slice(8).map(() => 1)];
    for (let i = 0; i < mine.length; i++) m = Math.max(m, Math.abs(mine[i] - page[i]));
  }
  say(m < 1e-12, `${id}: sensor -> hole curves = the page's mapping (largest difference ${m.toExponential(1)})`);
}

// 3b. Folders (meta.folder, schema 0.2.1): every playable file has one the loader keeps as written, the page entry
// carries it, and the index lists the same one, so a catalogue can show the folders before any file is fetched.
const index = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'));
for (const [id, f] of Object.entries(files)) {
  if (f.meta.role === 'component') continue;
  const key = E1.VW_PAGE_KEYS[id] || id, folder = E1.vwFolder(f), ix = index.instruments.find((e) => e.id === id);
  const ok = folder.length > 0 && same(folder, f.meta.folder) && same(E1.VW_INSTRUMENTS[key].folder, folder) && ix && same(ix.folder, f.meta.folder);
  say(ok, `${id}: folder ${JSON.stringify(f.meta.folder)}${ok ? ' (file, page entry and index agree)' : ' -- missing, rejected or not the same in the page entry or index'}`);
}

// 3c. Pages (meta.page, schema 0.2.4): every playable file links to its page on sohl.com, the loader keeps it, the
// page entry carries it, and the index lists the same one.
for (const [id, f] of Object.entries(files)) {
  if (f.meta.role === 'component') continue;
  const key = E1.VW_PAGE_KEYS[id] || id, page = E1.vwPage(f), ix = index.instruments.find((e) => e.id === id);
  const ok = /^https:\/\/www\.sohl\.com\/2026\/11\/30\/playing-virtual-woodwind\/[a-z-]+\/#/.test(page || '') && page === f.meta.page
    && E1.VW_INSTRUMENTS[key].page === page && ix && ix.page === page;
  say(ok, `${id}: page ${f.meta.page}${ok ? ' (file, page entry and index agree)' : ' -- missing, rejected or not the same in the page entry or index'}`);
}

// 4. Render: hand-written entry vs file, the same control script, every sample compared (bit-identical expected).
const FS = 96000, N = Math.round(0.6 * FS);
for (const key of keys0) {
  const A = E0.vwMakeVariant('release', FS, key).w, B = E1.vwMakeVariant('release', FS, key).w;
  const I = E0.VW_INSTRUMENTS[key], reed = !!I.reed, chart = I.chart || [['', 'x1111111'], ['', 'x1111000'], ['', 'x0000000']];
  for (const w of [A, B]) if (w.setDrone) w.setDrone(I.drones ? { on: true, level: 0.6, note: 'x1111100' } : { on: true, level: 0.5, petitLevel: 0.5 });
  let peak = 0, diff = 0, nd = 0;
  for (let n = 0; n < N; n++) {
    if (n % 128 === 0) {
      const pat = chart[Math.min(chart.length - 1, Math.floor(n / N * 4) * 2)][1];
      const br = Math.min(1, n / (0.05 * FS)) * (reed ? 0.5 + 0.6 * n / N : 0.3);
      for (const w of [A, B]) {
        for (let i = 0; i < w.nh; i++) w.setOpenness(i, reed ? (i >= 2 && i <= 8 ? (pat[i - 1] === '1' ? 0 : 1) : i === 1 ? (pat[0] === 'x' ? 0 : 1) : 0) : (pat[1 + i] === '1' ? 0 : 1));
        if (w.setLip) w.setLip(n > N / 2 ? -0.5 : 0.2);
        w.setBreath(br);
      }
    }
    const a = A.process(), b = B.process();
    peak = Math.max(peak, Math.abs(a)); if (a !== b) { nd++; diff = Math.max(diff, Math.abs(a - b)); }
  }
  say(peak > 0 && nd === 0, `${key}: 0.6 s render at 96 kHz with drones, file vs hand-written: ${nd ? nd + ' samples differ, largest ' + diff.toExponential(2) : 'bit-identical'} (peak ${peak.toFixed(1)})`);
}
console.log(fails ? fails + ' failed' : 'all passed');
process.exit(fails ? 1 : 0);
