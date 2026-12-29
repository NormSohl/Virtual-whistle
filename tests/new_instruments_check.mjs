// New instruments on the built page, in headless Chrome: announced at the top, first in the menu under New until picked,
// and downloaded files loaded by themselves only when nobody has touched the page. Used by tests/test_new_instruments.py.
//   node tests/new_instruments_check.mjs <chrome> <url> <instrument file> [screenshot.png]
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [chromePath, url, testFile, shot] = process.argv.slice(2);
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

await cmd('Runtime.enable'); await cmd('Page.enable');
const file = JSON.parse(readFileSync(testFile, 'utf8')), other = Object.assign({}, file, { id: 'second-test', meta: Object.assign({}, file.meta, { name: 'Second test' }) });
let script = null, fails = 0;
const say = (ok, msg, got) => { if (!ok) fails++; console.log((ok ? 'ok   ' : 'FAIL ') + msg + (ok ? '' : ' ' + JSON.stringify(got))); };
async function load(extra) {   // as the app: the files, and the bridge to it, are there before the page runs
  if (script) await cmd('Page.removeScriptToEvaluateOnNewDocument', { identifier: script });
  script = (await cmd('Page.addScriptToEvaluateOnNewDocument', { source: 'window.VW_EXTRA_FILES = ' + JSON.stringify(extra) + '; window.__posts = []; window.webkit = { messageHandlers: { vwmidi: { postMessage: (m) => __posts.push(m.op) } } };' })).result.identifier;
  await cmd('Page.navigate', { url: 'about:blank' }); await sleep(100);
  await cmd('Page.navigate', { url });
  for (let i = 0; i < 100; i++) { try { if (await ev("document.readyState === 'complete' && typeof start === 'function' && typeof news === 'object'")) return; } catch (e) {} await sleep(100); }
  done(2, 'the page did not load');
}
const look = () => ev(`(() => { const b = document.getElementById('newBar'), g = instSel.firstElementChild;
  return { bar: b.hidden ? null : b.textContent, group: g.label || null, first: g.firstElementChild ? g.firstElementChild.value : g.value, inst, sel: instSel.value, n: instSel.options.length }; })()`);
const reloads = () => ev("__posts.filter((x) => x === 'reloadPage').length");
let r;
await load([]); r = await look();
say(r.bar === null && r.group === 'Whistles', 'first visit: the built-in instruments are not announced', r);
const n = r.n;
await ev("__vwInstrumentsChanged({ updated: '2026-12-21' })");
say(await reloads() === 1, 'files arrive before anyone touches the page: it loads them by itself');
await load([file]); r = await look();
say(r.bar && r.bar.includes('New instrument: ' + file.meta.name) && r.bar.includes(file.meta.news) && r.group === 'New' && r.first === file.id && r.n === n + 1 && r.inst !== file.id && r.sel === r.inst, 'a downloaded instrument is announced, and first in the menu under New', r);
if (shot) { await cmd('Emulation.setDeviceMetricsOverride', { width: 1210, height: 834, deviceScaleFactor: 1, mobile: false }); await cmd('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] }); await sleep(300); writeFileSync(shot, Buffer.from((await cmd('Page.captureScreenshot')).result.data, 'base64')); await cmd('Emulation.clearDeviceMetricsOverride'); }
await load([file]); r = await look();
say(r.bar && r.group === 'New', 'not tried yet: still announced the next time', r);
await ev("[...document.querySelectorAll('#newBar button')].find((b) => b.textContent === 'Try it').click()"); r = await look();
say(r.inst === file.id && r.sel === file.id && r.bar === null && r.group === 'Whistles' && r.n === n + 1, 'Try it picks it; the announcement goes and it moves to its own folder', r);
// Under development until Norm signs off (Norm 2026-12-29): a new instrument says so in the menu and the panel; signed-off ones don't.
r = await ev(`(() => { const t = (k) => [...instSel.options].find((o) => o.value === k).textContent;
  return { newLabel: t(${JSON.stringify(file.id)}), oldLabel: t('generationD'), note: !document.getElementById('instDev').hidden,
    midi: document.getElementById('midiOutTitle').textContent }; })()`);
say(r.newLabel === file.meta.name + ' (under development)' && r.oldLabel === 'Generation D' && r.note && r.midi.includes('(under development)'),
  'a new instrument and MIDI out say "under development"; a signed-off instrument does not', r);
await ev("pickInstrument('generationD')");
say(await ev("document.getElementById('instDev').hidden"), 'the panel note goes for a signed-off instrument');
const tuned = JSON.parse(JSON.stringify(file)); tuned.version = '2099.01.01'; tuned.holes[0].dia_mm += 0.1;
await load([tuned]); r = await look();
say(r.bar === null && r.group === 'Whistles' && r.inst === file.id, 'a new version of it is not announced', r);
await load([file, other]); r = await look();
say(r.bar && r.bar.includes('Second test') && !r.bar.includes(file.meta.name) && r.first === 'second-test', 'only the newer one is announced', r);
await ev("[...document.querySelectorAll('#newBar button')].find((b) => b.textContent === 'Close').click()"); r = await look();
say(r.bar === null && r.group === 'New', 'Close hides the announcement; it stays under New', r);
await load([file, other]); r = await look();
say(r.bar === null && r.group === 'New', 'and stays closed the next time', r);
await ev("window.dispatchEvent(new Event('pointerdown')); __vwInstrumentsChanged({ updated: '2026-12-21' })");
say(await reloads() === 0 && await ev("document.getElementById('instOut').textContent.includes('next time the app starts')"), 'files arrive while someone is using the page: nothing is interrupted');
await load([]); r = await look();
say(r.bar === null && r.group === 'Whistles' && r.inst === 'generationD', 'instruments gone from the server: menu and choice are sound', r);
say(!errors.length, 'no page errors', errors);
done(fails ? 1 : 0);
