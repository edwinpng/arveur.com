// The globe of the media section on the main page: land as small hexagons, lifted and brightened by its height, the real day and night,
// and the places of places.js. Two layers drawn in the same step, so that marks never lag behind the ground:
// WebGL for the globe, a flat canvas above it for marks and names.
import { PLACES } from './places.js';

const $ = (id) => document.getElementById(id), view = $('view'), marks = $('marks'), x = marks.getContext('2d'), still = matchMedia('(prefers-reduced-motion: reduce)');
const gl = view.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: 'low-power' });
const RAD = Math.PI / 180, clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), mix = (a, b, t) => a + (b - a) * t, turn = (d) => ((d + 540) % 360 + 360) % 360 - 180; // the short way round
const LIME = '166,226,46', WHITE = '255,255,255', FOV = 26 * RAD, NEAR = 2.1, FAR = 7.5, START = 4.9;
/** The direction of a place from the middle of the globe: x to 0° E on the equator, y to the north pole. */
const dir = (lat, lon) => [Math.cos(lat * RAD) * Math.cos(lon * RAD), Math.sin(lat * RAD), -Math.cos(lat * RAD) * Math.sin(lon * RAD)];
for (const p of PLACES) Object.assign(p, { d: dir(p.lat, p.lon), ink: 0, tag: 0 });

// --- The camera: one state with its speed. Dragging, drifting and flying only change what pulls at it, never the state itself,
// so nothing can jump when one takes over from another. ------------------------------------------------------------------
const cam = { lon: -30, lat: 24, far: START, vLon: 0, vLat: 0, goalFar: START }, DRIFT = 1.6; // degrees a second, towards the east
let mode = 'drift', goal = null, since = 0, focus = null, hover = null, W = 1, H = 1, K = 1, mid = [0, 0], F = 1;
const calm = 4.5; // seconds without a touch until the tour goes on

// The tour stops at groups of places, or it would spend most of its time in Europe.
const stops = []; for (const p of PLACES) { const near = stops.find((s) => Math.hypot(turn(s.lon - p.lon) * Math.cos(p.lat * RAD), s.lat - p.lat) < 7); if (near) near.all.push(p); else stops.push({ lat: p.lat, lon: p.lon, all: [p] }); }
let stop = -1;
const fly = (p, tour = false) => { goal = { place: p, lat: clamp(p.lat - 4, -50, 58), lon: p.lon, tour }; mode = 'fly'; since = 0; setFocus(p); if (still.matches) { cam.lon = goal.lon; cam.lat = goal.lat; cam.vLon = cam.vLat = 0; } };
/** On to the next group of places east of here. */
function next() { let best = null, d = 1e9; stops.forEach((s, i) => { const e = (turn(s.lon - cam.lon) + 360) % 360; if (i !== stop && e > 3 && e < d) { d = e; best = i; } }); stop = best ?? 0; const s = stops[stop]; fly(s.all[Math.floor(Math.random() * s.all.length)], true); }

function move(dt) {
  since += dt; const k = (sec) => 1 - Math.exp(-dt / sec); if (W < 720) mid[1] += (H * ($('list').hidden ? 0.44 : 0.36) - mid[1]) * (still.matches ? 1 : k(0.22)); // on a phone it makes way for the list
  cam.far += (cam.goalFar - cam.far) * k(0.16);
  if (mode === 'drag') return;
  if (mode === 'fly') { // a spring without overshoot; its goal drifts on, so arriving is not a stop
    goal.lon += DRIFT * 0.35 * dt; const w = mix(0.3, 1.4, clamp(since / 0.9) ** 2 * (3 - 2 * clamp(since / 0.9))), a = turn(goal.lon - cam.lon), b = goal.lat - cam.lat; cam.vLon += (w * w * a - 2 * w * cam.vLon) * dt; cam.vLat += (w * w * b - 2 * w * cam.vLat) * dt;
    const fast = 75; cam.vLon = clamp(cam.vLon, -fast, fast); if (goal.tour && since > 6.5) next(); else if (!goal.tour && since > 14) { mode = 'drift'; since = 0; }
  } else { // rolls out after a throw and ends in a slow drift to the east
    cam.vLon += ((still.matches ? 0 : DRIFT) - cam.vLon) * k(0.9); cam.vLat += (-cam.vLat + (Math.abs(cam.lat) > 62 ? -Math.sign(cam.lat) * 3 : 0)) * k(0.7); if (since > calm && !hover && !still.matches && $('list').hidden) next();
  }
  cam.lon = turn(cam.lon + cam.vLon * dt); cam.lat = clamp(cam.lat + cam.vLat * dt, -85, 85);
}

