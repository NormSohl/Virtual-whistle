// Silence check: does the play page's engine make sound when nobody is blowing?
//
// Runs the page's own audio code offline in node: the model files exactly as web/build.py inlines them, and the
// AudioWorklet processor (the PROC source) taken straight out of web/play.template.html. A simulated WARBL drives
// it: sensor readings (nine 10-bit hole values, 14-bit pressure) turned into holes and breath with the page's own
// decoding (web/warbl-stream.js coverage() and pressurePa(), the page's breath gain and hole order). No MIDI, no
// USB, no browser: the only thing between the simulated sensors and the measured samples is the engine.
//
//   node web/silence-check.js [outDir] [--inst key,key] [--wav] [--no-gate] [--demo] [--fingers [--still-breath]] [--offsets 4,8,..] [--gate G | --hyst CLOSE,OPEN]
//
// Prints a table and writes outDir/silence-check.json (default /tmp/silence-check). --wav also writes each
// scenario's output as 32-bit float WAV (as the speakers get it, before the room reverb) and a +60 dB copy to
// hear the floor.
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const WEB = __dirname;
const args = process.argv.slice(2);
const outDir = args[0] && !args[0].startsWith('--') ? args[0] : '/tmp/silence-check';
const flag = (k) => args.includes(k);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
fs.mkdirSync(outDir, { recursive: true });

// ---------------------------------------------------------------- the page's engine, as the browser loads it
const modelSrc = ['whistle-model.js', 'reed-model.js', 'chanter-model.js', 'pitch-tracker.js']
  .map((f) => fs.readFileSync(path.join(WEB, f), 'utf8')).join('\n');
const template = fs.readFileSync(path.join(WEB, 'play.template.html'), 'utf8');
const m = template.match(/const PROC = `([\s\S]*?)`;/);
if (!m) throw new Error('PROC (the AudioWorklet source) not found in play.template.html');
const PROC = m[1];
const WS = require('./warbl-stream.js');

const SR = 48000, BLOCK = 128;
// --no-gate: the page as it was before the breath gate (WS.gatePa), to hear the problem.
const GATE = !flag('--no-gate');
// --gate G: try another gate pressure for every instrument (0 below G, eased G..2G, as WS.gatePa); default the
// page's: WS.GATE_REED_PA for the reeds, WS.GATE_PA for the whistles.
// --hyst CLOSE,OPEN: a gate with hysteresis instead (opens above OPEN, closes below CLOSE, eased CLOSE..OPEN while
// open), tried on 2026-12-10 and left out: it steps from 0 to OPEN Pa as it opens, a click on a slow swell.
const easeGate = (G) => (pa) => (!(pa > G) ? 0 : pa >= 2 * G ? pa : pa * ((pa - G) / G) ** 2 * (3 - 2 * (pa - G) / G));
function hystGate(CL, OP) {
  let open = false;
  return (pa) => {
    if (!(pa > 0)) { open = false; return 0; }
    if (!open && pa > OP) open = true; else if (open && pa < CL) open = false;
    if (!open) return 0;
    if (pa >= OP) return pa;
    const u = (pa - CL) / (OP - CL);
    return pa * u * u * (3 - 2 * u);
  };
}
const newGate = () => (opt('--hyst') ? hystGate(...opt('--hyst').split(',').map(Number)) : opt('--gate') ? easeGate(+opt('--gate'))
  : (pa, I) => WS.gatePa(pa, I.reed ? WS.GATE_REED_PA : WS.GATE_PA));   // the page's breathGatePa()
let gate = newGate();                     // a fresh one for every run, as a fresh page

function makeEngine(inst) {
  let Proc = null;
  const ctx = {
    sampleRate: SR, currentFrame: 0, console,
    AudioWorkletProcessor: class { constructor() { this.port = { postMessage() {}, onmessage: null }; } },
    registerProcessor: (name, cls) => { Proc = cls; },
    module: undefined,
  };
  vm.createContext(ctx);
  // Same text as the worklet module the page builds (modelSrc + '\n' + PROC), plus one line to reach the tables.
  vm.runInContext(modelSrc + '\n' + PROC + '\nthis.__I = VW_INSTRUMENTS;', ctx, { filename: 'worklet.js' });
  const p = new Proc();
  p.port.onmessage({ data: { wall: 'release', inst } });   // as sendWall() (wallMode = 'release')
  return { p, ctx, I: ctx.__I };
}

