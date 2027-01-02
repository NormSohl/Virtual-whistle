// JavaScript port of dsp/chanter.hpp (stiff cane double reed on a stepped conical bore), plus the cornemuse's
// control layer for the play page. Kept line-for-line close to the C++ so the two can be checked against each
// other (tests/test_cornemuse_js.py renders the same control script with both).
// Needs web/whistle-model.js and web/reed-model.js loaded first (VwDelay, VwBiquad, VwOnePole, VwDc,
// vwFitWallLoss, vwDesignToneHole).

// Double reed with partial pressure recovery in the staple (DoubleReed in dsp/chanter.hpp). SI units.
class VwDoubleReed {
  constructor(p, z0, rho, fs) {
    this.p = p; this.z0 = z0; this.rho = rho; this.fs = fs;
    this.sqrt2rho = Math.sqrt(2 / rho);
    const w = 2 * Math.PI * p.freqHz, A = fs * fs / (w * w), B = fs / (2 * p.q * w), c0 = A + B;
    this.k1 = (2 * A - 1) / c0; this.k2 = (B - A) / c0; this.kp = -1 / (p.stiffness * c0);
    this.invSc2 = p.stapleArea > 0 ? p.recovery / (p.stapleArea * p.stapleArea) : 0;
    this.setCavity(0);
    this.y1 = 0; this.y2 = 0; this.dp1 = 0; this.u = 0; this.pmp = 0;
  }
  setCavity(travelSeconds) {
    this.zc = travelSeconds > 0 ? travelSeconds : 0;
    this.alpha = 1 / (1 + 2 * this.fs * this.zc);
    this.pc1 = 0; this.dc1 = 0;
  }
  closingPressure() { return this.p.stiffness * this.p.opening; }
  // The lips on the reed while it plays (the shawms, 2026-12-23): opening (m), resonance (Hz), q and cavity
  // (seconds of travel, as setCavity). The closing pressure stays: lips that narrow the slit stiffen the reed as much.
  setLips(opening, freqHz, q, travelSeconds) {
    const kH = this.closingPressure(), p = this.p, fs = this.fs;
    p.opening = opening; p.stiffness = kH / opening; p.freqHz = freqHz; p.q = q;
    const w = 2 * Math.PI * freqHz, A = fs * fs / (w * w), B = fs / (2 * q * w), c0 = A + B;
    this.k1 = (2 * A - 1) / c0; this.k2 = (B - A) / c0; this.kp = -1 / (p.stiffness * c0);
    this.zc = travelSeconds; this.alpha = 1 / (1 + 2 * fs * travelSeconds);
  }
  process(pm, a) {
    let y = this.k1 * this.y1 + this.k2 * this.y2 + this.kp * this.dp1;
    if (y < -this.p.opening) y = -this.p.opening;
    this.y2 = this.y1; this.y1 = y;
    const h = this.p.opening + y;
    const base = this.alpha * (2 * a + this.zc * (2 * this.fs * this.pc1 + this.dc1));
    const zEff = this.alpha * this.z0;
    const q = pm - base;
    let dp, u;
    if (h <= 0) { dp = q; u = 0; }
    else {
      const S = this.p.width * h;
      let inv = 1 / (S * S) - this.invSc2;
      const floorInv = 0.1 / (S * S);
      if (inv < floorInv) inv = floorInv;
      const Seff = 1 / Math.sqrt(inv);
      const beta = zEff * Seff * this.sqrt2rho;
      const s = 0.5 * (Math.sqrt(beta * beta + 4 * Math.abs(q)) - beta);
      dp = q >= 0 ? s * s : -s * s;
      u = (q >= 0 ? 1 : -1) * Seff * s * this.sqrt2rho;
    }
    this.dp1 = dp; this.u = u;
    const p = base + zEff * u;
    const dpdt = 2 * this.fs * (p - this.pc1) - this.dc1;
    this.pc1 = p; this.dc1 = dpdt; this.pmp = p;
    return p - a;
  }
}

