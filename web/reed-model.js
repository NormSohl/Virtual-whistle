// JavaScript port of dsp/reed.hpp (reed exciter + reed instrument), plus the duduk's control layer for
// the play page (VwDuduk: breath map, lip bends). Kept line-for-line close to the C++ so the two can be
// checked against each other (tests/test_duduk_js.py renders the same control script with both).
// Needs web/whistle-model.js loaded first (VwDelay, VwBiquad, VwOnePole, VwDc, vwFitWallLoss).

// Tonehole junction filter, as designToneHole in dsp/whistle.hpp (radiation on).
function vwDesignToneHole(filt, o, a, b, t, c, fs) {
  const Sb = Math.PI * a * a, Sh = Math.PI * b * b;
  const ti = (br) => { const d = br / a; return br * (0.82 - 0.193 * d - 1.09 * d * d + 1.27 * d ** 3 - 0.71 * d ** 4); };
  const tauC = (Sh / Sb) * (t + ti(b)) / c;
  const oo = o <= 1e-4 ? 0 : o;
  const bo = b * Math.sqrt(oo), So = Math.PI * bo * bo;
  const A = So / Sb, tauI = (t + ti(bo)) / c, tauR = 0.61 * bo / c;
  const t1 = tauI + tauR, t2 = tauI * tauR;
  const leak = 2 * t1 * VW_HOLE_LEAK;
  const a0 = Math.max(A, leak), b0 = Math.max(0, leak - A);
  filt.setAnalog(b0, 2 * t1, 2 * t2, a0, 2 * t1 + A * tauR, 2 * t2 + (1 - oo) * tauC * t1, fs);
}

// Three-equation reed (Maugeais & Dalmont 2024), flow and bore solved in closed form; reed cavity as a
// trapezoidal compliance. p: {opening, stiffness, freqHz, q, width} (SI).
class VwReedExciter {
  constructor(p, z0, rho, fs) {
    this.p = p; this.z0 = z0; this.rho = rho; this.fs = fs;
    this.sqrt2rho = Math.sqrt(2 / rho);
    this.setScales(1, 1);
    this.setCavity(0);
    this.y1 = 0; this.y2 = 0; this.dp1 = 0; this.u = 0; this.pmp = 0;
  }
  setScales(openScale, freqScale) {
    this.h0 = this.p.opening * (openScale > 0 ? openScale : 0);
    const w = 2 * Math.PI * this.p.freqHz * (freqScale > 0.01 ? freqScale : 0.01), fs = this.fs;
    const A = fs * fs / (w * w), B = fs / (2 * this.p.q * w), c0 = A + B;
    this.k1 = (2 * A - 1) / c0; this.k2 = (B - A) / c0; this.kp = -1 / (this.p.stiffness * c0);
  }
  setCavity(travelSeconds) {
    this.zc = travelSeconds > 0 ? travelSeconds : 0;
    this.alpha = 1 / (1 + 2 * this.fs * this.zc);
    this.pc1 = 0; this.dc1 = 0;
  }
  closingPressure() { return this.p.stiffness * this.p.opening; }
  process(pm, a) {
    let y = this.k1 * this.y1 + this.k2 * this.y2 + this.kp * this.dp1;
    if (y < -this.h0) y = -this.h0;
    this.y2 = this.y1; this.y1 = y;
    const h = this.h0 + y;
    const base = this.alpha * (2 * a + this.zc * (2 * this.fs * this.pc1 + this.dc1));
    const zEff = this.alpha * this.z0;
    const q = pm - base;
    let dp, u;
    if (h <= 0) { dp = q; u = 0; }
    else {
      const W = this.p.width * h, beta = zEff * W * this.sqrt2rho, aq = Math.abs(q);
      const s = 0.5 * (Math.sqrt(beta * beta + 4 * aq) - beta);
      dp = q >= 0 ? s * s : -s * s;
      u = (q >= 0 ? 1 : -1) * W * s * this.sqrt2rho;
    }
    this.dp1 = dp; this.u = u;
    const p = base + zEff * u;
    const dpdt = 2 * this.fs * (p - this.pc1) - this.dc1;
    this.pc1 = p; this.dc1 = dpdt; this.pmp = p;
    return p - a;
  }
}

