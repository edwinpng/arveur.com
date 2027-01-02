// The 20 ft container: plain painted steel, lettering, and an open side to look at the load. Its inside
// is the real size (see pack.js). The markings are generic; no shipping line's name or number is used.
import { BufferGeometry, CanvasTexture, DoubleSide, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, PointLight, SRGBColorSpace, Box3, BoxGeometry } from '/vendor/three/three.min.mjs';
import { ghost, hazy, indoor, mat, painted as solid, paintedIndoors, sheetIndoors } from './materials.js';
import { model, structure } from './models.js';
import { CONTAINER, PALLET } from './pack.js';

const L = CONTAINER.l, W = CONTAINER.w, H = CONTAINER.h, F = 0.16;

/** A picture for the lettering. draw(x, w, h) paints white on nothing. */
function lettering(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.fillStyle = '#f1efe6'; draw(x, w, h);
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 8; return t;
}
/** A sheet of corrugated steel from x0 to x1, facing +z: flat, slope, flat, slope. The lettering uses
    the same folds, so that it lies on the steel like paint. */
const PITCH = 0.278, DEEP = 0.036, FOLDS = [[0, 0], [0.072, 0], [0.139, 1], [0.211, 1]];
function corrugated(x0, x1, y0, y1, inside = false) { // inside: the same sheet, seen from behind
  const cut = []; for (let n = Math.floor(x0 / PITCH) - 1; n * PITCH < x1 + PITCH; n++) for (const [x, k] of FOLDS) cut.push([n * PITCH + x, k * DEEP]);
  const depth = (x) => { const i = cut.findIndex((c) => c[0] >= x), [a, b] = [cut[i - 1], cut[i]]; return a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]); }, line = [[x0, depth(x0)], ...cut.filter(([x]) => x > x0 + 1e-6 && x < x1 - 1e-6), [x1, depth(x1)]], p = [], uv = [];
  for (let i = 1; i < line.length; i++) { const [a, b] = [line[i - 1], line[i]]; for (const [q, y] of [[a, y0], [b, y0], [b, y1], [a, y0], [b, y1], [a, y1]]) { p.push(q[0], y, q[1]); uv.push((q[0] - x0) / (x1 - x0), (y - y0) / (y1 - y0)); } }
  if (inside) for (let i = 0; i < p.length; i += 9) for (let k = 0; k < 3; k++) [p[i + 3 + k], p[i + 6 + k]] = [p[i + 6 + k], p[i + 3 + k]];
  const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute(p, 3)); g.setAttribute('uv', new Float32BufferAttribute(uv, 2)); g.computeVertexNormals(); return g;
}

