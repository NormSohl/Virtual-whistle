// The page's fallback to its bundled instruments: vwInstallInstruments with good and bad files from elsewhere
// (a download or a cache). A bad file must leave the bundled instrument in place and say why; a good one replaces it.
//   node tools/instruments/fallback-check.js . data/instruments
const repo = process.argv[2], dir = process.argv[3];
const E = require('./engine.js')(repo, dir);
const B = E.VW_BUILTIN_FILES, copy = (id) => JSON.parse(JSON.stringify(B.find((f) => f.id === id)));
let fails = 0;
const say = (ok, msg) => { if (!ok) fails++; console.log((ok ? 'ok   ' : 'FAIL ') + msg); };
const KEYS = Object.values(E.VW_PAGE_KEYS);

function install(extra) {
  const target = {};
  const r = E.vwInstallInstruments(target, B, extra);
  for (const [k, e] of Object.entries(target)) (e.make ? e.make(88200) : E.vwMakeVariant('release', 88200, k));   // every entry still builds
  return { target, r };
}
function rejected(label, extra, why) {
  let t, r;
  try { ({ target: t, r } = install(extra)); } catch (err) { say(false, label + ': threw ' + err.message); return; }
  const allBuiltin = KEYS.every((k) => r.used[k] === 'builtin') && Object.keys(t).join() === KEYS.join();
  const said = r.problems.length === extra.length && r.problems.every((p) => p.problems.some((s) => why.test(s)));
  say(allBuiltin && said, `${label}: bundled set kept${said ? ' (' + r.problems.map((p) => p.problems[0]).join('; ') + ')' : ' -- problems: ' + JSON.stringify(r.problems)}`);
}

{ const { target, r } = install([]); say(Object.keys(target).join() === KEYS.join() && !r.problems.length, 'no other files: the ' + KEYS.length + ' bundled instruments, in menu order'); }
rejected('not instrument files', [null, 'junk', {}, { format: 'vw-instrument' }], /not an object|not a vw-instrument|schema/);
{ const f = copy('generation-d'); f.schema_version = '0.3.0'; rejected('a newer schema', [f], /schema 0\.3\.0/); }
{ const f = copy('generation-d'); f.schema_version = '1.0.0'; rejected('a new major schema', [f], /schema 1\.0\.0/); }
{ const f = copy('duduk-a'); f.engine.min_engine = '2.0.0'; rejected('needs a newer engine', [f], /needs engine 2\.0\.0/); }
{ const f = copy('duduk-a'); f.engine.model = 'vw.free-reed/1'; rejected('an engine this page lacks', [f], /needs a newer page/); }
{ const f = copy('duduk-a-extended'); f.holes[5].pos_mm -= 3; rejected('holes too close for 44.1 kHz', [f], /hole R1 .* needs/); }
{ const f = copy('generation-d'); f.bore.profile_mm[1][0] = -1; rejected('a broken bore', [f], /not increasing/); }
{ const f = copy('cornemuse-16-g'); f.drones.parts[0].instrument = 'drone-missing'; rejected('a drone that is not there', [f], /drone drone-missing missing/); }
{ const f = copy('drone-grand-c2'); f.bore.profile_mm[3][0] = 10; rejected('a broken drone file', [f], /not increasing/); }
{ const f = copy('cornemuse-23-c'); delete f.controls; rejected('no controls', [f], /missing controls/); }
{ const f = copy('duduk-a'); f.holes[3].dia_mm = 'big'; rejected('a hole that is not a number', [f], /bad holes/); }
{ const f = copy('tabor-pipe-d-potter'); delete f.fingerings.chart[2].breath_band; rejected('a pipe note with no breath band', [f], /bad breath band for F#6/); }
{ const f = copy('duduk-a'); f.controls.lip = null; rejected('a file that does not build', [f], /does not build/); }
{
  const f = copy('generation-d'); f.version = '2027.01.01'; f.meta.name = 'Generation D (updated)';
  const { target, r } = install([f]);
  say(r.used.generationD === 'extra' && target.generationD.name === 'Generation D (updated)' && !r.problems.length && Object.keys(target).join() === KEYS.join(),
    'a good updated file replaces the bundled one, same menu place');
}
{
  const f = copy('duduk-a'); f.id = 'duduk-a-test'; f.meta.name = 'Test duduk';
  const { target, r } = install([f]);
  say(Object.keys(target).join() === KEYS.concat('duduk-a-test').join() && r.used['duduk-a-test'] === 'extra', 'a good new instrument goes at the end of the menu');
}
// A copy kept from an earlier download never replaces a newer one that came with an app update.
{
  const f = copy('generation-d'); f.version = '2026.11.01'; f.meta.name = 'Generation D (old)';
  const { target, r } = install([f]);
  say(r.used.generationD === 'builtin' && target.generationD.name === 'Generation D' && r.older.join() === 'generation-d' && !r.problems.length, 'an older file leaves the newer bundled one in place');
  const g = copy('generation-d'); g.version += '.1'; g.meta.name = 'Generation D (same day)';
  say(install([g]).r.used.generationD === 'extra', 'a second change on the same day counts as newer');
}
// Folders (schema 0.2.1) are only for the menu: a file without one, from before them, or with one the page can't use,
// is still played, at the top level of the menu.
{
  const f = copy('duduk-a'); f.id = 'duduk-a-old'; f.schema_version = '0.2.0'; delete f.meta.folder;
  const g = copy('duduk-a'); g.id = 'duduk-a-odd-folder'; g.meta.folder = ['Duduks', '', 42];
  const h = copy('duduk-a'); h.id = 'duduk-a-new-folder'; h.meta.folder = ['Duduks', 'Test'];
  const { target, r } = install([f, g, h]);
  const ok = !r.problems.length && r.used['duduk-a-old'] === 'extra' && r.used['duduk-a-odd-folder'] === 'extra'
    && target['duduk-a-old'].folder.length === 0 && target['duduk-a-odd-folder'].folder.length === 0
    && target['duduk-a-new-folder'].folder.join('/') === 'Duduks/Test' && target.duduk.folder.join('/') === 'Duduks';
  say(ok, 'a 0.2.0 file with no folder, and one with an unusable folder, still play (top level); a nested folder is kept');
}
// Pages (schema 0.2.4) are only a link: a file whose page is not an https address on sohl.com still plays, with no link.
{
  const bad = ['http://www.sohl.com/x/', 'https://evil.example/x/', 'https://www.sohl.com.evil.example/', 'javascript:alert(1)', 'https://user@www.sohl.com/', 42];
  const fs2 = bad.map((p, i) => { const f = copy('duduk-a'); f.id = 'duduk-a-page-' + i; f.meta.page = p; return f; });
  const { target, r } = install(fs2);
  const ok = !r.problems.length && fs2.every((f) => r.used[f.id] === 'extra' && target[f.id].page === '')
    && target.duduk.page === 'https://www.sohl.com/2026/11/30/playing-virtual-woodwind/duduks/#duduk-a';
  say(ok, 'a file whose page is not an https address on sohl.com still plays, with no link; the bundled link stays');
}
console.log(fails ? fails + ' failed' : 'all passed');
process.exit(fails ? 1 : 0);
