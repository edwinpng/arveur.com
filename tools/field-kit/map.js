// The map in the site's own look: dark ground, white lines, the accent colour only for the gear and where it can stand.
// Drawn from the same data as the picture: contour lines from the height model, roads, true outlines of what is
// built. The small one on the page and the large one in the panel are the same drawing. North is always up.
import { AREAS, inland, model, on, PLACES, ROADS } from './land.js';

const MID = [230, 330], SPAN = 3700; // metres; everything of interest lies inside
const LIME = '#a6e22e', rgba = (a) => `rgba(255,255,255,${a})`, lime = (a) => `rgba(166,226,46,${a})`;
const backs = new Map();

/** Heights (or distances) on a grid over the map, for the contour lines. */
const G = 150, sample = (f) => { const v = new Float32Array(G * G); for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) v[j * G + i] = f(MID[0] + (i / (G - 1) - 0.5) * SPAN, MID[1] + (j / (G - 1) - 0.5) * SPAN); return v; };
let high, sea;
/** Draws the line on which the grid has this value: one short piece per cell. */
function contour(x, v, level, W) {
  const c = W / (G - 1); x.beginPath();
  for (let j = 0; j < G - 1; j++) for (let i = 0; i < G - 1; i++) {
    const a = v[j * G + i], b = v[j * G + i + 1], d = v[(j + 1) * G + i], e = v[(j + 1) * G + i + 1], p = [], cut = (m, n) => (m < level) !== (n < level) && (level - m) / (n - m);
    let t; if ((t = cut(a, b)) !== false) p.push([i + t, j]); if ((t = cut(b, e)) !== false) p.push([i + 1, j + t]); if ((t = cut(d, e)) !== false) p.push([i + t, j + 1]); if ((t = cut(a, d)) !== false) p.push([i, j + t]);
    for (let q = 0; q + 1 < p.length; q += 2) { x.moveTo(p[q][0] * c, p[q][1] * c); x.lineTo(p[q + 1][0] * c, p[q + 1][1] * c); }
  }
  x.stroke();
}
/** Everything that never changes is drawn once per size. */
function back(W, u, full) {
  const key = `${W} ${full}`; if (backs.has(key)) return backs.get(key); const c = document.createElement('canvas'); c.width = c.height = W; const x = c.getContext('2d'), k = W / SPAN, at = ([a, b]) => [(a - MID[0]) * k + W / 2, (b - MID[1]) * k + W / 2];
  high ||= sample((a, b) => (inland(a, b) < 25 ? 0 : model(a, b))); sea ||= sample(inland);
  x.fillStyle = '#1b1b1b'; x.fillRect(0, 0, W, W);
  // the sea: darker, with lines that follow the shore and fade out
  x.lineCap = 'round'; x.save(); x.beginPath(); for (let i = 0; i <= 60; i++) { const a = MID[0] + (i / 60 - 0.5) * SPAN; let b = MID[1] - SPAN / 2, e = MID[1] + SPAN; for (let n = 0; n < 24; n++) { const m = (b + e) / 2; if (inland(a, m) > 0) b = m; else e = m; } const [q, r] = at([a, b]); if (i) x.lineTo(q, r); else x.moveTo(q, r); } x.lineTo(W, W * 2); x.lineTo(0, W * 2); x.closePath(); x.fillStyle = '#121314'; x.fill(); x.restore();
  for (const [d, a] of full ? [[-45, 0.22], [-105, 0.15], [-185, 0.10], [-290, 0.06]] : [[-80, 0.18], [-200, 0.09]]) { x.strokeStyle = rgba(a); x.lineWidth = 0.8 * u; contour(x, sea, d, W); }
  for (let h = full ? 2 : 5; h < 40; h += full ? 2 : 5) { const main = h % 10 === 0; x.strokeStyle = rgba(main ? 0.24 : 0.10); x.lineWidth = (main ? 0.9 : 0.7) * u; contour(x, high, h, W); }
  x.strokeStyle = rgba(0.6); x.lineWidth = 1.1 * u; contour(x, sea, 0, W);
  // a cross every kilometre, a tick on the frame every 500 m
  x.strokeStyle = rgba(full ? 0.34 : 0.2); x.lineWidth = 0.9 * u; x.beginPath(); for (let a = -2000; a <= 3000; a += 1000) for (let b = -2000; b <= 3000; b += 1000) { const [q, r] = at([a, b]), s = 3 * u; x.moveTo(q - s, r); x.lineTo(q + s, r); x.moveTo(q, r - s); x.lineTo(q, r + s); }
  for (let a = -2000; a <= 3000; a += 500) { const [q, r] = at([a, a]), s = (a % 1000 ? 3 : 6) * u; x.moveTo(q, 0); x.lineTo(q, s); x.moveTo(q, W); x.lineTo(q, W - s); x.moveTo(0, r); x.lineTo(s, r); x.moveTo(W, r); x.lineTo(W - s, r); } x.stroke();
  x.lineJoin = 'round'; for (const r of ROADS) { x.strokeStyle = r.kind === 'asphalt' ? rgba(0.88) : rgba(0.5); x.lineWidth = (r.kind === 'asphalt' ? 2 : 1) * u; x.beginPath(); for (const p of r.p) x.lineTo(...at(p)); x.stroke(); }
  for (const [n, a] of Object.entries(AREAS)) { const [w, d] = n === 'hangar' ? [11, 25] : a.half; x.beginPath(); for (const [p, q] of [[-w, -d], [w, -d], [w, d], [-w, d]]) x.lineTo(...at(on(n, p, q))); x.closePath(); x.fillStyle = n === 'hangar' ? '#fff' : '#1b1b1b'; x.fill(); if (n !== 'hangar') { x.fillStyle = rgba(n === 'stand' ? 0.05 : 0.22); x.fill(); } x.strokeStyle = rgba(n === 'stand' ? 0.5 : 0.95); x.lineWidth = u; x.setLineDash(n === 'stand' ? [2.4 * u, 2 * u] : []); x.stroke(); x.setLineDash([]); }
  backs.set(key, c); return c;
}

