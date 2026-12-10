// Loads the play page's models exactly as web/build.py inlines them (whistle, reed, chanter, pitch tracker),
// in a node vm context, and returns that context (VW_INSTRUMENTS, the classes and the data constants).
const fs = require('fs'), path = require('path'), vm = require('vm');
module.exports = function loadEngine(repo) {
  const web = path.join(repo, 'web');
  const src = ['whistle-model.js', 'reed-model.js', 'chanter-model.js', 'pitch-tracker.js']
    .map((f) => fs.readFileSync(path.join(web, f), 'utf8')).join('\n');
  // Top-level const/class bindings are not context properties, so re-export the ones the tools need.
  const names = ['VW_INSTRUMENTS', 'VW_DEFAULT_SETTINGS', 'VW_PRESETS', 'VwWhistle', 'vwGenerationD', 'vwGenerationDLowC', 'vwMakeVariant',
    'VW_REED_DEFAULT', 'VW_DUDUK_A', 'VW_DUDUK_X', 'vwDudukGeometry', 'VwDuduk', 'vwDudukBreath', 'VW_DAM_NOTES', 'VW_DAM_BREATH', 'VW_DAM_START', 'VW_DAM_HOLD_S',
    'VW_DOUBLE_REED_DEFAULT', 'VwCornemuse', 'VwChanter', 'VW_CORNEMUSE_C_STAPLE', 'VW_CORNEMUSE_C_STAPLE_EQUAL', 'VW_CORNEMUSE_G_STAPLE', 'VW_CORNEMUSE_G_STAPLE_EQUAL',
    'VW_CORNEMUSE_OCT_BREATH', 'VW_CORNEMUSE_G_OCT_BREATH', 'vwCornemuseOctBreath', 'VW_DRONE_C', 'VW_DRONE_G', 'VW_DRONE_CP', 'VW_DRONE_GP',
    'VW_DRONE_REF', 'VW_PETIT_DB', 'VW_DRONE_BAG', 'VW_DRONE_HOLD_S', 'VW_DRONE_FADE_S', 'VW_DUDUK_PAD_MAX', 'VW_DUDUK_LIP_CENTS', 'VW_HOLE_LEAK'];
  const ctx = { Math, Float64Array, Int32Array, Array, Object, Number, Set, Map, Error, console };
  vm.createContext(ctx);
  vm.runInContext(src + '\n;globalThis.__vw = {' + names.join(',') + '};', ctx);
  return ctx.__vw;
};