// g: {profX[], profD[] (mm, from the top of the bore), reedVolume (cm3), maxStep (mm), holePos[], holeDia[],
// holeWall[] (mm)}; rp: reed (SI); s: {sampleRate, tempC, dispersion, wallLoss, noise}.
class VwChanter {
  constructor(g, rp, s = {}) {
    const mm = 1e-3;
    this.s = Object.assign({ sampleRate: 96000, tempC: 25, dispersion: 0.991, wallLoss: 1, noise: 0 }, s);
    const S = this.s;
    this.c = 331.3 * Math.sqrt((S.tempC + 273.15) / 273.15) * S.dispersion;
    this.rho = 1.2041 * 293.15 / (S.tempC + 273.15);
    this.profX = g.profX.map((x) => x * mm); this.profR = g.profD.map((d) => d / 2 * mm);
    this.holeR = g.holeDia.map((d) => d / 2 * mm); this.chim = g.holeWall.map((w) => w * mm);
    const holePos = g.holePos.map((x) => x * mm);
    this.nh = holePos.length;
    const L = this.profX[this.profX.length - 1];
    const minLen = 2.05 * this.c / S.sampleRate;
    let nodes = [0]; this.holeNode = new Int32Array(this.nh);
    let hi = 0, x = 0;
    const step = Math.max(g.maxStep * mm, minLen);
    while (true) {
      const next = x + step;
      while (hi < this.nh && holePos[hi] < next) {
        if (holePos[hi] - nodes[nodes.length - 1] < minLen || L - holePos[hi] < minLen) throw new Error('VwChanter: holes too close for this sample rate');
        this.holeNode[hi] = nodes.length; nodes.push(holePos[hi]); hi++;
      }
      if (next >= L - minLen) break;
      const nextHole = hi < this.nh ? holePos[hi] : 1e9;
      if (next - nodes[nodes.length - 1] >= minLen && nextHole - next >= minLen) nodes.push(next);
      x = next;
    }
    nodes.push(L);
    // A node with no hole where the bore is the same on both sides scatters nothing (the junction passes both
    // waves straight through), so its two segments are one delay (the drones' cylindrical joints: 24 segments
    // to 4 for the grand bourdon in C). Wall losses are fitted to the joined length. 2026-12-04, for CPU.
    if (g.mergeCylinders !== false) {
      const isHole = new Set(Array.from(this.holeNode));
      const keep = [0];
      for (let k = 1; k < nodes.length - 1; k++) {
        const prev = keep[keep.length - 1];
        const rL = this.radiusAt(0.5 * (nodes[k - 1] + nodes[k])), rR = this.radiusAt(0.5 * (nodes[k] + nodes[k + 1]));
        if (isHole.has(k) || rL !== rR || this.radiusAt(0.5 * (nodes[prev] + nodes[k + 1])) !== rR) keep.push(k);
      }
      keep.push(nodes.length - 1);
      const remap = new Map(keep.map((k, j) => [k, j]));
      for (let i = 0; i < this.nh; i++) this.holeNode[i] = remap.get(this.holeNode[i]);
      nodes = keep.map((k) => nodes[k]);
    }
    this.ns = nodes.length - 1;
    this.segLen = []; this.segDelay = []; this.radius = []; this.Y = [];
    for (let k = 0; k < this.ns; k++) {
      const len = nodes[k + 1] - nodes[k];
      this.segLen.push(len); this.segDelay.push(len / this.c * S.sampleRate);
      const r = this.radiusAt(0.5 * (nodes[k] + nodes[k + 1]));
      this.radius.push(r); this.Y.push(Math.PI * r * r);
    }
    // The segments' delay lines and wall-loss filters as flat arrays (2026-12-04, for CPU; the same arithmetic
    // as VwDelay.read and VwOnePole, in the same order). Every line is written once per sample, so they share
    // one write index; the Lagrange coefficients depend only on the fixed segment delays.
    const ns = this.ns, dMax = Math.max(...this.segDelay);
    let dn = 256; while (dn < dMax + 4) dn *= 2;
    this.dn = dn; this.dMask = dn - 1; this.wIdx = 0;
    this.bufR = new Float64Array(ns * dn); this.bufL = new Float64Array(ns * dn);
    this.ci = new Int32Array(ns); this.h = new Float64Array(4 * ns);
    for (let k = 0; k < ns; k++) {
      let d = this.segDelay[k];
      if (d < 2) d = 2;
      if (d > dn - 3) d = dn - 3;
      const di = Math.floor(d), D = d - di + 1;
      this.ci[k] = di;
      this.h[4 * k] = -(D - 1) * (D - 2) * (D - 3) / 6; this.h[4 * k + 1] = D * (D - 2) * (D - 3) / 2;
      this.h[4 * k + 2] = -D * (D - 1) * (D - 3) / 2; this.h[4 * k + 3] = D * (D - 1) * (D - 2) / 6;
    }
    this.wk = new Float64Array(ns).fill(1); this.wa = new Float64Array(ns); this.wb = new Float64Array(ns);
    this.rx1 = new Float64Array(ns); this.ry1 = new Float64Array(ns); this.lx1 = new Float64Array(ns); this.ly1 = new Float64Array(ns);
    if (S.wallLoss > 0) for (let k = 0; k < ns; k++) {
      const f = vwFitWallLoss(this.segLen[k], this.radius[k], S.wallLoss, S.sampleRate);
      this.wk[k] = f.k; this.wa[k] = f.a; this.wb[k] = f.b;
    }
    this.holeFilt = Array.from({ length: this.nh }, () => new VwBiquad());
    this.open = new Float64Array(this.nh);
    for (let i = 0; i < this.nh; i++) this.setOpenness(i, 0, true);
    this.footFilt = new VwBiquad();
    const a = this.radius[this.ns - 1], tl = a / this.c, tauA = 0.1133 * a / this.c;
    this.footFilt.setAnalog(-1, tauA, 0, 1, tauA + tl, tauA * tl, S.sampleRate);
    const S0 = Math.PI * this.radius[0] * this.radius[0];
    this.z0 = this.rho * this.c / S0;
    this.reed = new VwDoubleReed(rp, this.z0, this.rho, S.sampleRate);
    this.reed.setCavity(g.reedVolume * 1e-6 / (S0 * this.c));
    this.out = new VwDc(); this.lastU = 0; this.breath = 0; this.damp = 1; this.noise = 22222 >>> 0;
    this.rOut = new Float64Array(this.ns); this.lOut = new Float64Array(this.ns);
  }
  radiusAt(x) {
    const X = this.profX, R = this.profR, n = X.length;
    if (x <= X[0]) return R[0];
    for (let i = 1; i < n; i++) if (x <= X[i]) return R[i - 1] + (x - X[i - 1]) / (X[i] - X[i - 1]) * (R[i] - R[i - 1]);
    return R[n - 1];
  }
  closingPressure() { return this.reed.closingPressure(); }
  setLips(opening, freqHz, q, volumeM3) { this.reed.setLips(opening, freqHz, q, volumeM3 / (Math.PI * this.radius[0] * this.radius[0] * this.c)); }
  setBreath(b) { this.breath = b < 0 ? 0 : b; }
  setOpenness(i, o, force = false) {
    if (i < 0 || i >= this.nh) return;
    o = Math.min(1, Math.max(0, o));
    if (!force && Math.abs(o - this.open[i]) < 1e-4) return;
    this.open[i] = o;
    const n = this.holeNode[i];
    const aEq = Math.sqrt(0.5 * (this.radius[n - 1] ** 2 + this.radius[n] ** 2));
    vwDesignToneHole(this.holeFilt[i], o, aEq, this.holeR[i], this.chim[i], this.c, this.s.sampleRate);
  }
  white() {
    let n = this.noise;
    n ^= n << 13; n >>>= 0; n ^= n >>> 17; n ^= n << 5; n >>>= 0;
    this.noise = n;
    return n * (2 / 4294967295) - 1;
  }
  process() {
    const ns = this.ns, rOut = this.rOut, lOut = this.lOut, wall = this.s.wallLoss > 0, Y = this.Y;
    const R = this.bufR, Lb = this.bufL, m = this.dMask, dn = this.dn, w0 = this.wIdx, ci = this.ci, h = this.h;
    const wk = this.wk, wa = this.wa, wb = this.wb, rx1 = this.rx1, ry1 = this.ry1, lx1 = this.lx1, ly1 = this.ly1;
    for (let k = 0, base = 0; k < ns; k++, base += dn) {
      const i = w0 - ci[k], h0 = h[4 * k], h1 = h[4 * k + 1], h2 = h[4 * k + 2], h3 = h[4 * k + 3];
      const j0 = base + ((i + 1) & m), j1 = base + (i & m), j2 = base + ((i - 1) & m), j3 = base + ((i - 2) & m);
      let r = h0 * R[j0] + h1 * R[j1] + h2 * R[j2] + h3 * R[j3];
      let l = h0 * Lb[j0] + h1 * Lb[j1] + h2 * Lb[j2] + h3 * Lb[j3];
      if (wall) {
        let y = wk[k] * (r + wb[k] * rx1[k]) - wa[k] * ry1[k]; rx1[k] = r; ry1[k] = y; r = y;
        y = wk[k] * (l + wb[k] * lx1[k]) - wa[k] * ly1[k]; lx1[k] = l; ly1[k] = y; l = y;
      }
      rOut[k] = r; lOut[k] = l;
    }
    let pm = this.breath * this.reed.closingPressure();
    if (this.s.noise > 0) pm *= 1 + this.s.noise * this.white();
    R[w0] = this.reed.process(pm, lOut[0]) * this.damp;
    let uOut = 0, hole = 0;
    for (let n = 1, base = dn; n < ns; n++, base += dn) {
      const a = rOut[n - 1], b = lOut[n];
      const Y1 = Y[n - 1], Y2 = Y[n], Yb = 0.5 * (Y1 + Y2);
      const w = (Y1 * a + Y2 * b) / Yb;
      let pJ = w;
      if (hole < this.nh && this.holeNode[hole] === n) {
        pJ = this.holeFilt[hole].process(w);
        uOut += (w - pJ) * Yb / Y[0];
        hole++;
      }
      Lb[base - dn + w0] = pJ - a;
      R[base + w0] = pJ - b;
    }
    const aFoot = rOut[ns - 1], refl = this.footFilt.process(aFoot);
    Lb[(ns - 1) * dn + w0] = refl * this.damp;
    uOut += (aFoot - refl) * Y[ns - 1] / Y[0];
    this.wIdx = (w0 + 1) & m;
    const y = this.out.process(uOut - this.lastU);
    this.lastU = uOut;
    return y;
  }

}

const VW_DOUBLE_REED_DEFAULT = { opening: 0.0003, stiffness: 55.0e6, freqHz: 4500, q: 12, width: 0.005, stapleArea: 8.0e-6, recovery: 0.8 };

