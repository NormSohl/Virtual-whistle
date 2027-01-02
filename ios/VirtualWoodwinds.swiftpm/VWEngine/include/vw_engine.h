// Native sound engine for the iPad app: the C++ physical models (dsp/, copied here by ios/sync.py) behind a
// plain C interface, so Swift can call it without C++ interop.
//
// Threads: vw_engine_render runs on the audio thread and never allocates or locks. Everything else runs on the
// main thread. A new instrument is built on the main thread and handed to the audio thread through an atomic
// pointer; controls are atomics.
#pragma once
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif

typedef struct vw_engine vw_engine;

vw_engine* vw_engine_create(double sampleRate);
void vw_engine_destroy(vw_engine* e);

// Flue (whistle) instrument, built in three calls: parameters by name (geometry and settings, the names the
// JS VwWhistle uses), holes in bore order, then commit. Unknown names are ignored, missing ones keep the C++
// defaults. wallMode: 0 off, 1 wall losses in note tails only ("release"), 2 full wall losses.
// Commit returns 1 when the instrument builds (it starts on the next audio block), 0 when the engine refuses
// the geometry (the old instrument keeps playing).
// A pipe also sends sensor<i> = the WARBL sensor that plays hole i (0 thumb, 1-7 L1-R4), one per hole, so the
// app's own WARBL reading fingers it as the page's pipeOpen; commit refuses a pipe with a hole missing its sensor.
// A stopped foot (the willow flute) sends footSensor = 8 (the bell) and footX<i> / footY<i>, the curve from the
// bell's coverage to the finger's cover of the foot; its openness (1 - cover) is then the hole slot after the holes,
// in vw_engine_set_hole too. Commit refuses another sensor, fewer than two points or a curve not increasing.
void vw_engine_flue_begin(vw_engine* e);
void vw_engine_flue_param(vw_engine* e, const char* name, double value);
void vw_engine_flue_hole(vw_engine* e, int index, double pos, double radius, double chimney);
int vw_engine_flue_commit(vw_engine* e, double rawGain, int wallMode, double wallScale);

// Reed instrument (duduk or cornemuse) from the page's text, as vwNativeText (web/instrument-loader.js) writes
// it: one item per line, a key then numbers (lengths in metres, volumes m^3):
//   kind duduk|cornemuse        gain <rawGain>        breath <pad_max> x0 y0 x1 y1 ...   (the breath curve)
//   duduk:     temp, bore <radius length reedLength reedVolume>, hole <pos radius chimney> (each, in bore
//              order), reed <opening stiffness freqHz q width>, lipDepths <cents...>, lipRow <...> (11 rows,
//              natural fingerings 0..10), fork <10 holes x/o> <row...>
//   cornemuse: fingers <n>, trim <droneTrim>, then for each of part main / drone / petit: temp,
//              profile <x r ...>, cavity <volume maxStep>, hole <pos radius chimney>, dreed <opening stiffness
//              freqHz q width stapleArea recovery>, peak <rawPeak fundamentalPeak>
//   both:      warbl <thumbLinear 0|1> <bellPlayed 0|1>: how the WARBL read by the app fingers the ten hole
//              slots (the page's dudukOpen); without it, split thumb and a played bell.
// Returns 1 when it builds (it starts on the next audio block), 0 when refused (the old instrument plays on).
int vw_engine_load(vw_engine* e, const char* text);

// Reed controls, as the page sends them: lip -1..1 (the duduks), and the drone settings (droneCfg()):
// on, level, petit bourdon level (cornemuse), dam note as a chart pattern like "x1111100" (duduk; else NULL).
void vw_engine_set_lip(vw_engine* e, float lip);
// Growl on a saxophone, 0..1 (the page sends it from the WARBL's tilt); other instruments ignore it.
void vw_engine_set_growl(vw_engine* e, float growl);
void vw_engine_set_drone(vw_engine* e, int on, double level, double petitLevel, const char* note);

// No instrument: silence (the page plays this instrument itself).
void vw_engine_clear(vw_engine* e);

// Controls, as the page sends them: hole openness 0..1 in model order, breath (fraction of max pressure).
void vw_engine_set_hole(vw_engine* e, int index, float openness);
void vw_engine_set_breath(vw_engine* e, float breath);
// Pitch ratio for plain MIDI keys (the page's VwShift): the instrument's sound is read this much faster or
// slower. 1 = the model as it is, sample for sample.
void vw_engine_set_ratio(vw_engine* e, float ratio);
void vw_engine_set_mute(vw_engine* e, int mute);

