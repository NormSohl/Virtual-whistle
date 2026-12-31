// Plain MIDI controllers play the whistles (Norm 2026-12-30): note = fingering and register, velocity (or CC 2, CC 11,
// the mod wheel) = breath, the usual 2-semitone pitch bend. No MPE, no wide bends. Pure logic, no DOM: the page and its
// worklet inline this file, tests load it in node. A WARBL never comes through here.
const VwKeys = (() => {
  const BEND_SEMIS = 2;
  const D5 = 74, D7 = 98, C5 = 72;   // MIDI note numbers; C5 only on the low C instrument (R4)
  // Sounding note -> [fingering L1..R3 (and R4), register]. Notes between these take the fingering above, bent down.
  const FINGERED = {
    72: ['xxxxxxx', 0],
    74: ['xxxxxx', 0], 76: ['xxxxxo', 0], 78: ['xxxxoo', 0], 79: ['xxxooo', 0], 81: ['xxoooo', 0], 83: ['xooooo', 0], 85: ['oooooo', 0],
    86: ['oxxxxx', 1], 88: ['xxxxxo', 1], 90: ['xxxxoo', 1], 91: ['xxxooo', 1], 93: ['xxoooo', 1], 95: ['xooooo', 1], 97: ['oooooo', 1],
  };
  // Breath for a level 0..1: this part of the fingering's register band (page units, fraction of 1500 Pa).
  const BAND = [0.3, 0.7];
  // Cents added to each fingered note so that keys play at concert pitch (A 440). The whistle itself keeps the real
  // Generation D's tuning (up to about 70 cents sharp), which is what the WARBL plays. Measured by
  // tools/instruments/key-tuning.js at the middle level; tests/test_midi_keys.py checks them against the model.
  const CENTS = {
    generationD: { 74: -33, 76: -30, 78: -13, 79: -49, 81: -34, 83: -73, 85: -72, 86: -58, 88: -32, 90: -17, 91: -53, 93: -37, 95: -75, 97: -65 },
    generationDLowC: { 72: -33, 74: -32, 76: -29, 78: -13, 79: -49, 81: -34, 83: -73, 85: -72, 86: -57, 88: -32, 90: -17, 91: -53, 93: -37, 95: -75, 97: -65 },
  };

  // A key as the whistle plays it: fold by octaves into range, pick the fingering, and the semitones to bend it.
  function voice(note, lowC) {
    const low = lowC ? C5 : D5;
    let n = note;
    while (n < low) n += 12;
    while (n > D7) n -= 12;
    const has = (k) => FINGERED[k] && (lowC || k !== C5);
    for (const d of [0, 1, -1, 2, -2]) if (has(n + d)) return { note: n, base: n + d, pattern: FINGERED[n + d][0], register: FINGERED[n + d][1], semis: -d };
    return null;
  }

  const breathFor = (band, level) => band[0] + (band[1] - band[0]) * (BAND[0] + (BAND[1] - BAND[0]) * level);

  // One player, one note at a time: the newest key wins, and releasing it goes back to the one still held.
  class Player {
    constructor(reg) { this.reg = reg; this.reset(); }
    reset() {
      this.held = [];          // { note, velocity, up: released while the pedal is down }
      this.pedal = false; this.breathCc = null; this.mod = 0; this.bend = 0;
      this.last = null;        // the last key played: its fingering and pitch stay while the note dies away
    }
    holding() { return this.held.length > 0; }
    // One MIDI message. True when it changes what the whistle should be doing.
    message(data) {
      const st = data[0] & 0xF0, d1 = data[1], d2 = data[2];
      if (st === 0x90 && d2 > 0) {
        this.held = this.held.filter((h) => h.note !== d1);
        this.held.push({ note: d1, velocity: d2, up: false });
        this.last = this.held[this.held.length - 1];
        return true;
      }
      if (st === 0x80 || st === 0x90) return this.release(d1);
      if (st === 0xE0) { this.bend = Math.max(-1, Math.min(1, ((d2 << 7 | d1) - 8192) / 8192)); return this.last !== null; }
      if (st !== 0xB0) return false;
      if (d1 === 2 || d1 === 11) this.breathCc = d2;              // a breath controller: 0 is silent
      else if (d1 === 1) this.mod = d2;                           // the wheel at rest hands breath back to velocity
      else if (d1 === 64) { this.pedal = d2 >= 64; if (!this.pedal) this.drop((h) => h.up); }
      else if (d1 === 120 || d1 === 123) { this.pedal = false; this.drop(() => true); }
      else if (d1 === 121) { this.pedal = false; this.breathCc = null; this.mod = 0; this.bend = 0; this.drop((h) => h.up); }
      else return false;
      return this.last !== null;
    }
    release(note) {
      const h = this.held.find((k) => k.note === note);
      if (!h) return false;
      if (this.pedal) h.up = true; else this.drop((k) => k === h);
      return true;
    }
    drop(which) {
      this.held = this.held.filter((h) => !which(h));
      if (this.held.length) this.last = this.held[this.held.length - 1];
    }
    // What the whistle does now: { holes: seven covers (1 = closed), breath, ratio (pitch, 1 = the model's own), note }.
    // inst: the page's instrument key. null before the first key.
    state(inst) {
      if (!this.last) return null;
      const lowC = inst === 'generationDLowC';
      const v = voice(this.last.note, lowC);
      const band = this.reg[v.pattern][v.register];
      const level = this.breathCc !== null ? this.breathCc / 127 : this.mod > 0 ? this.mod / 127 : this.last.velocity / 127;
      const cents = ((CENTS[inst] || {})[v.base] || 0) + 100 * (v.semis + this.bend * BEND_SEMIS);
      const holes = [0, 0, 0, 0, 0, 0, 0];
      [...v.pattern].forEach((c, i) => { holes[i] = c === 'x' ? 1 : 0; });
      return { holes, breath: this.held.length && level > 0 ? breathFor(band, level) : 0, ratio: Math.pow(2, cents / 1200), note: v.note };
    }
  }
  return { BEND_SEMIS, FINGERED, BAND, CENTS, voice, breathFor, Player };
})();

