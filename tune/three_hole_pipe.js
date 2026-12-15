// Three-hole pipe (galoubet / tabor pipe) on the whistle engine (web/whistle-model.js): fit, check and render.
// Prototype, 2026-12-10, not on the play page. See docs/results/2026-12-10-three-hole-pipe.md.
//
//   node tune/three_hole_pipe.js eval  french|english     cents per note at the middle of its breath window
//   node tune/three_hole_pipe.js fit   french|english     refit length, hole positions and diameters (Nelder-Mead)
//   node tune/three_hole_pipe.js sweep french|english     breath staircase per fingering, note heard at each step
//   node tune/three_hole_pipe.js render french|english out.raw   tongued scale up and down, float32 raw, 96 kHz
//
// Holes in bore order: thumb (back, nearest the window), index, middle (nearest the foot). Patterns are written
// thumb-index-middle, 'x' closed, 'o' open. Straight cylindrical bores, 3 mm wall at the holes, window 3.0 x 5.0 mm.
// Galoubet: 7.2 mm bore (bore:length about 1:36, near the 1:40 of a Fabre galoubet), all sizes estimated.
// English pipe: sized from photos of the Henry Potter ivory pipe (Library of Congress DCM 1339, 313.5 mm overall,
// labium ~279 mm from the foot, front holes 62.0 and 41.1 mm from the foot, outside diameter ~14 mm at the holes);
// bore 8.0 mm from Norm's bore:length ratios (straight bore assumed, Norm 2026-12-11). The thumb hole is not
// visible in the photos, so its place and size are fitted. See docs/results/2026-12-10-three-hole-pipe.md.
const { VwWhistle } = require('../web/whistle-model.js');

const SR = 96000;
const WALL = 3.0, WINDOW = [3.0, 5.0, 1.5];   // mm (default window: length, width, labium wall)
// English pipe's sound settings (2026-12-14, Norm: the D clip sounded shrill and a little unstable; the real Potter
// pipe "played pretty sweetly"): the generationDWall preset's jet (web/whistle-model.js, fitted to Norm's Generation
// D recordings) with full theoretical wall losses for a polished ivory bore, and the window widened to the photo's
// ~8 mm (length 2.4 mm, chosen so the top G and A sound within the breath range).

// x = [length window-to-foot, thumb, index, middle hole centres from the foot, three diameters] (mm).
// Fitted with `fit` below against the real-time model (French 2026-12-10, English refit to the Potter sizes 2026-12-11).
const PIPES = {
  // French fingering: tone, tone, tone, then a semitone at the register change (Provençal galoubet "in B♭",
  // all closed = E♭). Played from the 2nd harmonic: E♭6 F G A | B♭6 C7 D7 | E♭7 F G A7.
  french: { name: 'Galoubet in B♭ (French fingering)', bore: 7.2, x: [259.4, 85.3, 59.94, 38.14, 4.88, 6.25, 5.25],
    chart: { xxx: ['Eb6', 'Bb6', 'Eb7', 'G7', 'Bb7'], xxo: ['F6', 'C7', 'F7'], xoo: ['G6', 'D7', 'G7'], ooo: ['A6', 'A7'] } },
  // English fingering: tone, tone, semitone (the thumb gives the semitone), then a tone at the register change
  // (English tabor pipe in D, all closed = D). D6 E F♯ G | A6 B C♯7 D7 | E7 F♯ G7.
  english: { name: 'Tabor pipe in D (English fingering)', bore: 8.0, window: [2.4, 8.0, 1.5],
    settings: { dispersion: 0.996712, jetRatio: 0.838098, jetGain: -12.5645, jetOffset: 0.209474, jetStrouhal: 0.07977, wallLoss: 1.0 },
    x: [277.93, 77.54, 63.37, 39.63, 4.99, 6.48, 6.34],
    chart: { xxx: ['D6', 'A6', 'D7', 'A7'], xxo: ['E6', 'B6', 'E7'], xoo: ['F#6', 'C#7', 'F#7'], ooo: ['G6', 'D7', 'G7'] } },
};

