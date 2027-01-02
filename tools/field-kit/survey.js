// The picture of the loading screen: the real ground around the launch site as tilted contour lines, in the style of
// the map. It is built up as the page loads: first the contours, then the roads, the buildings, the places and the gear.
// Runs in a worker of its own, so that it keeps moving while the page is busy building the 3D view (see loader.js);
// browsers that cannot draw there import it into the page instead.
import { AREAS, coordinates, inland, model, on, PLACES, RAIL, ROADS, aim } from './land.js';

const LIME = '166,226,46', WHITE = '255,255,255', GROUND = '#171717', TALL = 6; // heights are drawn six times as tall
const BASE = PLACES.base.at;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), ease = (t) => { t = clamp(t); return t * t * (3 - 2 * t); }, mix = (a, b, t) => a + (b - a) * t;
const high = (x, z) => (inland(x, z) < 25 ? 0 : Math.max(0, model(x, z)));

// --- Lines on the ground: each is cut into short pieces that fade and appear on their own -------------------------
const G = 261, STEP = 50, MID = [BASE[0] - 900, BASE[1] - 2700]; // a little more of the hills than of the sea
const pieces = []; // { p: Float32Array of x, y, z; x, z: its middle; far: from the base; a: ink; w: width }
function lay(points, a, w, layer) {
  for (let s = 0; s < points.length - 1; s += 14) {
    const part = points.slice(s, s + 15), p = new Float32Array(part.length * 3); part.forEach((q, i) => p.set(q, i * 3));
    const m = part[part.length >> 1]; pieces.push({ p, x: m[0], z: m[2], far: Math.hypot(m[0] - BASE[0], m[2] - BASE[1]), a, w, layer });
  }
}
/** The line on which the grid has this value, as long chains of points. */
function contour(v, level, put) {
  const links = new Map(), spot = new Map(), at = (i) => MID[0] + (i - (G - 1) / 2) * STEP, down = (j) => MID[1] + (j - (G - 1) / 2) * STEP;
  const cut = (i, j, across) => { // where the line crosses this edge of the grid
    const k = (j * G + i) * 2 + (across ? 0 : 1); const a = v[j * G + i], b = across ? v[j * G + i + 1] : v[(j + 1) * G + i]; if ((a < level) === (b < level)) return -1;
    if (!spot.has(k)) { const t = (level - a) / (b - a); spot.set(k, [at(i + (across ? t : 0)), down(j + (across ? 0 : t))]); } return k;
  };
  const tie = (a, b) => { for (const [p, q] of [[a, b], [b, a]]) { const l = links.get(p); if (l) l.push(q); else links.set(p, [q]); } };
  for (let j = 0; j < G - 1; j++) for (let i = 0; i < G - 1; i++) { const e = [cut(i, j, true), cut(i + 1, j, false), cut(i, j + 1, true), cut(i, j, false)].filter((k) => k >= 0); for (let n = 0; n + 1 < e.length; n += 2) tie(e[n], e[n + 1]); }
  const seen = new Set(), walk = (k) => { const l = []; while (k !== undefined) { seen.add(k); l.push(k); k = links.get(k).find((n) => !seen.has(n)); } return l; };
  for (const pass of [1, 2]) for (const [k, l] of links) { if (seen.has(k) || l.length > pass) continue; const c = walk(k); if (pass === 2 && c.length > 2) c.push(c[0]); if (c.length > 3) put(c.map((n) => spot.get(n))); }
}
const grid = (f) => { const v = new Float32Array(G * G); for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) v[j * G + i] = f(MID[0] + (i - (G - 1) / 2) * STEP, MID[1] + (j - (G - 1) / 2) * STEP); return v; };
/** Works out all lines, a few at a time, so that the picture can already be drawn. */
async function survey() {
  const rest = () => new Promise((ok) => setTimeout(ok)); await rest();
  for (const r of ROADS) { const l = []; for (let i = 1; i < r.p.length; i++) { const [ax, az] = r.p[i - 1], [bx, bz] = r.p[i], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 45)); for (let k = 0; k < n; k++) { const x = mix(ax, bx, k / n), z = mix(az, bz, k / n); l.push([x, high(x, z), z]); } } const e = r.p.at(-1); l.push([...[e[0], high(...e)], e[1]]); lay(l, r.kind === 'asphalt' ? 0.95 : 0.62, r.kind === 'asphalt' ? 2 : 1.1, 'road'); }
  const sea = grid(inland), lift = (l, y) => l.map(([x, z]) => [x, y, z]);
  contour(sea, 0, (l) => lay(lift(l, 0), 0.9, 1.4, 'land'));
  for (const [d, a] of [[-60, 0.3], [-140, 0.22], [-250, 0.15], [-400, 0.1]]) contour(sea, d, (l) => lay(lift(l, 0), a, 0.8, 'land'));
  for (let x = -6000; x <= 5000; x += 1000) for (let z = -8000; z <= 4000; z += 1000) { const y = high(x, z); for (const [a, b] of [[45, 0], [0, 45]]) lay([[x - a, y, z - b], [x + a, y, z + b]], 0.45, 1, 'land'); }
  await rest(); const land = grid(high);
  for (let h = 2.5; h < 160; h += h < 30 ? 2.5 : 5) { const main = h % 10 === 0, fine = h % 5 !== 0; contour(land, h, (l) => lay(lift(l, h), main ? 0.5 : fine ? 0.13 : 0.24, main ? 1.1 : 0.8, 'land')); if (h % 10 === 0) await rest(); }
  for (let h = 1; h < 15; h += 1) if (h % 5) contour(land, h, (l) => lay(lift(l, h), 0.1, 0.8, 'land')); await rest(); // the plain is so flat that it would look empty
}
/** A box on levelled ground: middle and half its size in the area's own axes, height in metres. */
const box = (area, p, q, w, d, h, a = 0.95) => { const y = high(...AREAS[area].at); return { y, h, a, c: [[-w, -d], [w, -d], [w, d], [-w, d]].map(([i, k]) => on(area, p + i, q + k)) }; };
const built = [
  box('camp', 0, 0, ...AREAS.camp.half, 0, 0.6), box('pad', 0, 0, ...AREAS.pad.half, 0, 0.8), box('stand', 0, 0, ...AREAS.stand.half, 0, 0.5), box('hangar', 0, 0, 11, 25, 10),
  ...[-1, 0, 1].flatMap((i) => [box('camp', i * 42, -22, 15, 6, 3.5, 0.8), box('camp', i * 42, 20, 15, 6, 3.5, 0.8)]),
];

