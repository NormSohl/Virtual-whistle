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
function vwDudukGeometry(p = VW_DUDUK_A) {
  const mm = 1e-3;
  return {
    boreRadius: 6 * mm, length: 354 * mm, reedLength: p.reedLength * mm, reedVolume: p.reedVolume * mm,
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
    this.m = new VwReedInstrument(vwDudukGeometry(p), VW_REED_DEFAULT, { sampleRate });
    this.nh = this.m.nh;
    this.lip = 0; this.modelBreath = 0; this.openScale = 1; this.freqScale = 1;
  }
  setOpenness(i, o, force) { this.m.setOpenness(i, o, force); }
  setBreath(b) { this.modelBreath = vwDudukBreath(b); this.m.setBreath(this.modelBreath); }
  setWallLoss() {}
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
      const at = (row) => {   // F_r scale for this many cents on one fingering: linear from (0, 1) through the table
        if (cents <= D[0]) return 1 + (row[0] - 1) * cents / D[0];
        for (let j = 1; j < D.length; j++) if (cents <= D[j]) return row[j - 1] + (row[j] - row[j - 1]) * (cents - D[j - 1]) / (D[j] - D[j - 1]);
        return row[D.length - 1];
      };
      fr = at(T[k0]) * (1 - w) + at(T[k1]) * w;
    } else op = 1 - 0.5 * l;
    this.openScale = op; this.freqScale = fr;
    this.m.setEmbouchure(op, fr);
  }
  process() { return this.m.process(); }
}

// On the play page: the duduk as an instrument. Output level matched to Generation D's (raw peak ~1100 at
// full breath); pitch tracker for its range (E3 = 165 Hz, a window holding a period of the lowest bend);
// MIDI out centred on C4.
if (typeof VW_INSTRUMENTS !== 'undefined') {
  VW_INSTRUMENTS.duduk = {
    name: 'Duduk (A)', holes: 7, reed: true, midiNote: 60,
    make: (sampleRate) => ({ w: new VwDuduk(sampleRate), rawGain: 1100 / VW_DUDUK_A.rawPeak }),
    tracker: { fmin: 140, fmax: 1000, window: 0.008 },
  };
}

if (typeof module !== 'undefined') module.exports = { vwDesignToneHole, VwReedExciter, VwReedInstrument, VW_REED_DEFAULT, VW_DUDUK_A, vwDudukGeometry, VwDuduk, vwDudukBreath, vwDudukPageBreath };