const VW_REED_DEFAULT = { opening: 0.0003, stiffness: 15.0e6, freqHz: 480, q: 3.3, width: 0.018 };
const VW_MAX_REED_HOLES = 12;

// g: {boreRadius, length, reedLength, reedVolume, holePos[n], holeRadius[n], chimney[n]} (metres, positions
// from the top of the body). s: {sampleRate, tempC, dispersion, wallLoss, noise}.
class VwReedInstrument {
  constructor(g, rp = VW_REED_DEFAULT, s = {}) {
    this.g = g;
    this.s = Object.assign({ sampleRate: 96000, tempC: 30, dispersion: 0.991, wallLoss: 1, noise: 0 }, s);
    const S = this.s;
    this.c = 331.3 * Math.sqrt((S.tempC + 273.15) / 273.15) * S.dispersion;
    this.rho = 1.2041 * 293.15 / (S.tempC + 273.15);
    this.z0 = this.rho * this.c / (Math.PI * g.boreRadius * g.boreRadius);
    this.nh = Math.min(VW_MAX_REED_HOLES, g.holePos.length);
    const x = [0, ...g.holePos.slice(0, this.nh).map((p) => g.reedLength + p), g.reedLength + g.length];
    this.segLen = []; this.segDelay = []; this.right = []; this.left = [];
    for (let k = 0; k < this.nh + 1; k++) {
      const d = (x[k + 1] - x[k]) / this.c * S.sampleRate;
      if (!(d >= 2 && d <= 1021)) throw new Error(`VwReedInstrument: segment ${k} is ${d.toFixed(2)} samples of travel; needs 2+ (sample rate too low?)`);
      this.segLen.push(x[k + 1] - x[k]); this.segDelay.push(d);
      this.right.push(new VwDelay(1024)); this.left.push(new VwDelay(1024));
    }
    this.wallR = Array.from({ length: this.nh + 1 }, () => new VwOnePole());
    this.wallL = Array.from({ length: this.nh + 1 }, () => new VwOnePole());
    if (S.wallLoss > 0) for (let k = 0; k < this.nh + 1; k++) {
      const f = vwFitWallLoss(this.segLen[k], g.boreRadius, S.wallLoss, S.sampleRate);
      for (const flt of [this.wallR[k], this.wallL[k]]) { flt.k = f.k; flt.a = f.a; flt.b = f.b; }
    }
    this.holeFilt = Array.from({ length: this.nh }, () => new VwBiquad());
    this.open = new Float64Array(this.nh);
    for (let i = 0; i < this.nh; i++) this.setOpenness(i, 0, true);
    this.footFilt = new VwBiquad();
    const a = g.boreRadius, tl = a / this.c, tauA = 0.1133 * a / this.c;
    this.footFilt.setAnalog(-1, tauA, 0, 1, tauA + tl, tauA * tl, S.sampleRate);
    this.reed = new VwReedExciter(rp, this.z0, this.rho, S.sampleRate);
    this.reed.setCavity(g.reedVolume / this.c);
    this.out = new VwDc(); this.lastU = 0; this.breath = 0;
    this.noise = 22222 >>> 0;
    this.rOut = new Float64Array(this.nh + 1); this.lOut = new Float64Array(this.nh + 1);
  }
  setBreath(b) { this.breath = b < 0 ? 0 : b; }
  setEmbouchure(openScale, freqScale) { this.reed.setScales(openScale, freqScale); }
  setOpenness(i, o, force = false) {
    if (i < 0 || i >= this.nh) return;
    o = Math.min(1, Math.max(0, o));
    if (!force && Math.abs(o - this.open[i]) < 1e-4) return;
    this.open[i] = o;
    vwDesignToneHole(this.holeFilt[i], o, this.g.boreRadius, this.g.holeRadius[i], this.g.chimney[i], this.c, this.s.sampleRate);
  }
  white() {
    let n = this.noise;
    n ^= n << 13; n >>>= 0; n ^= n >>> 17; n ^= n << 5; n >>>= 0;
    this.noise = n;
    return n * (2 / 4294967295) - 1;
  }
  process() {
    const nh = this.nh, rOut = this.rOut, lOut = this.lOut, wall = this.s.wallLoss > 0;
    for (let k = 0; k < nh + 1; k++) {
      rOut[k] = this.right[k].read(this.segDelay[k]);
      lOut[k] = this.left[k].read(this.segDelay[k]);
      if (wall) { rOut[k] = this.wallR[k].process(rOut[k]); lOut[k] = this.wallL[k].process(lOut[k]); }
    }
    let pm = this.breath * this.reed.closingPressure();
    if (this.s.noise > 0) pm *= 1 + this.s.noise * this.white();
    this.right[0].write(this.reed.process(pm, lOut[0]));
    let uOut = 0;
    for (let i = 0; i < nh; i++) {
      const a = rOut[i], b = lOut[i + 1];
      const pJ = this.holeFilt[i].process(a + b);
      this.left[i].write(pJ - a);
      this.right[i + 1].write(pJ - b);
      uOut += a + b - pJ;
    }
    const aFoot = rOut[nh], refl = this.footFilt.process(aFoot);
    this.left[nh].write(refl);
    uOut += aFoot - refl;
    const y = this.out.process(uOut - this.lastU);
    this.lastU = uOut;
    return y;
  }
}

