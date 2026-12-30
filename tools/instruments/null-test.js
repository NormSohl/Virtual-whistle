// Null test of the play page's own audio: two builds of web/play.html (say main, and this branch, whose instruments
// come from the bundled files) play the same performance through the page's audio worklet code (WhistleProc, run
// here with a stand-in AudioWorkletProcessor), and every output sample is compared.
//   node tools/instruments/null-test.js before/play.html after/play.html [card rates, default 48000,44100]
// Each build's own page code computes what its main thread would send (dudukOpen, droneCfg, the chart's thumb pinch)
// from its own VW_INSTRUMENTS, so the main-thread side is tested too. The pitch tracker (MIDI out) and the recorder are
// on, and their messages are compared as well.
const fs = require('fs'), vm = require('vm');
const [before, after] = process.argv.slice(2, 4);
const rates = (process.argv[4] || '48000,44100').split(',').map(Number);

function loadBuild(file, sampleRate) {
  const html = fs.readFileSync(file, 'utf8');
  const model = html.match(/<script type="text\/plain" id="modelSrc">([\s\S]*?)<\/script>/)[1];
  const proc = html.match(/const PROC = `([\s\S]*?)`;/)[1];
  const fn = (name) => html.match(new RegExp('function ' + name + '\\(\\) \\{[\\s\\S]*?\\n\\}'))[0];
  // Main thread: the model text (as the page's own script has it) plus the page's dudukOpen and droneCfg.
  const main = { Math, console };
  vm.createContext(main);
  vm.runInContext(model + '\n' + fn('dudukOpen') + '\n' + fn('droneCfg') + `
    let inst, thumb = 1, bellCov = 1, droneState = null; const holes = [0, 0, 0, 0, 0, 0, 0];
    const isReed = () => !!VW_INSTRUMENTS[inst].reed, clamp01 = (x) => Math.max(0, Math.min(1, x));
    const bellPlayed = () => isReed() && VW_INSTRUMENTS[inst].bell !== false;
    const hasDrones = () => !!(VW_INSTRUMENTS[inst].drones || VW_INSTRUMENTS[inst].droneParts);
    globalThis.page = { I: VW_INSTRUMENTS,
      set(k, t, h, b, ds) { inst = k; thumb = t; for (let i = 0; i < 7; i++) holes[i] = h[i]; bellCov = b; droneState = ds; },
      message(breath, lip) { return { holes: isReed() ? dudukOpen() : holes.map((h) => 1 - h), breath, lip, drone: droneCfg() }; } };`, main);
  // Audio thread: the worklet module exactly as the page assembles it (model text + PROC).
  let Proc = null;
  const posted = [];
  const audio = { Math, console, Float32Array, Float64Array, Int32Array, sampleRate, currentFrame: 0,
    registerProcessor: (n, C) => { Proc = C; } };
  audio.AudioWorkletProcessor = class { constructor() { this.port = { onmessage: null, postMessage: (m) => posted.push(m) }; } };
  vm.createContext(audio);
  vm.runInContext(model + '\n' + proc, audio);
  const p = new Proc();
  return { page: main.page, send: (m) => p.port.onmessage({ data: m }), process: (out) => p.process([], [[out]]), posted, audio };
}

// A performance for one instrument: notes from its chart (or natural fingerings), breath levels across the pad,
// lip bends, a breath sweep, thumb and half-hole sweeps, and the drone settings.
function performance(I, key) {
  const reed = !!I.reed, steps = [];   // each step: { blocks, cover: [thumb, 7 fingers, bell], breath, lip, drones }
  const half = I.thumbHalf ?? 0.5;
  let notes;
  if (I.chart) notes = I.chart.map(([, c]) => [c[0] === 'x' ? 1 : c[0] === 'h' ? half : 0, ...Array.from(c.slice(1), (b) => (b === '1' ? 1 : 0)), 1]);
  else if (reed) notes = Array.from({ length: 11 }, (_, n) => { const o = Array.from({ length: 10 }, (_, i) => (i >= 10 - n ? 0 : 1)); return [o[1] ? 1 : o[0] ? 0.5 : 0, ...o.slice(2, 9), o[9]]; });   // back hole closed = thumb down; top only = half
  else notes = [0, 1, 2, 3, 4, 5, 6, 7].map((n) => [1, ...Array.from({ length: 7 }, (_, i) => (i < 7 - n ? 1 : 0)), 1]);
  const levels = reed ? [0.3, 0.55, 0.8, 1.05, 1.25] : [0.12, 0.3, 0.55, 0.8, 1.1];
  const lips = I.lip ? [0, -0.6, 0.4, -1] : [0];
  const droneSets = I.drones ? [{ sel: I.droneDefault, level: 0.6 }, ...I.drones.slice(1).filter(([v]) => v !== I.droneDefault).map(([v]) => ({ sel: v, level: 1 })), { sel: 'off', level: 0.6 }, { sel: I.droneDefault, level: 0.2 }]
    : I.droneParts ? [{ level: 0.5, petitLevel: 0.5 }, { level: 1.5, petitLevel: 0 }, { level: 0, petitLevel: 1.5 }, { level: 0.25, petitLevel: 1 }, { level: 0, petitLevel: 0 }]
    : [null];
  const ds = (d) => (d ? Object.assign({ sel: 'off', level: 0, petitLevel: 0, mutes: {} }, d) : null);
  let n = 0;
  for (const d of droneSets) {
    const list = d === droneSets[0] ? notes : notes.filter((_, i) => i % 4 === n % 4);
    for (const c of list) {
      const lv = levels[n % levels.length], lp = lips[n % lips.length];
      steps.push({ blocks: 50, cover: c, breath: lv, lip: lp, drones: ds(d) });
      if (n % 3 === 2) steps.push({ blocks: 30, cover: c, breath: 0, lip: 0, drones: ds(d) });   // a breath: drones hold, then fade
      n++;
    }
    steps.push({ blocks: 400, cover: notes[0], breath: 0, lip: 0, drones: ds(d) });   // silence: drone hold and fade
  }
  const mid = notes[Math.floor(notes.length / 2)], d0 = ds(droneSets[0]);
  for (let k = 0; k <= 120; k++) steps.push({ blocks: 2, cover: mid, breath: 1.25 * Math.sin(Math.PI * k / 120), lip: 0, drones: d0 });   // breath sweep
  for (let k = 0; k <= 60; k++) steps.push({ blocks: 2, cover: [1 - k / 60, ...mid.slice(1)], breath: 0.6, lip: 0, drones: d0 });   // thumb lift
  for (let k = 0; k <= 60; k++) steps.push({ blocks: 2, cover: [mid[0], 1, 1, 1, 1, 1, 1, k / 60, 1 - k / 60], breath: 0.6, lip: (k - 30) / 30 * (I.lip ? 1 : 0), drones: d0 });   // half-holes, bell
  return steps;
}