// ---------------------------------------------------------------- instrument data (tune/export_cornemuse_js.py)
// VW_CORNEMUSE_C: data/cornemuse_c/ + tune/presets/cornemuse_c.json
const VW_CORNEMUSE_C = {"profX": [0.0, 71.67, 229.77, 310.93, 569.16, 632.4], "profD": [4.0, 4.5, 8.2, 10.5, 15.0, 28.0], "reedVolume": 0.8, "maxStep": 15, "tempC": 20.0, "holePos": [97.8, 107.8, 150.7, 192.2, 264.6, 290.4, 340.2, 389.98, 474.72], "holeDia": [2.58, 3.018, 4.349, 4.683, 4.654, 5.422, 6.186, 4.994, 6.178699], "holeWall": [11.444241, 11.327226, 10.825234, 10.339624, 9.406475, 9.040901, 8.494966, 8.061224, 7.322871], "fingerHoles": 8, "reed": {"opening": 0.0003, "width": 0.005, "stapleArea": 1.2566e-05}, "chart": [["Bb3", "x1111111"], ["C4", "x1111110"], ["D4", "x1111100"], ["E4", "x1111000"], ["F4", "x1110000"], ["G4", "x1100000"], ["A4", "x1000000"], ["Bb4", "x0110000"], ["B4", "x0000000"], ["C5", "o0000000"]], "rawPeak": 3434.692383};
// VW_CORNEMUSE_C_EQUAL: data/cornemuse_c/ + tune/presets/cornemuse_c_equal.json
const VW_CORNEMUSE_C_EQUAL = {"profX": [0.0, 71.67, 229.77, 310.93, 569.16, 632.4], "profD": [4.0, 4.5, 8.2, 10.5, 15.0, 28.0], "reedVolume": 0.8, "maxStep": 15, "tempC": 20.0, "holePos": [95.0, 106.3, 150.7, 192.2, 264.6, 290.4, 340.2, 389.98, 474.72], "holeDia": [2.196, 2.941, 5.106, 4.536, 4.942, 6.225, 6.377, 5.009, 6.560537], "holeWall": [11.477005, 11.344779, 10.825234, 10.339624, 9.406475, 9.040901, 8.494966, 8.061224, 7.322871], "fingerHoles": 8, "reed": {"opening": 0.0003, "width": 0.005, "stapleArea": 1.2566e-05}, "chart": [["Bb3", "x1111111"], ["C4", "x1111110"], ["D4", "x1111100"], ["E4", "x1111000"], ["F4", "x1110000"], ["G4", "x1100000"], ["A4", "x1000000"], ["Bb4", "x0110000"], ["B4", "x0000000"], ["C5", "o0000000"]], "rawPeak": 4403.612305};
// VW_CORNEMUSE_C_OCTAVE: data/cornemuse_c_octave/ + tune/presets/cornemuse_c_octave.json
const VW_CORNEMUSE_C_OCTAVE = {"profX": [0.0, 77.94, 249.86, 338.12, 618.93, 687.7], "profD": [3.4, 5.5, 10.0, 12.5, 15.0, 28.0], "reedVolume": 0.48, "maxStep": 15, "tempC": 20.0, "holePos": [160.96, 171.84, 191.41, 225.8, 304.87, 343.85, 387.4, 424.08, 521.75], "holeDia": [2.303, 4.38, 3.34, 3.294, 4.406, 6.102, 7.099, 4.721, 9.475231], "holeWall": [10.163477, 10.021085, 9.764963, 9.314885, 8.22091, 7.724493, 7.530635, 7.367357, 6.932588], "fingerHoles": 8, "reed": {"opening": 0.0003, "width": 0.005, "stapleArea": 9.079e-06}, "chart": [["Bb3", "x1111111"], ["C4", "x1111110"], ["D4", "x1111100"], ["E4", "x1111000"], ["F4", "x1110000"], ["G4", "x1100000"], ["A4", "x1000000"], ["Bb4", "x0100000"], ["B4", "x0000000"], ["C5", "o1111110"], ["D5", "h1111100"], ["E5", "x1111000"], ["F5", "x1110000"]], "rawPeak": 6284.118164};
// VW_CORNEMUSE_C_OCTAVE_EQUAL: data/cornemuse_c_octave/ + tune/presets/cornemuse_c_octave_equal.json
const VW_CORNEMUSE_C_OCTAVE_EQUAL = {"profX": [0.0, 77.94, 249.86, 338.12, 618.93, 687.7], "profD": [3.4, 5.5, 10.0, 12.5, 15.0, 28.0], "reedVolume": 0.48, "maxStep": 15, "tempC": 20.0, "holePos": [160.96, 171.84, 191.41, 225.8, 304.87, 343.85, 387.4, 424.08, 521.75], "holeDia": [2.219, 4.534, 3.546, 3.266, 4.234, 6.897, 6.819, 4.743, 9.475231], "holeWall": [10.163477, 10.021085, 9.764963, 9.314885, 8.22091, 7.724493, 7.530635, 7.367357, 6.932588], "fingerHoles": 8, "reed": {"opening": 0.0003, "width": 0.005, "stapleArea": 9.079e-06}, "chart": [["Bb3", "x1111111"], ["C4", "x1111110"], ["D4", "x1111100"], ["E4", "x1111000"], ["F4", "x1110000"], ["G4", "x1100000"], ["A4", "x1000000"], ["Bb4", "x0100000"], ["B4", "x0000000"], ["C5", "o1111110"], ["D5", "h1111100"], ["E5", "x1111000"], ["F5", "x1110000"]], "rawPeak": 7239.482422};
// VW_CORNEMUSE_C_STAPLE: data/cornemuse_c_staple/ + tune/presets/cornemuse_c_staple.json
const VW_CORNEMUSE_C_STAPLE = {"profX": [0.0, 8.0, 30.0, 34.0, 52.0, 364.28, 623.63, 687.15], "profD": [2.654451, 2.683, 3.77, 3.77, 3.77, 9.975, 14.25, 26.6], "reedVolume": 0.284, "maxStep": 15, "tempC": 20.0, "holePos": [150.5, 196.3, 209.89, 240.09, 314.8, 347.0, 397.1, 439.33, 509.13], "holeDia": [2.038, 5.137, 3.4, 3.102, 6.284, 7.5, 8.871, 5.552, 6.793882], "holeWall": [11.136403, 10.68138, 10.546364, 10.246327, 9.504084, 9.184177, 8.742005, 8.393956, 7.818681], "fingerHoles": 8, "reed": {"opening": 0.0003, "width": 0.005, "stapleArea": 5.534e-06}, "chart": [["Bb3", "x1111111"], ["C4", "x1111110"], ["D4", "x1111100"], ["E4", "x1111000"], ["F4", "x1110000"], ["G4", "x1100000"], ["Ab4", "x1010000"], ["A4", "x1000000"], ["Bb4", "x0110000"], ["B4", "x0000000"], ["C5", "o0100000"], ["D5", "h1111100"], ["E5", "x1111000"], ["F5", "x1110000"]], "rawPeak": 9040.199219};
// VW_CORNEMUSE_C_STAPLE_AUTHENTIC: data/cornemuse_c_staple_authentic/ + tune/presets/cornemuse_c_staple_authentic.json
const VW_CORNEMUSE_C_STAPLE_AUTHENTIC = {"profX": [0.0, 8.0, 30.0, 34.0, 52.0, 364.28, 623.63, 687.15], "profD": [2.654451, 2.683, 3.77, 3.77, 3.77, 9.975, 14.25, 26.6], "reedVolume": 0.284, "maxStep": 15, "tempC": 20.0, "holePos": [150.5, 196.3, 209.89, 240.09, 314.8, 347.0, 397.1, 439.33, 489.13], "holeDia": [2.038, 5.137, 3.4, 3.102, 6.284, 7.5, 8.871, 5.552, 6.793882], "holeWall": [11.136403, 10.68138, 10.546364, 10.246327, 9.504084, 9.184177, 8.742005, 8.393956, 7.983516], "fingerHoles": 8, "reed": {"opening": 0.0003, "width": 0.005, "stapleArea": 5.534e-06}, "chart": [["Bb3", "x1111111"], ["C4", "x1111110"], ["D4", "x1111100"], ["E4", "x1111000"], ["F4", "x1110000"], ["G4", "x1100000"], ["Ab4", "x1010000"], ["A4", "x1000000"], ["Bb4", "x0110000"], ["B4", "x0000000"], ["C5", "o0100000"], ["D5", "h1111100"], ["E5", "x1111000"], ["F5", "x1110000"]], "rawPeak": 9040.199219};
// VW_CORNEMUSE_C_STAPLE_EQUAL: data/cornemuse_c_staple/ + tune/presets/cornemuse_c_staple_equal.json
const VW_CORNEMUSE_C_STAPLE_EQUAL = {"profX": [0.0, 8.0, 30.0, 34.0, 52.0, 364.28, 623.63, 687.15], "profD": [2.654451, 2.683, 3.77, 3.77, 3.77, 9.975, 14.25, 26.6], "reedVolume": 0.284, "maxStep": 15, "tempC": 20.0, "holePos": [154.0, 194.3, 209.89, 240.09, 314.8, 343.0, 397.1, 439.33, 509.13], "holeDia": [2.086, 5.046, 3.705, 3.053, 6.284, 7.5, 8.871, 5.59, 6.793882], "holeWall": [11.101631, 10.70125, 10.546364, 10.246327, 9.504084, 9.223917, 8.742005, 8.393956, 7.818681], "fingerHoles": 8, "reed": {"opening": 0.0003, "width": 0.005, "stapleArea": 5.534e-06}, "chart": [["Bb3", "x1111111"], ["C4", "x1111110"], ["D4", "x1111100"], ["E4", "x1111000"], ["F4", "x1110000"], ["G4", "x1100000"], ["A4", "x1000000"], ["Bb4", "x0110000"], ["B4", "x0000000"], ["C5", "o0100000"], ["D5", "h1111100"], ["E5", "x1111000"], ["F5", "x1110000"]], "rawPeak": 14139.891602};
// VW_CORNEMUSE_G: data/cornemuse_g/ + tune/presets/cornemuse_g.json
const VW_CORNEMUSE_G = {"profX": [47.517, 152.337, 206.147, 377.357, 419.277], "profD": [3.0, 5.467, 7.0, 10.0, 18.667], "reedVolume": 0.237, "maxStep": 15, "tempC": 20.0, "holePos": [64.867, 75.667, 99.367, 125.567, 175.427, 192.537, 225.557, 258.557, 312.957], "holeDia": [1.897, 2.388, 3.587, 4.111, 4.992, 4.569, 5.105, 3.952, 5.581901], "holeWall": [7.629329, 7.502237, 7.22334, 6.915024, 6.271093, 6.027369, 5.663446, 5.374327, 4.897719], "fingerHoles": 8, "reed": {"opening": 0.0002, "width": 0.0033330000000000005, "stapleArea": 5.585e-06, "freqHz": 6750.0}, "chart": [["F4", "x1111111"], ["G4", "x1111110"], ["A4", "x1111100"], ["B4", "x1111000"], ["C5", "x1110000"], ["D5", "x1100000"], ["E5", "x1000000"], ["F5", "x0110000"], ["F#5", "x0000000"], ["G5", "o0000000"]], "rawPeak": 1546.117188};
// VW_CORNEMUSE_G_EQUAL: data/cornemuse_g/ + tune/presets/cornemuse_g_equal.json
const VW_CORNEMUSE_G_EQUAL = {"profX": [47.517, 152.337, 206.147, 377.357, 419.277], "profD": [3.0, 5.467, 7.0, 10.0, 18.667], "reedVolume": 0.237, "maxStep": 15, "tempC": 20.0, "holePos": [64.867, 74.967, 96.867, 125.567, 174.267, 192.537, 225.557, 258.557, 312.957], "holeDia": [1.844, 2.401, 3.467, 4.111, 5.11, 5.146, 5.27, 4.103, 5.926969], "holeWall": [7.629329, 7.510474, 7.252759, 6.915024, 6.287617, 6.027369, 5.663446, 5.374327, 4.897719], "fingerHoles": 8, "reed": {"opening": 0.0002, "width": 0.0033330000000000005, "stapleArea": 5.585e-06, "freqHz": 6750.0}, "chart": [["F4", "x1111111"], ["G4", "x1111110"], ["A4", "x1111100"], ["B4", "x1111000"], ["C5", "x1110000"], ["D5", "x1100000"], ["E5", "x1000000"], ["F5", "x0110000"], ["F#5", "x0000000"], ["G5", "o0000000"]], "rawPeak": 1436.093384};
// VW_CORNEMUSE_G_STAPLE: data/cornemuse_g_staple/ + tune/presets/cornemuse_g_staple.json
const VW_CORNEMUSE_G_STAPLE = {"profX": [0.0, 5.333, 20.0, 22.667, 34.666, 239.653, 409.903, 451.583], "profD": [1.830619, 1.85, 2.6, 2.6, 2.6, 7.0, 10.0, 18.667], "reedVolume": 0.09, "maxStep": 15, "tempC": 20.0, "holePos": [107.233, 130.633, 139.473, 159.523, 209.103, 230.133, 263.233, 291.773, 340.973], "holeDia": [1.7, 3.539, 2.329, 2.159, 4.189, 5.0, 6.0, 3.794, 4.529726], "holeWall": [7.125465, 6.897162, 6.810914, 6.615294, 6.131563, 5.926383, 5.625747, 5.374293, 4.940813], "fingerHoles": 8, "reed": {"opening": 0.0002, "width": 0.0033330000000000005, "stapleArea": 2.632e-06, "freqHz": 6750.0}, "chart": [["F4", "x1111111"], ["G4", "x1111110"], ["A4", "x1111100"], ["B4", "x1111000"], ["C5", "x1110000"], ["D5", "x1100000"], ["E5", "x1000000"], ["F5", "x0110000"], ["F#5", "x0000000"], ["G5", "o0100000"], ["A5", "h1111100"], ["B5", "h1111000"], ["C6", "x1110000"]], "rawPeak": 6638.47998};
// VW_CORNEMUSE_G_STAPLE_EQUAL: data/cornemuse_g_staple/ + tune/presets/cornemuse_g_staple_equal.json
const VW_CORNEMUSE_G_STAPLE_EQUAL = {"profX": [0.0, 5.333, 20.0, 22.667, 34.666, 239.653, 409.903, 451.583], "profD": [1.830619, 1.85, 2.6, 2.6, 2.6, 7.0, 10.0, 18.667], "reedVolume": 0.09, "maxStep": 15, "tempC": 20.0, "holePos": [109.233, 129.133, 139.473, 159.523, 209.103, 226.433, 263.933, 291.773, 340.973], "holeDia": [1.76, 3.519, 2.531, 2.146, 4.189, 5.0, 6.0, 3.731, 4.842267], "holeWall": [7.105952, 6.911797, 6.810914, 6.615294, 6.131563, 5.962482, 5.619579, 5.374293, 4.940813], "fingerHoles": 8, "reed": {"opening": 0.0002, "width": 0.0033330000000000005, "stapleArea": 2.632e-06, "freqHz": 6750.0}, "chart": [["F4", "x1111111"], ["G4", "x1111110"], ["A4", "x1111100"], ["B4", "x1111000"], ["C5", "x1110000"], ["D5", "x1100000"], ["E5", "x1000000"], ["F5", "x0110000"], ["F#5", "x0000000"], ["G5", "o0100000"], ["A5", "h1111100"], ["B5", "x1111000"], ["C6", "x1110000"]], "rawPeak": 9018.520508};
// ---------------------------------------------------------------- end of generated data