// ---------------------------------------------------------------- the simulated WARBL
// Calibration as STREAM_INFO would report it. Holes: baseline ~60, covered ~820 (10-bit). Pressure: ambient 1800.
const INFO = { baseline: Array(9).fill(60), covered: Array(9).fill(820), ambient: 1800 };
INFO.span = INFO.covered.map((c, i) => Math.max(1, c - INFO.baseline[i]));
const PA_COUNTS = 2.184;            // counts per Pa (both sensor types)
const BREATH_GAIN = 0.75;            // BREATH_GAIN_TUNED / effort (effort 1)
const WHISTLE_BITS = [7, 6, 5, 4, 3, 2, 1];
let seed = 1;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const gauss = () => { let u = 0; while (u === 0) u = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rnd()); };

// One sensor frame: covered[0..6] page holes L1..R4 (1 covered), thumb, bell, pressure in Pa above ambient,
// with sensor noise (hole counts, pressure counts) and an ambient offset (counts) when asked.
function frame(st) {
  const holes = Array(9).fill(0);
  const hole = (bit, cov) => {
    // 0 open, 1 covered (reads past the threshold), in between a half-hole
    const lo = INFO.baseline[bit] + 4, hi = INFO.covered[bit] + 40, base = lo + cov * (hi - lo);
    holes[bit] = Math.round(base + st.holeNoise * gauss());
  };
  WHISTLE_BITS.forEach((bit, i) => hole(bit, st.covered[i]));
  hole(8, st.thumb); hole(0, st.bell);
  const p = INFO.ambient + st.offset + st.pa * PA_COUNTS + st.pNoise * gauss();
  return { holes, pressure: Math.max(0, Math.min(16383, Math.round(p))) };
}

// The page's onStreamMessage + message(), minus the DOM: sensor frame -> what the engine is sent.
function pageMessage(f, I, st) {
  const holes = WHISTLE_BITS.map((bit) => WS.coverage(INFO, f.holes[bit], bit));
  const thumb = WS.coverage(INFO, f.holes[8], 8), bell = WS.coverage(INFO, f.holes[0], 0);
  const raw = Math.max(0, WS.pressurePa(INFO, f.pressure));
  const pa = (GATE ? gate(raw, I) : raw) * BREATH_GAIN;
  const breath = Math.min(1.25, pa / 1500);
  let open;
  if (I.reed) {                                         // dudukOpen()
    const u = 1 - thumb, o = new Array(10);
    if (I.thumbLinear) { o[0] = 0; o[1] = Math.max(0, Math.min(1, u)); }
    else { o[0] = Math.max(0, Math.min(1, (u - 0.75) / 0.25)); o[1] = Math.max(0, Math.min(1, u / 0.5)); }
    for (let i = 0; i < 7; i++) o[2 + i] = 1 - holes[i];
    o[9] = I.bell !== false ? 1 - bell : 0;
    open = o;
  } else open = holes.map((h) => 1 - h);
  return { holes: open, breath, lip: 0, drone: st.drone };
}

