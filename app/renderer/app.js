/* app.js - the editor: click text on the card (or use the form) to edit, then export. */
(function () {
  'use strict';

  const CR = window.CardRender;
  const store = window.CardStorage;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const { W, H, ART } = CR;

  /* ------------------------------------------------------------ helpers */

  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) {
      if (kid == null || kid === false) continue;
      el.append(kid.nodeType ? kid : document.createTextNode(kid));
    }
    return el;
  }
  const SVGNS = 'http://www.w3.org/2000/svg';
  function icon(id) {
    const s = document.createElementNS(SVGNS, 'svg');
    s.setAttribute('class', 'ic');
    const u = document.createElementNS(SVGNS, 'use');
    u.setAttribute('href', '#' + id);
    s.append(u);
    return s;
  }
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const stem = f => String(f || '').replace(/\.cardproj$/i, '');
  const clone = s => ({
    ...s, energy: s.energy.slice(), hidden: { ...s.hidden }, scale: { ...s.scale }, art: { ...s.art },
    look: { ...s.look, off: { ...s.look.off }, fx: { ...s.look.fx } },
  });
  const hexColor = v => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : null);
  function cleanLook(k) {
    k = k && typeof k === 'object' ? k : {};
    const off = k.off && typeof k.off === 'object' ? k.off : {};
    const holo = +k.holo;
    return {
      bg: hexColor(k.bg), frame: hexColor(k.frame), bars: hexColor(k.bars),
      holo: k.holo != null && isFinite(holo) ? clamp(holo, 0, 1) : 1,
      off: { text: !!off.text, bars: !!off.bars, frame: !!off.frame, holo: !!off.holo },
      fx: cleanFx(k.fx),
    };
  }
  function cleanFx(f) {
    const d = CR.defaultHoloFx();
    f = f && typeof f === 'object' ? f : {};
    const num = (v, lo, hi, def) => (v != null && isFinite(+v) ? clamp(+v, lo, hi) : def);
    return {
      mode: CR.HOLO_MODES.includes(f.mode) ? f.mode : d.mode,
      hue: num(f.hue, -180, 180, d.hue), sat: num(f.sat, 0, 3, d.sat), bri: num(f.bri, -0.5, 0.5, d.bri), con: num(f.con, 0, 3, d.con),
      pattern: f.pattern === 'generated' ? 'generated' : 'original',
      angle: num(f.angle, 0, 180, d.angle), scale: num(f.scale, 0.2, 8, d.scale), rough: num(f.rough, 0, 1, d.rough),
      seed: Math.round(num(f.seed, 1, 2147483647, d.seed)),
    };
  }

  function normalize(c) {
    const s = Object.assign(CR.defaults(), c || {});
    for (const k of ['name', 'hp', 'attackName', 'damage', 'attackText', 'abilityTag', 'abilityName', 'abilityText', 'illustrator', 'copyright', 'setName']) s[k] = String(s[k] == null ? '' : s[k]);
    s.energy = (Array.isArray(s.energy) ? s.energy : []).map(n => clamp(Math.round(+n) || 0, 0, CR.ENERGY_COLORS.length - 1)).slice(0, CR.MAX_ENERGY);
    s.hidden = Object.assign({}, c && c.hidden);
    s.scale = Object.assign({}, c && c.scale);
    if (c && c.abilityOn === false) CR.ABILITY_KEYS.forEach(k => { s.hidden[k] = true; });   // older files
    delete s.abilityOn;
    s.art = Object.assign({ src: null, cx: 0.5, cy: 0.5, zoom: 1 }, c && c.art);
    s.justify = s.justify !== false;
    delete s.bg; delete s.color; delete s.border;   // settings from older test versions
    s.look = cleanLook(c && c.look);
    return s;
  }

  /* -------------------------------------------------------------- state */

  const canvas = $('#card'), ctx = canvas.getContext('2d');
  const stage = $('#stage'), wrap = $('#cardWrap');
  let assets = null;
  let artImg = null, artKey = undefined;
  let state = CR.defaults();
  let bounds = {};
  let paths = { root: '', projects: '', exports: '' };
  let zoom = 0.5;                                   // CSS pixels per card pixel
  let selectedDot = -1;
  const doc = { name: '', nameAuto: true, file: null, dirty: false };

  const projectName = () => (doc.nameAuto ? state.name : doc.name).trim() || 'Untitled';

  /* ------------------------------------------------------------ history */

  const hist = { list: [], i: -1, lastKey: null, lastT: 0 };
  function resetHistory() { hist.list = [clone(state)]; hist.i = 0; hist.lastKey = null; }

  // Call after every edit. `key` merges rapid edits of the same thing (typing, slider drags) into one undo step.
  function change(key) {
    doc.dirty = true;
    const now = Date.now(), snap = clone(state);
    if (key && key === hist.lastKey && now - hist.lastT < 900 && hist.i === hist.list.length - 1) {
      hist.list[hist.i] = snap;
    } else {
      hist.list.length = hist.i + 1;
      hist.list.push(snap);
      hist.i++;
      if (hist.list.length > 200) { hist.list.shift(); hist.i--; }
    }
    hist.lastKey = key; hist.lastT = now;
    ensureArt();
    scheduleRender();
    updateChrome();
    scheduleDraft();
  }
  function undo() { if (hist.i > 0) { hist.i--; restore(); } }
  function redo() { if (hist.i < hist.list.length - 1) { hist.i++; restore(); } }
  function restore() {
    state = clone(hist.list[hist.i]);
    hist.lastKey = null;
    doc.dirty = true;
    selectedDot = -1;
    closeEditor();
    ensureArt(); scheduleRender(); syncForm(); updateChrome(); scheduleDraft();
  }

  /* ---------------------------------------------------------- the card */

  function loadArt(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('That image could not be opened.'));
      img.src = src;
    });
  }
  function ensureArt() {
    const src = state.art.src || null;
    if (src === artKey) return;
    artKey = src;
    if (!src) { artImg = null; scheduleRender(); syncForm(); return; }
    loadArt(src).then(img => {
      if (artKey !== src) return;
      artImg = img; scheduleRender(); syncForm();
    }).catch(() => { if (artKey === src) { artImg = null; scheduleRender(); syncForm(); } });
  }

  let raf = 0;
  function scheduleRender() {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      if (!assets) return;
      const s = clamp(zoom * (window.devicePixelRatio || 1), 0.3, 2.5);
      const pw = Math.round(W * s), ph = Math.round(H * s);
      if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; }
      bounds = CR.renderCard(ctx, state, assets, artImg, { scale: pw / W });
      updateOverlays();
    });
  }

  function renderOffscreen(forExport) {
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    CR.renderCard(c.getContext('2d'), state, assets, artImg, { scale: 1, forExport });
    return c;
  }

  // Fit the card into the stage.
  function fit() {
    const aw = stage.clientWidth - 36, ah = stage.clientHeight - 36 - 24;
    if (aw < 50 || ah < 50) return;
    zoom = Math.min(aw / W, ah / H);
    canvas.style.width = Math.floor(W * zoom) + 'px';
    canvas.style.height = Math.floor(H * zoom) + 'px';
    zoom = Math.floor(W * zoom) / W;
    scheduleRender();
    if (editorKey) positionEditor();
  }

  const docPoint = e => {
    const r = canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width * W, y: (e.clientY - r.top) / r.height * H };
  };
  const inArt = p => p.x >= ART.x && p.x <= ART.x + ART.w && p.y >= ART.y && p.y <= ART.y + ART.h;

  /* ---------------------------------------- hit testing, hover, editing */

  // Layers that open the text editor, with what the editor shows.
  const EDIT = {
    name: { field: 'name', label: 'Card name', max: 40 },
    hp: { field: 'hp', label: 'HP (number)', max: 5 },
    damage: { field: 'damage', label: 'Damage', max: 6 },
    attackName: { field: 'attackName', label: 'Attack name', max: 40 },
    attackText: { field: 'attackText', label: 'Attack description', max: 400, multi: true },
    abilityTag: { field: 'abilityTag', label: 'Ability tag', max: 20 },
    abilityName: { field: 'abilityName', label: 'Ability name', max: 40 },
    abilityText: { field: 'abilityText', label: 'Ability description', max: 500, multi: true },
    illustrator: { field: 'illustrator', label: 'Illustrator', max: 50 },
    copyright: { field: 'copyright', label: 'Copyright', max: 60 },
    setName: { field: 'setName', label: 'Set / number', max: 40 },
  };

  function hitTest(p) {
    for (const l of CR.LAYERS) {
      if (l.key === 'frame' || state.hidden[l.key]) continue;
      const b = bounds[l.key];
      if (!b) continue;
      const pad = l.key === 'picture' ? 0 : 6;
      if (p.x >= b.x - pad && p.x <= b.x + b.w + pad && p.y >= b.y - pad && p.y <= b.y + b.h + pad) return l.key;
    }
    return null;
  }

  function placeBox(box, b, pad) {
    box.hidden = false;
    box.style.left = Math.round((b.x - pad) * zoom) + 'px';
    box.style.top = Math.round((b.y - pad) * zoom) + 'px';
    box.style.width = Math.max(6, Math.round((b.w + pad * 2) * zoom)) + 'px';
    box.style.height = Math.max(6, Math.round((b.h + pad * 2) * zoom)) + 'px';
  }
  let hoverKey = null;
  function updateOverlays() {
    const hb = $('#hoverBox'), sb = $('#selBox');
    if (hoverKey && bounds[hoverKey] && hoverKey !== editorKey) placeBox(hb, bounds[hoverKey], hoverKey === 'picture' ? 0 : 5); else hb.hidden = true;
    if (editorKey && bounds[editorKey]) { placeBox(sb, bounds[editorKey], 5); positionEditor(); } else sb.hidden = true;
  }

  /* in-place editor */
  let editorKey = null;
  function openEditor(key) {
    const def = EDIT[key];
    if (!def) return;
    if (editorKey === key) { const f = $('#edHost').firstChild; if (f) f.focus(); return; }
    closeEditor();
    editorKey = key;
    const input = h(def.multi ? 'textarea' : 'input', Object.assign({ maxlength: def.max, spellcheck: def.multi ? 'true' : 'false' }, def.multi ? { rows: 4 } : { type: 'text' }));
    input.value = state[def.field];
    input.addEventListener('input', () => { state[def.field] = input.value; change('t:' + def.field); syncForm(); });
    input.addEventListener('keydown', e => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeEditor(); }
      else if (e.key === 'Enter' && (!def.multi || e.ctrlKey)) { e.preventDefault(); closeEditor(); }
    });
    $('#edLabel').textContent = def.label;
    $('#edHost').replaceChildren(input);
    $('#edHint').textContent = def.multi ? 'Esc or click away to finish · Ctrl+Enter also finishes' : 'Enter or click away to finish';
    $('#editor').hidden = false;
    $('#editor').addEventListener('focusout', onEditorFocusOut);
    positionEditor();
    updateOverlays();
    input.focus();
    if (def.multi) input.setSelectionRange(input.value.length, input.value.length); else input.select();
  }
  function onEditorFocusOut(e) {
    if (e.relatedTarget && $('#editor').contains(e.relatedTarget)) return;
    setTimeout(() => { if (editorKey && !$('#editor').contains(document.activeElement)) closeEditor(); }, 0);
  }
  function closeEditor() {
    if (!editorKey) return;
    editorKey = null;
    $('#editor').removeEventListener('focusout', onEditorFocusOut);
    $('#editor').hidden = true;
    $('#edHost').replaceChildren();
    $('#selBox').hidden = true;
  }
  function positionEditor() {
    const b = bounds[editorKey];
    const ed = $('#editor');
    if (!b || ed.hidden) return;
    const cw = canvas.clientWidth, chh = canvas.clientHeight;
    const ew = ed.offsetWidth, eh = ed.offsetHeight;
    let left = b.x * zoom;
    left = clamp(left, -Math.max(0, (stage.clientWidth - cw) / 2 - 12), cw - ew + Math.max(0, (stage.clientWidth - cw) / 2 - 12));
    let top = (b.y + b.h) * zoom + 14;
    if (top + eh > chh + 20) top = b.y * zoom - eh - 14;
    ed.style.left = Math.round(left) + 'px';
    ed.style.top = Math.round(Math.max(-10, top)) + 'px';
  }

  /* pointer: click text to edit, drag the picture to move it */
  let down = null;
  canvas.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    const p = docPoint(e), hit = hitTest(p);
    down = { x: e.clientX, y: e.clientY, hit, p, moved: false, cx: state.art.cx, cy: state.art.cy };
    if (hit === 'picture' && artImg) canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', e => {
    if (down && down.hit === 'picture' && artImg) {
      const dx = e.clientX - down.x, dy = e.clientY - down.y;
      if (!down.moved && Math.hypot(dx, dy) < 4) return;
      down.moved = true;
      canvas.classList.add('dragging');
      hoverKey = null;
      const r = CR.artRect(artImg, state.art);
      const r2 = CR.artRect(artImg, { ...state.art, cx: down.cx - dx / zoom / r.w, cy: down.cy - dy / zoom / r.h });
      state.art.cx = r2.cx; state.art.cy = r2.cy;
      scheduleRender();
      return;
    }
    if (down) return;
    const k = hitTest(docPoint(e));
    if (k !== hoverKey) { hoverKey = k; updateOverlays(); }
    canvas.classList.toggle('hover-text', !!EDIT[k]);
    canvas.classList.toggle('hover-art', k === 'picture' && !!artImg);
    canvas.classList.toggle('hover-pick', k === 'energy' || (k === 'picture' && !artImg));
  });
  canvas.addEventListener('pointerleave', () => { if (!down) { hoverKey = null; updateOverlays(); } });
  const endPointer = () => {
    if (!down) return;
    const d = down; down = null;
    canvas.classList.remove('dragging');
    if (d.moved) { change('art-pan' + Date.now()); return; }
    clickLayer(d.hit, d.p);
  };
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', () => { down = null; canvas.classList.remove('dragging'); });
  canvas.addEventListener('dblclick', e => {
    if (hitTest(docPoint(e)) === 'picture') $('#filePicker').click();
  });
  canvas.addEventListener('wheel', e => {
    const p = docPoint(e);
    if (artImg && inArt(p) && !state.hidden.picture) {
      e.preventDefault();
      setArtZoom((state.art.zoom || 1) * Math.exp(-e.deltaY * 0.0015), p);
    }
  }, { passive: false });

  function clickLayer(hit, p) {
    if (EDIT[hit]) { openEditor(hit); return; }
    closeEditor();
    if (hit === 'energy') {
      const i = Math.floor((p.x - CR.LAYOUT.energy.x) / CR.LAYOUT.energy.pitch);
      if (i >= 0 && i < state.energy.length) {
        selectedDot = i; renderDots();
        $('#dots').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
    } else if (hit === 'picture' && !artImg) {
      $('#filePicker').click();
    }
  }

  /* ------------------------------------------------------- sidebar form */

  function renderDots() {
    const row = $('#dots');
    row.replaceChildren();
    state.energy.forEach((c, i) => {
      const cv = h('canvas', { width: 38, height: 38 });
      cv.getContext('2d').drawImage(CR.energySprite(assets, c), 0, 0);
      row.append(h('button', {
        class: 'dot' + (i === selectedDot ? ' sel' : ''), title: 'Dot ' + (i + 1) + ' – click to change its colour',
        'aria-label': 'Dot ' + (i + 1) + ', ' + CR.ENERGY_COLORS[c].name,
        onclick: () => { selectedDot = selectedDot === i ? -1 : i; renderDots(); },
      }, cv));
    });
    if (state.energy.length < CR.MAX_ENERGY) {
      row.append(h('button', {
        class: 'dot add', title: 'Add a dot', 'aria-label': 'Add a dot', text: '+',
        onclick: () => { state.energy.push(state.energy.length ? state.energy[state.energy.length - 1] : 0); selectedDot = -1; change('dots'); renderDots(); },
      }));
    }
    const pop = $('#dotPop');
    const open = selectedDot >= 0 && selectedDot < state.energy.length;
    pop.hidden = !open;
    if (open) {
      const cur = state.energy[selectedDot];
      $('#dotSwatches').replaceChildren(...CR.ENERGY_COLORS.map((c, idx) => h('button', {
        class: 'swatch' + (idx === cur ? ' sel' : ''), title: c.name, 'aria-label': c.name,
        style: 'background:' + (c.css || c.color),
        onclick: () => { state.energy[selectedDot] = idx; change('dotcolor'); renderDots(); },
      })));
    }
  }
  $('#dotAll').addEventListener('click', () => {
    if (selectedDot < 0) return;
    const cur = state.energy[selectedDot];
    state.energy = state.energy.map(() => cur); change('dotcolor'); renderDots();
  });
  $('#dotRemove').addEventListener('click', () => {
    if (selectedDot < 0) return;
    state.energy.splice(selectedDot, 1); selectedDot = -1; change('dots'); renderDots();
  });

  const abilityOn = () => !CR.ABILITY_KEYS.every(k => state.hidden[k]);

  function syncForm() {
    $$('[data-field]').forEach(el => {
      if (el === document.activeElement) return;
      const v = state[el.dataset.field];
      if (el.value !== v) el.value = v;
    });
    $('#abilityOn').checked = abilityOn();
    $('#abilityFields').classList.toggle('off', !abilityOn());
    $('#justify').checked = state.justify;
    const z = state.art.zoom || 1, zi = $('#artZoom');
    zi.disabled = !artImg;
    zi.value = z;
    zi.style.setProperty('--p', ((z - 1) / 4 * 100) + '%');
    $('#artZoomOut').textContent = Math.round(z * 100) + '%';
    $('#btnResetArt').disabled = !artImg;
    $('#btnPicture').textContent = artImg ? 'Replace picture…' : 'Choose picture…';
    renderDots();
    if (assets) renderLayerPanel();
    // keep the in-place editor in step with the form
    if (editorKey) { const f = $('#edHost').firstChild, def = EDIT[editorKey]; if (f && def && f !== document.activeElement) f.value = state[def.field]; }
  }

  $$('[data-field]').forEach(el => el.addEventListener('input', () => {
    state[el.dataset.field] = el.value;
    change('t:' + el.dataset.field);
    if (editorKey && EDIT[editorKey].field === el.dataset.field) { const f = $('#edHost').firstChild; if (f) f.value = el.value; }
  }));
  $('#abilityOn').addEventListener('change', e => {
    CR.ABILITY_KEYS.forEach(k => { if (e.target.checked) delete state.hidden[k]; else state.hidden[k] = true; });
    if (!e.target.checked) closeEditor();
    change('ability' + Date.now());
    syncForm();
  });
  $('#justify').addEventListener('change', e => { state.justify = e.target.checked; change('justify'); });

  /* ------------------------------------------------------------- layers */

  // The PSD's colour layers, top to bottom. kind: 'locked' (eye only), 'color' (eye + colour), 'holo' (eye + opacity),
  // 'base' (colour only - the bottom layer can't be hidden).
  const LOOK_LAYERS = [
    { key: 'text', label: 'Text & dots', sub: 'all text, energy dots, ability badge', kind: 'locked' },
    { key: 'bars', label: 'Bars', sub: 'title bar, HP bubble, footer bar', kind: 'color', none: 'Follows background' },
    { key: 'frame', label: 'Frame + border', sub: 'outer border, picture frame', kind: 'color', none: 'Follows background' },
    { key: 'holo', label: 'Rainbow holo overlay', sub: 'background only (noise gradient)', kind: 'holo' },
    { key: 'bg', label: 'Background colour', sub: 'Layer 2 (cloud texture)', kind: 'base', none: 'Original' },
  ];
  let originals = null;
  const EYE = '<svg viewBox="0 0 24 24" class="ic"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>';
  const RESET = '<svg viewBox="0 0 24 24" class="ic"><path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/></svg>';

  // Effects of the rainbow holo layer (Layers panel > Rainbow holo overlay > Effects)
  let holoFxOpen = false;
  const BLEND_NAMES = { 'overlay': 'Overlay (PSD)', 'soft-light': 'Soft light', 'hard-light': 'Hard light', 'screen': 'Screen', 'multiply': 'Multiply', 'color-dodge': 'Color dodge', 'linear-light': 'Linear light' };
  function holoFxPanel(disabled) {
    const fx = state.look.fx;
    const setFx = (prop, v, key) => { fx[prop] = v; change('look:fx:' + (key || prop)); };
    const slider = (label, prop, min, max, step, fmt, toVal, fromVal, rest) => {
      const cur = fromVal(fx[prop]);
      const out = h('output', { text: fmt(cur) });
      const inp = h('input', { type: 'range', min, max, step, value: cur, disabled, 'aria-label': 'Holo ' + label });
      const paint = () => inp.style.setProperty('--p', ((inp.value - min) / (max - min) * 100) + '%');
      paint();
      inp.addEventListener('input', () => { out.textContent = fmt(+inp.value); paint(); setFx(prop, toVal(+inp.value)); });
      inp.addEventListener('dblclick', () => { setFx(prop, rest, prop + Date.now()); renderLayerPanel(); });
      inp.title = 'Double-click to reset';
      return h('label', { class: 'fxrow' }, h('span', { text: label }), h('div', { class: 'range' }, inp, out));
    };
    const pct = v => v + '%', id = v => v, sgn = v => (v > 0 ? '+' : '') + v;
    const mode = h('select', { 'aria-label': 'Holo blend mode', disabled, onchange: e => { setFx('mode', e.target.value, 'mode' + Date.now()); } },
      ...CR.HOLO_MODES.map(m => { const o = h('option', { value: m, text: BLEND_NAMES[m] }); if (m === fx.mode) o.selected = true; return o; }));
    const patBtn = (v, label) => h('button', {
      class: 'seg' + (fx.pattern === v ? ' sel' : ''), text: label, disabled, 'aria-pressed': fx.pattern === v ? 'true' : 'false',
      onclick: () => { if (fx.pattern !== v) { setFx('pattern', v, 'pattern' + Date.now()); renderLayerPanel(); } },
    });
    const parts = [
      h('label', { class: 'fxrow' }, h('span', { text: 'Blend mode' }), mode),
      slider('Hue', 'hue', -180, 180, 1, v => sgn(v) + '°', id, id, 0),
      slider('Colourfulness', 'sat', 0, 300, 1, pct, v => v / 100, v => Math.round(v * 100), 1),
      slider('Brightness', 'bri', -50, 50, 1, sgn, v => v / 100, v => Math.round(v * 100), 0),
      slider('Contrast', 'con', 0, 300, 1, pct, v => v / 100, v => Math.round(v * 100), 1),
      h('div', { class: 'fxrow' }, h('span', { text: 'Pattern' }), h('div', { class: 'segs' }, patBtn('original', 'PSD original'), patBtn('generated', 'New rainbow'))),
    ];
    if (fx.pattern === 'generated') {
      parts.push(
        slider('Angle', 'angle', 0, 180, 1, v => v + '°', id, id, 125),
        // stored as how many times the rainbow repeats across the card; the slider shows stripe size (bigger = fewer repeats)
        slider('Stripe size', 'scale', 20, 500, 1, v => (v / 100).toFixed(1) + '×', v => 100 / v, v => Math.round(100 / v), 1),
        slider('Roughness', 'rough', 0, 100, 1, pct, v => v / 100, v => Math.round(v * 100), 0.5),
        h('div', { class: 'fxrow' }, h('span'), h('button', {
          class: 'small', text: 'Shuffle colours', disabled, title: 'New random rainbow colours',
          onclick: () => { setFx('seed', 1 + Math.floor(Math.random() * 2147483646), 'seed' + Date.now()); },
        })));
    }
    parts.push(h('div', { class: 'fxrow' }, h('span'), h('button', {
      class: 'small', text: 'Reset effects', disabled: disabled || CR.isDefaultLook({ ...CR.defaultLook(), fx }),
      onclick: () => { state.look.fx = CR.defaultHoloFx(); change('look:fx-reset' + Date.now()); renderLayerPanel(); },
    })));
    return h('div', { class: 'fxpanel' + (disabled ? ' is-off' : '') }, ...parts);
  }

  function renderLayerPanel() {
    if (!originals) originals = CR.originalColors(assets);
    const look = state.look;
    const rows = LOOK_LAYERS.map(L => {
      const isOff = !!look.off[L.key];
      const eye = L.kind === 'base' ? h('span', { class: 'eye none' }) : h('button', {
        class: 'eye' + (isOff ? ' off' : ''), title: isOff ? 'Show layer' : 'Hide layer',
        'aria-label': (isOff ? 'Show ' : 'Hide ') + L.label, 'aria-pressed': isOff ? 'false' : 'true',
        onclick: () => { look.off[L.key] = !isOff; if (L.key === 'text') closeEditor(); change('look-eye' + Date.now()); renderLayerPanel(); },
      });
      if (L.kind !== 'base') eye.innerHTML = EYE;
      let ctl = null;
      if (L.kind === 'color' || L.kind === 'base') {
        const val = look[L.key];
        const inp = h('input', { type: 'color', value: val || originals[L.key], title: 'Pick a colour', 'aria-label': L.label + ' colour', disabled: isOff });
        // hex code field: type #rrggbb (or rrggbb / #rgb); empty = back to the original / following the background
        const hex = h('input', {
          type: 'text', class: 'hex', value: val || '', maxlength: 7, spellcheck: 'false', disabled: isOff,
          placeholder: L.kind === 'base' ? originals[L.key] : 'Follows bg', 'aria-label': L.label + ' hex colour code',
          title: 'Type a hex colour code, e.g. #1e6bff. Leave empty for ' + L.none.toLowerCase() + '.',
        });
        const reset = h('button', {
          class: 'icon', title: L.kind === 'base' ? 'Back to the colour in the PSD' : 'Follow the background again', 'aria-label': 'Reset ' + L.label + ' colour',
          onclick: () => { look[L.key] = null; change('look-reset' + Date.now()); renderLayerPanel(); },
        });
        reset.innerHTML = RESET;
        reset.hidden = !val;
        const parseHex = v => {
          let x = v.trim().replace(/^#/, '').toLowerCase();
          if (/^[0-9a-f]{3}$/.test(x)) x = x.replace(/./g, c => c + c);
          return /^[0-9a-f]{6}$/.test(x) ? '#' + x : null;
        };
        inp.addEventListener('input', () => { look[L.key] = inp.value.toLowerCase(); hex.value = look[L.key]; hex.classList.remove('bad'); reset.hidden = false; change('look:' + L.key); });
        inp.addEventListener('change', () => renderLayerPanel());
        hex.addEventListener('input', () => {
          const c = parseHex(hex.value);
          hex.classList.toggle('bad', !!hex.value.trim() && !c);
          if (c && c !== look[L.key]) { look[L.key] = c; inp.value = c; reset.hidden = false; change('look:' + L.key); }
        });
        const commitHex = () => {
          if (!hex.value.trim()) { if (look[L.key]) { look[L.key] = null; change('look-reset' + Date.now()); } renderLayerPanel(); return; }
          if (!parseHex(hex.value)) { hex.value = look[L.key] || ''; hex.classList.remove('bad'); return; }
          hex.value = look[L.key];
        };
        hex.addEventListener('blur', commitHex);
        hex.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); hex.blur(); } else if (e.key === 'Escape') { hex.value = look[L.key] || ''; hex.blur(); } });
        ctl = h('div', { class: 'lctl' }, inp, hex, reset);
      } else if (L.kind === 'holo') {
        const v = Math.round(look.holo * 100);
        const out = h('output', { text: v + '%' });
        const inp = h('input', { type: 'range', min: 0, max: 100, step: 1, value: v, 'aria-label': 'Holo overlay opacity', disabled: isOff });
        const paint = () => inp.style.setProperty('--p', inp.value + '%');
        paint();
        inp.addEventListener('input', () => { look.holo = +inp.value / 100; out.textContent = inp.value + '%'; paint(); change('look:holo'); });
        inp.addEventListener('dblclick', () => { look.holo = 1; change('look:holo'); renderLayerPanel(); });
        ctl = h('div', { class: 'lctl range' }, inp, out);
      } else {
        ctl = h('div', { class: 'lctl' }, h('span', { class: 'cval', text: 'locked' }));
      }
      const name = h('div', { class: 'lname' }, h('b', { text: L.label }), h('small', { text: L.sub }));
      if (L.kind === 'holo') {
        const btn = h('button', {
          class: 'fxbtn' + (holoFxOpen ? ' open' : '') + (CR.isDefaultLook({ ...CR.defaultLook(), fx: look.fx }) ? '' : ' changed'),
          title: 'Holo effects: blend mode, colours, pattern', 'aria-expanded': holoFxOpen ? 'true' : 'false', text: 'Effects',
          onclick: () => { holoFxOpen = !holoFxOpen; renderLayerPanel(); },
        });
        name.append(btn);
      }
      const row = h('div', { class: 'lrow' + (isOff ? ' is-off' : '') }, eye, name, ctl);
      return L.kind === 'holo' && holoFxOpen ? [row, holoFxPanel(isOff)] : row;
    }).flat();
    $('#layerPanel').replaceChildren(...rows);
    $('#btnLayersReset').disabled = CR.isDefaultLook(look) && !look.off.text;
  }
  $('#btnLayersReset').addEventListener('click', () => {
    state.look = CR.defaultLook(); change('look-reset' + Date.now()); renderLayerPanel();
  });

  /* ----------------------------------------------------------- picture */

  function setArtZoom(z, anchor) {
    if (!artImg) return;
    z = clamp(z, 1, 5);
    if (anchor) {                       // anchor = card point that stays under the cursor
      const r0 = CR.artRect(artImg, state.art);
      const u = (anchor.x - r0.x) / r0.w, v = (anchor.y - r0.y) / r0.h;
      const r1 = CR.artRect(artImg, { ...state.art, zoom: z });
      state.art.cx = u + (ART.x + ART.w / 2 - anchor.x) / r1.w;
      state.art.cy = v + (ART.y + ART.h / 2 - anchor.y) / r1.h;
    }
    state.art.zoom = z;
    const r = CR.artRect(artImg, state.art);
    state.art.cx = r.cx; state.art.cy = r.cy;
    syncForm();
    change('art-zoom');
  }
  function resetPicture() {
    if (!artImg) return;
    state.art.cx = 0.5; state.art.cy = 0.5; state.art.zoom = 1;
    syncForm(); change('art-reset');
  }
  $('#artZoom').addEventListener('input', e => setArtZoom(+e.target.value));
  $('#artZoom').addEventListener('dblclick', resetPicture);
  $('#btnResetArt').addEventListener('click', resetPicture);
  $('#btnPicture').addEventListener('click', () => $('#filePicker').click());

  function fileToDataUrl(blob) {
    return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
  }
  // Shrinks very large pictures (a card never needs more than ~2400 px) and keeps transparency when there is some.
  async function fileToArt(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = await loadArt(url);
      const max = 2400, k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      if (k === 1 && /^image\/(jpeg|png)$/.test(file.type) && file.size < 6 * 1024 * 1024) return await fileToDataUrl(file);
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      const g = c.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(img, 0, 0, c.width, c.height);
      let alpha = false;
      if (file.type !== 'image/jpeg') {
        const d = g.getImageData(0, 0, c.width, c.height).data;
        for (let i = 3; i < d.length; i += 4 * 37) if (d[i] < 250) { alpha = true; break; }
      }
      return alpha ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.93);
    } finally { URL.revokeObjectURL(url); }
  }
  async function placePicture(file) {
    if (!file || !/^image\//.test(file.type)) { toast('That file is not a picture.', '', null, true); return; }
    try {
      state.art = { src: await fileToArt(file), cx: 0.5, cy: 0.5, zoom: 1 };
      artKey = undefined;
      delete state.hidden.picture;
      change('art-place');
    } catch (e) { toast('Could not open that picture.', e.message, null, true); }
  }
  $('#filePicker').addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; if (f) placePicture(f); });

  // drop / paste a picture
  let dropDepth = 0;
  const hasFiles = e => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');
  window.addEventListener('dragenter', e => { if (hasFiles(e)) { dropDepth++; stage.classList.add('drop'); } });
  window.addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
  window.addEventListener('dragleave', e => { if (hasFiles(e) && --dropDepth <= 0) { dropDepth = 0; stage.classList.remove('drop'); } });
  window.addEventListener('drop', e => {
    if (!hasFiles(e)) return;
    e.preventDefault(); dropDepth = 0; stage.classList.remove('drop');
    const f = Array.from(e.dataTransfer.files).find(x => /^image\//.test(x.type));
    if (f) placePicture(f); else toast('Drop an image file (PNG, JPG, WebP…).', '', null, true);
  });
  window.addEventListener('paste', e => {
    const item = Array.from((e.clipboardData && e.clipboardData.items) || []).find(i => i.type.startsWith('image/'));
    if (item && !/^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)) { e.preventDefault(); placePicture(item.getAsFile()); }
  });

  /* ------------------------------------------------------ top bar state */

  function updateChrome() {
    const name = projectName();
    const pn = $('#projName');
    if (document.activeElement !== pn) pn.value = doc.nameAuto ? state.name : doc.name;
    pn.placeholder = 'Project name';
    document.title = name + (doc.dirty ? ' *' : '') + ' — Card Designer';
    const chip = $('#saveState');
    chip.className = 'chip ' + (doc.dirty ? 'dirty' : doc.file ? 'saved' : '');
    chip.textContent = doc.dirty ? 'Unsaved changes' : doc.file ? 'Saved' : 'Not saved yet';
    $('#btnUndo').disabled = hist.i <= 0;
    $('#btnRedo').disabled = hist.i >= hist.list.length - 1;
  }
  $('#projName').addEventListener('input', e => {
    const v = e.target.value;
    if (v.trim()) { doc.name = v; doc.nameAuto = false; } else { doc.name = ''; doc.nameAuto = true; }
    updateChrome();
  });
  $('#projName').addEventListener('keydown', e => { if (e.key === 'Enter') e.target.blur(); });
  $('#projName').addEventListener('blur', updateChrome);

  /* ------------------------------------------------------------ dialogs */

  function openDialog(d) { if (!d.open) d.showModal(); }
  function ask(title, message, buttons) {
    return new Promise(resolve => {
      const d = $('#askDlg');
      $('#askTitle').textContent = title;
      $('#askMsg').textContent = message;
      let done = false;
      const finish = v => { if (done) return; done = true; d.close(); resolve(v); };
      $('#askButtons').replaceChildren(...buttons.map(b => h('button', {
        class: b.primary ? 'primary' : '', text: b.label, onclick: () => finish(b.value),
      })));
      d.oncancel = e => { e.preventDefault(); finish('cancel'); };
      openDialog(d);
      const pb = $('#askButtons .primary') || $('#askButtons button:last-child');
      if (pb) pb.focus();
    });
  }
  function toast(msg, sub, action, isError) {
    const box = $('#toasts');
    const t = h('div', { class: 'toast' + (isError ? ' err' : ''), role: 'status' },
      h('div', { class: 'msg' }, msg, sub ? h('small', { text: sub }) : null),
      action ? h('button', { class: 'small', text: action.label, onclick: () => { action.run(); t.remove(); } }) : null);
    box.append(t);
    while (box.children.length > 3) box.firstChild.remove();
    setTimeout(() => t.remove(), isError ? 9000 : 6500);
  }

  /* ----------------------------------------------------------- projects */

  function serialize(name) {
    const th = document.createElement('canvas');
    th.width = 238; th.height = 333;
    const g = th.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(renderOffscreen(true), 0, 0, 238, 333);
    return JSON.stringify({
      format: 'card-designer', version: 2, name, savedAt: new Date().toISOString(),
      thumb: th.toDataURL('image/jpeg', 0.82), card: state,
    });
  }

  async function doSave(name, mode) {
    const json = serialize(name);
    let res = await store.save(name, json, { replaceFile: doc.file, mode });
    if (res && res.conflict) {
      const choice = await ask('Replace existing project?', '“' + name + '” already exists in your Projects folder.',
        [{ label: 'Cancel', value: 'cancel' }, { label: 'Keep both', value: 'copy' }, { label: 'Replace', value: 'overwrite', primary: true }]);
      if (choice === 'cancel') return null;
      res = await store.save(name, json, { replaceFile: doc.file, mode: choice });
    }
    doc.file = res.file; doc.name = stem(res.file); doc.nameAuto = false; doc.dirty = false;
    clearDraft();
    updateChrome();
    return res;
  }
  async function cmdSave() {
    try {
      const res = await doSave(projectName(), 'normal');
      if (res) toast('Saved “' + doc.name + '”', res.path, store.desktop ? { label: 'Show in folder', run: () => store.reveal(res.path) } : null);
    } catch (e) { toast('Could not save the project.', e.message, null, true); }
  }

  async function doExport(name) {
    const blob = await new Promise(r => renderOffscreen(true).toBlob(r, 'image/png'));
    const bytes = new Uint8Array(await blob.arrayBuffer());
    return store.exportPng(name, bytes);
  }
  async function cmdExport() {
    closeEditor();
    try {
      const p = await doExport(projectName());
      toast('Exported ' + W + ' × ' + H + ' px PNG', p, store.desktop ? { label: 'Show in folder', run: () => store.reveal(p) } : null);
    } catch (e) { toast('Export failed.', e.message, null, true); }
  }

  async function confirmDiscard() {
    if (!doc.dirty) return true;
    const c = await ask('Save changes?', 'You have unsaved changes to “' + projectName() + '”.',
      [{ label: 'Cancel', value: 'cancel' }, { label: 'Don’t save', value: 'no' }, { label: 'Save', value: 'yes', primary: true }]);
    if (c === 'cancel') return false;
    if (c === 'yes') { await cmdSave(); return !doc.dirty; }
    return true;
  }

  function loadState(card, meta) {
    closeEditor();
    state = normalize(card);
    doc.name = meta.name || ''; doc.nameAuto = !meta.name; doc.file = meta.file || null; doc.dirty = !!meta.dirty;
    artKey = undefined; artImg = null;
    selectedDot = -1;
    resetHistory();
    ensureArt();
    syncForm(); updateChrome(); scheduleRender();
  }

  async function cmdNew() {
    if (!(await confirmDiscard())) return;
    const d = CR.defaults();
    d.illustrator = state.illustrator; d.copyright = state.copyright; d.setName = state.setName;   // keep footer details
    loadState(d, { name: '', file: null, dirty: false });
    clearDraft();
    openEditor('name');
  }

  async function openProjectFile(file) {
    if (!(await confirmDiscard())) return false;
    try {
      const p = JSON.parse(await store.load(file));
      loadState(p.card, { name: stem(file), file, dirty: false });
      clearDraft();
      return true;
    } catch (e) { toast('Could not open “' + stem(file) + '”.', e.message, null, true); return false; }
  }

  async function cmdOpen() {
    closeEditor();
    $('#projectsPath').textContent = paths.projects;
    await refreshProjectGrid();
    openDialog($('#projectsDlg'));
  }
  async function refreshProjectGrid() {
    const list = await store.list();
    $('#projectsEmpty').hidden = list.length > 0;
    $('#projectGrid').replaceChildren(...list.map(p => h('div', { class: 'proj-card' },
      h('button', {
        class: 'open', title: 'Open ' + p.name,
        onclick: async () => { if (await openProjectFile(p.file)) $('#projectsDlg').close(); },
      }, p.thumb ? h('img', { src: p.thumb, alt: '' }) : null),
      h('div', { class: 'meta' }, h('b', { text: p.name }),
        h('span', { text: p.savedAt ? new Date(p.savedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '' })),
      h('button', {
        class: 'del', title: 'Move to Recycle Bin', 'aria-label': 'Delete ' + p.name,
        onclick: async () => {
          const c = await ask('Delete project?', '“' + p.name + '” will be moved to the Recycle Bin.',
            [{ label: 'Cancel', value: 'cancel' }, { label: 'Delete', value: 'yes', primary: true }]);
          if (c !== 'yes') return;
          await store.remove(p.file);
          if (doc.file === p.file) { doc.file = null; updateChrome(); }
          refreshProjectGrid();
        },
      }, icon('i-trash'))
    )));
  }
  $('#dlgClose').addEventListener('click', () => $('#projectsDlg').close());
  $('#dlgOpenFolder').addEventListener('click', () => store.openFolder('projects'));
  $('#btnOpenProjects').addEventListener('click', () => store.openFolder('projects'));
  $('#btnOpenExports').addEventListener('click', () => store.openFolder('exports'));

  $('#btnNew').addEventListener('click', cmdNew);
  $('#btnProjects').addEventListener('click', cmdOpen);
  $('#btnSave').addEventListener('click', cmdSave);
  $('#btnExport').addEventListener('click', cmdExport);
  $('#btnUndo').addEventListener('click', undo);
  $('#btnRedo').addEventListener('click', redo);

  /* ---- draft: the last unsaved state comes back on the next start */
  let draftTimer = 0;
  function scheduleDraft() {
    clearTimeout(draftTimer);
    draftTimer = setTimeout(() => {
      try { localStorage.setItem('cd.draft.v3', JSON.stringify({ doc, card: state })); } catch (e) { /* too big or blocked: ignore */ }
    }, 700);
  }
  function clearDraft() { clearTimeout(draftTimer); try { localStorage.removeItem('cd.draft.v3'); } catch (e) { /* ignore */ } }

  /* ----------------------------------------------------------- sample */

  async function sampleState() {
    const blob = await (await fetch('assets/sample-art.jpg')).blob();
    return normalize({
      name: 'Bald Ben', hp: '300', energy: [0, 0, 0, 0, 0],
      attackName: 'Shining 4 Head', damage: '90',
      attackText: 'Roll a d20. If 10+ the enemy will be blinded for 1 round',
      abilityTag: 'Support', abilityName: 'Blinding Lights',
      abilityText: 'When on the bench, Bald Ben will increase your active Troops damage by 25%',
      illustrator: 'Illus. Ben Kristian', copyright: '© 2026 Triple Crown Games', setName: 'Tangen Originals 1',
      art: { src: await fileToDataUrl(blob), cx: 0.506, cy: 0.5808, zoom: 1.0403 },
    });
  }

  /* ---------------------------------------------------------- keyboard */

  document.addEventListener('keydown', e => {
    const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    if (e.key === 'Escape' && editorKey) { closeEditor(); return; }
    if (!mod || e.altKey) return;
    const cmd = ({ n: cmdNew, o: cmdOpen, s: cmdSave, e: cmdExport, z: e.shiftKey ? redo : undo, y: redo })[k];
    if (cmd) { e.preventDefault(); cmd(); }
  });

  /* -------------------------------------------------------------- init */

  new ResizeObserver(() => { if (assets) fit(); }).observe(stage);

  async function selfTest() {
    const r = { ok: false, steps: [] };
    try {
      const s = await sampleState();
      s.look = cleanLook(store.selfTestLook || { bg: '#2a6cff', frame: '#e0b030', holo: 0.8 });   // exercise the colour layers
      loadState(s, { name: '', file: null, dirty: false });
      await new Promise(res => setTimeout(res, 500));
      const saved = await doSave('SelfTest Card', 'overwrite');
      r.steps.push('saved ' + saved.path);
      r.steps.push('exported ' + await doExport('SelfTest Card'));
      r.projects = (await store.list()).map(p => p.file);
      const back = JSON.parse(await store.load(saved.file));
      r.steps.push('reloaded ' + back.name + ' energy=' + back.card.energy.length + ' hasArt=' + !!back.card.art.src);
      r.paths = paths;
      r.ok = true;
    } catch (e) { r.error = String(e && e.stack || e); }
    store.reportSelfTest(r);
  }

  async function init() {
    paths = await store.paths();
    if (store.wco) document.body.classList.add('wco');
    assets = await CR.loadAssets('assets/');
    syncForm(); updateChrome();
    document.fonts.ready.then(scheduleRender);
    fit();

    if (store.selfTest) { await selfTest(); return; }

    // first run: put the sample card in the Projects folder
    let seeded = false;
    try { seeded = !!localStorage.getItem('cd.seeded.v3'); } catch (e) { /* ignore */ }
    if (!seeded) {
      try {
        if (!(await store.list()).length) {
          loadState(await sampleState(), { name: '', file: null, dirty: false });
          await doSave('Bald Ben', 'overwrite');
        }
        localStorage.setItem('cd.seeded.v3', '1');
      } catch (e) { /* sample is optional */ }
    }

    let opened = false;
    const pending = await store.pendingOpen();
    if (pending) {
      try { const p = JSON.parse(pending.json); loadState(p.card, { name: pending.file ? stem(pending.file) : '', file: pending.file || null, dirty: !pending.file }); opened = true; } catch (e) { toast('Could not open that file.', '', null, true); }
    }
    if (!opened) {
      let draft = null;
      try { draft = JSON.parse(localStorage.getItem('cd.draft.v3') || 'null'); } catch (e) { /* ignore */ }
      if (draft && draft.card) {
        const d = draft.doc || {};
        loadState(draft.card, { name: d.nameAuto ? '' : d.name, file: d.file, dirty: !!d.dirty });
        opened = true;
      }
    }
    if (!opened) {
      const list = await store.list();
      const bald = list.find(p => p.name === 'Bald Ben');
      if (list.length) await openProjectFile((bald || list[0]).file);
      else loadState(CR.defaults(), { name: '', file: null, dirty: false });
    }
    store.onOpenFile(async data => {
      if (!(await confirmDiscard())) return;
      try { const p = JSON.parse(data.json); loadState(p.card, { name: data.file ? stem(data.file) : '', file: data.file || null, dirty: !data.file }); } catch (e) { toast('Could not open that file.', '', null, true); }
    });
    fit();
  }

  init().catch(err => { console.error(err); toast('The app could not start.', String(err && err.message || err), null, true); });
  window.addEventListener('error', e => console.error(e.error || e.message));
})();