// ---------------------------------------------------------------- the A duduk (tune/presets/duduk_a.json)
// Geometry: Maugeais & Dalmont (2024) Fig. 1; reed channel/cavity, hole sizes and shifts fitted with the
// C++ model (tune/fit_duduk.py); lip table from tune/duduk_lip.py. tests/test_duduk_js.py checks these
// numbers against the preset file.
const VW_DUDUK_A = {
  reedLength: 53.0, reedVolume: 63.92,
  holePos: [45.0, 57.3, 79.2, 111.2, 143.2, 170.7, 201.2, 231.7, 260.1, 297.6],
  holeDia: [9.538, 11.5, 9.718, 11.5, 8.784, 11.5, 10.947, 6.792, 11.5, 9.905],
  holeShift: [0.0, -0.43, 0.0, 0.0, 0.0, -4.51, 0.0, 0.0, -1.77, 0.0],
  // F_r scale giving -50/-100/-150/-200 cents of bend, per natural fingering (0 = all closed .. 10 = all open)
  lipDepths: [50, 100, 150, 200],
  lipFreqScale: [[0.5076, 0.4601, 0.4166, 0.3754], [0.5748, 0.5193, 0.4695, 0.4229], [0.6562, 0.5927, 0.5348, 0.4807],
    [0.7007, 0.6328, 0.5703, 0.5122], [0.7963, 0.7169, 0.6425, 0.5755], [0.8797, 0.7847, 0.6983, 0.625],
    [0.8863, 0.7856, 0.6997, 0.6277], [0.8824, 0.7859, 0.7031, 0.6301], [0.8893, 0.7914, 0.7128, 0.6707],
    [0.8818, 0.8101, 0.7691, 0.7395], [0.8974, 0.8433, 0.807, 0.7828]],
  rawPeak: 136.2252,
};
// ---------------------------------------------------------------- the extended duduk (tune/presets/duduk_x.json)
// Same reed and 12 mm bore; played with 7 front fingers + thumb, no lower back hole (hole 10 stays closed),
// accidentals by cross-fingering. Small holes make the forks work, so hole sizes/positions, reed and body
// length are refitted (tune/fit_duduk_x.py) to the natural scale plus five forks; lip table from
// tune/duduk_lip.py. tests/test_duduk_js.py checks these numbers against the preset file.
const VW_DUDUK_X = {
  reedLength: 58.3, reedVolume: 68.95, length: 355.34,
  holePos: [45.0, 57.3, 79.2, 111.2, 143.2, 170.7, 201.2, 231.7, 260.1, 297.6],
  holeDia: [7.089, 7.613, 6.307, 5.36, 6.853, 4.731, 4.811, 6.035, 7.33, 9.905],
  holeShift: [-11.53, -15.52, -16.82, -24.29, -14.41, -33.93, -24.21, -5.42, -15.62, 0.0],
  lipDepths: [50, 100, 150, 200],
  lipFreqScale: [[0.5247, 0.4737, 0.4277, 0.3848], [0.5945, 0.5358, 0.4815, 0.4326], [0.6894, 0.6165, 0.5508, 0.4937], [0.7352, 0.6544, 0.5839, 0.5222], [0.8271, 0.7329, 0.6503, 0.5816], [0.8758, 0.7717, 0.6854, 0.6133], [0.8708, 0.7688, 0.6854, 0.6141], [0.8804, 0.7827, 0.6988, 0.6265], [0.8879, 0.7875, 0.7092, 0.669], [0.8794, 0.8083, 0.7679, 0.7393], [0.8959, 0.8418, 0.8052, 0.783]],
  // Forks get their own lip rows (each plays ~a semitone below its top open hole's natural note), keyed by
  // the ten holes 'x' closed / 'o' open
  lipFork: { xxxxxxoxxx: [0.7541, 0.6394, 0.5766, 0.5202], xxxxxoxxxx: [0.8354, 0.7269, 0.6425, 0.5716], xxxoxxxxxx: [0.8593, 0.7469, 0.6443, 0.5785], xxoxxxxxxx: [0.8809, 0.7798, 0.6894, 0.6389], xoxxxxxxxx: [0.8751, 0.7776, 0.7299, 0.6972] },
  rawPeak: 135.6956,
  // Fingering chart: concert name, thumb (x covered / h half / o off) + L1 L2 L3 R1 R2 R3 R4 (1 = closed)
  chart: [['E3', 'x1111111'], ['G#3', 'x1111110'], ['A3', 'x1111100'], ['A#3', 'x1111011'], ['B3', 'x1111000'], ['C4', 'x1110111'], ['C#4', 'x1110000'], ['D4', 'x1100000'], ['D#4', 'x1011111'], ['E4', 'x1000000'], ['F4', 'x0111111'], ['F#4', 'x0000000'], ['G4', 'h1111111'], ['G#4', 'h0000000'], ['A4', 'o0000000']],
};
function vwDudukGeometry(p = VW_DUDUK_A) {
  const mm = 1e-3;
  return {
    boreRadius: 6 * mm, length: (p.length || 354) * mm, reedLength: p.reedLength * mm, reedVolume: p.reedVolume * mm,
    holePos: p.holePos.map((x, i) => (x + p.holeShift[i]) * mm), holeRadius: p.holeDia.map((d) => d / 2 * mm),
    chimney: p.holePos.map(() => 5 * mm),
  };
}