// ---------------------------------------------------------------- measurement
const db = (x) => (x > 0 ? 20 * Math.log10(x) : -Infinity);
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = -2 * Math.PI / len, wr = Math.cos(a), wi = Math.sin(a);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ur = re[i + k], ui = im[i + k], vr = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci, vi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
        re[i + k] = ur + vr; im[i + k] = ui + vi; re[i + k + len / 2] = ur - vr; im[i + k + len / 2] = ui - vi;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
}
// Peak frequencies of the window (Hann, averaged 8192-point frames), dB re full scale sine.
function spectrumPeaks(x, k = 3) {
  const N = 8192; if (x.length < N) return [];
  const acc = new Float64Array(N / 2), w = Float64Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N));
  let frames = 0;
  for (let o = 0; o + N <= x.length; o += N / 2, frames++) {
    const re = new Float64Array(N), im = new Float64Array(N);
    for (let i = 0; i < N; i++) re[i] = x[o + i] * w[i];
    fft(re, im);
    for (let i = 0; i < N / 2; i++) acc[i] += re[i] * re[i] + im[i] * im[i];
  }
  const mag = Array.from(acc, (v) => Math.sqrt(v / frames) / (N / 4));   // full-scale sine -> 1
  const peaks = [];
  for (let i = 2; i < N / 2 - 1; i++) if (mag[i] > mag[i - 1] && mag[i] >= mag[i + 1]) peaks.push([i * SR / N, mag[i]]);
  peaks.sort((a, b) => b[1] - a[1]);
  return peaks.slice(0, k).map(([f, a]) => ({ hz: Math.round(f), db: Math.round(db(a) * 10) / 10 }));
}
function measure(x) {
  let peak = 0, s2 = 0, s = 0, nan = 0, sub = 0;
  for (const v of x) {
    if (!Number.isFinite(v)) { nan++; continue; }
    const a = Math.abs(v); if (a > peak) peak = a;
    s2 += v * v; s += v;
    if (a > 0 && a < 1.1754944e-38) sub++;
  }
  const n = x.length, rms = Math.sqrt(s2 / n);
  return { peakDb: db(peak), rmsDb: db(rms), dc: s / n, nan, subnormal: sub, zero: peak === 0, peaks: rms > 0 ? spectrumPeaks(x) : [] };
}

// ---------------------------------------------------------------- scenarios
// segs: [seconds, state] played in order; the measured window is the last `measure` seconds.
const ALL_COVERED = [1, 1, 1, 1, 1, 1, 1];
const base = (o) => Object.assign({ covered: ALL_COVERED, thumb: 1, bell: 1, pa: 0, offset: 0, pNoise: 0, holeNoise: 0, drone: null }, o);
const JITTER = { pNoise: 1.0, holeNoise: 2.0 };   // ~0.5 Pa and ~0.3 % of a hole's span, about what a still WARBL reads
function scenarios(I, drone) {
  const blow = I.reed ? 500 : 250;                    // Pa at the WARBL for a mid-register note
  const fingerings = [ALL_COVERED, [1, 1, 1, 0, 0, 0, 1], [1, 0, 0, 0, 0, 0, 1], [0, 0, 0, 0, 0, 0, 0]];
  const cycle = []; for (let r = 0; r < 3; r++) for (const c of fingerings) cycle.push([0.25, base({ covered: c, drone })]);
  return [
    ['no breath, sensors perfectly still', [[3, base({ drone })]], 2],
    ['no breath, normal sensor jitter', [[3, base(Object.assign({ drone }, JITTER))]], 2],
    ['pressure jitter only (holes still)', [[3, base({ drone, pNoise: JITTER.pNoise })]], 2],
    ['hole jitter only (pressure still)', [[3, base({ drone, holeNoise: JITTER.holeNoise })]], 2],
    ['ambient off by 2 Pa, sensors still', [[3, base({ drone, offset: 5 })]], 2],
    ['ambient off by 2 Pa (5 counts)', [[3, base(Object.assign({ drone, offset: 5 }, JITTER))]], 2],
    ['ambient off by 5 Pa (11 counts)', [[3, base(Object.assign({ drone, offset: 11 }, JITTER))]], 2],
    ['fingers moving, no breath', cycle, 2],
    ['after a note (1 s blown, then 3 s still)', [[1, base(Object.assign({ drone, pa: blow }, JITTER))], [3, base(Object.assign({ drone }, JITTER))]], 1.5],
  ];
}