// The cornemuse as the play page drives it: the page's reed-instrument interface (10 duduk-shaped holes:
// 0 top front, 1 back thumb, 2-8 front L1-R4, 9 lower back). Model holes: thumb, L1-R4, then the bell vents
// (always open). Control-layer choices, not acoustics:
//  - Thumb: half off already opens the thumb hole fully (page slot 1); slot 0 and the bell are not used.
//  - Breath = bag pressure as a fraction of the reed's closing pressure. The first 4 % of the pad ramps to
//    0.42; the rest spreads 0.42..0.56, where every note holds its register (results 2026-12-02).
const VW_CORNEMUSE_ONSET = 0.04, VW_CORNEMUSE_LO = 0.42, VW_CORNEMUSE_HI = 0.56;
function vwCornemuseBreath(pageBreath) {
  const u = Math.max(0, pageBreath) / VW_DUDUK_PAD_MAX;
  return u < VW_CORNEMUSE_ONSET ? VW_CORNEMUSE_LO * u / VW_CORNEMUSE_ONSET
    : Math.min(VW_CORNEMUSE_HI, VW_CORNEMUSE_LO + (VW_CORNEMUSE_HI - VW_CORNEMUSE_LO) * (u - VW_CORNEMUSE_ONSET) / (1 - VW_CORNEMUSE_ONSET));
}
function vwCornemusePageBreath(b) {   // inverse, for the pad's bands
  const u = b <= VW_CORNEMUSE_LO ? b / VW_CORNEMUSE_LO * VW_CORNEMUSE_ONSET
    : VW_CORNEMUSE_ONSET + (b - VW_CORNEMUSE_LO) / (VW_CORNEMUSE_HI - VW_CORNEMUSE_LO) * (1 - VW_CORNEMUSE_ONSET);
  return u * VW_DUDUK_PAD_MAX;
}
// Bag pressure bands on the pad: the reed sounds from about 0.30 of its closing pressure (k H = 16.5 kPa);
// every note holds its register over 0.44-0.55 (docs/results/2026-12-02-cornemuse-c.md).
const VW_CORNEMUSE_BREATH = { model: vwCornemuseBreath, page: vwCornemusePageBreath, kPa: 16.5,
  bands: [[0.30, 0.56, 'sounds'], [0.44, 0.50, 'steadiest pitch']] };
