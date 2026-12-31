// Reference for the iPad app's native engine (ios/.../VWEngine): the play page's worklet loop (WhistleProc in
// web/play.template.html), run in node on an instrument file, plus the same instrument and controls written
// out for tests/native_engine_harness.cpp.
//   node tests/native-engine-ref.js data/instruments/generation-d.json out_dir [sampleRate] [block] [keys]
// keys: the notes are bent as plain MIDI keys bend them (web/midi-keys.js VwShift): none, down, none, up.
// Writes out_dir/spec.txt (engine calls), out_dir/control.txt (one line per block: breath o0..o11) and
// out_dir/ref.raw (float32 mono at sampleRate).
const fs = require('fs');
const path = require('path');
const wm = require('../web/whistle-model.js');
const loader = require('../web/instrument-loader.js');
const { VwShift } = require('../web/midi-keys.js');
const [file, outDir, srArg, blockArg, keysArg] = process.argv.slice(2);
const sr = Number(srArg || 48000), n = Number(blockArg || 128);
Object.assign(global, wm);
wm.VW_INSTRUMENTS.test = loader.vwPageEntry(JSON.parse(fs.readFileSync(file, 'utf8')));
const mode = 'release';
const spec = wm.vwNativeSpec(mode, 'test');
fs.mkdirSync(outDir, { recursive: true });
const lines = ['begin'];
for (const [k, v] of Object.entries(spec.params)) lines.push(`param ${k} ${v}`);
spec.holes.forEach((h, i) => lines.push(`hole ${i} ${h[0]} ${h[1]} ${h[2]}`));
lines.push(`commit ${spec.rawGain} ${spec.wall} ${spec.wallScale}`);
fs.writeFileSync(path.join(outDir, 'spec.txt'), lines.join('\n') + '\n');

// Controls: four notes (D, G, B, D'), each 0.8 s, with a short release between, the way a player moves.
const nh = spec.holes.length;
// A stopped foot (the willow flute): one more slot after the holes, its openness (1 - the finger's cover).
const foot = !!wm.VW_INSTRUMENTS.test.foot, slots = nh + (foot ? 1 : 0);
// A pipe: four notes of its chart, each at the middle of its breath band (patterns in hole order).
const pc = wm.VW_INSTRUMENTS.test.pipeChart;
const pick = (nm, pat) => { const c = pc.find((r) => r[0] === nm && r[1] === pat); return [c[1], (c[2][0] + c[2][1]) / 2]; };
// The willow flute: chart rows 0, 1, 4 and 9 (in D: A4 stopped, D5 open, C6 stopped, A6 open).
const notes = foot ? [0, 1, 4, 9].map((i) => [pc[i][1], (pc[i][2][0] + pc[i][2][1]) / 2])
  : pc ? [pick('D6', 'xxx'), pick('G6', 'ooo'), pick('B6', 'xxo'), pick('E7', 'xxo')]
  : [['xxxxxx', 0.10], ['xxxooo', 0.17], ['xooooo', 0.30], ['oxxxxx', 0.42]];
const ctl = [];
const blocks = (s) => Math.round(s * sr / n);
for (const [pat, b] of notes) {
  const holes = new Array(12).fill(0);
  for (let i = 0; i < slots; i++) holes[i] = pat[i] === 'o' ? 1 : 0;
  for (let k = 0; k < blocks(0.8); k++) ctl.push([b, ...holes]);
  for (let k = 0; k < blocks(0.15); k++) ctl.push([0, ...holes]);
}
// Each note with its ratio (the float the engine takes); 1 throughout without `keys`.
const per = blocks(0.8) + blocks(0.15);
const ratios = ctl.map((r, i) => (keysArg ? Math.fround([1, 2 ** (-1 / 12), 1, 2 ** (2 / 12)][Math.floor(i / per) % 4]) : 1));
fs.writeFileSync(path.join(outDir, 'control.txt'), ctl.map((r, i) => r.join(' ') + (keysArg ? ' ratio ' + ratios[i] : '')).join('\n') + '\n');

// The worklet, line for line (constructor, 'wall' message, process()).
const factor = Math.max(1, Math.round(96000 / sr));
const v = wm.vwMakeVariant(mode, sr * factor, 'test');
const w = v.w, gain = 0.0006 * v.rawGain, lift = true;
const cHoles = [0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0];
for (let i = 0; i < w.nh; i++) w.setOpenness(i, cHoles[i], true);
const setSlot = (i, o, force) => (foot && i === nh ? w.setFootCover(1 - o, force) : w.setOpenness(i, o, force));
if (foot) setSlot(nh, cHoles[nh], true);   // the engine starts the foot's slot where its hole slots start
let cBreath = 0, env = 0, lg = 0;
const kA = 1 - Math.exp(-1 / (0.010 * sr)), kR = 1 - Math.exp(-1 / (0.150 * sr)), kG = 1 - Math.exp(-1 / (0.030 * sr));
const fSteps = wm.vwFingerSteps(sr * factor), bStep = n / (0.008 * sr);
const out = new Float32Array(ctl.length * n);
let tHoles = null;
const shift = new VwShift(), kS = 1 - Math.exp(-1 / (0.003 * sr));
const source = { sv: 0, sd: 0, sample() {
  let acc = 0;
  for (let j = 0; j < factor; j++) {
    for (let i = 0; i < slots; i++) {
      if (tHoles[i] !== cHoles[i]) { cHoles[i] = wm.vwFingerStep(cHoles[i], tHoles[i], fSteps); setSlot(i, cHoles[i]); }
    }
    acc += w.process();
  }
  let y = gain * acc / factor;
  if (lift) {
    const m = y * y; env += (m > env ? kA : kR) * (m - env);
    const L = 10 * Math.log10(env + 1e-20);
    let g = L < -8 ? Math.min(9, 0.5 * (-8 - L)) : 0;
    g *= Math.min(1, Math.max(0, (L + 60) / 15));
    lg += kG * (g - lg);
    y *= Math.pow(10, lg / 20);
  }
  this.sv = Math.tanh(y);
} };
for (let b = 0; b < ctl.length; b++) {
  const tBreath = ctl[b][0];
  const db = tBreath - cBreath;
  const bs = bStep * Math.max(0.3, db > 0 ? tBreath : cBreath);
  cBreath += Math.abs(db) <= bs ? db : Math.sign(db) * bs;
  w.setBreath(cBreath);
  tHoles = ctl[b].slice(1);
  for (let k = 0; k < n; k++) {
    shift.step(source, ratios[b], kS);
    out[b * n + k] = shift.wet;
  }
}
fs.writeFileSync(path.join(outDir, 'ref.raw'), Buffer.from(out.buffer));