// Tongued scale for `render`: [pattern, breath (fraction of 1500 Pa), note].
const SCALES = {
  french: [['xxx', 0.18, 'Eb6'], ['xxo', 0.2, 'F6'], ['xoo', 0.24, 'G6'], ['ooo', 0.3, 'A6'], ['xxx', 0.38, 'Bb6'],
    ['xxo', 0.44, 'C7'], ['xoo', 0.54, 'D7'], ['xxx', 0.62, 'Eb7'], ['xxo', 0.76, 'F7'], ['xoo', 0.86, 'G7'], ['ooo', 0.94, 'A7']],
  english: [['xxx', 0.12, 'D6'], ['xxo', 0.14, 'E6'], ['xoo', 0.18, 'F#6'], ['ooo', 0.22, 'G6'], ['xxx', 0.26, 'A6'],
    ['xxo', 0.3, 'B6'], ['xoo', 0.4, 'C#7'], ['ooo', 0.42, 'D7'], ['xxo', 0.54, 'E7'], ['xoo', 0.66, 'F#7'], ['ooo', 0.68, 'G7']],
};

function geometry(x, bore, win = WINDOW) {
  const [L, p1, p2, p3, d1, d2, d3] = x, mm = (v) => v / 1000;
  return { boreRadius: mm(bore / 2), length: mm(L), holePos: [L - p1, L - p2, L - p3].map(mm),
    holeRadius: [d1, d2, d3].map((d) => mm(d / 2)), chimney: [mm(WALL), mm(WALL), mm(WALL)],
    windowLength: mm(win[0]), windowWidth: mm(win[1]), windowWall: mm(win[2]), windowScale: 1.0 };
}

const pipeGeometry = (pipe, x = PIPES[pipe].x) => geometry(x, PIPES[pipe].bore, PIPES[pipe].window);

function yin(x, fmin, fmax) {
  const tmin = Math.floor(SR / fmax), tmax = Math.ceil(SR / fmin), W = x.length - tmax - 1;
  const d = new Float64Array(tmax + 1); let run = 0, best = -1;
  for (let t = 1; t <= tmax; t++) { let s = 0; for (let i = 0; i < W; i++) { const v = x[i] - x[i + t]; s += v * v; } run += s; d[t] = s * t / (run || 1); }
  for (let t = tmin; t < tmax; t++) if (d[t] < 0.2 && d[t] < d[t + 1]) { best = t; break; }
  if (best < 0) return 0;
  const a = d[best - 1], b = d[best], c = d[best + 1], p = (a - c) / (2 * (a - 2 * b + c));
  return SR / (best + (isFinite(p) ? p : 0));
}
const NN = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'], STEP = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const midi = (s) => 12 * (+s.slice(-1) + 1) + STEP[s[0]] + (s.includes('#') ? 1 : s.slice(1).includes('b') ? -1 : 0);
const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);
const noteName = (f) => { if (!f) return '-'; const m = 69 + 12 * Math.log2(f / 440), r = Math.round(m), c = Math.round((m - r) * 100); return `${NN[((r % 12) + 12) % 12]}${Math.floor(r / 12) - 1}${c >= 0 ? '+' : ''}${c}`; };