function run(file, sampleRate, key, mode) {
  const b = loadBuild(file, sampleRate);
  b.send({ track: true }); b.send({ rec: true });
  b.send({ wall: mode, inst: key });
  const steps = performance(b.page.I[key], key);
  const out = [];
  const block = new Float32Array(128);
  let frame = 0;
  for (const s of steps) {
    const c = s.cover;
    b.page.set(key, c[0], c.slice(1, 8), c[8], s.drones);
    b.send(b.page.message(s.breath, s.lip));
    for (let k = 0; k < s.blocks; k++) {
      b.audio.currentFrame = frame;
      b.process(block); out.push(Float32Array.from(block)); frame += 128;
    }
  }
  const audio = new Float32Array(out.length * 128);
  out.forEach((x, i) => audio.set(x, i * 128));
  const msgs = b.posted.map((m) => JSON.stringify(m, (k, v) => (k === 'a' ? undefined : v instanceof Float32Array ? Array.from(v) : v)));
  return { audio, msgs, steps: steps.length };
}

let worst = 0, worstWhere = '', anyDiff = false;
const keysAfter = Object.keys(loadBuild(after, 48000).page.I);
const keysBefore = Object.keys(loadBuild(before, 48000).page.I);
// A build may add instruments (they have nothing to compare with); every instrument of the earlier build must still be there.
const gone = keysBefore.filter((k) => !keysAfter.includes(k));
if (gone.length) { console.log('instruments missing from the later build:', gone.join()); process.exit(1); }
const added = keysAfter.filter((k) => !keysBefore.includes(k));
if (added.length) console.log('new in the later build, not compared:', added.join());
const keys = keysAfter.filter((k) => keysBefore.includes(k));
for (const sr of rates) for (const key of keys) {
  const modes = loadBuild(after, sr).page.I[key].reed ? ['release'] : ['off', 'release', 'retuned'];
  for (const mode of modes) {
    const t0 = Date.now();
    const A = run(before, sr, key, mode), B = run(after, sr, key, mode);
    if (A.audio.length !== B.audio.length) { console.log(`${sr} Hz ${key} ${mode}: the two builds played different performances`); anyDiff = true; continue; }
    let nd = 0, md = 0, peak = 0;
    for (let i = 0; i < A.audio.length; i++) {
      peak = Math.max(peak, Math.abs(A.audio[i]));
      if (A.audio[i] !== B.audio[i] && !(Number.isNaN(A.audio[i]) && Number.isNaN(B.audio[i]))) { nd++; md = Math.max(md, Math.abs(A.audio[i] - B.audio[i])); }
    }
    const nan = A.audio.some(Number.isNaN);
    const mdiff = A.msgs.length !== B.msgs.length ? -1 : A.msgs.filter((m, i) => m !== B.msgs[i]).length;
    if (nd || mdiff || nan) anyDiff = true;
    if (md > worst) { worst = md; worstWhere = key + ' ' + mode + ' ' + sr; }
    console.log(`${sr} Hz  ${key.padEnd(22)} ${mode.padEnd(8)} ${(A.audio.length / sr).toFixed(1)} s, peak ${peak.toFixed(3)}: `
      + (nd ? `${nd} samples differ, largest ${md.toExponential(2)}` : 'bit-identical')
      + `; tracker/recorder messages ${mdiff === 0 ? 'identical (' + A.msgs.length + ')' : mdiff < 0 ? 'count differs' : mdiff + ' differ'}${nan ? '; NaN in output' : ''}  [${((Date.now() - t0) / 1000).toFixed(0)} s]`);
  }
}
console.log(anyDiff ? `DIFFERENCES: worst ${worst.toExponential(2)} (${worstWhere})` : 'all bit-identical: worst difference 0');
process.exit(anyDiff ? 1 : 0);
