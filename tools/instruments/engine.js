// Loads the play page's models as web/build.py inlines them (whistle, reed, chanter, pitch tracker) in a node vm
// context and returns its names (VW_INSTRUMENTS, the classes and the data constants). With filesDir, it also inlines
// those instrument files and web/instrument-loader.js, as the page does, so VW_INSTRUMENTS is built from the files;
// without it, VW_INSTRUMENTS holds the model files' own hand-written entries.
const fs = require('fs'), path = require('path'), vm = require('vm');
module.exports = function loadEngine(repo, filesDir) {
  const web = path.join(repo, 'web');
  const src = ['whistle-model.js', 'reed-model.js', 'chanter-model.js', 'pitch-tracker.js', 'midi-keys.js']
    .map((f) => fs.readFileSync(path.join(web, f), 'utf8')).join('\n');
  // Top-level const/class bindings are not context properties, so re-export the ones the tools need.
  const names = ['VW_GENERATION_D_SETTINGS', 'VW_GENERATION_D_RAW_PEAK', 'VW_INSTRUMENTS', 'VW_DEFAULT_SETTINGS', 'VW_PRESETS', 'VwWhistle', 'vwGenerationD', 'vwGenerationDLowC', 'VW_COPELAND_D', 'VW_COPELAND_D_RAW_PEAK', 'VW_COPELAND_D_VOICE', 'vwMakeVariant',
    'VW_REED_DEFAULT', 'VW_DUDUK_A', 'VW_DUDUK_X', 'vwDudukGeometry', 'VwDuduk', 'vwDudukBreath', 'VW_DAM_NOTES', 'VW_DAM_BREATH', 'VW_DAM_START', 'VW_DAM_HOLD_S',
    'VW_DOUBLE_REED_DEFAULT', 'VwCornemuse', 'VwChanter', 'VW_CORNEMUSE_C_STAPLE', 'VW_CORNEMUSE_C_STAPLE_EQUAL', 'VW_CORNEMUSE_C_STAPLE_AUTHENTIC', 'VW_CORNEMUSE_G_STAPLE', 'VW_CORNEMUSE_G_STAPLE_EQUAL',
    'VW_CORNEMUSE_OCT_BREATH', 'VW_CORNEMUSE_G_OCT_BREATH', 'vwCornemuseOctBreath', 'VW_DRONE_C', 'VW_DRONE_G', 'VW_DRONE_CP', 'VW_DRONE_GP',
    'VW_DRONE_REF', 'VW_PETIT_DB', 'VW_DRONE_BAG', 'VW_DRONE_HOLD_S', 'VW_DRONE_FADE_S', 'VW_DUDUK_PAD_MAX', 'VW_DUDUK_LIP_CENTS', 'VW_HOLE_LEAK',
    'VW_TABOR_D', 'VW_TABOR_D_SETTINGS', 'VW_TABOR_D_RAW_PEAK', 'VW_TABOR_D_CHART', 'vwTaborPipeD',
    'VW_TABOR_KENNEDY', 'VW_TABOR_KENNEDY_SETTINGS', 'VW_TABOR_KENNEDY_RAW_PEAK', 'VW_TABOR_KENNEDY_CHART', 'vwTaborPipeKennedy',
    'VW_GALOUBET_FABRE', 'VW_GALOUBET_FABRE_SETTINGS', 'VW_GALOUBET_FABRE_RAW_PEAK', 'VW_GALOUBET_FABRE_CHART', 'vwGaloubetFabre',
    'VW_GALOUBET_FABRE_MEASURED', 'VW_GALOUBET_FABRE_MEASURED_RAW_PEAK', 'VW_GALOUBET_FABRE_MEASURED_CHART', 'vwGaloubetFabreMeasured',
    'VW_TABOR_KENNEDY_MEASURED', 'VW_TABOR_KENNEDY_MEASURED_RAW_PEAK', 'VW_TABOR_KENNEDY_MEASURED_CHART', 'vwTaborPipeKennedyMeasured', 'vwPipeGeometry',
    'VW_WILLOW_C', 'VW_WILLOW_C_SETTINGS', 'VW_WILLOW_C_RAW_PEAK', 'VW_WILLOW_C_CHART', 'vwWillowFluteC', 'VW_WILLOW_D', 'VW_WILLOW_D_SETTINGS', 'VW_WILLOW_D_RAW_PEAK', 'VW_WILLOW_FOOT_CURVE', 'VW_WILLOW_D_CHART', 'vwWillowFluteD', 'VW_FOOT_SEAL', 'VW_FOOT_ABSORB',
    'VW_DUDUK_ONSET', 'VW_CORNEMUSE_ONSET', 'VW_CORNEMUSE_LO', 'VW_CORNEMUSE_OCT_HI', 'vwDudukPageBreath'];
  let extra = '';
  if (filesDir) {
    const index = JSON.parse(fs.readFileSync(path.join(filesDir, 'index.json'), 'utf8'));
    extra = '\nconst VW_BUILTIN_FILES = [\n' + index.instruments.map((e) => fs.readFileSync(path.join(filesDir, e.url), 'utf8').trim()).join(',\n') + '\n];\n'
      + fs.readFileSync(path.join(web, 'instrument-loader.js'), 'utf8');
    names.push('VW_BUILTIN_FILES', 'vwCheckInstrument', 'vwFolder', 'vwPage', 'vwPageEntry', 'vwInstallInstruments', 'vwCurve', 'vwBreathFn', 'VW_PAGE_KEYS', 'VW_MIN_MODEL_RATE');
  }
  const ctx = { Math, Float64Array, Int32Array, Array, Object, Number, Set, Map, Error, console, URL };
  vm.createContext(ctx);
  vm.runInContext(src + extra + '\n;globalThis.__vw = {' + names.join(',') + '};', ctx);
  return ctx.__vw;
};
