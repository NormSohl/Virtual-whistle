// JavaScript port of dsp/whistle.hpp (physical flue jet, model 2, with radiation).
// Kept line-for-line close to the C++ so the two can be checked against each
// other (tests/test_nine_holes.py and tests/test_engine_parity.py render the
// same control scripts with both).
// Runs in Node (verification) and inside an AudioWorklet (web/play.html).

class VwDelay {
  constructor(n = 4096) {
    this.n = n; this.mask = n - 1; this.buf = new Float64Array(n); this.w = 0;
    this.cd = NaN; this.ci = 0; this.h0 = 0; this.h1 = 0; this.h2 = 0; this.h3 = 0;
  }
  write(x) { this.buf[this.w] = x; this.w = (this.w + 1) & this.mask; }
  tap(d) { return this.buf[(this.w - d) & this.mask]; }
  // Third-order Lagrange read. The coefficients depend only on d, which is fixed per bore segment, so they are
  // kept from the last call (same arithmetic as computing them each sample; 2026-12-04, for CPU).
  read(d) {
    if (d !== this.cd) {
      this.cd = d;
      if (d < 2) d = 2;
      if (d > this.n - 3) d = this.n - 3;
      const di = Math.floor(d), D = d - di + 1;
      this.ci = di;
      this.h0 = -(D - 1) * (D - 2) * (D - 3) / 6; this.h1 = D * (D - 2) * (D - 3) / 2;
      this.h2 = -D * (D - 1) * (D - 3) / 2; this.h3 = D * (D - 1) * (D - 2) / 6;
    }
    const b = this.buf, m = this.mask, i = this.w - this.ci;
    return this.h0 * b[(i + 1) & m] + this.h1 * b[i & m] + this.h2 * b[(i - 1) & m] + this.h3 * b[(i - 2) & m];
  }
}

class VwBiquad {
  constructor() { this.b0 = 1; this.b1 = 0; this.b2 = 0; this.a1 = 0; this.a2 = 0; this.s1 = 0; this.s2 = 0; }
  setAnalog(b0, b1, b2, a0, a1, a2, fs) {
    const K = 2 * fs, K2 = K * K;
    if (b2 === 0 && a2 === 0) {
      const A0 = a0 + a1 * K;
      this.b0 = (b0 + b1 * K) / A0; this.b1 = (b0 - b1 * K) / A0; this.b2 = 0;
      this.a1 = (a0 - a1 * K) / A0; this.a2 = 0;
      return;
    }
    const B0 = b0 + b1 * K + b2 * K2, B1 = 2 * b0 - 2 * b2 * K2, B2 = b0 - b1 * K + b2 * K2;
    const A0 = a0 + a1 * K + a2 * K2, A1 = 2 * a0 - 2 * a2 * K2, A2 = a0 - a1 * K + a2 * K2;
    this.b0 = B0 / A0; this.b1 = B1 / A0; this.b2 = B2 / A0; this.a1 = A1 / A0; this.a2 = A2 / A0;
  }
  process(x) {
    const y = this.b0 * x + this.s1;
    this.s1 = this.b1 * x - this.a1 * y + this.s2;
    this.s2 = this.b2 * x - this.a2 * y;
    return y;
  }
}

// First-order filter with unity gain at DC, for distributed wall losses: y = k (x + b x1) - a y1.
class VwOnePole {
  constructor() { this.k = 1; this.b = 0; this.a = 0; this.x1 = 0; this.y1 = 0; }
  process(x) { const y = this.k * (x + this.b * this.x1) - this.a * this.y1; this.x1 = x; this.y1 = y; return y; }
}

// Fit k (1 + b z^-1) / (1 + a z^-1), k = (1 + a) / (1 + b), to the wall-loss magnitude exp(-alpha(f) len)
// with alpha = 3e-5 sqrt(f) / radius (Np/m; Fletcher & Rossing), least squares on log magnitude, 100 Hz - 8 kHz.
function vwFitWallLoss(len, radius, scale, fs) {
  const fr = []; for (let f = 100; f <= 8000; f *= 1.15) fr.push(f);
  const target = fr.map((f) => -scale * 3e-5 * Math.sqrt(f) / radius * len);
  const err = ([a, b]) => {
    if (Math.abs(a) >= 0.999 || Math.abs(b) >= 0.999) return 1e9;
    const k = (1 + a) / (1 + b); let e = 0;
    for (let i = 0; i < fr.length; i++) {
      const w = 2 * Math.PI * fr[i] / fs, c = Math.cos(w);
      const m2 = k * k * (1 + b * b + 2 * b * c) / (1 + a * a + 2 * a * c);
      const d = 0.5 * Math.log(m2) - target[i]; e += d * d;
    }
    return e;
  };
  // Nelder-Mead from a gentle high-shelf start.
  let pts = [[-0.5, -0.49], [-0.6, -0.59], [-0.5, -0.48]].map((x) => [x, err(x)]);
  for (let it = 0; it < 600; it++) {
    pts.sort((u, v) => u[1] - v[1]);
    const [best, mid, worst] = pts;
    const c = [(best[0][0] + mid[0][0]) / 2, (best[0][1] + mid[0][1]) / 2];
    const at = (t) => [c[0] + t * (worst[0][0] - c[0]), c[1] + t * (worst[0][1] - c[1])];
    const r = at(-1), er = err(r);
    if (er < best[1]) { const e2 = at(-2), ee = err(e2); pts[2] = ee < er ? [e2, ee] : [r, er]; }
    else if (er < mid[1]) pts[2] = [r, er];
    else {
      const cc = at(0.5), ec = err(cc);
      if (ec < worst[1]) pts[2] = [cc, ec];
      else pts = pts.map(([x], i) => { if (i === 0) return pts[0]; const y = [(x[0] + best[0][0]) / 2, (x[1] + best[0][1]) / 2]; return [y, err(y)]; });
    }
  }
  pts.sort((u, v) => u[1] - v[1]);
  const [a, b] = pts[0][0];
  return { k: (1 + a) / (1 + b), a, b, rms: Math.sqrt(pts[0][1] / fr.length) };
}

class VwDc {
  constructor() { this.x1 = 0; this.y1 = 0; }
  process(x) { const y = x - this.x1 + 0.995 * this.y1; this.x1 = x; this.y1 = y; return y; }
}

const VW_BREATH_HOLD = 0.04;   // a note on the breath curve holds this far below breathStart
const VW_DEFAULT_SETTINGS = {
  sampleRate: 96000, tempC: 30, dispersion: 0.991, footLoss: 1.0, radiation: true,
  jetRatio: 1.0, jetReflection: 1.0, jetGain: -100, noiseGain: 0.002, jetOffset: 0.1,
  jetStrouhal: 0.2, jetLpOrder: 2, maxPressurePa: 1500, jetDelayRise: 0.003,
  breathPower: 1,   // mouth pressure = maxPressurePa x breath^breathPower; 2 makes breath set the jet's speed (the willow flutes, the three-hole pipes)
  jetCutoffHz: 8000,   // fixed jet lowpass, used when jetStrouhal is 0 (as in the C++)
  wallLoss: 0,   // viscothermal wall losses along the bore: 0 off (Generation D as calibrated), 1 physical strength
  wallReleaseOnly: false,   // experiment: apply wall losses only while breath is ~0 (note tails), not while playing
  breathOffset: 0,   // breath below this gives no pressure; the curve above starts here (the three-hole pipes use 0.15)
  // A breath curve in place of breathPower and breathOffset (Norm 2026-12-27: the first octave too wide, the second too narrow; the
  // three-hole pipes use it): breath = breathStart + breathLin x + breathQuad x^2, where x = the jet's speed (a fraction of full)
  // above breathFrom. Silent under breathStart, so the lowest register, which nobody plays, takes no breath at all.
  breathStart: 0, breathFrom: 0, breathLin: 1, breathQuad: 0,
  jetOnset: 0,   // the split flow's change with jet speed (a tongued start's kick); 0 off, the three-hole pipes use it
  outputPressure: false,   // false: sound = rate of change of window pressure; true: the window pressure itself (radiated
                           // sound goes as the rate of change of flow, and the window's pressure is already that)
  fingerLoss: 0,   // loss while a finger is part way over a hole (designHole); 0 none (unused: as a steady loss it silenced half-covered holes)
  jetPolesOnDeflection: 0,   // how many of the jetStrouhal poles act on the jet's deflection, before the labium splits the
                             // flow; the rest act on the split flow. 0: all on the flow (every instrument before 2026-12-19).
  jetPostRatio: 0,   // >0: the split flow gets two poles of its own, at this many times the jetStrouhal edge, in place of
                     // the rest; 0: as before. With jetPolesOnDeflection 1 (Generation D, 2026-12-19) the deflection pole sits
                     // far below the note, so the jet follows the integral of the window flow, its displacement (Fletcher),
                     // and the split flow keeps its harmonics up to the post poles.
  outputFlow: false,   // true: the sound is the rate of change of the flow out of the window (Generation D, 2026-12-19)
  // The jet's own sound, radiated from the window beside the bore's tone (2026-12-31, the Copeland: Norm, "the tone is not
  // particularly whistley"). Both are added to what is heard only, never to what runs down the bore, so they can't change
  // which register a note takes, its pitch or how it starts. 0: none. Needs outputFlow.
  jetEdge: 0,   // strength of the jet's flapping across the labium, heard directly
  jetEdgeSkew: 0,   // where the edge sits in the jet's swing, as a fraction of the swing: unequal halves give even harmonics
  jetEdgeHz: 2000,   // its two-pole lowpass
  jetHiss: 0,   // breath noise: the jet's turbulence on the edge, its strength going with the mouth pressure
  jetHissHz: 4000,   // its one-pole lowpass
  jetRamp: null,     // engine 1.14.0: the jet delay's factor by fingers down (0 to 6), so each note breaks at its own breath
  jetRampLo: 80,     // model Pa: at or below this the factor is 1, so soft notes speak as they did,
  jetRampHi: 240,    // and from this on it is the whole factor
};

