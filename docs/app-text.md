# Virtual Woodwinds: all the text on the page

Every word the page shows, top to bottom, for you to edit. Change the text after each **label:**; leave the labels
themselves alone, so I can find each item. Words in {braces} are filled in by the page (a number, a name): keep
them, but reword around them as you like. `**bold**` stays bold on the page. Choices in a menu are separated by ·.

When you're done, save it (or commit it on GitHub) and tell me; I'll put the changes into the page.

## Top of the page

- **Title (browser tab and heading):** Virtual Woodwinds
- **Subtitle:** Physically modeled instruments. Tuned from actual measurements of instruments and audio recordings. Read the article: Playing Virtual Woodwinds

### Status chips (top right)

- **Sound, off:** Audio off
- **Sound, on:** Audio on
- **Sound, muted (MIDI out's Mute audio):** Audio muted
- **WARBL, not connected:** WARBL not connected
- **WARBL, connecting:** WARBL: waiting
- **WARBL, streaming (first moment):** WARBL: sensor stream
- **WARBL, streaming (updated each second):** WARBL: sensor stream · {samples}/s · lost {n} · bad {n} · dup {n} · max gap {ms} ms
- **WARBL, old firmware:** WARBL: no sensor stream (on/off holes; firmware 4.8+ streams)
- **No MIDI device found:** No MIDI device found
- **Browser without Web MIDI:** No Web MIDI here
- **MIDI permission refused:** MIDI blocked
- **MIDI out, off:** MIDI out off
- **MIDI out, no output chosen:** MIDI out: no output
- **MIDI out, on:** MIDI out: {output name} ch {channel}

### Buttons (top right, under the chips)

- **Connect button, not connected:** Connect WARBL
- **Connect button, connected:** Disconnect WARBL
- **Sound button, off:** Start sound
- **Sound button, on:** Sound off
- **Record button:** Record
- **Record button, recording:** Stop ({seconds} s)

## The WARBL drawing

- **Thumb label:** thumb (back)
- **Bell label:** bell
- **Thumb hover tip, whistles:** Thumb sensor (on the back; not used by these instruments)
- **Thumb hover tip, duduks and cornemuses:** Thumb: tap for half off (back hole open), then off (top front hole open too)
- **Bell hover tip, Duduk (A):** Bell: covered closes the lower back hole
- **Bell hover tip, other instruments:** Bell sensor (not used by this instrument; can send a MIDI CC)
- **Hole labels:** 1 · 2 · 3 · 4 · 5 · 6 · R4
- **Screen-reader description:** Instrument body, drawn as a WARBL. Tap a hole to cover or uncover it.

## Instrument panel

- **Heading:** Instrument

### Instrument names (the menu)

- **Generation D:** Generation D
- **Generation D + low C:** Generation D + low C (R4)
- **Duduk (A):** Duduk (A)
- **Duduk (A), extended:** Duduk (A), extended
- **23 pouces:** Grande cornemuse bourbonnaise, 23 pouces (C)
- **23 pouces, equal:** Grande cornemuse bourbonnaise, 23 pouces (C), equal tempered
- **16 pouces:** Cornemuse bourbonnaise, 16 pouces (G)
- **16 pouces, equal:** Cornemuse bourbonnaise, 16 pouces (G), equal tempered

### Lip from the WARBL (duduks only)

- **Label:** Lip from the WARBL
- **Choices:** Tilt (Y): end down bends down · Tilt (Y), inverted · Off (slider only)
- **Bar label:** Bend from the WARBL
- **Center button:** Center
- **Center button hover tip:** Take the WARBL's current tilt as no bend (also centres MIDI out's X, Y and roll)

### Drones

- **Heading:** Drones
- **Dam note label (duduks):** Dam note
- **Dam note choices:** Off · Dam on {note} · Dam on A3 (tonic)
- **Dam slider label:** Dam volume
- **Grand bourdon slider label:** Grand bourdon ({note})
- **Petit bourdon slider label:** Petit bourdon ({note})
- **Mute button:** Mute
- **Mute button, muted:** Muted
- **Mute button hover tip:** Mute {drone name} · Unmute {drone name}