// Room reverb, the page's: t60 and pre-delay in seconds, wet level (page: small 0.45/0.30/0.006,
// room 0.8/0.30/0.012). t60 or wet 0: dry. The old room fades out before the new one fades in.
// Returns 0 if the room can't be built (pre-delay under one 256-sample partition).
int vw_engine_set_room(vw_engine* e, double t60, double wet, double pre);

// Audio thread: n stereo samples at the engine's sample rate (dry sound in both, plus the room).
void vw_engine_render(vw_engine* e, float* left, float* right, int n);

// Main thread, every so often (and before destroy): frees instruments the audio thread has let go.
void vw_engine_collect(vw_engine* e);

// Main thread: the engine's health, for a watchdog. *rendered: frames rendered since create (stops rising when
// the audio output has stopped calling render). Returns bits, each cleared once read: 1 the instrument put out a
// non-finite sample (silenced; load the instrument again), 2 the room did (silenced; set the room again).
int vw_engine_health(vw_engine* e, uint64_t* rendered);

// Play recorder: what the instrument sounds (before the room and the mute) and the controls it played, to
// replay a take offline through the same model. Main thread only; the audio thread fills buffers sized here.
// start: up to `seconds` (returns 0 if already recording). stop: returns the samples recorded (at the engine's
// sample rate; the take ends by itself when full). rows: one every 2 ms, VW_REC_COLS floats each:
// time (s), holes in use, breath played, breath asked for, then 12 hole opennesses played, then 12 asked for.
#define VW_REC_COLS 28
int vw_engine_rec_start(vw_engine* e, double seconds);
int vw_engine_rec_stop(vw_engine* e);
int vw_engine_rec_seconds(const vw_engine* e);
int vw_engine_rec_audio(vw_engine* e, float* out, int max);
int vw_engine_rec_rows(vw_engine* e, float* out, int maxRows);
void vw_engine_rec_free(vw_engine* e);

// 1 while an instrument is loaded and sounding through this engine.
int vw_engine_active(const vw_engine* e);

// ---- WARBL read by the app (dsp/warbl.hpp), and how long its controls take to reach the sound.
// One vw_warbl lives for the whole app (it is never freed, so the MIDI and audio threads can always use it).
// While it is on and the WARBL sent something in the last 100 ms, the engine plays its controls instead of
// the page's. Delays are measured from a control's arrival in the app to the start of the audio block that
// plays it: WARBL read here, or (when off) the page's control for the same stream sample, or a touch.
typedef struct vw_warbl vw_warbl;
typedef struct {
    int samples;        // stream samples (or CC updates) since the last call
    int measured;       // controls timed since the last call
    double meanMs;      // their mean delay, ms
    double maxMs;       // the longest, ms
    int byApp;          // 1: the app reads the WARBL; 0: the page does
    int calibrated;     // 1: the WARBL's calibration (stream INFO) has arrived
} vw_warbl_stats;

vw_warbl* vw_warbl_create(void);
// Main thread. on: read the WARBL here. breathGain, gatePa, maxBreath: the page's (BREATH_GAIN_TUNED / effort,
// the whistle gate, MAX_BREATH).
void vw_warbl_config(vw_warbl* w, int on, double breathGain, double gatePa, double maxBreath);
// Main thread: the WARBL was connected again (forget its input and calibration).
void vw_warbl_reset(vw_warbl* w);
// CoreMIDI's thread: one whole MIDI message from input `source`.
void vw_warbl_feed(vw_warbl* w, int source, const unsigned char* bytes, int n);
// Main thread: the page's control just arrived. seq >= 0: it came from that stream sample. Otherwise
// pageMs > 0: how long it took from the page (touch) to here, in ms.
void vw_warbl_mark_page(vw_warbl* w, int seq, double pageMs);
// Main thread: statistics since the last call.
void vw_warbl_stats_read(vw_warbl* w, vw_warbl_stats* out);
// Main thread: the engine plays this WARBL's controls (NULL: none).
void vw_engine_attach_warbl(vw_engine* e, vw_warbl* w);

#ifdef __cplusplus
}
#endif