const VW_MAX_HOLES = 9;
// Closed-hole leak, rad/s: where the hole filter's slow pole stops as the hole closes (time constant ~1 s),
// stable in float32 and far below audio frequencies; a matching zero cancels it when fully closed.
const VW_HOLE_LEAK = 1.0;
// Stopped foot: the open area left under a fully covering finger (a fraction of the bore's). 1e-8 puts the reflection's
// slow pole near 2 Hz, so a stopped end is +1 across the audio band; a finger is airtight enough for this.
const VW_FOOT_SEAL = 1e-8;
// A covering finger is soft and absorbs a little: the stopped end reflects 97 %. Without it the stopped series, played
// loud and then softer, fell into a rough multiphonic and noise (0.83 to 0.2 on the way down); with it each harmonic
// steps down to the next, as the open series does. Scaled by the cover, so an open end is unchanged.
const VW_FOOT_ABSORB = 0.03;
const VW_FOOT_RAMP_MS = 10;   // how long a finger takes to close or open the foot (the reflection's glide)
const VW_FOOT_HOLD_MS = 5;   // how long it stays half way, where the end soaks up the old note

// Finger glide (2026-12-02, Norm: the model must follow the fingers, not lag them). A hole may move its
// whole travel in 2 ms (one WARBL sensor frame); the 15 % nearest closed takes 4 ms, opening or
// closing, which is where the hole filter changes fastest. Measured: as quiet as the old 15 ms glide on every whistle hole at
// three breath levels (docs/results/2026-12-02-finger-glide.md). Hosts call this every model sample.
const VW_FINGER_MS = 2, VW_TAIL = 0.15, VW_TAIL_MS = 4;
function vwFingerSteps(fs) { return [1 / (VW_FINGER_MS * 1e-3 * fs), VW_TAIL / (VW_TAIL_MS * 1e-3 * fs)]; }
function vwFingerStep(c, t, steps) {
  if (t > c) {                                   // opening: the first 15 % takes 2 ms, the rest follows
    let n = c + (c < VW_TAIL ? steps[1] : steps[0]);
    if (c < VW_TAIL && n > VW_TAIL) n = VW_TAIL;
    return Math.min(t, n);
  }
  let n = c - (c > VW_TAIL ? steps[0] : steps[1]);   // closing: the last 15 % takes 2 ms
  if (c > VW_TAIL && n < VW_TAIL) n = VW_TAIL;
  return Math.max(t, n);
}

// Tapered bore (a conical whistle, the Copeland; plan of 2026-11-10). g.profile = [[position, radius], ...] in metres from
// the window, straight lines between the points. The bore is then a chain of short cylinders, at most VW_TAPER_STEP long,
// with a scattering junction wherever two meet. No profile, or one radius all along, is the cylinder of boreRadius,
// computed exactly as before.
const VW_TAPER_STEP = 0.02;    // m
const VW_MAX_SEGMENTS = 24;    // as kMaxSegs in the C++; a long bore gets longer steps to fit
const vwTapered = (g) => !!(g.profile && g.profile.length > 1 && g.profile.some((q) => q[1] !== g.profile[0][1]));
function vwRadiusAt(profile, x) {
  if (x <= profile[0][0]) return profile[0][1];
  for (let i = 1; i < profile.length; i++) {
    const [x0, r0] = profile[i - 1], [x1, r1] = profile[i];
    if (x <= x1) return r0 + (x - x0) / (x1 - x0) * (r1 - r0);
  }
  return profile[profile.length - 1][1];
}
// Segment boundaries of a tapered bore: fixed = [window, holes in bore order, foot]; each stretch between them is split
// into equal parts no longer than step and no shorter than minLen. holeNode[i]: the boundary of hole i.
function vwTaperNodes(fixed, minLen, step) {
  for (;;) {
    const nodes = [0], holeNode = [];
    for (let i = 1; i < fixed.length; i++) {
      const x0 = fixed[i - 1], len = fixed[i] - x0;
      const k = Math.max(1, Math.min(Math.ceil(len / step - 1e-3), Math.floor(len / minLen)));
      for (let j = 1; j < k; j++) nodes.push(x0 + len * j / k);
      nodes.push(fixed[i]);
      if (i < fixed.length - 1) holeNode.push(nodes.length - 1);
    }
    if (nodes.length - 1 <= VW_MAX_SEGMENTS) return { nodes, holeNode };
    step *= 1.25;
  }
}

class VwWhistle {
  // g: {boreRadius, length, holePos[n], holeRadius[n], chimney[n], windowLength, windowWidth, windowWall, windowScale} (metres),
  // and for a conical bore profile and maxStep (above)
  // n = holePos.length, up to 9 (VW_MAX_HOLES), holes in bore order from the window.
  constructor(g, s = {}) {
    this.g = g;
    this.s = Object.assign({}, VW_DEFAULT_SETTINGS, s);
    const S = this.s;
    this.c = 331.3 * Math.sqrt((S.tempC + 273.15) / 273.15) * S.dispersion;
    this.rho = 1.2041 * 293.15 / (S.tempC + 273.15);
    this.nh = Math.min(VW_MAX_HOLES, g.holePos.length);
    const x = [0, ...g.holePos.slice(0, this.nh), g.length];
    // Same check as the C++ init(): holes in bore order, inside the bore, each segment 2+ samples of travel.
    for (let k = 0; k < this.nh + 1; k++) {
      const d = (x[k + 1] - x[k]) / this.c * S.sampleRate;
      if (!(d >= 2 && d <= 1021)) throw new Error(`VwWhistle: segment ${k} is ${d.toFixed(2)} samples of travel; holes must be in bore order and at least 2 samples (${(2000 * this.c / S.sampleRate).toFixed(1)} mm) apart`);
    }
    // The bore's segments: one between neighbouring holes, more where it tapers.
    this.taper = vwTapered(g);
    let nodes = x;
    this.holeNode = Array.from({ length: this.nh }, (_, i) => i + 1);
    if (this.taper) ({ nodes, holeNode: this.holeNode } = vwTaperNodes(x, 2.05 * this.c / S.sampleRate, g.maxStep || VW_TAPER_STEP));
    this.ns = nodes.length - 1;
    this.segR = [];
    for (let k = 0; k < this.ns; k++) this.segR.push(this.taper ? vwRadiusAt(g.profile, 0.5 * (nodes[k] + nodes[k + 1])) : g.boreRadius);
    this.topR = this.taper ? vwRadiusAt(g.profile, 0) : g.boreRadius;
    this.footR = this.taper ? vwRadiusAt(g.profile, g.length) : g.boreRadius;
    // Each junction's admittance shares (as the chanter's) and each hole's bore radius.
    this.holeAt = new Int32Array(this.ns).fill(-1);
    this.holeNode.forEach((n, i) => { this.holeAt[n] = i; });
    this.k1 = new Float64Array(this.ns); this.k2 = new Float64Array(this.ns); this.nodeR = new Float64Array(this.ns);
    for (let n = 1; n < this.ns; n++) {
      const Y1 = this.segR[n - 1] ** 2, Y2 = this.segR[n] ** 2, Yb = 0.5 * (Y1 + Y2);
      this.k1[n] = Y1 / Yb; this.k2[n] = Y2 / Yb;
      this.nodeR[n] = Y1 === Y2 ? this.segR[n] : Math.sqrt(Yb);
    }
    this.segDelay = []; this.right = []; this.left = [];
    for (let k = 0; k < this.ns; k++) {
      this.segDelay.push((nodes[k + 1] - nodes[k]) / this.c * S.sampleRate);
      this.right.push(new VwDelay()); this.left.push(new VwDelay());
    }
    this.jetDelay = new VwDelay();
    this.holeFilt = Array.from({ length: this.nh }, () => new VwBiquad());
    this.open = new Float64Array(this.nh);
    this.windowFilt = new VwBiquad(); this.footFilt = new VwBiquad(); this.footCover = 0; this.footTarget = 0;
    this.footStop = null;   // the stopped end's reflection, from the first time a finger covers the foot
    this.footHold = 0;   // samples left at the half-way point
    this.dc = new VwDc(); this.vWinDc = new VwDc();
    this.leakDc = 0;
    this.breath = 0; this.pBreath = 0; this.lastWin = 0; this.jetLp = 0; this.jetLp2 = 0; this.etaLp = 0; this.etaLp2 = 0; this.lastQOut = 0; this.postCoef = 1; this.lastBreathForPost = -1;
    this.jetLpCoef = 1 - Math.exp(-2 * Math.PI * S.jetCutoffHz / S.sampleRate);
    this.lastTopOut = 0; this.lastSplit = 0; this.lastUjet = 0; this.lastBreathForLp = -1; this.jdSmooth = 2000;
    this.noise = 22222 >>> 0;
    // the jet's own sound (jetEdge, jetHiss): its swing's size, filters, and its own noise, so that an instrument without
    // them is unchanged sample for sample
    this.swing = 0; this.swingDecay = Math.exp(-1 / (0.005 * S.sampleRate));
    this.edgeLp = 0; this.edgeLp2 = 0; this.lastEdge = 0; this.hissNoise = 97531 >>> 0; this.hiss = 0;
    const onePole = (hz) => 1 - Math.exp(-2 * Math.PI * Math.min(hz, 0.45 * S.sampleRate) / S.sampleRate);
    this.edgeCoef = onePole(S.jetEdgeHz); this.hissCoef = onePole(S.jetHissHz);
    this.rOut = new Float64Array(this.ns); this.lOut = new Float64Array(this.ns);
    this.segLen = []; for (let k = 0; k < this.ns; k++) this.segLen.push(nodes[k + 1] - nodes[k]);
    this.wallR = Array.from({ length: this.ns }, () => new VwOnePole());
    this.wallL = Array.from({ length: this.ns }, () => new VwOnePole());
    this.setWallLoss(S.wallLoss);
    this.designWindow(); this.designFoot();
    this.rampTo = this.rampFor();   // for a pipe with no finger holes (the willow flute)
    for (let i = 0; i < this.nh; i++) this.setOpenness(i, 0, true);
    this.ramp = this.rampTo; this.rampCoef = 1 - Math.exp(-1 / (0.008 * S.sampleRate));
  }