const LEVELS = []; for (let b = 0.04; b <= 1.0001; b += 0.04) LEVELS.push(+b.toFixed(2));
// Breath staircase upward with the fingering held; the note heard at the end of each 0.2 s step.
function sweep(g, pat, settings = {}) {
  const w = new VwWhistle(g, Object.assign({ sampleRate: SR }, settings));
  for (let h = 0; h < 3; h++) w.setOpenness(h, pat[h] === 'o' ? 1 : 0, true);
  return LEVELS.map((b) => {
    const n = Math.round(0.2 * SR), buf = new Float32Array(Math.round(0.05 * SR)); let rms = 0;
    for (let i = 0; i < n; i++) { if (i % 32 === 0) w.setBreath(b); const y = w.process(); const j = i - (n - buf.length); if (j >= 0) { buf[j] = y; rms += y * y; } }
    return { b, f: Math.sqrt(rms / buf.length) > 1e-9 ? yin(buf, 400, 6000) : 0 };
  });
}
// Per chart note: the breath window where it sounds (within 70 c) and its error at the window's middle step.
function score(sw, notes) {
  return notes.map((t) => {
    const f0 = hz(midi(t)), hits = sw.filter((r) => r.f && Math.abs(1200 * Math.log2(r.f / f0)) < 70);
    if (!hits.length) return { t, miss: true };
    const mid = hits[Math.floor(hits.length / 2)];
    return { t, c: 1200 * Math.log2(mid.f / f0), lo: hits[0].b, hi: hits[hits.length - 1].b, n: hits.length };
  });
}
function cost(pipe, x, verbose) {
  const [L, p1, p2, p3, ...d] = x;
  if (!(L > 150 && p1 > p2 + 6 && p2 > p3 + 6 && p3 > 8 && d.every((v) => v >= 3 && v <= 8))) return 1e9;
  let e = 0;
  for (const [pat, notes] of Object.entries(PIPES[pipe].chart)) {
    let sw; try { sw = sweep(pipeGeometry(pipe, x), pat, PIPES[pipe].settings); } catch (err) { return 1e9; }
    const sc = score(sw, notes);
    sc.forEach((s, i) => { const wgt = i < 3 ? 1 : 0.4; e += s.miss ? 1e4 * wgt : wgt * (s.c * s.c + 200 / s.n); });
    if (verbose) console.log(pat, sc.map((s) => s.miss ? `${s.t}: not reached` : `${s.t} ${s.c >= 0 ? '+' : ''}${s.c.toFixed(0)} c (breath ${s.lo}-${s.hi})`).join(', '));
  }
  return e;
}
function fit(pipe) {
  let x = PIPES[pipe].x.slice(); const n = x.length, step = [8, 4, 4, 4, 0.5, 0.5, 0.5];
  let P = [x]; for (let i = 0; i < n; i++) { const y = x.slice(); y[i] += step[i]; P.push(y); }
  let F = P.map((p) => cost(pipe, p));
  for (let it = 0; it < 220; it++) {
    const o = [...P.keys()].sort((a, b) => F[a] - F[b]); P = o.map((i) => P[i]); F = o.map((i) => F[i]);
    const c = Array(n).fill(0); for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) c[j] += P[i][j] / n;
    const at = (t) => c.map((v, j) => v + t * (P[n][j] - v)), r = at(-1), fr = cost(pipe, r);
    if (fr < F[0]) { const e2 = at(-2), fe = cost(pipe, e2); [P[n], F[n]] = fe < fr ? [e2, fe] : [r, fr]; }
    else if (fr < F[n - 1]) { P[n] = r; F[n] = fr; }
    else { const cc = at(0.5), fc = cost(pipe, cc); if (fc < F[n]) { P[n] = cc; F[n] = fc; } else for (let i = 1; i <= n; i++) { P[i] = P[i].map((v, j) => (v + P[0][j]) / 2); F[i] = cost(pipe, P[i]); } }
  }
  console.log(JSON.stringify(P[0].map((v) => +v.toFixed(2))));
  cost(pipe, P[0], true);
}
// Tongued scale up and down: each note 0.42 s, breath to zero for 35 ms between notes (taborers tongue every note).
function render(pipe, out) {
  const w = new VwWhistle(pipeGeometry(pipe), Object.assign({ sampleRate: SR }, PIPES[pipe].settings)), up = SCALES[pipe];
  const seq = [...up, ...up.slice(0, -1).reverse()], y = []; let b = 0;
  for (const [pat, target] of seq) {
    for (let i = 0, n = Math.round(0.42 * SR); i < n; i++) {
      const t = i / SR;
      if (t < 0.035) { if (t > 0.01) for (let h = 0; h < 3; h++) w.setOpenness(h, pat[h] === 'o' ? 1 : 0); b = Math.max(0, b - 1 / (0.008 * SR)); }
      else b = Math.min(target, b + target / (0.012 * SR));
      if (i % 32 === 0) w.setBreath(b);
      y.push(w.process());
    }
  }
  for (let i = 0; i < 0.3 * SR; i++) { b = Math.max(0, b - 1 / (0.03 * SR)); if (i % 32 === 0) w.setBreath(b); y.push(w.process()); }
  require('fs').writeFileSync(out, Buffer.from(new Float32Array(y).buffer));
  console.log(seq.map((s) => s[2]).join(','));
}

if (require.main === module) {
  const [cmd, pipe, out] = process.argv.slice(2);
  if (!PIPES[pipe]) { console.error('pipe: french or english'); process.exit(2); }
  if (cmd === 'eval') console.log('cost', cost(pipe, PIPES[pipe].x, true).toFixed(0));
  else if (cmd === 'fit') fit(pipe);
  else if (cmd === 'sweep') for (const pat of Object.keys(PIPES[pipe].chart)) console.log(pat, sweep(pipeGeometry(pipe), pat, PIPES[pipe].settings).map((r) => `${r.b}:${noteName(r.f)}`).join(' '));
  else if (cmd === 'render') render(pipe, out);
}
module.exports = { PIPES, SCALES, geometry, pipeGeometry, sweep, score };
