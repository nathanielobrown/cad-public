// The colour app: a design's model in three.js and a panel of finishes. Data comes from
// window.PALETTE_DATA, written by drafting.palette_app; nothing is fetched. Units are inches,
// X east, Y north, Z up, as in the drawings.
(() => {
"use strict";
const D = window.PALETTE_DATA, SW = D.swatches;
const $ = (s, el = document) => el.querySelector(s);

function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "style") el.style.cssText = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) if (kid != null) el.append(kid);
  return el;
}

// ---- colour maths -------------------------------------------------------------------------------------

const hexRgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
const rgbHex = rgb => "#" + rgb.map(c => Math.round(Math.min(1, Math.max(0, c)) * 255).toString(16).padStart(2, "0")).join("");
const toLinear = c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;

function luminance(hex) {
  const [r, g, b] = hexRgb(hex).map(toLinear);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
// Light reflectance value, approximately: the colour's luminance on screen, not the maker's measured LRV.
const lrv = hex => Math.round(luminance(hex) * 100);

function lab(hex) {
  const [r, g, b] = hexRgb(hex).map(toLinear);
  const f = t => t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116;
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
  const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

// CIEDE2000: how different two colours look, about 1 being a just-noticeable difference.
function deltaE([L1, a1, b1], [L2, a2, b2]) {
  const rad = Math.PI / 180, C1 = Math.hypot(a1, b1), C2 = Math.hypot(a2, b2), Cb = (C1 + C2) / 2;
  const G = 0.5 * (1 - Math.sqrt(Cb ** 7 / (Cb ** 7 + 25 ** 7)));
  const ap1 = (1 + G) * a1, ap2 = (1 + G) * a2;
  const Cp1 = Math.hypot(ap1, b1), Cp2 = Math.hypot(ap2, b2);
  const hue = (b, a) => { const t = Math.atan2(b, a) / rad; return t < 0 ? t + 360 : t; };
  const hp1 = hue(b1, ap1), hp2 = hue(b2, ap2);
  const dL = L2 - L1, dC = Cp2 - Cp1;
  let dh = 0;
  if (Cp1 * Cp2) { dh = hp2 - hp1; if (dh > 180) dh -= 360; else if (dh < -180) dh += 360; }
  const dH = 2 * Math.sqrt(Cp1 * Cp2) * Math.sin(dh * rad / 2);
  const Lb = (L1 + L2) / 2, Cpb = (Cp1 + Cp2) / 2;
  let hb = hp1 + hp2;
  if (Cp1 * Cp2) { hb = Math.abs(hp1 - hp2) > 180 ? (hp1 + hp2 + (hp1 + hp2 < 360 ? 360 : -360)) / 2 : (hp1 + hp2) / 2; }
  const T = 1 - 0.17 * Math.cos((hb - 30) * rad) + 0.24 * Math.cos(2 * hb * rad)
            + 0.32 * Math.cos((3 * hb + 6) * rad) - 0.20 * Math.cos((4 * hb - 63) * rad);
  const SL = 1 + 0.015 * (Lb - 50) ** 2 / Math.sqrt(20 + (Lb - 50) ** 2);
  const SC = 1 + 0.045 * Cpb, SH = 1 + 0.015 * Cpb * T;
  const RT = -2 * Math.sqrt(Cpb ** 7 / (Cpb ** 7 + 25 ** 7)) * Math.sin(60 * Math.exp(-(((hb - 275) / 25) ** 2)) * rad);
  return Math.sqrt((dL / SL) ** 2 + (dC / SC) ** 2 + (dH / SH) ** 2 + RT * (dC / SC) * (dH / SH));
}

function shade(hex, k) { return rgbHex(hexRgb(hex).map(c => c * k)); }

// ---- paints ---------------------------------------------------------------------------------------------

// A colour on a fan-deck strip (the card of seven shades it is printed on) knows the strip and its place.
const PAINTS = [], PAINT = new Map(), STRIPS = new Map();
for (const b of D.paints) {
  for (const [code, name, hex, family, strip, place] of b.colors) {
    const p = { ref: `${b.prefix}:${code}`, brand: b.prefix, code, name, hex: "#" + hex.toLowerCase(), family };
    if (strip) {
      p.strip = `${b.prefix}:${strip}`; p.place = place;
      if (!STRIPS.has(p.strip)) STRIPS.set(p.strip, []);
      STRIPS.get(p.strip).push(p);
    }
    p.lab = lab(p.hex);
    p.lrv = lrv(p.hex);
    const [L, a, bb] = p.lab;
    p.chroma = Math.hypot(a, bb);
    p.hue = (Math.atan2(bb, a) * 180 / Math.PI + 360) % 360;
    PAINTS.push(p);
    PAINT.set(p.ref, p);
  }
}
for (const strip of STRIPS.values()) strip.sort((a, b) => a.place - b.place);   // light to dark
const paintCode = p => `${p.brand} ${p.code}`;
const paintLabel = p => `${p.name} (${paintCode(p)})`;

function nearest(hex, n = 3, brand = null, keep = () => true) {
  const t = lab(hex);
  return PAINTS.filter(p => (!brand || p.brand === brand) && keep(p))
    .map(p => [deltaE(t, p.lab), p]).sort((a, b) => a[0] - b[0]).slice(0, n);
}

// The strip a colour is on, or else the strip of the closest colour that is on one, if any is close:
// [paints light to dark, the paint it was found from or null when it is the colour's own].
const STRIP_NEAR = 4;   // ΔE: beyond this the nearest strip is a different colour, not a neighbour
function stripFor(c) {
  if (c.paint?.strip) return [STRIPS.get(c.paint.strip), null];
  const [[d, p] = []] = nearest(c.hex, 1, c.paint ? c.paint.brand : null, p => p.strip);
  return p && d <= STRIP_NEAR ? [STRIPS.get(p.strip), p] : null;
}

// Fine-tuning: a TUNE_N × TUNE_N grid of real paints around a colour. Rows step its lightness (the top
// the lightest); columns step either its warmth (towards yellow-orange, or away) or its strength (greyer
// or cleaner). Each cell is the paint nearest that target that no nearer cell has taken, so the grid
// spreads out instead of repeating the same few neighbours; a cell with no paint near its target is null.
const TUNE_N = 5, TUNE_L = 4.5, TUNE_WARM = 3.5, TUNE_CLEAN = 4, TUNE_REACH = 5, WARM_HUE = 70 * Math.PI / 180;
function tuneGrid(hex, axis, brand) {
  const [L, a, b] = lab(hex), C = Math.hypot(a, b), half = (TUNE_N - 1) / 2;
  const pool = PAINTS.filter(p => (!brand || p.brand === brand) && Math.abs(p.lab[0] - L) < TUNE_L * half + 8);
  const cells = [];
  for (let r = 0; r < TUNE_N; r++) for (let c = 0; c < TUNE_N; c++) {
    const dr = half - r, dc = c - half;
    let ta = a, tb = b;
    if (axis === "clean") { const k = C > 0.5 ? Math.max(0, C + dc * TUNE_CLEAN) / C : 1; ta = a * k; tb = b * k; }
    else { ta += dc * TUNE_WARM * Math.cos(WARM_HUE); tb += dc * TUNE_WARM * Math.sin(WARM_HUE); }
    cells.push({ r, c, far: Math.abs(dr) + Math.abs(dc), target: [Math.min(99, Math.max(1, L + dr * TUNE_L)), ta, tb], paint: null });
  }
  const used = new Set([hex.toLowerCase()]);
  for (const cell of cells.slice().sort((x, y) => x.far - y.far)) {
    if (!cell.far) continue;   // the middle is the colour itself
    let best = null, bd = TUNE_REACH;
    for (const p of pool) {
      if (used.has(p.hex)) continue;
      const d = deltaE(cell.target, p.lab);
      if (d < bd) { bd = d; best = p; }
    }
    if (best) { cell.paint = best; used.add(best.hex); }
  }
  return cells;
}

const byId = list => Object.fromEntries(list.map(x => [x.id, x]));
const WOOD = byId(SW.woods), METAL = byId(SW.metals), PATTERN = byId(SW.tile_patterns);
const TILE = byId(SW.tile_colors), GROUT = byId(SW.grouts), COUNTER = byId(SW.countertops), FLOOR = byId(SW.floors);

// ---- state: one string per surface, as in the URL ---------------------------------------------------
// "BM:HC-114" or "SW:7008" (a paint), "#b5c7ad" (any colour), "wood:<id>", "metal:<id>", "counter:<id>",
// "floor:<id>" (laid east-west) or "floor:<id>~ns" (turned north-south; see floorRun),
// "tile:<pattern>~<colour>~<grout>", where the colour is a paint, a hex or "tile:<id>".

function colour(ref) {
  if (!ref) return null;
  if (/^#[0-9a-f]{6}$/i.test(ref)) return { hex: ref.toLowerCase(), name: `Custom ${ref.toLowerCase()}`, custom: true };
  if (ref.startsWith("tile:") && TILE[ref.slice(5)]) { const t = TILE[ref.slice(5)]; return { ...t, hex: t.hex.toLowerCase() }; }
  const p = PAINT.get(ref);
  return p ? { hex: p.hex, name: paintLabel(p), paint: p } : null;
}

function resolve(state, kinds) {
  if (!state) return null;
  if (state.startsWith("wood:")) return kinds.includes("wood") && WOOD[state.slice(5)] ? { kind: "wood", wood: WOOD[state.slice(5)] } : null;
  if (state.startsWith("metal:")) return kinds.includes("metal") && METAL[state.slice(6)] ? { kind: "metal", metal: METAL[state.slice(6)] } : null;
  if (state.startsWith("counter:")) return kinds.includes("counter") && COUNTER[state.slice(8)] ? { kind: "counter", counter: COUNTER[state.slice(8)] } : null;
  if (state.startsWith("floor:")) {
    const [id, run = ""] = state.slice(6).split("~");
    return kinds.includes("floor") && FLOOR[id] && ["", "ns"].includes(run) ? { kind: "floor", floor: FLOOR[id], ns: run === "ns" } : null;
  }
  if (state.startsWith("tile:") && kinds.includes("tile")) {
    const [pid, cref, gid] = state.slice(5).split("~");
    const pattern = PATTERN[pid], c = colour(cref), grout = GROUT[gid];
    return pattern && c && grout ? { kind: "tile", pattern, colour: c, cref, grout } : null;
  }
  const c = colour(state);
  return c && kinds.includes("paint") ? { kind: "paint", colour: c } : null;
}

// A product's name led by its maker, unless the name already starts with it.
const branded = (pr, name) => name.startsWith(pr.brand) ? name : `${pr.brand} ${name}`;

function describe(r) {
  switch (r.kind) {
    case "paint": return r.colour.name;
    case "wood": return r.wood.name;
    case "metal": return r.metal.name;
    case "counter": return r.counter.name;
    case "floor": {
      const name = r.floor.product ? `${branded(r.floor.product, r.floor.name)}${r.floor.product.sku ? ` (${r.floor.product.sku})` : ""}` : r.floor.name;
      const run = floorRun(r.floor);
      return run ? `${name}, ${run.toLowerCase()} ${r.ns ? "north–south" : "east–west"}` : name;
    }
    case "tile":
      if (r.pattern.kind === "slab") return `${r.pattern.name}, ${r.colour.name}`;
      if (r.pattern.kind === "beadboard") return `${r.pattern.name}, ${r.colour.name}`;
      return `${r.pattern.name}, ${r.colour.name}, ${r.grout.name.toLowerCase()} grout`;
  }
}

function chipStyle(r) {
  switch (r.kind) {
    case "paint": return `background:${r.colour.hex}`;
    case "wood": return `background:linear-gradient(100deg,${r.wood.light},${r.wood.dark} 40%,${r.wood.light} 70%,${r.wood.dark})`;
    case "metal": return `background:radial-gradient(circle at 35% 30%,#fff,${r.metal.hex} 45%,${shade(r.metal.hex, .55)})`;
    case "tile": if (r.pattern.kind === "slab" && r.colour.photo) return counterChip(r.colour);
      return `background-image:url(${tileCanvas(r, 10).canvas.toDataURL()});background-size:auto`;
    case "counter": return counterChip(r.counter);
    case "floor": return floorChip(r.floor);
  }
}

const SURFACES = D.scene.surfaces;
const state = {};
for (const s of SURFACES) state[s.key] = s.default;

// A design's open options (a soffit's width, a moulding or none), when it has them: each sits in `state` beside
// the finishes and in the link, and switches which of the model's solids show. Only the combinations the design
// could build are offered.
const OPTIONS = D.scene.options || [], START = D.scene.start || {};
const VALID = new Set(D.scene.valid || []), BLOCKED = D.scene.blocked || {};
const comboOf = st => OPTIONS.map(o => st[o.key]).join("|");
for (const o of OPTIONS) state[o.key] = START[o.key];

// A surface with `same_as` can follow another (the island the bases): then it has no editor of its own,
// the other's panel and legend name both, and the hash says "island=same".
const BY_KEY = Object.fromEntries(SURFACES.map(s => [s.key, s]));
const same = {};
for (const s of SURFACES) if (s.same_as) same[s.key] = s.start_same;
const stateOf = s => same[s.key] ? state[s.same_as] : state[s.key];
const current = s => resolve(stateOf(s), s.kinds);
const followers = s => SURFACES.filter(f => f.same_as === s.key);
const joinedFollowers = s => followers(s).filter(f => same[f.key]);
// "Base cabinets and island" while the island follows the bases.
const labelOf = s => [s.label, ...joinedFollowers(s).map(f => f.label.charAt(0).toLowerCase() + f.label.slice(1))]
  .join(" and ").replace(/ and (?=[^,]* and )/g, ", ");
const shown = s => !same[s.key] && !s.fixed;   // a fixed surface is drawn but not offered

// A value as it sits in the hash: escaped, but keeping the ":" and "~" that make it readable.
const encVal = v => encodeURIComponent(v).replace(/%3A/g, ":").replace(/%7E/g, "~");
const OFFERED = SURFACES.filter(s => !s.fixed);
const encodeFrom = (st, sm) => [...OPTIONS.map(o => `${o.key}=${encVal(st[o.key])}`),
  ...OFFERED.map(s => `${s.key}=${sm[s.key] ? "same" : encVal(st[s.key])}`)].join("&");
const encode = () => encodeFrom(state, same);

// A code over a state: only what the code names changes. Any other parameter (the shared looks) is left
// for whoever reads it, so a page that doesn't know it ignores it.
function decodeInto(code, st, sm) {
  const params = new URLSearchParams(code.replace(/^.*#/, ""));
  let n = 0;
  const was = OPTIONS.map(o => st[o.key]);
  for (const o of OPTIONS) {
    const v = params.get(o.key);
    if (v !== null && o.choices.some(([c]) => c === v)) { st[o.key] = v; n++; }
  }
  if (OPTIONS.length && !VALID.has(comboOf(st))) OPTIONS.forEach((o, i) => { st[o.key] = was[i]; });
  for (const s of OFFERED) {
    const v = params.get(s.key);
    if (s.same_as && v === "same") { sm[s.key] = true; n++; }
    else if (v && resolve(v, s.kinds)) { st[s.key] = v; if (s.same_as) sm[s.key] = false; n++; }
  }
  return n;
}
const decode = code => decodeInto(code, state, same);

// The whole state a code names, from the defaults up, without touching the model: for a look's chips.
function parse(code) {
  const st = {}, sm = {};
  for (const s of SURFACES) { st[s.key] = s.default; if (s.same_as) sm[s.key] = s.start_same; }
  for (const o of OPTIONS) st[o.key] = START[o.key];
  decodeInto(code, st, sm);
  return { st, sm };
}
const canon = code => { const p = parse(code); return encodeFrom(p.st, p.sm); };

// Every surface back to its default, then `code` over it: the whole state a code or a look names.
function reset() {
  for (const s of SURFACES) { state[s.key] = s.default; if (s.same_as) same[s.key] = s.start_same; }
  for (const o of OPTIONS) state[o.key] = START[o.key];
}

let hashNow = "";
function writeHash() {
  const code = encode();
  $("#code").value = shareCode();
  hashNow = "#" + code;
  try { history.replaceState(null, "", hashNow); } catch (e) { /* a sandboxed frame: the code box still has it */ }
}

// ---- textures -------------------------------------------------------------------------------------------

function rng(seed) {   // mulberry32
  return () => {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
const hash = (...v) => v.reduce((a, x) => Math.imul(a ^ Math.round(x * 64), 2654435761) >>> 0, 0x9e3779b9);

// Periodic value noise on a gw × gh lattice, so a texture built from it tiles without a seam.
function noise2(gw, gh, seed) {
  const r = rng(seed), v = Float32Array.from({ length: gw * gh }, r);
  const s = t => t * t * (3 - 2 * t);
  return (x, y) => {
    const x0 = Math.floor(x), y0 = Math.floor(y), fx = s(x - x0), fy = s(y - y0);
    const at = (i, j) => v[((j % gh) + gh) % gh * gw + ((i % gw) + gw) % gw];
    const a = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * fx;
    const b = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * fx;
    return a + (b - a) * fy;
  };
}

function canvas(w, h) { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; }

// Wood: a 12" wide by 48" tall repeat, grain running up (v).
const WOOD_W = 12, WOOD_H = 48;
function woodCanvas(w) {
  const W = 256, H = 1024, c = canvas(W, H), ctx = c.getContext("2d"), img = ctx.createImageData(W, H);
  const lo = hexRgb(w.light), hi = hexRgb(w.dark), k = w.grain ?? 1;
  const n1 = noise2(8, 4, hash(1, w.id.length)), n2 = noise2(48, 12, 7), n3 = noise2(96, 512, 11);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const u = x / W, v = y / H;
      let g = u * 18 + 2.2 * n1(u * 8, v * 4) + 0.6 * n2(u * 48, v * 12);
      if (w.figure === "cathedral") {
        const d = (u - 0.5 + 0.08 * Math.sin(v * 2 * Math.PI)) * 2;
        g = Math.abs(d) * 9 + 6 * ((v * 2) % 1) * Math.exp(-d * d * 6) + 1.5 * n1(u * 8, v * 4) + 0.5 * n2(u * 48, v * 12);
      } else if (w.figure === "fine") {
        g = u * 30 + 1.2 * n2(u * 48, v * 12);
      }
      // grain (1 = oak) scales the ring lines about their mean (0.23) and, more gently, the pore streaks
      // about theirs (0.175), so a closed-grain wood keeps its colour and loses only contrast.
      const rings = Math.pow(Math.abs(Math.sin(g * Math.PI)), 6) * 0.75, pores = 0.35 * n3(u * 96, v * 512);
      let t = 0.23 + (rings - 0.23) * k + 0.175 + (pores - 0.175) * (0.5 + 0.5 * k) + 0.15 * n1(u * 8, v * 4);
      if (w.figure === "ray") {
        const fleck = n2(u * 48 + 3, v * 12 * 3);
        if (fleck > 0.78) t -= (fleck - 0.78) * 2.2 * k;
      }
      t = Math.min(1, Math.max(0, t));
      const i = (y * W + x) * 4;
      for (let k = 0; k < 3; k++) img.data[i + k] = 255 * (lo[k] + (hi[k] - lo[k]) * t);
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

// Stone: a square of `size` inches that the tiles of a mottled colour are cut from, each from its own
// spot, so no two match. `mottle` (about 0.05 for a quiet limestone, 0.2 for slate) scales the clouds,
// the finer blotches and the grit; `band` above 1 stretches them along x, as vein-cut travertine runs.
function stoneCanvas(col, ppi, size) {
  const W = Math.round(size * ppi), c = canvas(W, W), ctx = c.getContext("2d"), img = ctx.createImageData(W, W);
  const [R, G, B] = hexRgb(col.hex), m = col.mottle, band = col.band || 1, seed = parseInt(col.hex.slice(1), 16) % 9973;
  const cells = [14, 4, 1.1, 5], t = rng(seed + 9);
  const [big, mid, small, warm] = cells.map((cell, k) => noise2(Math.ceil(size / cell / band) + 1, Math.ceil(size / cell) + 1, seed + k));
  const at = (f, i, x, y) => f(x / ppi / cells[i] / band, y / ppi / cells[i]) - 0.5;
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    const k = 1 + m * (1.1 * at(big, 0, x, y) + 0.8 * at(mid, 1, x, y) + 0.5 * at(small, 2, x, y) + 0.35 * (t() - 0.5));
    const w = m * 0.5 * at(warm, 3, x, y), i = (y * W + x) * 4;
    img.data[i] = 255 * R * (k + w); img.data[i + 1] = 255 * G * k; img.data[i + 2] = 255 * B * (k - w); img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  // Veins belong to a quiet stone (marble): few, soft and faint. Across a mottled one they read as cracks.
  if (col.veins && m <= 0.05) {
    const v = canvas(W, W);
    veinStrokes(v.getContext("2d"), size, size, ppi, ppi, ppi, col.veins, rng(seed + 5), Math.round(size * size / 220) + 3);
    ctx.save(); ctx.globalAlpha = 0.55; ctx.filter = `blur(${(ppi * 0.08).toFixed(2)}px)`; ctx.drawImage(v, 0, 0); ctx.restore();
  }
  return c;
}

// A tiling square of fine relief (mid grey, a little lighter and darker), for a tile face that isn't flat.
let reliefTile = null;
function reliefCanvas() {
  if (reliefTile) return reliefTile;
  const W = 256, c = canvas(W, W), ctx = c.getContext("2d"), img = ctx.createImageData(W, W);
  const a = noise2(12, 12, 61), b = noise2(64, 64, 62);
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    const v = 255 * (0.5 + 0.6 * (a(x / W * 12, y / W * 12) - 0.5) + 0.4 * (b(x / W * 64, y / W * 64) - 0.5)), i = (y * W + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return reliefTile = c;
}

// Tile: the tiles of one repeat, `ppi` pixels to the inch, with grout between. Returns the colour
// canvas, a height mask (tiles light, grout dark) and the repeat's size in inches. A repeat is at
// least `repeat` inches each way, and `ppi` drops to keep it within `maxPx` pixels. A colour with
// `mottle`, or with `faces` (photographs of the tile: canvases, each one whole tile), fills each tile
// from those rather than flat; `bevel` eases the tiles' edges over that many inches; `relief` (0 to 1)
// roughens their faces.
function tileCanvas(r, ppi = 32, { repeat = 24, maxPx = 4096 } = {}) {
  const p = r.pattern, base = r.colour.hex, rough = r.colour.roughness ?? 0.3;
  const grout = r.grout.hex || shade(base, 0.9);
  const variation = Math.max(r.colour.variation || 0.025, p.variation || 0);
  let Pw, Ph;
  if (p.kind === "bond") {
    const rows = p.offset ? Math.round(1 / p.offset) : 1;
    Pw = p.w; Ph = p.h * rows;
    Pw *= Math.max(1, Math.round(repeat / Pw)); Ph *= Math.max(1, Math.round(repeat / Ph));
  } else if (p.kind === "herringbone") { Pw = Ph = 4 * p.w; }
  else if (p.kind === "hex") {
    Pw = p.w * 4; Ph = p.w * 2 / Math.sqrt(3) * 1.5 * 4;
    if (repeat > 24) { Pw *= Math.max(1, Math.round(repeat / Pw)); Ph *= Math.max(1, Math.round(repeat / Ph)); }
  }
  else if (p.kind === "slab") { Pw = Ph = 48; ppi = Math.min(ppi, 16); }
  else { Pw = p.w * 6; Ph = 12; }
  ppi = Math.min(ppi, maxPx / Math.max(Pw, Ph));
  const cw = Math.round(Pw * ppi), chh = Math.round(Ph * ppi), sx = cw / Pw, sy = chh / Ph;
  const c = canvas(cw, chh), m = canvas(cw, chh), rc = canvas(cw, chh), sh = canvas(cw, chh);
  const ctx = c.getContext("2d"), mx = m.getContext("2d"), rx = rc.getContext("2d"), shx = sh.getContext("2d");
  const g = Math.max((p.grout || 0) * ppi, 1) / 2;   // half a joint, in pixels
  ctx.fillStyle = grout; ctx.fillRect(0, 0, cw, chh);
  mx.fillStyle = "#000"; mx.fillRect(0, 0, cw, chh);
  rx.fillStyle = "#fff"; rx.fillRect(0, 0, cw, chh);
  const wrap = (v, P) => ((v % P) + P) % P;
  const tint = (seed, hex = base) => {
    const t = rng(seed), k = 1 + (t() - 0.5) * 2 * variation, hue = (t() - 0.5) * variation * 0.5;
    const [R, G, B] = hexRgb(hex);
    return rgbHex([R * k + hue, G * k, B * k - hue]);
  };
  // A polygon in inches, drawn at every offset of the repeat that touches the canvas: colour, height
  // mask (tile white, grout black) and roughness (the glaze; grout stays matte).
  const glaze = `rgb(${Math.round(rough * 255)},${Math.round(rough * 255)},${Math.round(rough * 255)})`;
  // What a tile's face is cut from: photographs of whole tiles, or a sheet of stone bigger than any tile.
  const longest = p.kind === "hex" ? p.w * 1.2 : Math.max(p.w || 0, p.h || 0);
  const faces = r.colour.faces || (r.colour.mottle ? [stoneCanvas(r.colour, ppi, Math.max(36, longest * 1.5))] : null);
  const whole = !!r.colour.faces, bevel = (r.colour.bevel || 0) * ppi;
  function face(cx, pts, seed, ox, oy) {
    const t = rng(seed + 7), src = faces[Math.floor(t() * faces.length)];
    const xs = pts.map(q => q[0]), ys = pts.map(q => q[1]);
    const w = (Math.max(...xs) - Math.min(...xs)) * sx, hgt = (Math.max(...ys) - Math.min(...ys)) * sy;
    // Turned so the face's long side lies along the tile's; a square tile of unbanded stone takes any quarter turn.
    const square = Math.abs(w - hgt) < 1, along = (w >= hgt) === (src.width >= src.height);
    const turn = square && !r.colour.band && !r.colour.directional ? Math.floor(t() * 4) : (along ? 0 : 1) + 2 * Math.floor(t() * 2);
    const [dw, dh] = turn % 2 ? [hgt, w] : [w, hgt], flip = t() < 0.5 ? -1 : 1;
    const [sw, sh2] = whole ? [src.width, src.height] : [dw, dh];
    const s0 = whole ? 0 : t() * (src.width - sw), s1 = whole ? 0 : t() * (src.height - sh2);
    cx.save(); cx.clip();
    cx.translate((Math.min(...xs) + ox) * sx + w / 2, chh - (Math.max(...ys) + oy) * sy + hgt / 2);
    cx.rotate(turn * Math.PI / 2); cx.scale(flip, 1);
    cx.drawImage(src, s0, s1, sw, sh2, -dw / 2 - 0.5, -dh / 2 - 0.5, dw + 1, dh + 1);
    cx.restore();
  }
  function poly(pts, seed, hex = base) {
    const col = tint(seed, hex), tone = (rng(seed)() - 0.5) * 2 * variation;
    for (const ox of [-Pw, 0, Pw]) for (const oy of [-Ph, 0, Ph]) {
      for (const [cx, fill] of [[ctx, col], [mx, "#fff"], [rx, glaze], [shx, "#fff"]]) {
        const wob = p.wobble ? rng(seed + 1) : null;
        cx.beginPath();
        pts.forEach(([x, y], i) => {
          const jx = wob ? (wob() - 0.5) * p.wobble * 2 * ppi : 0, jy = wob ? (wob() - 0.5) * p.wobble * 2 * ppi : 0;
          const X = (x + ox) * sx + jx, Y = chh - (y + oy) * sy + jy;
          i ? cx.lineTo(X, Y) : cx.moveTo(X, Y);
        });
        cx.closePath();
        if (cx === ctx && faces && hex === base) {
          face(cx, pts, seed, ox, oy);
          cx.fillStyle = tone > 0 ? `rgba(255,255,255,${tone})` : `rgba(0,0,0,${-tone})`;
        } else cx.fillStyle = fill;
        cx.fill();
        if (bevel && (cx === ctx || cx === mx)) {   // eased edges: the face falls away, and darkens, toward the joint
          cx.save(); cx.clip(); cx.lineJoin = "round";
          for (const [k, a] of [[2, 0.12], [1.3, 0.2], [0.6, 0.3]]) {
            cx.lineWidth = bevel * k; cx.strokeStyle = `rgba(0,0,0,${cx === mx ? a : a * 0.35})`; cx.stroke();
          }
          cx.restore();
        }
      }
    }
  }
  // A rectangle shrunk by half a joint on every side.
  const rect = (x0, y0, x1, y1, hex = base) => {
    const gx = g / sx, gy = g / sy;
    poly([[x0 + gx, y0 + gy], [x1 - gx, y0 + gy], [x1 - gx, y1 - gy], [x0 + gx, y1 - gy]],
         hash(wrap(x0, Pw), wrap(y0, Ph), x1 - x0), hex);
  };
  if (p.kind === "bond") {
    const rows = Math.round(Ph / p.h), cols = Math.round(Pw / p.w);
    for (let rI = 0; rI < rows; rI++) {
      const shift = ((rI * (p.offset || 0)) % 1) * p.w;
      for (let i = -1; i <= cols; i++) {   // a checkerboard's colour.alt takes every other tile
        const alt = r.colour.alt && ((i + rI) % 2 + 2) % 2 ? r.colour.alt : base;
        rect(shift + i * p.w, rI * p.h, shift + (i + 1) * p.w, (rI + 1) * p.h, alt);
      }
    }
  } else if (p.kind === "herringbone") {
    // Bricks n units long and one wide: a horizontal one at (k, k) and an upright one on it at (k, k + 1),
    // for every k, repeated every 2n units along x. The unit is the tile's width.
    const u = p.h, n = Math.round(p.w / p.h), period = 2 * n, P = Pw / u;
    for (let k = -2 * n - 2; k <= P + 2; k++) {
      for (let i = -2; i <= P / period + 1; i++) {
        const x = k + i * period;
        if (x < -2 * n || x > P + n) continue;
        rect(x * u, k * u, (x + n) * u, (k + 1) * u);
        rect(x * u, (k + 1) * u, (x + 1) * u, (k + 1 + n) * u);
      }
    }
  } else if (p.kind === "hex") {
    const W = p.w, R = W / Math.sqrt(3), dy = 1.5 * R, rows = Math.round(Ph / dy), cols = Math.round(Pw / W);
    const gg = g / sx;
    for (let j = -1; j <= rows; j++) for (let i = -1; i <= cols; i++) {
      const cx = i * W + (j % 2 ? W / 2 : 0), cy = j * dy, rr = R - gg * 2 / Math.sqrt(3);
      poly([0, 1, 2, 3, 4, 5].map(a => [cx + rr * Math.cos(Math.PI / 6 + a * Math.PI / 3), cy + rr * Math.sin(Math.PI / 6 + a * Math.PI / 3)]),
           hash(wrap(cx, Pw), wrap(cy, Ph), 3));
    }
  } else if (p.kind === "slab") {
    ctx.fillStyle = base; ctx.fillRect(0, 0, cw, chh);
    mx.fillStyle = "#fff"; mx.fillRect(0, 0, cw, chh);
    rx.fillStyle = glaze; rx.fillRect(0, 0, cw, chh);
    const veins = r.colour.veins || shade(base, 0.72), t = rng(hash(base.length, 5));
    const cloud = noise2(6, 6, 3), img = ctx.getImageData(0, 0, cw, chh), [R, G, B] = hexRgb(base);
    for (let y = 0; y < chh; y++) for (let x = 0; x < cw; x++) {
      const k = 1 + (cloud(x / cw * 6, y / chh * 6) - 0.5) * 0.06, i = (y * cw + x) * 4;
      img.data[i] = 255 * R * k; img.data[i + 1] = 255 * G * k; img.data[i + 2] = 255 * B * k;
    }
    ctx.putImageData(img, 0, 0);
    veinStrokes(ctx, Pw, Ph, sx, sy, ppi, veins, t);
  } else if (p.kind === "beadboard") {
    ctx.fillStyle = base; ctx.fillRect(0, 0, cw, chh);
    mx.fillStyle = "#fff"; mx.fillRect(0, 0, cw, chh);
    rx.fillStyle = glaze; rx.fillRect(0, 0, cw, chh);
    for (let x = 0; x < Pw; x += p.w) {
      ctx.fillStyle = shade(base, 0.7); ctx.fillRect(x * sx, 0, Math.max(1, 0.1 * sx), chh);
      ctx.fillStyle = shade(base, 1.06); ctx.fillRect((x + 0.1) * sx, 0, Math.max(1, 0.12 * sx), chh);
      mx.fillStyle = "#000"; mx.fillRect(x * sx, 0, Math.max(1, 0.12 * sx), chh);
    }
  }
  // Stone-look tiles (marble, travertine, slate): veins across the tiles, cut off at the grout.
  if (r.colour.veins && !faces && ["bond", "hex", "herringbone"].includes(p.kind)) {
    const v = canvas(cw, chh), vx = v.getContext("2d");
    veinStrokes(vx, Pw, Ph, sx, sy, ppi, r.colour.veins, rng(hash(base.length, Pw, 7)), Math.round(Pw * Ph / 64) + 4);
    vx.globalCompositeOperation = "destination-in"; vx.drawImage(sh, 0, 0);
    ctx.drawImage(v, 0, 0);
  }
  if (r.colour.relief) {   // the faces' fine relief, in the height mask only; the joints stay as deep
    const f = canvas(cw, chh), fx = f.getContext("2d");
    fx.fillStyle = fx.createPattern(reliefCanvas(), "repeat"); fx.fillRect(0, 0, cw, chh);
    mx.globalAlpha = 0.5 * r.colour.relief; mx.globalCompositeOperation = "multiply"; mx.drawImage(f, 0, 0);
    mx.globalAlpha = 1; mx.globalCompositeOperation = "source-over";
  }
  return { canvas: c, mask: m, rough: rc, Pw, Ph };
}

// Veins: `n` meandering strokes over a Pw by Ph repeat, wrapped at its edges; the first third heavier.
function veinStrokes(ctx, Pw, Ph, sx, sy, ppi, colour, t, n = 9) {
  ctx.strokeStyle = colour; ctx.lineCap = "round";
  const step = Math.min(1.2, Math.min(Pw, Ph) / 40);   // a vein runs 60 steps: shorter on a small repeat
  for (let v = 0; v < n; v++) {
    let x = t() * Pw, y = t() * Ph, a = (t() - 0.5) * 1.2 + (v % 2 ? 0.6 : -0.4);
    const pts = [[x, y]];
    for (let s = 0; s < 60; s++) { a += (t() - 0.5) * 0.5; x += Math.cos(a) * step; y += Math.sin(a) * step; pts.push([x, y]); }
    const heavy = v < n / 3, width = heavy ? 0.35 : 0.12;
    for (const ox of [-Pw, 0, Pw]) for (const oy of [-Ph, 0, Ph]) {
      ctx.globalAlpha = heavy ? 0.55 : 0.4; ctx.lineWidth = width * ppi;
      ctx.beginPath();
      pts.forEach(([px, py], i) => i ? ctx.lineTo((px + ox) * sx, (py + oy) * sy) : ctx.moveTo((px + ox) * sx, (py + oy) * sy));
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
}

// Granite and quartz: flecks on a 12" square. `dark` and `light` scale the base colour of the two
// kinds of fleck; `density` multiplies their number.
function speckleCanvas(hex, { density = 1, dark = 0.5, light = 1.7, size = 1.5 } = {}) {
  const W = 256, c = canvas(W, W), ctx = c.getContext("2d"), t = rng(42);
  ctx.fillStyle = hex; ctx.fillRect(0, 0, W, W);
  for (let i = 0; i < 1800 * density; i++) {
    const v = t();
    ctx.fillStyle = v < 0.55 ? shade(hex, dark) : v < 0.92 ? shade(hex, light) : shade(hex, light * 1.45);
    const s = 1 + t() * size;
    ctx.fillRect(t() * W, t() * W, s, s);
  }
  return c;
}

// Concrete: a 48" square of soft clouds and a few pinholes.
function concreteCanvas(hex) {
  const W = 384, c = canvas(W, W), ctx = c.getContext("2d"), img = ctx.createImageData(W, W), [R, G, B] = hexRgb(hex);
  const big = noise2(5, 5, 21), small = noise2(40, 40, 22);
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    const k = 1 + (big(x / W * 5, y / W * 5) - 0.5) * 0.14 + (small(x / W * 40, y / W * 40) - 0.5) * 0.05, i = (y * W + x) * 4;
    img.data[i] = 255 * R * k; img.data[i + 1] = 255 * G * k; img.data[i + 2] = 255 * B * k; img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const t = rng(23);
  for (let i = 0; i < 260; i++) { ctx.fillStyle = shade(hex, 0.7); ctx.beginPath(); ctx.arc(t() * W, t() * W, 0.4 + t() * 0.9, 0, 7); ctx.fill(); }
  return c;
}

// Butcher block: 1.5" strips 48" long, glued in rows with staggered end joints, grain along the strip.
const BLOCK_W = 48, BLOCK_H = 24, BLOCK_STRIP = 1.5;
function butcherCanvas(w) {
  const ppi = 8, W = BLOCK_W * ppi, H = BLOCK_H * ppi, c = canvas(W, H), ctx = c.getContext("2d");
  const img = ctx.createImageData(W, H), lo = hexRgb(w.light), hi = hexRgb(w.dark), t = rng(hash(w.id.length, 9));
  const rows = Math.round(BLOCK_H / BLOCK_STRIP), grain = noise2(24, 96, 31), fine = noise2(192, 48, 32);
  const strips = Array.from({ length: rows }, () => {
    const joints = [t() * BLOCK_W, t() * BLOCK_W].sort((a, b) => a - b);
    return { joints, tones: [t(), t(), t()].map(v => 0.15 + v * 0.7) };
  });
  for (let y = 0; y < H; y++) {
    const j = Math.min(rows - 1, Math.floor(y / H * rows)), st = strips[j], edge = (y / H * rows) % 1;
    for (let x = 0; x < W; x++) {
      const u = x / ppi, seg = u < st.joints[0] ? 0 : u < st.joints[1] ? 1 : 2;
      let k = st.tones[seg] + (grain(x / W * 24, y / H * 96) - 0.5) * 0.35 + (fine(x / W * 192, y / H * 48) - 0.5) * 0.2;
      if (edge < 0.04 || st.joints.some(q => Math.abs(u - q) < 0.06)) k += 0.35;   // the glue lines
      k = Math.min(1, Math.max(0, k));
      const i = (y * W + x) * 4;
      for (let n = 0; n < 3; n++) img.data[i + n] = 255 * (lo[n] + (hi[n] - lo[n]) * k);
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

const SLAB_GAIN = 0.75;
const OIL_CURVE = 1.7;   // APPROX: eyeballed against photographs of oiled soapstone
const MIRRORED_REPEAT = 1002;   // THREE.MirroredRepeatWrapping, which vendor/three-entry.js leaves out
// A countertop's texture and the size of its repeat in inches, or null for plain metal (and for a
// slab whose photograph hasn't decoded yet: it shows its colour until then).
const counterCache = {};
function counterTexture(ct) {
  if (counterCache[ct.id]) return counterCache[ct.id];
  let out = null;
  if (ct.look === "photo") {
    if (!slabCache[slabKey(ct)]) return null;
    out = { canvas: slabCache[slabKey(ct)], w: ct.w, h: ct.h, mirror: true };
  } else if (ct.look === "speckle") out = { canvas: speckleCanvas(ct.hex, { density: ct.density || 1, dark: ct.density ? 0.35 : 0.5, light: ct.density ? 1.25 : 1.7, size: ct.density ? 2.5 : 1.5 }), w: 12, h: 12 };
  else if (ct.look === "solid") out = { canvas: speckleCanvas(ct.hex, { density: 1.5, dark: 0.9, light: 1.07, size: 1 }), w: 12, h: 12 };
  else if (ct.look === "veined") {
    const t = tileCanvas({ pattern: { kind: "slab" }, colour: ct, grout: { hex: null } });
    out = { canvas: t.canvas, w: t.Pw, h: t.Ph };
  } else if (ct.look === "concrete") out = { canvas: concreteCanvas(ct.hex), w: 48, h: 48 };
  else if (ct.look === "butcher") out = { canvas: butcherCanvas(WOOD[ct.wood]), w: BLOCK_W, h: BLOCK_H };
  return counterCache[ct.id] = out;
}

// A slab sold as a product carries a photograph of its face (`photo`, a data URL) that spans `w` by
// `h` inches. It decodes once, into slabCache. A countertop and a backsplash stone (a tile colour)
// drawn from one slab, oiled or not, share it.
const slabCache = {}, slabLoads = {};
const slabKey = ct => (ct.oiled ? "oiled~" : "") + (ct.slab || ct.id);
function loadSlab(ct) {
  return slabLoads[slabKey(ct)] ||= new Promise((ok, fail) => {
    const im = new Image();
    im.onload = () => {
      const c = canvas(im.naturalWidth, im.naturalHeight), x = c.getContext("2d");
      x.drawImage(im, 0, 0);
      if (ct.oiled) {   // oil darkens soapstone's body far more than its pale veins: a curve, not a dimmer
        const img = x.getImageData(0, 0, c.width, c.height), d = img.data;
        for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) d[i + k] = 255 * Math.pow(d[i + k] / 255, OIL_CURVE);
        x.putImageData(img, 0, 0);
      }
      slabCache[slabKey(ct)] = c; ok(c);
    };
    im.onerror = fail;
    im.src = ct.photo;
  });
}

function counterChip(ct) {
  if (ct.photo) return `background-image:url(${ct.photo});background-size:cover;background-position:center` + (ct.oiled ? ";filter:brightness(.6) contrast(1.3)" : "");
  if (ct.look === "metal") return `background:linear-gradient(120deg,${shade(ct.hex, .8)},#fff 45%,${ct.hex} 60%,${shade(ct.hex, .7)})`;
  const t = counterTexture(ct), px = ct.look === "butcher" ? 4 : ct.look === "veined" || ct.look === "concrete" ? 1.5 : 6;
  return `background-image:url(${t.canvas.toDataURL()});background-size:${t.w * px}px ${t.h * px}px;background-position:center`;
}

// The colour that stands for a countertop in a legend.
const counterHex = ct => ct.look === "butcher" ? WOOD[ct.wood].light : ct.hex;

// Wood floors: planks laid in a repeat `a` inches along the run by `b` across, drawn from the wood
// texture with each plank cut from a random spot and toned a little lighter or darker, and a dark
// hairline between planks. Straight lay: rows of random lengths with staggered joints. Herringbone:
// as the tile's. `ns` runs the planks north-south (canvas v) rather than east-west (u).
const PLANK_PPI = 16;
function plankTexture(f, ns) {
  const ppi = PLANK_PPI, w = f.w, t = rng(hash(w, f.id.length, 3)), rects = [];
  let A, B;
  if (f.lay === "herringbone") {
    const n = Math.round(f.l / w), period = 2 * n;
    A = B = 4 * f.l;
    const P = A / w;
    for (let k = -2 * n - 2; k <= P + 2; k++) for (let i = -2; i <= P / period + 1; i++) {
      const x = k + i * period;
      if (x < -2 * n || x > P + n) continue;
      rects.push([x * w, k * w, (x + n) * w, (k + 1) * w, true]);
      rects.push([x * w, (k + 1) * w, (x + 1) * w, (k + 1 + n) * w, false]);
    }
  } else {
    A = 96; const rows = Math.max(2, Math.round(36 / w)); B = rows * w;
    for (let r = 0; r < rows; r++) {
      const start = t() * A;
      for (let a = start; a < start + A - 1e-6;) {
        const left = start + A - a;
        let len = f.min_l + t() * (f.max_l - f.min_l);
        if (left - len < f.min_l / 2) len = left;
        rects.push([a, r * w, a + len, (r + 1) * w, true]);
        a += len;
      }
    }
  }
  // The wood, 12" by 96" with the grain along its length, upright (V) and turned (H).
  const wc = woodCache[f.id] ||= woodCanvas(f);
  const V = canvas(12 * ppi, 96 * ppi), vx = V.getContext("2d");
  vx.drawImage(wc, 0, 0, 12 * ppi, 48 * ppi); vx.drawImage(wc, 0, 48 * ppi, 12 * ppi, 48 * ppi);
  const H = canvas(96 * ppi, 12 * ppi), hx = H.getContext("2d");
  hx.translate(0, 12 * ppi); hx.rotate(-Math.PI / 2); hx.drawImage(V, 0, 0);
  const [Pw, Ph] = ns ? [B, A] : [A, B];
  const c = canvas(Math.round(Pw * ppi), Math.round(Ph * ppi)), ctx = c.getContext("2d");
  const m = canvas(c.width, c.height), mx = m.getContext("2d");
  ctx.fillStyle = shade(f.dark, 0.55); ctx.fillRect(0, 0, c.width, c.height);
  mx.fillStyle = "#000"; mx.fillRect(0, 0, c.width, c.height);
  const seam = 0.6;   // pixels trimmed off each plank's edges
  for (const [a0, b0, a1, b1, alongA] of rects) {
    const [x0, y0, x1, y1] = ns ? [b0, a0, b1, a1] : [a0, b0, a1, b1];
    const grainX = alongA !== ns, len = grainX ? x1 - x0 : y1 - y0, wid = grainX ? y1 - y0 : x1 - x0;
    const sl = t() * (96 - len) * ppi, sw = t() * (12 - wid) * ppi, tone = (t() - 0.5) * 0.16;
    for (const ox of [-Pw, 0, Pw]) for (const oy of [-Ph, 0, Ph]) {
      const dx = (x0 + ox) * ppi + seam, dy = (y0 + oy) * ppi + seam;
      const dw = (x1 - x0) * ppi - 2 * seam, dh = (y1 - y0) * ppi - 2 * seam;
      if (dx > c.width || dy > c.height || dx + dw < 0 || dy + dh < 0) continue;
      if (grainX) ctx.drawImage(H, sl, sw, dw, dh, dx, dy, dw, dh);
      else ctx.drawImage(V, sw, sl, dw, dh, dx, dy, dw, dh);
      ctx.fillStyle = tone > 0 ? `rgba(255,255,255,${tone})` : `rgba(0,0,0,${-tone})`;
      ctx.fillRect(dx, dy, dw, dh);
      mx.fillStyle = "#fff"; mx.fillRect(dx, dy, dw, dh);
    }
  }
  return { canvas: c, mask: m, w: Pw, h: Ph };
}

// A floor's texture: its canvas, a height mask where it has joints, and its repeat in inches.
// A tile floor's repeat runs to FLOOR_REPEAT inches each way, so the eye doesn't find the same tile
// twice across a room; `chip` asks for the small, coarse one a swatch needs. The room's textures are
// big, so only the last few are kept.
const floorCache = new Map(), FLOOR_REPEAT = 96, FLOOR_KEPT = 4;
function floorTexture(f, ns = false, chip = false) {
  chip &&= f.look === "tile";
  const key = f.id + (ns ? "~ns" : "") + (chip ? "~chip" : "");
  if (floorCache.has(key)) return floorCache.get(key);
  let out;
  if (f.look === "plank") out = plankTexture(f, ns);
  else if (f.look === "tile") {
    const t = tileCanvas({ pattern: f.pattern, colour: { ...f, faces: faceCache[f.id] }, grout: { hex: f.grout } },
                         chip ? 6 : 24, chip ? { repeat: 48 } : { repeat: FLOOR_REPEAT, maxPx: 2048 });
    out = { canvas: t.canvas, mask: t.mask, rough: t.rough, w: t.Pw, h: t.Ph };
  } else if (f.look === "concrete") out = { canvas: concreteCanvas(f.hex), w: 48, h: 48 };
  else out = { canvas: speckleCanvas(f.hex, f.density ? { density: f.density, dark: 0.7, light: 1.25, size: 2.5 } : { density: 2, dark: 0.85, light: 1.12, size: 1.5 }), w: 12, h: 12 };
  if (f.look === "tile" && !chip) {
    const big = [...floorCache.keys()].filter(k => !k.endsWith("~chip") && FLOOR[k.split("~")[0]].look === "tile");
    for (const k of big.slice(0, Math.max(0, big.length - FLOOR_KEPT + 1))) floorCache.delete(k);
  }
  floorCache.set(key, out);
  return out;
}

// A floor sold as a product carries photographs of its tiles (`photos`: data URLs, each one whole
// tile). They decode once, into faceCache; until then the floor is drawn from its colour alone.
const faceCache = {}, faceLoads = {};
function loadFaces(f) {
  return faceLoads[f.id] ||= Promise.all(f.photos.map(src => new Promise((ok, fail) => {
    const im = new Image();
    im.onload = () => { const c = canvas(im.naturalWidth, im.naturalHeight); c.getContext("2d").drawImage(im, 0, 0); ok(c); };
    im.onerror = fail;
    im.src = src;
  }))).then(cs => { faceCache[f.id] = cs; for (const k of [...floorCache.keys()]) if (k.split("~")[0] === f.id) floorCache.delete(k); });
}

const chipCache = {};
function floorChip(f) {
  if (chipCache[f.id]) return chipCache[f.id];
  if (f.photos) return chipCache[f.id] = `background-image:url(${f.photos[0]});background-size:cover;background-position:center`;
  const t = floorTexture(f, false, true), px = f.look === "plank" ? (f.lay === "herringbone" ? 1.2 : 1.4) : f.look === "concrete" ? 1.5 : f.look === "tile" ? 1.2 : 6;
  return chipCache[f.id] = `background-image:url(${t.canvas.toDataURL()});background-size:${t.w * px}px ${t.h * px}px;background-position:center`;
}

const floorHex = f => f.hex || f.light;

// A floor that looks different turned a quarter has a run: what runs (the words for the switch), and
// how far its texture turns for each way. Straight planks are laid north-south by plankTexture itself
// (turn 0). Herringbone is drawn with its points on the repeat's diagonal, so it turns an eighth either
// way to point east-west or north-south, as it is usually laid. A tile turns a quarter when its long
// side, its rows or its grain have a direction; a square, stacked, ungrained tile has none.
function floorRun(f) {
  const p = f.pattern;
  if (f.look === "plank") return f.lay === "herringbone" ? "Herringbone points" : "Planks run";
  if (f.look !== "tile") return null;
  if (p.kind === "herringbone") return "Herringbone points";
  if (p.kind === "hex") return "Rows run";
  if (p.kind === "bond") return p.w !== p.h ? "Long sides run" : p.offset ? "Rows run" : f.directional ? "Grain runs" : null;
  return null;
}
function floorTurn(f, ns) {
  if (!floorRun(f)) return 0;
  if (f.lay === "herringbone" || f.pattern?.kind === "herringbone") return (ns ? -1 : 1) * Math.PI / 4;   // its zigzag runs down-right on the canvas: south-east, unturned
  return f.look === "plank" || !ns ? 0 : Math.PI / 2;
}

// ---- scene -----------------------------------------------------------------------------------------------

const THREE = window.THREE;
const view = $("#view");
const renderer = new THREE.WebGLRenderer({ canvas: view, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.0;
const scene = new THREE.Scene();
scene.background = new THREE.Color("#f4f3ef");
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new window.RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.55;
const sky = new THREE.HemisphereLight(0xffffff, 0xb9b2a4, 1.3);
sky.position.set(0, 0, 1);   // Z is up here, not three.js's Y
scene.add(sky);
const sun = new THREE.DirectionalLight(0xffffff, 1.1);
sun.position.set(-0.4, -0.7, 1);
scene.add(sun);
const fill = new THREE.DirectionalLight(0xffffff, 0.45);
fill.position.set(0.6, 0.5, 0.6);
scene.add(fill);
// Shade under things: a light straight down that casts shadows, and its negative that doesn't. In the
// open the two cancel, so every colour is lit as it was; under a counter's overhang, a toe kick or a
// stool only the negative arrives, and the floor there darkens. Straight down, so the walls throw no
// shadow across the room and upright faces are left alone.
const SHADE = 1.2;
const top = new THREE.DirectionalLight(0xffffff, SHADE), untop = new THREE.DirectionalLight(0xffffff, -SHADE);
top.castShadow = true;
top.shadow.mapSize.set(2048, 2048);
top.shadow.radius = 6;
top.shadow.bias = -0.0005;
untop.target = top.target;
scene.add(top, untop, top.target);
renderer.shadowMap.enabled = true;
renderer.shadowMap.autoUpdate = false;   // one pass at the start, and again when a part moves

const camera = new THREE.PerspectiveCamera(40, 1, 1, 6000);
camera.up.set(0, 0, 1);
const controls = new window.OrbitControls(camera, view);
controls.enableDamping = true;
controls.dampingFactor = 0.12;
controls.screenSpacePanning = true;
let lens = 24;

const maxAniso = renderer.capabilities.getMaxAnisotropy();

function b64(s, Type) {
  const bin = atob(s), bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Type(bytes.buffer);
}

// UVs in inches, on the plane each face most nearly lies in: tile and grain come out the right size.
function planarUV(g) {
  const pos = g.attributes.position, nor = g.attributes.normal, uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const ax = Math.abs(nor.getX(i)), ay = Math.abs(nor.getY(i)), az = Math.abs(nor.getZ(i));
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (az >= ax && az >= ay) { uv[2 * i] = x; uv[2 * i + 1] = y; }
    else if (ax >= ay) { uv[2 * i] = nor.getX(i) > 0 ? y : -y; uv[2 * i + 1] = z; }
    else { uv[2 * i] = nor.getY(i) > 0 ? -x : x; uv[2 * i + 1] = z; }
  }
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
}

const S = D.scene, surfaceMats = {}, modelMats = {};
function modelMaterial(name) {
  if (modelMats[name]) return modelMats[name];
  const m = S.materials[name];
  const mat = new THREE.MeshStandardMaterial({ color: m.hex, roughness: m.roughness, metalness: m.metalness, side: THREE.DoubleSide });
  if (name === "glass") Object.assign(mat, { transparent: true, opacity: 0.28, depthWrite: false });
  if (m.texture === "granite") {
    mat.map = texture(speckleCanvas(m.hex), 12, 12);
    mat.roughness = Math.max(m.roughness, 0.4);   // without Blender's clear coat, a sharp highlight reads as a hot spot
    mat.color.set("#ffffff");
  }
  return modelMats[name] = mat;
}
for (const s of SURFACES) surfaceMats[s.key] = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide });

// One texture per canvas and turn (radians, about the model's origin), shared by every surface drawn
// from it (the Entryway floor following the Kitchen's) and freed when the last lets go.
const textures = new Map();
function texture(c, w, h, srgb = true, turn = 0) {
  if (!textures.has(c)) textures.set(c, new Map());
  let t = textures.get(c).get(turn);
  if (!t) {
    t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(1 / w, 1 / h);
    t.rotation = turn;
    t.anisotropy = maxAniso;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.userData = { canvas: c, turn, users: 0 };
    textures.get(c).set(turn, t);
  }
  t.userData.users++;
  return t;
}

// ---- parts that open ---------------------------------------------------------------------------------
// Each moving part is a group whose matrix is its Motion at t (0 shut, 1 open): a swing of `angle` degrees
// about `axis` through `pivot` (the vertical through (x, y), or a horizontal line for an oven door that drops
// open), then a `slide`. A part that does both (a pocket door) swings first.
const PARTS = S.parts || [], OPENABLES = S.openables || [];
const partGroups = [], solidMeshes = [], partOwner = {}, optionMeshes = [];
// What a ray can hit: the meshes the options show.
const hittable = () => solidMeshes.filter(m => m.visible);
OPENABLES.forEach((o, i) => { o.t = 0; o.goal = 0; for (const p of o.parts) partOwner[p] = i; });
function partGroup(i) {
  if (!partGroups[i]) {
    const g = new THREE.Group();
    g.matrixAutoUpdate = false;
    scene.add(g);
    partGroups[i] = g;
  }
  return partGroups[i];
}
function motionMatrix(m, t, out) {
  const both = m.angle && m.pivot && m.slide.some(v => v);
  const ts = both ? Math.min(1, 2 * t) : t, tl = both ? Math.max(0, 2 * t - 1) : t;
  out.identity();
  if (m.pivot && m.angle) {
    const a = m.angle * ts * Math.PI / 180, axis = m.axis || "z";
    const [p, q] = m.pivot;
    const at = axis === "z" ? [p, q, 0] : axis === "x" ? [0, p, q] : [p, 0, q];
    const turn = axis === "z" ? new THREE.Matrix4().makeRotationZ(a)
      : axis === "x" ? new THREE.Matrix4().makeRotationX(a) : new THREE.Matrix4().makeRotationY(a);
    out.makeTranslation(-at[0], -at[1], -at[2])
      .premultiply(turn)
      .premultiply(new THREE.Matrix4().makeTranslation(at[0], at[1], at[2]));
  }
  out.premultiply(new THREE.Matrix4().makeTranslation(m.slide[0] * tl, m.slide[1] * tl, m.slide[2] * tl));
  return out;
}
function placeParts(o) {
  const e = o.t < 0.5 ? 2 * o.t * o.t : 1 - 2 * (1 - o.t) * (1 - o.t);   // ease in and out
  for (const p of o.parts) {
    const g = partGroups[p];
    if (!g) continue;
    motionMatrix(PARTS[p], e, g.matrix);
    g.matrixWorldNeedsUpdate = true;
  }
  renderer.shadowMap.needsUpdate = true;   // an open front moves its shadow
}

for (const b of S.buckets) {
  const q = b64(b.pos, Uint16Array), pos = new Float32Array(q.length);
  for (let i = 0; i < q.length; i++) pos[i] = S.origin[i % 3] + q[i] / S.quantum;
  let g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setIndex(new THREE.BufferAttribute(b64(b.idx, b.idx32 ? Uint32Array : Uint16Array), 1));
  if (!b.smooth) g = g.toNonIndexed();
  g.computeVertexNormals();
  planarUV(g);
  const mat = b.surface ? surfaceMats[b.surface] : modelMaterial(b.material);
  const mesh = new THREE.Mesh(g, mat);
  if (b.surface) mesh.userData.surface = b.surface;   // so a click on it can open its finish
  if (b.material === "glass") mesh.renderOrder = 1;
  else { mesh.castShadow = mesh.receiveShadow = true; solidMeshes.push(mesh); }
  if (b.when) { mesh.userData.when = b.when; optionMeshes.push(mesh); }
  if (b.part === null || b.part === undefined) scene.add(mesh);
  else { mesh.userData.part = b.part; partGroup(b.part).add(mesh); }
}
{ // The top light's shadow camera, fitted to the model.
  const [x0, y0, z0] = S.origin, [w, d, hgt] = S.size, cam = top.shadow.camera;
  top.target.position.set(x0 + w / 2, y0 + d / 2, z0);
  top.position.set(x0 + w / 2 + 0.03 * hgt, y0 + d / 2 + 0.05 * hgt, z0 + hgt + 10);
  untop.position.copy(top.position);
  Object.assign(cam, { left: -w / 2 - 10, right: w / 2 + 10, bottom: -d / 2 - 10, top: d / 2 + 10, near: 1, far: hgt + 30 });
  cam.updateProjectionMatrix();
  renderer.shadowMap.needsUpdate = true;
}

// Show the solids of the combination chosen: a bucket's `when` lists products of option values, any of which
// shows it.
function applyOptions() {
  for (const m of optionMeshes) m.visible = m.userData.when.some(w => Object.entries(w).every(([k, vs]) => vs.includes(state[k])));
  renderer.shadowMap.needsUpdate = true;
  needsRender = true;
}

function dispose(mat) {
  for (const k of ["map", "roughnessMap", "bumpMap"]) if (mat[k]) {
    const t = mat[k];
    if (!t.userData.canvas || --t.userData.users <= 0) {
      const byTurn = textures.get(t.userData.canvas);
      byTurn?.delete(t.userData.turn);
      if (byTurn && !byTurn.size) textures.delete(t.userData.canvas);
      t.dispose();
    }
    mat[k] = null;
  }
}

// A stone drawn from a slab's photograph (a countertop, or a backsplash's full-height slab): its colour
// until the photograph decodes, then the photograph, repeated mirrored so a run longer than the slab
// shows no seam and, like a floor's, held back a little against the room's generous light. `still`
// says whether the surface still wants this stone when the photograph arrives. False for a stone
// without a photograph.
function slabMaterial(s, mat, ct, still) {
  if (!ct.photo) return false;
  const c = slabCache[slabKey(ct)];
  if (!c) {
    loadSlab(ct).then(() => { if (still()) applySurface(s); });
    mat.color.set(ct.hex);
    return true;
  }
  mat.map = texture(c, ct.w, ct.h);
  mat.map.wrapS = mat.map.wrapT = MIRRORED_REPEAT;
  mat.color.setScalar(SLAB_GAIN);
  return true;
}

// What each surface's material was last drawn from, so loading a whole look redraws only what differs.
const woodCache = {}, applied = {};
function applySurface(s) {
  const r = current(s), mat = surfaceMats[s.key];
  applied[s.key] = stateOf(s);
  dispose(mat);
  Object.assign(mat, { metalness: 0, bumpScale: 1, envMapIntensity: 1 });
  mat.color.set("#ffffff");
  if (r.kind === "paint") {
    mat.color.set(r.colour.hex);
    mat.roughness = s.paint_roughness;
  } else if (r.kind === "wood") {
    const c = woodCache[r.wood.id] ||= woodCanvas(r.wood);
    mat.map = texture(c, WOOD_W, WOOD_H);
    mat.roughness = r.wood.roughness;
  } else if (r.kind === "metal") {
    mat.color.set(r.metal.hex);
    mat.metalness = r.metal.metalness;
    mat.roughness = r.metal.roughness;
    mat.envMapIntensity = 1.6;
  } else if (r.kind === "counter") {
    const ct = r.counter;
    if (!slabMaterial(s, mat, ct, () => current(s).counter === ct)) {
      const t = counterTexture(ct);
      if (t) mat.map = texture(t.canvas, t.w, t.h);
      else mat.color.set(ct.hex);
    }
    mat.metalness = ct.look === "metal" ? 1 : 0;
    mat.roughness = ct.look === "butcher" ? WOOD[ct.wood].roughness : ct.roughness;
    if (ct.look === "metal") mat.envMapIntensity = 1.6;
  } else if (r.kind === "floor") {
    const f = r.floor;
    if (f.photos && !faceCache[f.id]) loadFaces(f).then(() => { if (current(s).floor === f) applySurface(s); });
    // Only straight planks draw a texture of their own north-south; the rest turn the one texture.
    const t = floorTexture(f, r.ns && f.look === "plank" && f.lay !== "herringbone"), turn = floorTurn(f, r.ns);
    mat.map = texture(t.canvas, t.w, t.h, true, turn);
    mat.roughness = f.look === "tile" ? 1 : f.roughness;
    // The room's light is generous to a floor: a photograph is held back so the open floor shows the
    // colours the maker's swatch does (measured on screen against the photographs' mean).
    if (f.photos) mat.color.setScalar(0.6);
    if (t.rough) mat.roughnessMap = texture(t.rough, t.w, t.h, false, turn);
    if (t.mask) { mat.bumpMap = texture(t.mask, t.w, t.h, false, turn); mat.bumpScale = 0.5; }
  } else if (r.kind === "tile" && r.pattern.kind === "slab" && r.colour.photo) {
    const c = r.colour;
    slabMaterial(s, mat, c, () => { const n = current(s); return n.kind === "tile" && n.pattern.kind === "slab" && n.colour === c; });
    mat.roughness = c.roughness;
  } else if (r.kind === "tile") {
    const t = tileCanvas(r);
    mat.map = texture(t.canvas, t.Pw, t.Ph);
    mat.roughness = 1;
    mat.roughnessMap = texture(t.rough, t.Pw, t.Ph, false);
    mat.bumpMap = texture(t.mask, t.Pw, t.Ph, false);
    mat.bumpScale = 0.6;
  }
  mat.needsUpdate = true;
  needsRender = true;
}

function fov() {
  const a = camera.aspect, half = Math.atan(18 / lens / Math.max(a, 1));
  return 2 * half * 180 / Math.PI;
}

function setView(v) {
  camera.position.set(...v.eye);
  controls.target.set(...v.target);
  lens = v.lens;
  camera.fov = fov();
  camera.updateProjectionMatrix();
  controls.update();
  needsRender = true;
}

function resize() {
  const w = view.clientWidth, hgt = view.clientHeight;
  if (!w || !hgt) return;
  renderer.setSize(w, hgt, false);
  camera.aspect = w / hgt;
  camera.fov = fov();
  camera.updateProjectionMatrix();
  needsRender = true;
}

let needsRender = true;
controls.addEventListener("change", () => { needsRender = true; });
let lastTime = 0;
function frame(now = 0) {
  const dt = Math.min(0.05, (now - lastTime) / 1000 || 0);
  lastTime = now;
  if (fly) flyStep(now);
  if (pulse) pulseStep(now);
  controls.update();
  for (const o of OPENABLES) {
    if (o.t === o.goal) continue;
    const step = dt / (o.parts.some(p => PARTS[p].angle && PARTS[p].slide.some(v => v)) ? 1.1 : 0.6);
    o.t = o.goal > o.t ? Math.min(o.goal, o.t + step) : Math.max(o.goal, o.t - step);
    placeParts(o);
    needsRender = true;
  }
  if (needsRender) {
    renderer.render(scene, camera);
    placeLabels();
    needsRender = false;
  }
  requestAnimationFrame(frame);
}


// ---- the page's own memory -----------------------------------------------------------------------------
// The page may be opened from file://, emailed, or sit in a sandboxed frame, where localStorage, the
// clipboard and history can each be refused. Then what it would keep lives in memory for the visit.

const KEEP = `palette-app:${D.title}:${OFFERED.map(s => s.key).join(",")}`, memo = {};
function recall(name, fallback) {
  try { const v = localStorage.getItem(`${KEEP}:${name}`); if (v != null) return JSON.parse(v); } catch (e) { /* refused */ }
  return name in memo ? memo[name] : fallback;
}
function keep(name, value) {
  memo[name] = value;
  try { localStorage.setItem(`${KEEP}:${name}`, JSON.stringify(value)); } catch (e) { /* refused, or full: memory has it */ }
}
const media = q => { try { return matchMedia(q).matches; } catch (e) { return false; } };
const REDUCED = media("(prefers-reduced-motion: reduce)"), TOUCH = media("(hover: none)");
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

// ---- labels, opening and the contents card ---------------------------------------------------------------

let showLabels = false, cardFor = null, fly = null, mode = "finishes";
const labelEls = [], ray = new THREE.Raycaster(), tmp = new THREE.Vector3();
let hiddenBy = new Set(), occludeTimer = 0;

function setOpen(i, open) {
  const o = OPENABLES[i];
  o.goal = open ? 1 : 0;
  if (open) cardFor = i;
  else if (cardFor === i) cardFor = null;
  syncOpenUI();
  needsRender = true;
}
function toggle(i) { setOpen(i, OPENABLES[i].goal !== 1); }
function closeAll() { OPENABLES.forEach((o, i) => { if (o.goal) setOpen(i, false); }); cardFor = null; syncOpenUI(); }

function syncOpenUI() {
  const any = OPENABLES.some(o => o.goal === 1);
  $("#close-all").hidden = !any;
  OPENABLES.forEach((o, i) => {
    labelEls[i]?.classList.toggle("open", o.goal === 1);
    $(`#cabinet-list [data-i="${i}"]`)?.classList.toggle("open", o.goal === 1);
  });
  const card = $("#card");
  if (cardFor === null) { card.hidden = true; return; }
  const o = OPENABLES[cardFor];
  $("h3", card).textContent = `${o.key} · ${o.title}`;
  $("p", card).textContent = o.text || "";
  // What to do next, either way round: shut it, and the other job (its finish, or the list of cabinets).
  const fin = finishOf(o), i = cardFor;
  $(".next", card).replaceChildren(...[
    o.parts.length && o.goal === 1 ? h("button", { type: "button", onclick: () => setOpen(i, false) }, "Close it") : null,
    mode === "cabinets"
      ? fin && h("button", { type: "button", title: `Choose the finish of the ${labelOf(fin).toLowerCase()}`,
                             onclick: () => { openSurface(fin.key); glow(fin); arrive(); } },
                 h("span", { class: "chip mini", style: chipStyle(current(fin)) }), "Change finish")
      : h("button", { type: "button", onclick: () => setMode("cabinets") }, "All cabinets")].filter(Boolean));
  card.hidden = false;
}

// The finish an openable's front wears, as offered: the surface of its largest moving piece.
function finishOf(o) {
  let best = null, size = 0;
  for (const m of solidMeshes) {
    if (!o.parts.includes(m.userData.part)) continue;
    const s = offered(m.userData.surface);
    if (!s) continue;
    if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
    const d = m.geometry.boundingBox.getSize(tmp).length();
    if (d > size) { size = d; best = s; }
  }
  return best;
}
// The surface to edit for a key from the model: the one it follows when joined, and none when it is fixed.
function offered(key) {
  let s = BY_KEY[key];
  if (s?.same_as && same[s.key]) s = BY_KEY[s.same_as];
  return s && !s.fixed ? s : null;
}

// A label shows when its front faces the camera and, once the view settles, nothing solid stands between.
function placeLabels() {
  if (!showLabels) return;
  const w = view.clientWidth, hgt = view.clientHeight, cam = camera.position;
  OPENABLES.forEach((o, i) => {
    const el = labelEls[i], [ax, ay, az] = o.anchor;
    const facing = (cam.x - ax) * o.facing[0] + (cam.y - ay) * o.facing[1] > 0;
    tmp.set(ax, ay, az).project(camera);
    const onScreen = tmp.z < 1 && Math.abs(tmp.x) < 1.05 && Math.abs(tmp.y) < 1.05;
    const show = facing && onScreen && !hiddenBy.has(i);
    el.style.display = show ? "" : "none";
    if (show) el.style.transform = `translate(${(tmp.x + 1) / 2 * w}px, ${(1 - tmp.y) / 2 * hgt}px) translate(-50%, -50%)`;
  });
  clearTimeout(occludeTimer);
  occludeTimer = setTimeout(occlude, 180);
}
function occlude() {
  if (!showLabels) return;
  const cam = camera.position, next = new Set();
  scene.updateMatrixWorld();
  OPENABLES.forEach((o, i) => {
    tmp.set(...o.anchor);
    const dist = cam.distanceTo(tmp);
    ray.set(cam, tmp.clone().sub(cam).normalize());
    ray.far = dist;
    const hit = ray.intersectObjects(hittable(), false)[0];
    if (hit && hit.distance < dist - 3 && !OPENABLES[i].parts.includes(hit.object.userData.part)) next.add(i);
  });
  const changed = next.size !== hiddenBy.size || [...next].some(i => !hiddenBy.has(i));
  hiddenBy = next;
  if (changed) { needsRender = true; }
}

function setLabels(on) {
  showLabels = on;
  $("#labels").hidden = !on;
  hiddenBy = new Set();
  needsRender = true;
}

// The first solid under a point on the canvas.
function hitAt(e) {
  const r = view.getBoundingClientRect();
  const p = new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1);
  ray.setFromCamera(p, camera);
  ray.far = Infinity;
  scene.updateMatrixWorld();
  return ray.intersectObjects(hittable(), false)[0];
}

// A click (not a drag) on the model: in Finishes it opens the finish clicked, in Cabinets it opens the
// front. Either way a tag at the click names what was hit and offers the other job (open this cabinet,
// change this finish), so neither mode hides the other. A drag turns the view, and the hint that says so
// has done its job.
function wireClicks() {
  let down = null;
  view.addEventListener("pointerdown", e => { down = [e.clientX, e.clientY]; hideTag(); });
  view.addEventListener("wheel", () => { dragged(); hideTag(); }, { passive: true });
  view.addEventListener("pointerup", e => {
    if (!down) return;
    const moved = Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4;
    down = null;
    if (moved) { dragged(); return; }
    const obj = hitAt(e)?.object;
    if (!obj) return;
    const i = partOwner[obj.userData.part], s = offered(obj.userData.surface);
    if (mode === "finishes") {
      if (!selectFromModel(obj) && i === undefined) return;
      const o = OPENABLES[i];
      showTag(e, s, s && `Finish options ${STACKED() ? "below ↓" : "on the right →"}`,
        o && [`${o.goal === 1 ? "Close" : "Open"} ${o.key}`, () => toggle(i),
              o.title.charAt(0) + o.title.slice(1).toLowerCase()]);
    } else if (i !== undefined) toggle(i);
    else if (s) showTag(e, s, null, ["Change finish", () => { openSurface(s.key); glow(s); arrive(); }]);
  });
}

// The tag: a small note in the model where it was clicked, with what was hit and at most one thing to do
// about it. It goes on the next press, turn or Escape, and by itself after a moment unless pointed at.
const STACKED = () => media("(max-width: 760px)");   // the panel is under the model, not beside it
let tagTimer = 0;
function showTag(e, s, note, action) {
  const tag = $("#tag"), stage = $("#stage").getBoundingClientRect();
  const stay = () => { clearTimeout(tagTimer); tagTimer = setTimeout(hideTag, action ? 6000 : 2200); };
  tag.replaceChildren(...[
    s && h("span", { class: "chip mini", style: chipStyle(current(s)) }),
    h("span", { class: "what" }, h("b", {}, s ? labelOf(s) : action[2]), note ? h("span", { class: "small" }, note) : null),
    action && h("button", { type: "button", onclick: () => { hideTag(); action[1](); } }, action[0])].filter(Boolean));
  tag.onpointerenter = () => clearTimeout(tagTimer);
  tag.onpointerleave = stay;
  tag.hidden = false;
  tag.classList.remove("on");
  // beside the click, on whichever side has room, and never over the point itself
  const w = tag.offsetWidth, hgt = tag.offsetHeight, x = e.clientX - stage.left, y = e.clientY - stage.top;
  const left = x + 14 + w > stage.width - 8 ? x - 14 - w : x + 14, top = y + 14 + hgt > stage.height - 8 ? y - 14 - hgt : y + 14;
  tag.style.left = `${Math.max(8, left)}px`;
  tag.style.top = `${Math.max(8, top)}px`;
  void tag.offsetWidth;
  tag.classList.add("on");
  stay();
}
function hideTag() {
  clearTimeout(tagTimer);
  $("#tag").hidden = true;
}
// The panel says it has changed: for a finish opened from the model, where the eye is not on the panel.
function arrive() {
  const box = $("#finishes");
  box.classList.remove("arrive");
  void box.offsetWidth;
  box.classList.add("arrive");
}
function dragged() {
  if ($("#hint").classList.contains("gone")) return;
  $("#hint").classList.add("gone");
  keep("dragged", true);
}

// Fly the camera to stand in front of an openable, then open it. It stands back up to `GO_BACK`, nearer
// where something (the refrigerator across an aisle) is closer than that, and higher the nearer it is, so
// it looks down into an open drawer instead of at the back of whatever stands behind it.
const GO_BACK = 72, GO_MIN = 26, GO_ROOM = 8;
function roomBehind(o, z) {
  const [ax, ay] = o.anchor, [fx, fy] = o.facing;
  ray.set(new THREE.Vector3(ax + fx, ay + fy, z), new THREE.Vector3(fx, fy, 0));
  ray.far = GO_BACK + GO_ROOM;
  scene.updateMatrixWorld();
  const hit = ray.intersectObjects(hittable(), false).find(h => !o.parts.includes(h.object.userData.part));
  return hit ? hit.distance + 1 : Infinity;
}
function goTo(i) {
  const o = OPENABLES[i], [ax, ay, az] = o.anchor, [fx, fy] = o.facing;
  let z = Math.max(46, Math.min(az + 12, 66));
  const room = Math.min(roomBehind(o, z), roomBehind(o, az));
  const back = Math.max(GO_MIN, Math.min(GO_BACK, room - GO_ROOM));
  if (back < GO_BACK) z = Math.min(72, z + (GO_BACK - back) * 0.4);
  const eye = new THREE.Vector3(ax + fx * back, ay + fy * back, z);
  const target = new THREE.Vector3(ax - fx * 6, ay - fy * 6, az);
  fly = { t0: performance.now(), eye0: camera.position.clone(), tgt0: controls.target.clone(), eye, target,
          then: () => setOpen(i, true) };
}
function flyStep(now) {
  const k = Math.min(1, (now - fly.t0) / 700), e = k < 0.5 ? 2 * k * k : 1 - 2 * (1 - k) * (1 - k);
  camera.position.lerpVectors(fly.eye0, fly.eye, e);
  controls.target.lerpVectors(fly.tgt0, fly.target, e);
  needsRender = true;
  if (k === 1) { const then = fly.then; fly = null; then(); }
}

function wireOpenables() {
  if (!OPENABLES.length) return;
  $("#modes").hidden = false;
  const box = $("#labels");
  OPENABLES.forEach((o, i) => {
    const el = h("button", { type: "button", title: `${o.title}${o.parts.length ? " · click to open" : ""}`,
                              class: o.parts.length ? "" : "mute", onclick: () => o.parts.length ? toggle(i) : (cardFor = i, syncOpenUI()) },
                 o.key, h("span", { class: "use" }, o.title));
    labelEls.push(el);
    box.append(el);
  });
  // The list follows the design's order, with a heading wherever the area (the wall, the island) changes.
  $("#cabinet-list").replaceChildren(...OPENABLES.flatMap((o, i) => [
    ...(o.area && o.area !== OPENABLES[i - 1]?.area ? [h("h3", {}, o.area)] : []),
    h("button", { type: "button", "data-i": i, title: o.title,
                  onclick: () => { if (o.goal === 1) setOpen(i, false); else goTo(i); } }, h("b", {}, o.key), ` ${o.title.toLowerCase()}`)]));
  $("#show-labels").addEventListener("change", e => setLabels(e.target.checked));
  // the identifier alone, or with the cabinet's intended use beside it; asking for uses turns the labels on
  $("#show-uses").addEventListener("change", e => {
    $("#labels").classList.toggle("uses", e.target.checked);
    if (e.target.checked && !showLabels) { $("#show-labels").checked = true; setLabels(true); }
    needsRender = true;
  });
  $("#close-all").addEventListener("click", closeAll);
  $("#card .close").addEventListener("click", () => { cardFor = null; syncOpenUI(); });
  for (const b of $$("#modes button")) b.addEventListener("click", () => setMode(b.dataset.mode));
}

// Two jobs, one at a time: choosing finishes, and looking inside the cabinets. Labels belong to the second.
function setMode(m) {
  mode = m;
  for (const b of $$("#modes button")) b.setAttribute("aria-selected", String(b.dataset.mode === m));
  $("#finishes").hidden = m !== "finishes";
  $("#cabinets").hidden = m !== "cabinets";
  setLabels(m === "cabinets" && $("#show-labels").checked);
  hideTag();
  if (m !== "cabinets") cardFor = null;   // into Cabinets the card comes along, offering its other job
  syncOpenUI();
  view.setAttribute("aria-label", m === "cabinets" ? "3D model of the design. Click a cabinet front to open it."
                                                    : "3D model of the design. Click a surface to change its finish.");
  scrollPanelTop();
}

// ---- choosing from the model -----------------------------------------------------------------------------

// A click on a finish opens its editor; the surface glows briefly and the panel marks its edge, so it is
// clear what was picked and where its options are. Says whether there was a finish to open; something
// that only opens (the refrigerator) is left to the tag.
function selectFromModel(obj) {
  const s = offered(obj.userData.surface);
  if (!s) {
    if (partOwner[obj.userData.part] !== undefined) return false;
    const fixed = BY_KEY[obj.userData.surface];
    toast(fixed ? `${fixed.label}: kept as it is, not on offer.` : "That isn't a finish you can change here.");
    return false;
  }
  openSurface(s.key);
  glow(s);
  arrive();
  return true;
}

let pulse = null;
const PULSE = new THREE.Color("#ffd27a");
function glow(s) {
  if (REDUCED) return;
  if (pulse) for (const m of pulse.mats) m.emissive.setScalar(0);
  pulse = { mats: [s, ...joinedFollowers(s)].map(x => surfaceMats[x.key]), t0: performance.now() };
}
function pulseStep(now) {
  const k = (now - pulse.t0) / 900, v = k >= 1 ? 0 : 0.22 * Math.sin(Math.PI * 2 * k) ** 2;
  for (const m of pulse.mats) m.emissive.copy(PULSE).multiplyScalar(v);
  needsRender = true;
  if (k >= 1) pulse = null;
}

// A change to the whole room (a look, a shuffle) cross-fades from the old picture.
function fadeModel() {
  if (REDUCED) return;
  const f = $("#fade");
  try { renderer.render(scene, camera); f.style.backgroundImage = `url(${view.toDataURL("image/jpeg", 0.85)})`; } catch (e) { return; }
  f.style.transition = "none"; f.style.opacity = "1";
  void f.offsetWidth;
  f.style.transition = "opacity .35s ease"; f.style.opacity = "0";
}

// ---- history: every kept change, as codes ----------------------------------------------------------------
// A hover is a preview and never enters it; a look applied or a shuffle is one step.

let hist = [], at = -1;
function commit() {
  const code = encode();
  if (hist[at] !== code) {
    hist = hist.slice(0, at + 1);
    hist.push(code);
    if (hist.length > 200) hist.shift();
    at = hist.length - 1;
  }
  writeHash();
  renderPanel();
}
function loadCode(code) {
  reset();
  decode(code);
  for (const s of SURFACES) if (!resolve(state[s.key], s.kinds)) state[s.key] = s.default;
  for (const s of SURFACES) if (applied[s.key] !== stateOf(s)) applySurface(s);
  applyOptions();
}
function step(by) {
  const to = at + by;
  if (to < 0 || to >= hist.length) return;
  at = to;
  loadCode(hist[at]);
  writeHash();
  renderPanel();
}
function syncHistory() {
  $("#undo").disabled = at <= 0;
  $("#redo").disabled = at >= hist.length - 1;
}

// ---- looks: saved sets of finishes -------------------------------------------------------------------------
// A look is a name and a code, with a small picture of the room in it. "Original" is the design's own
// finishes, and the way back to them. Pointing at a look tries it on the model, which is how to compare.

let ORIGINAL = "", looks = [], activeLook = null, lookMenu = null, renaming = null, includeLooks = true;
const thumbs = {};
const lookById = id => looks.find(l => l.id === id);
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
function storeLooks() { keep("looks", looks); keep("active", activeLook); }

// A picture of the room from the first view, whatever the camera is doing now, so looks compare like for
// like. Drawn into the canvas and straight back, between two frames, so nothing flickers.
const thumbCam = new THREE.PerspectiveCamera(40, 1.5, 1, 6000), TW = 168, TH = 112;
thumbCam.up.set(0, 0, 1);
function thumbnail() {
  const v = D.views[0], W = view.width, H = view.height;
  if (!v || !W || !H) return null;
  const vf = 2 * Math.atan(18 / v.lens / 1.5), ch = Math.min(H, W / 1.5), cw = ch * 1.5;
  thumbCam.aspect = W / H;
  thumbCam.fov = 2 * Math.atan(Math.tan(vf / 2) * H / ch) * 180 / Math.PI;
  thumbCam.position.set(...v.eye);
  thumbCam.lookAt(...v.target);
  thumbCam.updateProjectionMatrix();
  renderer.render(scene, thumbCam);
  const out = canvas(TW, TH);
  out.getContext("2d").drawImage(view, (W - cw) / 2, (H - ch) / 2, cw, ch, 0, 0, TW, TH);
  renderer.render(scene, camera);
  try { return out.toDataURL("image/jpeg", 0.82); } catch (e) { return null; }
}
function thumbFor(code) {
  const was = encode();
  loadCode(code);
  const t = thumbnail();
  loadCode(was);
  return t;
}
// Pictures for the looks that came without one (Original, looks from a link), a few at a time once the
// page has drawn, so opening it isn't slowed.
function fillThumbs() {
  const todo = [!thumbs.original && "original", ...looks.filter(l => !l.thumb).map(l => l.id)].filter(Boolean);
  if (!todo.length) return;
  setTimeout(() => {
    const id = todo[0];
    if (id === "original") thumbs.original = thumbFor(ORIGINAL) || "";
    else { const l = lookById(id); if (l) { l.thumb = thumbFor(l.code) || ""; storeLooks(); } }
    if (!openKey && !renaming) renderPanel();
    fillThumbs();
  }, 400);
}

function saveLook() {
  let k = looks.length + 1;
  while (looks.some(l => l.name === `Look ${k}`)) k++;
  const l = { id: newId(), name: `Look ${k}`, code: encode(), thumb: thumbnail() };
  looks.push(l);
  activeLook = l.id;
  storeLooks();
  // Named at once on a keyboard, where typing a name is cheap; on touch the menu shows where renaming is.
  lookMenu = l.id;
  renaming = TOUCH ? null : l.id;
  renderPanel();
  if (TOUCH) toast(`Saved as ${l.name}.`);
}
function updateLook(l) {
  l.code = encode();
  l.thumb = thumbnail();
  activeLook = l.id;
  storeLooks();
  renderPanel();
  toast(`Updated ${l.name}.`);
}
function deleteLook(l) {
  const i = looks.indexOf(l);
  looks.splice(i, 1);
  if (activeLook === l.id) activeLook = null;
  lookMenu = renaming = null;
  storeLooks();
  renderPanel();
  toast(`Deleted ${l.name}.`, null, ["Undo", () => { looks.splice(i, 0, l); storeLooks(); renderPanel(); }]);
}
function applyLook(l) {
  fadeModel();
  loadCode(l.code);
  activeLook = l.id === "original" ? null : l.id;
  keep("active", activeLook);
  commit();
}
function previewCode(code) { loadCode(code); }

// The chips of a look's finishes, for a look without a picture and for its tooltip.
function lookChips(code) {
  const p = parse(code);
  return OFFERED.filter(s => !p.sm[s.key]).map(s => resolve(p.st[s.key], s.kinds)).filter(Boolean)
    .map(r => h("span", { class: "chip", style: chipStyle(r) }));
}

function lookCard(l, sel) {
  const pic = l.id === "original" ? thumbs.original : l.thumb;
  const onpick = (v, live) => live ? previewCode(v) : applyLook(l);
  const card = choice({ value: l.code, current: encode(), onpick, selected: sel, class: "look",
                        "aria-label": `${l.name}${sel ? ", showing now" : ""}`, "aria-pressed": String(sel) },
    pic ? h("span", { class: "thumb", style: `background-image:url(${pic})` }) : h("span", { class: "thumb swatches" }, lookChips(l.code)),
    h("span", { class: "nm" }, l.name),
    l.received ? h("span", { class: "badge", title: "From a shared link" }, "Shared") : null);
  return h("div", { class: "look-wrap", role: "listitem" }, card,
    l.id === "original" ? null : h("button", { type: "button", class: "dots", "aria-label": `Rename or delete ${l.name}`, "aria-expanded": String(lookMenu === l.id),
      onclick: () => { lookMenu = lookMenu === l.id ? null : l.id; renaming = null; renderPanel(); } }, "…"));
}

function lookMenuRow() {
  const l = lookById(lookMenu);
  if (!l) return null;
  if (renaming === l.id) {
    const input = h("input", { type: "text", value: l.name, maxlength: 40, "aria-label": "Name of the look", spellcheck: "false" });
    const done = keepName => {
      if (renaming !== l.id) return;
      if (keepName && input.value.trim()) l.name = input.value.trim().slice(0, 40);
      renaming = lookMenu = null;
      storeLooks();
      renderPanel();
    };
    input.addEventListener("keydown", e => {
      if (e.key === "Enter") done(true);
      if (e.key === "Escape") { e.stopPropagation(); done(false); }
    });
    input.addEventListener("blur", () => done(true));
    return h("div", { class: "look-menu" }, h("label", {}, "Name ", input),
      h("button", { type: "button", onmousedown: e => e.preventDefault(), onclick: () => done(true) }, "Done"));
  }
  return h("div", { class: "look-menu" }, h("span", { class: "nm" }, l.name),
    h("button", { type: "button", onclick: () => { renaming = l.id; renderPanel(); } }, "Rename"),
    l.code !== encode() ? h("button", { type: "button", title: "Keep the finishes showing now under this name", onclick: () => updateLook(l) }, "Update to this") : null,
    h("button", { type: "button", onclick: () => deleteLook(l) }, "Delete"),
    h("button", { type: "button", class: "icon", "aria-label": "Close", onclick: () => { lookMenu = null; renderPanel(); } }, "×"));
}

function looksSection() {
  const code = encode(), match = looks.find(l => l.code === code);
  const sel = match ? match.id : code === ORIGINAL ? "original" : null;
  const act = lookById(activeLook);
  const out = [
    h("div", { class: "sec-head" }, h("h2", {}, "Looks"),
      looks.length ? null : h("span", { class: "small" }, "Save a set of finishes to come back to or compare")),
    h("div", { class: "looks", role: "list" },
      lookCard({ id: "original", name: "Original", code: ORIGINAL }, sel === "original"),
      looks.map(l => lookCard(l, sel === l.id)),
      h("div", { class: "look-wrap", role: "listitem" },
        h("button", { type: "button", class: "look add", onclick: saveLook, title: "Keep the finishes showing now as a look" },
          h("span", { class: "thumb" }, "+"), h("span", { class: "nm" }, "Save this look"))))];
  if (!match && act) {
    out.push(h("div", { class: "drift" }, h("span", {}, `Changed since ${act.name}`),
      h("button", { type: "button", onclick: () => updateLook(act) }, "Update"),
      h("button", { type: "button", onclick: saveLook }, "Save as new")));
  }
  out.push(lookMenuRow());
  return h("section", { class: "looks-sec", "aria-label": "Looks" }, out);
}

// Looks travel in a link as one extra parameter, "looks=", that a page without looks ignores: per look its
// name then each offered surface's value in order, "!" between fields and "*" between looks.
const escField = v => encVal(v).replace(/[!*'()]/g, c => "%" + c.charCodeAt(0).toString(16).toUpperCase());
function packLooks(list) {
  return list.map(l => {
    const p = parse(l.code);
    return [l.name, ...OFFERED.map(s => p.sm[s.key] ? "same" : p.st[s.key])].map(escField).join("!");
  }).join("*");
}
function unpackLooks(raw) {
  const out = [];
  for (const one of raw.split("*")) {
    let f;
    try { f = one.split("!").map(decodeURIComponent); } catch (e) { continue; }
    if (f.length !== OFFERED.length + 1 || !f[0].trim()) continue;
    out.push({ name: f[0].trim().slice(0, 40), code: canon(OFFERED.map((s, i) => `${s.key}=${encVal(f[i + 1])}`).join("&")) });
  }
  return out;
}
// Looks from a link or a pasted code join the person's own, marked as shared; one they already have is not
// added twice. Returns how many were added; `quiet` leaves the telling to the caller.
function receiveLooks(hash, quiet = false) {
  const m = /(?:^|[#&?])looks=([^&]*)/.exec(hash);
  if (!m) return 0;
  let n = 0;
  for (const x of unpackLooks(m[1])) {
    if (looks.some(l => l.name === x.name && l.code === x.code)) continue;
    looks.push({ id: newId(), name: x.name, code: x.code, thumb: null, received: true });
    n++;
  }
  if (!n) return 0;
  storeLooks();
  if (!quiet) toast(`Added ${n} shared look${n > 1 ? "s" : ""} to Looks.`);
  return n;
}

// ---- panel ---------------------------------------------------------------------------------------------
// Finishes is a list of surfaces (home) and, for the one chosen, its editor. The panel is rebuilt on every
// kept change, so what is folded open and where it was scrolled are remembered here.

const KIND_NAMES = { paint: "Paint", wood: "Wood", tile: "Tile", metal: "Metal", counter: "Countertop", floor: "Flooring" };
let openKey = null, entering = false, welcomed = false;
const folds = {}, ideaTab = {};

function fold(id, summary, open, ...kids) {
  const d = h("details", { class: "fold", open: folds[id] ?? open }, h("summary", {}, summary), ...kids);
  d.addEventListener("toggle", () => { folds[id] = d.open; });
  return d;
}

function scrollPanelTop() {
  $("#panel").scrollTop = 0;
  if (window.scrollY > 0) window.scrollTo(0, 0);
}
function openSurface(key) {
  if (mode !== "finishes") setMode("finishes");
  openKey = key;
  entering = true;
  renderPanel();
}
function goHome() {
  const was = openKey;
  openKey = null;
  entering = true;
  renderPanel();
  $(`#finishes .row[data-key="${BY_KEY[was]?.same_as && same[was] ? BY_KEY[was].same_as : was}"]`)?.focus({ preventScroll: true });
}

// Trying an option by pointing at it: the model shows it while the mouse is over the option and goes
// back when it leaves. Only a mouse hovers; a touch picks. A panel redrawn under a still mouse sends a
// move from where the click was, which is not someone pointing at the option that landed there.
let hovered = null, lastClick = null;
function hoverTry(el, value, current, onpick) {
  el.addEventListener("pointermove", e => {
    if (e.pointerType !== "mouse" || hovered === el) return;
    if (lastClick && e.clientX === lastClick[0] && e.clientY === lastClick[1]) return;
    hovered = el; onpick(value, true);
  });
  el.addEventListener("pointerleave", () => { if (hovered === el) { hovered = null; onpick(current, true); } });
  el.addEventListener("click", e => { lastClick = [e.clientX, e.clientY]; hovered = null; });
  return el;
}

// One option for a surface, of any kind: clicking picks `value`, pointing at it tries it on the model
// (hoverTry) and leaving goes back to `current`. `onpick(value, live)` is the editor's setter: live
// changes the model and the editor's heading without redrawing the panel. Every option list builds its
// buttons here, so a new kind of finish previews on hover without more code. `selected` defaults to
// value === current; the other attributes go on the button.
function choice({ value, current, onpick, selected = value === current, class: cls = "", ...attrs }, ...kids) {
  return hoverTry(h("button", { type: "button", ...attrs, class: [cls, selected && "sel"].filter(Boolean).join(" "),
                                onclick: () => onpick(value) }, ...kids), value, current, onpick);
}

// A colour chip as an option.
function chipChoice(o, style, title) {
  return choice({ ...o, class: "chip", style, title, "aria-label": title });
}

function closestLine(c, current, onpick) {
  const line = h("div", { class: "closest" }, h("span", { class: "small" }, c.paint ? "Closest in the other brand" : "Closest paints"));
  for (const brand of D.paints.map(b => b.prefix).filter(b => !c.paint || b !== c.paint.brand)) {
    for (const [d, p] of nearest(c.hex, 1, brand)) {
      line.append(choice({ value: p.ref, current, onpick, selected: false, title: `${paintLabel(p)}, ΔE ${d.toFixed(1)} (about 1 is just noticeable)` },
        h("span", { class: "chip", style: `background:${p.hex}` }), `${p.name} · ${paintCode(p)}`));
    }
  }
  return line;
}

// The colour's fan-deck strip, light to dark, as on the card.
function stripRow(c, current, onpick) {
  const found = stripFor(c);
  if (!found) return null;
  const [paints, via] = found;
  return h("div", {}, h("h4", {}, via ? `Closest card, ${via.name}'s, lighter to darker` : "On the same card, lighter to darker"),
    h("div", { class: "strip" }, paints.map(p => choice({ value: p.ref, current, onpick, style: `background:${p.hex}`,
      title: `${paintLabel(p)}, light reflectance ≈ ${p.lrv}`, "aria-label": paintLabel(p) }))));
}

// The fine-tuning grid (`tuneGrid`), the colour itself in the middle.
const tune = { axis: "warm", brand: null };
const TUNE_AXES = { warm: ["Warmer or cooler", "cooler", "warmer"], clean: ["Greyer or cleaner", "greyer", "cleaner"] };
function tunePad(c, current, onpick) {
  const seg = (opts, key, label) => h("div", { class: "seg small-seg", role: "group", "aria-label": label }, opts.map(([v, name]) => h("button", {
    type: "button", class: tune[key] === v ? "sel" : "", "aria-pressed": String(tune[key] === v), onclick: () => { tune[key] = v; renderPanel(); } }, name)));
  const [, lo, hi] = TUNE_AXES[tune.axis];
  const pad = h("div", { class: "pad", style: `grid-template-columns:repeat(${TUNE_N},1fr)` }, tuneGrid(c.hex, tune.axis, tune.brand).map(cell => {
    if (!cell.far) return h("span", { class: "cell here", style: `background:${c.hex}`, title: `${c.name} (the colour now)` });
    const p = cell.paint;
    if (!p) return h("span", { class: "cell none", title: "No paint near here" });
    return choice({ value: p.ref, current, onpick, selected: false, class: "cell", style: `background:${p.hex}`, "aria-label": paintLabel(p),
      title: `${paintLabel(p)}, light reflectance ≈ ${p.lrv}, ΔE ${deltaE(lab(c.hex), p.lab).toFixed(1)} from the colour now` });
  }));
  return h("div", { class: "tune" }, h("h4", {}, "Neighbours"),
    h("div", { class: "tune-opts" }, seg(Object.entries(TUNE_AXES).map(([k, v]) => [k, v[0]]), "axis", "Direction"),
      seg([[null, "Both brands"], ...D.paints.map(b => [b.prefix, b.prefix])], "brand", "Brand")),
    h("div", { class: "pad-wrap" }, h("span", { class: "ax top" }, "lighter"), pad, h("span", { class: "ax bottom" }, "darker"),
      h("div", { class: "ax-row" }, h("span", {}, `← ${lo}`), h("span", {}, `${hi} →`))),
    h("p", { class: "small" }, "Each square is a real paint. Point at one to try it; click to keep it and tune again from there."));
}

// A row of paint chips to point at or pick.
function paintChips(refs, current, onpick, tip = () => "") {
  return h("div", { class: "chips" }, refs.map(ref => {
    const p = PAINT.get(ref);
    return chipChoice({ value: ref, current, onpick }, `background:${p.hex}`, paintLabel(p) + tip(ref));
  }));
}

// What the brands and the press name as popular for this kind of surface (`key` a role) or anywhere
// ("bestsellers"), from popular.json: a row a brand, with where each list came from folded underneath.
const POP = D.popular;
const host = url => new URL(url).hostname.replace(/^www\./, "");
function popularRows(key, title, current, onpick) {
  const out = [];
  for (const one of POP.lists[key]) {
    const cited = new Map(one.refs);
    out.push(h("div", { class: "pop-row" }, h("span", { class: "bd" }, one.prefix),
      paintChips(one.refs.map(r => r[0]), current, onpick,
        ref => key === "bestsellers" ? "" : `, named by ${cited.get(ref)} of ${one.sources.length} sources`)));
  }
  out.push(fold(`sources:${key}`, "Where these lists come from", false,
    h("p", {}, "What the brands' own pages and the home press name, most-named first. Not sales figures, and not advice."),
    POP.lists[key].map(one => h("p", {}, h("b", {}, `${title}, ${one.prefix}`), ` (read ${one.retrieved}): `, one.note ? one.note + " " : "",
      one.sources.map((u, i) => [i ? ", " : "", h("a", { href: u, target: "_blank", rel: "noopener" }, host(u))])))));
  return out;
}

// What sits with the paint another surface has. Two readings, both this app's own rule of thumb: the rest
// of that paint's fan-deck card, and the colours popular for this surface that share its undertone (a
// hue within GO_HUE of it, near-greys last) while standing at least GO_L of lightness away from it.
const GO_L = 18, GO_HUE = 40 * Math.PI / 180, GO_GREY = 2.5, GO_N = 10;
const hueGap = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
function goesWith(s, current, onpick) {
  const out = [];
  for (const o of SURFACES) {
    if (o === s || !shown(o) && !o.fixed) continue;
    const r = resolve(state[o.key], o.kinds);
    if (r?.kind !== "paint") continue;
    const c = r.colour, L = lab(c.hex), hue = Math.atan2(L[2], L[1]), rows = [];
    const card = c.paint?.strip ? STRIPS.get(c.paint.strip).filter(p => p !== c.paint).map(p => p.ref) : [];
    if (card.length) rows.push(["card", card]);
    if (s.role) {
      const pool = [...new Set([s.role, "bestsellers"].flatMap(k => POP.lists[k]).flatMap(one => one.refs.map(r => r[0])))];
      const fits = pool.map(ref => {
        const q = PAINT.get(ref).lab, grey = Math.hypot(q[1], q[2]) < GO_GREY || Math.hypot(L[1], L[2]) < GO_GREY;
        return [grey ? GO_HUE : hueGap(Math.atan2(q[2], q[1]), hue), Math.abs(q[0] - L[0]), ref];
      }).filter(([dh, dl, ref]) => dh <= GO_HUE && dl >= GO_L && !card.includes(ref)).sort((a, b) => a[0] - b[0]);
      if (fits.length) rows.push(["popular", fits.slice(0, GO_N).map(f => f[2])]);
    }
    if (!rows.length) continue;
    out.push(h("h4", {}, h("span", { class: "chip mini", style: `background:${c.hex}` }), `With the ${o.label.toLowerCase()}, ${c.paint ? c.paint.name : c.name}`));
    for (const [what, refs] of rows) {
      out.push(h("div", { class: "pop-row" }, h("span", { class: "bd" }, what), paintChips(refs, current, onpick)));
    }
  }
  if (out.length) {
    out.push(h("p", { class: "small" }, "“card”: the rest of that paint's fan-deck strip. “popular”: popular colours with a similar "
      + "undertone that are clearly lighter or darker. A rule of thumb of this app, to start from."));
  }
  return out;
}

// Ideas to start from, one list at a time: popular for this kind of surface, what goes with the other
// paints, best-sellers, and the starter palette.
function ideas(s, current, onpick) {
  const tabs = [];
  if (s?.role) tabs.push(["popular", "Popular", () => popularRows(s.role, `Popular for ${POP.roles[s.role]}`, current, onpick)]);
  const goes = s ? goesWith(s, current, onpick) : [];
  if (goes.length) tabs.push(["goes", "Goes with", () => goes]);
  if (s?.role) tabs.push(["best", "Best-sellers", () => popularRows("bestsellers", "Best-sellers, any room", current, onpick)]);
  tabs.push(["starter", "Starter palette", () => SW.paints.map(g => [h("h4", {}, g.group), paintChips(g.refs, current, onpick)])]);
  const id = s?.key || "-", on = tabs.find(t => t[0] === ideaTab[id]) || tabs[0];
  const head = tabs.length > 1
    ? h("div", { class: "seg ideas-tabs", role: "tablist", "aria-label": "Ideas" }, tabs.map(([k, name]) => h("button", {
        type: "button", role: "tab", "aria-selected": String(k === on[0]), class: k === on[0] ? "sel" : "",
        onclick: () => { ideaTab[id] = k; renderPanel(); } }, name)))
    : null;
  return h("section", { class: "ideas" }, h("h3", {}, s?.role ? `Ideas for ${POP.roles[s.role]}` : "Paint colours"), head,
    h("div", { class: "tab-body", role: tabs.length > 1 ? "tabpanel" : null }, on[2]()));
}

// Choosing a colour: ideas first, then tuning the one it has (its card and its neighbours), then any
// paint (the picker) or any colour at all.
function colourEditor(current, onpick, s = null) {
  const c = colour(current), out = [ideas(s, current, onpick)];
  if (c) {
    out.push(fold(`tune:${s?.key || "tile"}`, "Fine-tune this colour", false,
      stripRow(c, current, onpick), tunePad(c, current, onpick), closestLine(c, current, onpick)));
  }
  const input = h("input", { type: "color", value: c ? c.hex : "#ffffff", "aria-label": "Any colour" });
  input.addEventListener("input", () => onpick(input.value.toLowerCase(), true));
  input.addEventListener("change", () => onpick(input.value.toLowerCase()));
  out.push(h("div", { class: "custom" },
    h("button", { type: "button", "data-ret": "browse", onclick: () => openPicker(current, onpick) }, "Browse all paints…"),
    h("label", { class: "any" }, input, "Any colour")));
  return out;
}

// The finish now, as the editor's heading: a big swatch, its name, and a line under it.
function nowText(r) {
  switch (r.kind) {
    case "paint": return r.colour.paint ? [r.colour.paint.name, paintCode(r.colour.paint)] : [r.colour.name, "A colour, not a paint"];
    case "tile": return [r.pattern.name, describe(r).slice(r.pattern.name.length + 2)];
    case "floor": {
      const f = r.floor, runs = floorRun(f);
      return [f.product ? branded(f.product, f.name) : f.name, [f.product?.sku, runs && `${runs.toLowerCase()} ${r.ns ? "north–south" : "east–west"}`].filter(Boolean).join(" · ")];
    }
    case "counter": return [r.counter.name, r.counter.product ? `From ${r.counter.product.seller}` : ""];
    default: return [describe(r), ""];
  }
}
function nowCard(s, r, set) {
  const [name, sub] = nowText(r), extra = [];
  if (r.kind === "paint") {
    const c = r.colour;
    extra.push(fold("facts", "Details", false,
      h("p", {}, `${c.hex.toUpperCase()} · light reflectance ≈ ${lrv(c.hex)}`),
      h("p", { class: "small" }, "Light reflectance is worked out from the screen colour, not the maker's figure. Colours on screen are approximate: check a painted sample in the room's own light.")));
    if (c.custom) extra.push(closestLine(c, state[s.key], set));
  }
  return h("div", { class: "now" }, h("span", { class: "big", style: chipStyle(r) }),
    h("div", { class: "what" }, h("div", { class: "nm" }, name), h("div", { class: "sub" }, sub), ...extra));
}
function updateNow(s) {
  const el = $("#finishes .now");
  if (!el) return;
  const r = current(s), [name, sub] = nowText(r);
  $(".big", el).style.cssText = chipStyle(r);
  $(".nm", el).textContent = name;
  $(".sub", el).textContent = sub;
}

// A product's facts, folded: what it is, where to see it, and how the model draws it.
function productFold(id, photos, title, facts, pr, page, caveat) {
  return fold(id, "About this product", false, h("div", { class: "product" },
    h("div", { class: "photos" }, photos.map(src => h("img", { src, alt: "" }))),
    h("b", {}, title), pr.sku ? ` · ${pr.sku}` : "",
    h("div", { class: "small" }, facts),
    pr.note ? h("div", { class: "small" }, pr.note) : null,
    h("a", { href: pr.url, target: "_blank", rel: "noopener" }, page),
    h("div", { class: "small" }, caveat)));
}

// "Use this on the island too", on the surface followed; "Same as the base cabinets", on a follower split off.
function sameSwitch(f, lead, text) {
  const input = h("input", { type: "checkbox" });
  input.checked = !!same[f.key];
  input.addEventListener("change", () => {
    if (!input.checked) state[f.key] = state[lead.key];   // split off starting from the shared finish
    same[f.key] = input.checked;
    if (input.checked && openKey === f.key) openKey = lead.key;
    applySurface(f);
    commit();
  });
  return h("label", { class: "tick same" }, input, text);
}

function editor(s) {
  const r = current(s), body = [];
  const set = (v, live = false) => {
    state[s.key] = v;
    applySurface(s);
    joinedFollowers(s).forEach(applySurface);
    if (live) { updateNow(s); return; }
    commit();
  };
  body.push(nowCard(s, r, set));
  const switches = [...followers(s).map(f => sameSwitch(f, s, `Use this on the ${f.label.toLowerCase()} too`)),
                    ...(s.same_as ? [sameSwitch(s, BY_KEY[s.same_as], `Same as the ${BY_KEY[s.same_as].label.toLowerCase()}`)] : [])];
  if (switches.length) body.push(h("div", { class: "switches" }, switches));
  if (s.kinds.length > 1) {
    body.push(h("div", { class: "seg kinds", role: "group", "aria-label": "Kind of finish" }, s.kinds.map(k => h("button", {
      type: "button", class: r.kind === k ? "sel" : "", "aria-pressed": String(r.kind === k), onclick: () => {
        if (r.kind === k) return;
        set(k === "paint" ? (s.default.startsWith("#") || PAINT.has(s.default) ? s.default : "BM:OC-17")
          : k === "wood" ? "wood:" + SW.woods[0].id
          : k === "metal" ? "metal:" + SW.metals[0].id
          : k === "counter" ? "counter:" + SW.countertops[0].id
          : k === "floor" ? "floor:" + SW.floors[0].id
          : `tile:${SW.tile_patterns[0].id}~tile:${SW.tile_colors[0].id}~${SW.grouts[0].id}`);
      } }, KIND_NAMES[k]))));
  }
  // An option of this surface: `value` is a whole state for it.
  const now = state[s.key], opt = (value, selected, attrs = {}) => ({ value, current: now, onpick: set, selected, ...attrs });
  const caveat = text => h("p", { class: "caveat" }, text);
  if (r.kind === "paint") {
    body.push(...colourEditor(now, set, s));
  } else if (r.kind === "wood") {
    body.push(h("div", { class: "cards" }, SW.woods.map(w => choice(opt("wood:" + w.id, w.id === r.wood.id),
      h("span", { class: "chip", style: chipStyle({ kind: "wood", wood: w }) }), w.name))));
    body.push(caveat("Wood is drawn with a generic grain and colour; stains and real boards vary."));
  } else if (r.kind === "metal") {
    body.push(h("div", { class: "cards" }, SW.metals.map(m => choice(opt("metal:" + m.id, m.id === r.metal.id),
      h("span", { class: "chip", style: chipStyle({ kind: "metal", metal: m }) }), m.name))));
  } else if (r.kind === "counter") {
    body.push(h("div", { class: "cards" }, SW.countertops.map(ct => choice(opt("counter:" + ct.id, ct.id === r.counter.id, { class: ct.photo ? "photo" : "" }),
      h("span", { class: "chip", style: counterChip(ct) }), ct.name))));
    const pr = r.counter.product;
    if (pr) {   // a real slab: what it is, and where to see it
      body.push(productFold("product:counter", [r.counter.photo], `${pr.seller}: ${pr.colour} ${pr.stone.toLowerCase()}`,
        [pr.finish, pr.thickness && `${pr.thickness} in thick`, pr.price && `about $${pr.price} a sq ft, slab only`].filter(Boolean).join(" · "),
        pr, "Seller's page", "The photograph is the seller's, of one slab, laid at about its size (the scale is estimated). Every slab differs: choose yours in the yard."));
    }
    body.push(caveat("Slabs under a seller's name are drawn from that seller's photograph of one slab; soapstone photographed honed goes much darker oiled. The other stone, quartz and wood are drawn generically; every slab and board differs. See samples."));
  } else if (r.kind === "floor") {
    const run = r.ns ? "~ns" : "", pr = r.floor.product;
    const runs = floorRun(r.floor);
    if (runs) {
      body.push(h("div", { class: "inline-opt" }, h("span", { class: "small" }, runs),
        h("div", { class: "seg small-seg" }, [["", "East–west"], ["~ns", "North–south"]].map(([v, name]) =>
          choice(opt("floor:" + r.floor.id + v, run === v), name)))));
    }
    // Floors come in groups (wood, tile, engineered tile, ...): a heading wherever the group changes.
    body.push(h("div", { class: "cards" }, SW.floors.flatMap((f, i) => [
      ...(f.group && f.group !== SW.floors[i - 1]?.group ? [h("h4", { class: "group" }, f.group)] : []),
      choice(opt("floor:" + f.id + run, f.id === r.floor.id, { class: f.photos ? "photo" : "" }),
        h("span", { class: "chip", style: floorChip(f) }), f.name)])));
    if (pr) {   // a real product: what it is, and where to see it
      body.push(productFold("product:floor", r.floor.photos, `${branded(pr, pr.line)}, ${pr.colour}`,
        [pr.construction, `${pr.size} in`, pr.thickness && `${pr.thickness} in thick`, pr.finish, pr.price && `about $${pr.price} a sq ft`].filter(Boolean).join(" · "),
        pr, "Maker's page", "The photographs are the maker's, one tile each; the floor is laid from them at the tile's size, with the grout the maker shows."));
    }
    body.push(caveat("Floors under a maker's name are products, drawn from the maker's photographs; prices and sizes are as found when the list was made, so check them. Engineered tile is a grouted stone-composite or vinyl tile. The other wood, stone and tile floors are drawn generically, not matched to any product. Order samples before choosing: a screen shows neither the sheen nor the feel."));
  } else if (r.kind === "tile") {
    const tileState = (pid, cref, gid) => `tile:${pid}~${cref}~${gid}`;
    const [pid, cref, gid] = now.slice(5).split("~");
    body.push(h("h3", {}, "Pattern"));
    body.push(h("div", { class: "patterns" }, SW.tile_patterns.map(p => {
      const t = tileCanvas({ ...r, pattern: p }, 6);
      return choice(opt(tileState(p.id, cref, gid), p.id === pid, { title: p.name }),
        h("span", { class: "thumb", style: `background-image:url(${t.canvas.toDataURL()});background-size:${t.Pw * 3}px ${t.Ph * 3}px` }), p.name);
    })));
    body.push(h("h3", {}, r.pattern.kind === "slab" ? "Stone" : "Tile colour"),
      h("div", { class: "chips" }, tileColours(r.pattern)
        .map(t => chipChoice(opt(tileState(pid, "tile:" + t.id, gid), cref === "tile:" + t.id), t.photo ? counterChip(t) : `background:${t.hex}`, t.name))));
    const pr = r.pattern.kind === "slab" && r.colour.product;
    if (pr) {   // a real slab, as on the countertops
      body.push(productFold("product:tile", [r.colour.photo], `${pr.seller}: ${pr.colour} ${pr.stone.toLowerCase()}`,
        [pr.finish, pr.price && `about $${pr.price} a sq ft, slab only`].filter(Boolean).join(" · "),
        pr, "Seller's page", "The photograph is the seller's, of one slab, laid at about its size (the scale is estimated). Every slab differs: choose yours in the yard."));
    }
    if (!["slab", "beadboard"].includes(r.pattern.kind)) {
      body.push(h("h3", {}, "Grout"));
      body.push(h("div", { class: "chips" }, SW.grouts.map(g => chipChoice(opt(tileState(pid, cref, g.id), g.id === gid),
        g.hex ? `background:${g.hex}` : `background:linear-gradient(135deg,${r.colour.hex} 50%,${shade(r.colour.hex, .9)} 50%)`,
        g.name))));
    }
    body.push(fold("tile-paint", "Or a paint colour", !cref.startsWith("tile:"),
      ...colourEditor(cref, (v, live) => set(tileState(pid, v, gid), live))));
  }
  return body;
}
const tileColours = pattern => SW.tile_colors.filter(t => (pattern.kind === "slab") === !!(t.veins || t.photo) || pattern.kind === "beadboard" && !t.veins && !t.photo);

function editorView(s) {
  return h("div", { class: "editor" },
    h("nav", { class: "crumbs", "aria-label": "Finishes" },
      h("button", { type: "button", class: "back", onclick: goHome }, "← All finishes"),
      h("div", { class: "jump" }, SURFACES.filter(shown).map(o => h("button", {
        type: "button", class: "chip" + (o === s ? " sel" : ""), style: chipStyle(current(o)), title: labelOf(o),
        "aria-label": labelOf(o), "aria-current": o === s ? "true" : null, onclick: () => o !== s && openSurface(o.key) })))),
    h("h2", { class: "ed-title" }, labelOf(s)),
    editor(s));
}

function welcome() {
  if (welcomed) return null;
  return h("div", { class: "welcome", role: "note" },
    h("p", {}, TOUCH ? "Tap anything in the room to change it, or choose from the list below."
                     : "Click anything in the room to change it. Point at a colour to try it; click to keep it."),
    h("button", { type: "button", class: "icon", "aria-label": "Dismiss", onclick: () => { welcomed = true; keep("welcomed", true); renderPanel(); } }, "×"));
}

// Choosing an option the others rule out takes the nearest combination that can be built, and says what else moved.
function setOption(o, v) {
  const next = { ...state, [o.key]: v };
  if (!VALID.has(comboOf(next))) {
    const ok = [...VALID].map(c => c.split("|")).filter(c => c[OPTIONS.indexOf(o)] === v);
    const best = ok.sort((a, b) => OPTIONS.filter((p, i) => b[i] === state[p.key]).length - OPTIONS.filter((p, i) => a[i] === state[p.key]).length)[0];
    OPTIONS.forEach((p, i) => { next[p.key] = best[i]; });
    const moved = OPTIONS.filter(p => p !== o && next[p.key] !== state[p.key]);
    toast(`${BLOCKED[comboOf({ ...state, [o.key]: v })] || "That doesn't go with the rest"}: changed ${moved.map(p => p.label.toLowerCase()).join(", ")} too.`);
  }
  for (const p of OPTIONS) state[p.key] = next[p.key];
  applyOptions();
  commit();
}
function designSection() {
  if (!OPTIONS.length) return null;
  return h("section", { class: "opts", "aria-label": "Design" },
    h("div", { class: "sec-head" }, h("h2", {}, "Design"),
      h("button", { type: "button", class: "quiet", title: "Back to this design's own choices",
                    onclick: () => { for (const o of OPTIONS) state[o.key] = START[o.key]; applyOptions(); commit(); } }, "As drawn")),
    OPTIONS.map(o => h("div", { class: "opt", role: "group", "aria-label": o.label },
      h("span", { class: "opt-lbl" }, o.label),
      h("div", { class: "chips" }, o.choices.map(([v, name]) => {
        const sel = state[o.key] === v, combo = comboOf({ ...state, [o.key]: v });
        const why = VALID.has(combo) ? (START[o.key] === v ? "As drawn" : "") : `${BLOCKED[combo] || "Doesn't go with the rest"}; choosing it changes another option`;
        return h("button", { type: "button", class: sel ? "sel" : VALID.has(combo) ? "" : "off", "aria-pressed": String(sel),
                             title: why, onclick: () => { if (!sel) setOption(o, v); } }, name);
      })))));
}

function home() {
  return h("div", { class: "home" },
    welcome(),
    designSection(),
    looksSection(),
    h("section", { "aria-label": "Finishes" },
      h("div", { class: "sec-head" }, h("h2", {}, "Finishes"),
        h("button", { type: "button", class: "quiet", onclick: surprise,
                      title: "Picks at random from each finish's own lists, to play with. Undo goes back." }, "Surprise me")),
      h("ul", { class: "list" }, SURFACES.filter(shown).map(s => {
        const r = current(s);
        return h("li", {}, h("button", { type: "button", class: "row", "data-key": s.key, onclick: () => openSurface(s.key) },
          h("span", { class: "chip", style: chipStyle(r) }),
          h("span", { class: "txt" }, h("span", { class: "lbl" }, labelOf(s)), h("span", { class: "val" }, describe(r))),
          h("span", { class: "caret", "aria-hidden": "true" }, "›")));
      }))),
    h("p", { class: "note" }, "Colours on screen are approximate. Check painted samples and real tile in the room's own light before ordering."),
    fold("credits", "Sources and credits", false, h("div", { class: "credits" },
      D.paints.map(b => h("p", {}, `${b.brand} colours: ${b.source}, retrieved ${b.retrieved}.`)),
      (SW.floor_credits || []).map(c => h("p", {}, c)),
      (SW.counter_credits || []).map(c => h("p", {}, c)),
      h("p", {}, "Light reflectance (≈) is worked out from the screen colour, not the maker's figure."))));
}

function renderPanel() {
  const box = $("#finishes"), panel = $("#panel");
  const top = panel.scrollTop, y = window.scrollY, strip = $(".looks", box)?.scrollLeft || 0;
  const s = openKey && BY_KEY[openKey];
  if (s && !shown(s)) openKey = null;
  box.replaceChildren(openKey ? editorView(s) : home());
  if (entering) {
    entering = false;
    if (!REDUCED) box.firstChild.classList.add("enter");
    scrollPanelTop();
  } else {
    panel.scrollTop = top;
    if (window.scrollY !== y) window.scrollTo(0, y);
    const looksEl = $(".looks", box);
    if (looksEl) looksEl.scrollLeft = strip;
  }
  if (renaming) { const i = $(".look-menu input", box); i?.focus({ preventScroll: true }); i?.select(); }
  syncHistory();
}

// ---- surprise me ---------------------------------------------------------------------------------------------
// A shuffle only from what each surface already offers: the popular lists for a paint with a role, the
// starter palette for any other paint, and the listed woods, metals, countertops, floors and tiles. It
// keeps each surface's kind and every "same as" switch, and is one step to undo.

function surprise() {
  const any = list => list[Math.floor(Math.random() * list.length)];
  for (const s of SURFACES.filter(shown)) {
    const r = current(s);
    if (r.kind === "paint") state[s.key] = any(s.role ? POP.lists[s.role].flatMap(one => one.refs.map(x => x[0])) : SW.paints.flatMap(g => g.refs));
    else if (r.kind === "wood") state[s.key] = "wood:" + any(SW.woods).id;
    else if (r.kind === "metal") state[s.key] = "metal:" + any(SW.metals).id;
    else if (r.kind === "counter") state[s.key] = "counter:" + any(SW.countertops).id;
    else if (r.kind === "floor") state[s.key] = "floor:" + any(SW.floors).id + (r.ns ? "~ns" : "");
    else if (r.kind === "tile") {
      const p = any(SW.tile_patterns), tiles = tileColours(p);
      state[s.key] = `tile:${p.id}~${tiles.length ? "tile:" + any(tiles).id : state[s.key].split("~")[1]}~${any(SW.grouts).id}`;
    }
    if (!resolve(state[s.key], s.kinds)) state[s.key] = r === null ? s.default : stateOf(s);
  }
  fadeModel();
  for (const s of SURFACES) if (applied[s.key] !== stateOf(s)) applySurface(s);
  commit();
  toast("Shuffled. Undo to go back.");
}

// ---- the paint picker ---------------------------------------------------------------------------------

const picker = { onpick: null, brand: "all", family: null, limit: 240, current: null, near: null };
// Hue families only: the brand data also tags marketing collections ("Fall 2011 Collection").
const FAMILIES = [...new Set(PAINTS.map(p => p.family).filter(f => /^[A-Z][a-z]+$/.test(f || "")))].sort();

function openPicker(current, onpick) {
  Object.assign(picker, { onpick, current, limit: 240 });
  $("#picker").hidden = false;
  drawPicker();
  $("#search").focus();
}
// The picks in the picker are tried live; closing keeps the last one, as one step.
function closePicker() {
  $("#picker").hidden = true;
  commit();
  $('#finishes [data-ret="browse"]')?.focus({ preventScroll: true });
}

function pickerList() {
  const q = $("#search").value.trim().toLowerCase().replace(/^(bm|sw)\s*/, m => m.trim() + " ");
  const lo = +$("#lrv-min").value || 0, hi = $("#lrv-max").value === "" ? 100 : +$("#lrv-max").value;
  let list = PAINTS.filter(p => (picker.brand === "all" || p.brand === picker.brand)
    && (!picker.family || p.family === picker.family) && p.lrv >= lo && p.lrv <= hi
    && (!q || p.name.toLowerCase().includes(q) || paintCode(p).toLowerCase().includes(q) || p.code.toLowerCase().includes(q)));
  if (picker.near) {
    const t = lab(picker.near);
    list = list.map(p => [deltaE(t, p.lab), p]).sort((a, b) => a[0] - b[0]).map(([d, p]) => Object.assign(p, { de: d }));
  } else {
    const sort = $("#sort").value;
    const key = { light: p => -p.lrv, dark: p => p.lrv, code: p => 0,
      hue: p => p.chroma < 6 ? -1000 + (100 - p.lab[0]) / 1000 : Math.floor(((p.hue + 30) % 360) / 15) * 1000 - p.lab[0] }[sort];
    list = list.slice().sort((a, b) => key(a) - key(b) || a.brand.localeCompare(b.brand) || a.code.localeCompare(b.code, undefined, { numeric: true }));
  }
  // A colour a brand lists under two codes (Snowfall White is 2144-70 and OC-118) gets one card: the
  // chosen one if it is among them, else the first; the card's tooltip names the rest.
  const seen = new Map(), out = [];
  for (const p of list) {
    const k = `${p.brand}|${p.name.toLowerCase()}|${p.hex}`, at = seen.get(k);
    if (at == null) { seen.set(k, out.length); out.push({ p, also: [] }); }
    else if (p.ref === picker.current) { out[at].also.push(out[at].p); out[at].p = p; }
    else out[at].also.push(p);
  }
  return out;
}

function drawPicker() {
  $("#brands").replaceChildren(...[["all", "Both"], ...D.paints.map(b => [b.prefix, b.brand])].map(([k, name]) =>
    h("button", { type: "button", class: picker.brand === k ? "sel" : "", "aria-pressed": String(picker.brand === k), onclick: () => { picker.brand = k; picker.limit = 240; drawPicker(); } }, name)));
  $("#families").replaceChildren(...[null, ...FAMILIES].map(f =>
    h("button", { type: "button", class: picker.family === f ? "sel" : "", "aria-pressed": String(picker.family === f), onclick: () => { picker.family = f; picker.limit = 240; drawPicker(); } }, f || "All families")));
  const list = pickerList();
  $("#grid").replaceChildren(...list.slice(0, picker.limit).map(({ p, also }) => h("button", {
    type: "button", class: p.ref === picker.current ? "sel" : "",
    title: `${paintLabel(p)} ${p.hex}` + (also.length ? `; also ${also.map(paintCode).join(", ")}` : ""),
    onclick: () => { picker.current = p.ref; picker.onpick(p.ref, true); drawPicker(); } },
    h("span", { class: "sw", style: `background:${p.hex}` }), h("span", { class: "nm" }, p.name),
    h("span", { class: "cd" }, `${paintCode(p)} · ≈${p.lrv}` + (picker.near ? ` · ΔE ${p.de.toFixed(1)}` : "")))));
  $("#more").hidden = list.length <= picker.limit;
  $("#count").textContent = `${Math.min(list.length, picker.limit)} of ${list.length} colours`;
  const c = colour(picker.current), d = $("#detail");
  if (!c) { d.replaceChildren(h("span", { class: "small" }, "Pick a colour to try it on the model.")); return; }
  const other = c.paint ? D.paints.map(b => b.prefix).filter(b => b !== c.paint.brand) : D.paints.map(b => b.prefix);
  d.replaceChildren(h("span", { class: "big", style: `background:${c.hex}` }),
    h("div", {}, h("strong", {}, c.name), h("div", { class: "small" }, `${c.hex} · light reflectance ≈ ${lrv(c.hex)}`),
      h("div", { class: "small" }, "Nearest " + other.map(b => {
        const [[de, p]] = nearest(c.hex, 1, b);
        return `${b}: ${p.name} (${paintCode(p)}), ΔE ${de.toFixed(1)}`;
      }).join("; "))));
}

function wirePicker() {
  const redraw = () => { picker.limit = 240; drawPicker(); };
  for (const id of ["#search", "#lrv-min", "#lrv-max", "#sort"]) $(id).addEventListener("input", redraw);
  $("#near").addEventListener("input", e => { picker.near = e.target.value; redraw(); });
  $("#near-clear").addEventListener("click", () => { picker.near = null; redraw(); });
  $("#more").addEventListener("click", () => { picker.limit += 480; drawPicker(); });
  $("#picker .close").addEventListener("click", closePicker);
  $("#picker .done").addEventListener("click", closePicker);
  $("#picker").addEventListener("click", e => { if (e.target.id === "picker") closePicker(); });
}

// ---- sharing ---------------------------------------------------------------------------------------------

let toastTimer;
function toast(msg, text = null, action = null) {
  const t = $("#toast");
  t.replaceChildren(msg);
  clearTimeout(toastTimer);
  if (text != null) {
    const ta = h("textarea", { readonly: true, "aria-label": msg }); ta.value = text;
    t.append(ta, h("button", { type: "button", onclick: () => { t.hidden = true; } }, "Close"));
    t.hidden = false; ta.select();
    return;
  }
  if (action) t.append(h("button", { type: "button", class: "act", onclick: () => { t.hidden = true; action[1](); } }, action[0]));
  t.hidden = false;
  toastTimer = setTimeout(() => { t.hidden = true; }, action ? 6000 : 2400);
}

async function copy(text, what) {
  try { await navigator.clipboard.writeText(text); toast(`Copied the ${what}.`); return; } catch (e) { /* fall through */ }
  const ta = h("textarea", { style: "position:fixed;opacity:0" }); ta.value = text; document.body.append(ta); ta.select();
  let ok = false;
  try { ok = document.execCommand("copy"); } catch (e) { /* not allowed here */ }
  ta.remove();
  if (ok) toast(`Copied the ${what}.`); else toast(`Copy the ${what} from here:`, text);
}

// The choice code as shared: the finishes, and the saved looks when they're included. The end of the link.
const shareCode = () => encode() + (includeLooks && looks.length ? "&looks=" + packLooks(looks) : "");

function link() {
  let base = "";
  try { base = location.href.split("#")[0]; } catch (e) { /* no location in a sandbox */ }
  return (base.startsWith("http") || base.startsWith("file") ? base : "") + "#" + shareCode();
}

function summary() {
  const lines = [D.title, ""];
  for (const o of OPTIONS) lines.push(`${o.label}: ${o.choices.find(([v]) => v === state[o.key])[1]}`);
  if (OPTIONS.length) lines.push("");
  for (const s of SURFACES.filter(shown)) {
    const r = current(s);
    let line = `${labelOf(s)}: ${describe(r)}`;
    if (r.kind === "paint" && r.colour.custom) {
      line += " (closest: " + D.paints.map(b => { const [[, p]] = nearest(r.colour.hex, 1, b.prefix); return paintLabel(p); }).join(", ") + ")";
    }
    lines.push(line);
  }
  lines.push("", "Choice code: " + encode(), "Screen colours are approximate; check real samples.");
  return lines.join("\n");
}

function snapshot() {
  renderer.render(scene, camera);
  const img = renderer.domElement, W = img.width, scale = W / 1200;
  const rowH = Math.round(30 * scale), pad = Math.round(16 * scale);
  const rows = SURFACES.filter(shown);
  const out = canvas(W, img.height + pad * 2 + rowH * (rows.length + 1)), ctx = out.getContext("2d");
  ctx.fillStyle = "#fbfaf7"; ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(img, 0, 0);
  ctx.fillStyle = "#24231f"; ctx.textBaseline = "middle";
  ctx.font = `600 ${Math.round(16 * scale)}px -apple-system, Helvetica, Arial, sans-serif`;
  let y = img.height + pad + rowH / 2;
  ctx.fillText(D.title, pad, y);
  ctx.font = `${Math.round(14 * scale)}px -apple-system, Helvetica, Arial, sans-serif`;
  for (const s of rows) {
    y += rowH;
    const r = current(s), sz = rowH * 0.7;
    const fillOf = { paint: () => r.colour.hex, wood: () => r.wood.light, metal: () => r.metal.hex, tile: () => r.colour.hex, counter: () => counterHex(r.counter), floor: () => floorHex(r.floor) }[r.kind]();
    ctx.fillStyle = fillOf; ctx.fillRect(pad, y - sz / 2, sz, sz);
    ctx.strokeStyle = "rgba(0,0,0,.25)"; ctx.strokeRect(pad, y - sz / 2, sz, sz);
    ctx.fillStyle = "#24231f";
    ctx.fillText(`${labelOf(s)}: ${describe(r)}`, pad + sz + pad / 2, y);
  }
  const a = h("a", { href: out.toDataURL("image/png"), download: `${D.title.replace(/[^\w\- ]+/g, "").replace(/ +/g, " ").trim()}.png` });
  document.body.append(a); a.click(); a.remove();
}

// The share popover: the link first; the rest a click further.
const canShare = () => TOUCH && typeof navigator.share === "function";
function openShare() {
  const pop = $("#share-pop"), n = looks.length;
  $("#with-looks").hidden = !n;
  $("#with-looks span").textContent = `Include my ${n === 1 ? "saved look" : `${n} saved looks`}`;
  $("#include-looks").checked = includeLooks;
  $("#copy-link").textContent = canShare() ? "Share link…" : "Copy link";
  $("#code").value = shareCode();
  pop.hidden = false;
  $("#share").setAttribute("aria-expanded", "true");
  $("#copy-link").focus();
}
function closeShare(back = true) {
  if ($("#share-pop").hidden) return;
  $("#share-pop").hidden = true;
  $("#share").setAttribute("aria-expanded", "false");
  if (back) $("#share").focus();
}
async function shareLink() {
  if (canShare()) {
    try { await navigator.share({ title: D.title, url: link() }); closeShare(); return; }
    catch (e) { if (e.name === "AbortError") return; }
  }
  await copy(link(), "link");
  closeShare();
}
function wireShare() {
  $("#share").addEventListener("click", () => $("#share-pop").hidden ? openShare() : closeShare());
  $("#copy-link").addEventListener("click", shareLink);
  $("#include-looks").addEventListener("change", e => {
    includeLooks = e.target.checked; keep("shareLooks", includeLooks);
    $("#code").value = shareCode();
  });
  $("#copy-summary").addEventListener("click", () => { copy(summary() + "\n" + link(), "list"); closeShare(); });
  $("#snapshot").addEventListener("click", () => { snapshot(); closeShare(); });
  $("#code").addEventListener("keydown", e => {
    if (e.key !== "Enter") return;
    const n = decode(e.target.value), k = receiveLooks(e.target.value, true);
    const got = [n && `${n} choice${n > 1 ? "s" : ""}`, k && `${k} shared look${k > 1 ? "s" : ""}`].filter(Boolean);
    toast(got.length ? `Loaded ${got.join(" and ")}.` : "That code didn't match this design.");
    for (const s of SURFACES) if (applied[s.key] !== stateOf(s)) applySurface(s);
    commit();
    if (k) fillThumbs();
  });
  $("#code").addEventListener("focus", e => e.target.select());
  document.addEventListener("pointerdown", e => {
    if (!$("#share-pop").hidden && !e.target.closest("#share-pop, #share")) closeShare(false);
  });
}

// Tab stays inside an open dialog or popover.
function trap(box, e) {
  const f = $$("button, input, select, a[href], summary, textarea", box).filter(el => !el.disabled && el.offsetParent !== null);
  if (!f.length) return;
  const first = f[0], last = f[f.length - 1];
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  else if (!box.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
}
const typing = el => el.matches?.("textarea, input:not([type]), input[type=text], input[type=search], input[type=number]");

// Escape closes the top-most thing: the picker, the share popover, a look's menu, the tag, the
// contents card, then an editor.
function wireKeys() {
  document.addEventListener("keydown", e => {
    const pickerOpen = !$("#picker").hidden, shareOpen = !$("#share-pop").hidden;
    if (e.key === "Escape") {
      if (pickerOpen) closePicker();
      else if (shareOpen) closeShare();
      else if (lookMenu) { lookMenu = renaming = null; renderPanel(); }
      else if (!$("#tag").hidden) hideTag();
      else if (cardFor !== null) { cardFor = null; syncOpenUI(); }
      else if (mode === "finishes" && openKey) goHome();
      return;
    }
    if (e.key === "Tab") { if (pickerOpen) trap($("#picker .dialog"), e); else if (shareOpen) trap($("#share-pop"), e); return; }
    const k = e.key.toLowerCase();
    if (!(e.metaKey || e.ctrlKey) || e.altKey || pickerOpen || typing(e.target)) return;
    if (k === "z") { e.preventDefault(); step(e.shiftKey ? 1 : -1); }
    else if (k === "y" && e.ctrlKey) { e.preventDefault(); step(1); }
  });
}

// ---- start -----------------------------------------------------------------------------------------------

// A link pasted into the address bar of an open page changes only the hash: load it as one step.
function fromHash() {
  let hash = "";
  try { hash = location.hash; } catch (e) { return; }
  if (hash.length < 2 || hash === hashNow) return;
  loadCode(hash);
  receiveLooks(hash);
  commit();
  fillThumbs();
}

function viewControls() {
  const bar = $("#viewbar"), V = D.views;
  if (V.length < 2) { bar.hidden = true; return; }
  if (V.length <= 5) {   // few views: one press each
    const pills = V.map((v, i) => h("button", { type: "button", class: i ? "" : "sel", "aria-pressed": String(!i), onclick: () => {
      setView(v);
      pills.forEach((p, j) => { p.classList.toggle("sel", i === j); p.setAttribute("aria-pressed", String(i === j)); });
    } }, v.name));
    bar.replaceChildren(h("div", { class: "pills", role: "group", "aria-label": "Views" }, pills));
    return;
  }
  const sel = h("select", { "aria-label": "View" }, V.map((v, i) => h("option", { value: i }, v.name)));
  sel.addEventListener("change", () => setView(V[+sel.value]));
  bar.replaceChildren(h("label", {}, h("span", {}, "View"), sel));
}

function start() {
  document.title = D.title;
  $("#title").textContent = D.title.replace(/ — colours$/, "");
  $("#title").title = D.title;
  ORIGINAL = encode();
  looks = recall("looks", []);
  activeLook = recall("active", null);
  includeLooks = recall("shareLooks", true);
  welcomed = recall("welcomed", false);
  let hash = "";
  try { hash = location.hash; } catch (e) { /* no hash here */ }
  if (hash.length > 1) { decode(hash); receiveLooks(hash); }
  for (const s of SURFACES) if (!resolve(state[s.key], s.kinds)) state[s.key] = s.default;
  hist = [encode()]; at = 0;
  $("#hint").textContent = TOUCH ? "Drag to turn · pinch to zoom · two fingers to move" : "Drag to turn · scroll to zoom · right-drag to move";
  if (recall("dragged", false)) $("#hint").classList.add("gone");
  $("#undo").addEventListener("click", () => step(-1));
  $("#redo").addEventListener("click", () => step(1));
  viewControls();
  wireShare();
  wirePicker();
  wireOpenables();
  wireClicks();
  wireKeys();
  addEventListener("hashchange", fromHash);
  SURFACES.forEach(applySurface);
  applyOptions();
  writeHash();
  renderPanel();
  new ResizeObserver(resize).observe(view);
  resize();
  if (D.views.length) setView(D.views[0]);
  requestAnimationFrame(frame);
  setTimeout(fillThumbs, 300);
}
start();
})();