  // jetRamp (engine 1.14.0): the factor for this many fingers down, counted from the top hole without a gap (a half hole
  // counts half), so a vented D' (top hole open) keeps factor 1.
  rampFor() {
    const t = this.s.jetRamp;
    if (!t) return 1;
    let down = 0, run = 1;
    for (let i = 0; i < Math.min(6, this.nh); i++) { run *= 1 - this.open[i]; down += run; }
    const k = Math.min(Math.floor(down), t.length - 2);
    return t[k] + (t[k + 1] - t[k]) * Math.min(1, down - k);
  }

  setOpenness(i, o, force = false) {
    if (i < 0 || i >= this.nh) return;
    o = Math.min(1, Math.max(0, o));
    if (!force && Math.abs(o - this.open[i]) < 1e-4) return;
    this.open[i] = o;
    this.designHole(i);
    this.rampTo = this.rampFor();
  }

  setBreath(b) {
    this.breath = b < 0 ? 0 : b;
    // breathOffset (Norm 2026-12-19: "Offset, really, not scale"): the breath the pipe needs before it feels any pressure.
    if (this.s.breathStart > 0) {
      const S = this.s, x = Math.max(0, this.breath - S.breathStart);
      this.blowing = this.breath >= S.breathStart - (this.blowing ? VW_BREATH_HOLD : 0);
      const w = S.breathFrom + (S.breathQuad > 1e-6 ? (Math.sqrt(S.breathLin * S.breathLin + 4 * S.breathQuad * x) - S.breathLin) / (2 * S.breathQuad) : x / S.breathLin);
      this.pBreath = this.blowing ? w * w : 0;
      return;
    }
    const bo = this.breath - (this.s.breathOffset || 0);
    this.pBreath = bo <= 0 ? 0 : this.s.breathPower === 1 ? bo : Math.pow(bo, this.s.breathPower);
  }

  // Wall-loss strength: 0 off, 1 physical (alpha = 3e-5 sqrt(f) / radius). Can change while playing.
  setWallLoss(scale, releaseOnly = this.s.wallReleaseOnly) {
    this.s.wallReleaseOnly = !!releaseOnly;
    if (this.wallMix === undefined) this.wallMix = 0;
    this.wallScale = scale > 0 ? scale : 0;
    this.wallFit = [];
    if (!this.wallScale) return;
    for (let k = 0; k < this.ns; k++) {
      const f = vwFitWallLoss(this.segLen[k], this.segR[k], this.wallScale, this.s.sampleRate);
      for (const flt of [this.wallR[k], this.wallL[k]]) { flt.k = f.k; flt.a = f.a; flt.b = f.b; }
      this.wallFit.push(f);
    }
  }

  white() {
    let n = this.noise;
    n ^= n << 13; n >>>= 0;
    n ^= n >>> 17;
    n ^= n << 5; n >>>= 0;
    this.noise = n;
    return n * (2 / 4294967295) - 1;
  }

  process() {
    const S = this.s, g = this.g, fs = S.sampleRate;
    if (this.footCover !== this.footTarget) this.stepFoot();
    const last = this.ns - 1;
    for (let k = 0; k < this.ns; k++) {
      this.rOut[k] = this.right[k].read(this.segDelay[k]);
      this.lOut[k] = this.left[k].read(this.segDelay[k]);
    }
    if (this.wallScale) {
      // Release-only mode crossfades the losses in over ~10 ms once breath is ~0, and out as soon as it returns.
      let m = 1;
      if (S.wallReleaseOnly) {
        const target = this.breath < 0.01 ? 1 : 0, step = 1 / (0.01 * S.sampleRate);
        this.wallMix += Math.max(-step, Math.min(step, target - this.wallMix));
        m = this.wallMix;
      }
      for (let k = 0; k < this.ns; k++) {
        const r = this.wallR[k].process(this.rOut[k]), l = this.wallL[k].process(this.lOut[k]);
        this.rOut[k] += m * (r - this.rOut[k]);
        this.lOut[k] += m * (l - this.lOut[k]);
      }
    }
    const aTop = this.lOut[0];
    const pressurePa = this.pBreath * S.maxPressurePa;
    const ujet = Math.sqrt(2 * pressurePa / this.rho);
    const convect = 0.4 * (ujet > 1e-3 ? ujet : 1e-3);
    let jd = S.jetRatio * (g.windowLength / convect) * fs;
    jd = jd < 2 ? 2 : (jd > 2000 ? 2000 : jd);
    if (jd > this.jdSmooth + S.jetDelayRise) jd = this.jdSmooth + S.jetDelayRise;   // see C++
    this.jdSmooth = jd;
    if (this.ramp !== this.rampTo) {   // jetRamp: eased over a few ms, so a fingering change does not click
      this.ramp += this.rampCoef * (this.rampTo - this.ramp);
      if (Math.abs(this.rampTo - this.ramp) < 1e-6) this.ramp = this.rampTo;
    }
    if (this.ramp !== 1) {   // in full only from jetRampHi up, so the softest notes speak as before
      const a = Math.min(1, Math.max(0, (pressurePa - S.jetRampLo) / (S.jetRampHi - S.jetRampLo)));
      jd = Math.min(2000, jd * (1 + (this.ramp - 1) * a));
    }

    const u = ujet > 0.5 ? ujet : 0.5;
    const vWin = this.vWinDc.process(this.lastTopOut - aTop);
    this.jetDelay.write(S.jetReflection * vWin / u + S.noiseGain * this.white());
    if (S.jetStrouhal > 0 && this.breath !== this.lastBreathForLp) {
      const fc = S.jetStrouhal * u / g.windowLength;
      this.jetLpCoef = 1 - Math.exp(-2 * Math.PI * Math.min(fc, 0.45 * fs) / fs);
      this.lastBreathForLp = this.breath;
    }
    let eta = this.jetDelay.read(jd);
    const nPre = Math.min(S.jetPolesOnDeflection, S.jetLpOrder >= 2 ? 2 : 1);
    if (nPre > 0) {   // the jet's band limit on its deflection, before the labium splits the flow (see VW_DEFAULT_SETTINGS)
      this.etaLp += this.jetLpCoef * (eta - this.etaLp);
      if (nPre > 1) { this.etaLp2 += this.jetLpCoef * (this.etaLp - this.etaLp2); eta = this.etaLp2; } else eta = this.etaLp;
    }
    const F = Math.tanh(eta + S.jetOffset);
    let jet = S.jetGain * ujet * (F - this.lastSplit);
    // jetOnset (2026-12-19): the flow the labium splits off into the pipe is ujet * F, so its change is ujet dF + F dujet;
    // the second term, a kick as the jet's speed changes (a tongued start), seeds the oscillation. 0 off.
    if (S.jetOnset > 0) jet += S.jetOnset * S.jetGain * F * (ujet - this.lastUjet);
    this.lastUjet = ujet;
    this.lastSplit = F;
    if (S.jetPostRatio > 0) {
      // The labium's own smoothing of the split flow (the jet's thickness): two poles at jetPostRatio times the band edge.
      if (this.breath !== this.lastBreathForPost) {
        const fc2 = Math.min(S.jetPostRatio * S.jetStrouhal * u / g.windowLength, 0.45 * fs);
        this.postCoef = 1 - Math.exp(-2 * Math.PI * fc2 / fs); this.lastBreathForPost = this.breath;
      }
      this.jetLp += this.postCoef * (jet - this.jetLp);
      this.jetLp2 += this.postCoef * (this.jetLp - this.jetLp2);
      jet = this.jetLp2;
    }
    const nPost = S.jetPostRatio > 0 ? 0 : (S.jetLpOrder >= 2 ? 2 : 1) - nPre;
    if (nPost > 0) {
      this.jetLp += this.jetLpCoef * (jet - this.jetLp);
      if (nPost > 1) { this.jetLp2 += this.jetLpCoef * (this.jetLp - this.jetLp2); jet = this.jetLp2; } else jet = this.jetLp;
    }

    let w = this.windowFilt.process(aTop);
    this.leakDc += 0.0002 * (w - this.leakDc);
    w -= 0.0002 * this.leakDc;
    const pTopOut = w + jet;
    this.right[0].write(pTopOut);
    this.lastTopOut = pTopOut;

    if (this.taper) {
      // A junction at every boundary: where the radius changes it scatters, and a hole there shunts it.
      for (let n = 1; n <= last; n++) {
        const a = this.rOut[n - 1], b = this.lOut[n], h = this.holeAt[n];
        const w = this.k1[n] * a + this.k2[n] * b;
        const pJ = h < 0 ? w : this.holeFilt[h].process(w);
        this.left[n - 1].write(pJ - a);
        this.right[n].write(pJ - b);
      }
    } else {
      for (let i = 0; i < this.nh; i++) {
        const a = this.rOut[i], b = this.lOut[i + 1];
        const pJ = this.holeFilt[i].process(a + b);
        this.left[i].write(pJ - a);
        this.right[i + 1].write(pJ - b);
      }
    }
    let rFoot = this.footFilt.process(this.rOut[last]);
    if (this.footStop) { const u = this.footCover; rFoot += u * (this.footStop.process(this.rOut[last]) - rFoot); }
    this.left[last].write(S.footLoss * rFoot);

    let pWin = aTop + pTopOut;
    if (S.outputFlow) {
      // Sound radiates as the rate of change of the flow out of the window (a monopole), not as the bore's pressure
      // behind it: at the bore's resonances the window pressure is at its smallest and the flow at its largest, so the
      // pressure hid every harmonic that falls on a resonance (Generation D's even harmonics, 2026-12-19). Scaled by the
      // window plug's inertance (tauRad) so it reads in the units of the window pressure.
      const q = aTop - pTopOut;
      let qOut = q;
      if (S.jetEdge !== 0) {
        const a = Math.abs(eta);
        this.swing = a > this.swing ? a : this.swing * this.swingDecay;
        // the flow on the pipe's side of the edge, following the jet's swing; the edge is jetEdgeSkew of a swing off centre
        const side = this.swing > 1e-9 ? Math.tanh(4 * (eta / this.swing + S.jetEdgeSkew)) : 0;
        const edge = S.jetEdge * ujet * side;
        this.edgeLp += this.edgeCoef * (edge - this.edgeLp);
        this.edgeLp2 += this.edgeCoef * (this.edgeLp - this.edgeLp2);
        qOut -= this.edgeLp2;
      }
      pWin = this.tauRad * fs * (qOut - this.lastQOut); this.lastQOut = qOut;
    }
    if (S.jetHiss > 0) {
      let n = this.hissNoise; n ^= n << 13; n >>>= 0; n ^= n >>> 17; n ^= n << 5; n >>>= 0; this.hissNoise = n;
      this.hiss += this.hissCoef * (n * (2 / 4294967295) - 1 - this.hiss);
      pWin += S.jetHiss * pressurePa * this.hiss;
    }
    const out = this.dc.process(S.outputPressure ? pWin : pWin - this.lastWin);
    this.lastWin = pWin;
    return out;
  }