// The overblown 23 pouces (cornemuse_c_staple; before 2026-12-03 cornemuse_c_octave): the same pad, reaching 0.95 so the
// second register speaks: D5 (thumb pinched), E5, F5 from ~0.75, slurring among themselves.
const VW_CORNEMUSE_OCT_HI = 0.95;
function vwCornemuseOctBreath(pageBreath) {
  const u = Math.max(0, pageBreath) / VW_DUDUK_PAD_MAX;
  return u < VW_CORNEMUSE_ONSET ? VW_CORNEMUSE_LO * u / VW_CORNEMUSE_ONSET
    : Math.min(VW_CORNEMUSE_OCT_HI, VW_CORNEMUSE_LO + (VW_CORNEMUSE_OCT_HI - VW_CORNEMUSE_LO) * (u - VW_CORNEMUSE_ONSET) / (1 - VW_CORNEMUSE_ONSET));
}
function vwCornemuseOctPageBreath(b) {
  const u = b <= VW_CORNEMUSE_LO ? b / VW_CORNEMUSE_LO * VW_CORNEMUSE_ONSET
    : VW_CORNEMUSE_ONSET + (b - VW_CORNEMUSE_LO) / (VW_CORNEMUSE_OCT_HI - VW_CORNEMUSE_LO) * (1 - VW_CORNEMUSE_ONSET);
  return u * VW_DUDUK_PAD_MAX;
}
const VW_CORNEMUSE_OCT_BREATH = { model: vwCornemuseOctBreath, page: vwCornemuseOctPageBreath, kPa: 16.5,
  bands: [[0.30, 0.95, 'sounds'], [0.44, 0.50, 'steadiest pitch'], [0.75, 0.95, 'overblows: D5, E5, F5']] };
// The overblown 16 pouces (cornemuse_g_staple): C6 from ~0.65, A5 and B5 (thumb pinched) from ~0.75.
const VW_CORNEMUSE_G_OCT_BREATH = { model: vwCornemuseOctBreath, page: vwCornemuseOctPageBreath, kPa: 16.5,
  bands: [[0.30, 0.95, 'sounds'], [0.44, 0.50, 'steadiest pitch'], [0.75, 0.95, 'overblows: A5, B5, C6']] };
class VwCornemuse {
  constructor(sampleRate, d) {
    this.d = d;
    const rp = Object.assign({}, VW_DOUBLE_REED_DEFAULT, d.reed || {});
    this.m = new VwChanter(d, rp, { sampleRate, tempC: d.tempC });
    this.nFinger = d.fingerHoles;
    for (let i = this.nFinger; i < this.m.nh; i++) this.m.setOpenness(i, 1, true);   // vents: always open
    this.nh = 10;
    this.modelBreath = 0; this.openScale = 1; this.freqScale = 1;
    this.sampleRate = sampleRate; this.drone = this.petit = null; this.droneAmp = this.petitAmp = 0; this.dry = 0;
    this.bagPa = 0; this.dBag = 0; this.dHold = 0; this.dGate = 0;
    this.holdN = Math.round(VW_DRONE_HOLD_S * sampleRate); this.fadeStep = 1 / (VW_DRONE_FADE_S * sampleRate);
  }
  setOpenness(i, o, force) {
    if (i === 1) this.m.setOpenness(0, o, force);                                   // thumb
    else if (i >= 2 && i <= 8) this.m.setOpenness(i - 1, o, force);                  // L1..R4
  }
  setBreath(b) {
    this.modelBreath = (this.d.breathFn || vwCornemuseBreath)(b); this.m.setBreath(this.modelBreath);
    this.bagPa = this.modelBreath * this.m.closingPressure();
  }
  setWallLoss() {}
  // Drones: { on, level, petitLevel } (the page's Drones box: one slider per drone, 0 = that drone off). At equal
  // settings the petit sits VW_PETIT_DB under the grand (fundamentals), as in a Blanc cornemuse recording.
  // Older form { on, level, note }: note 'bourdon' = grand only, 'both' = both at the same setting.
  // Norm 2026-12-03: the drones sound steadily while the chanter sounds and for VW_DRONE_HOLD_S after it stops
  // (a breath), then fade. Their bag pressure is held in VW_DRONE_BAG (the drone reeds choke and burble above
  // ~0.85, and some flutter near 0.30, where the overblowing pipes' squeeze and the onset take the chanter).
  setDrone(cfg) {
    const pl = !cfg ? 0 : cfg.petitLevel !== undefined ? cfg.petitLevel : cfg.note === 'both' ? cfg.level : 0;
    const on = !!(cfg && cfg.on && this.d.drone && cfg.level > 0);
    const petit = !!(cfg && cfg.on && this.d.petit && pl > 0);
    if (on && !this.drone) { this.drone = new VwDrone(this.sampleRate, this.d.drone); this.drone.setBag(this.dBag); }
    if (!on) this.drone = null;
    if (petit && !this.petit) { this.petit = new VwDrone(this.sampleRate, this.d.petit); this.petit.setBag(this.dBag); }
    if (!petit) this.petit = null;
    const trim = this.d.droneTrim || 1;
    this.droneAmp = on ? trim * vwDroneGain(cfg.level, this.d.rawPeak, this.d.drone.rawPeak) : 0;
    this.petitAmp = petit ? trim * vwDroneGain(pl, this.d.rawPeak, this.d.drone.rawPeak) * Math.pow(10, VW_PETIT_DB / 20) * this.d.drone.h1 / this.d.petit.h1 : 0;
  }
  process() {
    const y = this.m.process();
    this.dry = y;                                      // the chanter alone, for the pitch tracker
    let out = y;
    if (!this.drone && !this.petit) return out;
    const kH = this.m.closingPressure();
    if (this.modelBreath >= VW_DRONE_BAG[0]) {               // the chanter sounds: drones on, steady pressure
      this.dHold = this.holdN; this.dGate = 1;
      this.dBag = Math.min(VW_DRONE_BAG[2], Math.max(VW_DRONE_BAG[1], this.modelBreath)) * kH;
    } else if (this.dHold > 0) this.dHold--;                   // a breath: hold the last pressure
    else if (this.dGate > 0 && (this.dGate -= this.fadeStep) <= 0) { this.dGate = 0; this.dBag = 0; }   // fade, then stop
    if (this.drone) { this.drone.setBag(this.dBag); out += this.dGate * this.droneAmp * this.drone.process(); }
    if (this.petit) { this.petit.setBag(this.dBag); out += this.dGate * this.petitAmp * this.petit.process(); }
    return out;
  }
}

