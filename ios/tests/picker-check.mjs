// Checks the iPad app's instrument picker (web/picker, built into the page by web/build.py and into the app by ios/sync.py) in jsdom (audio
// stubbed), once with the page's own instruments and once with made-up private shawm and sax files added the way the
// app build adds them (tools/web/page-with-instruments.js).
// Run: node ios/tests/picker-check.mjs   (needs the jsdom package; NODE_DEPS=folder that has node_modules/jsdom)
import { createRequire } from 'module';
import { execFileSync } from 'child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from 'fs';
import { fileURLToPath } from 'url';
import { tmpdir } from 'os';
import path from 'path';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const require = createRequire(path.join(process.env.NODE_DEPS || here, 'package.json'));
const { JSDOM } = require('jsdom');
const appPage = path.join(root, 'ios', 'VirtualWoodwinds.swiftpm', 'Resources', 'play.html');

const checks = {};
const errors = [];
// jsdom has no animations; with `moving`, stand-ins record them and are finished by hand.
const load = async (file, storage, moving, dark) => {
  const dom = new JSDOM(readFileSync(file, 'utf8'), {
    url: 'https://app.test/play.html', runScripts: 'dangerously', pretendToBeVisual: true,
    beforeParse(window) {
      window.addEventListener('error', (e) => errors.push(String(e.error || e.message)));
      for (const [k, v] of Object.entries(storage || {})) window.localStorage.setItem(k, v);
      window.matchMedia = (q) => ({ matches: !!dark && q.includes('dark'), addEventListener() {}, removeEventListener() {} });
      window.scrollTo = () => {};
      window.URL.createObjectURL = () => 'blob:stub';
      if (moving) {
        window.__slides = [];
        window.Element.prototype.animate = function (frames, opts) { const a = { el: this, frames, opts, cancel() {} }; window.__slides.push(a); return a; };
        window.Element.prototype.getAnimations = () => [];
      }
    },
  });
  await new Promise((r) => setTimeout(r, 300));
  return dom.window;
};
const all = (w, sel) => [...w.document.querySelectorAll('#vwPicker ' + sel)];
const byText = (list, text) => list.find((e) => e.textContent.includes(text));
const peeking = (w) => all(w, '.vp-fams')[0].classList.contains('vp-peek');
// pick a family: a first tap brings the families back if only their strip shows
const family = (w, name) => { if (peeking(w)) byText(all(w, '.vp-fam'), name).click(); byText(all(w, '.vp-fam'), name).click(); };
const card = (w, title) => all(w, '.vp-card').find((c) => c.querySelector('h3').textContent === title);
const stored = (w) => Object.fromEntries(Object.keys(w.localStorage).map((k) => [k, w.localStorage.getItem(k)]));

// ---- the page's own instruments
let w = await load(appPage);
checks['rows open the first time'] = all(w, '.vp-fam').length === 5 && all(w, '.vp-card').length > 0;
checks['one family selected'] = all(w, '.vp-fam[aria-pressed="true"]').length === 1;
checks['families in full at first'] = !peeking(w);
const scrolls = [];
w.scrollTo = (o) => scrolls.push(o.top);
w.document.getElementById('vwPicker').getBoundingClientRect = () => ({ top: 130 });
Object.defineProperty(w.document.getElementById('vwTop'), 'offsetHeight', { value: 40 });
family(w, 'Duduks');
checks['picking a family scrolls the strip up under the top bar'] = scrolls.at(-1) === 90;
checks['picking a family moves the instruments up'] = peeking(w);
byText(all(w, '.vp-fam'), 'Whistles').click();
checks['the strip scrolls back to the header'] = scrolls.at(-1) === 0;
checks['the strip brings the families back without changing the pick'] = !peeking(w)
  && byText(all(w, '.vp-fam[aria-pressed="true"]'), 'Duduks') !== undefined;
family(w, 'Three-hole pipes');
checks['pipes: three cards'] = all(w, '.vp-card').map((c) => c.querySelector('h3').textContent).join('|')
  === 'Kennedy “Bampton” pipe|Galoubet in A|Ivory tabor pipe in D, by Potter';