  designHole(i) {
    const o = this.open[i], g = this.g, c = this.c, fs = this.s.sampleRate;
    const a = this.nodeR[this.holeNode[i]], b = g.holeRadius[i], t = g.chimney[i];
    const Sb = Math.PI * a * a, Sh = Math.PI * b * b;
    const ti = (br) => { const d = br / a; return br * (0.82 - 0.193 * d - 1.09 * d * d + 1.27 * d ** 3 - 0.71 * d ** 4); };
    const tauC = (Sh / Sb) * (t + ti(b)) / c;
    // One filter form from open to fully closed (see C++ designHole): below the leak level the slow pole
    // stops at s = -VW_HOLE_LEAK and a zero moves from s = 0 to meet it, so a closed hole is the old
    // closed response (pole and zero cancel) and nothing switches.
    const oo = o <= 1e-4 ? 0 : o;
    const bo = b * Math.sqrt(oo), So = Math.PI * bo * bo;
    const A = So / Sb, tauI = (t + ti(bo)) / c, tauR = 0.61 * bo / c;
    const t1 = tauI + tauR, t2 = tauI * tauR;
    const leak = 2 * t1 * VW_HOLE_LEAK;
    const a0 = Math.max(A, leak), b0 = Math.max(0, leak - A);
    // fingerLoss (2026-12-19): a finger part way over the hole leaves a narrow gap whose flow friction soaks up sound.
    // A shunt conductance G = fingerLoss * 4 o (1 - o) times the bore's, nothing when open or closed: H -> N / (D + g N).
    const gl = this.s.fingerLoss > 0 ? 0.5 * this.s.fingerLoss * 4 * oo * (1 - oo) : 0;
    const n0 = b0, n1 = 2 * t1, n2 = 2 * t2;
    this.holeFilt[i].setAnalog(n0, n1, n2, a0 + gl * n0, 2 * t1 + A * tauR + gl * n1, 2 * t2 + (1 - oo) * tauC * t1 + gl * n2, fs);
  }

  designWindow() {
    const g = this.g, c = this.c, fs = this.s.sampleRate;
    const Sb = Math.PI * this.topR ** 2, Sw = g.windowLength * g.windowWidth;
    const rw = Math.sqrt(Sw / Math.PI);
    const le = g.windowScale * (g.windowWall + 1.7 * rw);
    const B = Sb / Sw, tauWr = 0.61 * rw / c, tauWi = le / c - tauWr;
    const w1 = tauWi + tauWr, w2 = tauWi * tauWr;
    this.windowFilt.setAnalog(-1, B * w1 - tauWr, B * w2, 1, B * w1 + tauWr, B * w2, fs);
    this.tauRad = B * le / c;   // the window plug's inertance over the bore impedance (s): its pressure per rate of change of flow
  }

  // Foot end. Open: the open-end reflection (end correction 0.613 a with radiation loss). Stopped (willow flute; Norm
  // 2026-12-16): a finger over the end, an orifice of area VW_FOOT_SEAL whose mass makes the reflection +1 with the
  // finger's small absorption. While the finger moves, the end's reflection glides from one to the other over
  // VW_FOOT_RAMP_MS: R = (1 - u) R_open + u R_stopped. Half way, the two nearly cancel, so the end soaks up what
  // reaches it, as the flow friction of a part-covered end does. That loss is the point (Norm 2026-12-18: a clank
  // lower than the note at each switch). Shutting a sounding bore at once splits its tone into the stopped tube's own
  // tones, and the low one, about 430 Hz on the D flute, rang for 80 ms; passing through the lossy end drains the old
  // tone first, so the new note starts as from an attack (docs/results/2026-12-18-willow-foot-switch.md). An orifice
  // that only shrinks (the first model) stays lossless all the way and keeps the ringing.
  // cover 0 to 1 is u's target; force: there at once (a new instrument).
  setFootCover(cover, force = false) {
    cover = Math.min(1, Math.max(0, cover));
    if (cover > 0 && !this.footStop) { this.footStop = new VwBiquad(); this.designFootFilter(this.footStop, 1); }
    if (force) { this.footTarget = this.footCover = cover; this.footHold = 0; return; }
    this.footTarget = cover;
  }
  // Once a sample, while the finger moves. Half way it rests VW_FOOT_HOLD_MS, a little over one round trip of the
  // bore, so the old note is gone before the new end forms. Without the rest the old note survived the glide and
  // slid into the nearest new note, which on opening at a soft breath was a register too high (Norm's C flute: G5
  // where C5 belongs).
  stepFoot() {
    if (this.footHold > 0) { this.footHold--; return; }
    const step = 1 / (VW_FOOT_RAMP_MS * 0.001 * this.s.sampleRate), d = this.footTarget - this.footCover;
    let u = Math.abs(d) <= step ? this.footTarget : this.footCover + (d > 0 ? step : -step);
    if ((this.footCover - 0.5) * (u - 0.5) < 0 || (u === 0.5 && this.footCover !== 0.5)) {
      u = 0.5; this.footHold = Math.round(VW_FOOT_HOLD_MS * 0.001 * this.s.sampleRate);
    }
    this.footCover = u;
  }

  designFoot() { this.designFootFilter(this.footFilt, 0); }
  designFootFilter(f, cov) {
    const a = this.footR, c = this.c;
    if (cov <= 0) {   // open end, as every instrument before the willow flute (bit-identical)
      const tl = a / c, tauA = 0.1133 * a / c;
      f.setAnalog(-1, tauA, 0, 1, tauA + tl, tauA * tl, this.s.sampleRate);
      return;
    }
    const sq = Math.sqrt(Math.max(1 - cov, VW_FOOT_SEAL));   // orifice radius / bore radius
    const tl = a * sq / c, tau = 0.5 * (1.2266 * a / (c * sq) - tl), g = 1 - VW_FOOT_ABSORB * cov;   // low-frequency delay 2 tau + tl = 2 x end correction; g the finger's absorption
    f.setAnalog(-g, g * tau, 0, 1, tau + tl, tau * tl, this.s.sampleRate);
  }
}

// Norm's Generation D, from the calibrated impedance model (render/synth.py generation_d_config).
function vwGenerationD() {
  const top = 263.4, edge = [144.65, 123.6, 100.65, 79.5, 60.15, 35.0], dia = [4.45, 5.8, 5.1, 4.75, 6.0, 6.0];
  return {
    boreRadius: 11.8 / 2 / 1000, length: top / 1000,
    holePos: edge.map((e, i) => (top - (e + dia[i] / 2)) / 1000),
    holeRadius: dia.map((d) => d / 2 / 1000),
    chimney: dia.map(() => 0.4 / 1000),
    windowLength: 5.0 / 1000, windowWidth: 7.7 / 1000, windowWall: 2.0 / 1000, windowScale: 0.92,
  };
}