// --- Projection, the same in the shader and here --------------------------------------------------------------------------
let fwd = [1, 0, 0], right = [0, 0, -1], up = [0, 1, 0]; const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function frame() { const a = cam.lat * RAD, o = cam.lon * RAD; fwd = dir(cam.lat, cam.lon); right = [-Math.sin(o), 0, -Math.cos(o)]; up = [-Math.sin(a) * Math.cos(o), Math.cos(a), Math.sin(a) * Math.sin(o)]; }
/** Where a point of the globe is on the page, and how much it faces us (0 at the horizon, 1 in the middle). */
const see = (d, r = 1.004) => { const z = dot(d, fwd) * r, s = F / (cam.far - z); return [mid[0] + dot(d, right) * r * s, mid[1] - dot(d, up) * r * s, (z - 1 / cam.far) / (1 - 1 / cam.far)]; };
/** The sun: where it stands overhead right now, good to about a degree. */
function sun() { const n = Date.now(), t = new Date(n), day = (n - Date.UTC(t.getUTCFullYear(), 0, 1)) / 864e5, b = (day - 80) / 365.25 * 2 * Math.PI, late = 9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b); return dir(23.44 * Math.sin(b), turn(180 - (day % 1) * 360 - late / 4)); }

// --- Drawing the globe -------------------------------------------------------------------------------------------------------
const SPHERE = [`#version 300 es
void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`, `#version 300 es
precision highp float; uniform vec2 uMid; uniform float uF, uFar, uH; uniform vec3 uX, uY, uZ, uSun; out vec4 c;
float rule(float v, float w) { float d = abs(fract(v - 0.5) - 0.5) / max(w, 1e-5); return 1.0 - smoothstep(0.4, 1.4, d); }
void main() {
  vec2 q = vec2(gl_FragCoord.x - uMid.x, gl_FragCoord.y - (uH - uMid.y)) / uF; vec3 v = normalize(vec3(q, -1.0)); // from the eye at (0, 0, far)
  float b = uFar * v.z, h = b * b - uFar * uFar + 1.0, edge = sqrt(max(uFar * uFar - b * b, 0.0)), w = fwidth(edge); vec3 back = vec3(24.0) / 255.0; float a = 0.0;
  float halo = exp(-max(edge - 1.0, 0.0) * 26.0) * step(1.0, edge); vec3 col = vec3(halo * 0.055); // added to the page behind it
  if (edge < 1.0 + w) { vec3 p = vec3(0.0, 0.0, uFar) + v * (-b - sqrt(max(h, 0.0))), n = uX * p.x + uY * p.y + uZ * p.z; float lit = smoothstep(-0.12, 0.22, dot(n, uSun)), rim = pow(1.0 - max(p.z, 0.0), 3.0);
    vec3 g = back * mix(0.62, 0.98, lit) + rim * 0.05; float la = asin(clamp(n.y, -1.0, 1.0)) * 57.29578 / 15.0, lo = atan(-n.z, n.x) * 57.29578 / 15.0, dl = min(fwidth(lo), fwidth(fract(lo + 0.5)));
    g += 0.045 * max(rule(la, fwidth(la)), rule(lo, dl) * smoothstep(6.0, 5.0, abs(la))) * smoothstep(0.0, 0.25, p.z); a = 1.0 - smoothstep(1.0 - w, 1.0 + w, edge); col = mix(col, g, a); }
  c = vec4(col, a);
}`];
// One point per tile; the shader lays the hexagon flat on the ground, so that it gets narrower towards the rim as a real tile would.
const DOTS = [`#version 300 es
in vec3 aP, aT; in float aH; uniform vec2 uMid, uSize; uniform float uF, uFar, uRise; uniform vec3 uX, uY, uZ, uSun; flat out vec4 vTo; out float vA, vS;
vec3 turned(vec3 v) { return vec3(dot(v, uX), dot(v, uY), dot(v, uZ)); }
void main() {
  float r = 1.002 + 0.022 * aH; vec3 p = turned(aP) * r, a = turned(aT) * r * 0.84, b = turned(cross(aP, aT)) * r * 0.84; float deep = uFar - p.z, s = uF / deep, face = (p.z - 1.0 / uFar) / (1.0 - 1.0 / uFar);
  vec2 at = (uMid + vec2(p.x, -p.y) * s) / uSize * 2.0 - 1.0; gl_Position = vec4(at.x, -at.y, 0.0, 1.0);
  vec2 u = (a.xy + p.xy * a.z / deep) * s, v = (b.xy + p.xy * b.z / deep) * s; u.y = -u.y; v.y = -v.y; // the tile's two axes on the screen
  float area = u.x * v.y - v.x * u.y; area = sign(area) * max(abs(area), 1e-4); vTo = vec4(v.y, -u.y, -v.x, u.x) / area; vS = 2.35 * max(length(u), length(v)) + 2.0; gl_PointSize = vS;
  float lit = smoothstep(-0.12, 0.22, dot(aP, uSun)); vA = (0.38 + 0.60 * aH) * mix(0.42, 1.0, lit) * smoothstep(0.0, 0.08, face) * mix(0.62, 1.0, min(1.0, face * 2.5)) * smoothstep(0.0, 0.08, uRise * 2.2 - 1.05 - aP.y);
  if (face <= 0.0) gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
}`, `#version 300 es
precision highp float; flat in vec4 vTo; in float vA, vS; out vec4 c;
void main() { vec2 q = mat2(vTo.xy, vTo.zw) * ((gl_PointCoord - 0.5) * vS); vec3 d = abs(vec3(q.x, 0.5 * q.x + 0.866025 * q.y, 0.5 * q.x - 0.866025 * q.y)); float e = max(d.x, max(d.y, d.z)) - 1.0, w = max(length(vTo.xz), length(vTo.yw)) * 0.9, a = vA * clamp(0.5 - e / w, 0.0, 1.0); c = vec4(a); }`];
function program([v, f]) { const p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h); gl.attachShader(p, h); } gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)); return { p, u: new Proxy({}, { get: (t, n) => (n in t ? t[n] : (t[n] = gl.getUniformLocation(p, n))) }) }; }
let sphere, dots, count = 0, rise = 0;
/** The tiles: an icosahedron whose 20 faces are divided into triangles. Around each corner lies a hexagon (a pentagon at the 12 corners of the solid, which no
    one notices at this size). All tiles are about the same size and there are no poles, where rows of latitude would leave a hole. */