// Plays a source at `ratio` times its own speed (cubic interpolation), so the whistle's sound is bent without touching
// the model. source.sample() produces the next sample as source.sv (heard) and source.sd (what MIDI out tracks).
// Until a ratio other than 1 is asked for it passes the source straight through, sample for sample.
class VwShift {
  constructor() { this.v = new Float64Array(4); this.d = new Float64Array(4); this.t = 0; this.r = 1; this.on = false; this.first = false; this.wet = 0; this.dry = 0; }
  pull(source) {
    const v = this.v, d = this.d;
    source.sample();
    v[0] = v[1]; v[1] = v[2]; v[2] = v[3]; v[3] = source.sv;
    d[0] = d[1]; d[1] = d[2]; d[2] = d[3]; d[3] = source.sd;
  }
  // One output sample into this.wet / this.dry. k: how fast the ratio follows (per sample, 0..1).
  step(source, ratio, k) {
    if (!this.on) {
      if (ratio === 1) { this.pull(source); this.wet = this.v[3]; this.dry = this.d[3]; return; }
      this.on = true; this.first = true; this.r = 1; this.t = 0;
      this.pull(source); this.pull(source); this.pull(source);   // the next output is the source's next sample
    }
    this.r += (ratio - this.r) * k;
    if (this.first) this.first = false;
    else { this.t += this.r; while (this.t >= 1) { this.pull(source); this.t -= 1; } }
    this.wet = vwCubic(this.v, this.t);
    this.dry = vwCubic(this.d, this.t);
  }
}
function vwCubic(p, t) {   // Catmull-Rom between p[1] and p[2]
  return p[1] + 0.5 * t * (p[2] - p[0] + t * (2 * p[0] - 5 * p[1] + 4 * p[2] - p[3] + t * (3 * (p[1] - p[2]) + p[3] - p[0])));
}
if (typeof module !== 'undefined') module.exports = { VwKeys, VwShift };