// Presets. generationD: as calibrated 2026-11-01 (VW_DEFAULT_SETTINGS). generationDWall: wall losses with the
// jet and tuning refitted (tune/fit_wall.py run 6, 2026-11-07) against the same scale test plus Norm's breath
// sweeps, release rate, note balance and tongued starts; see docs/results/2026-11-07-wall-loss-refit.md.
// rawGain: output scaling that matches its loudness to Generation D's (raw output ~38 dB lower).
const VW_PRESETS = {
  generationD: { settings: {}, rawGain: 1 },
  generationDWall: { settings: {
    dispersion: 0.996712,
    jetRatio: 0.838098,
    jetGain: -12.5645,
    jetOffset: 0.209474,
    jetStrouhal: 0.07977,
    wallLoss: 0.833295
  }, rawGain: 83 },
};

// Generation D's jet, refit 2026-12-19 to Norm's own recordings of the whistle (Chiff and Fipple's whistlesim notes; Norm: "Refit
// the jet"). The model had almost none of the whistle's even harmonics (2nd 50 to 100 dB down, the real one 6 to 15) and was
// 10 to 25 dB duller overall, quieter the harder it was blown. Three changes, all physical: the window's sound is the rate of
// change of the flow out of it (outputFlow), not the bore pressure behind it, which is smallest just where the harmonics sit
// on the bore's resonances; the jet follows the window flow's integral, its displacement (one jetStrouhal pole on the
// deflection, far below the note), so the labium offset sets the even harmonics as on a real whistle; the split flow keeps its
// harmonics up to two poles well above the note (jetPostRatio). The rest refit by a search over the chart's breath bands
// against the recordings' harmonics, keeping every register within its band and the pitches within a few cents (fit and
// results: docs/results/2026-12-19-whistle-jet-refit.md).
// The jet's onset kick (jetOnset 1, the F dU part of the split flow's change, as the three-hole pipes) starts each note: the
// refit jet runs much closer to its threshold, and without it a low D from silence took seconds to grow out of the noise.
const VW_GENERATION_D_SETTINGS = { jetPolesOnDeflection: 1, jetPostRatio: 38.3, outputFlow: true, outputPressure: true, jetOnset: 1,
  jetReflection: 0.0208, jetOffset: 0.665, jetGain: -921, jetStrouhal: 0.0131, jetRatio: 0.855,
  // Norm, 2027-01-01: the low notes broke too easily. By fingers down: C# and B as before, then each lower note needs more
  // breath to break (jet delay times this), D about 1.35 times what it did.
  jetRamp: [1, 1, 1.04, 1.09, 1.11, 1.16, 1.23] };
const VW_GENERATION_D_RAW_PEAK = 133000;   // raw peak over the chart (was 1100 as the window pressure's rate of change)

// Generation D extended with a low C hole for the R4 little finger (hole 7, open by default; closing it plays a
// whole tone below the six-finger D). Generation D's bore and six holes unchanged; the body lengthened from 263.4
// to 298.2 mm (window to foot) and an 8.4 mm hole at 259.6 mm, fitted with the impedance model
// (acoustics/design_generation_d_low_c.py). A wider bore was tried and was less stable:
// docs/results/2026-11-30-generation-d-low-c.md.
const VW_LOW_C = { length: 298.2, pos: 259.6, dia: 8.4 };   // mm
function vwGenerationDLowC() {
  const g = vwGenerationD();
  g.length = VW_LOW_C.length / 1000;
  g.holePos.push(VW_LOW_C.pos / 1000);
  g.holeRadius.push(VW_LOW_C.dia / 2 / 1000);
  g.chimney.push(0.4 / 1000);
  return g;
}

// Norm's silver Copeland whistle (Philadelphia) in D, conical (engine 1.12.0), from his measurements (2026-12-31): block (top
// of the window) to foot 264 mm with the tuning slide out 3 mm, window 4.5 x 10 mm, so the labium (the model's origin, as
// Generation D's) is 259.5 mm from the foot; holes 6 to 1 from the foot to their lower edges; bore 10 mm at the foot (outside
// 12, so a 1 mm wall). Fitted to a recording of the whistle with its mouth pressure (2026-12-31, both octaves): the taper's
// start (21 mm below the labium), the top bore (14.5 mm) and the window calibration (0.90). Jet as Generation D's.
const VW_COPELAND_D = { length: 259.5, edge: [146.2, 122.4, 99.3, 80.4, 61, 38], dia: [5.84, 6.8, 6.65, 4.6, 7.2, 4.8], wall: 1.0,
  profile: [[0, 14.5], [21, 14.5], [259.5, 10]] };   // mm; profile: [from the labium, bore diameter]
function vwCopelandD() {
  const t = VW_COPELAND_D;
  return {
    boreRadius: t.profile[0][1] / 2 / 1000, length: t.length / 1000,
    holePos: t.edge.map((e, i) => (t.length - (e + t.dia[i] / 2)) / 1000),
    holeRadius: t.dia.map((d) => d / 2 / 1000),
    chimney: t.dia.map(() => t.wall / 1000),
    windowLength: 4.5 / 1000, windowWidth: 10 / 1000, windowWall: 2.0 / 1000, windowScale: 0.90,
    profile: t.profile.map(([x, d]) => [x / 1000, d / 2 / 1000]),
  };
}
// The Copeland's own voice (2026-12-31, Norm: "the tone is not particularly whistley"): the jet's edge tone and breath
// noise, radiated beside the bore's tone (jetEdge, jetHiss above), fitted to the harmonics and noise in his recording.
// What runs down the bore is untouched, so pitch, registers and attack are as with Generation D's jet.
const VW_COPELAND_D_VOICE = { jetEdge: 3400, jetEdgeSkew: 0.22, jetEdgeHz: 1800, jetHiss: 22.5, jetHissHz: 2600 };
const VW_COPELAND_D_RAW_PEAK = 208000;   // 147000 before the jet's own sound, times its rise in average level (1.41), so it is no louder

// Ivory tabor pipe in D by Potter, English fingering (three-hole pipe; Norm 2026-12-14). Sized from photographs of
// the Potter ivory pipe in the Library of Congress (Dayton C. Miller Collection, DCM 1339): front holes 41.1 and
// 62.0 mm from the foot, labium ~279 mm from the foot, window ~8 mm wide. The thumb hole isn't visible, so its place
// and the three hole sizes were fitted (tune/three_hole_pipe.js). Straight 8.0 mm bore from Norm's bore:length
// ratios, 3 mm walls at the holes. Holes in bore order from the window: thumb (back), index (L1), middle (L2).
// Played from the 2nd harmonic: D6 E F# G | A6 B C#7 D7 | E7 F# G7 (A7 all closed at the top).
// See docs/results/2026-12-10-three-hole-pipe.md.
const VW_TABOR_D = { length: 277.93, fromFoot: [77.54, 63.37, 39.63], dia: [4.99, 6.48, 6.34], bore: 8.0, wall: 3.0,
  window: [2.4, 8.0, 1.5] };   // mm; window length, width, labium wall
function vwTaborPipeD() {
  const t = VW_TABOR_D, mm = (v) => v / 1000;
  return {
    boreRadius: mm(t.bore / 2), length: mm(t.length),
    holePos: t.fromFoot.map((p) => mm(t.length - p)), holeRadius: t.dia.map((d) => mm(d / 2)), chimney: t.dia.map(() => mm(t.wall)),
    windowLength: mm(t.window[0]), windowWidth: mm(t.window[1]), windowWall: mm(t.window[2]), windowScale: 1.0,
  };
}
// Its sound (2026-12-14, Norm: the first clip was shrill and a little unstable; the real pipe "played pretty
// sweetly", and ivory has an extremely smooth, dense bore): the generationDWall jet below, with full physical wall
// losses all the time, whatever the page's wall mode (ownVoice). rawGain matches its loudest notes to the whistles'.
// jetGain -20 (2026-12-19, was -12.5645, Norm: the pipes took a while to speak): a stronger jet drive makes the note build
// about three times faster (galoubet low D 260 -> 70 ms); tuning, breath bands and the balance between notes are unchanged.
const VW_TABOR_D_SETTINGS = { dispersion: 0.996712, jetRatio: 0.838098, jetGain: -20, jetOffset: 0.209474, jetStrouhal: 0.07977, wallLoss: 1,
  breathStart: 0.25, breathFrom: 0.28, breathLin: 1.05, breathQuad: 0.5491, outputPressure: true, jetOnset: 1 };   // Norm 2026-12-27: the lowest register, which nobody plays, takes no breath, and the higher ones get more; see docs/decisions.md
const VW_TABOR_D_RAW_PEAK = 84;   // raw model peak near the top of its range (G7 ~84, A7 ~79; window pressure out; 0.7 of the top for a louder dance pipe; x1.8 for jetGain -20)
// Chart: [note, pattern thumb-L1-L2 ('x' closed), breath band (fraction of 1500 Pa)] in scale order. Bands: an upward
// breath staircase per fingering at 96 kHz, the steps within 35 cents of the note around its scale breath. With
// breathPower 2 (2026-12-18) every pipe's bands are page breath: the square root of the model's pressure fraction,
// plus breathOffset 0.15 (2026-12-19). Since 2026-12-27 they are measured on the breath curve (breathStart and on), 0.01 apart.
const VW_TABOR_D_CHART = [
  ['D6', 'xxx', [0.25, 0.36]], ['E6', 'xxo', [0.25, 0.43]], ['F#6', 'xoo', [0.25, 0.49]], ['G6', 'ooo', [0.29, 0.54]],
  ['A6', 'xxx', [0.4, 0.57]], ['B6', 'xxo', [0.47, 0.66]], ['C#7', 'xoo', [0.53, 0.79]], ['D7', 'ooo', [0.57, 0.85]],
  ['D7', 'xxx', [0.61, 0.78]], ['E7', 'xxo', [0.71, 1.0]], ['F#7', 'xoo', [0.82, 1.03]], ['G7', 'ooo', [0.89, 1.02]],
  ['A7', 'xxx', [1.02, 1.17]],
];