// A shawm (2026-12-23): a chanter with seven front finger holes, no thumb hole, vents always open, whose lips play the
// reed. Two lip settings per fingering, relaxed (first register) and firm (overblown); d.lips = { up: [8 numbers], gap, tilt, ms,
// low: [p0, p1], high: [p0, p1], rows: [[f, q, opening, volume, breath, then the same five firm] x 8] }, rows by fingers
// down from the top (0..7), f in Hz, metres, m^3. The register follows breath and lip together: firm once
// pad (0..1) + tilt * lip passes the fingering's `up`, relaxed again `gap` below it (the fewer fingers, the harder to break); the lips take `ms` to move. dip: [factor, ms, damp], the
// breath dips for a moment when a sounding note changes register, as a light tongue: a held note otherwise sticks. damp (optional, 1 = none)
// scales the waves at both ends of the bore during the dip: a long bore rings on with the old note for a tenth of a second.
// ramp (optional): { stop, full, floor }, 8 numbers each. A relaxed note is silent under `stop` of the pad and as tuned from
// `full`; between them the reed is starved, from `floor` (model pressure) up, so it speaks soft and flat.
class VwShawm {
  constructor(sampleRate, d) {
    this.d = d; this.L = d.lips;
    this.m = new VwChanter(d, Object.assign({}, VW_DOUBLE_REED_DEFAULT, d.reed || {}), { sampleRate, tempC: d.tempC });
    this.nFinger = d.fingerHoles;
    for (let i = this.nFinger; i < this.m.nh; i++) this.m.setOpenness(i, 1, true);
    this.nh = 10; this.sampleRate = sampleRate;
    this.modelBreath = 0; this.openScale = 1; this.freqScale = 1; this.dry = 0;
    this.pad = 0; this.lip = 0; this.firm = false; this.cur = new Float64Array(5); this.tgt = new Float64Array(5); this.n = 0; this.fresh = true; this.dipN = 0; this.fallN = 0; this.fallT = 1; this.from = 0;
    this.k = 1 - Math.exp(-VW_SHAWM_STEP / (this.L.ms * 1e-3 * sampleRate));
    this.kRise = 1 - Math.exp(-VW_SHAWM_STEP / (VW_RISE_MS * 1e-3 * sampleRate));
    this.quiet = 1 << 20; this.since = 0;   // steps with the breath off, and steps since this note's breath came on
  }
  setOpenness(i, o, force) { if (i >= 2 && i <= 8) this.m.setOpenness(i - 2, o, force); }
  setBreath(b) { this.pad = Math.min(1, Math.max(0, b) / this.d.padMax); }
  setLip(l) { this.lip = Number.isFinite(l) ? Math.max(-1, Math.min(1, l)) : 0; }
  setWallLoss() {}
  // Fingers down from the top, with a partly open hole in between. A top hole cracked open over a covered second one
  // is a player starting an octave, not a new note.
  fingers() { for (let i = 0; i < this.nFinger; i++) { const o = this.m.open[i]; if (i === 0 && o < 0.6 && this.m.open[1] < 0.02) continue; if (o > 0.02) return i + 1 - Math.min(1, o); } return this.nFinger; }
  move() {
    const L = this.L, u = this.pad, x = u + L.tilt * this.lip;
    const kf = this.fingers(), k0 = Math.floor(kf), k1 = Math.min(this.nFinger, k0 + 1), w = kf - k0;
    const up = L.up[k0] + (L.up[k1] - L.up[k0]) * w, was = this.firm;
    if (x > up) this.firm = true; else if (x < up - L.gap) this.firm = false;
    const stepMs = 1000 * VW_SHAWM_STEP / this.sampleRate;
    if (u < VW_QUIET_PAD) { if (this.quiet < 1 << 20) this.quiet++; if (this.quiet * stepMs >= VW_QUIET_MS) this.since = 0; }
    else { this.quiet = 0; if (this.since < 1 << 20) this.since++; }
    const starting = this.since * stepMs < VW_START_MS;
    if (this.firm !== was && this.cur[4] > 0.3 && !starting) {
      this.fallN = this.fallT = Math.round(VW_DIP_FALL_MS * 1e-3 * this.sampleRate / VW_SHAWM_STEP); this.from = this.cur[4];
      this.dipN = Math.round(L.dip[1] * 1e-3 * this.sampleRate / VW_SHAWM_STEP) + this.fallN;
    }
    const off = this.firm ? 5 : 0;
    const a = L.rows[k0], b = L.rows[k1], t = this.tgt;
    for (let j = 0; j < 5; j++) t[j] = a[off + j] + (b[off + j] - a[off + j]) * w;
    const q = this.firm ? L.high : L.low, on = Math.min(1, u / VW_SHAWM_ONSET);
    t[4] *= on * (q[0] + (q[1] - q[0]) * Math.min(1, u / (this.firm ? 1 : Math.min(1, up))));
    if (L.ramp && !this.firm) {
      const at = (a) => a[k0] + (a[k1] - a[k0]) * w, stop = at(L.ramp.stop), full = at(L.ramp.full), floor = at(L.ramp.floor);
      if (u < full) {
        const top = (a[4] + (b[4] - a[4]) * w) * (q[0] + (q[1] - q[0]) * Math.min(1, full / Math.min(1, up)));
        t[4] = u < stop ? floor * u / stop : floor + (top - floor) * Math.pow((u - stop) / (full - stop), 1.5);
      }
    }
    const c = this.cur, g = this.fresh ? 1 : this.k, before = [c[0], c[1], c[2], c[3]];
    for (let j = 0; j < 4; j++) c[j] += (t[j] - c[j]) * (starting ? 1 : g);
    c[4] += (t[4] - c[4]) * (starting && !this.fresh && t[4] > c[4] ? this.kRise : g);
    this.fresh = false;
    let damp = this.dipN > 0 && L.dip.length > 2 ? L.dip[2] : 1;
    if (this.dipN > 0) {
      this.dipN--;
      // The lips hold while the breath falls, then move at once, so they are there when the note restarts.
      for (let j = 0; j < 4; j++) c[j] = this.fallN > 1 ? before[j] : t[j];
      c[4] = t[4] * L.dip[0];
      if (this.fallN > 0) { const a = --this.fallN / this.fallT; c[4] += (this.from - c[4]) * a; damp = 1 - (1 - damp) * (1 - a); }
    }
    if (L.dip.length > 2) this.m.damp = damp;
    this.m.setLips(c[2], c[0], c[1], c[3]);
    this.modelBreath = c[4]; this.m.setBreath(c[4]);
  }
  process() {
    if (this.n === 0) this.move();
    if (++this.n === VW_SHAWM_STEP) this.n = 0;
    return (this.dry = this.m.process());
  }
}
// A saxophone (2026-12-27): a wide cone played by one reed, with pads several fingers can close, two octave holes the thumb
// opens (the upper one from the note where L3 lifts), and vents that stay open. d.sax = { pads: [{ mask, shut, vent }] per hole
// (mask: bit j = finger j, L1..R4; shut: the octave key closes it; vent: 0 none, 1 lower octave hole, 2 upper), covered (the
// octave key is on while the thumb hole is covered), highFrom (finger index), semis / low / high (per hole from the first
// finger pad down: semitones above seven fingers, and the mouthpiece volume scale in each octave), onset [on, off] of the
// pad, breath [lo, hi] and slope per semitone from the octave note, attack / release (ms), dip [ms, damp], restDamp, bend
// [up, down], level (loudness of the lightest breath) }. A sax jumps up an octave when its breath swells from nothing, so
// the note starts only once the pad passes the onset, and then as from the tongue; loudness follows the pad.
class VwSax {
  constructor(sampleRate, d) {
    this.d = d; this.S = d.sax; this.R = Object.assign({}, VW_DOUBLE_REED_DEFAULT, d.reed || {});
    this.m = new VwChanter(d, this.R, { sampleRate, tempC: d.tempC });
    this.nh = 10; this.sampleRate = sampleRate; this.modelBreath = 0; this.openScale = 1; this.freqScale = 1; this.dry = 0;
    this.t = new Float64Array(10); this.o = new Float64Array(this.m.nh);
    this.pad = 0; this.lip = 0; this.on = false; this.oct = false; this.high = false; this.s = 0; this.h = 0; this.g = 0; this.cv = 1; this.lv = 0;
    this.n = 0; this.dipN = 0; this.fallN = 0; this.fallT = 1; this.from = 0; this.fresh = true;
    this.growl = 0; this.growlNow = 0; this.hum = 0; this.drift = 0;
    const k = (ms) => 1 - Math.exp(-VW_SHAWM_STEP / (ms * 1e-3 * sampleRate));
    this.kA = k(this.S.attack); this.kR = k(this.S.release); this.kP = k(VW_SAX_PAD_MS); this.kL = k(VW_SAX_LEVEL_MS);
  }
  setOpenness(i, o) { if (i >= 0 && i < 9) this.t[i] = o; }
  setBreath(b) { this.pad = Math.min(1, Math.max(0, b) / this.d.padMax); }
  setLip(l) { this.lip = Number.isFinite(l) ? Math.max(-1, Math.min(1, l)) : 0; }
  setGrowl(x) { this.growl = Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0; }
  setWallLoss() {}
  move() {
    const S = this.S, t = this.t, u = (t[0] + t[1]) / 2, was = (this.oct ? 1 : 0) + (this.oct && this.high ? 1 : 0);
    if (S.covered) { if (u < 0.35) this.oct = true; else if (u > 0.65) this.oct = false; } else if (u > 0.65) this.oct = true; else if (u < 0.35) this.oct = false;
    const hf = t[2 + S.highFrom]; if (hf > 0.6) this.high = true; else if (hf < 0.4) this.high = false;
    // Only the octave key needs the note restarted; the change from one octave vent to the other is silent.
    if (this.oct !== (was > 0) && this.on) {
      this.fallN = this.fallT = Math.round(VW_DIP_FALL_MS * 1e-3 * this.sampleRate / VW_SHAWM_STEP); this.from = this.g;
      this.dipN = Math.round(S.dip[0] * 1e-3 * this.sampleRate / VW_SHAWM_STEP) + this.fallN;
    }
    const kp = this.fresh ? 1 : this.kP;
    this.s += ((this.oct ? 1 : 0) - this.s) * kp; this.h += ((this.high ? 1 : 0) - this.h) * kp;
    if (Math.abs(this.s - (this.oct ? 1 : 0)) < 0.004) this.s = this.oct ? 1 : 0;
    if (Math.abs(this.h - (this.high ? 1 : 0)) < 0.004) this.h = this.high ? 1 : 0;
    let row = -1;
    for (let i = 0; i < S.pads.length; i++) {
      const q = S.pads[i]; let v = 1;
      if (q.vent) v = this.s * (q.vent === 2 ? this.h : 1 - this.h);
      else { for (let j = 0; j < 7; j++) if (q.mask >> j & 1) v = Math.min(v, t[2 + j]); if (q.shut) v *= 1 - this.s; }
      if (v !== this.o[i] || this.fresh) { this.o[i] = v; this.m.setOpenness(i, v, this.fresh); }
      if (!q.vent && row < 0 && (v > 0.5 || (q.shut && this.s > 0.5 && !(t[2] < 0.5 || t[3] < 0.5)))) row = i - S.first;
    }
    row = row < 0 ? S.semis.length - 1 : Math.min(S.semis.length - 1, row);
    const semi = S.semis[row] + (this.oct ? 12 : 0);
    if (this.pad > S.onset[0]) this.on = true; else if (this.pad < S.onset[1]) this.on = false;
    const x = Math.min(1, Math.max(0, (this.pad - S.onset[0]) / (1 - S.onset[0])));
    const tg = this.on ? S.breath[0] + (S.breath[1] - S.breath[0]) * x + S.slope * (semi - 12) : 0;
    this.g += (tg - this.g) * (tg > this.g ? this.kA : this.kR);
    const cv = (this.oct ? S.high : S.low)[row] * (1 - (this.lip > 0 ? S.bend[0] : S.bend[1]) * this.lip);
    this.cv += (cv - this.cv) * kp;
    this.lv += (S.level + (1 - S.level) * x - this.lv) * (this.fresh ? 1 : this.kL);
    this.fresh = false;
    let damp = this.dipN > 0 ? S.dip[1] : (!this.on && this.g < 0.12 ? S.restDamp : 1), blow = this.dipN > 0 ? 0 : this.g;
    if (this.dipN > 0) {
      this.dipN--;
      if (this.fallN > 0) { const a = --this.fallN / this.fallT; blow = this.from * a; damp = 1 - (1 - S.dip[1]) * (1 - a); }
    }
    this.m.damp = damp;
    const r = this.R;
    this.m.setLips(r.opening, r.freqHz, r.q, this.d.reedVolume * 1e-6 * this.cv);
    this.growlNow += (this.growl - this.growlNow) * this.kL;
    if (this.growlNow > 0.001) {
      const dt = VW_SHAWM_STEP / this.sampleRate;
      this.drift += 2 * Math.PI * 4.7 * dt; if (this.drift > 2 * Math.PI) this.drift -= 2 * Math.PI;
      this.hum += 2 * Math.PI * VW_GROWL_HZ * (1 + 0.025 * Math.sin(this.drift)) * dt; if (this.hum > 2 * Math.PI) this.hum -= 2 * Math.PI;
      blow *= 1 + VW_GROWL_DEPTH * this.growlNow * Math.sin(this.hum);
    }
    this.modelBreath = blow;
    this.m.setBreath(this.modelBreath);
  }
  process() {
    if (this.n === 0) this.move();
    if (++this.n === VW_SHAWM_STEP) this.n = 0;
    return (this.dry = this.m.process() * this.lv);
  }
}
const VW_SAX_PAD_MS = 5.6, VW_SAX_LEVEL_MS = 12;
const VW_SHAWM_STEP = 16, VW_SHAWM_ONSET = 0.04;   // lips move every 16 model samples; the pad's first 4 % starts the reed
// At a register change the breath falls over this long before the dip, so the stop doesn't click (2027-01-01).
const VW_DIP_FALL_MS = 8;
// A note's start (2027-01-02): after the breath has been off for VW_QUIET_MS, the player has the lips ready before
// the tongue lets go, so for VW_START_MS the lips go straight to their place, there is no register dip (nothing is
// sounding to stop), and the breath reaches the reed within VW_RISE_MS instead of moving at the lips' pace.
const VW_QUIET_PAD = 0.05, VW_QUIET_MS = 15, VW_START_MS = 30, VW_RISE_MS = 6;
// Growl (Norm 2027-01-01): a player humming while blowing, which shakes the mouth pressure on the reed at the voice's
// pitch. At full growl the pressure swings by VW_GROWL_DEPTH; VW_GROWL_HZ is the hum, drifting a little as a voice does.
const VW_GROWL_HZ = 110, VW_GROWL_DEPTH = 0.3;

