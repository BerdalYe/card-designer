/*
 * card.js - draws a card. Used for the live preview, project thumbnails and the PNG export,
 * so all three are always identical.
 *
 * The frame, holo background and badge artwork come straight from the designer's PSD
 * (assets/base.png etc.); everything that is editable is drawn on top with the same
 * positions, sizes, tracking and drop shadows the PSD uses.
 */
(function (global) {
  'use strict';

  const W = 952, H = 1332;
  const ART = { x: 78, y: 138, w: 795, h: 509 };           // the picture window

  // "Azo Sans" is what the PSD uses; it is picked up automatically when installed on the PC.
  const FONT = '"Azo Sans", "Card Font", "Segoe UI", system-ui, sans-serif';
  const TRACK = -0.04;                                     // letter spacing, in em

  const MAX_ENERGY = 10;
  const ENERGY_COLORS = [
    { name: 'Silver', color: null, css: 'linear-gradient(135deg,#fff,#b9b9b9)' },
    { name: 'Red', color: '#ff6a5e' },
    { name: 'Orange', color: '#ffa13d' },
    { name: 'Yellow', color: '#ffe44d' },
    { name: 'Green', color: '#62d86b' },
    { name: 'Blue', color: '#4aa8ff' },
    { name: 'Purple', color: '#b36bff' },
    { name: 'Pink', color: '#ff7fc4' },
  ];

  // The layers of a card, top of the stack first (the order shown in the Layers panel).
  const LAYERS = [
    { key: 'setName', label: 'Set / Number', kind: 'text' },
    { key: 'copyright', label: 'Copyright', kind: 'text' },
    { key: 'illustrator', label: 'Illustrator', kind: 'text' },
    { key: 'abilityText', label: 'Ability Description', kind: 'para' },
    { key: 'abilityName', label: 'Ability Name', kind: 'text' },
    { key: 'abilityBadge', label: 'Ability Badge', kind: 'badge' },
    { key: 'abilityTag', label: 'Ability Tag', kind: 'text' },
    { key: 'attackText', label: 'Attack Description', kind: 'para' },
    { key: 'damage', label: 'Damage', kind: 'text' },
    { key: 'attackName', label: 'Attack Name', kind: 'text' },
    { key: 'energy', label: 'Energy Dots', kind: 'dots' },
    { key: 'hp', label: 'HP', kind: 'text' },
    { key: 'name', label: 'Card Name', kind: 'text' },
    { key: 'picture', label: 'Picture', kind: 'picture' },
    { key: 'frame', label: 'Card Frame', kind: 'frame', locked: true },
  ];
  const ABILITY_KEYS = ['abilityText', 'abilityName', 'abilityBadge', 'abilityTag'];

  // Photoshop drop shadows (opacity, size px); light angle 117deg => offset right/down
  const sh = (op, dist, size) => ({
    op, size,
    dx: -Math.cos(117 * Math.PI / 180) * dist,
    dy: Math.sin(117 * Math.PI / 180) * dist,
  });
  const SHADOW_SOFT = [sh(0.48, 4, 7)];                    // title, HP
  const SHADOW_DEEP = [sh(0.48, 4, 7), sh(0.85, 4, 35)];   // attack / ability text, dots, badge
  const SHADOW_FOOT = [sh(0.78, 2, 5)];                    // footer
  const BLUR_PER_SIZE = 0.8;                               // canvas shadowBlur = 2 * sigma, sigma = 0.4 * size

  const LAYOUT = {
    title: { x: 184.5, y: 85.7, size: 43, weight: 700, maxW: 505 },
    hp: { cx: 829, y: 90.4, labelSize: 32, numSize: 56, maxW: 150 },
    energy: { x: 55, y: 768, pitch: 45, size: 38 },
    attackName: { x: 293, y: 800.7, size: 43, weight: 700, gap: 13, rightGap: 22 },   // x = where the PSD puts it (after 5 dots)
    damage: { xr: 899.5, y: 804.7, size: 43, weight: 700 },
    attackText: { x: 57.85, w: 836.15, y0: 865, size: 32, weight: 500, bottomWithAbility: 925, bottomNoAbility: 1236 },
    abTag: { x: 58.9, y: 954.3, size: 20.9, weight: 500 },
    abBadge: { x: 52, y: 965 },
    abName: { x: 294.5, y: 1001.7, size: 43, weight: 700, maxW: 590 },
    abText: { x: 57.85, w: 836.15, y0: 1070.5, size: 32, weight: 500, bottom: 1238 },
    foot: { y: 1287.8, size: 18.7, weight: 500, left: 46, center: 476, right: 908, maxW: 280 },
  };

  const defaults = () => ({
    name: 'New Card',
    hp: '100',
    energy: [0, 0],
    attackName: 'Attack',
    damage: '30',
    attackText: 'Describe what the attack does.',
    abilityTag: 'Support',
    abilityName: 'Ability Name',
    abilityText: 'Describe what the ability does.',
    illustrator: '',
    copyright: '',
    setName: '',
    justify: true,
    hidden: {},            // layer key -> true when its eye is switched off
    scale: {},             // layer key -> text size multiplier (default 1)
    art: { src: null, cx: 0.5, cy: 0.5, zoom: 1 },
    look: defaultLook(),   // the PSD colour layers (Layers panel)
  });

  // Colours are '#rrggbb' or null. null background = the PSD's own colour; null bars / frame = follow the background.
  function defaultLook() {
    return {
      bg: null, frame: null, bars: null, holo: 1, fx: defaultHoloFx(),
      off: { text: false, bars: false, frame: false, holo: false },
    };
  }
  // Effects of the rainbow holo layer. pattern 'original' = the PSD's noise gradient, 'generated' = a new rainbow
  // (angle in degrees, scale = how many times it repeats across the card, rough 0..1 = smooth bands .. thin streaks).
  function defaultHoloFx() {
    return { mode: 'overlay', hue: 0, sat: 1, bri: 0, con: 1, pattern: 'original', angle: 125, scale: 1, rough: 0.5, seed: 1 };
  }
  const HOLO_MODES = ['overlay', 'soft-light', 'hard-light', 'screen', 'multiply', 'color-dodge', 'linear-light'];
  function isDefaultFx(f) {
    return !f || (f.mode === 'overlay' && !f.hue && f.sat === 1 && !f.bri && f.con === 1 && f.pattern === 'original');
  }
  function isDefaultLook(k) {
    return !k || (!k.bg && !k.frame && !k.bars && k.holo === 1 && isDefaultFx(k.fx) && !k.off.bars && !k.off.frame && !k.off.holo);
  }

  /* ---------------------------------------------------------------- assets */

  const imageCache = new Map();
  function loadImage(src) {
    if (!imageCache.has(src)) {
      imageCache.set(src, new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('Could not load ' + src.slice(0, 80)));
        img.src = src;
      }));
    }
    return imageCache.get(src);
  }

  async function loadAssets(baseUrl) {
    const [base, energy, ability, layer2, masks, hide, nbody] = await Promise.all([
      loadImage(baseUrl + 'base.png'),
      loadImage(baseUrl + 'energy.png'),
      loadImage(baseUrl + 'ability.png'),
      loadImage(baseUrl + 'layers/layer2.png'),
      loadImage(baseUrl + 'layers/masks.png'),
      loadImage(baseUrl + 'layers/hide.png'),
      loadImage(baseUrl + 'layers/nbody.png'),
    ]);
    await Promise.all([
      '700 40px "Card Font"', '800 40px "Card Font"', '500 30px "Card Font"', 'italic 500 20px "Card Font"',
    ].map(f => document.fonts.load(f, 'Aa0'))).catch(() => { });
    return {
      base, energy, ability, vignette: makeVignette(), tinted: new Map(),
      layerImages: { layer2, masks, hide, nbody }, layers: null, composed: new Map(),
    };
  }

  /* ---------------------------------------------------------- colour layers */

  // The PSD builds the card colour from layers: Layer 2 (cloud texture = background colour) under a noise gradient
  // in Overlay 70 % (rainbow holo), then shape layers on top: bars (title / HP / footer) and frame (border + picture
  // frame). The card is rebuilt here from those layers with the same blend maths (see tools/build_layers.py), so each
  // can be recoloured or hidden. With nothing changed the result is the original artwork, pixel for pixel.
  const A_HOLO = 0.70;
  const lum = (r, g, b) => 0.3 * r + 0.59 * g + 0.11 * b;

  function pixels(img) {
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0, W, H);
    return g.getImageData(0, 0, W, H).data;
  }

  // One-time preparation: per-pixel holo layer derived from the finished card and Layer 2.
  function prepareLayers(assets) {
    if (assets.layers) return assets.layers;
    const I = assets.layerImages;
    const F = pixels(assets.base), L2 = pixels(I.layer2), M = pixels(I.masks), Hd = pixels(I.hide), NB = pixels(I.nbody);
    const n = W * H;
    const N = new Float32Array(n * 3), R = new Float32Array(n * 3);
    let l2Lum = 0, barsLum = 0, barsW = 0, frameLum = 0, frameW = 0;
    for (let i = 0; i < n; i++) {
      const p = i * 4;
      for (let c = 0; c < 3; c++) {
        const f = F[p + c] / 255, l = L2[p + c] / 255;
        const o = (f - (1 - A_HOLO) * l) / A_HOLO;
        let v = l <= 0.5 ? o / Math.max(2 * l, 1e-6) : 1 - (1 - o) / Math.max(2 * (1 - l), 1e-6);
        v = v < 0 ? 0 : v > 1 ? 1 : v;
        N[i * 3 + c] = v;
        const ov = l <= 0.5 ? 2 * l * v : 1 - 2 * (1 - l) * (1 - v);
        R[i * 3 + c] = f - ((1 - A_HOLO) * l + A_HOLO * ov);     // what the model can't express (tiny, kept exact)
      }
      const fl = lum(F[p], F[p + 1], F[p + 2]) / 255;
      l2Lum += lum(L2[p], L2[p + 1], L2[p + 2]) / 255;
      const mb = M[p] / 255, mf = M[p + 1] / 255;
      barsLum += fl * mb; barsW += mb;
      frameLum += fl * mf; frameW += mf;
    }
    assets.layers = {
      F, L2, M, Hd, NB, N, R,
      l2Lum: l2Lum / n, barsLum: barsLum / Math.max(barsW, 1), frameLum: frameLum / Math.max(frameW, 1),
    };
    return assets.layers;
  }

  const hexRgb = h => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];

  // Photoshop "Color" blend: hue + saturation of `col`, luminance of the pixel (times k), written into out[0..2].
  function colorize(r, g, b, col, k, out) {
    let L = lum(r, g, b) * k;
    L = L < 0 ? 0 : L > 1 ? 1 : L;
    const d = L - lum(col[0], col[1], col[2]);
    let x = col[0] + d, y = col[1] + d, z = col[2] + d;
    const l2 = lum(x, y, z), mn = Math.min(x, y, z), mx = Math.max(x, y, z);
    if (mn < 0) { x = l2 + (x - l2) * l2 / (l2 - mn); y = l2 + (y - l2) * l2 / (l2 - mn); z = l2 + (z - l2) * l2 / (l2 - mn); }
    if (mx > 1) { x = l2 + (x - l2) * (1 - l2) / (mx - l2); y = l2 + (y - l2) * (1 - l2) / (mx - l2); z = l2 + (z - l2) * (1 - l2) / (mx - l2); }
    out[0] = x; out[1] = y; out[2] = z;
  }

  // Holo blend modes (Photoshop formulas). l = layer below, n = holo pixel, one channel, 0..1.
  function blendHolo(mode, l, n) {
    switch (mode) {
      case 1: {                                                   // soft light
        if (n <= 0.5) return l - (1 - 2 * n) * l * (1 - l);
        const d = l <= 0.25 ? ((16 * l - 12) * l + 4) * l : Math.sqrt(l);
        return l + (2 * n - 1) * (d - l);
      }
      case 2: return n <= 0.5 ? 2 * l * n : 1 - 2 * (1 - l) * (1 - n);   // hard light
      case 3: return 1 - (1 - l) * (1 - n);                               // screen
      case 4: return l * n;                                               // multiply
      case 5: return n >= 1 ? 1 : Math.min(1, l / (1 - n));               // color dodge
      case 6: { const v = l + 2 * n - 1; return v < 0 ? 0 : v > 1 ? 1 : v; }   // linear light
      default: return l <= 0.5 ? 2 * l * n : 1 - 2 * (1 - l) * (1 - n);  // overlay (the PSD)
    }
  }

  // A new noise-gradient rainbow: random colour stops along a line (like Photoshop's noise gradient).
  function makeRamp(seed, rough) {
    let st = (seed >>> 0) || 1;
    const rnd = () => { st = (st + 0x6D2B79F5) >>> 0; let t = st; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const stops = Math.round(6 + rough * rough * 160);
    const cols = [];
    for (let i = 0; i <= stops; i++) cols.push([rnd(), rnd(), rnd()]);
    cols[stops] = cols[0];                                        // seamless when it repeats
    const len = 2048, ramp = new Float32Array(len * 3);
    for (let i = 0; i < len; i++) {
      const t = i / len * stops, k = Math.floor(t);
      let f = t - k;
      f = f * f * (3 - 2 * f);
      for (let c = 0; c < 3; c++) ramp[i * 3 + c] = cols[k][c] + (cols[k + 1][c] - cols[k][c]) * f;
    }
    return ramp;
  }

  function composeBase(assets, look) {
    const key = JSON.stringify(look);
    if (assets.composed.has(key)) return assets.composed.get(key);
    const S = prepareLayers(assets);
    const { F, L2, M, Hd, NB, N, R } = S;
    const off = look.off || {};
    const fx = Object.assign(defaultHoloFx(), look.fx || {});
    const op = off.holo ? 0 : Math.max(0, Math.min(1, look.holo == null ? 1 : look.holo));
    const a = A_HOLO * op;
    const mode = Math.max(0, HOLO_MODES.indexOf(fx.mode));
    const bg = look.bg ? hexRgb(look.bg) : null;
    const bars = look.bars && !off.bars ? hexRgb(look.bars) : null;
    const frame = look.frame && !off.frame ? hexRgb(look.frame) : null;
    const kBg = bg ? lum(bg[0], bg[1], bg[2]) / S.l2Lum : 1;
    const kBars = bars ? lum(bars[0], bars[1], bars[2]) / S.barsLum : 1;
    const kFrame = frame ? lum(frame[0], frame[1], frame[2]) / S.frameLum : 1;

    // holo colour adjustments: hue rotation matrix (as CSS hue-rotate), colourfulness, contrast, brightness
    const fxOn = !isDefaultFx(fx);
    const holoEdited = fxOn || op !== 1;
    const th = (fx.hue || 0) * Math.PI / 180, cs = Math.cos(th), sn = Math.sin(th);
    const HM = [0.213 + cs * 0.787 - sn * 0.213, 0.715 - cs * 0.715 - sn * 0.715, 0.072 - cs * 0.072 + sn * 0.928,
      0.213 - cs * 0.213 + sn * 0.143, 0.715 + cs * 0.285 + sn * 0.140, 0.072 - cs * 0.072 - sn * 0.283,
      0.213 - cs * 0.213 - sn * 0.787, 0.715 - cs * 0.715 + sn * 0.715, 0.072 + cs * 0.928 + sn * 0.072];
    const gen = fx.pattern === 'generated';
    const ramp = gen ? makeRamp(fx.seed, Math.max(0, Math.min(1, fx.rough))) : null;
    const ga = (fx.angle || 0) * Math.PI / 180, gx = Math.cos(ga), gy = Math.sin(ga);
    const span = Math.abs(W * gx) + Math.abs(H * gy), reps = Math.max(0.2, fx.scale || 1);
    const gmin = Math.min(0, W * gx) + Math.min(0, H * gy);
    const nb = [0, 0, 0], na = [0, 0, 0];

    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d');
    const img = g.createImageData(W, H), D = img.data;
    const l = [0, 0, 0], t = [0, 0, 0], o = [0, 0, 0];
    const n = W * H;
    for (let i = 0; i < n; i++) {
      const p = i * 4, q = i * 3;
      l[0] = L2[p] / 255; l[1] = L2[p + 1] / 255; l[2] = L2[p + 2] / 255;
      if (bg) colorize(l[0], l[1], l[2], bg, kBg, l);                       // recoloured background layer

      // the holo pixel: what the PSD has under the bars/frame (nb) and its edited version (na)
      nb[0] = NB[p] / 255; nb[1] = NB[p + 1] / 255; nb[2] = NB[p + 2] / 255;
      if (fxOn) {
        if (gen) {
          const x = i % W, y = (i - x) / W;
          let u = ((x * gx + y * gy - gmin) / span) * reps;
          u -= Math.floor(u);
          const r = Math.floor(u * 2047) * 3;
          na[0] = ramp[r]; na[1] = ramp[r + 1]; na[2] = ramp[r + 2];
        } else { na[0] = nb[0]; na[1] = nb[1]; na[2] = nb[2]; }
        const r0 = na[0], g0 = na[1], b0 = na[2];
        let r1 = HM[0] * r0 + HM[1] * g0 + HM[2] * b0, g1 = HM[3] * r0 + HM[4] * g0 + HM[5] * b0, b1 = HM[6] * r0 + HM[7] * g0 + HM[8] * b0;
        const y1 = 0.2126 * r1 + 0.7152 * g1 + 0.0722 * b1;
        r1 = y1 + (r1 - y1) * fx.sat; g1 = y1 + (g1 - y1) * fx.sat; b1 = y1 + (b1 - y1) * fx.sat;
        na[0] = (r1 - 0.5) * fx.con + 0.5 + fx.bri; na[1] = (g1 - 0.5) * fx.con + 0.5 + fx.bri; na[2] = (b1 - 0.5) * fx.con + 0.5 + fx.bri;
        for (let ch = 0; ch < 3; ch++) na[ch] = na[ch] < 0 ? 0 : na[ch] > 1 ? 1 : na[ch];
      } else { na[0] = nb[0]; na[1] = nb[1]; na[2] = nb[2]; }

      // The holo opacity / eye / effects only change the background: inside the bars and the frame the holo stays
      // as in the PSD (bm = how much of this pixel is background, from the bar and frame shapes).
      const bm = holoEdited ? 1 - (M[p] > M[p + 1] ? M[p] : M[p + 1]) / 255 : 1;
      for (let ch = 0; ch < 3; ch++) {
        const lv = l[ch], keep = (1 - A_HOLO) * lv + A_HOLO * blendHolo(0, lv, N[q + ch]) + R[q + ch];
        if (bm <= 0) { o[ch] = keep; continue; }
        // the edit is applied as a change of the holo, so the background keeps the PSD's fine structure
        let nv = N[q + ch] + na[ch] - nb[ch];
        nv = nv < 0 ? 0 : nv > 1 ? 1 : nv;
        const edited = (1 - a) * lv + a * blendHolo(mode, lv, nv) + R[q + ch];
        o[ch] = keep + (edited - keep) * bm;
      }
      const hb = off.bars ? Hd[p] / 255 : 0, hf = off.frame ? Hd[p + 1] / 255 : 0;
      const hh = hb > hf ? hb : hf;
      if (hh > 0) {                                                       // hidden bars / frame: plain body there
        for (let ch = 0; ch < 3; ch++) {
          const body = (1 - a) * l[ch] + a * blendHolo(mode, l[ch], na[ch]);
          o[ch] = o[ch] * (1 - hh) + body * hh;
        }
      }
      if (bars && M[p] > 0) {
        const m = M[p] / 255;
        colorize(o[0], o[1], o[2], bars, kBars, t);
        o[0] += (t[0] - o[0]) * m; o[1] += (t[1] - o[1]) * m; o[2] += (t[2] - o[2]) * m;
      }
      if (frame && M[p + 1] > 0) {
        const m = M[p + 1] / 255;
        colorize(o[0], o[1], o[2], frame, kFrame, t);
        o[0] += (t[0] - o[0]) * m; o[1] += (t[1] - o[1]) * m; o[2] += (t[2] - o[2]) * m;
      }
      const ic = M[p + 2] / 255;                                          // class icon stays as designed
      D[p] = (o[0] + (F[p] / 255 - o[0]) * ic) * 255;
      D[p + 1] = (o[1] + (F[p + 1] / 255 - o[1]) * ic) * 255;
      D[p + 2] = (o[2] + (F[p + 2] / 255 - o[2]) * ic) * 255;
      D[p + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    assets.composed.set(key, c);
    while (assets.composed.size > 3) assets.composed.delete(assets.composed.keys().next().value);   // big canvases
    return c;
  }

  const baseImage = (assets, state) => (isDefaultLook(state.look) ? assets.base : composeBase(assets, state.look));

  // Average colour of a layer as the PSD has it (shown on the colour buttons while a layer is unchanged).
  function originalColors(assets) {
    const S = prepareLayers(assets);
    const avg = (src, maskCh) => {
      let r = 0, g = 0, b = 0, w = 0;
      for (let p = 0; p < src.length; p += 4 * 7) {
        const m = maskCh == null ? 1 : S.M[p + maskCh] / 255;
        r += src[p] * m; g += src[p + 1] * m; b += src[p + 2] * m; w += m;
      }
      const hx = v => Math.round(v / Math.max(w, 1)).toString(16).padStart(2, '0');
      return '#' + hx(r) + hx(g) + hx(b);
    };
    return { bg: avg(S.F, null), bars: avg(S.F, 0), frame: avg(S.F, 1) };
  }

  // Inner shadow the PSD puts on the picture window (multiply, 46%, blur ~28px)
  function makeVignette() {
    const c = document.createElement('canvas');
    c.width = ART.w; c.height = ART.h;
    const g = c.getContext('2d');
    const pad = 140;
    const t = document.createElement('canvas');
    t.width = ART.w + pad * 2; t.height = ART.h + pad * 2;
    const tg = t.getContext('2d');
    tg.filter = 'blur(28px)';
    tg.fillStyle = '#fff';
    tg.fillRect(pad, pad, ART.w, ART.h);
    g.fillStyle = 'rgba(0,0,0,0.46)';
    g.fillRect(0, 0, ART.w, ART.h);
    g.globalCompositeOperation = 'destination-out';
    g.drawImage(t, -pad, -pad);
    return c;
  }

  function energySprite(assets, colorIndex) {
    const def = ENERGY_COLORS[colorIndex] || ENERGY_COLORS[0];
    if (!def.color) return assets.energy;
    if (!assets.tinted.has(colorIndex)) {
      const c = document.createElement('canvas');
      c.width = assets.energy.width; c.height = assets.energy.height;
      const g = c.getContext('2d');
      g.drawImage(assets.energy, 0, 0);
      g.globalCompositeOperation = 'multiply';
      g.fillStyle = def.color;
      g.fillRect(0, 0, c.width, c.height);
      g.globalCompositeOperation = 'destination-in';
      g.drawImage(assets.energy, 0, 0);
      assets.tinted.set(colorIndex, c);
    }
    return assets.tinted.get(colorIndex);
  }

  /* ----------------------------------------------------------------- text */

  const OFF = 6000;   // draw the caster far off-canvas so only its shadow lands on the card
  let SC = 1;         // device pixels per card pixel for the render in progress (shadows ignore the transform)

  function shadowPass(ctx, shadows, draw) {
    for (const s of shadows) {
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,' + s.op + ')';
      ctx.shadowBlur = s.size * BLUR_PER_SIZE * SC;
      ctx.shadowOffsetX = (s.dx + OFF) * SC;
      ctx.shadowOffsetY = s.dy * SC;
      ctx.fillStyle = '#000';
      draw(-OFF);
      ctx.restore();
    }
  }

  function setFont(ctx, weight, size, italic) {
    ctx.font = (italic ? 'italic ' : '') + weight + ' ' + size + 'px ' + FONT;
    ctx.letterSpacing = (TRACK * size).toFixed(2) + 'px';
    ctx.textBaseline = 'alphabetic';
  }

  const inkWidth = (ctx, str, size) => ctx.measureText(str).width - TRACK * size;

  // largest size (<= start) at which str fits maxW
  function fitSize(ctx, str, weight, italic, start, maxW, min) {
    setFont(ctx, weight, start, italic);
    const w = inkWidth(ctx, str, start);
    if (w <= maxW) return start;
    return Math.max(min || 12, Math.floor(start * maxW / w * 10) / 10);
  }

  // draws one line of text; returns its bounds
  function drawText(ctx, str, x, y, o) {
    setFont(ctx, o.weight, o.size, o.italic);
    const w = inkWidth(ctx, str, o.size);
    let x0 = x;
    if (o.align === 'right') x0 = x - w;
    else if (o.align === 'center') x0 = x - w / 2;
    shadowPass(ctx, o.shadows, dx => ctx.fillText(str, x0 + dx, y));
    ctx.fillStyle = '#fff';
    ctx.fillText(str, x0, y);
    return { x: x0, y: y - o.size * 0.82, w, h: o.size * 1.08 };
  }

  function wrap(ctx, text, maxW, size) {
    const lines = [];
    for (const para of String(text).split(/\r?\n/)) {
      const words = para.split(/\s+/).filter(Boolean);
      if (!words.length) { lines.push({ words: [], last: true }); continue; }
      let cur = [];
      for (const w of words) {
        const trial = cur.concat(w);
        if (cur.length === 0 || inkWidth(ctx, trial.join(' '), size) <= maxW) cur = trial;
        else { lines.push({ words: cur, last: false }); cur = [w]; }
      }
      lines.push({ words: cur, last: true });
    }
    return lines;
  }

  // Wrap + shrink the text until it fits between y0 (first baseline) and bottom.
  function layoutParagraph(ctx, text, o) {
    let size = o.size;
    for (; ;) {
      setFont(ctx, o.weight, size, false);
      const lines = wrap(ctx, text, o.w, size);
      const lead = size * 1.2;
      if (o.y0 + (lines.length - 1) * lead <= o.bottom || size <= o.minSize) return { lines, size, lead };
      size -= 0.5;
    }
  }

  function drawParagraph(ctx, text, o, justify) {
    const { lines, size, lead } = layoutParagraph(ctx, text, o);
    setFont(ctx, o.weight, size, false);
    lines.forEach((ln, i) => {
      if (!ln.words.length) return;
      const y = o.y0 + i * lead;
      const natural = inkWidth(ctx, ln.words.join(' '), size);
      const doJustify = justify && ln.words.length > 1 && (!ln.last || natural >= o.w * 0.72);
      if (doJustify) {
        const widths = ln.words.map(w => inkWidth(ctx, w, size));
        const gap = (o.w - widths.reduce((a, b) => a + b, 0)) / (ln.words.length - 1);
        shadowPass(ctx, SHADOW_DEEP, dx => {
          let xx = o.x;
          ln.words.forEach((w, k) => { ctx.fillText(w, xx + dx, y); xx += widths[k] + gap; });
        });
        ctx.fillStyle = '#fff';
        let x = o.x;
        ln.words.forEach((w, k) => { ctx.fillText(w, x, y); x += widths[k] + gap; });
      } else {
        const str = ln.words.join(' ');
        shadowPass(ctx, SHADOW_DEEP, dx => ctx.fillText(str, o.x + dx, y));
        ctx.fillStyle = '#fff';
        ctx.fillText(str, o.x, y);
      }
    });
    return { x: o.x, y: o.y0 - size * 0.85, w: o.w, h: (lines.length - 1) * lead + size * 1.15 };
  }

  /* ------------------------------------------------------------------ art */

  // Geometry of the picture inside the window for the current pan / zoom.
  function artRect(img, art) {
    const cover = Math.max(ART.w / img.width, ART.h / img.height);
    const zoom = Math.max(1, Math.min(8, art.zoom || 1));
    const s = cover * zoom;
    const dw = img.width * s, dh = img.height * s;
    const cx = Math.min(Math.max(art.cx, ART.w / 2 / dw), 1 - ART.w / 2 / dw);
    const cy = Math.min(Math.max(art.cy, ART.h / 2 / dh), 1 - ART.h / 2 / dh);
    return { x: ART.x + ART.w / 2 - cx * dw, y: ART.y + ART.h / 2 - cy * dh, w: dw, h: dh, cx, cy, s };
  }

  function drawArt(ctx, state, assets, artImg, forExport) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(ART.x, ART.y, ART.w, ART.h);
    ctx.clip();
    if (artImg) {
      const r = artRect(artImg, state.art);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(artImg, r.x, r.y, r.w, r.h);
    } else {
      const g = ctx.createLinearGradient(ART.x, ART.y, ART.x + ART.w, ART.y + ART.h);
      g.addColorStop(0, '#3a2a5e');
      g.addColorStop(1, '#1b1233');
      ctx.fillStyle = g;
      ctx.fillRect(ART.x, ART.y, ART.w, ART.h);
      if (!forExport) {
        ctx.fillStyle = 'rgba(255,255,255,0.55)';
        ctx.textAlign = 'center';
        ctx.letterSpacing = '0px';
        ctx.font = '600 34px ' + FONT;
        ctx.fillText('No picture yet', ART.x + ART.w / 2, ART.y + ART.h / 2 - 6);
        ctx.font = '400 24px ' + FONT;
        ctx.fillText('Drop an image here or use Choose picture', ART.x + ART.w / 2, ART.y + ART.h / 2 + 32);
        ctx.textAlign = 'left';
      }
    }
    ctx.drawImage(assets.vignette, ART.x, ART.y);
    ctx.restore();
  }

  /* ----------------------------------------------------------------- card */

  /**
   * Draws the card. opts.scale = device pixels per card pixel (default 1),
   * opts.forExport hides editor-only hints. Returns the on-card bounds of every layer.
   */
  function renderCard(ctx, state, assets, artImg, opts) {
    opts = opts || {};
    const L = LAYOUT;
    const bounds = {};
    const hidden = state.hidden || {};
    const textOff = !!(state.look && state.look.off && state.look.off.text);   // "Text & dots" layer hidden
    const on = k => !hidden[k] && !(textOff && k !== 'picture' && k !== 'frame');
    const sc = k => (state.scale && state.scale[k]) || 1;
    SC = opts.scale || 1;

    ctx.save();
    ctx.setTransform(SC, 0, 0, SC, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(baseImage(assets, state), 0, 0, W, H);
    bounds.frame = { x: 0, y: 0, w: W, h: H };

    bounds.picture = { x: ART.x, y: ART.y, w: ART.w, h: ART.h };
    if (on('picture')) drawArt(ctx, state, assets, artImg, !!opts.forExport);

    const abilityShown = ABILITY_KEYS.some(on);

    // title
    if (on('name') && state.name) {
      const size = fitSize(ctx, state.name, L.title.weight, false, L.title.size * sc('name'), L.title.maxW, 14);
      bounds.name = drawText(ctx, state.name, L.title.x, L.title.y, { weight: L.title.weight, size, shadows: SHADOW_SOFT });
    } else bounds.name = { x: L.title.x, y: 50, w: 200, h: 40 };

    // HP:  small "HP" + big number, centred in the bubble
    const num = String(state.hp || '').trim();
    if (on('hp') && num) {
      const k0 = sc('hp');
      let k = k0;
      const meas = () => {
        setFont(ctx, 600, L.hp.labelSize * k, false);
        const a = inkWidth(ctx, 'HP', L.hp.labelSize * k);
        setFont(ctx, 800, L.hp.numSize * k, false);
        return a + inkWidth(ctx, num, L.hp.numSize * k);
      };
      let total = meas();
      if (total > L.hp.maxW) { k = k * L.hp.maxW / total; total = meas(); }
      const x = L.hp.cx - total / 2;
      const a = drawText(ctx, 'HP', x, L.hp.y, { weight: 600, size: L.hp.labelSize * k, shadows: SHADOW_SOFT });
      const b = drawText(ctx, num, x + a.w, L.hp.y, { weight: 800, size: L.hp.numSize * k, shadows: SHADOW_SOFT });
      bounds.hp = { x: a.x, y: b.y, w: a.w + b.w, h: b.h };
    } else bounds.hp = { x: 760, y: 46, w: 140, h: 50 };

    // energy dots
    const dots = (state.energy || []).slice(0, MAX_ENERGY);
    const dotsOn = on('energy');
    if (dotsOn) {
      dots.forEach((c, i) => {
        const sprite = energySprite(assets, c);
        const x = L.energy.x + i * L.energy.pitch, y = L.energy.y;
        shadowPass(ctx, SHADOW_DEEP, dx => ctx.drawImage(sprite, x + dx, y));
        ctx.drawImage(sprite, x, y);
      });
    }
    bounds.energy = { x: L.energy.x, y: L.energy.y, w: Math.max(dots.length * L.energy.pitch - 7, 38), h: 38 };

    // attack
    // The name stays where the PSD puts it whatever the number of dots; it only moves right if there are more than 5.
    const nameX = dotsOn ? Math.max(L.attackName.x, L.energy.x + dots.length * L.energy.pitch + L.attackName.gap) : L.attackName.x;
    const dmg = String(state.damage || '').trim();
    let dmgW = 0;
    if (on('damage') && dmg) {
      const size = L.damage.size * sc('damage');
      bounds.damage = drawText(ctx, dmg, L.damage.xr, L.damage.y, { weight: L.damage.weight, size, align: 'right', shadows: SHADOW_DEEP });
      dmgW = bounds.damage.w;
    } else bounds.damage = { x: 800, y: 768, w: 100, h: 40 };

    if (on('attackName') && state.attackName) {
      const nameMax = (L.damage.xr - (dmgW ? dmgW + L.attackName.rightGap : 0)) - nameX;
      const size = fitSize(ctx, state.attackName, L.attackName.weight, false, L.attackName.size * sc('attackName'), nameMax, 14);
      bounds.attackName = drawText(ctx, state.attackName, nameX, L.attackName.y, { weight: L.attackName.weight, size, shadows: SHADOW_DEEP });
    } else bounds.attackName = { x: nameX, y: 766, w: 200, h: 44 };

    if (on('attackText') && state.attackText && state.attackText.trim()) {
      bounds.attackText = drawParagraph(ctx, state.attackText, {
        x: L.attackText.x, w: L.attackText.w, y0: L.attackText.y0, size: L.attackText.size * sc('attackText'), minSize: 16,
        weight: L.attackText.weight, bottom: abilityShown ? L.attackText.bottomWithAbility : L.attackText.bottomNoAbility,
      }, state.justify);
    } else bounds.attackText = { x: L.attackText.x, y: 838, w: L.attackText.w, h: 40 };

    // ability
    if (on('abilityTag') && state.abilityTag) {
      bounds.abilityTag = drawText(ctx, state.abilityTag, L.abTag.x, L.abTag.y,
        { weight: L.abTag.weight, size: L.abTag.size * sc('abilityTag'), italic: true, shadows: SHADOW_DEEP });
    } else bounds.abilityTag = { x: 58, y: 936, w: 90, h: 26 };

    bounds.abilityBadge = { x: L.abBadge.x, y: L.abBadge.y, w: assets.ability.width, h: assets.ability.height };
    if (on('abilityBadge')) {
      const bx = L.abBadge.x, by = L.abBadge.y;
      shadowPass(ctx, SHADOW_DEEP, dx => ctx.drawImage(assets.ability, bx + dx, by));
      ctx.drawImage(assets.ability, bx, by);
    }

    if (on('abilityName') && state.abilityName) {
      const size = fitSize(ctx, state.abilityName, L.abName.weight, false, L.abName.size * sc('abilityName'), L.abName.maxW, 14);
      bounds.abilityName = drawText(ctx, state.abilityName, L.abName.x, L.abName.y, { weight: L.abName.weight, size, shadows: SHADOW_DEEP });
    } else bounds.abilityName = { x: L.abName.x, y: 966, w: 240, h: 50 };

    if (on('abilityText') && state.abilityText && state.abilityText.trim()) {
      bounds.abilityText = drawParagraph(ctx, state.abilityText, {
        x: L.abText.x, w: L.abText.w, y0: L.abText.y0, size: L.abText.size * sc('abilityText'), minSize: 16,
        weight: L.abText.weight, bottom: L.abText.bottom,
      }, state.justify);
    } else bounds.abilityText = { x: L.abText.x, y: 1044, w: L.abText.w, h: 40 };

    // footer
    const f = L.foot;
    const foot = (key, x, align) => {
      const str = state[key];
      if (on(key) && str) {
        const size = fitSize(ctx, str, f.weight, true, f.size * sc(key), f.maxW, 10);
        bounds[key] = drawText(ctx, str, x, f.y, { weight: f.weight, size, italic: true, align, shadows: SHADOW_FOOT });
      } else {
        const w = 150;
        bounds[key] = { x: align === 'left' ? x : align === 'right' ? x - w : x - w / 2, y: 1268, w, h: 26 };
      }
    };
    foot('illustrator', f.left, 'left');
    foot('copyright', f.center, 'center');
    foot('setName', f.right, 'right');

    ctx.restore();
    return bounds;
  }

  global.CardRender = {
    W, H, ART, LAYOUT, LAYERS, ABILITY_KEYS, ENERGY_COLORS, MAX_ENERGY, defaultLook, defaultHoloFx, HOLO_MODES, isDefaultLook, originalColors,
    defaults, loadAssets, loadImage, renderCard, artRect, energySprite,
  };
})(window);