// Kennedy 'Bampton' pipe (Sermon, Folk Music Journal 2021, Table 2: VWML, ex Kennedy family; the original the Louis
// copies were made from). Measured: sounding 277.0, holes from the foot 81.5 / 58.5 / 36.0, dia 5.5 / 6.0 / 6.0, bore
// 8.5 at the foot, wall 2.5, window 3.5 x 5.5 mm. Refit to play in tune (A = 440) near those holes; length and holes
// moved under 2.5 mm, the holes widened (the real pipe's F# is about 40 c flat, its whole tones narrow). Its longer
// window needs about twice the Potter's pressure, so 1.0 here is 3000 Pa; the page's breath bands come out much the same.
const VW_TABOR_KENNEDY = { length: 276.05, fromFoot: [81.08, 60.93, 35.36], dia: [4.0, 7.26, 7.1], bore: 8.5, wall: 2.5,
  window: [3.5, 5.5, 1.5] };   // mm
function vwTaborPipeKennedy() {
  const t = VW_TABOR_KENNEDY, mm = (v) => v / 1000;
  return {
    boreRadius: mm(t.bore / 2), length: mm(t.length),
    holePos: t.fromFoot.map((p) => mm(t.length - p)), holeRadius: t.dia.map((d) => mm(d / 2)), chimney: t.dia.map(() => mm(t.wall)),
    windowLength: mm(t.window[0]), windowWidth: mm(t.window[1]), windowWall: mm(t.window[2]), windowScale: 1.0,
  };
}
const VW_TABOR_KENNEDY_SETTINGS = Object.assign({}, VW_TABOR_D_SETTINGS, { maxPressurePa: 3000, breathQuad: 0.4388 });
const VW_TABOR_KENNEDY_RAW_PEAK = 122;   // raw model peak near the top of its range (G7 ~74, A7 ~116; window pressure out; 0.7 of the top for a louder dance pipe; x1.8 for jetGain -20)
// Chart: as the Potter's; bands by the same staircase (fraction of this pipe's 3000 Pa).
const VW_TABOR_KENNEDY_CHART = [
  ['D6', 'xxx', [0.25, 0.37]], ['E6', 'xxo', [0.25, 0.43]], ['F#6', 'xoo', [0.27, 0.51]], ['G6', 'ooo', [0.29, 0.55]],
  ['A6', 'xxx', [0.41, 0.57]], ['B6', 'xxo', [0.47, 0.67]], ['C#7', 'xoo', [0.54, 0.77]], ['D7', 'ooo', [0.58, 0.84]],
  ['D7', 'xxx', [0.62, 0.78]], ['E7', 'xxo', [0.71, 0.92]], ['F#7', 'xoo', [0.8, 1.12]], ['G7', 'ooo', [0.87, 1.13]],
  ['A7', 'xxx', [1.04, 1.17]],
];

// Willow flute in D (Norwegian seljefløyte, Swedish sälgflöjt / videflöjt; Norm 2026-12-16): no finger holes. Breath
// picks the harmonic; a finger over the foot (the WARBL bell sensor) stops the end, giving the odd harmonics of a pipe
// an octave lower, which fall between the open ones: D5 A5 D6 F#6 A6 C7 D7 E7 F#7 open, A4 F#5 C6 E6 G#6 B6 C#7 D#7 F7
// G7 stopped (natural tuning: the 7th, 11th and 13th harmonics sit well off equal temperament). Typical sizes until
// Bergelt's own figures arrive: 565 mm window to foot, a straight 14 mm bore (about 1:40), window 5 x 10 mm.
// Bark is rough inside, so full wall losses; they also keep the stopped series clean up the top harmonics. Its window
// needs about twice the whistles' pressure, so its breath reaches 3750 Pa at the pad's top (1.25). See docs/results/2026-12-16-willow-flute.md.
const VW_WILLOW_D = { length: 565, bore: 14, window: [5.0, 10.0, 2.0] };   // mm; window length, width, labium wall
function vwWillowFluteD() {
  const t = VW_WILLOW_D, mm = (v) => v / 1000;
  return { boreRadius: mm(t.bore / 2), length: mm(t.length), holePos: [], holeRadius: [], chimney: [],
    windowLength: mm(t.window[0]), windowWidth: mm(t.window[1]), windowWall: mm(t.window[2]), windowScale: 1.0 };
}
// Breath sets the jet's speed (Norm 2026-12-19: wider breath for the low notes): pressure goes with breath squared, so each
// harmonic, which needs a jet speed in step with its pitch, gets about the same share of the WARBL's breath. Linear, the
// low notes sat in the bottom 30 to 90 Pa of mouth pressure. 2400 Pa at breath 1 keeps the pad's top (1.25) at the
// same 3750 Pa as before, so the model plays exactly as it did; only where on the breath each note sits has changed.
const VW_WILLOW_D_SETTINGS = { maxPressurePa: 2400, breathPower: 2, wallLoss: 1 };
const VW_WILLOW_D_RAW_PEAK = 400;   // raw peaks: A4 7, D5 9, A6 141, E7 342, F7 718, G7 930; the loudest notes meet the soft limit, as the pipes do
// The bell sensor's coverage c -> the finger's cover of the foot, 1 - (1 - c)^4: an end only changes pitch when nearly
// covered (the open area left sets the slide), so this spreads the slide from open to stopped over the sensor.
const VW_WILLOW_FOOT_CURVE = [[0, 0], [0.2, 0.5904], [0.4, 0.8704], [0.5, 0.9375], [0.6, 0.9744], [0.7, 0.9919], [0.8, 0.9984],
  [0.85, 0.99949375], [0.9, 0.9999], [0.95, 0.99999375], [1, 1]];
// Chart: [note, foot ('o' open, 'x' stopped), breath band] in breath order; the harmonic in the comments. Bands: an upward
// breath staircase at 96 kHz, the steps where that harmonic sounds (measured as fractions of 3000 Pa, b, on 0.01 steps
// of 0.25 s; now on the squared breath, sqrt(1.25 b), the same pressures).
const VW_WILLOW_D_CHART = [
  ['A4', 'x', [0.158, 0.224]], ['D5', 'o', [0.194, 0.274]], ['F#5', 'x', [0.25, 0.335]], ['A5', 'o', [0.296, 0.403]],   // s3 o2 s5 o3
  ['C6', 'x', [0.354, 0.461]], ['D6', 'o', [0.418, 0.524]], ['E6', 'x', [0.474, 0.57]], ['F#6', 'o', [0.536, 0.632]],    // s7 o4 s9 o5
  ['G#6', 'x', [0.592, 0.689]], ['A6', 'o', [0.642, 0.75]], ['B6', 'x', [0.698, 0.806]], ['C7', 'o', [0.758, 0.866]],    // s11 o6 s13 o7
  ['C#7', 'x', [0.814, 0.922]], ['D7', 'o', [0.873, 1.006]], ['D#7', 'x', [0.929, 1.043]], ['E7', 'o', [1.012, 1.107]],  // s15 o8 s17 o9
  ['F7', 'x', [1.049, 1.167]], ['F#7', 'o', [1.112, 1.24]], ['G7', 'x', [1.173, 1.25]],                                // s19 o10 s21
];

// Willow flute in C (Norm 2026-12-17: "one in C based on the study"): the example flute of Bobinska & Buikis, "A
// mathematical model for a willow flute", 656 mm long and in C. The study gives no bore or window, so this is the D
// flute scaled up a whole tone (x 2^(2/12)): 634 mm window to foot (the study's 656 mm less about 22 mm of head above
// the window), a 15.7 mm bore, a 5.6 x 11.2 mm window. Scaled whole, it sounds every note a whole tone below the D
// flute at the same breath, so its chart is the D chart transposed, with the same bands and settings.
const VW_WILLOW_C = { length: 634, bore: 15.7, window: [5.6, 11.2, 2.2] };   // mm; window length, width, labium wall
function vwWillowFluteC() {
  const t = VW_WILLOW_C, mm = (v) => v / 1000;
  return { boreRadius: mm(t.bore / 2), length: mm(t.length), holePos: [], holeRadius: [], chimney: [],
    windowLength: mm(t.window[0]), windowWidth: mm(t.window[1]), windowWall: mm(t.window[2]), windowScale: 1.0 };
}
const VW_WILLOW_C_SETTINGS = VW_WILLOW_D_SETTINGS;
const VW_WILLOW_C_RAW_PEAK = 400;
const VW_WILLOW_C_CHART = [
  ['G4', 'x', [0.158, 0.224]], ['C5', 'o', [0.194, 0.274]], ['E5', 'x', [0.25, 0.335]], ['G5', 'o', [0.296, 0.403]],    // s3 o2 s5 o3
  ['Bb5', 'x', [0.354, 0.461]], ['C6', 'o', [0.418, 0.524]], ['D6', 'x', [0.474, 0.57]], ['E6', 'o', [0.536, 0.632]],    // s7 o4 s9 o5
  ['F#6', 'x', [0.592, 0.689]], ['G6', 'o', [0.642, 0.75]], ['A6', 'x', [0.698, 0.806]], ['Bb6', 'o', [0.758, 0.866]],   // s11 o6 s13 o7
  ['B6', 'x', [0.814, 0.922]], ['C7', 'o', [0.873, 1.006]], ['C#7', 'x', [0.929, 1.043]], ['D7', 'o', [1.012, 1.107]],   // s15 o8 s17 o9
  ['Eb7', 'x', [1.049, 1.167]], ['E7', 'o', [1.112, 1.24]], ['F7', 'x', [1.173, 1.25]],                                // s19 o10 s21
];

