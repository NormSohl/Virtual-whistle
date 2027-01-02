// The instrument picker (Norm, 2026-12-30): "a top row of all families, scrollable, only one selection at a time, with
// the second row individual instruments and their descriptions, also scrollable if needed", and the rows fold away
// while playing. First made for the iPad app; web/build.py now builds it into the page, and ios/sync.py carries it into
// the app's copy with the pictures built in.
// It drives the page's own menu (instSel), so settings, rooms, drones and the engines behave as before.
// PICTURES (name -> [address, width, height]) and TEXT (card -> How to play, Differences, Sources, from
// docs/instruments) are defined ahead of this file by the build.
// VW_PICKER_APP is the iPad app's own addition (ios/picker-app.js): picture sources, not shown on the public page
// until Norm has reviewed them.
(() => {
  'use strict';
  const STATE_KEY = 'vw.picker';
  const APP = window.VW_PICKER_APP || {}, SOURCES = APP.sources || {};

  // Captions as published on sohl.com (Norm's wording). An instrument without one shows none.
  const FAMILIES = [
    { id: 'whistles', label: 'Whistles', pic: 'whistle' },
    { id: 'pipes', label: 'Three-hole pipes', pic: 'galoubet' },
    // shawms third, then the cornemuses (Norm, 2026-12-31: "cornemuse looks bad as third instrument. Swap for shawms")
    { id: 'shawms', label: 'Shawms', pic: 'shawm-family' },
    { id: 'cornemuses', label: 'Cornemuses', pic: 'cornemuse' },
    { id: 'sax', label: 'Saxophones', pic: 'sax' },
    { id: 'duduks', label: 'Duduks', pic: 'duduk' },
    { id: 'willow', label: 'Willow flutes', pic: 'willow' },
  ];
  // A card about the family's picture, ahead of its instruments, where the picture is none of them.
  const ABOUT = {
    cornemuses: { title: 'Inlaid cornemuse', pics: ['cornemuse'],
      text: 'A 3D model of the pipes and bag of a cornemuse by the great maker Jean Sautivet: plum wood inlaid with pewter, the chanter inscribed “Sautivet 1844”. The chanter voices are modeled on a different, older instrument.' },
    duduks: { title: 'Balaban', pics: ['duduk'],
      text: 'Drawn after a balaban, the duduk’s close relative, with a smaller reed and a slightly wider body. It is not one of the two duduk voices.' },
  };
  // Per card (the instrument id without its pitch and tuning endings).
  const CARDS = {
    'generation-d': { pics: ['generation-d'] },
    'copeland-d': { title: 'Copeland whistle', pics: ['whistle', 'whistle-mark'],
      text: 'A silver conical whistle in the Clarke tradition, made in Philadelphia. The close-up shows its window and maker’s mark.' },
    'tabor-pipe-d-kennedy': { title: 'Kennedy “Bampton” pipe', pics: ['pipe-kennedy', 'pipe-manning'],
      text: 'A three-hole tabor pipe from Bampton, 305 mm long.',
      more: { title: 'Manning pipe (right)',
        text: 'A second pipe from Bampton, thought destroyed in 1940. It was never measured, so it is assumed to match the Kennedy pipe, and one voice stands for both.' } },
    'galoubet-a-fabre': { title: 'Galoubet in A', pics: ['galoubet', 'galoubet-mark'],
      text: 'The three-hole pipe of Provence, made by M. Fabre of Barjols. The close-up shows the window and maker’s stamp.' },
    'tabor-pipe-d-potter': { title: 'Ivory tabor pipe in D, by Potter', pics: ['pipe-potter'] },
    'willow-flute-d': { title: 'Willow flute in D', pics: ['willow'],
      text: 'A 3D model of a Norwegian bark flute (seljefløyte), at the 565 mm length of the D voice.' },
    'sax-alto': { pics: ['sax-alto'], text: 'Shown for illustration. It gave no measurements for our saxophones.' },
    'shawm-treble': { title: 'Treble shawm', pics: ['shawm-treble'], text: 'The smallest of the four, about 66 cm.' },
    'shawm-alto': { title: 'Alto shawm', pics: ['shawm-alto'], text: 'About 75 cm.' },
    'shawm-tenor': { title: 'Tenor shawm', pics: ['shawm-tenor'], text: 'About 133 cm.' },
    'shawm-bass': { title: 'Bass shawm', pics: ['shawm-bass'], text: 'About 183 cm.' },
    'shawm-great-bass': { title: 'Great bass shawm', pics: ['shawm-great-bass'], text: 'About 288 cm.' },
  };
  // Each card and the folded bar link to the instrument's page on sohl.com (Norm, 2026-12-30: the Instrument panel
  // "can be replaced by putting the instrument link in the instrument selection block. And the link should be in all
  // regular instrument blocks too"). The instrument files name their pages; these are for ones that may not.
  const SITE = 'https://www.sohl.com/2026/11/30/playing-virtual-woodwind/';
  const PAGES = { 'shawm-treble': SITE + 'shawms/#treble-shawm', 'shawm-alto': SITE + 'shawms/#alto-shawm',
    'shawm-tenor': SITE + 'shawms/#tenor-shawm', 'shawm-bass': SITE + 'shawms/#bass-shawm',
    'shawm-great-bass': SITE + 'shawms/#great-bass-shawm',
    'sax-c-soprano': SITE + 'saxophones/#c-soprano-sax', 'sax-bb-soprano': SITE + 'saxophones/#b-soprano-sax',
    'sax-alto': SITE + 'saxophones/#alto-sax', 'sax-tenor': SITE + 'saxophones/#tenor-sax',
    'sax-baritone': SITE + 'saxophones/#baritone-sax' };
  // the Copeland is the first whistle (Norm, 2026-12-31: "i want the Copeland to be first in the row")
  const ORDER = ['copeland-d', 'generation-d', 'tabor-pipe-d-kennedy', 'galoubet-a-fabre', 'tabor-pipe-d-potter',
    'shawm-treble', 'shawm-alto', 'shawm-tenor', 'shawm-bass', 'shawm-great-bass',
    // by pitch, the same in the app and on the web page (Norm, 2026-12-31: "It should be second, in order of pitch")
    'sax-c-soprano', 'sax-bb-soprano', 'sax-alto', 'sax-tenor', 'sax-baritone',
    'cornemuse-23-c', 'cornemuse-16-g', 'duduk-a', 'duduk-a-extended', 'willow-flute-d', 'willow-flute-c'];

  const idOf = (k) => Object.keys(VW_PAGE_KEYS).find((f) => VW_PAGE_KEYS[f] === k) || k;
  // the Generation D extended to low C is a second button on the Generation D card (Norm, 2026-12-31: "Can it just be
  // a second button on the regular generation card")
  const groupOf = (id) => id.replace(/-(ramp|440|466|authentic|equal)(?=-|$)/g, '').replace(/^generation-d-low-c$/, 'generation-d');
  function familyOf(v, id) {
    const folder = (v.folder || [])[0] || '';
    if (/^shawm/.test(id) || /shawm/i.test(folder)) return 'shawms';
    if (/^sax/.test(id) || /sax/i.test(folder)) return 'sax';
    if (/^Cornemuses/.test(folder)) return 'cornemuses';
    return { 'Whistles': 'whistles', 'Three-hole pipes': 'pipes', 'Duduks': 'duduks', 'Overtone flutes': 'willow' }[folder] || folder || 'Other';
  }
  const PREFERRED = /^shawm-treble-ramp-/;
  // What a card's button says for one of its versions.
  function versionLabel(v, id, alone) {
    const parts = [];
    if (id === 'generation-d-low-c') parts.push('extended to low C');
    // the treble shawm's ramp is its usual profile (Norm, 2027-01-02), so there the plain one is the marked one
    if (/^shawm-treble-\d/.test(id)) parts.push('no breath ramp');
    else if (/-ramp(-|$)/.test(id) && !PREFERRED.test(id)) parts.push('breath ramp');
    if (/-466$/.test(id)) parts.push('A 466');
    else if (/-440$/.test(id) || /\bA 440\b/.test(v.name)) parts.push('A 440');
    if (/-equal$/.test(id)) parts.push('equal tempered');
    if (/-authentic$/.test(id)) parts.push('authentic');
    if (alone) return 'Play';
    return parts.length ? 'Play · ' + parts.join(', ') : 'Play';
  }
  const plainName = (name) => name.replace(/ \((A 4\d\d|English fingering|French fingering)\)/g, '')
    .replace(/, (A 440|old pitch|breath ramp|no breath ramp|authentic|equal tempered)\b/g, '').replace(/ \(A 4\d\d\)/g, '');

  // The families with the instruments here now (bundled, downloaded and built in at install).
  function catalog() {
    const fams = new Map(FAMILIES.map((f) => [f.id, { ...f, cards: new Map() }]));
    for (const [k, v] of Object.entries(VW_INSTRUMENTS)) {
      const id = idOf(k), fid = familyOf(v, id), gid = groupOf(id);
      if (!fams.has(fid)) fams.set(fid, { id: fid, label: fid, pic: null, cards: new Map() });
      const cards = fams.get(fid).cards;
      if (!cards.has(gid)) cards.set(gid, { id: gid, versions: [] });
      cards.get(gid).versions.push({ k, v, id });
    }
    const rank = (id) => { const i = ORDER.indexOf(id); return i < 0 ? ORDER.length : i; };
    const out = [...fams.values()].filter((f) => f.cards.size);
    for (const f of out) {
      f.cards = [...f.cards.values()].sort((a, b) => rank(a.id) - rank(b.id) || a.id.localeCompare(b.id));
      // the preferred profile first, then the plain version, then the others
      const pref = (x) => PREFERRED.test(x.id) ? 0 : 1;
      for (const c of f.cards) c.versions.sort((a, b) => pref(a) - pref(b) || a.id.replace(/-440$/, '').length - b.id.replace(/-440$/, '').length || a.id.localeCompare(b.id));
    }
    return out;
  }

  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(STATE_KEY)); } catch (e) {}
  let open = saved ? !!saved.open : true;   // the first time, the rows are open
  let shown = null;                          // the family picked in the top row
  let peek = false;                          // a family is picked: the instruments move up, a quarter of the families shows
  let peekWas = false;                       // what was last drawn, so the change can slide
  const openSources = new Set();
  const save = () => { try { localStorage.setItem(STATE_KEY, JSON.stringify({ open })); } catch (e) {} };

  const el = (tag, cls, text) => { const x = document.createElement(tag); if (cls) x.className = cls; if (text) x.textContent = text; return x; };
  const button = (cls, text, on) => { const b = el('button', cls, text); b.type = 'button'; b.addEventListener('click', on); return b; };
  // In dark mode the pictures sit on black, and the darkest instruments use their lightened copy.
  const darkMode = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)');
  const pictureData = (name) => PICTURES[darkMode && darkMode.matches && PICTURES[name + '-dark'] ? name + '-dark' : name];
  function picture(name, alt) {
    const box = el('span', 'vp-pic');
    if (name && PICTURES[name]) { const i = el('img'); [i.src, i.width, i.height] = pictureData(name); i.alt = alt || ''; box.append(i); }
    else { box.classList.add('vp-nopic'); box.textContent = 'No picture yet'; }
    return box;
  }
  const isNew = (versions) => versions.some((x) => news.fresh.includes(x.k));
  function tags(versions) {
    const row = el('div', 'vp-tags');
    if (isNew(versions)) row.append(el('span', 'vp-tag vp-new', 'New'));
    const dev = versions.filter((x) => vwUnderDevelopment(x.k)).length;
    if (dev) row.append(el('span', 'vp-tag', dev === versions.length ? 'Under development' : 'Some versions under development'));
    return row;
  }
  // none for an instrument without a page
  function pageLink(into, c, label) {
    const playing = c.versions.find((x) => x.k === inst), named = playing && playing.v.page ? playing : c.versions.find((x) => x.v.page);
    const url = PAGES[c.id] || (named && named.v.page);
    if (!url) return;
    const a = el('a', 'vp-page', (label || 'About it') + ', on sohl.com ›');
    a.href = url; a.target = '_blank'; a.rel = 'noopener';          // the app opens it in Safari
    a.addEventListener('click', () => { stat('instrument-page', { instrument: (named || c.versions[0]).k }); });
    into.append(a);
  }
  function source(card, key, text) {
    const b = button('vp-srcbtn', openSources.has(key) ? 'Hide source' : 'Source ›', () => {
      openSources.has(key) ? openSources.delete(key) : openSources.add(key); render(true);
    });
    b.setAttribute('aria-expanded', openSources.has(key));
    card.append(b);
    if (openSources.has(key)) for (const t of text) card.append(el('p', 'vp-src', t));
  }
  function describe(card, key, info) {
    if (info.text) card.append(el('p', '', info.text));
    if (info.more) card.append(el('p', 'vp-sub', info.more.title), el('p', '', info.more.text));
    if (SOURCES[key]) source(card, key, SOURCES[key]);
  }
  // How to play, differences from the real instrument and sources, folded, as on the sohl.com pages (Norm,
  // 2027-01-01: "In the app and web app", "All text and sources"). Opening one leaves the rest of the page as it is,
  // so a held note isn't cut.
  const FOLDS = [['how', 'How to play'], ['differs', 'Differences from the real instrument'], ['sources', 'Sources']];
  function folds(into, card, id) {
    for (const [key, label] of FOLDS) {
      const html = (TEXT[id] || {})[key];
      if (!html) continue;
      const state = id + ':' + key, body = el('div', 'vp-text');
      body.innerHTML = html;               // built from our own files by web/build.py
      const b = button('vp-srcbtn', '', () => { openSources.has(state) ? openSources.delete(state) : openSources.add(state); show(); });
      const show = () => {
        const on = openSources.has(state);
        b.textContent = label + (on ? ' \u2304' : ' \u203a');
        b.setAttribute('aria-expanded', on);
        body.hidden = !on;
        if (card) card.classList.toggle('vp-reading', FOLDS.some((f) => openSources.has(id + ':' + f[0])));
      };
      show();
      into.append(b, body);
    }
  }
  // A card: its pictures, and beside them a column for the words and buttons.
  function makeCard(names, alt) {
    const card = el('article', 'vp-card');
    if (names) {
      const row = el('div', 'vp-pics');
      for (const n of names) row.append(picture(n, alt));
      card.append(row);
    }
    const words = el('div', 'vp-words');
    card.append(words);
    return { card, words };
  }

  // A row with faint arrows at its edges, each shown only while there is more that way (Norm, 2026-12-30: "We need an
  // indication of off screen items"). A tap moves the row along by most of its width.
  function withArrows(row) {
    const box = el('div', 'vp-scroll');
    const arrow = (side, label, step, line) => {
      const b = button('vp-arrow vp-' + side, '', () => row.scrollBy({ left: step * row.clientWidth * 0.8, behavior: 'smooth' }));
      b.setAttribute('aria-label', label);
      b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + line + '"/></svg>';
      b.hidden = true;
      return b;
    };
    const left = arrow('left', 'Show what is to the left', -1, 'M15 4l-8 8 8 8');
    const right = arrow('right', 'Show what is to the right', 1, 'M9 4l8 8-8 8');
    const update = () => {
      left.hidden = row.scrollLeft <= 4;
      right.hidden = row.scrollLeft >= row.scrollWidth - row.clientWidth - 4;
    };
    row.addEventListener('scroll', update, { passive: true });
    row.addEventListener('load', update, true);          // a row widens as its pictures arrive
    box.append(row, left, right);
    return { box, update };
  }
  const arrowChecks = () => root.querySelectorAll('.vp-row').forEach((r) => r.dispatchEvent(new window.Event('scroll')));
  window.addEventListener('resize', arrowChecks);

  const root = el('section');
  root.id = 'vwPicker';
  root.setAttribute('aria-label', 'Choose an instrument');
  // One bar at the top, which stays while the page scrolls: the name, and the status labels, which are the buttons now
  // (Norm, 2026-12-30: "the status bar and the buttons repeat data about connection and sound", "and tap midi to
  // enable"). Each label presses the page's own button, so sound, the WARBL and MIDI out behave as before.
  const topBar = el('div');
  topBar.id = 'vwTop';
  const chips = document.querySelector('header .chips');
  topBar.append(document.querySelector('header h1'), chips);
  document.querySelector('.wrap').prepend(topBar);
  for (const [chipId, buttonId] of [['audioChip', 'startBtn'], ['midiChip', 'midiBtn'], ['midiOutChip', 'midiOutBtn']]) {
    const label = document.getElementById(chipId);
    const b = button(label.className, label.textContent, () => document.getElementById(buttonId).click());
    b.id = chipId;            // the page goes on writing its status into it
    label.replaceWith(b);
  }
  const note = document.getElementById('midiNote');   // its WARBL hint names the button that is gone
  note.innerHTML = note.innerHTML.replace('tap Connect WARBL', 'tap “WARBL not connected” at the top')
    .replace('tap a note (or the holes) and hold the breath pad', 'tap the holes of the WARBL drawing and hold the breath bar');
  if (!NATIVE) note.append(' To connect one there, press \u201cWARBL not connected\u201d at the top of this page.');
  // Hide is in the bar too, so it takes no height from the rows.
  const hide = button('chip', 'Hide', () => fold(false));
  hide.id = 'vwHide';
  hide.setAttribute('aria-expanded', 'true');
  chips.append(hide);

  // Folding and unfolding slide (Norm, 2026-12-30): the rows go up into the bar and come down out of it, and the
  // page below moves with them. No motion where the iPad's Reduce Motion is on.
  const SLIDE = { duration: 380, easing: 'cubic-bezier(0.4, 0, 0.2, 1)' };
  let drawn = 0;          // counts redraws, so a slide that ends late leaves a newer drawing alone
  let folding = false;    // while true, the page's change event doesn't redraw: fold() does
  function fold(toOpen, change) {
    const from = root.offsetHeight, old = root.firstElementChild;
    const scrolls = old ? [...old.querySelectorAll('.vp-row')].map((r) => r.scrollLeft) : [];
    root.getAnimations && root.getAnimations().forEach((a) => a.cancel());
    open = toOpen; save();
    folding = true;
    if (change) change();   // the page's own handler switches the instrument
    folding = false;
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    const still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!old || !root.animate || still) return;
    const now = drawn, fresh = root.firstElementChild, to = root.offsetHeight;
    root.style.overflow = 'hidden';
    const done = () => { if (now === drawn) root.style.overflow = ''; };
    if (toOpen) {   // the rows come down out of the bar
      fresh.animate([{ transform: 'translateY(' + (from - to) + 'px)', opacity: 0.2 }, { transform: 'none', opacity: 1 }], SLIDE);
      root.animate([{ height: from + 'px' }, { height: to + 'px' }], SLIDE).onfinish = done;
    } else {        // the old rows go up and fade, then the bar appears in their place
      fresh.style.display = 'none';          // kept in the page: its lip and drone controls must stay findable
      root.replaceChildren(old, fresh);
      old.querySelectorAll('.vp-row').forEach((r, i) => { r.scrollLeft = scrolls[i]; });
      old.inert = true;
      old.animate([{ transform: 'none', opacity: 1 }, { transform: 'translateY(' + (to - from) + 'px)', opacity: 0 }],
        { ...SLIDE, fill: 'forwards' });
      root.animate([{ height: from + 'px' }, { height: to + 'px' }], { ...SLIDE, fill: 'forwards' }).onfinish = function () {
        if (now !== drawn) return;
        old.remove();
        fresh.style.display = '';
        this.cancel();
        done();
        fresh.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 140 });
      };
    }
  }
  // The page's paragraph on the breath pad, then how this instrument reaches its upper octave (Norm, 2026-12-30: "We
  // should mention breath for second octave in playing instructions"). It differs by how each model does it: breath on
  // whistles, pipes, willow flutes, shawms and cornemuses; the thumb on saxophones; none on the duduk.
  const listed = (names) => names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] : names.join('');
  function howToPlay() {
    const v = VW_INSTRUMENTS[inst], pads = document.getElementById('howBands').textContent;
    if (v.reed) {
      if (v.lipKind === 'sax') {   // the file says which way the thumb works; its native spec carries it
        let covered = false;
        try { covered = /^sax \S+ \S+ 1 /m.test(v.native()); } catch (e) {}
        return [pads, 'Second octave: ' + (covered ? 'cover the thumb hole' : 'lift your thumb') + '. Blowing harder won\u2019t do it.'];
      }
      if (v.lipKind === 'register') return [pads, 'Second octave: blow harder. A firmer lip gets you there sooner.'];
      if (v.lip) return [pads, 'No second octave: the higher notes all come from your fingers, and blowing harder only sharpens them a little.'];
      const top = ((v.breathMap && v.breathMap.bands) || []).map((b) => /^overblows: (.+)$/.exec(b[2])).find(Boolean);
      if (!top) return [pads];
      const notes = top[1].split(', ');
      const pinch = (v.chart || []).filter(([n, p]) => notes.includes(n) && p[0] === 'h').map(([n]) => n);
      return [pads, 'Second octave: ' + listed(notes) + ' come from blowing hard, into the top band.'
        + (pinch.length ? ' For ' + listed(pinch) + ', also pinch the thumb hole half open.' : '')];
    }
    if (v.foot) return [pads, 'Higher octaves: there are no finger holes, so blow harder to climb. Cover or uncover the end for the notes in between.'];
    if (v.sensors) return [pads, 'Second octave: keep the fingering and blow harder. On most fingerings the first jump is a fifth and the next is the octave.'];
    return ['Breath: the green band is the first octave. For the second, keep the same fingering and blow harder, into the gold band.'];
  }
  // A live breath bar in the folded bar, beside how to play (Norm, 2026-12-30: "If we are going to give breath
  // instructions in how to play, we need to add a breath bar"). It copies the breath pad's bands and level, which the
  // page keeps up to date from the WARBL or the pad.
  const pad = document.getElementById('pad'), level = document.getElementById('level');
  let meter = null;
  function showMeter() {
    if (!meter) return;
    const bands = [...pad.querySelectorAll('.band')], key = bands.map((b) => b.className + b.style.top + b.style.height).join();
    if (meter.dataset.bands !== key) {            // they change with the instrument, and a pipe's with the fingering
      meter.dataset.bands = key;
      meter.querySelector('.vp-bands').replaceChildren(...bands.map((b) => {
        const c = el('i', b.className.replace('band', 'vp-band'));
        c.style.top = b.style.top; c.style.height = b.style.height;
        return c;
      }));
    }
    const blown = Math.max(0, 100 - (parseFloat(level.style.top) || 100));
    meter.querySelector('.vp-fill').style.height = blown + '%';
    meter.querySelector('.vp-breath').setAttribute('aria-valuenow', Math.round(blown));
  }
  // It is played as the pad was (Norm, 2026-12-30: "we can remove the old playing controls"): press and hold to
  // blow, higher is harder. The note sounding is named over it.
  const noteName = document.getElementById('noteOut');
  let blowing = null;                        // the finger on the bar
  const stopBlowing = () => { if (blowing !== null) { blowing = null; setBreath(0); } };
  function makeMeter() {
    const box = el('div', 'vp-blow'), note = el('b', 'vp-note', noteName.textContent), m = el('div', 'vp-breath');
    m.setAttribute('role', 'slider'); m.setAttribute('aria-label', 'Breath: press and hold, higher is harder');
    m.setAttribute('aria-valuemin', 0); m.setAttribute('aria-valuemax', 100); m.tabIndex = 0;
    m.append(el('span', 'vp-bands'), el('span', 'vp-fill'));
    const blowAt = (e) => { const r = m.getBoundingClientRect(); setBreath((1 - (e.clientY - r.top) / r.height) * MAX_BREATH); };
    m.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (!ctx || ctx.state === 'suspended') start();
      blowing = e.pointerId;
      try { m.setPointerCapture(e.pointerId); } catch (err) {}   // the finger may slide off the bar
      blowAt(e);
    });
    m.addEventListener('pointermove', (e) => { if (e.pointerId === blowing) blowAt(e); });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) m.addEventListener(type, (e) => { if (e.pointerId === blowing) stopBlowing(); });
    if (!NATIVE) m.addEventListener('click', wake);   // the finger has lifted: a phone that said no at the press says yes now
    m.addEventListener('keydown', (e) => {   // the arrow keys, as on the pad
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      e.preventDefault();
      pad.dispatchEvent(new window.KeyboardEvent('keydown', { key: e.key }));
    });
    box.append(note, m);
    return box;
  }
  new window.MutationObserver(() => { const n = root.querySelector('.vp-note'); if (n) n.textContent = noteName.textContent; })
    .observe(noteName, { childList: true, characterData: true, subtree: true });
  new window.MutationObserver(showMeter).observe(pad, { childList: true });
  new window.MutationObserver(showMeter).observe(level, { attributes: true, attributeFilter: ['style'] });

  // The lip and drone controls are in the folded bar (Norm, 2026-12-30: "This could also be where we put controls for
  // lip and drone volume"). The page's own controls are moved, so they work as before; only instruments that have them
  // show them. While the rows are open they wait in the old Instrument panel, which the app no longer shows.
  const lipBox = document.querySelector('.setup .lip-only'), controlsHome = lipBox.parentNode;
  const controls = el('div', 'vp-controls');
  controls.append(document.querySelector('.lip-play'), lipBox, document.getElementById('droneBox'));
  controlsHome.append(controls);

  // In a browser, Play also starts the sound: phones and iPads allow it from a tap, not always from a press that is
  // still held, as on the breath bar. The app has its sound allowed already.
  const wake = () => { if (!ctx || ctx.state === 'suspended') start().catch(() => {}); };
  function pick(k) {
    if (!NATIVE) wake();
    fold(false, instSel.value === k ? null : () => pickInstrument(k));
  }

  function render(keepScroll) {
    const fams = catalog();
    const nowFam = fams.find((f) => f.cards.some((c) => c.versions.some((x) => x.k === inst))) || fams[0];
    const famScroll = root.querySelector('.vp-fams'), cardScroll = root.querySelector('.vp-cards');
    const at = [famScroll ? famScroll.scrollLeft : null, cardScroll ? cardScroll.scrollLeft : 0];
    const inner = el('div', 'vp-inner');
    drawn += 1;
    root.style.overflow = '';
    controlsHome.append(controls);       // out of the old bar before it goes
    root.replaceChildren(inner);
    hide.hidden = !open;
    meter = null;
    stopBlowing();                           // the bar under the finger is going

    if (!open) {
      const card = nowFam.cards.find((c) => c.versions.some((x) => x.k === inst));
      const info = CARDS[card.id] || {}, me = card.versions.find((x) => x.k === inst);
      const bar = el('div', 'vp-bar');
      // the Whistles family picture is the Copeland itself, so no other whistle borrows it (Norm, 2026-12-31: "Has the
      // wrong picture still", with Generation D playing)
      for (const n of info.pics ? info.pics.slice(0, 2) : info.nopic || nowFam.id === 'whistles' ? [] : [nowFam.pic && nowFam.pic + '-tile']) if (n) bar.append(picture(n, ''));
      const text = el('div', 'vp-bartext');
      const version = card.versions.length > 1 ? versionLabel(me.v, me.id, false).replace(/^Play( · )?/, '') : '';
      text.append(el('small', '', nowFam.label), el('b', '', (info.title || plainName(me.v.name)) + (version ? ' · ' + version : '')));
      if (vwUnderDevelopment(inst)) text.append(' ', el('span', 'vp-tag', 'Under development'));
      // only this button opens the rows again (Norm, 2026-12-30: "stop having click anywhere in the box go back.
      // Label button back"), so the controls in the bar can be touched freely
      const change = button('vp-btn', 'Back', () => { shown = nowFam.id; peek = peekWas = false; fold(true); });
      change.setAttribute('aria-expanded', 'false');
      // how to play it (Norm, 2026-12-30): the breath pad, the upper octave, and the link
      for (const line of howToPlay()) text.append(el('p', 'vp-how', line));
      folds(text, null, card.id);
      pageLink(text, card, 'About it and how to play');
      meter = makeMeter();
      bar.append(meter, text, change, controls);
      inner.append(bar);
      showMeter();
      return;
    }

    const fam = fams.find((f) => f.id === shown) || nowFam;
    shown = fam.id;
    const top = el('div', 'vp-row vp-fams');
    top.setAttribute('role', 'group'); top.setAttribute('aria-label', 'Instrument families');
    for (const f of fams) {
      const b = button('vp-fam', '', () => {
        if (peek) peek = false;            // the strip brings the families back
        else { shown = f.id; peek = true; }
        render(true);
        // picked: the strip goes up under the top bar, past the text, and the instruments are all in view
        const top = peek ? Math.max(0, root.getBoundingClientRect().top + window.scrollY - topBar.offsetHeight) : 0;
        window.scrollTo({ top, behavior: 'smooth' });
      });
      b.setAttribute('aria-pressed', f.id === fam.id);
      const name = el('span', 'vp-name');
      name.append(el('span', 'vp-label', f.label));
      if (f.cards.some((c) => isNew(c.versions))) name.append(el('span', 'vp-tag vp-new', 'New'));
      b.append(name, picture(f.pic && f.pic + '-tile', ''));
      top.append(b);
    }

    const row = el('div', 'vp-row vp-cards');
    row.setAttribute('role', 'group'); row.setAttribute('aria-label', fam.label);
    const about = ABOUT[fam.id];
    if (about) {
      const { card, words } = makeCard(about.pics, about.title);
      words.append(el('h3', '', about.title));
      describe(words, 'about-' + fam.id, about);
      row.append(card);
    }
    for (const c of fam.cards) {
      const info = CARDS[c.id] || {};
      const { card, words } = makeCard(info.pics || (info.nopic ? [null] : null), info.title);
      if (c.versions.some((x) => x.k === inst)) card.classList.add('vp-on');
      words.append(el('h3', '', info.title || plainName(c.versions[0].v.name)));
      // the buttons come before the words, so they are in view without scrolling down
      const play = el('div', 'vp-play');
      for (const x of c.versions) {
        const b = button('', versionLabel(x.v, x.id, c.versions.length === 1), () => pick(x.k));
        b.setAttribute('aria-pressed', x.k === inst);
        b.setAttribute('aria-label', 'Play ' + x.v.name);
        play.append(b);
      }
      words.append(play, tags(c.versions));
      pageLink(words, c);
      describe(words, c.id, info);
      folds(words, card, c.id);
      row.append(card);
    }
    const families = withArrows(top), cards = withArrows(row);
    inner.append(families.box, cards.box);
    top.classList.toggle('vp-peek', peekWas);
    if (peekWas !== peek) {                // start from what was on screen, so that it slides
      void top.offsetHeight;
      top.classList.toggle('vp-peek', peek);
      peekWas = peek;
    }

    // Keep the rows where they were; on opening, bring the chosen family and instrument into view.
    const sel = top.querySelector('[aria-pressed="true"]'), on = row.querySelector('.vp-on');
    if (at[0] !== null) top.scrollLeft = at[0];
    else if (sel) top.scrollLeft = Math.max(0, sel.offsetLeft - top.offsetLeft - (top.clientWidth - sel.clientWidth) / 2);
    if (keepScroll === true) row.scrollLeft = at[1];
    else if (on && on.offsetLeft - row.offsetLeft + on.clientWidth > row.clientWidth) row.scrollLeft = on.offsetLeft - row.offsetLeft;
    families.update(); cards.update();
  }

  const bar = document.getElementById('newBar');
  bar.parentNode.insertBefore(root, bar);
  document.body.classList.add('vw-picker');
  document.body.classList.remove('vw-wait');
  instSel.addEventListener('change', () => { if (!folding) render(); });
  // Settings folds away like MIDI out (Norm, 2026-12-30), closed until asked for; the choice is kept.
  function foldable(panel, name, key) {
    const title = panel.querySelector('.panel-title'), body = el('div', 'vp-body');
    body.append(...[...panel.children].filter((c) => c !== title));
    const show = (on) => {
      body.hidden = !on; toggle.setAttribute('aria-expanded', on);
      toggle.textContent = (on ? 'Hide ' : 'Show ') + name;
      try { localStorage.setItem(key, on ? '1' : '0'); } catch (e) {}
    };
    const toggle = button('btn ghost small vp-toggle', '', () => show(body.hidden));
    panel.append(toggle, body);
    let kept = null;
    try { kept = localStorage.getItem(key); } catch (e) {}
    show(kept === '1');
    return show;
  }
  document.getElementById('playTitle').parentNode.classList.add('vp-gone');   // Mouse control: the bar plays now
  // The WARBL drawing gets a box with its name; the How to play panel goes, its paragraph being in the folded bar now.
  const drawing = document.querySelector('.whistle'), warbl = el('section', 'panel vp-warbl');
  const warblTitle = el('h2', 'panel-title', 'WARBL');
  warblTitle.id = 'vwWarblTitle';
  warbl.setAttribute('aria-labelledby', warblTitle.id);
  drawing.before(warbl);
  warbl.append(warblTitle, drawing);
  document.getElementById('howBands').closest('.panel').classList.add('vp-gone');
  const settingsPanel = document.getElementById('effortSel').closest('.panel');
  const showSettings = foldable(settingsPanel, 'settings', 'vw.settingsShown');
  // The delay, in the bar (Norm, 2026-12-30: "Add latency figure to the status bar"): the total of the page's own Delay
  // line, named for what it covers, and "≥" while a part of it isn't known. Nothing until there is a figure. A tap
  // shows the parts, in Settings.
  const delay = button('chip', '', () => {
    showSettings(true);
    window.scrollTo({ top: Math.max(0, settingsPanel.getBoundingClientRect().top + window.scrollY - topBar.offsetHeight - 8), behavior: 'smooth' });
  });
  delay.id = 'vwDelay';
  delay.hidden = true;
  chips.insertBefore(delay, hide);
  const line = document.getElementById('latencyOut'), sound = document.getElementById('audioChip');
  const showDelay = () => {
    const t = line.textContent, m = /^\u2248 ([\d.]+) ms/.exec(t);
    delay.hidden = !m || !sound.classList.contains('on');
    if (!m) return;
    const from = /= WARBL [\d.]/.test(t) ? 'WARBL to sound' : 'App to sound';   // touch: the screen's own delay isn't timed
    const least = /app \u2265|not reported/.test(t);
    delay.textContent = from + (least ? ' \u2265 ' + Math.floor(+m[1]) : ' \u2248 ' + Math.round(+m[1])) + ' ms';
  };
  new window.MutationObserver(showDelay).observe(line, { childList: true, characterData: true, subtree: true });
  new window.MutationObserver(showDelay).observe(sound, { attributes: true, attributeFilter: ['class'] });
  showDelay();
  if (darkMode && darkMode.addEventListener) darkMode.addEventListener('change', () => render(true));
  render();
  window.dispatchEvent(new window.Event('resize'));   // the WARBL drawing's box changes its width: place its sensors again
})();
