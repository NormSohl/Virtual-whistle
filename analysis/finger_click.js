// Finger-glide click test (2026-12-02): hold a note, move one hole to its new state at once, and compare the
// burst above 10 kHz (re the note, power-averaged over 4 start phases) for the old 15 ms glide and the page's
// rule; TAILF/TAILMS/FULLMS env override the rule. usage: node analysis/finger_click.js whistle|cornemuse
const fs_ = require('fs'); const R = require('path').resolve(__dirname, '../web') + '/';
require('vm').runInThisContext(fs_.readFileSync(R + 'whistle-model.js', 'utf8') + fs_.readFileSync(R + 'reed-model.js', 'utf8') + fs_.readFileSync(R + 'chanter-model.js', 'utf8') +
 '\nObject.assign(globalThis,{VwWhistle,VwBiquad,vwGenerationD,vwFingerStep,vwFingerSteps,VwCornemuse,VW_CORNEMUSE_C,VwDuduk:typeof VwDuduk!=="undefined"?VwDuduk:null});');
const SR = 96000;
const TAILF = Number(process.env.TAILF || 0.15), TAILMS = Number(process.env.TAILMS || 4), FULLMS = Number(process.env.FULLMS || 2);
function step(c, t) { const s0 = 1 / (FULLMS * 1e-3 * SR), s1 = TAILF / (TAILMS * 1e-3 * SR);
  if (t > c) { let n = c + (c < TAILF ? s1 : s0); if (c < TAILF && n > TAILF) n = TAILF; return Math.min(t, n); }
  let n = c - (c > TAILF ? s0 : s1); if (c > TAILF && n < TAILF) n = TAILF; return Math.max(t, n); }
function hpf(y) { let o = Array.from(y); for (const q of [0.5412, 1.3066]) { const f = new VwBiquad(), wc = 2 * SR * Math.tan(Math.PI * 10000 / SR); f.setAnalog(0, 0, 1, wc * wc, wc / q, 1, SR); o = o.map((v) => f.process(v)); } return o; }
const pk = (a, b, arr) => { let m = 0; for (let i = a; i < b; i++) m = Math.max(m, Math.abs(arr[i])); return m; };
function test(make, nh, from, to, h, br, rule) {
  const outs = []; for (const off of [0, 53, 117, 181]) outs.push(test1(make, nh, from, to, h, br, rule, off));
  const med = (k) => outs.map((o) => o[k]).reduce((a, b) => a + b) / outs.length;
  return [10 * Math.log10(outs.map((o) => 10 ** (o[0] / 10)).reduce((a, b) => a + b) / outs.length), med(1), outs[0][2]];
}
function test1(make, nh, from, to, h, br, rule, off) {
  const w = make(); for (let i = 0; i < nh; i++) w.setOpenness(i, from[i], true); w.setBreath(br);
  const n1 = (SR / 2 | 0) + off, n2 = 0.35 * SR | 0, y = new Float64Array(n1 + n2), steps = vwFingerSteps(SR), old = 1 / (0.015 * SR);
  for (let i = 0; i < n1; i++) y[i] = w.process();
  let c = from[h], reach = -1;
  for (let i = 0; i < n2; i++) {
    c = rule === 'new' ? step(c, to[h]) : c + Math.sign(to[h] - c) * Math.min(Math.abs(to[h] - c), old);
    if (reach < 0 && c === to[h]) reach = i / SR * 1000;
    w.setOpenness(h, c); y[n1 + i] = w.process();
  }
  const hh = hpf(y), note = pk(n1 + 0.2 * SR | 0, n1 + n2, y);
  return [20 * Math.log10(pk(n1, n1 + 0.06 * SR | 0, hh) / note), 20 * Math.log10(pk(n1 - 0.2 * SR | 0, n1, hh) / note), reach];
}
const inst = process.argv[2] || 'whistle';
const make = inst === 'whistle' ? () => new VwWhistle(vwGenerationD(), { sampleRate: SR }) : () => { const c = new VwCornemuse(SR, VW_CORNEMUSE_C); return c.m; };
const nh = inst === 'whistle' ? 6 : 9;
const breaths = inst === 'whistle' ? [0.35, 0.6, 0.9] : [0.44, 0.47, 0.52];
const only = process.env.ONLY ? process.env.ONLY.split(';').map((x) => x.split(',').map(Number)) : null;
for (const br of breaths) for (let h = 0; h < (inst === 'whistle' ? 6 : 8); h++) {
  if (only && !only.some(([b, hh]) => b === br && hh === h)) continue;
  const from = Array.from({ length: nh }, (_, i) => (i >= h ? 1 : 0)); if (inst !== 'whistle') from[8] = 1;
  const to = from.slice(); to[h] = 0;
  const r = ['old', 'new'].map((rule) => [test(make, nh, from, to, h, br, rule), test(make, nh, to, from, h, br, rule)]);
  console.log(`${inst} b${br} hole${h} close old ${r[0][0][0].toFixed(0)} new ${r[1][0][0].toFixed(0)} (closed in ${r[1][0][2].toFixed(1)} ms) | open old ${r[0][1][0].toFixed(0)} new ${r[1][1][0].toFixed(0)} | held ${r[0][0][1].toFixed(0)}`);
}