// Galoubet by M. Fabre, Barjols: Norm's own Provençal three-hole pipe, measured by him (2026-12-18): sounding length
// 285, holes from the foot thumb 92 / index 70 / middle 42.5, dia 6 / 6 / 7, straight 7 mm bore, outside 14.9 (wall at
// the holes 3.95), window 4.3 x 6.8 mm. His pipe plays 1135 Hz with all closed; the model from those sizes alone gives
// 1134 Hz. French fingering (tone, tone, tone), galoubet in A: all closed D6, A6 the tonic. Refit to play in tune at
// A = 440 (Norm: tune to A 440; his pipe's A is about 30 c low) near the measured holes; the bottom D stays about 40 c flat.
// Its longer window needs more pressure, so 1.0 here is 5000 Pa.
const VW_GALOUBET_FABRE = { length: 284.53, fromFoot: [89.79, 66.98, 44.58], dia: [6.9, 6.24, 5.53], bore: 7.0, wall: 3.95,
  window: [4.3, 6.8, 1.5] };   // mm
function vwGaloubetFabre() {
  const t = VW_GALOUBET_FABRE, mm = (v) => v / 1000;
  return {
    boreRadius: mm(t.bore / 2), length: mm(t.length),
    holePos: t.fromFoot.map((p) => mm(t.length - p)), holeRadius: t.dia.map((d) => mm(d / 2)), chimney: t.dia.map(() => mm(t.wall)),
    windowLength: mm(t.window[0]), windowWidth: mm(t.window[1]), windowWall: mm(t.window[2]), windowScale: 1.0,
  };
}
const VW_GALOUBET_FABRE_SETTINGS = Object.assign({}, VW_TABOR_D_SETTINGS, { maxPressurePa: 5000, breathFrom: 0.31, breathLin: 1.45, breathQuad: 0.092 });
const VW_GALOUBET_FABRE_RAW_PEAK = 131;   // raw model peak near the top of its range (F#7 ~100, A7 ~130; window pressure out; 0.7 of the top for a louder dance pipe; x1.8 for jetGain -20)
// Chart: French fingering; bands by the same staircase (page breath; pressure fraction of 5000 Pa = (breath - 0.15) squared),
// except F#7, where a tongued start above about page 0.95 jumps to A#7, so its band is the tongued one. Now on the breath curve.
const VW_GALOUBET_FABRE_CHART = [
  ['D6', 'xxx', [0.25, 0.34]], ['E6', 'xxo', [0.25, 0.44]], ['F#6', 'xoo', [0.25, 0.54]], ['G#6', 'ooo', [0.29, 0.63]],
  ['A6', 'xxx', [0.41, 0.64]], ['B6', 'xxo', [0.49, 0.75]], ['C#7', 'xoo', [0.57, 0.88]], ['D7', 'xxx', [0.67, 0.8]],
  ['E7', 'xxo', [0.79, 1.02]], ['F#7', 'xoo', [0.91, 0.95]], ['G#7', 'ooo', [1.02, 1.25]], ['A7', 'xxx', [1.04, 1.25]],
];

// Authentic versions (Norm 2026-12-18: an "authentic" version beside the A 440 one): the measured sizes as they are,
// no refit, so each plays at its own pitch with its own temperament. Same jet settings and pressure scale as its twin.
function vwPipeGeometry(t) {
  const mm = (v) => v / 1000;
  return {
    boreRadius: mm(t.bore / 2), length: mm(t.length),
    holePos: t.fromFoot.map((p) => mm(t.length - p)), holeRadius: t.dia.map((d) => mm(d / 2)), chimney: t.dia.map(() => mm(t.wall)),
    windowLength: mm(t.window[0]), windowWidth: mm(t.window[1]), windowWall: mm(t.window[2]), windowScale: 1.0,
  };
}
// Galoubet as Norm measured it. All closed 1134 Hz (his pipe 1135). Against A = 432 (his pipe's A is about 30 c low)
// the model plays D6 -19, E6 +34, F#6 +36, G#6 +33, A6 +10, B6 +40, C#7 +41, D7 +10 c; his recording, against the same
// A, about -15, +14, +49, +32, 0, +28, +32, 0. No G#7: all open above E7 the model jumps straight to a sharp A7.
const VW_GALOUBET_FABRE_MEASURED = { length: 285.0, fromFoot: [92.0, 70.0, 42.5], dia: [6.0, 6.0, 7.0], bore: 7.0, wall: 3.95,
  window: [4.3, 6.8, 1.5] };   // mm
const vwGaloubetFabreMeasured = () => vwPipeGeometry(VW_GALOUBET_FABRE_MEASURED);
const VW_GALOUBET_FABRE_MEASURED_RAW_PEAK = 100;   // raw model peak near the top of its range (F#7 ~104, A7 ~100; window pressure out; 0.7 of the top for a louder dance pipe; x1.8 for jetGain -20)
const VW_GALOUBET_FABRE_MEASURED_CHART = [
  ['D6', 'xxx', [0.25, 0.34]], ['E6', 'xxo', [0.25, 0.44]], ['F#6', 'xoo', [0.25, 0.53]], ['G#6', 'ooo', [0.29, 0.62]],
  ['A6', 'xxx', [0.4, 0.63]], ['B6', 'xxo', [0.49, 0.74]], ['C#7', 'xoo', [0.58, 0.85]], ['D7', 'xxx', [0.66, 0.8]],
  ['E7', 'xxo', [0.78, 1.09]], ['F#7', 'xoo', [0.89, 1.07]], ['A7', 'xxx', [1.08, 1.25]],
];
// Kennedy 'Bampton' pipe at Sermon's measured sizes. Against A = 440 the model plays D6 -24, E6 -31, F#6 -61, G6 +14,
// A6 -2, B6 -20, C#7 -52, D7 +8, E7 -15, F#7 -54, G7 +1, A7 +25 c: narrow whole tones and a flat F# and C#, as Sermon
// describes the real pipe (its F# about 40 c flat).
const VW_TABOR_KENNEDY_MEASURED = { length: 277.0, fromFoot: [81.5, 58.5, 36.0], dia: [5.5, 6.0, 6.0], bore: 8.5, wall: 2.5,
  window: [3.5, 5.5, 1.5] };   // mm
const vwTaborPipeKennedyMeasured = () => vwPipeGeometry(VW_TABOR_KENNEDY_MEASURED);
const VW_TABOR_KENNEDY_MEASURED_RAW_PEAK = 111;   // raw model peak near the top of its range (G7 ~53, A7 ~108; window pressure out; 0.7 of the top for a louder dance pipe; x1.8 for jetGain -20)
const VW_TABOR_KENNEDY_MEASURED_CHART = [
  ['D6', 'xxx', [0.25, 0.37]], ['E6', 'xxo', [0.25, 0.43]], ['F#6', 'xoo', [0.25, 0.48]], ['G6', 'ooo', [0.3, 0.56]],
  ['A6', 'xxx', [0.41, 0.58]], ['B6', 'xxo', [0.47, 0.65]], ['C#7', 'xoo', [0.52, 0.75]], ['D7', 'ooo', [0.58, 0.89]],
  ['D7', 'xxx', [0.62, 0.77]], ['E7', 'xxo', [0.7, 0.95]], ['F#7', 'xoo', [0.78, 1.05]], ['G7', 'ooo', [0.93, 1.07]],
  ['A7', 'xxx', [1.02, 1.22]],
];