const PARTS = 146; // tiles along an edge of the solid: 10 * PARTS² + 2 tiles, 0.43 degrees apart
const AROUND = [[-1, 1, 0], [1, -1, 0], [0, 1, -1], [0, -1, 1], [1, 0, -1], [-1, 0, 1]];
/** Half the way to the next tile, along the ground: its direction from one neighbour, its length from all of them, or the seams between the faces show. */
const half = (p, near) => { const far = near.reduce((t, q) => t + Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]), 0) / near.length, q = near[0], d = p[0] * q[0] + p[1] * q[1] + p[2] * q[2], t = q.map((a, i) => a - d * p[i]), l = Math.hypot(...t); return t.map((a) => a / l * far / 2); };
async function tiles(each) {
  const g = (1 + Math.sqrt(5)) / 2, n = Math.hypot(1, g), V = [[-1, g, 0], [1, g, 0], [-1, -g, 0], [1, -g, 0], [0, -1, g], [0, 1, g], [0, -1, -g], [0, 1, -g], [g, 0, -1], [g, 0, 1], [-g, 0, -1], [-g, 0, 1]].map((v) => v.map((q) => q / n));
  const F = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]], N = PARTS, S = Array.from({ length: N + 3 }, (_, i) => Math.sin((i - 1) / N * Math.acos(1 / Math.sqrt(5)))), seen = new Set();
  const at = (A, B, C, i, j, k) => { const a = S[i + 1], b = S[j + 1], c = S[k + 1], x = A[0] * a + B[0] * b + C[0] * c, y = A[1] * a + B[1] * b + C[1] * c, z = A[2] * a + B[2] * b + C[2] * c, l = Math.sqrt(x * x + y * y + z * z); return [x / l, y / l, z / l]; };
  for (const [a, b, c] of F) { await new Promise((ok) => setTimeout(ok)); /* one face at a time, so that scrolling stays smooth */ const A = V[a], B = V[b], C = V[c]; for (let i = 0; i <= N; i++) for (let j = 0; j <= N - i; j++) { const k = N - i - j;
    if (!i || !j || !k) { const e = !i ? [b, c, j] : !j ? [a, c, i] : [a, b, i], key = i === N || j === N || k === N ? `${i === N ? a : j === N ? b : c}` : e[0] < e[1] ? `${e[0]} ${e[1]} ${e[2]}` : `${e[1]} ${e[0]} ${N - e[2]}`; if (seen.has(key)) continue; seen.add(key); } // edges belong to two faces
    each(at(A, B, C, i, j, k), () => AROUND.filter(([u, v, o]) => i + u >= 0 && j + v >= 0 && k + o >= 0).map(([u, v, o]) => at(A, B, C, i + u, j + v, k + o))); } }
}
/** Reads the map (0: water, 16 to 240: land by height) at every tile. Each place gets the tile closest to it; where two want the same one, the
    second takes the closest that is free. */