checks['pipes: still one family selected'] = all(w, '.vp-fam[aria-pressed="true"]').length === 1;
checks['Kennedy shows both pictures and both captions'] = card(w, 'Kennedy “Bampton” pipe').querySelectorAll('img').length === 2
  && card(w, 'Kennedy “Bampton” pipe').textContent.includes('thought destroyed in 1940');
checks['Potter: its picture, with no caption or credit'] = card(w, 'Ivory tabor pipe in D, by Potter').querySelectorAll('img').length === 1
  && !card(w, 'Ivory tabor pipe in D, by Potter').querySelector('p');
checks['every picture named by the picker is there'] = (() => {
  for (const b of all(w, '.vp-fam')) { b.click(); if (all(w, '.vp-cards .vp-nopic').length) return false; }
  const missing = all(w, '.vp-fam .vp-nopic').length;
  family(w, 'Three-hole pipes');
  return missing === 0;
})();
byText([...card(w, 'Galoubet in A').querySelectorAll('button')], 'Source').click();
checks['source opens'] = card(w, 'Galoubet in A').textContent.includes('Norman Sohl, personal collection');
byText([...card(w, 'Kennedy “Bampton” pipe').querySelectorAll('.vp-play button')], 'authentic').click();
checks['play picks the version'] = w.eval('inst') === 'taborPipeKennedyMeasured' && w.document.getElementById('instSel').value === 'taborPipeKennedyMeasured';
checks['rows fold on play'] = all(w, '.vp-fam').length === 0 && all(w, '.vp-bar').length === 1
  && all(w, '.vp-bar')[0].textContent.includes('Kennedy “Bampton” pipe · authentic');
// the status labels are the buttons: each presses the page's own one (stopped here, so no sound or MIDI starts)
const pressed = [];
w.document.addEventListener('click', (e) => {
  if (['startBtn', 'midiBtn', 'midiOutBtn'].includes(e.target.id)) { pressed.push(e.target.id); e.stopPropagation(); }
}, true);
for (const id of ['audioChip', 'midiChip', 'midiOutChip']) w.document.querySelector('#vwTop button#' + id).click();
checks['status labels press sound, WARBL and MIDI out'] = pressed.join() === 'startBtn,midiBtn,midiOutBtn';
w.eval("showMidiOut()");
checks['the page still writes into the labels'] = w.document.getElementById('midiOutChip').textContent === 'MIDI out off';
checks['name, labels and Hide share the top bar'] = !!w.document.querySelector('.wrap > #vwTop:first-child h1')
  && all(w, '.vp-fam').length === 0 && !!w.document.querySelector('#vwTop .chips #vwHide');
const kept = stored(w);
w.close();
w = await load(appPage, kept);
checks['stays folded and keeps the instrument after a restart'] = all(w, '.vp-bar').length === 1 && w.eval('inst') === 'taborPipeKennedyMeasured';
all(w, '.vp-bar button')[0].click();
checks['Back opens on the playing family'] = byText(all(w, '.vp-fam[aria-pressed="true"]'), 'Three-hole') !== undefined
  && all(w, '.vp-card.vp-on').length === 1;
w.document.getElementById('vwHide').click();
checks['Hide folds again'] = all(w, '.vp-bar').length === 1;
checks['Hide button gone when folded'] = w.document.getElementById('vwHide').hidden;
all(w, '.vp-bartext')[0].click();
checks['a tap elsewhere on the folded bar leaves it folded'] = all(w, '.vp-bar').length === 1 && all(w, '.vp-fam').length === 0;
checks['the button is labelled Back'] = all(w, '.vp-bar button.vp-btn')[0].textContent === 'Back';
checks['menu and new-instrument list hidden'] = w.document.body.classList.contains('vw-picker');
w.close();

// ---- the slide when folding and unfolding
w = await load(appPage, null, true);
const finish = () => w.__slides.splice(0).forEach((a) => a.onfinish && a.onfinish.call(a));
family(w, 'Three-hole pipes');
byText([...card(w, 'Galoubet in A').querySelectorAll('.vp-play button')], 'authentic').click();
checks['fold slides: the old rows stay while they move'] = w.__slides.length === 2 && all(w, '.vp-fam').length === 5
  && w.eval('inst') === 'galoubetFabreMeasured';