// ---------------------------------------------------------------- drones (render/drone.py)
// Grand bourdon: a single beating reed (an idioglot cane drone reed, estimated) on Norm's measured bass drone
// (2005: joints with 7.5, 9.1, 9.4 mm bores, reed end first), the sounding length tuned to C2 at A440 (two
// octaves below the 23 pouces' C4) with the real-time model; the 16 pouces' drone is the same x 2/3, on G2.
// It is the chanter model with no holes and no staple recovery. It takes the bag pressure: within 5 c (C) /
// 7 c (G) over the chanters' whole bag range (results 2026-12-02). No petit bourdon (the original has none).
// Generated by render/drone.py (sounding lengths tuned with the C++ model at bag 0.47): grand bourdons
// C2 / G2, petit bourdons C3 / G3 an octave up. rawPeak / h1: the drone's raw peak and fundamental
// amplitude at bag 0.47 (JS, 96 kHz), for the level slider and the petit-to-grand balance.
const VW_DRONE_C = {"note": "C2", "profX": [0.0, 45.0, 49.0, 501.85, 505.85, 958.69, 962.69, 1426.91], "profD": [6.0, 6.0, 7.5, 7.5, 9.1, 9.1, 9.4, 9.4], "reedVolume": 0, "maxStep": 60, "tempC": 20.0, "holePos": [], "holeDia": [], "holeWall": [], "reed": {"opening": 0.0004, "width": 0.006, "freqHz": 2500.0, "q": 10.0, "stiffness": 27500000.0, "stapleArea": 0, "recovery": 0}, "rawPeak": 98.37, "h1": 53.23};
const VW_DRONE_G = {"note": "G2", "profX": [0.0, 30.0, 32.67, 335.29, 337.95, 640.57, 643.24, 953.46], "profD": [4.0, 4.0, 5.0, 5.0, 6.067, 6.067, 6.267, 6.267], "reedVolume": 0, "maxStep": 60, "tempC": 20.0, "holePos": [], "holeDia": [], "holeWall": [], "reed": {"opening": 0.0002667, "width": 0.004, "freqHz": 3750.0, "q": 10.0, "stiffness": 27500000.0, "stapleArea": 0, "recovery": 0}, "rawPeak": 186.84, "h1": 62.27};
const VW_DRONE_CP = {"note": "C3", "profX": [0.0, 22.5, 24.5, 245.72, 247.72, 468.94, 470.94, 697.72], "profD": [4.5, 4.5, 5.625, 5.625, 6.825, 6.825, 7.05, 7.05], "reedVolume": 0, "maxStep": 60, "tempC": 20.0, "holePos": [], "holeDia": [], "holeWall": [], "reed": {"opening": 0.0003, "width": 0.0045, "freqHz": 3333.3, "q": 10.0, "stiffness": 36666667.0, "stapleArea": 0, "recovery": 0}, "rawPeak": 145.14, "h1": 88.83};
const VW_DRONE_GP = {"note": "G3", "profX": [0.0, 15.0, 16.33, 162.81, 164.14, 310.62, 311.95, 462.11], "profD": [3.0, 3.0, 3.75, 3.75, 4.55, 4.55, 4.7, 4.7], "reedVolume": 0, "maxStep": 60, "tempC": 20.0, "holePos": [], "holeDia": [], "holeWall": [], "reed": {"opening": 0.0002, "width": 0.003, "freqHz": 5000.0, "q": 10.0, "stiffness": 36666667.0, "stapleArea": 0, "recovery": 0}, "rawPeak": 161.56, "h1": 92.01};
class VwDrone {
  constructor(sampleRate, d) {
    this.m = new VwChanter(d, d.reed, { sampleRate, tempC: d.tempC });
    // The bag reaches the drone reed through the stock: pressure smoothed per sample (15 ms), so the page's
    // block-sized pressure steps don't kick the reed (an instant step starts it with a click ~25x its level).
    this.k = 1 - Math.exp(-1 / (0.015 * sampleRate)); this.target = 0; this.pa = 0;
    this.invKH = 1 / this.m.closingPressure();
  }
  // Bag pressure in Pa (the chanter's model breath x its closing pressure).
  setBag(pa) { this.target = pa; }
  process() {
    this.pa += (this.target - this.pa) * this.k;
    this.m.setBreath(this.pa * this.invKH);
    return this.m.process();
  }
}
// Level slider (0..1) -> drone gain against the chanter. 0.5 = the drone-to-chanter balance of a Blanc
// cornemuse recording (grand bourdon about 15-19 dB under the chanter, rms; VW_DRONE_REF = the old
// "drone peak = chanter peak" amplitude that matched it, x0.21^2); every 0.25 is about 6 dB, 1 is +12 dB.
// The slider reaches 1.5 (+19 dB, about +7 dB over 1; Norm 2026-12-04: louder drones blend better, 'perhaps 1.5').
const VW_DRONE_REF = 0.21 * 0.21;
const VW_PETIT_DB = -8;
// Drone bag (chanter closing-pressure units): [chanter sounds from, held between lo, hi]; hold after the chanter
// stops, then fade (Norm 2026-12-03: fill the breaths, never burble).
const VW_DRONE_BAG = [0.30, 0.42, 0.56], VW_DRONE_HOLD_S = 1.0, VW_DRONE_FADE_S = 0.1;   // petit bourdon's fundamental against the grand's (recording: about -7 to -10 dB)
function vwDroneGain(level, chanterPeak, dronePeak) {
  return level > 0 && dronePeak > 0 ? VW_DRONE_REF * (level / 0.5) ** 2 * chanterPeak / dronePeak : 0;
}