async function land() {
  const im = new Image(); im.src = new URL('land.webp', import.meta.url).href; await im.decode(); const c = document.createElement('canvas'), w = c.width = im.width, h = c.height = im.height, g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0); const px = g.getImageData(0, 0, w, h).data, out = [], wish = [];
  const add = (p, to, v) => { const t = half(p, to()); out.push(p[0], p[1], p[2], t[0], t[1], t[2], v); };
  await tiles((p, to) => {
    const y = Math.min(h - 1, Math.floor((0.5 - Math.asin(clamp(p[1], -1, 1)) / Math.PI) * h)), v = px[(y * w + Math.min(w - 1, Math.floor((0.5 + Math.atan2(-p[2], p[0]) / (2 * Math.PI)) * w))) * 4]; if (v > 8) add(p, to, clamp((v - 16) / 224));
    for (const q of PLACES) if (Math.abs(q.d[1] - p[1]) < 0.02) { const d = q.d[0] * p[0] + q.d[1] * p[1] + q.d[2] * p[2]; if (d > 0.99985) wish.push({ d, q, p, to, v }); }
  });
  const taken = new Set(), done = new Set(); wish.sort((a, b) => b.d - a.d); for (const o of wish) { if (done.has(o.q) || taken.has(o.p)) continue; done.add(o.q); taken.add(o.p); const a = half(o.p, o.to()), b = [o.p[1] * a[2] - o.p[2] * a[1], o.p[2] * a[0] - o.p[0] * a[2], o.p[0] * a[1] - o.p[1] * a[0]]; o.q.tile = { p: o.p, a, b, r: 1.002 + 0.022 * clamp((o.v - 16) / 224) }; }
  const data = new Float32Array(out); count = data.length / 7; gl.bindVertexArray(dots.a); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  for (const [n, size, off] of [['aP', 3, 0], ['aT', 3, 12], ['aH', 1, 24]]) { const l = gl.getAttribLocation(dots.p, n); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, size, gl.FLOAT, false, 28, off); }
}
function globe(s) {
  for (const q of [sphere, dots]) { gl.useProgram(q.p); gl.uniform2f(q.u.uMid, mid[0] * K, mid[1] * K); gl.uniform1f(q.u.uF, F * K); gl.uniform1f(q.u.uFar, cam.far); gl.uniform3fv(q.u.uX, right); gl.uniform3fv(q.u.uY, up); gl.uniform3fv(q.u.uZ, fwd); gl.uniform3fv(q.u.uSun, s); }
  gl.useProgram(sphere.p); gl.uniform1f(sphere.u.uH, H * K); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.disable(gl.BLEND); gl.bindVertexArray(sphere.a); gl.drawArrays(gl.TRIANGLES, 0, 3); if (!count) return;
  gl.useProgram(dots.p); gl.uniform2f(dots.u.uSize, W * K, H * K); gl.uniform1f(dots.u.uRise, rise); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.bindVertexArray(dots.a); gl.drawArrays(gl.POINTS, 0, count);
}