function run(inst, drone, segs, measureS) {
  const { p, I: ALL } = makeEngine(inst), I = ALL[inst];   // this instrument's entry (reeds: dudukOpen() holes)
  gate = newGate();
  const total = segs.reduce((a, [s]) => a + s, 0), n = Math.ceil(total * SR / BLOCK) * BLOCK;
  const y = new Float32Array(n), L = new Float32Array(BLOCK), R = new Float32Array(BLOCK);
  let si = 0, segEnd = segs[0][0], nextFrame = 0;
  // A segment's state is fixed, or a function of the time since the segment began (moving fingers).
  const stateAt = (tf) => { const S = segs[si][1]; return typeof S === 'function' ? S(tf - (segEnd - segs[si][0])) : S; };
  for (let b = 0; b < n; b += BLOCK) {
    const t = b / SR;
    while (t >= segEnd && si < segs.length - 1) { si++; segEnd += segs[si][0]; }
    // WARBL frames every 2 ms; the page sends each one to the engine; the newest before a block is what it uses.
    let msg = null;
    while (nextFrame <= t + BLOCK / SR) { const st = stateAt(nextFrame); msg = pageMessage(frame(st), I, st); nextFrame += 0.002; }
    if (msg) p.port.onmessage({ data: msg });
    p.process([], [[L, R]]);
    y.set(L, b);
  }
  return measureS ? y.subarray(n - Math.round(measureS * SR)) : y;
}

