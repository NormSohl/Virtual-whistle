// The play page with instrument files that are not built into it (data/instruments-extra: the shawms and saxophones;
// or any folder given), for woodwind.sohl.com and the iPad app.
// Writes the page with those files given to it as VW_EXTRA_FILES, the way the iPad app gives it its downloads, so
// they join the menu (announced as new, and "under development" until signed off).
// Stops, and writes nothing, if a file is broken, isn't an instrument the page can build, or two folders disagree.
//   node tools/web/page-with-instruments.js <play.html> <out.html> [instrument folder ...]
// VW_ONLY (a regular expression on file ids), when set, adds only the files it matches and names the ones left off.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const [src, out, ...dirs] = process.argv.slice(2);
if (!src || !out) { console.error('usage: node page-with-instruments.js <play.html> <out.html> [instrument folder ...]'); process.exit(2); }
const html = fs.readFileSync(src, 'utf8');
const modelSrc = (html.match(/<script type="text\/plain" id="modelSrc">([\s\S]*?)<\/script>/) || [])[1];
if (!modelSrc) { console.error('Stopped: ' + src + ' is not the play page'); process.exit(1); }
const run = (extra) => {
  const ctx = { console: { log() {}, warn() {}, error() {}, info() {} }, window: {} };
  if (extra) ctx.VW_EXTRA_FILES = extra;
  vm.createContext(ctx);
  vm.runInContext(modelSrc + '\nthis.__I = VW_INSTRUMENTS; this.__R = VW_INSTALL_REPORT; this.__B = VW_BUILTIN_FILES; this.__K = VW_PAGE_KEYS;', ctx);
  return ctx;
};
const base = run(null), builtin = new Set(base.__B.map((f) => f.id));
const newer = (a, b) => { const p = (v) => String(v || '').split('.').map(Number); const x = p(a), y = p(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };
const byId = new Map();
const only = process.env.VW_ONLY ? new RegExp(process.env.VW_ONLY) : null;
for (const dir of dirs) {
  for (const name of fs.readdirSync(dir).filter((n) => n.endsWith('.json') && n !== 'index.json').sort()) {
    let f;
    try { f = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')); } catch (e) { console.error('Stopped: ' + path.join(dir, name) + ' is not valid JSON'); process.exit(1); }
    if (!f || typeof f.id !== 'string' || !f.engine || !f.meta) continue;          // not an instrument file (a list, notes)
    if (builtin.has(f.id)) continue;                                                // the page has its own copy
    if (only && !only.test(f.id)) { console.log('  left off: ' + f.id); continue; }  // not approved for this page
    const had = byId.get(f.id);
    if (!had || newer(f.version, had.f.version)) byId.set(f.id, { f, from: path.join(dir, name) });
  }
}
const extra = [...byId.values()].map((x) => x.f);
const ctx = run(extra);
const problems = ctx.__R.problems || [];
if (problems.length) { for (const p of problems) console.error('Stopped: ' + p.id + ': ' + p.problems.join('; ')); process.exit(1); }
for (const { f, from } of byId.values()) {
  const k = ctx.__K[f.id] || f.id;
  if (!ctx.__I[k]) { console.error('Stopped: ' + from + ' did not become an instrument'); process.exit(1); }
  console.log('  ' + ctx.__I[k].name + '  (' + f.id + ' ' + f.version + ', ' + path.basename(path.dirname(from)) + ')');
}
// In the iPad app, window.VW_EXTRA_FILES may already hold its downloads (set before the page runs): keep them, and
// add these files after them; a downloaded file with the same id wins.
const tag = '<script>(() => { const own = ' + JSON.stringify(extra).replace(/</g, '\\u003c') + ';\n' +
  '  const had = Array.isArray(window.VW_EXTRA_FILES) ? window.VW_EXTRA_FILES : [];\n' +
  '  window.VW_EXTRA_FILES = had.concat(own.filter((f) => !had.some((g) => g && g.id === f.id))); })();</script>\n';
const at = html.indexOf('<script');
fs.writeFileSync(out, extra.length ? html.slice(0, at) + tag + html.slice(at) : html);
console.log(extra.length + ' instrument file(s) added to the page');