// --- Marks and names ------------------------------------------------------------------------------------------------------------
let lock = 1, drawn = 0;
/** A place's tile as a path, at least `least` points wide from the middle, so that it can be found from far away. */
function hexagon(p, least) {
  const { a, b } = p.tile, d = p.tile.p, r = p.tile.r, wide = Math.hypot(...a) * r * F / (cam.far - p.z), k = Math.max(0.94, least / wide); x.beginPath();
  for (let i = 0; i < 6; i++) { const t = (i * 60 + 30) * RAD, c = Math.cos(t) * 1.1547 * k, s = Math.sin(t) * 1.1547 * k, [u, v] = see([d[0] + a[0] * c + b[0] * s, d[1] + a[1] * c + b[1] * s, d[2] + a[2] * c + b[2] * s], r); if (i) x.lineTo(u, v); else x.moveTo(u, v); } x.closePath();
}
// Names stand on the outer side of their place: right of it on the right half of the globe, left of it on the left. So at the horizon a name lies
// outside the globe and goes together with its place, instead of staying behind on the ground. It changes sides while it is faded out.
function labels(dt) {
  x.clearRect(0, 0, W, H); const k = 1 - Math.exp(-dt * 7), turnNo = ++drawn, boxes = [], points = [], big = Math.min(1.25, 4.9 / cam.far), R = F / Math.sqrt(cam.far * cam.far - 1); x.font = '14px Barlow, sans-serif'; x.textBaseline = 'middle'; lock += (1 - lock) * (1 - Math.exp(-dt * 5));
  for (const p of PLACES) { const d = p.tile?.p || p.d, [a, b, f] = see(d, p.tile?.r); p.z = dot(d, fwd); p.at = f > 0.02 ? [a, b] : null; if (f > 0.05) points.push(p); p.face = f; p.ink += ((f > 0.05 ? 1 : 0) - p.ink) * k; if (still.matches) p.ink = f > 0.05 ? 1 : 0;
    const off = (a - mid[0]) / R; p.side ||= off < -0.45 ? -1 : 1; p.want = p.side > 0 ? (off < -0.55 ? -1 : 1) : (off > -0.35 ? 1 : -1); if (p.want !== p.side && (p.tag < 0.06 || still.matches)) p.side = p.want; }
  // names, the chosen place first; a name that would cover another one waits
  for (const p of [focus, hover, ...PLACES]) {
    if (!p || p.seen === turnNo) continue; p.seen = turnNo; let show = false;
    if (p.at && p.face > 0.12) { const w = p.w ||= x.measureText(p.name).width, n = p.side, far = p.at[0] + n * (18 + w), close = p.at[0] + n * 10, r = [Math.min(far, close), p.at[1] - 10, Math.max(far, close), p.at[1] + 10]; if (p === focus) { if (n > 0) r[0] = p.at[0] - 20; else r[2] = p.at[0] + 20; } const slack = p.tag > 0.5 ? 3 : 0; /* a name that is there already stays a little longer, so that it does not flicker */ show = p === focus || p === hover || (r[2] < W - 8 && r[0] > 8 && !boxes.some((q) => r[0] + slack < q[2] && r[2] - slack > q[0] && r[1] + slack < q[3] && r[3] - slack > q[1]) && !points.some((q) => q !== p && q.at[0] > r[0] - 2 + slack && q.at[0] < r[2] + 2 - slack && q.at[1] > r[1] + slack && q.at[1] < r[3] - slack)); if (show) boxes.push(r); }
    p.tag += ((show && p.want === p.side ? 1 : 0) - p.tag) * (p.want === p.side ? k : 1 - Math.exp(-dt * 16));
  }
  for (const p of [...PLACES.filter((q) => q !== focus), focus]) {
    if (!p?.at || p.ink < 0.01) continue; const [a, b] = p.at, on = p === focus || p === hover, i = p.ink * clamp(p.face * 8);
    if (p.tile) { hexagon(p, (on ? 4.2 : 2.7) * big); x.lineWidth = 2.5; x.lineJoin = 'round'; x.strokeStyle = `rgba(24,24,24,${0.9 * i})`; x.stroke(); x.fillStyle = `rgba(${LIME},${i})`; x.fill(); }
    if (p.tag > 0.02) { const n = p.side, off = n * (p === focus ? 24 : 11), w = p.w || 0; x.textAlign = n > 0 ? 'left' : 'right'; x.globalAlpha = p.tag * i; if (p === focus) { x.fillStyle = 'rgba(24,24,24,.82)'; x.beginPath(); x.roundRect(n > 0 ? a + off - 5 : a + off - w - 5, b - 11, w + 10, 22, 3); x.fill(); } x.lineWidth = 4; x.lineJoin = 'round'; x.strokeStyle = 'rgba(24,24,24,.85)'; x.strokeText(p.name, a + off, b); x.fillStyle = on ? `rgb(${LIME})` : '#fff'; x.fillText(p.name, a + off, b); x.globalAlpha = 1; }
  }
  if (focus?.at) { const [a, b] = focus.at, r = mix(44, 14, lock), c = 6; x.strokeStyle = `rgba(${LIME},${0.95 * focus.ink * clamp(focus.face * 7) * clamp(lock * 2)})`; x.lineWidth = 1.5; x.beginPath(); for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { x.moveTo(a + i * r, b + j * (r - c)); x.lineTo(a + i * r, b + j * r); x.lineTo(a + i * (r - c), b + j * r); } x.stroke(); }
}
const degrees = (v, a, b) => `${Math.abs(v).toFixed(2)}° ${v < 0 ? b : a}`;
function setFocus(p) {
  if (focus === p) return; if (part && !$('list').hidden) continent(p.on); focus = p; lock = 0; $('name').textContent = p.name; $('where').textContent = `${degrees(p.lat, 'N', 'S')}, ${degrees(p.lon, 'E', 'W')}`;
  $('text').textContent = p.text || ''; $('text').hidden = !p.text; $('photo').hidden = !p.photo; if (p.photo) { $('photo').src = p.photo; $('photo').alt = p.name; } $('link').hidden = !p.link; if (p.link) $('link').href = p.link;
  for (const b of $('names').querySelectorAll('button')) b.setAttribute('aria-current', String(b.textContent === p.name));
}

