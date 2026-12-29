// Checks the iPad app's Web MIDI shim (ios/midi-shim.js, compiled into the app as MIDIShim.swift) against the real play
// page in jsdom (audio stubbed), with a simulated app bridge in place of CoreMIDI: the bridge lists a WARBL, answers
// the page's stream request with INFO and 2 ms sensor frames (batched as the app batches them), and records what
// the page sends. Passes when the page shows the sensor stream with no lost or bad frames, takes breath and
// fingering from it, and sent the stream config and info request to the WARBL.
// Run: node ios/tests/shim-check.mjs   (needs the jsdom package; NODE_DEPS=folder that has node_modules/jsdom)
import { createRequire } from 'module';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(process.env.NODE_DEPS || here, 'package.json'));
const { JSDOM } = require('jsdom');
const app = path.join(here, '..', 'VirtualWoodwinds.swiftpm', 'Resources');
const shim = readFileSync(path.join(here, '..', 'midi-shim.js'), 'utf8');

// Fake app bridge + WARBL, installed before the shim (the app's WKScriptMessageHandler takes its place).
const fake = `(() => {
  const HEADER = [0xF0, 0x00, 0x03, 0x0F, 0x03];
  const pack = (type, fields, len) => {               // fields: [bits, value]..., MSB first into 7-bit bytes
    const bits = [];
    for (const [n, v0] of fields) { const v = v0 < 0 ? v0 + 2 ** n : v0; for (let i = n - 1; i >= 0; i--) bits.push(Math.floor(v / 2 ** i) % 2); }
    const out = [...HEADER, type];
    for (let i = 0; i < len - 7; i++) { let b = 0; for (let k = 0; k < 7; k++) b = b * 2 + (bits[i * 7 + k] || 0); out.push(b); }
    out.push(0xF7); return out;
  };
  const info = () => pack(0x10, [[16, 48], ...Array(9).fill([16, 100]), ...Array(9).fill([16, 900]), [16, 0], [16, 0], [16, 0], [16, 2], [16, 1000]], 62);
  let seq = 0, ts = 0, timer = null;
  window.__fake = { sent: [], frames: 0, pressure: 1000, holes: Array(9).fill(900), motion: [0, 0, 0, 0] };   // motion: accelY, roll, elevation, yaw (s16)
  const frame = () => {
    const f = pack(0x01, [[14, seq], [21, ts], ...window.__fake.holes.map((h) => [10, h]), [14, window.__fake.pressure],
      ...window.__fake.motion.map((v) => [16, v]), [9, 0], [7, 0]], 39);
    seq = (seq + 1) % 16384; ts = (ts + 66) % 2097152; window.__fake.frames++; return f;
  };
  const deliver = (msgs) => setTimeout(() => window.__vwMidiIn(msgs.map((m) => ['111', m])), 0);
  window.webkit = { messageHandlers: { vwmidi: { postMessage(m) {
    m = JSON.parse(JSON.stringify(m));                 // as WebKit copies it
    if (m.op === 'open') setTimeout(() => window.__vwMidiPorts({ inputs: [{ id: '111', name: 'WARBL' }], outputs: [{ id: '222', name: 'WARBL' }, { id: '333', name: 'Network Session 1' }] }), 5);
    if (m.op !== 'send') return;
    window.__fake.sent.push(m);
    const d = m.data;
    if (d[5] === 0x21) deliver([info()]);
    if (d[5] === 0x20 && d[6] & 1 && !timer) timer = setInterval(() => deliver([frame(), frame(), frame(), frame(), frame()]), 10);
    if (d[5] === 0x20 && !(d[6] & 1)) { clearInterval(timer); timer = null; }
  } } } };
})();`;

