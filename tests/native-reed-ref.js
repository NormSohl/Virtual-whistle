// Reference for the iPad app's native reed instruments (vw_engine_load): the built play page's own audio worklet
// (WhistleProc in web/play.html, with a stand-in AudioWorkletProcessor, as tools/instruments/null-test.js runs it)
// plays a performance on one instrument, and the page's own main-thread code (dudukOpen, droneCfg, vwNativeSpec)
// gives the controls and the native spec for tests/native_engine_harness.cpp.
//   node tests/native-reed-ref.js web/play.html <page key> out_dir [sampleRate]
// Writes out_dir/spec.txt (the text for vw_engine_load), out_dir/control.txt (per 128-frame block: breath, 12 hole
// openings, lip, drone on, level, petit level, dam note or -), out_dir/ref.raw (float32 mono) and out_dir/plan.json
// (where each part of the performance starts, in seconds).
const fs = require('fs'), vm = require('vm'), path = require('path');
const [file, key, outDir, srArg] = process.argv.slice(2);
const sampleRate = Number(srArg || 48000), n = 128;
const html = fs.readFileSync(file, 'utf8');
const model = html.match(/<script type="text\/plain" id="modelSrc">([\s\S]*?)<\/script>/)[1];
const proc = html.match(/const PROC = `([\s\S]*?)`;/)[1];
const fn = (name) => html.match(new RegExp('function ' + name + '\\(\\) \\{[\\s\\S]*?\\n\\}'))[0];
const main = { Math, console };
vm.createContext(main);
vm.runInContext(model + '\n' + fn('dudukOpen') + '\n' + fn('droneCfg') + `
  let inst, thumb = 1, bellCov = 1, droneState = null; const holes = [0, 0, 0, 0, 0, 0, 0];
  const isReed = () => !!VW_INSTRUMENTS[inst].reed, clamp01 = (x) => Math.max(0, Math.min(1, x));
  const bellPlayed = () => isReed() && VW_INSTRUMENTS[inst].bell !== false;
  const hasDrones = () => !!(VW_INSTRUMENTS[inst].drones || VW_INSTRUMENTS[inst].droneParts);
  globalThis.page = { I: VW_INSTRUMENTS, spec: (k) => vwNativeSpec('release', k),
    set(k, t, h, b, ds) { inst = k; thumb = t; for (let i = 0; i < 7; i++) holes[i] = h[i]; bellCov = b; droneState = ds; },
    message(breath, lip) { return { holes: dudukOpen(), breath, lip, drone: droneCfg() }; } };`, main);
let Proc = null;
const audio = { Math, console, Float32Array, Float64Array, Int32Array, sampleRate, currentFrame: 0,
  registerProcessor: (nm, C) => { Proc = C; } };
audio.AudioWorkletProcessor = class { constructor() { this.port = { onmessage: null, postMessage: () => {} }; } };
vm.createContext(audio);
vm.runInContext(model + '\n' + proc, audio);
const p = new Proc();
const send = (m) => p.port.onmessage({ data: m });

const I = main.page.I[key];
if (!I || !I.reed) throw new Error('not a reed instrument: ' + key);
const spec = main.page.spec(key);
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'spec.txt'), spec.text);

// The performance: four notes, each 0.8 s with a 0.15 s breath between (lip bends on the duduks), then the drones:
// a note 0.8 s with them on, then 1.2 s of silence (they hold 1 s, then fade), then a note with them off.
const half = I.thumbHalf ?? 0.5;
const cover = (c) => [c[0] === 'x' ? 1 : c[0] === 'h' ? half : 0, Array.from(c.slice(1), (b) => (b === '1' ? 1 : 0)), 1];
const natural = (k) => { const o = Array.from({ length: 10 }, (_, i) => (i >= 10 - k ? 0 : 1)); return [o[1] ? 1 : o[0] ? 0.5 : 0, o.slice(2, 9), o[9]]; };
const notes = I.chart ? [0, 2, 4, 6].map((i) => cover(I.chart[i][1])) : [0, 3, 5, 7].map(natural);
const steady = I.breathMap.page(I.drones ? 0.5 : 0.47);   // model breath -> the pad
const lips = I.lip ? [0, -0.5, 0, 0.4] : [0, 0, 0, 0];
const dronesOn = I.drones ? { sel: I.droneDefault, level: 0.6, petitLevel: 0, mutes: {} } : { sel: 'off', level: 0.5, petitLevel: 0.5, mutes: {} };
const dronesOff = I.drones ? { sel: 'off', level: 0.6, petitLevel: 0, mutes: {} } : { sel: 'off', level: 0, petitLevel: 0, mutes: {} };
const steps = [], plan = [];
const blocks = (s) => Math.round(s * sampleRate / n);
let t = 0;
const add = (name, s, c, breath, lip, ds) => { plan.push([name, t, s]); steps.push({ k: blocks(s), c, breath, lip, ds }); t += blocks(s) * n / sampleRate; };
notes.forEach((c, i) => { add('note' + i, 0.8, c, steady, lips[i], dronesOff); add('rest' + i, 0.15, c, 0, 0, dronesOff); });
// (notes[3]: not the dam's own note, whose sum with the dam depends on the two reeds' start phases)
add('droneNote', 0.8, notes[3], steady, 0, dronesOn);
add('droneHold', 1.2, notes[3], 0, 0, dronesOn);
add('after', 0.6, notes[2], steady, 0, dronesOff);
fs.writeFileSync(path.join(outDir, 'plan.json'), JSON.stringify(plan));

send({ wall: 'release', inst: key });
const ctl = [], out = [];
const buf = new Float32Array(n);
for (const st of steps) {
  main.page.set(key, st.c[0], st.c[1], st.c[2], st.ds);
  const m = main.page.message(st.breath, st.lip);
  for (let k = 0; k < st.k; k++) {
    send(m);
    p.process([], [[buf]]);
    audio.currentFrame += n;
    out.push(...buf);
    const h = m.holes.concat(Array(12 - m.holes.length).fill(0)), d = m.drone;
    ctl.push([m.breath, ...h, m.lip, d && d.on ? 1 : 0, d ? d.level : 0, d && d.petitLevel !== undefined ? d.petitLevel : 0, d && d.note ? d.note : '-'].join(' '));
  }
}
fs.writeFileSync(path.join(outDir, 'control.txt'), ctl.join('\n') + '\n');
fs.writeFileSync(path.join(outDir, 'ref.raw'), Buffer.from(new Float32Array(out).buffer));