// The duduk as the play page drives it: same interface as VwWhistle (nh, setOpenness, setBreath, process)
// plus setLip. Control-layer choices, not acoustics:
//  - Breath: the page's breath (fraction of 1500 Pa, 0..1.25) maps to mouth pressure as a fraction of the
//    reed's closing pressure: the first 4 % of the pad ramps to 0.30 (just under the reed's threshold,
//    0.31), the rest spreads 0.30..1.0. So the duduk starts with as light a breath as the whistle.
//  - Lip (-1..1): down bends by up to LIP_CENTS through the reed resonance, scaled per fingering from the
//    lip table so every note bends about the same; up closes the reed (opening x 0.5 at +1), a little sharp.
const VW_DUDUK_PAD_MAX = 1.25, VW_DUDUK_ONSET = 0.04, VW_DUDUK_LIP_CENTS = 200;
function vwDudukBreath(pageBreath) {
  const u = Math.max(0, pageBreath) / VW_DUDUK_PAD_MAX;
  return u < VW_DUDUK_ONSET ? 0.30 * u / VW_DUDUK_ONSET : Math.min(1, 0.30 + 0.70 * (u - VW_DUDUK_ONSET) / (1 - VW_DUDUK_ONSET));
}
function vwDudukPageBreath(reedBreath) {   // inverse, for the pad's bands
  const u = reedBreath <= 0.30 ? reedBreath / 0.30 * VW_DUDUK_ONSET : VW_DUDUK_ONSET + (reedBreath - 0.30) / 0.70 * (1 - VW_DUDUK_ONSET);
  return u * VW_DUDUK_PAD_MAX;
}
class VwDuduk {
  constructor(sampleRate, p = VW_DUDUK_A) {
    this.p = p;
    // p.reed / p.breathFn: set when the instrument comes from a file (web/instrument-loader.js); same values as the defaults.
    this.m = new VwReedInstrument(vwDudukGeometry(p), p.reed || VW_REED_DEFAULT, { sampleRate });
    this.breathFn = p.breathFn || vwDudukBreath;
    this.nh = this.m.nh;
    this.lip = 0; this.modelBreath = 0; this.openScale = 1; this.freqScale = 1;
    // Fork lip rows as [open flags per hole, row], matched without allocating (setLip runs every block)
    this.forks = Object.entries(p.lipFork || {}).map(([k, row]) => [Array.from(k, (c) => c === 'o'), row]);
    this.sampleRate = sampleRate; this.dam = null; this.damAmp = 0; this.damB = 0; this.damOn = false; this.dry = 0;
    this.damHold = 0; this.damHoldN = Math.round(VW_DAM_HOLD_S * sampleRate);
    // Breath smoothed per model sample (Norm 2026-12-12, pops when swelling on the duduk): the page sets breath once
    // per audio block, and each step of mouth pressure kicks the reed. Two one-poles in series (VW_DUDUK_SMOOTH_S
    // each) make the pressure curve smooth, slope included; the cornemuse's bag already does this for its reeds.
    this.kB = 1 - Math.exp(-1 / (VW_DUDUK_SMOOTH_S * sampleRate)); this.sB1 = 0; this.sB2 = 0; this.dB1 = 0; this.dB2 = 0;
  }
  forkRow() {
    const o = this.m.open;
    for (const [mask, row] of this.forks) {
      let i = 0;
      while (i < this.nh && (o[i] > 0.5) === mask[i]) i++;
      if (i === this.nh) return row;
    }
    return null;
  }
  setOpenness(i, o, force) { this.m.setOpenness(i, o, force); }
  setBreath(b) {
    this.modelBreath = this.breathFn(b);   // the target; process() eases the model's breath toward it
    if (this.dam) {   // the dam player: steady breath at the steadiest pitch, ramped in/out over ~70 ms of blocks
      // Norm 2026-12-04, as the cornemuse drones: no dam until the melody sounds, and it plays on until the
      // melody has been quiet for VW_DAM_HOLD_S (counted in process()), then dies away.
      if (this.modelBreath >= VW_DAM_START) this.damHold = this.damHoldN;
      const t = this.damOn && this.damHold > 0 ? VW_DAM_BREATH : 0, d = t - this.damB;
      this.damB += Math.abs(d) <= 0.02 ? d : Math.sign(d) * 0.02;
      if (!this.damOn && this.damB === 0 && this.dam.dB2 < 1e-4) this.dam = null;
    }
  }
  setWallLoss() {}
  // Dam: { on, level, note } (note = a chart pattern, thumb x/h/o + L1..R4, 1 = closed). A second duduk of
  // the same make, held on one fingering by its own player, independent of the melody player's breath.
  setDrone(cfg) {
    const on = !!(cfg && cfg.on && cfg.level > 0 && /^[xho][01]{7}$/.test(cfg.note || ''));
    this.damOn = on;
    if (on) {
      if (!this.dam) { this.dam = new VwDuduk(this.sampleRate, this.p); this.damB = 0; }
      if (this.dam.damNote !== cfg.note) {
        const o = vwDudukPatternOpen(cfg.note);
        for (let i = 0; i < this.dam.nh; i++) this.dam.setOpenness(i, o[i], true);
        this.dam.damNote = cfg.note;
      }
      this.damAmp = cfg.level * cfg.level;
    }
  }
  // Which natural fingering this is, continuously: 10 - (topmost open hole) with that hole's openness as the
  // fraction, so a half-opened next hole sits halfway between the two notes' lip settings.
  fingering() {
    const o = this.m.open;
    for (let i = 0; i < this.nh; i++) if (o[i] > 0.02) return Math.min(10, 10 - i - 1 + o[i]);
    return 0;
  }
  setLip(l) {
    // Recomputed every call (once per audio block): the fingering under a held lip changes the scale.
    l = Math.max(-1, Math.min(1, l || 0));
    this.lip = l;
    let fr = 1, op = 1;
    if (l < 0) {
      const cents = -l * VW_DUDUK_LIP_CENTS, D = this.p.lipDepths, T = this.p.lipFreqScale;
      const k = this.fingering(), k0 = Math.floor(k), k1 = Math.min(10, k0 + 1), w = k - k0;
      const fork = this.forkRow();
      const at = (row) => {   // F_r scale for this many cents on one fingering: linear from (0, 1) through the table
        if (cents <= D[0]) return 1 + (row[0] - 1) * cents / D[0];
        for (let j = 1; j < D.length; j++) if (cents <= D[j]) return row[j - 1] + (row[j] - row[j - 1]) * (cents - D[j - 1]) / (D[j] - D[j - 1]);
        return row[D.length - 1];
      };
      fr = fork ? at(fork) : at(T[k0]) * (1 - w) + at(T[k1]) * w;
    } else op = 1 - 0.5 * l;
    this.openScale = op; this.freqScale = fr;
    this.m.setEmbouchure(op, fr);
  }
  process() {
    const k = this.kB;
    this.sB1 += k * (this.modelBreath - this.sB1); this.sB2 += k * (this.sB1 - this.sB2);
    if (this.modelBreath === 0 && this.sB2 < 1e-7) { this.sB1 = 0; this.sB2 = 0; }   // back to exact silence
    this.m.setBreath(this.sB2);
    const y = this.m.process();
    this.dry = y;                                      // the melody duduk alone, for the pitch tracker
    if (!this.dam) return y;
    if (this.damHold > 0 && this.modelBreath < VW_DAM_START) this.damHold--;
    const d = this.dam;
    d.dB1 += k * (this.damB - d.dB1); d.dB2 += k * (d.dB1 - d.dB2);
    d.m.setBreath(d.dB2);
    return y + this.damAmp * d.m.process();
  }
}
// The dam's breath: mid-way in the steadiest band (0.44-0.60 of the closing pressure).
const VW_DAM_BREATH = 0.52;
// The melody sounds from about a third of the closing pressure; the dam holds 1 s after it stops (as the drones).
const VW_DAM_START = 0.31, VW_DAM_HOLD_S = 1.0;
// Breath smoothing, each of two one-poles (about 2 ms to settle in all): see VwDuduk's constructor.
const VW_DUDUK_SMOOTH_S = 0.001;
// Chart pattern -> the model's ten hole openings: thumb x covered / h back hole open / o both open; L1..R4
// 1 = closed; the lower back hole (bell) closed.
function vwDudukPatternOpen(pat) {
  const o = new Array(10).fill(0);
  o[0] = pat[0] === 'o' ? 1 : 0; o[1] = pat[0] === 'x' ? 0 : 1;
  for (let i = 0; i < 7; i++) o[2 + i] = pat[1 + i] === '1' ? 0 : 1;
  return o;
}
// The dam's notes: the extended duduk's natural (unforked) fingerings; A3, the tonic, is the tradition.
const VW_DAM_NOTES = [['off', 'Off']].concat(VW_DUDUK_X.chart
  .filter(([n]) => ['E3', 'A3', 'B3', 'C#4', 'D4', 'E4'].includes(n))
  .map(([n, pat]) => [pat, 'Dam on ' + n + (n === 'A3' ? ' (tonic)' : '')]));