checks['controls stay findable while the rows slide away'] = !!w.document.getElementById('lipSrc') && !!w.document.getElementById('droneSliders');
finish();
checks['fold ends on the bar'] = all(w, '.vp-fam').length === 0 && all(w, '.vp-bar').length === 1
  && all(w, '.vp-bartext b')[0].textContent === 'Galoubet in A · authentic' && w.document.getElementById('vwPicker').style.overflow === '';
w.__slides.splice(0);
all(w, '.vp-bar button')[0].click();
checks['unfold slides the rows down'] = w.__slides.length === 2 && all(w, '.vp-fam').length === 5;
finish();
checks['unfold ends open and unclipped'] = w.document.getElementById('vwPicker').style.overflow === '' && all(w, '.vp-card.vp-on').length === 1;
w.document.getElementById('vwHide').click();
const late = w.__slides.splice(0);
w.document.getElementById('instSel').dispatchEvent(new w.Event('change'));
late.forEach((a) => a.onfinish && a.onfinish.call(a));
checks['a slide that ends late leaves the newer drawing'] = all(w, '.vp-bar').length === 1 && all(w, '.vp-fam').length === 0;
w.close();

// ---- with private files added, as at install
const tmp = mkdtempSync(path.join(tmpdir(), 'vwpick-'));
try {
  const base = JSON.parse(readFileSync(path.join(root, 'data', 'instruments', 'duduk-a.json'), 'utf8'));
  const fake = (id, name, folder) => writeFileSync(path.join(tmp, id + '.json'),
    JSON.stringify({ ...base, id, meta: { ...base.meta, name, folder: [folder], page: undefined } }));
  for (const s of ['treble', 'alto', 'tenor', 'bass']) {
    const n = s[0].toUpperCase() + s.slice(1) + ' shawm';
    fake('shawm-' + s + '-440', n + ' (A 440)', 'Shawms');
    fake('shawm-' + s + '-466', n + ', old pitch (A 466)', 'Shawms');
  }
  fake('shawm-treble-ramp-440', 'Treble shawm, breath ramp (A 440)', 'Shawms');
  fake('sax-alto', 'Alto sax', 'Saxophones');
  const out = path.join(tmp, 'page.out.html');
  execFileSync('node', [path.join(root, 'tools', 'web', 'page-with-instruments.js'), appPage, out, tmp], { stdio: 'pipe' });
  w = await load(out);
  checks['seven families with the private files'] = all(w, '.vp-fam').map((b) => b.querySelector('.vp-label').textContent).join('|')
    === 'Whistles|Three-hole pipes|Shawms|Cornemuses|Saxophones|Duduks|Willow flutes';
  family(w, 'Shawms');
  checks['shawms: one card per size'] = all(w, '.vp-card').map((c) => c.querySelector('h3').textContent).join('|')
    === 'Treble shawm|Alto shawm|Tenor shawm|Bass shawm';
  checks['treble versions'] = [...card(w, 'Treble shawm').querySelectorAll('.vp-play button')].map((b) => b.textContent).join('|')
    === 'Play · A 440|Play · no breath ramp, A 440|Play · no breath ramp, A 466';
  checks['under development marked'] = card(w, 'Alto shawm').textContent.includes('Under development');
  family(w, 'Shawms');
  checks['shawm cards link to the shawm page'] = all(w, '.vp-card').every((c) => (c.querySelector('a.vp-page') || {}).href
    ?.includes('/playing-virtual-woodwind/shawms/#'));
  family(w, 'Saxophones');
  checks['sax: the alto has its picture and says it is an illustration'] = all(w, '.vp-cards img').length === 1
    && card(w, 'Alto sax').querySelector('img') !== null && card(w, 'Alto sax').textContent.includes('Shown for illustration.');
  checks['sax: the family has a picture'] = byText(all(w, '.vp-fam'), 'Saxophones').querySelector('img') !== null;
  checks['sax: no page, no link'] = !all(w, '.vp-cards a.vp-page').length;
  w.close();
} finally { rmSync(tmp, { recursive: true, force: true }); }

// dark mode: the dark instruments use their lightened copies
const willowSrc = async (dark) => {
  const win = await load(appPage, undefined, false, dark);
  family(win, 'Willow');
  const src = [all(win, '.vp-cards img')[0].src, byText(all(win, '.vp-fam'), 'Willow').querySelector('img').src];
  win.close();
  return src;
};
const [inLight, inDark] = [await willowSrc(false), await willowSrc(true)];
checks['dark mode lightens the willow flutes'] = inDark[0] !== inLight[0] && inDark[1] !== inLight[1]
  && inDark.every((s) => s.startsWith('data:image/webp'));
