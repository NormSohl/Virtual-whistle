// Web MIDI for the iPad app. WKWebView (like Safari) has no navigator.requestMIDIAccess, so the app injects
// this at document start. It gives the play page the parts of the Web MIDI API it uses (MIDIAccess with
// inputs/outputs maps and statechange, MIDIInput.onmidimessage, MIDIOutput.send, SysEx included), backed by
// CoreMIDI in the app (MIDIBridge.swift):
//   page -> app:  window.webkit.messageHandlers.vwmidi.postMessage({ op: 'open' } | { op: 'send', id, data })
//   app -> page:  window.__vwMidiPorts({ inputs: [{ id, name }], outputs: [{ id, name }] })
//                 window.__vwMidiIn([[inputId, [bytes...]], ...])   (batched, oldest first)
(function () {
  'use strict';
  const handler = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.vwmidi;
  if (!handler) return;                                   // not in the app: leave the browser alone
  const post = (m) => { try { handler.postMessage(m); } catch (e) { console.warn('[vwmidi]', e); } };

  // Play through the speaker even with the ring/silent switch on (Safari 16.4+ Audio Session API).
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) {}

  class Target {
    constructor() { this._l = Object.create(null); }
    addEventListener(t, f) { if (typeof f === 'function') (this._l[t] || (this._l[t] = [])).push(f); }
    removeEventListener(t, f) { const a = this._l[t]; if (a) { const i = a.indexOf(f); if (i >= 0) a.splice(i, 1); } }
    dispatchEvent(ev) {
      if (!ev.target) ev.target = this;
      ev.currentTarget = this;
      const h = this['on' + ev.type];
      if (typeof h === 'function') { try { h.call(this, ev); } catch (e) { console.error(e); } }
      (this._l[ev.type] || []).slice().forEach((f) => { try { f.call(this, ev); } catch (e) { console.error(e); } });
      return true;
    }
  }
  class Port extends Target {
    constructor(type, id, name) {
      super();
      this.type = type; this.id = id; this.name = name; this.manufacturer = ''; this.version = '';
      this.state = 'connected'; this.connection = 'open'; this.onstatechange = null;
    }
    open() { return Promise.resolve(this); }
    close() { return Promise.resolve(this); }
  }
  class Input extends Port {
    constructor(id, name) { super('input', id, name); this.onmidimessage = null; }
  }
  class Output extends Port {
    constructor(id, name) { super('output', id, name); }
    send(data /* , timestamp: sent at once */) {
      if (this.state !== 'connected') throw new Error('MIDI output ' + this.name + ' is disconnected');
      const bytes = Array.from(data, (b) => b & 0xFF);
      if (!bytes.length) return;
      post({ op: 'send', id: this.id, data: bytes });
    }
    clear() {}
  }
  class Access extends Target {
    constructor() { super(); this.inputs = new Map(); this.outputs = new Map(); this.sysexEnabled = true; this.onstatechange = null; }
  }

  const access = new Access();
  let ready = null, resolveReady = null;

  function sync(map, list, Cls) {
    const seen = new Set();
    for (const p of list || []) {
      const id = String(p.id);
      seen.add(id);
      if (map.has(id)) continue;
      const port = new Cls(id, String(p.name || 'MIDI'));
      map.set(id, port);
      const ev = { type: 'statechange', port };
      port.dispatchEvent({ type: 'statechange', port });
      access.dispatchEvent(ev);
    }
    for (const [id, port] of [...map]) {
      if (seen.has(id)) continue;
      map.delete(id);
      port.state = 'disconnected'; port.connection = 'closed';
      port.dispatchEvent({ type: 'statechange', port });
      access.dispatchEvent({ type: 'statechange', port });
    }
  }
  window.__vwMidiPorts = function (ports) {
    sync(access.inputs, ports && ports.inputs, Input);
    sync(access.outputs, ports && ports.outputs, Output);
    if (resolveReady) { const r = resolveReady; resolveReady = null; r(access); }
  };
  window.__vwMidiIn = function (batch) {
    const now = performance.now();
    for (const item of batch) {
      const port = access.inputs.get(String(item[0]));
      if (!port) continue;
      port.dispatchEvent({ type: 'midimessage', data: new Uint8Array(item[1]), timeStamp: now, receivedTime: now });
    }
  };

  Object.defineProperty(navigator, 'requestMIDIAccess', {
    configurable: true,
    value: function requestMIDIAccess() {
      if (!ready) {
        ready = new Promise((resolve) => {
          resolveReady = resolve;
          setTimeout(() => { if (resolveReady) { resolveReady = null; resolve(access); } }, 2000);   // no reply: empty lists
        });
        post({ op: 'open' });
      }
      return ready;
    },
  });
  window.__vwApp = true;
})();
