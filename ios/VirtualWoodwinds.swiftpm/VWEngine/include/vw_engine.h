// Native sound engine for the iPad app: the C++ physical models (dsp/, copied here by ios/sync.py) behind a
// plain C interface, so Swift can call it without C++ interop.
//
// Threads: vw_engine_render runs on the audio thread and never allocates or locks. Everything else runs on the
// main thread. A new instrument is built on the main thread and handed to the audio thread through an atomic
// pointer; controls are atomics.
#pragma once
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
void vw_engine_flue_begin(vw_engine* e);
void vw_engine_flue_param(vw_engine* e, const char* name, double value);
void vw_engine_flue_hole(vw_engine* e, int index, double pos, double radius, double chimney);
int vw_engine_flue_commit(vw_engine* e, double rawGain, int wallMode, double wallScale);

// No instrument: silence (the page plays this instrument itself).
void vw_engine_clear(vw_engine* e);

// Controls, as the page sends them: hole openness 0..1 in model order, breath (fraction of max pressure).
void vw_engine_set_hole(vw_engine* e, int index, float openness);
void vw_engine_set_breath(vw_engine* e, float breath);
void vw_engine_set_mute(vw_engine* e, int mute);

// Room reverb, the page's: t60 and pre-delay in seconds, wet level (page: small 0.45/0.30/0.006,
// room 0.8/0.30/0.012). t60 or wet 0: dry. The old room fades out before the new one fades in.
// Returns 0 if the room can't be built (pre-delay under one 256-sample partition).
int vw_engine_set_room(vw_engine* e, double t60, double wet, double pre);

// Audio thread: n stereo samples at the engine's sample rate (dry sound in both, plus the room).
void vw_engine_render(vw_engine* e, float* left, float* right, int n);

// Main thread, every so often (and before destroy): frees instruments the audio thread has let go.
void vw_engine_collect(vw_engine* e);

// 1 while an instrument is loaded and sounding through this engine.
int vw_engine_active(const vw_engine* e);

#ifdef __cplusplus
}
#endif