// which way the name of a place stands from its dot: the names are exactly the places one can choose
const SIDE = { base: ['left', 9, 0], site: ['left', 9, 0], view: ['left', 9, 0], coast: ['left', 9, 6] };
/** heading: turn of the camera as OrbitControls gives it; full: the large map with all names and places. */
export function drawMap(canvas, place, heading, full) {
  const dpr = Math.min(devicePixelRatio, 2), W = Math.round(canvas.clientWidth * dpr); if (!W) return; if (canvas.width !== W) canvas.width = canvas.height = W;
  const x = canvas.getContext('2d'), k = W / SPAN, at = ([a, b]) => [(a - MID[0]) * k + W / 2, (b - MID[1]) * k + W / 2], u = dpr * (full ? 1.1 : 1); x.drawImage(back(W, u, full), 0, 0);
  const [gx, gy] = at(PLACES[place].at), look = Math.PI * 1.5 - heading; // clockwise from east
  const text = (t, a, b, align = 'left', colour = rgba(0.92), size = 12) => { x.font = `${size * u}px Barlow, sans-serif`; x.textBaseline = 'middle'; x.textAlign = align; x.lineJoin = 'round'; x.strokeStyle = '#1b1b1b'; x.lineWidth = 3.5 * u; x.strokeText(t, a, b); x.fillStyle = colour; x.fillText(t, a, b); };
  // where the view looks, and how far away things are
  { const r = 900 * k, g = x.createRadialGradient(gx, gy, 0, gx, gy, r); g.addColorStop(0, lime(0.42)); g.addColorStop(1, lime(0)); x.fillStyle = g; x.beginPath(); x.moveTo(gx, gy); x.arc(gx, gy, r, look - 0.4, look + 0.4); x.fill(); }
  if (full) for (const [m, t] of [[500, '500 m'], [1000, '1 km']]) { x.lineWidth = 0.8 * u; x.strokeStyle = lime(0.28); x.beginPath(); x.arc(gx, gy, m * k, 0, 7); x.stroke(); text(t, gx + m * k * Math.cos(2.7), gy + m * k * Math.sin(2.7), 'center', lime(0.8), 10.5); }
  for (const [n, p] of Object.entries(PLACES)) { const [a, b] = at(p.at), here = n === place, [side, dx, dy] = SIDE[n]; x.beginPath(); x.arc(a, b, (here ? 4 : 3.2) * u, 0, 7); x.fillStyle = here ? LIME : '#1b1b1b'; x.fill(); x.strokeStyle = here ? '#1b1b1b' : LIME; x.lineWidth = (here ? 1.6 : 1.4) * u; x.stroke(); text(p.name, a + dx * u, b + dy * u, side, here ? LIME : rgba(0.92), full ? 13 : 11.5); }
  // scale and north
  { const m = 1000 * k, a = 12 * u, b = W - 13 * u; x.strokeStyle = rgba(0.95); x.lineWidth = 1.3 * u; x.beginPath(); x.moveTo(a, b - 4 * u); x.lineTo(a, b); x.lineTo(a + m, b); x.lineTo(a + m, b - 4 * u); x.moveTo(a + m / 2, b); x.lineTo(a + m / 2, b - 3 * u); x.stroke(); text('1 km', a + m / 2, b - 11 * u, 'center', rgba(0.92), 11); }
  { const a = W - 15 * u, b = 13 * u; x.fillStyle = '#fff'; x.beginPath(); x.moveTo(a, b - 5 * u); x.lineTo(a + 3.6 * u, b + 4 * u); x.lineTo(a, b + 2 * u); x.lineTo(a - 3.6 * u, b + 4 * u); x.fill(); text('N', a, b + 12 * u, 'center', '#fff', 11); }
}
/** Which place lies under this point of the large map (0 to 1)? */
export const placeAt = (a, b) => { const p = [MID[0] + (a - 0.5) * SPAN, MID[1] + (b - 0.5) * SPAN]; let best = null, d = 230; for (const [n, q] of Object.entries(PLACES)) { const e = Math.hypot(q.at[0] - p[0], q.at[1] - p[1]); if (e < d) { d = e; best = n; } } return best; };
const WINDS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
/** Distance in metres and direction from one point to another. */
export const way = (from, to) => { const dx = to[0] - from[0], dz = to[1] - from[1]; return { far: Math.hypot(dx, dz), wind: WINDS[Math.round(Math.atan2(dx, -dz) / (Math.PI / 4) + 8) % 8] }; };
export const toWater = (p) => inland(...p);
