// Willow flute (Norwegian seljefløyte, Swedish sälgflöjt / videflöjt) on the whistle engine: no finger holes; breath
// picks the harmonic and a finger over the foot (the WARBL bell sensor) switches the open series to the stopped one,
// an octave lower and odd harmonics only. Norm 2026-12-16. See docs/results/2026-12-16-willow-flute.md.
//
//   node tune/willow_flute.js sweep [json]     breath staircase, open and stopped, note heard per step
//   node tune/willow_flute.js check            each chart note at the middle of its band: the note heard, in cents
//   node tune/willow_flute.js render out.raw   the natural scale up and down, float32 raw, 96 kHz
//   WILLOW=C node tune/willow_flute.js ...    the same for the willow flute in C (default D)
const M = require('../web/whistle-model.js'), { VwWhistle } = M;
const SR = 96000;
const KEY = (process.env.WILLOW || 'D').toUpperCase();
if (!M['VW_WILLOW_' + KEY]) throw new Error('WILLOW must be D or C');
const CHART = M['VW_WILLOW_' + KEY + '_CHART'];
const DEF = Object.assign({}, M['VW_WILLOW_' + KEY], { settings: M['VW_WILLOW_' + KEY + '_SETTINGS'] });
const P = Object.assign({}, DEF, process.argv[3] && process.argv[3].startsWith('{') ? JSON.parse(process.argv[3]) : {});

function geometry(p = P) {
  const mm = (v) => v / 1000;
  return { boreRadius: mm(p.bore / 2), length: mm(p.length), holePos: [], holeRadius: [], chimney: [],
    windowLength: mm(p.window[0]), windowWidth: mm(p.window[1]), windowWall: mm(p.window[2]), windowScale: 1.0 };
}
function yin(x, fmin, fmax) {
  const tmin = Math.floor(SR / fmax), tmax = Math.ceil(SR / fmin), W = x.length - tmax - 1;
  const d = new Float64Array(tmax + 1); let run = 0, best = -1;
  for (let t = 1; t <= tmax; t++) { let s = 0; for (let i = 0; i < W; i++) { const v = x[i] - x[i + t]; s += v * v; } run += s; d[t] = s * t / (run || 1); }
  for (let t = tmin; t < tmax; t++) if (d[t] < 0.15 && d[t] < d[t + 1]) { best = t; break; }
  if (best < 0) return 0;
  const a = d[best - 1], b = d[best], c = d[best + 1], q = (a - c) / (2 * (a - 2 * b + c));
  return SR / (best + (isFinite(q) ? q : 0));
}
const NN = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const noteName = (f) => { if (!f) return '-'; const m = 69 + 12 * Math.log2(f / 440), r = Math.round(m), c = Math.round((m - r) * 100); return `${NN[((r % 12) + 12) % 12]}${Math.floor(r / 12) - 1}${c >= 0 ? '+' : ''}${c}`; };
const LEVELS = []; for (let b = 0.02; b <= 1.0001; b += 0.02) LEVELS.push(+b.toFixed(2));

function sweep(cover, p = P, levels = LEVELS) {
  const w = new VwWhistle(geometry(p), Object.assign({ sampleRate: SR }, p.settings));
  w.setFootCover(cover, true);
  return levels.map((b) => {
    const n = Math.round(0.25 * SR), buf = new Float32Array(Math.round(0.06 * SR)); let rms = 0;
    for (let i = 0; i < n; i++) { if (i % 32 === 0) w.setBreath(b); const y = w.process(); const j = i - (n - buf.length); if (j >= 0) { buf[j] = y; rms += y * y; } }
    rms = Math.sqrt(rms / buf.length);
    return { b, f: rms > 1e-9 ? yin(buf, 120, 6000) : 0, rms };
  });
}
const noteMidi = (n) => { const m = n.match(/^([A-G])([#b]?)(-?\d)$/); return 12 * (+m[3] + 1) + { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1]] + ({ "#": 1, b: -1 }[m[2]] || 0); };
// The natural scale up and down: each note 0.45 s at the middle of its band, tongued (breath off for 50 ms, the finger
// moving on or off the foot in 3 ms in the gap). Tongued because the bands are where a note starts: the model, like a
// real overtone flute, holds a harmonic well below its band on the way down (docs/results/2026-12-16-willow-flute.md).
function render(out) {
  const w = new VwWhistle(geometry(P), Object.assign({ sampleRate: SR }, P.settings));
  const up = CHART.slice(0, 17), seq = [...up, ...up.slice(0, -1).reverse()], y = [];
  let b = 0, cov = seq[0][1] === 'x' ? 1 : 0;
  w.setFootCover(cov, true);
  for (const [, foot, [lo, hi]] of seq) {
    const tb = (lo + Math.min(hi, 1.25)) / 2, tc = foot === 'x' ? 1 : 0;
    for (let i = 0, n = Math.round(0.45 * SR); i < n; i++) {
      const t = i / SR;
      if (t < 0.05) {
        b = Math.max(0, b - 1 / (0.008 * SR));
        if (t > 0.02 && cov !== tc) { cov += Math.sign(tc - cov) * Math.min(Math.abs(tc - cov), 1 / (0.003 * SR)); w.setFootCover(cov); }
      } else b = Math.min(tb, b + tb / (0.012 * SR));
      if (i % 32 === 0) w.setBreath(b);
      y.push(w.process());
    }
  }
  for (let i = 0; i < 0.3 * SR; i++) { b = Math.max(0, b - 1 / (0.03 * SR)); if (i % 32 === 0) w.setBreath(b); y.push(w.process()); }
  require('fs').writeFileSync(out, Buffer.from(new Float32Array(y).buffer));
  console.log(seq.map((s) => s[0]).join(','));
}
module.exports = { DEF, CHART, KEY, geometry, sweep, noteName, noteMidi, yin, SR, render };

if (require.main === module) {
  const cmd = process.argv[2];
  if (cmd === 'sweep') {
    const op = sweep(0), st = sweep(1);
    for (const [name, sw] of [['open', op], ['stopped', st]])
      console.log(name.padEnd(8), sw.map((r) => `${r.b}:${noteName(r.f)}`).join(' '));
  } else if (cmd === 'check') {
    // Each note on its own: a fresh flute, the breath rising to the middle of the note's band, as a player does.
    let worst = 0;
    for (const [note, foot, [lo, hi]] of CHART) {
      const b = (lo + Math.min(hi, 1.25)) / 2, [r] = sweep(foot === 'x' ? 1 : 0, P, [b]);
      const m = noteMidi(note), heard = r.f ? 69 + 12 * Math.log2(r.f / 440) : NaN, c = Math.round((heard - m) * 100);
      console.log(`${note.padEnd(4)} ${foot} b ${b.toFixed(3)}  heard ${noteName(r.f).padEnd(8)} ${String(c).padStart(5)} cents  rms ${r.rms.toFixed(1)}`);
      if (Number.isFinite(c)) worst = Math.max(worst, Math.abs(c)); else worst = Infinity;
    }
    console.log('worst', worst, 'cents from the chart name');
  } else if (cmd === 'render') render(process.argv[3]);
}
