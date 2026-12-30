// Plays the built play page in headless Chrome and reports the audio of each instrument as JSON.
// Used by tests/test_page_chrome.py. node tests/page_audio_check.mjs <chrome> <url> <inst,inst,...>
//
// Chrome plays to no device in headless mode, but the AudioWorklet runs and an AnalyserNode on the page's
// output bus (roomBus) reads the signal. Each instrument is chosen with the menu, the page's breath is set
// to 0.5 for 1.5 s and the last 4096 samples are measured, then breath goes back to 0: so a whistle -> reed
// switch happens after sound has played, which is what silenced the page on 2026-12-04.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [chromePath, url, list] = process.argv.slice(2);
const insts = list.split(',');
const profile = mkdtempSync(join(tmpdir(), 'vw-chrome-'));
const port = 9300 + Math.floor(Math.random() * 600);
const chrome = spawn(chromePath, ['--headless=new', `--remote-debugging-port=${port}`, '--autoplay-policy=no-user-gesture-required',
  '--no-first-run', '--no-default-browser-check', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const done = (code, msg) => { if (msg) console.error(msg); try { chrome.kill(); } catch (e) {} try { rmSync(profile, { recursive: true, force: true }); } catch (e) {} process.exit(code); };
setTimeout(() => done(2, 'timed out'), 120000);

let ws;
for (let i = 0; i < 100 && !ws; i++) {
  try {
    const pages = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    const p = pages.find((x) => x.type === 'page');
    if (p) ws = new WebSocket(p.webSocketDebuggerUrl);
  } catch (e) {}
  if (!ws) await sleep(100);
}
if (!ws) done(2, 'Chrome did not start');
await new Promise((r) => (ws.onopen = r));
let id = 0;
const pend = new Map(), errors = [];
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); }
  else if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
};
const cmd = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expression) => {
  const r = await cmd('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || 'evaluate failed');
  return r.result.result.value;
};

await cmd('Runtime.enable');
await cmd('Page.enable');
await cmd('Page.navigate', { url });
for (let i = 0; i < 100; i++) { if (await ev("document.readyState === 'complete' && typeof start === 'function'")) break; await sleep(100); }
const engine = await ev(`(async () => {
  const before = [document.getElementById('startBtn').textContent, document.getElementById('startBtn').classList.contains('on')];
  await start();
  window.__an = ctx.createAnalyser(); __an.fftSize = 4096; roomBus.connect(__an);
  return { state: ctx.state, engine: document.getElementById('engineOut').textContent, before };
})()`);
const results = [];
for (const k of insts) {
  results.push(await ev(`(async () => {
    instSel.value = ${JSON.stringify(k)}; instSel.dispatchEvent(new Event('change'));
    breath = 0.5; send();
    await new Promise((r) => setTimeout(r, 1500));
    const b = new Float32Array(__an.fftSize); __an.getFloatTimeDomainData(b);
    let s = 0, bad = 0, peak = 0;
    for (const x of b) { if (!Number.isFinite(x)) { bad++; continue; } s += x * x; peak = Math.max(peak, Math.abs(x)); }
    breath = 0; send();
    await new Promise((r) => setTimeout(r, 300));
    scrollTo(0, 0); await new Promise((r) => requestAnimationFrame(() => r()));
    const headerTop = document.querySelector('header').getBoundingClientRect().top;   // 2026-12-04: a body class made the page unscrollable
    return { inst: ${JSON.stringify(k)}, selected: inst, rms: Math.sqrt(s / b.length), peak, nonfinite: bad, headerTop,
      how: [...document.querySelectorAll('.note.how')].filter((n) => n.offsetParent).map((n) => n.textContent),
      howLink: document.getElementById('howLink').href };
  })()`));
}
// Drones box (Norm 2026-12-04): a slider per cornemuse drone, each with a Mute button at its start, as the page sends
// them to the engine; and the row order under the instrument (Connect WARBL, Start sound, then the drones).
const drones = await ev(`(async () => {
  instSel.value = 'cornemuseCOctave'; instSel.dispatchEvent(new Event('change'));
  const sliders = [...document.querySelectorAll('#droneSliders input[type=range]')];
  const mutes = [...document.querySelectorAll('#droneSliders .drone-mute')];
  const before = droneCfg();
  sliders[1].value = '0'; sliders[1].dispatchEvent(new Event('input'));
  const petitOff = droneCfg();
  sliders[1].value = '0.5'; sliders[1].dispatchEvent(new Event('input'));
  mutes[0].click();
  const grandMuted = droneCfg(), label = mutes[0].textContent;
  mutes[1].click();
  const allMuted = droneCfg();
  mutes[0].click(); mutes[1].click();
  const order = [...document.querySelector('.setup-grid').children].map((e) => e.id || e.className);
  const top = [...document.querySelector('header .top-right').children].map((e) => e.className);   // Norm: buttons under the status chips
  const btns = [...document.querySelectorAll('.setup-btns .btn')].filter((b) => b.offsetParent).map((b) => b.id);
  return { sliders: sliders.map((s) => s.max), mutesFirst: mutes.map((m) => m === m.parentElement.firstElementChild), before, petitOff, grandMuted, allMuted, label, after: droneCfg(), order, top, btns,
    lipShown: getComputedStyle(document.querySelector('.lip-only')).display !== 'none' };
})()`);
// Buttons (Norm 2026-12-04): sound lit only while on and then 'Sound off'; WARBL lit while connected, 'Disconnect WARBL'.
const buttons = await ev(`(async () => {
  const st = (id) => { const b = document.getElementById(id); return [b.textContent, b.classList.contains('on')]; };
  const r = { soundOn: st('startBtn'), chipOn: document.getElementById('audioChip').textContent };
  await toggleSound(); r.soundOff = st('startBtn'); r.ctxOff = ctx.state; r.chipOff = document.getElementById('audioChip').textContent;
  await toggleSound(); r.soundAgain = st('startBtn'); r.ctxAgain = ctx.state;
  r.warblOff = st('midiBtn'); showWarbl(true); r.warblOn = st('midiBtn');
  disconnectWarbl(); r.warblAfter = st('midiBtn'); r.chipAfter = document.getElementById('midiChip').textContent;
  return r;
})()`);
console.log(JSON.stringify({ engine, results, errors, drones, buttons }));
done(0);