// --- Drawing ------------------------------------------------------------------------------------------------------
/** canvas: a canvas or its off-screen twin; say: what is going on, filled in by tell(). */
export function start(canvas, size, still) {
  // drawn by the processor: the graphics chip is busy with the 3D view just then, and would let the picture stutter
  const x = canvas.getContext('2d', { alpha: false, willReadFrequently: true }), now = () => performance.now();
  let W, H, K, big; const resize = (s) => { K = Math.min(s.dpr, 1.25); W = s.w; H = s.h; big = W > 704; canvas.width = Math.round(W * K); canvas.height = Math.round(H * K); }; resize(size);
  const began = now(), since = { land: began }; let text = '', face = 'sans-serif', from = 0, to = 0.05, ms = 500, asOf = began, shown = 0, done = 0, last = began, live = true;
  survey();

  let over = 0, target = 'site', HERE = PLACES.site.at; // where the view will open
  // the camera: circles slowly and comes closer
  const cam = {}, T = [0, 0, 0];
  function look(t) {
    const near = 1 - Math.exp(-t / 9), D = mix(5200, 3900, near), turn = 0.62 - 0.38 * near, tilt = mix(0.50, 0.33, near);
    T[0] = BASE[0] + 120; T[1] = high(...BASE) * TALL; T[2] = BASE[1] + 150;
    Object.assign(cam, { cs: Math.cos(turn), sn: Math.sin(turn), ct: Math.cos(tilt), st: Math.sin(tilt), D, f: Math.max(W * 0.95, H * 1.15), turn });
  }
  /** From metres to the screen: [x, y, distance]. */
  const see = (a, y, b, o) => {
    const dx = a - T[0], dy = y * TALL - T[1], dz = b - T[2], u = dx * cam.cs - dz * cam.sn, v = dx * cam.sn + dz * cam.cs; // v: towards the camera
    const far = cam.D - v * cam.ct - dy * cam.st, up = dy * cam.ct - v * cam.st; o[2] = far; const k = cam.f / Math.max(far, 1); o[0] = W / 2 + u * k; o[1] = H * (big ? 0.40 : 0.44) - up * k; return o;
  };
  const q = [0, 0, 0], grown = (layer, sec) => (still ? (since[layer] ? 1 : 0) : since[layer] ? ease((now() - since[layer]) / 1000 / sec) : 0);
  const BINS = 9, bins = new Map();
  function lines(reach) {
    bins.clear(); const road = grown('road', 1.1) * 9000;
    for (const s of pieces) {
      const edge = (s.layer === 'road' ? road : reach) - s.far; if (edge <= 0) continue;
      see(s.x, 0, s.z, q); if (q[2] < 60 || q[2] > 12500 || q[0] < -500 || q[0] > W + 500 || q[1] > H + 400) continue;
      const haze = 1 - 0.85 * clamp((q[2] - 3200) / 7000), rim = 1 - clamp((s.far - 6200) / 2200), front = s.layer === 'land' && !still ? clamp(1 - edge / 620) : 0, ink = s.a * haze * rim * clamp(edge / 260); if (ink < 0.015) continue;
      const n = Math.ceil(Math.min(ink, 1) * BINS), key = Math.round(s.w * 10) * 10000 + (front > 0.1 ? 100 * Math.ceil(front * 4) : 0) + n; (bins.get(key) || bins.set(key, []).get(key)).push(s);
    }
    x.lineJoin = 'round'; x.lineCap = 'round';
    for (const [key, list] of bins) {
      const w = Math.floor(key / 10000) / 10, front = Math.floor(key % 10000 / 100), n = key % 100; x.lineWidth = Math.max(w, 0.8);
      x.strokeStyle = front ? `rgba(${LIME},${clamp(n / BINS + front * 0.16)})` : `rgba(${WHITE},${n / BINS})`; x.beginPath();
      for (const { p, x: px, z: pz } of list) { see(px, 0, pz, q); const q0 = q[2]; // far lines need half the points
        let pen = false; const by = q0 > 5200 ? 6 : 3, end = p.length - 3; for (let i = 0; i <= end; i = i < end && i + by > end ? end : i + by) { see(p[i], p[i + 1], p[i + 2], q); if (q[2] < 40) { pen = false; continue; } if (pen) x.lineTo(q[0], q[1]); else x.moveTo(q[0], q[1]); pen = true; } }
      x.stroke();
    }
  }
  const trace = (l, y) => { let pen = false; for (const [a, b] of [...l, l[0]]) { see(a, y, b, q); if (q[2] < 30) return; if (pen) x.lineTo(q[0], q[1]); else x.moveTo(q[0], q[1]); pen = true; } };
  function buildings() {
    const k = grown('site', 0.9); if (!k) return; x.lineWidth = 1.2;
    for (const b of built) {
      x.strokeStyle = `rgba(${WHITE},${b.a * k})`; x.fillStyle = `rgba(${WHITE},${b.h ? 0.10 : 0.06 * k})`; x.beginPath(); trace(b.c, b.y); if (!b.h) x.fill();
      if (b.h) { const top = b.y + b.h * k; trace(b.c, top); x.fill(); for (const [c, d] of b.c) { see(c, b.y, d, q); x.moveTo(q[0], q[1]); see(c, top, d, q); x.lineTo(q[0], q[1]); } } x.stroke();
    }
    const y = high(...RAIL); x.strokeStyle = `rgba(${WHITE},${k})`; x.lineWidth = 1.6; x.beginPath(); see(RAIL[0], y, RAIL[1], q); x.moveTo(q[0], q[1]); see(RAIL[0], y + 26 * k, RAIL[1], q); x.lineTo(q[0], q[1]); x.stroke(); // the launch rail
  }
  /** A ring that runs over the ground, away from the base. */
  function ring(r, a) { if (a <= 0.01) return; x.strokeStyle = `rgba(${LIME},${a})`; x.lineWidth = 1.2; x.beginPath(); for (let i = 0; i <= 96; i++) { const t = i / 96 * Math.PI * 2, c = HERE[0] + Math.cos(t) * r, d = HERE[1] + Math.sin(t) * r; see(c, high(c, d), d, q); if (i) x.lineTo(q[0], q[1]); else x.moveTo(q[0], q[1]); } x.stroke(); }
  const font = (px) => { x.font = `${px}px ${face}`; };
  const write = (t, a, b, px, colour, align = 'left') => { font(px); x.textAlign = align; x.textBaseline = 'alphabetic'; x.fillStyle = colour; x.fillText(t, a, b); };
  function places(t) {
    const side = { base: 1, site: 1, view: -1, coast: 1 };
    for (const [n, p] of Object.entries(PLACES)) {
      const here = n === target, k = here ? 1 : grown('places', 0.7); if (!k) continue; const y = high(...p.at); see(...[p.at[0], y, p.at[1]], q); const [a, b] = q, tall = (here ? 0 : 34) * k;
      if (!here) { x.strokeStyle = `rgba(${LIME},${0.75 * k})`; x.lineWidth = 1; x.beginPath(); x.moveTo(a, b); x.lineTo(a, b - tall); x.stroke(); }
      x.beginPath(); x.arc(a, b - tall, here ? 4 : 3.4, 0, 7); x.fillStyle = here ? `rgb(${LIME})` : GROUND; x.fill(); if (!here) { x.strokeStyle = `rgba(${LIME},${k})`; x.lineWidth = 1.5; x.stroke(); }
      const s = side[n], off = here ? 30 : 11; x.globalAlpha = here ? 1 : k; x.lineWidth = 4; x.strokeStyle = GROUND; font(14); x.textAlign = s > 0 ? 'left' : 'right'; x.lineJoin = 'round'; x.strokeText(p.name, a + off * s, b - tall + 5); write(p.name, a + off * s, b - tall + 5, 14, here ? `rgb(${LIME})` : '#fff', s > 0 ? 'left' : 'right'); x.globalAlpha = 1;
      if (here) { // four corners close in on the target
        const r = mix(60, 19, still ? 1 : ease((t - 0.25) / 0.9)), c = 7; x.strokeStyle = `rgba(${LIME},${0.95 * clamp(t * 2)})`; x.lineWidth = 1.5; x.beginPath();
        for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { x.moveTo(a + i * r, b + j * (r - c)); x.lineTo(a + i * r, b + j * r); x.lineTo(a + i * (r - c), b + j * r); } x.stroke();
      }
    }
  }
  const spell = (p) => { const [lat, lon] = coordinates(p); return `${lat.toFixed(4)}° N, ${lon.toFixed(4)}° E`; }; let WHERE = spell(HERE); const marks = [];
  function display() {
    const m = big ? 20 : 14, low = H - 35, wide = W - 2 * m;
    let g = x.createLinearGradient(0, H - 230, 0, H); g.addColorStop(0, 'rgba(23,23,23,0)'); g.addColorStop(0.75, 'rgba(23,23,23,.9)'); x.fillStyle = g; x.fillRect(0, H - 230, W, 230);
    g = x.createLinearGradient(0, 0, 0, 150); g.addColorStop(0, 'rgba(23,23,23,.9)'); g.addColorStop(1, 'rgba(23,23,23,0)'); x.fillStyle = g; x.fillRect(0, 0, W, 150);
    x.globalAlpha = 1; const pct = String(Math.round(shown * 100)), size = big ? 46 : 36; write(pct, m, low - 46, size, '#fff'); const w = x.measureText(pct).width; write('%', m + w + 5, low - 46, size * 0.46, `rgba(${WHITE},.7)`);
    write(text, m, low - 18, 16, '#ededed'); if (big) write(WHERE, W - m, low - 18, 16, '#c9c9c9', 'right');
    // one piece of the bar for each step, as long as the step usually takes
    let a = 0; for (const b of marks) { const l = m + a * wide, r = m + b * wide - 3; x.fillStyle = `rgba(${WHITE},.2)`; x.fillRect(l, low, r - l, 3); const e = Math.min(r, m + shown * wide); if (e > l) { x.fillStyle = `rgb(${LIME})`; x.fillRect(l, low, e - l, 3); } a = b; }
    x.globalAlpha = 1;
  }
  function draw() {
    if (!live) return; const n = now(), t = (n - began) / 1000, dt = Math.min((n - last) / 1000, 0.1); last = n; look(still ? 4 : t);
    const goal = done ? 1 : from + (to - from) * (1 - Math.exp(-1.6 * (n - asOf) / ms)); shown = Math.max(shown, shown + (goal - shown) * (1 - Math.exp(-dt * (done ? 11 : 7)))); if (done && shown > 0.994) shown = 1;
    x.setTransform(K, 0, 0, K, 0, 0); x.fillStyle = GROUND; x.fillRect(0, 0, W, H);
    lines(still ? 1e5 : 9000 * (1 - Math.pow(1 - clamp(t / 3), 1.7)) + 80);
    if (!still && t > 2) { const r = (t - 2) % 3.2 / 3.2; ring(80 + 2600 * r, 0.5 * Math.pow(1 - r, 1.5)); }
    buildings(); places(t); display();
  }
  const next = globalThis.requestAnimationFrame?.bind(globalThis) ?? ((f) => setTimeout(f, 16)); let free = 0, cost = 0;
  // on a slow device the 3D view comes first: drawing here never takes more than about a quarter of the time
  let was = 0, pictures = 0, longest = 0, late = 0; // how evenly it ran, for the console
  (function loop() { if (!live) return; next(loop); const a = now(); if (was && !over) { pictures++; longest = Math.max(longest, a - was); if (a - was > 50) late++; } was = a; if (a < free) return; draw(); cost = mix(cost, now() - a, 0.3); free = cost > 6 ? now() + cost * (done ? 1 : 3) : 0; })();

  return {
    font() { face = 'Barlow, sans-serif'; }, // only once it is there: a canvas in a worker remembers a missing font
    resize, steps(l) { marks.push(...l); }, stop() { live = false; },
    step(s) { text = s.text; from = s.from; to = s.to; ms = s.ms; asOf = now(); for (const l of s.layers) since[l] ||= now(); if (s.place && PLACES[s.place]) { target = s.place; HERE = PLACES[target].at; WHERE = spell(HERE); } },
    report() { globalThis.postMessage?.({ seconds: Math.round((over - began) / 100) / 10, pictures, longestPause: Math.round(longest), pausesOver50ms: late, perPicture: Math.round(cost * 10) / 10 }); },
    finish() { over = now(); text = 'Ready'; done = now(); for (const l of ['road', 'site', 'places', 'gear']) since[l] ||= now(); },
  };
}

if (typeof WorkerGlobalScope !== 'undefined' && globalThis instanceof WorkerGlobalScope) {
  let run = null; const early = [];
  const take = ({ data: [what, ...rest] }) => { if (run) run[what](...rest); else early.push({ data: [what, ...rest] }); };
  // messages that came while the heights were being unpacked wait in the worker's own queue until this line is reached
  onmessage = ({ data }) => { if (data[0] === 'start') { const go = () => { run = start(...data.slice(1)); early.forEach(take); }; onmessage = take; go(); const f = new FontFace('Barlow', 'url(/fonts/barlow-400.woff2)'); self.fonts?.add(f); f.load().then(() => run.font(), () => {}); } };
  postMessage('here');
}