// 16-bit PCM, plays anywhere (iPad Files, browsers).
function wav16(file, x, gain = 1) {
  const n = x.length, buf = Buffer.alloc(44 + 2 * n);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + 2 * n, 4); buf.write('WAVE', 8); buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(SR, 24);
  buf.writeUInt32LE(SR * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(2 * n, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(32767 * Math.max(-1, Math.min(1, x[i] * gain))), 44 + 2 * i);
  fs.writeFileSync(file, buf);
}
function wav(file, x, gain = 1) {
  const n = x.length, buf = Buffer.alloc(44 + 4 * n);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + 4 * n, 4); buf.write('WAVE', 8); buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(3, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(SR, 24);
  buf.writeUInt32LE(SR * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(32, 34); buf.write('data', 36); buf.writeUInt32LE(4 * n, 40);
  for (let i = 0; i < n; i++) buf.writeFloatLE(Math.max(-1, Math.min(1, x[i] * gain)), 44 + 4 * i);
  fs.writeFileSync(file, buf);
}

// ---------------------------------------------------------------- main
const { I: INSTS } = makeEngine('generationD');
// --demo: listening clips. 2 s resting, a 1.5 s note, 5 s resting (still WARBL, normal jitter), as the speakers
// get it; plus the rest alone 30 dB up. Default drones as the page sets them.
if (flag('--demo')) {
  for (const inst of (opt('--inst') || 'duduk,cornemuseGStaple,generationD').split(',')) {
    const I = INSTS[inst];
    const drone = I.droneParts ? { on: true, level: 0.5, petitLevel: 0.5 } : I.drones ? { on: true, level: 0.6, note: I.droneDefault } : null;
    const rest = base(Object.assign({ drone }, JITTER)), note = base(Object.assign({ drone, pa: I.reed ? 500 : 250, covered: [1, 1, 1, 0, 0, 0, 1] }, JITTER));
    const y = run(inst, drone, [[2, rest], [1.5, note], [5, rest]], 0);
    const tag = GATE ? 'with-gate' : 'as-live';
    wav16(path.join(outDir, `${inst}-${tag}.wav`), y);
    wav16(path.join(outDir, `${inst}-${tag}-rest-plus30dB.wav`), y.subarray(Math.round(5.5 * SR)), Math.pow(10, 30 / 20));
    const r = measure(y.subarray(Math.round(5.5 * SR))), nt = measure(y.subarray(Math.round(2.5 * SR), Math.round(3.4 * SR)));
    console.log(`${inst} ${tag}: note rms ${nt.rmsDb.toFixed(1)} dBFS; rest ${r.zero ? 'digital silence' : 'rms ' + r.rmsDb.toFixed(1) + ' dBFS, peak ' + r.peakDb.toFixed(1)}`);
  }
  process.exit(0);
}
// --ramp: breath swells from rest to PEAK Pa and back (still WARBL, normal jitter), per fingering, dam on and off.
// Reports the output peak, any sample past full scale, and pops: 2 ms windows whose level jumps more than 9 dB
// above the window before while the breath only rose a little (a smooth swell rises well under 1 dB per 2 ms).
if (flag('--ramp')) {
  const PEAK = +(opt('--peak') || 1200), UP = +(opt('--up') || 2);
  const F = [[1, 1, 1, 1, 1, 1, 1], [1, 1, 1, 0, 0, 0, 1], [1, 0, 0, 0, 0, 0, 1]];
  for (const inst of (opt('--inst') || 'duduk').split(',')) {
    const I = INSTS[inst];
    for (const [dName, drone] of [['dam off', null], ['dam on', I.drones ? { on: true, level: 0.6, note: I.droneDefault } : null]]) {
      if (dName === 'dam on' && !drone) continue;
      for (const c of F) {
        const st = (pa) => base(Object.assign({ drone, covered: c, pa }, JITTER));
        const y = run(inst, drone, [[0.3, st(0)], [UP, (t) => st(PEAK * t / UP)], [0.5, st(PEAK)], [UP, (t) => st(PEAK * (1 - t / UP))], [0.3, st(0)]], 0);
        const W = Math.round(0.002 * SR), lv = [];
        for (let i = 0; i + W <= y.length; i += W) { let s = 0; for (let j = i; j < i + W; j++) s += y[j] * y[j]; lv.push(Math.sqrt(s / W)); }
        const pops = [];
        for (let k = 2; k < lv.length; k++) {
          const a = Math.max(lv[k - 1], lv[k - 2]);
          if (lv[k] > 1e-3 && (a < 1e-6 || 20 * Math.log10(lv[k] / a) > 9)) pops.push(k * W / SR);
        }
        let over = 0, pk = 0; for (const v of y) { const a = Math.abs(v); if (a > pk) pk = a; if (a > 1) over++; }
        const tag = `${inst}-${dName.replace(' ', '')}-${c.join('')}`;
        if (flag('--wav')) wav16(path.join(outDir, `ramp-${tag}.wav`), y);
        // breath (Pa) at each pop: rising 0.3..0.3+UP, falling after the hold
        const paAt = (t) => (t < 0.3 ? 0 : t < 0.3 + UP ? PEAK * (t - 0.3) / UP : t < 0.8 + UP ? PEAK : t < 0.8 + 2 * UP ? PEAK * (1 - (t - 0.8 - UP) / UP) : 0);
        console.log(`${tag} | peak ${db(pk).toFixed(1)} dBFS${over ? `, ${over} samples past full scale` : ''} | pops ${pops.length}` +
          (pops.length ? ': ' + pops.slice(0, 8).map((t) => `${t.toFixed(3)} s (${Math.round(paAt(t))} Pa)`).join(', ') : ''));
      }
    }
  }
  process.exit(0);
}
// --levels: steady notes at a range of WARBL pressures, per instrument: output rms (after the page's gain and soft
// limit, before the room) and the strongest frequency, to compare loudness across instruments and registers.
if (flag('--levels')) {
  const pas = (opt('--pas') || '50,100,150,200,300,400,600,800,1000').split(',').map(Number);
  for (const inst of (opt('--inst') || 'generationD,duduk,cornemuseGStaple').split(',')) {
    const row = [];
    for (const pa of pas) {
      const y = run(inst, null, [[1.2, base({ covered: [1, 1, 1, 0, 0, 0, 1], pa })]], 0.8);
      const r = measure(y);
      row.push(`${pa} Pa ${r.zero ? '-' : r.rmsDb.toFixed(1) + ' dB ' + (r.peaks[0] ? r.peaks[0].hz + ' Hz' : '')}`);
    }
    console.log(inst + ': ' + row.join(' | '));
  }
  process.exit(0);
}
// --fingers: breath at rest the whole time (still WARBL, normal jitter, or --still-breath for a perfectly still
// pressure sensor), fingers moving in six sections. Writes the clip and its +30 dB copy, and per section the level,
// the strongest spectrum peaks, and the pitch the same fingering plays when blown, to hear whether the rest noise
// follows the fingering.
// --offsets a,b,..: resting WARBL whose ambient reading is off by that many Pa, with normal jitter (rest level), then
// a slow swell (0 to 100 Pa over 1 s, under the softest reed note) and a quick attack (500 Pa within 20 ms):
// the swell's level and peak, and the attack's time to reach -30 dBFS, so a gate change shows its cost.
if (opt('--offsets')) {
  for (const inst of (opt('--inst') || 'duduk,cornemuseGStaple').split(',')) {
    const I = INSTS[inst], line = [];
    for (const paOff of opt('--offsets').split(',').map(Number)) {
      const r = measure(run(inst, null, [[3, base(Object.assign({ offset: Math.round(paOff * PA_COUNTS) }, JITTER))]], 2));
      line.push(`${paOff} Pa ${r.zero ? 'silent' : r.rmsDb.toFixed(0)}`);
    }
    const sw = measure(run(inst, null, [[0.5, base(JITTER)], [1, (t) => base(Object.assign({ pa: 100 * t }, JITTER))]], 1));
    const blow = I.reed ? 500 : 250;
    const at = run(inst, null, [[0.5, base(JITTER)], [0.5, (t) => base(Object.assign({ pa: blow * Math.min(1, t / 0.02) }, JITTER))]], 0);
    let k = Math.round(0.5 * SR); while (k < at.length && Math.abs(at[k]) < 0.0316) k++;
    if (flag('--attack-env')) { const W = 192, L = []; for (let i = Math.round(0.5 * SR); i < Math.round(0.62 * SR); i += W) { let q = 0; for (let j = i; j < i + W; j++) q += at[j] * at[j]; L.push(db(Math.sqrt(q / W)).toFixed(0)); } console.log(inst, 'attack, 4 ms levels:', L.join(' ')); }
    let k2 = Math.round(0.5 * SR); while (k2 < at.length && Math.abs(at[k2]) < 0.1) k2++;
    console.log(inst, '|', line.join(', '), `| swell to 100 Pa: ${sw.zero ? 'silent' : 'rms ' + sw.rmsDb.toFixed(0) + ', peak ' + sw.peakDb.toFixed(0)}`,
      `| attack reaches -30 dBFS after ${((k / SR - 0.5) * 1000).toFixed(1)} ms, -20 dBFS after ${((k2 / SR - 0.5) * 1000).toFixed(1)} ms`);
  }
  process.exit(0);
}
if (flag('--fingers')) {
  const C = ALL_COVERED, F = [[1, 1, 1, 1, 1, 1, 1], [1, 1, 1, 1, 0, 0, 1], [1, 1, 1, 0, 0, 0, 1], [1, 0, 0, 0, 0, 0, 1]];
  const smooth = (u) => { u = Math.max(0, Math.min(1, u)); return u * u * (3 - 2 * u); };
  const still = flag('--still-breath');
  const out = [];
  for (const inst of (opt('--inst') || 'duduk,cornemuseGStaple,generationD').split(',')) {
    const I = INSTS[inst];
    const drone = I.droneParts ? { on: true, level: 0.5, petitLevel: 0.5 } : I.drones ? { on: true, level: 0.6, note: I.droneDefault } : null;
    const J = still ? { pNoise: 0, holeNoise: JITTER.holeNoise } : JITTER;
    const st = (o) => base(Object.assign({ drone }, J, o));
    let rs = 7;   // its own random fingers, so the clip is the same every run
    const r2 = () => { rs = (rs * 1103515245 + 12345) >>> 0; return rs / 4294967296; };
    const randomF = Array.from({ length: 40 }, () => Array.from({ length: 7 }, () => (r2() < 0.5 ? 1 : 0)));
    const sections = [
      ['all covered, still', 2, () => st({})],
      ...F.map((c, k) => [`held fingering ${k + 1} (${c.join('')})`, 1, () => st({ covered: c })]),
      ['slow slide: holes open one by one, through half-holes', 3.5,
        (t) => st({ covered: C.map((_, i) => 1 - smooth((t / 3.5) * 7 - (6 - i))) })],
      ['half-hole on the third hole, wobbling 30-70 %', 2,
        (t) => st({ covered: [1, 1, 0.5 + 0.2 * Math.sin(2 * Math.PI * 3 * t), 0, 0, 0, 1] })],
      ['fast trill on the fourth hole, 8 per second', 2,
        (t) => st({ covered: [1, 1, 1, Math.floor(t * 16) % 2, 0, 0, 1] })],
      ['fast random fingers, a new one every 50 ms', 2, (t) => st({ covered: randomF[Math.min(39, Math.floor(t / 0.05))] })],
      ['all covered again, still', 1.5, () => st({})],
    ];
    const y = run(inst, drone, sections.map(([, s, f]) => [s, f]), 0);
    const tag = (GATE ? 'with-gate' : 'as-live') + (still ? '-still-breath' : '');
    wav16(path.join(outDir, `${inst}-fingers-${tag}.wav`), y);
    if (!GATE) wav16(path.join(outDir, `${inst}-fingers-${tag}-plus30dB.wav`), y, Math.pow(10, 30 / 20));
    let t0 = 0;
    for (const [name, secs] of sections) {
      const a = Math.round((t0 + 0.1) * SR), b = Math.round((t0 + secs) * SR);
      const r = measure(y.subarray(a, b));
      let played = null;
      const held = name.match(/\((\d{7})\)/);
      if (held && !still) {      // the pitch this fingering plays when blown
        const c = held[1].split('').map(Number);
        const z = run(inst, drone, [[1.5, base({ drone, covered: c, pa: I.reed ? 500 : 250 })]], 1);
        played = spectrumPeaks(z, 1)[0];
      }
      const row = { inst, tag, section: name, start: t0, zero: r.zero, rmsDb: r.rmsDb, peakDb: r.peakDb, nan: r.nan, subnormal: r.subnormal, peaks: r.peaks, played };
      out.push(row);
      console.log([inst, tag, `${t0.toFixed(1)} s`, name,
        r.zero ? 'digital silence' : `rms ${r.rmsDb.toFixed(1)} dBFS, peak ${r.peakDb.toFixed(1)}`,
        r.peaks.map((q) => q.hz + ' Hz ' + q.db).join(', '), played ? `blown: ${played.hz} Hz` : '',
        r.nan ? `NaN ${r.nan}` : '', r.subnormal ? `subnormal ${r.subnormal}` : ''].filter(Boolean).join(' | '));
      t0 += secs;
    }
  }
  fs.writeFileSync(path.join(outDir, `fingers-${GATE ? 'with-gate' : 'as-live'}${still ? '-still-breath' : ''}.json`), JSON.stringify(out, null, 1));
  process.exit(0);
}
const only = opt('--inst');
const keys = only ? only.split(',') : Object.keys(INSTS);
const results = [];
for (const inst of keys) {
  const I = INSTS[inst];
  const drones = [['none', null]];
  if (I.droneParts) drones.splice(0, 1, ['both drones 0.5', { on: true, level: 0.5, petitLevel: 0.5 }], ['grand muted', { on: true, level: 0, petitLevel: 0.5 }], ['both muted', null]);
  else if (I.drones) drones.splice(0, 1, ['dam on A3', { on: true, level: 0.6, note: I.droneDefault }], ['dam off', null]);
  for (const [dName, drone] of drones) {
    for (const [sName, segs, mS] of scenarios(I, drone)) {
      const y = run(inst, drone, segs, mS);
      const r = Object.assign({ inst, drones: dName, scenario: sName }, measure(y));
      results.push(r);
      const pk = r.peaks.map((q) => q.hz + ' Hz ' + q.db).join(', ');
      console.log([inst, dName, sName, r.zero ? 'digital silence' : `peak ${r.peakDb.toFixed(1)} dBFS, rms ${r.rmsDb.toFixed(1)} dBFS`,
        r.nan ? `NaN ${r.nan}` : '', r.subnormal ? `subnormal ${r.subnormal}` : '', pk].filter(Boolean).join(' | '));
      if (flag('--wav')) {
        const f = `${inst}_${dName}_${sName}`.replace(/[^A-Za-z0-9]+/g, '-').replace(/-+$/, '');
        wav(path.join(outDir, f + '.wav'), y);
        wav(path.join(outDir, f + '_plus60dB.wav'), y, 1000);
      }
    }
  }
}
fs.writeFileSync(path.join(outDir, 'silence-check.json'), JSON.stringify(results, null, 1));
console.log(`\nwrote ${path.join(outDir, 'silence-check.json')}`);
