// Test files for the iPad app's downloads, written to a folder of their own (never into data/instruments):
//   node tools/instruments/make-download-test.js . /tmp/vw-download-test
// The published set, plus a whistle that isn't in the app: Generation D in hot air (67 C), so sound travels faster and it
// plays a semitone higher, in E flat (easy to hear). And one entry whose checksum is wrong, which the app must refuse.
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const repo = process.argv[2], out = process.argv[3], dir = path.join(repo, 'data/instruments');
fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });
for (const n of fs.readdirSync(dir)) if (n.endsWith('.json')) fs.copyFileSync(path.join(dir, n), path.join(out, n));
const index = JSON.parse(fs.readFileSync(path.join(out, 'index.json'), 'utf8'));
const now = new Date(), day = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')];
const base = JSON.parse(fs.readFileSync(path.join(dir, 'generation-d.json'), 'utf8')), listed = index.instruments.find((e) => e.id === base.id);
const K = 273.15, semitone = Math.pow(2, 1 / 12);
function add(id, name, sha) {
  const f = JSON.parse(JSON.stringify(base));
  f.id = id; f.version = day.join('.'); f.meta.name = name; f.schema_version = '0.2.9';
  f.meta.news = 'Generation D a semitone higher, to test downloads. It will go away again.';
  f.air.temp_c = +((base.air.temp_c + K) * semitone * semitone - K).toFixed(2);   // the speed of sound goes as the root of the temperature
  const buf = Buffer.from(JSON.stringify(f, null, 1) + '\n');
  fs.writeFileSync(path.join(out, id + '.json'), buf);
  index.instruments.push(Object.assign({}, listed, { id, schema_version: f.schema_version, name, version: f.version, url: id + '.json', bytes: buf.length,
    sha256: sha || crypto.createHash('sha256').update(buf).digest('hex') }));
}
add('download-test', 'Download test: whistle in E flat');
add('download-test-damaged', 'Download test: must not appear', '0'.repeat(64));
index.updated = day.join('-');
fs.writeFileSync(path.join(out, 'index.json'), JSON.stringify(index, null, 1) + '\n');