// Instruments on the play page. holes: how many of the page's seven finger holes (L1 L2 L3 R1 R2 R3 R4) it uses.
// sensors (pipes): the WARBL sensor that plays each model hole, in bore order ('T' the thumb); pipeChart: its notes.
// ownVoice: plays its own settings and rawGain in every page wall mode.
const VW_INSTRUMENTS = {
  generationD: { name: 'Generation D', geometry: vwGenerationD, holes: 6, settings: VW_GENERATION_D_SETTINGS, rawGain: 1100 / VW_GENERATION_D_RAW_PEAK },
  generationDLowC: { name: 'Generation D + low C (R4)', geometry: vwGenerationDLowC, holes: 7, settings: VW_GENERATION_D_SETTINGS, rawGain: 1100 / VW_GENERATION_D_RAW_PEAK },
  copelandD: { name: 'Copeland D', geometry: vwCopelandD, holes: 6, settings: Object.assign({}, VW_GENERATION_D_SETTINGS, VW_COPELAND_D_VOICE),
    rawGain: 1100 / VW_COPELAND_D_RAW_PEAK },
  taborPipeD: { name: 'Ivory tabor pipe in D, by Potter (English fingering)', geometry: vwTaborPipeD, holes: 2,
    sensors: ['T', 'L1', 'L2'], pipeChart: VW_TABOR_D_CHART, settings: VW_TABOR_D_SETTINGS, ownVoice: true,
    rawGain: 1100 / VW_TABOR_D_RAW_PEAK, midiNote: 93, tracker: { fmin: 900, fmax: 4000 } },
  taborPipeKennedy: { name: "Kennedy 'Bampton' pipe in D, A 440 (English fingering)", geometry: vwTaborPipeKennedy, holes: 2,
    sensors: ['T', 'L1', 'L2'], pipeChart: VW_TABOR_KENNEDY_CHART, settings: VW_TABOR_KENNEDY_SETTINGS, ownVoice: true,
    rawGain: 1100 / VW_TABOR_KENNEDY_RAW_PEAK, midiNote: 93, tracker: { fmin: 900, fmax: 4000 } },
  taborPipeKennedyMeasured: { name: "Kennedy 'Bampton' pipe in D, authentic (English fingering)", geometry: vwTaborPipeKennedyMeasured, holes: 2,
    sensors: ['T', 'L1', 'L2'], pipeChart: VW_TABOR_KENNEDY_MEASURED_CHART, settings: VW_TABOR_KENNEDY_SETTINGS, ownVoice: true,
    rawGain: 1100 / VW_TABOR_KENNEDY_MEASURED_RAW_PEAK, midiNote: 93, tracker: { fmin: 900, fmax: 4000 } },
  galoubetFabre: { name: 'Galoubet in A, by M. Fabre, A 440 (French fingering)', geometry: vwGaloubetFabre, holes: 2,
    sensors: ['T', 'L1', 'L2'], pipeChart: VW_GALOUBET_FABRE_CHART, settings: VW_GALOUBET_FABRE_SETTINGS, ownVoice: true,
    rawGain: 1100 / VW_GALOUBET_FABRE_RAW_PEAK, midiNote: 93, tracker: { fmin: 900, fmax: 4000 } },
  galoubetFabreMeasured: { name: 'Galoubet in A, by M. Fabre, authentic (French fingering)', geometry: vwGaloubetFabreMeasured, holes: 2,
    sensors: ['T', 'L1', 'L2'], pipeChart: VW_GALOUBET_FABRE_MEASURED_CHART, settings: VW_GALOUBET_FABRE_SETTINGS, ownVoice: true,
    rawGain: 1100 / VW_GALOUBET_FABRE_MEASURED_RAW_PEAK, midiNote: 93, tracker: { fmin: 900, fmax: 4000 } },
  // foot: the WARBL sensor that covers the foot and its curve; no finger holes (sensors empty).
  willowFluteD: { name: 'Willow flute in D (seljefløyte)', geometry: vwWillowFluteD, holes: 0,
    sensors: [], foot: { sensor: 'B', curve: VW_WILLOW_FOOT_CURVE }, pipeChart: VW_WILLOW_D_CHART, settings: VW_WILLOW_D_SETTINGS,
    ownVoice: true, rawGain: 1100 / VW_WILLOW_D_RAW_PEAK, midiNote: 86, tracker: { fmin: 380, fmax: 4000 } },
  willowFluteC: { name: 'Willow flute in C (seljefløyte)', geometry: vwWillowFluteC, holes: 0,
    sensors: [], foot: { sensor: 'B', curve: VW_WILLOW_FOOT_CURVE }, pipeChart: VW_WILLOW_C_CHART, settings: VW_WILLOW_C_SETTINGS,
    ownVoice: true, rawGain: 1100 / VW_WILLOW_C_RAW_PEAK, midiNote: 84, tracker: { fmin: 340, fmax: 3600 } },
};

// Build a whistle for a page mode: 'off' Generation D, 'release' Generation D with wall losses only in
// note tails, 'retuned' the generationDWall preset. inst: a VW_INSTRUMENTS key (default Generation D);
// the wall-loss and jet settings are the same for every whistle (an ownVoice instrument keeps its own).
function vwMakeVariant(mode, sampleRate, inst = 'generationD') {
  if (VW_INSTRUMENTS[inst].make) return VW_INSTRUMENTS[inst].make(sampleRate);   // other engines (web/reed-model.js)
  const I = VW_INSTRUMENTS[inst];
  if (I.ownVoice) return { w: new VwWhistle(I.geometry(), Object.assign({ sampleRate }, I.settings)), rawGain: I.rawGain };   // the pipe
  const p = mode === 'retuned' ? VW_PRESETS.generationDWall : VW_PRESETS.generationD;
  // settings: the instrument file's air and jet values (web/instrument-loader.js); the preset's refit overrides them.
  const w = new VwWhistle(VW_INSTRUMENTS[inst].geometry(), Object.assign({ sampleRate }, VW_INSTRUMENTS[inst].settings, p.settings));
  if (mode === 'release') w.setWallLoss(1, true);
  // An instrument's own output scale (its file's target_peak / raw_peak; 1 for files written before 2026-12-19) on the preset's.
  return { w, rawGain: p.rawGain * (mode !== 'retuned' && I.rawGain ? I.rawGain : 1) };
}

// The same instrument as vwMakeVariant, as plain numbers for the iPad app's native engine (vw_engine.h):
// params by name (geometry and settings, booleans as 0/1), holes [pos, radius, chimney] in metres, the
// output gain and the wall-loss mode (1: wall losses in note tails only). Reed instruments: { text } for
// vw_engine_load (e.native, web/instrument-loader.js). null for engines it doesn't have.
function vwNativeSpec(mode, inst = 'generationD') {
  const e = VW_INSTRUMENTS[inst];
  if (!e) return null;
  if (e.make) return e.native ? { text: e.native() } : null;
  // An ownVoice instrument (the pipe) keeps its own settings, wall losses and gain in every page mode.
  const p = e.ownVoice ? { settings: {}, rawGain: e.rawGain } : mode === 'retuned' ? VW_PRESETS.generationDWall : VW_PRESETS.generationD;
  const g = e.geometry(), s = Object.assign({}, VW_DEFAULT_SETTINGS, e.settings, p.settings);
  delete s.sampleRate;
  const params = {};
  for (const [k, v] of Object.entries(Object.assign({}, g, s))) {
    const x = typeof v === 'boolean' ? (v ? 1 : 0) : v;
    if (typeof x === 'number' && Number.isFinite(x)) params[k] = x;
  }
  const holes = g.holePos.map((x, i) => [x, g.holeRadius[i], g.chimney[i]]);
  // A conical bore (engine 1.12.0): its profile's points.
  if (vwTapered(g)) g.profile.forEach(([x, r], i) => { params['profileX' + i] = x; params['profileR' + i] = r; });
  if (s.jetRamp) s.jetRamp.forEach((v, i) => { params['jetRamp' + i] = v; });
  // A pipe: the WARBL sensor of each hole (0 thumb, 1-7 L1-R4), so the app can finger it from the WARBL itself.
  if (e.sensors) e.sensors.forEach((sn, i) => { params['sensor' + i] = ['T', 'L1', 'L2', 'L3', 'R1', 'R2', 'R3', 'R4'].indexOf(sn); });
  // A stopped foot (the willow flute): its sensor (8 the bell) and the curve from its coverage to the finger's cover.
  // The page then sends the foot's openness after the holes'.
  if (e.foot) {
    params.footSensor = ['T', 'L1', 'L2', 'L3', 'R1', 'R2', 'R3', 'R4', 'B'].indexOf(e.foot.sensor);
    e.foot.curve.forEach(([x, y], i) => { params['footX' + i] = x; params['footY' + i] = y; });
  }
  // A whistle's own output scale on the preset's, as vwMakeVariant (engine 1.6.0, Generation D's refit jet).
  const rawGain = e.ownVoice ? p.rawGain : p.rawGain * (mode !== 'retuned' && e.rawGain ? e.rawGain : 1);
  return { params, holes, rawGain, wall: mode === 'release' && !e.ownVoice ? 1 : 0, wallScale: 1 };
}

if (typeof module !== 'undefined') module.exports = { VW_COPELAND_D_VOICE, VW_COPELAND_D, VW_COPELAND_D_RAW_PEAK, vwCopelandD, VW_TAPER_STEP, VW_MAX_SEGMENTS, vwRadiusAt, vwTaperNodes, VW_GENERATION_D_SETTINGS, VW_GENERATION_D_RAW_PEAK, VW_WILLOW_C, VW_WILLOW_C_SETTINGS, VW_WILLOW_C_RAW_PEAK, VW_WILLOW_C_CHART, vwWillowFluteC, VW_WILLOW_D, VW_WILLOW_D_SETTINGS, VW_WILLOW_D_RAW_PEAK, VW_WILLOW_FOOT_CURVE, VW_WILLOW_D_CHART, vwWillowFluteD, VW_FOOT_SEAL, VW_FOOT_ABSORB, VW_FOOT_RAMP_MS, VW_FOOT_HOLD_MS, VW_TABOR_D, VW_TABOR_D_SETTINGS, VW_TABOR_D_RAW_PEAK, VW_TABOR_D_CHART, vwTaborPipeD, VW_TABOR_KENNEDY, VW_TABOR_KENNEDY_SETTINGS, VW_TABOR_KENNEDY_RAW_PEAK, VW_TABOR_KENNEDY_CHART, vwTaborPipeKennedy, VW_GALOUBET_FABRE, VW_GALOUBET_FABRE_SETTINGS, VW_GALOUBET_FABRE_RAW_PEAK, VW_GALOUBET_FABRE_CHART, vwGaloubetFabre, VW_GALOUBET_FABRE_MEASURED, VW_GALOUBET_FABRE_MEASURED_RAW_PEAK, VW_GALOUBET_FABRE_MEASURED_CHART, vwGaloubetFabreMeasured, VW_TABOR_KENNEDY_MEASURED, VW_TABOR_KENNEDY_MEASURED_RAW_PEAK, VW_TABOR_KENNEDY_MEASURED_CHART, vwTaborPipeKennedyMeasured, vwPipeGeometry, vwFingerStep, vwFingerSteps, VW_FINGER_MS, VW_TAIL, VW_TAIL_MS, VwWhistle, vwGenerationD, vwGenerationDLowC, VW_INSTRUMENTS, VW_DEFAULT_SETTINGS, VW_MAX_HOLES, VW_HOLE_LEAK, vwFitWallLoss, VW_PRESETS, vwMakeVariant, vwNativeSpec };
