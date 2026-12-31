// Feeds MIDI messages to the built page in jsdom: keys finger the whistle, a WARBL's own notes do not.
// Run: node tests/midi_keys_page.mjs   (needs the jsdom package; NODE_DEPS=folder that has node_modules/jsdom)
import { createRequire } from 'module';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';

const here = path.dirname(fileURLToPath(import.meta.url));
const { JSDOM } = createRequire(path.join(process.env.NODE_DEPS || here, 'package.json'))('jsdom');
const errors = [], posted = [];
const dom = new JSDOM(readFileSync(process.argv[2] || path.join(here, '..', 'web', 'play.html'), 'utf8'), {
  url: 'https://app.test/play.html', runScripts: 'dangerously', pretendToBeVisual: true,
  beforeParse(w) {
    w.addEventListener('error', (e) => errors.push(String(e.error || e.message)));
    w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
    w.scrollTo = () => {};
    // silent audio: enough of Web Audio for Start sound to succeed
    const node = () => ({ connect() {}, disconnect() {}, gain: { value: 0, setTargetAtTime() {} } });
    w.AudioContext = class {
      constructor() { this.state = 'running'; this.sampleRate = 48000; this.currentTime = 0; this.destination = {}; this.audioWorklet = { addModule: async () => {} }; }
      createGain() { return node(); }
      createConvolver() { return node(); }
      createBuffer(c, n) { const d = [new Float32Array(n), new Float32Array(n)]; return { getChannelData: (i) => d[i] }; }
      resume() { return Promise.resolve(); }
      suspend() { return Promise.resolve(); }
    };
    w.AudioWorkletNode = class { constructor() { this.port = { postMessage: (m) => posted.push(m), onmessage: null }; } connect() {} };
    w.URL.createObjectURL = () => 'blob:stub';
  },
});
const w = dom.window, $ = (id) => w.document.getElementById(id);
const frame = () => new Promise((r) => w.requestAnimationFrame(() => w.requestAnimationFrame(r)));
const inputs = new Map([['1', { id: '1', name: 'Keystation' }]]), sent = [];
w.navigator.requestMIDIAccess = async () => ({ inputs, outputs: new Map([['2', { id: '2', name: 'Keystation', send: (d) => sent.push(d) }]]), addEventListener() {} });
const key = async (name, id, data) => { inputs.get('1').onmidimessage({ data: Uint8Array.from(data), target: { id, name } }); await frame(); };
const checks = {};
$('midiBtn').click(); await new Promise((r) => setTimeout(r, 800));
checks.chip = $('midiChip').textContent === 'MIDI: Keystation';
checks.button = $('midiBtn').textContent === 'Disconnect WARBL';
await key('Keystation', '1', [0x90, 77, 90]);
checks.fingers = $('patOut').textContent === 'xxxxoo' && $('noteOut').textContent === 'F' && parseInt($('breathOut').textContent, 10) > 0;
await key('Keystation', '1', [0x80, 77, 0]);
checks.release = parseInt($('breathOut').textContent, 10) === 0 && $('noteOut').textContent === 'F';
await key('WARBL2', '9', [0x90, 74, 90]);
checks.warblNotesIgnored = $('patOut').textContent === 'xxxxoo' && parseInt($('breathOut').textContent, 10) === 0;
// a finger on the page takes the instrument back
$('key-D').dispatchEvent(new w.Event('pointerdown', { bubbles: true })); $('key-D').click(); await frame();
checks.touch = $('patOut').textContent === 'xxxxxx' && $('noteOut').textContent === 'D';
const pick = async (v) => { $('instSel').value = v; $('instSel').dispatchEvent(new w.Event('change')); await frame(); };
await pick('duduk'); await key('Keystation', '1', [0x90, 74, 90]);
checks.otherInstrument = $('midiChip').textContent === 'MIDI keys play the whistles only' && parseInt($('breathOut').textContent, 10) === 0;
await pick('generationD'); await key('Keystation', '1', [0x90, 74, 90]);
checks.backToWhistle = $('midiChip').textContent === 'MIDI: Keystation' && $('patOut').textContent === 'xxxxxx' && parseInt($('breathOut').textContent, 10) > 0;
$('midiBtn').click(); await frame();
checks.disconnect = $('midiBtn').textContent === 'Connect WARBL' && posted.filter((m) => 'holes' in m).pop().breath === 0;
const ctl = posted.filter((m) => 'holes' in m);
checks.sends = ctl.some((m) => m.ratio && m.ratio !== 1) && ctl[ctl.length - 1].ratio === 1;
const failed = Object.keys(checks).filter((k) => !checks[k]);
console.log(JSON.stringify(checks));
if (errors.length) console.log('page errors:', errors);
console.log(failed.length || errors.length ? 'FAILED: ' + failed.join(', ') : 'all ok');
process.exit(failed.length || errors.length ? 1 : 0);