// On the play page: the duduk as an instrument. Output level matched to Generation D's (raw peak ~1100 at
// full breath); pitch tracker for its range (E3 = 165 Hz, a window holding a period of the lowest bend);
// MIDI out centred on C4.
if (typeof VW_INSTRUMENTS !== 'undefined') {
  VW_INSTRUMENTS.duduk = {
    name: 'Duduk (A)', holes: 7, reed: true, lip: true, midiNote: 60, drones: VW_DAM_NOTES, droneDefault: 'x1111100',
    make: (sampleRate) => ({ w: new VwDuduk(sampleRate), rawGain: 1100 / VW_DUDUK_A.rawPeak }),
    tracker: { fmin: 140, fmax: 1000, window: 0.008 },
  };
  // 7 front fingers + thumb, no bell: chart drives the note keys and names; the bell sensor isn't played.
  VW_INSTRUMENTS.dudukX = {
    name: 'Duduk (A), extended', holes: 7, reed: true, lip: true, bell: false, midiNote: 60, chart: VW_DUDUK_X.chart,
    drones: VW_DAM_NOTES, droneDefault: 'x1111100',
    make: (sampleRate) => ({ w: new VwDuduk(sampleRate, VW_DUDUK_X), rawGain: 1100 / VW_DUDUK_X.rawPeak }),
    tracker: { fmin: 140, fmax: 1000, window: 0.008 },
  };
}

if (typeof module !== 'undefined') module.exports = { vwDesignToneHole, VwReedExciter, VwReedInstrument, VW_REED_DEFAULT, VW_DUDUK_A, VW_DUDUK_X, vwDudukGeometry, VwDuduk, vwDudukBreath, vwDudukPageBreath, vwDudukPatternOpen, VW_DAM_NOTES, VW_DAM_BREATH };