// The pipes on the page: the overblowing ones, each in just intonation against the drones and equal tempered.
// droneTrimDb (2026-12-04, Norm: default to the Blanc balance): the staple pipes' chanters came out louder against
// the drones than the pipes the slider was calibrated on, so 0.5 had drifted to 16-26 dB under the chanter. The trim
// puts the grand bourdon at 0.5 back at -17 dB (rms, the middle of the recording's 15-19), averaged over each pipe's
// first-register notes at bag 0.47 (tests/test_cornemuse_js.py::test_drone_default_is_the_blanc_balance).
if (typeof VW_INSTRUMENTS !== 'undefined') {
  const pipes = [
    // Norm 2026-12-03: only the overblowing pipes stay on the page (the one-register cornemuse_c / cornemuse_g data
    // remain in the repo and in this file's data block, unlisted).
    // The 23 pouces with the 16 pouces' cone-shaped staple at C size (cornemuse_c_staple, 2026-12-03: staple x1.45, bore
    // below the throat x0.95, 2 mm thumb hole); it replaced cornemuse_c_octave under the same page keys, so a saved choice holds.
    // thumb: the hole follows the sensor (a slight lift = a pinch, for D5); a 'h' key sets it 40 % open (D5 needs that much)
    ['cornemuseCOctave', 'Grande cornemuse bourbonnaise, 23 pouces (C)', 60, typeof VW_CORNEMUSE_C_STAPLE !== 'undefined' ? VW_CORNEMUSE_C_STAPLE : null, { fmin: 200, fmax: 1200, window: 0.008 },
      { breathMap: VW_CORNEMUSE_OCT_BREATH, breathFn: vwCornemuseOctBreath, thumbLinear: true, thumbHalf: 0.6, droneTrimDb: 3.0 }],
    ['cornemuseCOctaveEqual', 'Grande cornemuse bourbonnaise, 23 pouces (C), equal tempered', 60, typeof VW_CORNEMUSE_C_STAPLE_EQUAL !== 'undefined' ? VW_CORNEMUSE_C_STAPLE_EQUAL : null, { fmin: 200, fmax: 1200, window: 0.008 },
      { breathMap: VW_CORNEMUSE_OCT_BREATH, breathFn: vwCornemuseOctBreath, thumbLinear: true, thumbHalf: 0.6, droneTrimDb: -0.9 }],
    // The authentic variant of the 23 pouces (Norm 2026-12-29, after Blanc): the low note about 3/4 tone under the
    // tonic (bell vents 20 mm toward the reed) and a forked minor sixth; the 23 pouces above is unchanged.
    ['cornemuseCOctaveAuthentic', 'Grande cornemuse bourbonnaise, 23 pouces (C), authentic', 60, typeof VW_CORNEMUSE_C_STAPLE_AUTHENTIC !== 'undefined' ? VW_CORNEMUSE_C_STAPLE_AUTHENTIC : null, { fmin: 200, fmax: 1200, window: 0.008 },
      { breathMap: VW_CORNEMUSE_OCT_BREATH, breathFn: vwCornemuseOctBreath, thumbLinear: true, thumbHalf: 0.6, droneTrimDb: 3.0 }],
    // The 16 pouces with a cone-shaped reed staple (cornemuse_g_staple): A5, B5 (thumb pinched) and C6 overblown.
    ['cornemuseGStaple', 'Cornemuse bourbonnaise, 16 pouces (G)', 67, typeof VW_CORNEMUSE_G_STAPLE !== 'undefined' ? VW_CORNEMUSE_G_STAPLE : null, { fmin: 300, fmax: 1800, window: 0.006 },
      { breathMap: VW_CORNEMUSE_G_OCT_BREATH, breathFn: vwCornemuseOctBreath, thumbLinear: true, thumbHalf: 0.8, droneTrimDb: 8.7 }],
    ['cornemuseGStapleEqual', 'Cornemuse bourbonnaise, 16 pouces (G), equal tempered', 67, typeof VW_CORNEMUSE_G_STAPLE_EQUAL !== 'undefined' ? VW_CORNEMUSE_G_STAPLE_EQUAL : null, { fmin: 300, fmax: 1800, window: 0.006 },
      { breathMap: VW_CORNEMUSE_G_OCT_BREATH, breathFn: vwCornemuseOctBreath, thumbLinear: true, thumbHalf: 0.8, droneTrimDb: 5.7 }],
  ];
  for (const [key, name, midiNote, d, tracker, opt = {}] of pipes) {
    if (!d) continue;
    const droneData = midiNote === 67 ? VW_DRONE_G : VW_DRONE_C, petitData = midiNote === 67 ? VW_DRONE_GP : VW_DRONE_CP;
    const dd = Object.assign({}, d, { drone: droneData, petit: petitData, droneTrim: Math.pow(10, (opt.droneTrimDb || 0) / 20) }, opt.breathFn ? { breathFn: opt.breathFn } : {});
    VW_INSTRUMENTS[key] = {
      name, holes: 7, reed: true, bell: false, midiNote, chart: d.chart, breathMap: opt.breathMap || VW_CORNEMUSE_BREATH,
      thumbLinear: !!opt.thumbLinear, thumbHalf: opt.thumbHalf,
      // One slider per drone (Norm 2026-12-04), each 0..1.5; 0 = that drone off.
      droneParts: [['level', 'Grand bourdon (' + droneData.note + ')'], ['petitLevel', 'Petit bourdon (' + petitData.note + ')']],
      droneLevel: 0.5, droneMax: 1.5,
      make: (sampleRate) => ({ w: new VwCornemuse(sampleRate, dd), rawGain: 1100 / d.rawPeak }), tracker,
    };
  }
}

if (typeof module !== 'undefined') module.exports = { VwDoubleReed, VwChanter, VwCornemuse, VwShawm, VwDrone, VW_DRONE_C, VW_DRONE_G, VW_DRONE_CP, VW_DRONE_GP, VW_PETIT_DB, vwDroneGain, vwCornemuseBreath, vwCornemuseOctBreath, VW_DOUBLE_REED_DEFAULT, VW_CORNEMUSE_C: (typeof VW_CORNEMUSE_C !== 'undefined') ? VW_CORNEMUSE_C : null };
