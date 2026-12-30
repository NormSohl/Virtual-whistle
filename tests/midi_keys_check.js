// Plain MIDI keys (web/midi-keys.js) against the built page's own worklet; prints a JSON report for
// tests/test_midi_keys.py.
'use strict';
const path = require('path');
const { loadPage, pitchOf, cents } = require('../tools/instruments/key-tuning.js');
const root = path.join(__dirname, '..'), page = loadPage(root);
const out = { tuning: [], slurs: [], logic: {} };
for (const inst of ['generationD', 'generationDLowC']) {
  const low = inst === 'generationD' ? 74 : 72;
  // Every fingered key and two bent ones (F, C), at the softest and hardest touch, each from silence.
  const notes = Object.keys(page.VwKeys.FINGERED).map(Number).filter((n) => n >= low).concat([77, 84, 98]);
  for (const note of notes) for (const v of [1, 127]) {
    const w = page.make(inst); w.send([0x90, note, v]); const f = pitchOf(page, w.render(0.6));
    out.tuning.push([inst, note, v, f ? cents(f, note) : null]);
  }
  // Slurs across the register break and over the whole range.
  for (const [a, b] of [[85, 86], [86, 85], [74, 86], [86, 74], [low, 98], [98, low], [83, 88], [97, 76]]) {
    const w = page.make(inst); w.send([0x90, a, 76]); w.render(0.25); w.send([0x90, b, 76]); const f = pitchOf(page, w.render(0.45));
    out.slurs.push([inst, a, b, f ? cents(f, b) : null]);
  }
}
const L = out.logic, player = () => new page.VwKeys.Player(page.REG), on = (p, n, v = 80) => p.message([0x90, n, v]), cc = (p, n, v) => p.message([0xB0, n, v]);
let p = player();
L.before = p.state('generationD');
on(p, 74); on(p, 78); L.newest = p.state('generationD').note;
p.message([0x80, 78, 0]); L.back = p.state('generationD').note;
p.message([0x90, 74, 0]); L.off = p.state('generationD').breath;                    // note on at velocity 0 = note off
p = player(); cc(p, 64, 127); on(p, 74); p.message([0x80, 74, 0]); L.pedalHeld = p.state('generationD').breath > 0; cc(p, 64, 0); L.pedalUp = p.state('generationD').breath;
p = player(); on(p, 74, 1); const soft = p.state('generationD').breath; on(p, 74, 127); L.velocity = [soft, p.state('generationD').breath];
cc(p, 2, 0); L.breathZero = p.state('generationD').breath; cc(p, 2, 127); L.breathFull = p.state('generationD').breath;
p = player(); on(p, 74, 40); const rest = p.state('generationD').breath; cc(p, 1, 127); const up = p.state('generationD').breath; cc(p, 1, 0); L.wheel = [rest, up, p.state('generationD').breath];
p = player(); on(p, 76); const r0 = p.state('generationD').ratio; p.message([0xE0, 127, 127]); const rUp = p.state('generationD').ratio; p.message([0xE0, 0, 0]);
L.bend = [1200 * Math.log2(rUp / r0), 1200 * Math.log2(p.state('generationD').ratio / r0)];
L.fold = [page.VwKeys.voice(60, false).note, page.VwKeys.voice(72, false).note, page.VwKeys.voice(72, true).note, page.VwKeys.voice(110, false).note];
L.bent = [77, 84, 98].map((n) => page.VwKeys.voice(n, false).semis);
p = player(); on(p, 74); cc(p, 123, 0); L.allOff = p.state('generationD').breath;
console.log(JSON.stringify(out));