## Mouse control panel

- **Heading:** Mouse control
- **Notes heading:** Notes
- **Lip bend label (duduks):** Lip bend (down flattens up to 2 semitones, up tightens a little sharp)
- **Lip bend, screen reader:** Lip: drag down to bend the note down, springs back to the middle
- **Breath heading:** Breath
- **Breath pad, first line:** Press and hold to blow.
- **Breath pad, second line:** Higher on the pad is harder.
- **Breath pad, screen reader:** Breath pressure: press and hold, higher is harder
- **Pad bands, whistles:** 1st register {low}-{high} Pa · 2nd register {low}-{high} Pa
- **Pad bands, reeds:** sounds {low}-{high} kPa in the reed · steadiest pitch {low}-{high} kPa in the reed

## Settings panel

- **Heading:** Settings
- **Blowing effort label:** Blowing effort (WARBL)
- **Blowing effort hover tip:** How hard you blow on the WARBL to reach the same breath in the model. Lower is easier; the model's own pressures, tuning and register breaks stay as they are.
- **Blowing effort choices:** 100 % (as tuned) · 85 % · 70 % · 55 %
- **Room label:** Room
- **Room hover tip:** A little room sound around the instrument. It doesn't change what MIDI out, the pitch readout or recordings hear.
- **Room choices:** Dry · Small room · Room
- **Readout names:** Fingering · Breath · Engine · Delay
- **Engine, before sound:** not started
- **Engine, running:** AudioWorklet, {rate} Hz (model at {rate} Hz)
- **Engine, fallback:** ScriptProcessor fallback, {rate} Hz (worklet: {error})
- **Delay hover tip:** From a finger or breath change to sound: the audio block, plus what this browser reports for its output. Fingers then follow within 2 ms (the last bit of closing a hole takes 4 ms more), breath over 8 ms. Bluetooth audio adds more than browsers report.
- **WARBL browser note:** **WARBL:** needs a browser with Web MIDI, such as Chrome or Edge on a computer, or a Web MIDI browser on iPad. Safari has none; there, play with touch or the mouse.

## How to play panel

- **Heading:** How to play

Only the blocks for the chosen instrument show; each says which instruments it is for.

- **Block 1, whistles:** Green band: this fingering's first register. Gold band: its second register. Bands come from the model's own register map, so blowing into the gold band overblows the octave, as on the real whistle. Further overblowing reaches higher harmonics, like a real whistle does.
- **Block 2, duduks and cornemuses:** Green band: where the reed sounds (it starts at about a third of its closing pressure). Gold band: where the pitch is steadiest.
- **Block 3, both duduks:** **Duduk**: in the gold band, softer goes sharp on the low notes, harder goes sharp on the high ones, as on a real duduk without lip correction; bend with the lip. Thumb: half off opens the back hole, all the way off also opens the top front hole.
- **Block 4, Duduk (A) only:** Bell: covered closes the lower back hole.
- **Block 5, Duduk (A), extended only:** **Duduk (A), extended** has no bell hole: 7 fingers and the thumb, with forked fingerings for A#3, C4, D#4, F4 and G4 (see the note keys); below G#3, half-hole R4 (F3 a crack, F#3 a little, G3 about a third) or bend down with the lip.
- **Block 6, both duduks:** **Dam**: a second duduk held on one note by its own player, steady; it starts when you start and plays on for a second after you stop, then dies away. The tonic (A3) is the tradition. Its slider sets the loudness (0 turns it off), with a **Mute** button at its start; it sets the mix only, and MIDI out follows the melody only.
- **Block 7, all cornemuses:** A bagpipe chanter, designed to overblow as the old pipes did. The pad is bag pressure, steadiest in the gold band; the overblown notes are squeezed into the top band of the pad, and they slur into each other.
- **Block 8, 23 pouces (both tunings):** **Grande cornemuse bourbonnaise, 23 pouces (C)**: all 7 fingers down = B♭3, lift R4 for the tonic C4, then one finger at a time up to B4; C5 = thumb off with L2 down for balance; D5 = the D4 fingering with the thumb pinched (lifted a little); E5 and F5 = the E4 and F4 fingerings. B♭4 is the fork thumb + L2 + L3.
- **Block 9, 16 pouces (both tunings):** **Cornemuse bourbonnaise, 16 pouces (G)**: a G chanter. F4, tonic G4 … F#5 one finger at a time, F5 the fork thumb + L2 + L3, G5 = thumb off with L2 down for balance; A5 and B5 = the A4 and B4 fingerings with the thumb pinched, C6 = the C5 fingering. It comes in its traditional tuning (just intervals against the drones) and **equal tempered**, to play with fixed-pitch instruments (there B5 needs no pinch).
- **Block 10, all cornemuses:** **Drones**: the grand bourdon (C2, or G2 on the 16 pouces) is a single reed on the measured bass drone, and the petit bourdon sounds an octave up; both sound by default. They sound steadily while you play, whatever the squeeze, and carry on for a second after the chanter stops, to fill a breath, then die away. Loudness 0.5 is the balance of a recorded Blanc cornemuse. Each drone has its own slider (0 turns it off) with a **Mute** button at its start; they set the mix only, and MIDI out follows the chanter only.

