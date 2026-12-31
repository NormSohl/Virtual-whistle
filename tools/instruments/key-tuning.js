// Plays the built page's own worklet (web/play.html) as plain MIDI keys drive it, to measure and tune them.
//   node tools/instruments/key-tuning.js            prints the CENTS table for web/midi-keys.js
// tests/midi-keys-play.js loads it to render audio for the tests.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');

function loadPage(root, sr = 48000) {
  const html = fs.readFileSync(path.join(root, 'web/play.html'), 'utf8');
  const cut = (a, b) => { const i = html.indexOf(a); if (i < 0) throw new Error('not in play.html: ' + a); return html.slice(i + a.length, html.indexOf(b, i + a.length)); };
  const model = cut('<script type="text/plain" id="modelSrc">', '</script>');
  const proc = cut('const PROC = `', '`;\n');
  const reg = cut('const REG = ', '\n};') + '\n}';
  let Proc = null;
  const ctx = { console, sampleRate: sr, currentFrame: 0, registerProcessor: (n, c) => { Proc = c; },
    AudioWorkletProcessor: class { constructor() { this.port = { postMessage() {}, onmessage: null }; } } };
  vm.createContext(ctx);
  vm.runInContext(model + '\n' + proc + '\nthis.VwKeys = VwKeys; this.REG = ' + reg + '; this.VwPitchTracker = VwPitchTracker;', ctx);
  return { sr, ctx, REG: ctx.REG, VwKeys: ctx.VwKeys, make(inst) {
    const node = new Proc();
    const post = (m) => node.port.onmessage({ data: m });
    post({ wall: 'release', inst });
    const player = new ctx.VwKeys.Player(ctx.REG);
    // Renders `sec` seconds of what the keys now ask for.
    const render = (sec, s = player.state(inst)) => {
      const n = Math.round(sec * sr / 128), out = new Float32Array(n * 128), block = [new Float32Array(128), new Float32Array(128)];
      if (s) post({ holes: s.holes.map((h) => 1 - h), breath: s.breath, lip: 0, ratio: s.ratio, foot: 1 });
      for (let b = 0; b < n; b++) { node.process([], [block]); out.set(block[0], b * 128); }
      return out;
    };
    return { node, player, render, send: (msg) => player.message(msg) };
  } };
}

// Median pitch of the last part of a render, Hz (0: no steady tone).
function pitchOf(page, audio, from = 0.4) {
  const tr = new page.ctx.VwPitchTracker(page.sr, { fmin: 400, fmax: 4200, onDb: -80, offDb: -90 }), got = [];
  for (let o = 0; o + 128 <= audio.length; o += 128) {
    tr.push(audio.subarray(o, o + 128), 1);
    if (o > audio.length * from && tr.raw > 0 && tr.aper < 0.2) got.push(tr.raw);
  }
  got.sort((a, b) => a - b);
  return got.length > 20 ? got[got.length >> 1] : 0;
}
const hz = (note) => 440 * Math.pow(2, (note - 69) / 12);
const cents = (f, note) => 1200 * Math.log2(f / hz(note));
module.exports = { loadPage, pitchOf, hz, cents };

if (require.main === module) {
  const root = path.join(__dirname, '..', '..'), page = loadPage(root);
  for (const inst of ['generationD', 'generationDLowC']) {
    const table = {};
    for (const [k] of Object.entries(page.VwKeys.FINGERED)) {
      const note = Number(k);
      if (note === 72 && inst !== 'generationDLowC') continue;
      for (const key of Object.keys(page.VwKeys.CENTS[inst])) delete page.VwKeys.CENTS[inst][key];
      let c = 0;
      for (let pass = 0; pass < 3; pass++) {   // correct, measure again
        page.VwKeys.CENTS[inst][note] = c;
        const w = page.make(inst);
        w.send([0x90, note, 76]);
        const f = pitchOf(page, w.render(0.8));
        if (!f) { c = NaN; break; }
        c -= cents(f, note);
      }
      table[note] = Math.round(c);
    }
    console.log(inst + ': ' + JSON.stringify(table).replace(/"/g, ''));
  }
}