// --- What travels inside ---------------------------------------------------------------------------------
const mine = (g) => { g.traverse((m) => { if (m.isMesh) m.userData.mine = true; }); return g; };
const tint = (g, idea) => { if (idea) g.traverse((m) => { if (m.isMesh) { m.castShadow = false; if (m.material === solid) m.material = ghost; } }); return g; };
const pallet = () => mine(structure((b, k) => {
  const w = k.mat('#c3a06d', 0.9), d = k.mat('#a98655', 0.95);
  for (const z of [-0.35, 0, 0.35]) { b.add(k.box(1.2, 0.022, z ? 0.1 : 0.145, 0.003), d, 0, 0.011, z); for (const x of [-0.52, 0, 0.52]) b.add(k.box(0.145, 0.078, z ? 0.1 : 0.145, 0.003), d, x, 0.061, z); }
  for (const x of [-0.52, 0, 0.52]) b.add(k.box(0.145, 0.022, 0.8, 0.003), w, x, 0.111, 0);
  for (const [z, s] of [[-0.3275, 0.145], [-0.165, 0.1], [0, 0.145], [0.165, 0.1], [0.3275, 0.145]]) b.add(k.box(1.2, 0.022, s, 0.003), w, 0, 0.133, z);
}));
/** Two lashing straps over a pallet: each follows the outline of what lies below it. */
function straps(items, a, b) {
  return mine(structure((d, k) => {
    const band = k.mat('#e2701f', 0.7);
    for (const x of [-0.31, 0.31]) {
      const at = items.filter((q) => Math.abs(a + q.x - x) < q.sx / 2 + 0.02), pts = [[-0.41, 0.12], [0.41, 0.12]]; for (const q of at) for (const s of [-1, 1]) pts.push([b + q.z + s * (q.sz / 2 + 0.003), PALLET.h + q.y + q.sy + 0.004]);
      pts.sort((p, q) => p[0] - q[0] || p[1] - q[1]); const hull = []; // the upper outline, from left to right
      for (const p of pts) { while (hull.length > 1) { const [m, n] = hull.slice(-2); if ((n[0] - m[0]) * (p[1] - m[1]) - (n[1] - m[1]) * (p[0] - m[0]) >= -1e-9) hull.pop(); else break; } hull.push(p); }
      hull.slice(1).forEach((p, i) => { const q = hull[i], dz = p[0] - q[0], dy = p[1] - q[1], n = Math.hypot(dz, dy); if (n > 0.004) d.add(k.box(0.036, 0.003, n + 0.004, 0.001), band, x, (p[1] + q[1]) / 2, (p[0] + q[0]) / 2, -Math.atan2(dy, dz)); });
      const p = hull.at(-1), q = hull.at(-2), y = Math.min(0.5, q[1] * 0.6), z = p[0] + (q[0] - p[0]) * (y - p[1]) / Math.max(0.01, q[1] - p[1]), t = Math.atan2(q[0] - p[0], q[1] - p[1]); d.add(k.box(0.05, 0.11, 0.024, 0.006), k.C.steel, x, y, z + 0.012, t); d.add(k.box(0.044, 0.06, 0.02, 0.005), k.C.black, x, y + 0.05, z + 0.026, t + 0.3);
    }
  }));
}
/** Number plates of the boxes, on all four sides. */
const plates = new Map();
function plate(n, l, w, y) {
  if (!plates.has(n)) { const c = document.createElement('canvas'); c.width = 128; c.height = 88; const x = c.getContext('2d'); x.fillStyle = '#f3f2ec'; x.fillRect(0, 0, 128, 88); x.fillStyle = '#1b1b1b'; x.font = '600 74px Barlow, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(n, 64, 48); const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 8; plates.set(n, hazy(new MeshStandardMaterial({ map: t, roughness: 0.7 }))); }
  const p = [], uv = [], u = 0.05, v = 0.034, quad = [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]];
  for (let s = 0; s < 4; s++) { const e = (s % 2 ? l : w) / 2 + 0.002, off = (s % 2 ? w : l) * 0.28, [c, d] = [[1, 0], [0, 1], [-1, 0], [0, -1]][s]; for (const [i, j] of quad) { const r = i * u - off; p.push(r * c + e * d, y + j * v, e * c - r * d); uv.push((i + 1) / 2, (j + 1) / 2); } }
  const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute(p, 3)); g.setAttribute('uv', new Float32BufferAttribute(uv, 2)); g.computeVertexNormals(); const m = new Mesh(g, plates.get(n)); m.userData.mine = true; return m;
}
const unseen = new MeshBasicMaterial({ visible: false });
/** One packed thing, in the size it takes up, standing on y = 0. */
function piece(q) {
  const t = q.p, g = new Group(), [l, h, w] = [q.sx, q.sy, q.sz].map((v) => v - 0.006), long = l >= w, end = Math.max(l, w), side = Math.min(l, w);
  const hit = new Mesh(new BoxGeometry(l, h, w), unseen); hit.position.y = h / 2; hit.userData = { box: t, mine: true }; g.add(hit);
  const shape = new Group(); shape.rotation.y = long ? 0 : Math.PI / 2; g.add(shape);
  if (t.kind === 'gear') { // the thing itself
    const m = model(t.id), b = new Box3().setFromObject(m), s = b.getSize(new Box3().min.clone()), c = b.getCenter(s.clone()), k = Math.min(1, end / s.x, h / s.y, side / s.z); m.scale.setScalar(k); m.position.set(-c.x * k, -b.min.y * k, -c.z * k); shape.add(tint(m, t.idea)); return g;
  }
  shape.add(tint(mine(structure((b, k) => {
    if (t.kind === 'box') { // Eurobox with a lid: ribs, rim, grip holes
      const c = k.mat('#7f878e', 0.62), d = k.mat('#697178', 0.62), n = Math.round(end / 0.1), y = h - 0.03;
      b.add(k.box(end - 0.03, y, side - 0.03, 0.012), c, 0, y / 2, 0); for (const v of [0.035, y - 0.045]) b.add(k.box(end - 0.012, 0.014, side - 0.012, 0.004), c, 0, v, 0);
      for (let i = 0; i <= n; i++) for (const s of [-1, 1]) if (Math.abs(i / n - 0.5) > 0.01 && Math.abs(i / n - (s > 0 ? 0.22 : 0.78)) > 0.13) b.add(k.box(0.009, y - 0.07, 0.012, 0.002, 1), c, -end / 2 + 0.03 + i * (end - 0.06) / n, y / 2, s * (side / 2 - 0.012));
      for (const s of [-1, 1]) { b.add(k.box(0.012, 0.034, 0.1, 0.004), k.C.black, s * (end / 2 - 0.012), y - 0.085, 0); b.add(k.box(0.02, 0.03, 0.05, 0.004), k.C.graphite, s * (end / 2 - 0.004), h - 0.045, 0); }
      b.add(k.box(end, 0.022, side, 0.006), d, 0, y + 0.004, 0); b.add(k.box(end - 0.05, 0.016, side - 0.05, 0.006), d, 0, h - 0.009, 0);
    } else if (t.kind === 'bag') { // padded bag with grips and a zip
      const c = k.mat('#2d3238', 0.92), r = Math.min(h, side) * 0.32; b.add(k.box(end, h, side, r, 5), c, 0, h / 2, 0); b.add(k.box(end * 0.86, 0.004, 0.012, 0.001), k.C.steel, 0, h + 0.0005, side * 0.12);
      for (const x of [-0.17, 0.17]) b.add(k.box(0.036, h + 0.006, side + 0.006, r, 4), k.C.black, x * Math.min(1, end / 0.8), h / 2, 0);
    } else if (t.kind === 'flat') { b.add(k.box(end, h, side, 0.014), k.C.light, 0, h / 2, 0); b.add(k.box(end + 0.004, 0.006, side + 0.004, 0.002), k.C.dark, 0, h / 2, 0); b.add(k.box(0.13, 0.02, 0.02, 0.006), k.C.black, 0, h / 2, side / 2 + 0.002);
    } else { b.add(k.box(end, h, side, 0.007), k.C.card, 0, h / 2, 0); b.add(k.box(end + 0.002, h * 0.36, 0.055, 0.001, 1), k.C.tape, 0, h * 0.82, 0); b.add(k.box(end * 0.98, 0.002, 0.055, 0.0008, 1), k.C.tape, 0, h + 0.0005, 0); for (const s of [-1, 1]) b.add(k.box(0.14, 0.09, 0.002, 0.0008, 1), k.C.white, s * end * 0.24, h * 0.6, s * (side / 2 + 0.0005)); }
  })), t.idea));
  if (t.kind === 'box' && !t.idea) shape.add(plate(t.no, end - 0.012, side - 0.012, h * 0.5)); return g;
}