## MIDI out panel

- **Heading:** MIDI out
- **Enable button, off:** Enable MIDI
- **Enable button, on:** MIDI on
- **Mute button, off:** Mute audio
- **Mute button, on:** Audio muted
- **Output label:** Output
- **Output, before enabling:** (enable MIDI to list outputs)
- **Output, none found:** No MIDI outputs (Mac: turn on the IAC Driver)
- **Channel label:** Channel
- **Breath label:** Breath
- **Breath choices:** CC 2 Breath · CC 11 Expression · CC 1 Mod wheel · CC 7 Volume · Channel aftertouch · Off
- **Bend range label:** Bend range
- **Bend range choices:** ±12 · ±24 · ±48 (MPE)
- **X label:** X (turn left-right)
- **Y label:** Y (tilt up-down)
- **Roll label:** Roll
- **Bell sensor label:** Bell sensor
- **Bell invert label:** Invert (127 open, 0 covered)
- **Center button:** Center
- **Center button hover tip:** Take the WARBL's current position as the middle (64) of X, Y and roll
- **Readout names:** Note · Pitch · Breath · Sensors
- **Sensors, no stream:** needs the WARBL sensor stream

- **Paragraph, How it plays:** **How it plays:** This app decouples note on and off from the melody, using pitch bend MIDI messages for pitch and a note on, note off MIDI message based on the octave of the lowest playable note. The note starts when the model starts sounding and stops when it stops (or when you stop blowing). Everything in between, slurs and octave jumps included, is pitch bend taken from the pitch the model is actually sounding, so set the synth's bend range to match **Bend range** (the page also sends it as RPN 0).
- **Paragraph, Pitch bend:** **Pitch bend:** The smallest pitch bend range to make this work is ±12 semitones, which is available on most MIDI 1.0 synths. Some instruments have ranges beyond 12 notes, and when using a pitch bend range of 12, upper notes may be cut off. MIDI MPE extends the range to ±24 or 48, and if your synth can receive it the app supports it. Pitch is determined by a simulation of the acoustics of the actual instrument, so the whistle, for example, is as sharp as the real Generation D. On a Mac, send to the IAC Driver (turn it on in Audio MIDI Setup) to reach a synth on the same computer. Windows is supposed to have similar functionality "real soon now".
- **Paragraph, Sensors:** **Sensors:** The WARBL supports position sensors. These may be exposed in instruments to control features like lip pressure on a reed.