// --- Hands ------------------------------------------------------------------------------------------------------------------------
const fingers = new Map(); let pinch = 0, moved = 0, lastMove = 0;
const nearest = (a, b, reach) => { let best = null, d = reach; for (const p of PLACES) if (p.at && p.face > 0.08) { const e = Math.hypot(p.at[0] - a, p.at[1] - b); if (e < d) { d = e; best = p; } } return best; };
const spot = (e) => { const r = marks.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }, zoom = (f) => { cam.goalFar = clamp(cam.goalFar * f, NEAR, FAR); };
// A finger on the globe moves only the globe, a finger beside it only the page. A strip along both sides always belongs to the page, also when the globe fills the screen
const onGlobe = ([a, b]) => a > 24 && a < W - 24 && Math.hypot(a - mid[0], b - mid[1]) < F / Math.sqrt(cam.far * cam.far - 1) + 6;
marks.addEventListener('touchstart', (e) => { if (e.cancelable && (fingers.size || [...e.touches].some((t) => onGlobe(spot(t))))) e.preventDefault(); }, { passive: false });
marks.addEventListener('pointerdown', (e) => { if (e.button || (e.pointerType === 'touch' && !fingers.size && !onGlobe(spot(e)))) return; try { marks.setPointerCapture(e.pointerId); } catch { /* the pointer is gone already */ } fingers.set(e.pointerId, spot(e)); if (fingers.size === 1) { mode = 'drag'; moved = 0; cam.vLon = cam.vLat = 0; lastMove = performance.now(); } else pinch = 0; marks.classList.add('held'); });
marks.addEventListener('pointermove', (e) => {
  const p = spot(e), was = fingers.get(e.pointerId); if (!was) { hover = e.pointerType === 'mouse' ? nearest(...p, 16) : null; marks.classList.toggle('hit', !!hover); return; } fingers.set(e.pointerId, p);
  if (fingers.size === 2) { const [a, b] = [...fingers.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) { zoom(pinch / d); cam.far = cam.goalFar; } pinch = d; moved = 99; }
  // the ground under the pointer stays under the pointer
  const per = (cam.far - 1) / F / RAD / fingers.size, dx = p[0] - was[0], dy = p[1] - was[1], a = -dx * per / Math.max(0.35, Math.cos(cam.lat * RAD)), b = dy * per; moved += Math.hypot(dx, dy); cam.lon = turn(cam.lon + a); cam.lat = clamp(cam.lat + b, -85, 85);
  const n = performance.now(), dt = Math.max(n - lastMove, 4) / 1000, k = 1 - Math.exp(-dt / 0.05); lastMove = n; cam.vLon += (a / dt - cam.vLon) * k; cam.vLat += (b / dt - cam.vLat) * k;
});
const lift = (e) => { if (!fingers.delete(e.pointerId)) return; pinch = 0; if (fingers.size) return; marks.classList.remove('held'); mode = 'drift'; since = 0; if (performance.now() - lastMove > 90 || still.matches) cam.vLon = cam.vLat = 0; cam.vLon = clamp(cam.vLon, -260, 260); cam.vLat = clamp(cam.vLat, -160, 160); if (moved < 6 && e.type === 'pointerup') { const p = nearest(...spot(e), e.pointerType === 'mouse' ? 16 : 28); if (p) fly(p); } };
marks.addEventListener('pointerup', lift); marks.addEventListener('pointercancel', lift); marks.addEventListener('pointerleave', () => { hover = null; marks.classList.remove('hit'); });
// the wheel scrolls the page; with Ctrl, or two fingers on a touchpad, it zooms
marks.addEventListener('wheel', (e) => { if (!e.ctrlKey) return; e.preventDefault(); zoom(Math.exp(clamp(e.deltaY * (e.deltaMode ? 16 : 1), -240, 240) * (Math.abs(e.deltaY) < 50 ? 0.008 : 0.002))); if (mode === 'drift') since = 0; }, { passive: false });
const step = (by) => fly(PLACES[(Math.max(0, PLACES.indexOf(focus)) + by + PLACES.length) % PLACES.length]);
$('back').addEventListener('click', () => step(-1)); $('on').addEventListener('click', () => step(1)); $('closer').addEventListener('click', () => zoom(0.75)); $('away').addEventListener('click', () => zoom(1.33));
marks.addEventListener('keydown', (e) => { const f = { ArrowLeft: () => step(-1), ArrowRight: () => step(1), '+': () => zoom(0.8), '=': () => zoom(0.8), '-': () => zoom(1.25) }[e.key]; if (f) { e.preventDefault(); f(); } });
// The places by continent. The globe turns to the continent and stays in sight, so the list is small and stands right above its button
const LANDS = { Europe: [43, 8], Asia: [30, 108], 'North America': [36, -84], Africa: [22, -2] }; let part = '';
function continent(name, look) {
  if (look) { goal = { lat: LANDS[name][0], lon: LANDS[name][1] }; mode = 'fly'; since = 0; if (still.matches) { cam.lon = goal.lon; cam.lat = goal.lat; } }
  if (part === name) return; part = name; for (const b of $('parts').children) b.setAttribute('aria-pressed', String(b.textContent === name));
  $('names').replaceChildren(...PLACES.filter((p) => p.on === name).sort((a, b) => a.name.localeCompare(b.name)).map((p) => { const l = document.createElement('li'), b = document.createElement('button'); b.type = 'button'; b.textContent = p.name; b.setAttribute('aria-current', String(p === focus)); b.addEventListener('click', () => fly(p)); l.append(b); return l; })); $('names').scrollLeft = 0;
}
$('parts').append(...Object.keys(LANDS).map((name) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = name; b.addEventListener('click', () => continent(name, true)); return b; }));
function places(open) { $('list').hidden = !open; $('media').classList.toggle('choosing', open); $('all').setAttribute('aria-expanded', String(open)); $('all').textContent = open ? 'Close' : 'All places'; since = 0; if (open) { if (goal) goal.tour = false; part = ''; continent(focus?.on || 'Europe'); $('names').querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest', inline: 'center' }); } }
$('all').addEventListener('click', () => places($('list').hidden)); addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('list').hidden) { places(false); $('all').focus(); } });