const decal = (map) => hazy(new MeshStandardMaterial({ map, transparent: true, depthWrite: false, roughness: 0.75, polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -8 }));

// The logo is the team's own file, in white.
const LOGO = { name: 'WARR Rocketry', file: './warr-rocketry.svg' };
/** Outside it has the size of ISO 668: 6058 x 2438 x 2591 mm, with corner fittings of 178 x 162 x 118 mm. Every part ends in the next one. */
const OL = 6.058, OW = 2.438, OH = 2.591, TOP = OH - 0.006, OPEN = 1.95; // OPEN: how far a door is turned, in radians
const hinge = (s) => [OL / 2 - 0.012, s * (OW / 2 - 0.03)];
/** One of the two doors, drawn closed: side -1 or 1. u runs along it from the hinge, `out` away from the container. */
function door(b, k, s, skin, frame) {
  const [hx, hz] = hinge(s), long = 1.165, tall = 2.28, y0 = F + 0.055, mid = y0 + tall / 2, put = (w, h, d, m, u, y, out, r = 0.006) => b.add(k.box(d, h, w, r, 1), m, hx + out, y, hz - s * u);
  put(long, tall, 0.036, skin, long / 2 + 0.012, mid, 0.018); for (const [u, y, w, h] of [[long / 2 + 0.012, y0 + 0.05, long, 0.1], [long / 2 + 0.012, y0 + tall - 0.05, long, 0.1], [0.06, mid, 0.1, tall], [long - 0.04, mid, 0.1, tall], [long / 2 + 0.012, mid, long, 0.08]]) put(w, h, 0.05, frame, u, y, 0.022);
  for (const u of [0.30, 0.86]) { put(0.032, tall + 0.05, 0.032, k.C.steel, u, mid, 0.066, 0.012); for (const y of [0.12, 0.8, 1.45, 2.14]) put(0.1, 0.06, 0.05, k.C.dark, u, y0 + y, 0.055); put(0.36, 0.036, 0.022, k.C.steel, u + (u < 0.5 ? 0.16 : -0.16), y0 + 0.95, 0.088); } // locking bars with guides and a handle
  for (const y of [0.25, 0.85, 1.45, 2.05]) b.add(k.cyl(0.022, 0.14), k.C.dark, hx + 0.006, y0 + y, hz);
}
/** What lies inside when one looks in from outside: a store that has been in use for a while. Invented, and not on the packing list. */
function store(b, k) {
  const C = k.C, grey = k.mat('#7f878e', 0.62), lid = k.mat('#5f676e', 0.62), red = k.mat('#a8322a', 0.55), wood = k.mat('#a98655', 0.95), y0 = F, back = -L / 2, left = -W / 2, right = W / 2;
  const eurobox = (x, y, z, h = 0.28, turned = 0) => { b.add(k.box(0.6, h, 0.4, 0.012, 1), grey, x, y + h / 2, z, 0, turned); b.add(k.box(0.61, 0.03, 0.41, 0.008, 1), lid, x, y + h - 0.004, z, 0, turned); return y + h + 0.009; };
  const card = (x, y, z, w, h, d, r = 0) => { b.add(k.box(w, h, d, 0.006, 1), C.card, x, y + h / 2, z, 0, r); b.add(k.box(w + 0.003, h * 0.3, 0.05, 0.001, 1), C.tape, x, y + h * 0.855, z, 0, r); };
  // a shelf along one side
  for (const x of [-1.6, 0.1, 1.8]) for (const z of [left + 0.05, left + 0.47]) b.add(k.box(0.04, 1.9, 0.04, 0.003, 1), C.graphite, x, y0 + 0.95, z);
  for (const y of [0.12, 0.72, 1.32, 1.88]) b.add(k.box(3.46, 0.03, 0.47, 0.003, 1), wood, 0.1, y0 + y, left + 0.26);
  for (const [x, n, h] of [[1.42, 0, 0.28], [0.72, 0, 0.28], [-0.4, 0, 0.32], [-1.15, 0, 0.28], [1.45, 1, 0.24], [-0.35, 1, 0.28], [0.5, 2, 0.24], [-1.1, 2, 0.28]]) eurobox(x, y0 + [0.135, 0.735, 1.335][n], left + 0.27, h);
  card(0.72, y0 + 0.735, left + 0.27, 0.42, 0.34, 0.34, 0.1); card(-1.1, y0 + 0.735, left + 0.27, 0.5, 0.3, 0.36); card(1.35, y0 + 1.335, left + 0.27, 0.5, 0.36, 0.34, -0.08);
  // on the other side: boxes on a pallet, a case, canisters, a sack truck, drums of cable
  for (const z of [-0.33, 0, 0.33]) b.add(k.box(1.2, 0.1, 0.1, 0.004, 1), wood, -1.5, y0 + 0.05, right - 0.48 + z); b.add(k.box(1.2, 0.04, 0.8, 0.004, 1), wood, -1.5, y0 + 0.118, right - 0.48);
  for (const [x, z] of [[-1.81, -0.2], [-1.19, -0.2], [-1.81, 0.21], [-1.19, 0.21]]) { let y = y0 + 0.136; const n = x < -1.5 ? 4 : z > 0 ? 3 : 2; for (let i = 0; i < n; i++) y = eurobox(x, y, right - 0.48 + z); }
  b.add(k.box(1.15, 0.4, 0.5, 0.03, 2), C.black, 0.05, y0 + 0.2, right - 0.3); for (const x of [-0.3, 0.4]) b.add(k.box(0.06, 0.41, 0.51, 0.02, 1), C.steel, x, y0 + 0.203, right - 0.3); card(-0.1, y0 + 0.4, right - 0.3, 0.55, 0.3, 0.38, 0.14);
  for (const [x, c] of [[1.0, red], [1.24, red], [1.48, k.mat('#2f4f7a', 0.55)]]) { b.add(k.box(0.17, 0.42, 0.34, 0.03, 2), c, x, y0 + 0.21, right - 0.22); b.add(k.box(0.03, 0.05, 0.2, 0.008, 1), c, x, y0 + 0.43, right - 0.22); }
  b.add(k.rod([2.0, y0 + 0.02, right - 0.3], [2.1, y0 + 1.25, right - 0.03], 0.017), red); b.add(k.rod([2.35, y0 + 0.02, right - 0.3], [2.25, y0 + 1.25, right - 0.03], 0.017), red); for (const t of [0.1, 0.5, 0.97]) b.add(k.box(0.35 - 0.2 * t + 0.02, 0.03, 0.03, 0.006, 1), red, 2.175, y0 + 0.02 + 1.23 * t, right - 0.3 + 0.27 * t); b.add(k.box(0.36, 0.014, 0.2, 0.003, 1), C.steel, 2.175, y0 + 0.012, right - 0.38); for (const x of [1.99, 2.36]) b.add(k.cyl(0.11, 0.05), C.black, x, y0 + 0.11, right - 0.24, 0, 0, Math.PI / 2);
  for (const [x, z] of [[0.9, right - 0.72], [0.2, right - 0.78]]) { b.add(k.cyl(0.17, 0.2), k.mat('#c9561f', 0.6), x, y0 + 0.15, z, Math.PI / 2); for (const d of [-0.115, 0.115]) b.add(k.cyl(0.15 + 0.005, 0.03), C.black, x, y0 + 0.155, z + d, Math.PI / 2); }
  // a folded tarpaulin and a broom in the corner at the back
  b.add(k.box(0.7, 0.22, 0.5, 0.08, 2), k.mat('#4f6b4a', 0.9), back + 0.5, y0 + 0.11, right - 0.55); b.add(k.rod([back + 0.3, y0 + 0.02, left + 0.3], [back + 0.03, y0 + 1.5, left + 0.1], 0.013), wood); b.add(k.box(0.3, 0.07, 0.06, 0.01, 1), C.graphite, back + 0.3, y0 + 0.035, left + 0.3);
}
export function createContainer(painted) {
  const group = new Group(), sheet = mat('#0b59a0', 0.5, 0.1), inside = sheetIndoors({ color: '#b4babd', roughness: 0.7 }), frame = mat('#094a86', 0.5, 0.1), steel = mat('#0b59a0', 0.5, 0.1, { side: DoubleSide });
  // Each wall is one folded sheet: blue outside, light grey inside. It sits in the rails above and below and in the posts at its ends.
  const wall = (b, x0, x1, ...at) => { b.add(corrugated(x0, x1, 0.1, TOP - 0.03), sheet, ...at); b.add(corrugated(x0, x1, 0.1, TOP - 0.03, true), inside, ...at); };
  const near = structure((b) => wall(b, -OL / 2 + 0.05, OL / 2 - 0.05, 0, 0, W / 2 + 0.004));
  const roof = structure((b, k) => { const top = k.mat('#0d4f8b', 0.85); b.add(k.box(OL - 0.06, 0.014, OW - 0.06, 0.003, 1), top, 0, TOP - 0.016, 0); b.add(k.box(OL - 0.1, 0.004, OW - 0.1, 0.001, 1), sheetIndoors({ color: '#b4babd', roughness: 0.7 }), 0, TOP - 0.025, 0); for (let i = 0; i < 13; i++) b.add(k.box(0.2, 0.012, OW - 0.3, 0.004, 1), top, -OL / 2 + 0.32 + i * (OL - 0.64) / 12, TOP - 0.0125, 0); /* flat and matt: fine shiny ribs flickered from afar */ });
  group.add(near, roof, structure((b, k) => {
    wall(b, -OL / 2 + 0.05, OL / 2 - 0.05, 0, 0, -W / 2 - 0.004, 0, Math.PI); wall(b, -OW / 2 + 0.05, OW / 2 - 0.05, -OL / 2 + 0.03, 0, 0, 0, -Math.PI / 2);
    b.add(k.box(OL - 0.1, 0.09, OW - 0.08, 0.004, 1), k.C.graphite, 0, F - 0.07, 0); // the cross beams under the floor, seen as one
    for (const z of [-1, 1]) { b.add(k.box(OL - 0.1, 0.15, 0.046, 0.006, 1), frame, 0, 0.118, z * (OW / 2 - 0.023)); b.add(k.box(OL - 0.1, 0.06, 0.06, 0.006, 1), frame, 0, TOP - 0.032, z * (OW / 2 - 0.03)); }
    b.add(k.box(0.06, 0.15, OW - 0.1, 0.006, 1), frame, -OL / 2 + 0.03, 0.118, 0); b.add(k.box(0.06, 0.1, OW - 0.1, 0.006, 1), frame, -OL / 2 + 0.03, TOP - 0.052, 0); // at the closed end
    b.add(k.box(0.09, 0.15, OW - 0.1, 0.006, 1), frame, OL / 2 - 0.046, 0.118, 0); b.add(k.box(0.09, 0.11, OW - 0.1, 0.006, 1), frame, OL / 2 - 0.046, TOP - 0.057, 0); // sill and header of the doors
    for (const x of [-1, 1]) for (const z of [-1, 1]) { b.add(k.box(x < 0 ? 0.1 : 0.12, OH - 0.1, 0.075, 0.008, 1), frame, x * (OL / 2 - (x < 0 ? 0.05 : 0.06) - 0.001), OH / 2, z * (OW / 2 - 0.0385)); // posts and fittings with their holes
      for (const y of [0.059, OH - 0.059]) { b.add(k.box(0.178, 0.118, 0.162, 0.008, 1), frame, x * (OL / 2 - 0.089), y, z * (OW / 2 - 0.081)); b.add(k.box(0.08, 0.05, 0.004, 0.002, 1), k.C.black, x * (OL / 2 - 0.089), y, z * (OW / 2)); b.add(k.box(0.004, 0.05, 0.064, 0.002, 1), k.C.black, x * (OL / 2), y, z * (OW / 2 - 0.081)); } }
    for (const x of [-1.0, 1.0]) for (const z of [-1, 1]) b.add(k.box(0.36, 0.1, 0.006, 0.002, 1), k.C.black, x, 0.112, z * (OW / 2)); // pockets for a forklift
  }));
  const leaves = [-1, 1].map((s) => { const [x, z] = hinge(s), turn = new Group(), g = structure((b, k) => door(b, k, s, steel, frame)); turn.position.set(x, 0, z); g.position.set(-x, 0, -z); turn.add(g); group.add(turn); return { turn, s }; });
  /** How far each door is open, from 0 to 1. */
  const swing = (...open) => leaves.forEach((l, i) => { l.turn.rotation.y = -l.s * OPEN * open[i]; }); swing(1, 1);
  const within = (draw) => { const g = structure(draw); g.traverse((m) => { m.castShadow = false; if (m.material === solid) m.material = paintedIndoors; }); group.add(g); return g; };
  within((b, k) => { b.add(k.box(OL - 0.06, 0.03, W + 0.02, 0.003, 1), k.mat('#8d6a46', 0.85), 0, F - 0.015, 0); for (let i = 1; i < 9; i++) b.add(k.box(L, 0.002, 0.008, 0.0005, 1), k.mat('#4d3823', 0.95), 0, F + 0.0005, -W / 2 + i * W / 9); });
  // rails and posts are painted light grey on the inside, as the walls are
  within((b, k) => { const g = k.mat('#a9afb2', 0.7), s = 0.006; for (const z of [-1, 1]) { b.add(k.box(OL - 0.2, 0.066, s, 0.002, 1), g, 0, TOP - 0.033, z * (OW / 2 - 0.063)); for (const x of [-1, 1]) { b.add(k.box(0.13, OH - 0.26, s, 0.002, 1), g, x * (OL / 2 - 0.066), OH / 2 + 0.01, z * (OW / 2 - 0.079)); b.add(k.box(s, OH - 0.26, 0.08, 0.002, 1), g, x * (OL / 2 - (x < 0 ? 0.104 : 0.124)), OH / 2 + 0.01, z * (OW / 2 - 0.04)); b.add(k.box(0.19, s, 0.17, 0.002, 1), g, x * (OL / 2 - 0.09), TOP - 0.118, z * (OW / 2 - 0.082)); b.add(k.box(s, 0.12, 0.17, 0.002, 1), g, x * (OL / 2 - 0.181), TOP - 0.062, z * (OW / 2 - 0.082)); b.add(k.box(0.19, 0.12, s, 0.002, 1), g, x * (OL / 2 - 0.09), TOP - 0.062, z * (OW / 2 - 0.165)); } }
    // strips along floor and ceiling, where the folds of the walls end
    for (const y of [F + 0.03, TOP - 0.06]) { for (const z of [-1, 1]) b.add(k.box(OL - 0.22, 0.075, 0.02, 0.003, 1), g, 0, y, z * (W / 2 - 0.006)); b.add(k.box(0.02, 0.075, W - 0.02, 0.003, 1), g, -OL / 2 + 0.085, y, 0); }
    b.add(k.box(s, 0.106, OW - 0.3, 0.002, 1), g, -OL / 2 + 0.063, TOP - 0.052, 0); b.add(k.box(s, 0.12, OW - 0.3, 0.002, 1), g, OL / 2 - 0.094, TOP - 0.057, 0); b.add(k.box(0.06, 0.05, OW - 0.2, 0.002, 1), g, -OL / 2 + 0.06, F + 0.022, 0); });
  const things = within(store); things.traverse((m) => { m.castShadow = true; });

  // --- Lettering, on both long sides ---
  const signs = new Group(), farSigns = new Group(); near.add(signs); group.add(farSigns); let mark = null;
  const facts = decal(lettering(736, 460, (x) => {
    x.font = '600 66px Barlow, sans-serif'; x.fillText('22G1', 20, 72); x.strokeStyle = '#f1efe6'; x.lineWidth = 4; x.font = '400 34px Barlow, sans-serif';
    [['MAX. GROSS', '30 480 KG', '67 200 LB'], ['TARE', '2 230 KG', '4 920 LB'], ['PAYLOAD', '28 250 KG', '62 280 LB'], ['CU. CAP.', '33.2 CU.M.', '1 172 CU.FT.']].forEach(([a, b, c], i) => { const y = 146 + i * 82; x.fillText(a, 20, y); x.fillText(b, 330, y); x.fillText(c, 330, y + 36); });
  }));
  /** Paints a name on the sides; an empty one leaves them blank. The name of the team stands for its logo. */
  function setMark(text, picture = null) {
    if (mark === text && !picture) return; mark = text;
    if (text === LOGO.name && !picture) { const i = new Image(); i.onload = () => { if (mark === text) { setMark(text, i); painted?.(); } }; i.src = new URL(LOGO.file, import.meta.url).href; } for (const g of [signs, farSigns]) { g.children.forEach((m) => { m.geometry.dispose(); if (m.material !== facts) { m.material.map?.dispose(); m.material.dispose(); } }); g.clear(); }
    const name = picture ? decal(lettering(2048, 562, (x, w, h) => x.drawImage(picture, 0, 0, w, h))) : text && decal(lettering(2048, 410, (x, w, h) => { let s = 300; do { x.font = `600 ${s}px Barlow, sans-serif`; s -= 8; } while (x.measureText(text).width > w - 40 && s > 40); x.textBaseline = 'middle'; x.fillText(text, 20, h * 0.54); }));
    const put = (g, z, r) => { for (const [m, x, y, w, h] of [picture ? [name, -2.62, 1.5, 3.75, 1.029] : [name, -2.6, 1.56, 4.1, 0.82], [facts, 1.53, 1.62, 1.15, 0.72]]) if (m) { const d = new Mesh(corrugated(x, x + w, F + y - h / 2, F + y + h / 2), m); d.position.z = z; d.rotation.y = r; d.renderOrder = -1; d.receiveShadow = true; g.add(d); } };
    put(signs, W / 2 + 0.006, 0); put(farSigns, -W / 2 - 0.006, Math.PI);
  }

  const load = new Group(), light = new PointLight('#fff3e0', 0, 9, 1.4); light.position.set(-L / 2 + 2.6, F + 2.0, W / 2 + 0.4); group.add(load);
  /** plan: what pack.js worked out. Pallets with their load and straps, and the long goods beside them. */
  function setLoad(plan) {
    load.traverse((m) => { if (m.userData.mine) m.geometry.dispose(); }); load.clear();
    const put = (g, x, y, z, r) => { g.position.set(-L / 2 + x, F + y, -W / 2 + z); g.rotation.y = r; load.add(g); };
    for (const p of plan.pallets) {
      const g = new Group(), a = -PALLET.l / 2, b = -PALLET.w / 2; g.add(tint(pallet(), p.idea));
      for (const q of p.load) { const m = piece(q); m.position.set(a + q.x, PALLET.h + q.y, b + q.z); g.add(m); } g.add(tint(straps(p.load, a, b), p.idea)); put(g, p.x, 0, p.z, p.turned ? Math.PI / 2 : 0);
    }
    for (const q of plan.loose) put(piece(q), q.x, q.y, q.z, 0);
  }
  const open = (yes) => { near.visible = roof.visible = things.visible = !yes; load.visible = yes; indoor.value.x = yes ? 1 : 0; };
  open(false); return { group, load, light, setLoad, setMark, open, swing };
}