checks['rows are not snapped'] = !readFileSync(path.join(root, 'web', 'picker', 'picker.css'), 'utf8').includes('scroll-snap');
// arrows: only where there is more that way; a tap moves the row along
{
  const win = await load(appPage);
  const row = all(win, '.vp-fams')[0], [left, right] = [...row.parentNode.querySelectorAll('.vp-arrow')];
  const shown = () => [!left.hidden, !right.hidden].join();
  checks['no arrows when a row fits'] = shown() === 'false,false';
  Object.defineProperty(row, 'scrollWidth', { value: 2000 });
  Object.defineProperty(row, 'clientWidth', { value: 1000 });
  const at = (x) => { Object.defineProperty(row, 'scrollLeft', { value: x, configurable: true }); row.dispatchEvent(new win.Event('scroll')); return shown(); };
  checks['arrows follow the row'] = at(0) === 'false,true' && at(500) === 'true,true' && at(1000) === 'true,false';
  const moves = [];
  row.scrollBy = (o) => moves.push(o.left);
  left.click(); right.click();
  checks['a tap on an arrow moves the row along'] = moves.join() === '-800,800';
  checks['the instrument row has arrows too'] = all(win, '.vp-cards')[0].parentNode.querySelectorAll('.vp-arrow').length === 2;
  win.close();
}
// the instrument's page: on every instrument card and on the folded bar; the old panel only for drones and lip
{
  const win = await load(appPage);
  const links = () => all(win, '.vp-card').map((c) => !!c.querySelector('a.vp-page')).join();
  const families = ['Whistles', 'Three-hole pipes', 'Cornemuses', 'Duduks', 'Willow flutes'];
  checks['every instrument card links to its page'] = families.every((f) => {
    family(win, f);
    const own = all(win, '.vp-card').filter((c) => c.querySelector('.vp-play'));
    return own.length && own.every((c) => c.querySelector('a.vp-page')?.href.startsWith('https://www.sohl.com/'));
  });
  const panel = () => win.document.body.classList;
  const inBar = (id) => !!all(win, '.vp-bar')[0] && all(win, '.vp-bar')[0].contains(win.document.getElementById(id));
  family(win, 'Cornemuses');
  all(win, '.vp-play button')[0].click();
  checks['cornemuse: drone volume in the bar'] = panel().contains('drones') && inBar('droneSliders')
    && !!win.document.querySelector('#droneSliders input[type=range]');
  win.document.querySelector('#droneSliders input[type=range]').click();
  checks['using a drone slider leaves the bar folded'] = all(win, '.vp-bar').length === 1;
  const bar = all(win, '.vp-bar')[0], link = bar.querySelector('a.vp-page');
  link.addEventListener('click', (e) => e.preventDefault());
  link.click();
  checks['the bar links to the page and stays folded'] = link.href.includes('/cornemuses/#') && all(win, '.vp-bar').length === 1;
  checks['the bar says how to play it'] = bar.querySelector('p.vp-how').textContent === win.document.getElementById('howBands').textContent
    && bar.querySelector('p.vp-how').textContent.startsWith('Breath:') && link.textContent.includes('how to play');
  const meter = bar.querySelector('.vp-breath'), fill = meter.querySelector('.vp-fill');
  const tickOver = () => new Promise((r) => setTimeout(r, 20));
  checks['the bar has a breath bar with the pad\u2019s bands'] = meter.querySelectorAll('.vp-band').length > 0
    && meter.querySelectorAll('.vp-band').length === win.document.querySelectorAll('#pad .band').length;
  win.eval('setBreath(MAX_BREATH / 2)');
  await tickOver();
  const half = fill.style.height;
  win.eval('setBreath(0)');
  await tickOver();
  checks['the breath bar follows the breath'] = half === '50%' && fill.style.height === '0%';
  checks['one How to play, in the bar'] = win.document.getElementById('howBands').closest('.panel').classList.contains('vp-gone');
  checks['the WARBL drawing has a titled box'] = win.document.querySelector('.vp-warbl > h2').textContent === 'WARBL'
    && !!win.document.querySelector('.vp-warbl > .whistle #hole1');
  all(win, '.vp-bar button')[0].click();
  checks['with the rows open the controls wait, still in the page'] = !!win.document.getElementById('lipSrc')
    && !!win.document.getElementById('droneSliders') && win.document.getElementById('droneSliders').closest('.panel.setup') !== null;
  family(win, 'Duduks');
  all(win, '.vp-play button')[0].click();
  checks['duduk: lip and drone controls in the bar'] = inBar('lipSrc') && inBar('lipCenterBtn') && inBar('droneSliders')
    && inBar('lipIn') && panel().contains('has-lip') && panel().contains('drones');
  win.close();
}
// Settings folds like MIDI out, and the choice is kept; Mouse control is gone
{
  let win = await load(appPage);
  const panel = (w2, id) => w2.document.getElementById(id).closest('.panel');
  const open = (w2) => !panel(w2, 'effortSel').querySelector('.vp-body').hidden;
  checks['Settings starts closed'] = !open(win);
  checks['Mouse control is gone'] = panel(win, 'pad').classList.contains('vp-gone') && !panel(win, 'pad').querySelector('.vp-toggle');
  panel(win, 'effortSel').querySelector('.vp-toggle').click();
  const kept2 = stored(win);
  win.close();
  win = await load(appPage, kept2);
  checks['Settings stays as it was left'] = open(win);
  // the breath bar in the folded bar is played as the pad was, with the note named over it
  family(win, 'Whistles');
  all(win, '.vp-play button')[0].click();
  win.eval('start = async () => {}');
  const meter = all(win, '.vp-breath')[0], fill = meter.querySelector('.vp-fill');
  meter.getBoundingClientRect = () => ({ top: 0, height: 100 });
  const pointer = (type, y) => {
    const e = new win.MouseEvent(type, { clientY: y, bubbles: true });
    Object.defineProperty(e, 'pointerId', { value: 7 });
    meter.dispatchEvent(e);
  };
  const tickOver = () => new Promise((r) => setTimeout(r, 30));
  pointer('pointerdown', 25);
  await tickOver();
  const blown = [win.eval('breath / MAX_BREATH').toFixed(2), fill.style.height].join();
  pointer('pointerup', 25);
  await tickOver();
  checks['pressing the breath bar blows'] = blown === '0.75,75%' && win.eval('breath') === 0 && fill.style.height === '0%';
  checks['the note is named over the breath bar'] = all(win, '.vp-note')[0].textContent === win.document.getElementById('noteOut').textContent
    && all(win, '.vp-note')[0].textContent.length > 0;
  win.close();
}
// the delay in the bar: only with sound on, named for what it covers
{
  const win = await load(appPage);
  const chip = win.document.getElementById('vwDelay'), line = win.document.getElementById('latencyOut');
  const tickOver = () => new Promise((r) => setTimeout(r, 20));
  checks['no delay shown before there is one'] = chip.hidden;
  win.document.getElementById('audioChip').className = 'chip on';
  line.textContent = '\u2248 11.6 ms = WARBL 1.0 + app 3.1 + iPad 7.5 (Speaker)\nApp: buffer 0.7 ms';
  await tickOver();
  checks['delay with the WARBL'] = !chip.hidden && chip.textContent === 'WARBL to sound \u2248 12 ms';
  line.textContent = '\u2248 8.8 ms = touch not timed + app \u2265 1.3 + iPad 7.5 (Speaker)\nApp: buffer 1.3 ms';
  await tickOver();
  checks['delay by touch, part unknown'] = chip.textContent === 'App to sound \u2265 8 ms';
  chip.click();
  checks['a tap on the delay opens Settings'] = !line.closest('.vp-body').hidden;
  win.document.getElementById('audioChip').className = 'chip';
  await tickOver();
  checks['no delay with sound off'] = chip.hidden;
  win.close();
}
// ---- the public page: the same picker, its pictures files of their own, and nothing in it that is only for the app
{
  const file = path.join(root, 'web', 'play.html'), text = readFileSync(file, 'utf8');
  const named = [...text.matchAll(/"pictures\/([a-z0-9-]+\.webp)\?v=[0-9a-f]{8}"/g)].map((m) => m[1]);
  checks['web: its pictures are files, all there'] = named.length > 15 && !text.includes('data:image/webp')
    && named.every((n) => existsSync(path.join(root, 'web', 'picker', 'img', n)));
  checks['web: no picture sources, no unapproved instrument'] = !/Source: |Musée|Praetorius|bb-soprano/.test(text.slice(text.indexOf('const PICTURES')));
  const win = await load(file);
  checks['web: opens on the family pictures'] = all(win, '.vp-fam').length === 5 && !win.document.body.classList.contains('vw-wait')
    && all(win, '.vp-fam img').every((i) => i.src.startsWith('https://app.test/pictures/') && i.width > 0 && i.height === 1200);
  checks['web: no Source button on any card'] = ['Whistles', 'Three-hole pipes', 'Cornemuses', 'Duduks', 'Willow flutes'].every((f) => {
    family(win, f); return !all(win, '.vp-srcbtn').length && all(win, '.vp-cards img').length; });
  checks['web: says where to connect a WARBL'] = win.document.getElementById('midiNote').textContent.includes('at the top of this page');
  family(win, 'Whistles');
  win.eval('window.__starts = 0; start = async () => { window.__starts += 1; }');
  all(win, '.vp-play button')[0].click();
  checks['web: Play starts the sound'] = win.eval('window.__starts') === 1;
  checks['web: folds to the playing bar'] = all(win, '.vp-bar .vp-breath').length === 1 && all(win, '.vp-fam').length === 0;
  win.close();
  // should the picker fail, the page is the older one, whole
  const broken = path.join(tmpdir(), 'vwpick-broken-' + process.pid + '.html');
  writeFileSync(broken, text.replace('const PICTURES = {', 'throw 0; const PICTURES = {'));
  const seen = errors.length, old = await load(broken);
  errors.length = seen;
  rmSync(broken);
  checks['web: without the picker the page still works'] = !old.document.body.classList.contains('vw-picker') && !old.document.body.classList.contains('vw-wait');
  old.close();
}
checks['no page errors'] = errors.length === 0;
// ---- the upper octave, said per instrument (Norm, 2026-12-30: "mention breath for second octave")
{
  const h = await load(appPage);
  const how = (name) => {   // open the family's first instrument, read the folded bar, go back
    family(h, name);
    all(h, '.vp-play button')[0].click();
    const lines = all(h, '.vp-bar p.vp-how').map((p) => p.textContent).join(' ');
    all(h, '.vp-bar button')[0].click();
    return lines;
  };
  checks['whistle: blow harder for the second octave'] = how('Whistles').includes('keep the same fingering and blow harder');
  checks['three-hole pipe: blow harder, a fifth then the octave'] = how('Three-hole pipes').includes('a fifth and the next is the octave');
  checks['willow flute: all from breath, no finger holes'] = how('Willow flutes').includes('there are no finger holes');
  checks['duduk: no second octave'] = how('Duduks').includes('No second octave');
  const horn = how('Cornemuses');
  checks['cornemuse: the top band, thumb pinched'] = horn.includes('D5, E5 and F5 come from blowing hard') && horn.includes('For D5, also pinch');
  // saxophones and shawms are injected at install from private files, so stand-ins here
  h.eval("window.__d = VW_INSTRUMENTS.duduk; Object.assign(window.__d, { lipKind: 'register' })");
  checks['shawm kind: blow harder, firm lip'] = how('Duduks').includes('A firmer lip gets you there sooner');
  h.eval("Object.assign(window.__d, { lipKind: 'sax', native: () => 'kind sax\\nsax 2 2 0 0.1\\n' })");
  checks['sax kind: thumb lifted'] = how('Duduks').includes('Second octave: lift your thumb.');
  h.eval("window.__d.native = () => 'kind sax\\nsax 2 2 1 0.1\\n'");
  checks['sax kind: thumb covered on an older file'] = how('Duduks').includes('Second octave: cover the thumb hole.');
}

if (errors.length) console.log('errors:', errors.slice(0, 5));
let ok = true;
for (const [k, v] of Object.entries(checks)) { console.log((v ? 'PASS ' : 'FAIL ') + k); ok = ok && !!v; }
process.exit(ok ? 0 : 1);