// --- Running ----------------------------------------------------------------------------------------------------------------------
function fit() {
  const r = view.getBoundingClientRect(); W = r.width; H = r.height; K = Math.min(devicePixelRatio || 1, 2); for (const c of [view, marks]) { c.width = Math.round(W * K); c.height = Math.round(H * K); } x.setTransform(K, 0, 0, K, 0, 0); gl.viewport(0, 0, view.width, view.height);
  const tall = W < 720; mid = [W / 2, tall ? H * 0.44 : H * 0.5]; F = Math.min(H * (tall ? 0.8 : 0.92), W * (tall ? 1.0 : 0.95)) / 2 / Math.tan(FOV / 2) * 0.98; // at START the globe fills most of the height
}
let last = 0, asked = 0;
let near = true; // drawn only while it is on the screen
function draw(now) { asked = 0; if (document.hidden || !near) { last = 0; return; } asked = requestAnimationFrame(draw); const dt = last ? Math.min((now - last) / 1000, 0.05) : 0.016; last = now; if (count) rise = still.matches ? 1 : Math.min(1, rise + dt / 1.1); move(dt); frame(); globe(sun()); labels(dt); }
const wake = () => { if (!asked) asked = requestAnimationFrame(draw); };
try {
  if (!gl) throw new Error('no WebGL 2'); const empty = gl.createVertexArray(); sphere = { ...program(SPHERE), a: empty }; dots = { ...program(DOTS), a: gl.createVertexArray() };
  fit(); new ResizeObserver(() => { fit(); wake(); }).observe(view); new IntersectionObserver(([e]) => { near = e.isIntersecting; if (near) wake(); }, { rootMargin: '80px' }).observe(view); document.addEventListener('visibilitychange', wake); view.addEventListener('webglcontextlost', () => { near = false; $('media').classList.add('flat'); });
  setFocus(PLACES.find((p) => p.name === 'Munich') || PLACES[0]); fly(focus, true); wake(); land().catch(console.error).then(() => { $('media').classList.add('on'); dispatchEvent(new Event('globe')); }); document.fonts?.load('14px Barlow').then(() => { for (const p of PLACES) p.w = 0; });
  window.globe = { cam, PLACES, fly, get mode() { return mode; }, get focus() { return focus; } };
} catch (e) { console.error(e); $('media').classList.add('flat', 'on'); dispatchEvent(new Event('globe')); places(true); $('none').hidden = false; }