const errors = [];
// https URL rather than file: jsdom gives a file: page an opaque origin with no localStorage.
const dom = new JSDOM(readFileSync(path.join(app, 'play.html'), 'utf8'), {
  url: 'https://app.test/play.html', runScripts: 'dangerously', pretendToBeVisual: true,
  beforeParse(window) {
    window.addEventListener('error', (e) => errors.push(String(e.error || e.message)));
    // No audio in jsdom: an engine stub that is enough for the page to start; the MIDI path is what is checked.
    window.AudioContext = class { constructor() { this.state = 'running'; this.sampleRate = 48000; this.currentTime = 0; this.destination = {}; this.baseLatency = 0.005; this.outputLatency = 0.01;
      this.audioWorklet = { addModule: () => Promise.resolve() }; }
      createGain() { return { gain: { value: 1, setValueAtTime() {}, setTargetAtTime() {}, linearRampToValueAtTime() {} }, connect() { return this; }, disconnect() {} }; }
      createConvolver() { return { connect() { return this; }, disconnect() {} }; }
      createBuffer() { return { getChannelData: () => new Float32Array(1) }; }
      createBiquadFilter() { return { frequency: { value: 0 }, Q: { value: 0 }, gain: { value: 0 }, connect() { return this; }, disconnect() {} }; }
      createDynamicsCompressor() { return { threshold: {}, knee: {}, ratio: {}, attack: {}, release: {}, connect() { return this; }, disconnect() {} }; }
      resume() { return Promise.resolve(); } suspend() { return Promise.resolve(); } };
    window.AudioWorkletNode = class { constructor() { this.port = { postMessage() {}, onmessage: null }; } connect() { return this; } disconnect() {} };
    window.URL.createObjectURL = () => 'blob:stub';
    window.matchMedia = window.matchMedia || (() => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
    window.performance.now = window.performance.now.bind(window.performance);
    window.eval(fake);
    window.eval(shim);
  },
});
const w = dom.window;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
await wait(300);
const isApp = w.__vwApp === true;
w.document.getElementById('midiBtn').click();
await wait(2500);
const chip = w.document.getElementById('midiChip').textContent;
const btn = w.document.getElementById('midiBtn').textContent;
const r = { sent: w.__fake.sent, frames: w.__fake.frames };
w.__fake.pressure = 1000 + 600; w.__fake.holes = [900, 100, 100, 100, 100, 100, 100, 900, 900];
await wait(400);
const after = w.eval('({ breath, holes: Array.from(holes), thumb })');
// Center: the WARBL tilted 20 degrees up, Center pressed; the page saves that position (Norm 2026-12-12).
w.__fake.motion = [0, 0, Math.round(20 * 32767 / 180), 0];
await wait(100);
w.document.getElementById('lipCenterBtn').click();
await wait(200);
let savedZero = null; try { savedZero = JSON.parse(w.localStorage.getItem('vw.motionZero')); } catch (e) {}
w.close();

const toWarbl = r.sent.filter((m) => m.id === '222');
const toOther = r.sent.filter((m) => m.id === '333');
const checks = {
  'shim installed': isApp,
  'button reads Disconnect WARBL': /Disconnect WARBL/.test(btn),
  'chip shows the sensor stream': /sensor stream/.test(chip),
  'no lost frames': /lost 0\b/.test(chip),
  'no bad frames': /bad 0\b/.test(chip),
  'stream config sent to the WARBL': toWarbl.some((m) => m.data[5] === 0x20 && (m.data[6] & 1)),
  'info request sent to the WARBL': toWarbl.some((m) => m.data[5] === 0x21),
  'nothing sent to the other output': toOther.length === 0,
  'breath reaches the page': after.breath > 0,
  'fingering reaches the page': after.holes && after.holes.some((h) => h > 0.9) && after.holes.some((h) => h < 0.1),
  'Center position saved': !!savedZero && Math.abs(savedZero.y - 20) < 0.1,
  'no page errors': errors.length === 0,
};
console.log('chip:', chip);
console.log('frames sent:', r.frames, 'after:', JSON.stringify(after));
if (errors.length) console.log('errors:', errors);
let ok = true;
for (const [k, v] of Object.entries(checks)) { console.log((v ? 'PASS ' : 'FAIL ') + k); ok = ok && !!v; }
process.exit(ok ? 0 : 1);
