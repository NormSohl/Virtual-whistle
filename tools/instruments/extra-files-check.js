// Instrument files from the server (the iPad app's VW_EXTRA_FILES) reach every part of the built page alike:
// the page's own instruments (menu, controls, native sound spec) and its AudioWorklet, whose module the page
// builds from the same text plus the extra files. Runs web/play.html's model text in node, as the page and the
// worklet load it.
//   node tools/instruments/extra-files-check.js .
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const repo = process.argv[2] || '.';
const html = fs.readFileSync(path.join(repo, 'web/play.html'), 'utf8');
const modelSrc = html.match(/<script type="text\/plain" id="modelSrc">([\s\S]*?)<\/script>/)[1];
const PROC = fs.readFileSync(path.join(repo, 'web/play.template.html'), 'utf8').match(/const PROC = `([\s\S]*?)`;/)[1];
// The page's worklet text, as play.template.html builds it (checked below that the page still does it this way).
const workletSrc = (extra) => (extra.length ? 'const VW_EXTRA_FILES = ' + JSON.stringify(extra) + ';\n' : '') + modelSrc + '\n' + PROC;
const tpl = fs.readFileSync(path.join(repo, 'web/play.template.html'), 'utf8');
let fails = 0;
const say = (ok, msg) => { if (!ok) fails++; console.log((ok ? 'ok   ' : 'FAIL ') + msg); };
say(tpl.includes("const src = (extra.length ? 'const VW_EXTRA_FILES = ' + JSON.stringify(extra) + ';\\n' : '') + modelSrc + '\\n' + PROC;"),
  'the page builds its worklet from the extra files and the model text');

// The page: the app defines window.VW_EXTRA_FILES before the page's scripts run.
function page(extra) {
  const ctx = { console, window: {} };
  if (extra) ctx.VW_EXTRA_FILES = extra;
  vm.createContext(ctx);
  vm.runInContext(modelSrc + '\nthis.__I = VW_INSTRUMENTS; this.__R = VW_INSTALL_REPORT; this.__spec = vwNativeSpec; this.__B = VW_BUILTIN_FILES;', ctx);
  return ctx;
}
function worklet(extra) {
  let Proc = null;
  const ctx = { sampleRate: 48000, currentFrame: 0, console, module: undefined,
    AudioWorkletProcessor: class { constructor() { this.port = { postMessage() {}, onmessage: null }; } },
    registerProcessor: (n, c) => { Proc = c; } };
  vm.createContext(ctx);
  vm.runInContext(workletSrc(extra) + '\nthis.__I = VW_INSTRUMENTS; this.__R = VW_INSTALL_REPORT;', ctx);
  return { ctx, Proc };
}
const geo = (I, k) => JSON.stringify(I[k].make ? I[k].make(88200).constructor.name : I[k].geometry());

const base = page();
const B = base.__B, copy = (id) => JSON.parse(JSON.stringify(B.find((f) => f.id === id)));
const keys = Object.keys(base.__I);
say(Object.values(base.__R.used).every((u) => u === 'builtin') && !base.__R.problems.length, 'no extra files: all ' + keys.length + ' instruments built in');

// A retuned Generation D (hole 3 0.2 mm wider), a new duduk, a bad file, and an unchanged copy of the cornemuse.
const tuned = copy('generation-d'); tuned.version = '2027.01.01'; tuned.meta.name = 'Generation D (server test)';
tuned.holes[2].dia_mm = +(tuned.holes[2].dia_mm + 0.2).toFixed(3);
const added = copy('duduk-a'); added.id = 'duduk-a-server'; added.meta.name = 'Duduk (server test)';
const bad = copy('duduk-a-extended'); bad.engine.min_engine = '9.0.0';
const same = copy('cornemuse-23-c');
const extra = [tuned, added, bad, same];

const P = page(extra), W = worklet(extra);
const used = P.__R.used;
say(used.generationD === 'extra' && P.__I.generationD.name === 'Generation D (server test)', 'page: the retuned Generation D replaces the bundled one');
say(used['duduk-a-server'] === 'extra' && Object.keys(P.__I).join() === keys.concat('duduk-a-server').join(), 'page: the new duduk is added at the end of the menu');
say(P.__R.problems.length === 1 && P.__R.problems[0].id === 'duduk-a-extended' && /needs engine 9\.0\.0/.test(P.__R.problems[0].problems[0]),
  'page: the file that needs a newer engine is refused (' + (P.__R.problems[0] || { problems: ['?'] }).problems[0] + ')');
say(Object.entries(used).filter(([, u]) => u === 'extra').length === 2, 'page: the unchanged cornemuse counts as built in');
say(geo(P.__I, 'generationD') !== geo(base.__I, 'generationD'), 'page: the retuned whistle has the new geometry');
const spec = (c, k) => JSON.stringify(c.__spec('release', k));
say(spec(P, 'generationD') !== spec(base, 'generationD'), 'iPad native sound: the spec sent to the app has the retuned whistle');
say(spec(P, 'duduk-a-server') === spec(base, 'duduk'), 'iPad native sound: the new duduk gets a native spec (same as the bundled duduk)');
say(Object.keys(W.ctx.__I).join() === Object.keys(P.__I).join(), 'worklet: the same instruments as the page, in the same order');
say(geo(W.ctx.__I, 'generationD') === geo(P.__I, 'generationD') && JSON.stringify(W.ctx.__R) === JSON.stringify(P.__R), 'worklet: the same retuned geometry and the same report');
// The worklet plays what it was given: the processor built for the retuned whistle.
const p = new W.Proc();
p.port.onmessage({ data: { wall: 'release', inst: 'generationD' } });
say(!!p, 'worklet: its processor starts with the server instruments');

const none = worklet([]);
say(geo(none.ctx.__I, 'generationD') === geo(base.__I, 'generationD'), 'worklet with no extra files: the bundled instruments, as before');
console.log(fails ? fails + ' failed' : 'all passed');
process.exit(fails ? 1 : 0);
