// The gear, modelled from simple solids. One unit is one metre, the origin is where the item touches
// the ground, and its front faces +z. All drawings and screen pictures are our own; no brand marks.
import {
  AdditiveBlending, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, CapsuleGeometry, CatmullRomCurve3, CircleGeometry, ConeGeometry, CylinderGeometry, DoubleSide,
  ExtrudeGeometry, Float32BufferAttribute, Group, IcosahedronGeometry, LatheGeometry, Mesh, MeshStandardMaterial, PlaneGeometry, Points, RoundedBoxGeometry, ShaderMaterial,
  Shape, SphereGeometry, SRGBColorSpace, TorusGeometry, TubeGeometry, Vector2, Vector3, mergeGeometries,
} from '/vendor/three/three.min.mjs';
import { carGlass, cloth, hazy, mat, moving, paint, painted } from './materials.js';

const C = {
  graphite: mat('#2a2c2f', 0.55, 0.1), black: mat('#141517', 0.5, 0.1), rubber: mat('#1b1b1c', 0.9),
  grey: mat('#7d8186', 0.5, 0.2), light: mat('#d9dbdc', 0.5), white: mat('#f1f1ef', 0.38),
  steel: mat('#b9bec4', 0.3, 0.9), dark: mat('#4a4e53', 0.35, 0.85), orange: mat('#e8601c', 0.45), yellow: mat('#f0b01e', 0.42),
  green: mat('#7fb52a', 0.5), teal: mat('#1f8a8a', 0.5), blue: mat('#2f6fb5', 0.5), red: mat('#c9372c', 0.45),
  tan: mat('#b99a6b', 0.85), card: mat('#b98d5c', 0.9), tape: mat('#d9b98a', 0.6), canvas: mat('#55594e', 0.95),
  glass: mat('#0d1422', 0.06, 0.4), lens: mat('#1a2440', 0.04, 0.7),
};
const glow = (c, k = 1.5) => mat('#000', 0.5, 0, { emissive: c, emissiveIntensity: k });
const LED = { green: glow('#7dff5a', 2), red: glow('#ff4030', 2), blue: glow('#58a8ff', 2) };

// --- Small construction kit ------------------------------------------------------------------------
// Small parts get fewer corners: nobody can see them, but every one of them costs time in every picture.
const box = (w, h, d, r = 0.01, s = r < 0.005 || Math.max(w, h, d) < 0.035 ? 1 : r < 0.03 ? 2 : 3) => new RoundedBoxGeometry(w, h, d, s, Math.min(r, w / 2.02, h / 2.02, d / 2.02));
const cyl = (r, h, r2 = r, n = Math.max(r, r2) < 0.012 ? 10 : Math.max(r, r2) < 0.045 ? 18 : 28) => new CylinderGeometry(r2, r, h, n);
const ball = (r, n = r < 0.012 ? 8 : r < 0.03 ? 14 : 20) => new SphereGeometry(r, n, Math.round(n * 0.7));
const ring = (r, t, n = 36) => new TorusGeometry(r, t, t < 0.006 ? 6 : 8, n);
const V = (x, y, z) => new Vector3(x, y, z);
const pipe = (pts, r, seg = 24) => new TubeGeometry(new CatmullRomCurve3(pts.map((p) => V(...p)), false, 'centripetal'), seg, r, 8);
const lathe = (pts, n = 40) => new LatheGeometry(pts.map((p) => new Vector2(...p)), n);
/** Straight rod between two points. */
function rod(a, b, r, r2 = r, n = 12) {
  const p = V(...a), q = V(...b), g = new CylinderGeometry(r2, r, p.distanceTo(q), n);
  const m = new Mesh(g); m.position.copy(p).lerp(q, 0.5);
  m.quaternion.setFromUnitVectors(V(0, 1, 0), q.sub(p).normalize()); m.updateMatrix();
  return g.applyMatrix4(m.matrix);
}
class Build {
  constructor() { this.group = new Group(); }
  add(geo, material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    const m = new Mesh(geo, material); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); this.group.add(m); return m;
  }
  /** A part that keeps its own mesh, because it moves or shows a picture. */
  live(geo, material, name, ...at) { const m = this.add(geo, material, ...at); m.userData.live = name; return m; }
}

/** Everything in plain colours becomes one mesh, the rest one mesh per material. */
function bake(group) {
  group.updateMatrixWorld(true);
  const by = new Map(), live = [];
  group.traverse((m) => {
    if (!m.isMesh) return;
    if (m.userData.live) { live.push(m); return; }
    let g = m.geometry.clone().applyMatrix4(m.matrixWorld);
    if (g.index) g = g.toNonIndexed();
    if (!g.attributes.uv) g.setAttribute('uv', new BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    let k = m.material; if (k.userData.plain) { paint(g, k); k = painted; }
    if (!by.has(k)) by.set(k, []);
    by.get(k).push(g);
  });
  return { still: [...by].map(([material, gs]) => [mergeGeometries(gs), material]), live };
}

// --- Pictures on screens and cloth -------------------------------------------------------------------
export function picture(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 8; return t;
}
function scenePicture(x, w, h, warm = true) {
  const g = x.createLinearGradient(0, 0, 0, h);
  (warm ? ['#24375e', '#b7654a', '#f3b26a'] : ['#2f6ea8', '#8fbfda', '#e9d9b8']).forEach((c, i) => g.addColorStop([0, 0.5, 0.72][i], c));
  x.fillStyle = g; x.fillRect(0, 0, w, h);
  x.fillStyle = warm ? '#4a2f2a' : '#b08d5c'; x.beginPath(); x.moveTo(0, h * 0.74);
  for (let i = 0; i <= 12; i++) x.lineTo(w * i / 12, h * (0.73 + 0.015 * Math.sin(i * 2.1)));
  x.lineTo(w, h); x.lineTo(0, h); x.fill();
  x.save(); x.translate(w * 0.6, h * 0.75); x.rotate(0.07);
  x.strokeStyle = warm ? '#1b1516' : '#4d4a45'; x.lineWidth = w * 0.006;
  x.strokeRect(-w * 0.012, -h * 0.55, w * 0.024, h * 0.55);
  for (let i = 0; i < 9; i++) { x.beginPath(); x.moveTo(-w * 0.012, -h * 0.06 * i); x.lineTo(w * 0.012, -h * 0.06 * (i + 1)); x.stroke(); }
  x.fillStyle = '#f4efe6'; x.beginPath(); x.moveTo(-w * 0.032, -h * 0.08); x.lineTo(-w * 0.032, -h * 0.5); x.lineTo(-w * 0.024, -h * 0.58); x.lineTo(-w * 0.016, -h * 0.5); x.lineTo(-w * 0.016, -h * 0.08); x.fill();
  x.restore();
}
const screens = [];
function screen(i) {
  i %= 3;
  return screens[i] ||= picture(640, 360, (x, w, h) => {
    const font = (s, b = 600) => { x.font = `${b} ${s}px Barlow, sans-serif`; };
    if (i === 0) {
      scenePicture(x, w, h);
      x.fillStyle = '#d3392d'; x.fillRect(24, 22, 74, 30); x.fillStyle = '#fff'; font(21); x.fillText('LIVE', 38, 44);
      x.fillStyle = 'rgba(12,13,15,.78)'; x.fillRect(24, 290, 300, 46); x.fillStyle = '#a6e22e'; x.fillRect(24, 290, 5, 46);
      x.fillStyle = '#fff'; font(26); x.fillText('T – 00:12:40', 44, 322);
    } else if (i === 1) {
      x.fillStyle = '#101113'; x.fillRect(0, 0, w, h);
      for (let k = 0; k < 4; k++) {
        x.save(); x.translate(8 + (k % 2) * 316, 8 + Math.floor(k / 2) * 176); x.beginPath(); x.rect(0, 0, 308, 168); x.clip();
        x.save(); if (k) { x.translate(-60 * k, -30 * k); x.scale(1 + k * 0.5, 1 + k * 0.5); } scenePicture(x, 308, 168, k % 2 === 0); x.restore();
        x.fillStyle = 'rgba(12,13,15,.8)'; x.fillRect(0, 144, 74, 24); x.fillStyle = '#fff'; font(15); x.fillText(`Cam ${k + 1}`, 12, 161);
        x.restore();
      }
      x.strokeStyle = '#d3392d'; x.lineWidth = 5; x.strokeRect(8, 8, 308, 168);
    } else {
      x.fillStyle = '#121416'; x.fillRect(0, 0, w, h);
      [['#a6e22e', 0], ['#58a8ff', 1], ['#f0b01e', 2]].forEach(([c, k]) => {
        const y = 60 + k * 108;
        x.strokeStyle = '#2a2e32'; x.lineWidth = 1; for (let g = 0; g < 4; g++) { x.beginPath(); x.moveTo(24, y - 34 + g * 24); x.lineTo(450, y - 34 + g * 24); x.stroke(); }
        x.strokeStyle = c; x.lineWidth = 3.5; x.beginPath();
        for (let p = 0; p <= 80; p++) x.lineTo(24 + p * 5.3, y + 14 - (k === 1 ? 40 / (1 + Math.exp(-(p - 40) / 7)) : 16 * Math.sin(p / (5 + k * 4)) * Math.exp(-p / 90) + (k === 2 ? p * 0.3 : 0)));
        x.stroke();
        x.fillStyle = '#fff'; font(40, 400); x.fillText(['5.2', '98 %', '31°'][k], 484, y + 18);
      });
    }
  });
}
const screenMats = [];
export const screenMaterials = screenMats;
function screenMat(i) {
  i %= 3;
  return screenMats[i] ||= hazy(new MeshStandardMaterial({ color: '#050506', roughness: 0.62, envMapIntensity: 0.4, emissive: '#fff', emissiveMap: screen(i), emissiveIntensity: 1 }));
}

// --- Parts used more than once -------------------------------------------------------------------------
function handle(b, w, y, m = C.black, d = 0) { b.add(pipe([[-w / 2, y, d], [-w / 2 + 0.01, y + 0.045, d], [w / 2 - 0.01, y + 0.045, d], [w / 2, y, d]], 0.009), m); }
function socket(b, x, y, z, m = C.blue, rx = Math.PI / 2) { b.add(cyl(0.03, 0.014), C.light, x, y, z, rx); b.add(cyl(0.025, 0.02), m, x, y, z, rx); }
function legs(b, r, y, m, foot = 0, t = 0.013, spin = 0.5) {
  for (let i = 0; i < 3; i++) {
    const a = spin + i * Math.PI * 2 / 3, dx = Math.sin(a), dz = Math.cos(a);
    b.add(rod([dx * 0.035, y, dz * 0.035], [dx * r * 0.55, y * 0.46, dz * r * 0.55], t), m);
    b.add(rod([dx * r * 0.5, y * 0.51, dz * r * 0.5], [dx * r, foot + 0.02, dz * r], t * 0.7), C.steel);
    b.add(ball(t * 1.5, 12), C.rubber, dx * r, foot + 0.018, dz * r);
    b.add(rod([0, y * 0.45, 0], [dx * r * 0.52, y * 0.5, dz * r * 0.52], t * 0.42), C.dark);
  }
}
function cameraBody(b, y, z = 0) {
  b.add(box(0.13, 0.085, 0.055, 0.012), C.graphite, 0, y, z);
  b.add(box(0.05, 0.028, 0.045, 0.01), C.graphite, 0, y + 0.052, z);
  b.add(box(0.03, 0.09, 0.03, 0.013), C.rubber, -0.055, y - 0.002, z + 0.024);
  b.add(cyl(0.009, 0.012), C.dark, 0.045, y + 0.048, z); b.add(cyl(0.006, 0.012), C.red, -0.045, y + 0.048, z + 0.005);
  b.add(box(0.1, 0.06, 0.004, 0.002), C.glass, 0, y - 0.004, z - 0.029);
}
function lensAt(b, y, z, len, r, white = false) {
  const X = Math.PI / 2;
  b.add(cyl(r * 0.9, len * 0.45, r * 0.95), white ? C.white : C.black, 0, y, z + len * 0.225, X);
  b.add(cyl(r, len * 0.35), white ? C.white : C.graphite, 0, y, z + len * 0.6, X);
  for (let i = 0; i < 4; i++) b.add(ring(r * 0.99, 0.0022, 28), C.rubber, 0, y, z + len * (0.3 + i * 0.045));
  b.add(lathe([[r * 1.02, 0], [r * 1.22, len * 0.24], [r * 1.16, len * 0.24], [r * 0.98, 0.002]]), C.black, 0, y, z + len * 0.76, X);
  b.add(new CircleGeometry(r * 0.96, 28), C.lens, 0, y, z + len * 0.785);
}
function drumBody(b, R, w, disc, wire, wireR) {
  const X = Math.PI / 2, y = R + 0.05;
  for (const z of [-w / 2, w / 2]) {
    b.add(cyl(R, 0.012, R, 44), disc, 0, y, z, X); b.add(ring(R, 0.009, 44), disc, 0, y, z);
    b.add(cyl(R * 0.36, 0.02), C.graphite, 0, y, z + Math.sign(z) * 0.006, X);
  }
  const p = []; const n = Math.round(w / 0.018);
  for (let i = 0; i <= n * 6; i++) p.push([wireR + 0.006 * Math.abs(Math.sin(i / 6 * Math.PI)), -w / 2 + 0.008 + (w - 0.016) * i / (n * 6)]);
  b.add(lathe(p, 44), wire, 0, y, 0, X);
  // frame: two bent tubes, crossbars and a grip
  for (const z of [-w / 2 - 0.045, w / 2 + 0.045]) {
    b.add(pipe([[-R * 0.95, 0.012, z], [-R * 0.62, 0.05, z], [-0.05, y, z], [-0.03, R * 2 + 0.05, z], [0.03, R * 2 + 0.05, z], [0.05, y, z], [R * 0.62, 0.05, z], [R * 0.95, 0.012, z]], 0.0105, 48), C.dark);
  }
  for (const x of [-R * 0.95, R * 0.95]) b.add(rod([x, 0.012, -w / 2 - 0.05], [x, 0.012, w / 2 + 0.05], 0.0105), C.dark);
  b.add(rod([0, R * 2 + 0.055, -w / 2 - 0.045], [0, R * 2 + 0.055, w / 2 + 0.045], 0.016), C.rubber);
  b.add(rod([0, y, -w / 2 - 0.05], [0, y, w / 2 + 0.05], 0.012), C.steel);
  return y;
}
function shipLabel(b, x, y, z, w = 0.09) { b.add(new PlaneGeometry(w, w * 0.62), C.white, x, y, z); }

// --- The items --------------------------------------------------------------------------------------------
const BUILD = {
  drum(b) {
    const y = drumBody(b, 0.17, 0.16, C.orange, C.rubber, 0.135);
    for (const [x, dy] of [[-0.036, 0.036], [0.036, 0.036], [-0.036, -0.036], [0.036, -0.036]]) socket(b, x, y + dy, 0.1);
  },
  netdrum(b) { const y = drumBody(b, 0.14, 0.15, C.graphite, C.teal, 0.115); b.add(box(0.05, 0.04, 0.012, 0.004), C.light, 0, y, 0.092); b.add(box(0.016, 0.014, 0.004, 0.001), C.black, 0, y, 0.1); },
  strip(b) {
    b.add(box(0.42, 0.042, 0.062, 0.012), C.graphite, 0, 0.022, 0);
    for (let i = 0; i < 6; i++) b.add(cyl(0.021, 0.004), C.black, -0.15 + i * 0.056, 0.0435, 0);
    b.add(box(0.026, 0.012, 0.02, 0.003), LED.red, 0.188, 0.043, 0);
  },
  adapter(b) {
    for (const [x, z, r] of [[-0.05, -0.03, 0.2], [0.03, -0.035, -0.4], [0, 0.04, 0.9], [0.075, 0.03, 0.1], [-0.07, 0.045, -0.7], [0.1, -0.03, 1.2]]) {
      b.add(box(0.05, 0.036, 0.05, 0.008), C.white, x, 0.018, z, 0, r); b.add(cyl(0.017, 0.003), C.grey, x, 0.037, z);
    }
  },
  generator(b) {
    b.add(box(0.5, 0.31, 0.28, 0.07, 6), C.red, 0, 0.2, 0); b.add(box(0.46, 0.05, 0.25, 0.02), C.graphite, 0, 0.045, 0);
    b.add(box(0.19, 0.2, 0.02, 0.01), C.graphite, -0.11, 0.2, 0.136); b.add(box(0.12, 0.16, 0.02, 0.008), C.black, 0.15, 0.2, 0.136);
    for (let i = 0; i < 6; i++) b.add(box(0.1, 0.008, 0.012, 0.003), C.graphite, 0.15, 0.14 + i * 0.024, 0.147);
    socket(b, -0.155, 0.24, 0.147); socket(b, -0.07, 0.24, 0.147); b.add(cyl(0.022, 0.02), C.grey, -0.155, 0.15, 0.148, Math.PI / 2);
    b.add(box(0.03, 0.012, 0.006, 0.002), LED.green, -0.07, 0.16, 0.148);
    b.add(pipe([[-0.17, 0.33, 0], [-0.14, 0.41, 0], [0.14, 0.41, 0], [0.17, 0.33, 0]], 0.021), C.graphite);
    b.add(cyl(0.032, 0.02), C.black, 0.13, 0.362, 0.06);
    for (const x of [-0.17, 0.17]) for (const z of [-0.09, 0.09]) b.add(cyl(0.022, 0.03), C.rubber, x, 0.015, z);
  },
  station(b) {
    b.add(box(0.37, 0.22, 0.2, 0.025, 5), C.graphite, 0, 0.12, 0); b.add(box(0.34, 0.15, 0.012, 0.012), C.black, 0, 0.125, 0.1);
    b.add(box(0.1, 0.052, 0.006, 0.004), C.glass, -0.09, 0.15, 0.106); b.add(box(0.06, 0.02, 0.003, 0.001), LED.green, -0.1, 0.15, 0.11);
    socket(b, 0.04, 0.15, 0.105, C.black); socket(b, 0.12, 0.15, 0.105, C.black);
    for (let i = 0; i < 4; i++) b.add(box(0.017, 0.008, 0.006, 0.002), C.grey, -0.13 + i * 0.03, 0.085, 0.106);
    b.add(pipe([[-0.15, 0.22, 0], [-0.14, 0.27, 0], [0.14, 0.27, 0], [0.15, 0.22, 0]], 0.015), C.grey);
  },
  monitor(b, i) {
    b.add(box(0.24, 0.012, 0.17, 0.006), C.graphite, 0, 0.007, -0.01); b.add(box(0.05, 0.22, 0.022, 0.008), C.graphite, 0, 0.115, -0.045);
    b.add(box(0.545, 0.322, 0.022, 0.007), C.black, 0, 0.31, -0.005); b.add(box(0.3, 0.17, 0.032, 0.015), C.graphite, 0, 0.29, -0.024);
    b.live(new PlaneGeometry(0.529, 0.2976), screenMat(i), 'screen', 0, 0.313, 0.0066);
  },
  laptop(b, i) {
    b.add(box(0.33, 0.014, 0.23, 0.006), C.grey, 0, 0.009, 0); b.add(box(0.29, 0.002, 0.11, 0.001), C.black, 0, 0.0165, -0.035);
    b.add(box(0.1, 0.001, 0.06, 0.0004), C.dark, 0, 0.0166, 0.07);
    b.add(box(0.33, 0.215, 0.008, 0.004), C.grey, 0, 0.118, -0.139, -0.24);
    b.live(new PlaneGeometry(0.312, 0.1755), screenMat(i + 2), 'screen', 0, 0.12, -0.1335, -0.24);
  },
  mixer(b) {
    b.add(box(0.27, 0.035, 0.16, 0.01), C.graphite, 0, 0.022, 0, 0.08);
    for (let r = 0; r < 2; r++) for (let i = 0; i < 8; i++) b.add(box(0.02, 0.009, 0.02, 0.003), r === 0 && i === 2 ? LED.red : r === 1 && i === 4 ? LED.green : C.grey, -0.112 + i * 0.027, 0.041 - r * 0.003, -0.01 + r * 0.034, 0.08);
    b.add(box(0.09, 0.002, 0.03, 0.001), C.glass, -0.075, 0.045, -0.05, 0.08); b.add(box(0.014, 0.018, 0.03, 0.004), C.light, 0.118, 0.045, 0.012, 0.08);
  },
  link(b) {
    for (const [x, r] of [[-0.065, 0.12], [0.065, -0.1]]) {
      b.add(box(0.085, 0.03, 0.12, 0.008), C.graphite, x, 0.016, 0, 0, r); b.add(box(0.012, 0.004, 0.004, 0.001), LED.green, x, 0.026, 0.06, 0, r);
      for (const d of [-0.028, 0, 0.028]) b.add(rod([x + d, 0.03, -0.045], [x + d * 1.7, 0.16, -0.055], 0.0055, 0.004), C.black);
    }
  },
  avbox(b) {
    b.add(box(0.39, 0.16, 0.29, 0.015), C.graphite, 0, 0.082, 0); b.add(box(0.41, 0.022, 0.31, 0.01), C.grey, 0, 0.158, 0);
    const wires = [C.rubber, C.orange, C.teal, C.blue];
    for (let i = 0; i < 9; i++) b.add(ring(0.052 + (i % 3) * 0.01, 0.0065, 26), wires[i % 4], -0.12 + (i % 3) * 0.12, 0.166 + (i % 2) * 0.012, -0.07 + Math.floor(i / 3) * 0.07, Math.PI / 2 + 0.25 * Math.sin(i * 4), 0, i);
  },
  mic(b) {
    b.add(box(0.21, 0.04, 0.15, 0.015), C.graphite, 0, 0.021, 0);
    for (const x of [-0.05, 0.05]) { b.add(cyl(0.013, 0.1, 0.016), C.black, x, 0.058, 0.02, Math.PI / 2); b.add(ball(0.022, 16), C.steel, x, 0.058, -0.045); }
    b.add(box(0.03, 0.004, 0.02, 0.001), LED.green, 0, 0.042, 0.055);
  },
  radio(b) {
    b.add(box(0.32, 0.05, 0.11, 0.012), C.graphite, 0, 0.026, 0);
    for (let i = 0; i < 4; i++) {
      const x = -0.114 + i * 0.076;
      b.add(box(0.05, 0.11, 0.032, 0.009), C.black, x, 0.1, 0, -0.12); b.add(rod([x + 0.014, 0.15, -0.007], [x + 0.014, 0.245, -0.018], 0.0055, 0.004), C.rubber);
      b.add(box(0.03, 0.022, 0.003, 0.001), C.glass, x, 0.118, 0.015, -0.12); b.add(ball(0.004, 8), i === 2 ? LED.red : LED.green, x, 0.038, 0.057);
    }
  },
  speaker(b) {
    legs(b, 0.4, 0.8, C.graphite, 0, 0.016); b.add(rod([0, 0.3, 0], [0, 1.35, 0], 0.017), C.dark);
    b.add(box(0.36, 0.6, 0.33, 0.04, 5), C.graphite, 0, 1.62, 0); b.add(box(0.31, 0.55, 0.014, 0.012), C.black, 0, 1.62, 0.164);
    b.add(lathe([[0.125, 0.004], [0.115, 0.012], [0.05, -0.014], [0, -0.008]]), C.graphite, 0, 1.5, 0.166, Math.PI / 2);
    b.add(ring(0.125, 0.006, 40), C.grey, 0, 1.5, 0.172); b.add(box(0.19, 0.1, 0.012, 0.02), C.graphite, 0, 1.76, 0.17); b.add(ball(0.005, 8), LED.green, 0.12, 1.38, 0.172);
  },
  dish(b) {
    b.add(box(0.594, 0.038, 0.383, 0.018, 5), C.white, 0, 0.21, 0, 0.42); b.add(box(0.54, 0.01, 0.33, 0.004), C.light, 0, 0.187, -0.008, 0.42);
    b.add(pipe([[-0.2, 0.01, 0.16], [-0.2, 0.012, -0.2], [-0.16, 0.012, -0.235], [0.16, 0.012, -0.235], [0.2, 0.012, -0.2], [0.2, 0.01, 0.16]], 0.011, 40), C.light);
    for (const x of [-0.2, 0.2]) b.add(rod([x, 0.012, -0.12], [x * 0.92, 0.215, -0.05], 0.011), C.light);
    b.add(box(0.2, 0.05, 0.075, 0.014), C.white, 0.42, 0.026, 0.2, 0, 0.4); b.add(box(0.014, 0.003, 0.004, 0.001), LED.blue, 0.43, 0.052, 0.2);
    b.add(pipe([[0.12, 0.18, -0.06], [0.2, 0.05, -0.05], [0.34, 0.008, 0.05], [0.4, 0.012, 0.17]], 0.0045), C.light);
  },
  switch(b) {
    b.add(box(0.25, 0.042, 0.14, 0.006), C.graphite, 0, 0.024, 0);
    for (let i = 0; i < 8; i++) { b.add(box(0.017, 0.016, 0.004, 0.001), C.black, -0.095 + i * 0.023, 0.021, 0.07); if (i % 3 !== 2) b.add(box(0.005, 0.004, 0.003, 0.001), LED.green, -0.095 + i * 0.023, 0.036, 0.071); }
  },
  router(b) {
    b.add(box(0.18, 0.032, 0.12, 0.012), C.white, 0, 0.018, 0);
    for (const x of [-0.075, 0.075]) b.add(rod([x, 0.03, -0.055], [x * 1.25, 0.19, -0.06], 0.007, 0.006), C.light);
    for (let i = 0; i < 3; i++) b.add(box(0.008, 0.002, 0.004, 0.0008), LED.green, -0.02 + i * 0.02, 0.035, 0.045);
  },
  camera(b) { cameraBody(b, 0.05); lensAt(b, 0.05, 0.026, 0.1, 0.034); b.add(box(0.05, 0.012, 0.05, 0.003), C.dark, 0, 0.003, 0); },
  tele(b) {
    cameraBody(b, 0.075, -0.12); lensAt(b, 0.075, -0.09, 0.32, 0.05, true);
    b.add(ring(0.053, 0.006), C.dark, 0, 0.075, 0.0); b.add(box(0.03, 0.045, 0.09, 0.008), C.dark, 0, 0.02, 0.0);
  },
  action(b) { b.add(box(0.07, 0.05, 0.034, 0.008), C.graphite, 0, 0.045, 0); b.add(cyl(0.015, 0.012), C.black, 0.017, 0.05, 0.02, Math.PI / 2); b.add(new CircleGeometry(0.011, 20), C.lens, 0.017, 0.05, 0.0265); b.add(box(0.022, 0.025, 0.02, 0.004), C.dark, 0, 0.01, 0); b.add(ball(0.003, 8), LED.red, -0.02, 0.062, 0.018); },
  padcam(b) {
    b.add(box(0.2, 0.012, 0.2, 0.004), C.dark, 0, 0.008, 0); b.add(cyl(0.018, 0.12), C.dark, 0, 0.07, 0);
    b.add(box(0.13, 0.12, 0.23, 0.02), C.light, 0, 0.19, 0); b.add(box(0.155, 0.02, 0.29, 0.005), C.white, 0, 0.256, 0.015);
    b.add(new CircleGeometry(0.043, 28), C.lens, 0, 0.19, 0.1165); b.add(ring(0.046, 0.007), C.black, 0, 0.19, 0.116);
  },
  gimbal(b) {
    b.add(new CapsuleGeometry(0.02, 0.15, 6, 16), C.graphite, 0, 0.115, 0); b.add(cyl(0.026, 0.03), C.black, 0, 0.225, 0); b.add(cyl(0.06, 0.008, 0.02), C.dark, 0, 0.006, 0);
    b.add(pipe([[0, 0.24, 0], [0.01, 0.28, -0.05], [0.09, 0.3, -0.06], [0.105, 0.34, -0.04], [0.105, 0.36, 0]], 0.011), C.graphite);
    for (const p of [[0, 0.255, -0.01], [0.1, 0.36, 0]]) b.add(cyl(0.02, p[0] ? 0.05 : 0.032), C.dark, p[0] ? 0.086 : 0, p[1], p[2], 0, 0, p[0] ? Math.PI / 2 : 0);
    const c = new Build(); cameraBody(c, 0.36); lensAt(c, 0.36, 0.026, 0.07, 0.03); c.group.children.forEach((m) => b.group.add(m.clone())); b.add(box(0.012, 0.012, 0.004, 0.002), LED.green, 0, 0.14, 0.02);
  },
  drone(b) { // a small folding camera drone, our own design
    b.add(cyl(0.29, 0.006, 0.29, 48), C.orange, 0, 0.004, 0); b.add(cyl(0.235, 0.007, 0.235, 48), C.graphite, 0, 0.0045, 0); b.add(ring(0.15, 0.005, 40), C.light, 0, 0.007, 0, Math.PI / 2);
    const f = new Group(); f.userData.live = 'fly';
    const d = new Build(), y = 0.06, shell = mat('#c3c7ca', 0.42), dark = C.graphite;
    d.add(new CapsuleGeometry(0.03, 0.075, 8, 24).scale(1.12, 1, 0.8), shell, 0, y, -0.004, Math.PI / 2); d.add(box(0.05, 0.022, 0.1, 0.01, 5), shell, 0, y + 0.017, -0.012, 0.05); d.add(box(0.044, 0.02, 0.04, 0.007), dark, 0, y - 0.004, -0.052);
    d.add(box(0.034, 0.014, 0.012, 0.004), dark, 0, y + 0.012, 0.047, -0.4); for (const x of [-0.009, 0.009]) d.add(ball(0.0045, 10), C.lens, x, y + 0.013, 0.053);
    d.add(box(0.008, 0.02, 0.014, 0.003), dark, 0.021, y - 0.018, 0.044); d.add(box(0.008, 0.02, 0.014, 0.003), dark, -0.021, y - 0.018, 0.044); // camera in its fork
    d.add(box(0.032, 0.024, 0.026, 0.008), dark, 0, y - 0.021, 0.05); d.add(cyl(0.0095, 0.008), C.black, 0, y - 0.021, 0.0655, Math.PI / 2); d.add(new CircleGeometry(0.0075, 20), C.lens, 0, y - 0.021, 0.0698);
    const arms = [[1, 1, 0.105, 0.075], [-1, 1, 0.105, 0.075], [1, -1, 0.098, -0.07], [-1, -1, 0.098, -0.07]];
    for (const [sx, sz, ax, az] of arms) {
      const x = sx * ax, z = az, up = sz > 0 ? 0.004 : 0.014;
      d.add(rod([sx * 0.024, y + (sz > 0 ? 0.004 : 0.01), sz * 0.034], [x, y + up, z], 0.0085, 0.0062), shell); d.add(cyl(0.0105, 0.02), dark, x, y + up + 0.005, z); d.add(cyl(0.0085, 0.008), C.steel, x, y + up + 0.018, z);
      d.add(rod([x, y + up, z], [x, 0.012, z + sz * 0.004], 0.0045, 0.0035), shell); d.add(ball(0.0055, 10), C.rubber, x, 0.0125, z + sz * 0.004);
    }
    f.add(...bake(d.group).still.map(([g, m]) => new Mesh(g, m)));
    // the one status light, at the back; stage.js makes it blink. The glow around it is a point, so it shows from afar.
    const tail = new Mesh(box(0.02, 0.0075, 0.004, 0.0015), statusMat); tail.position.set(0, y + 0.006, -0.0735); const halo = new Points(new BufferGeometry().setAttribute('position', new Float32BufferAttribute([0, y + 0.006, -0.08], 3)), haloMat); halo.renderOrder = 3; halo.frustumCulled = false; f.add(tail, halo);
    for (const [sx, sz, ax, az] of arms) {
      const p = new Group(), h = y + (sz > 0 ? 0.004 : 0.014) + 0.024; p.position.set(sx * ax, h, az); p.userData.spin = sx * sz; p.add(new Mesh(box(0.116, 0.0016, 0.011, 0.0007, 1), C.black)); f.add(p);
      const blur = new Mesh(new CircleGeometry(0.058, 28), blurMat); blur.rotation.x = -Math.PI / 2; blur.position.copy(p.position); blur.userData.blur = true; f.add(blur);
    }
    b.group.add(f);
  },
  cells(b) { for (let i = 0; i < 6; i++) { b.add(box(0.032, 0.046, 0.022, 0.004), i % 2 ? C.graphite : C.black, -0.05 + (i % 3) * 0.05, 0.03, i < 3 ? -0.022 : 0.022); b.add(box(0.03, 0.008, 0.021, 0.002), C.green, -0.05 + (i % 3) * 0.05, 0.05, i < 3 ? -0.022 : 0.022); } b.add(box(0.16, 0.014, 0.08, 0.005), C.canvas, 0, 0.008, 0); },
  vmount(b) { b.add(box(0.098, 0.13, 0.05, 0.01), C.graphite, 0, 0.067, 0); b.add(box(0.05, 0.045, 0.005, 0.003), C.glass, 0, 0.09, 0.026); for (let i = 0; i < 4; i++) b.add(box(0.007, 0.018, 0.003, 0.001), LED.green, -0.015 + i * 0.01, 0.09, 0.029); b.add(box(0.05, 0.03, 0.006, 0.002), C.dark, 0, 0.06, -0.027); },
  tripod(b) {
    const y = 1.12; legs(b, 0.4, y, C.graphite); b.add(cyl(0.036, 0.085, 0.043), C.black, 0, 1.125, 0); b.add(ring(0.04, 0.005), C.dark, 0, 1.15, 0, Math.PI / 2);
    b.add(rod([0, 0.46, 0], [0, 1.31, 0], 0.0125), C.steel); b.add(cyl(0.02, 0.03), C.black, 0, y * 0.45, 0); b.add(cyl(0.017, 0.02), C.black, 0, 0.47, 0);
    b.add(cyl(0.029, 0.034, 0.026), C.black, 0, 1.318, 0); b.add(ball(0.025, 20), C.steel, 0, 1.35, 0); b.add(cyl(0.022, 0.024, 0.026), C.graphite, 0, 1.379, 0); b.add(box(0.062, 0.018, 0.062, 0.004), C.black, 0, 1.397, 0);
    b.add(cyl(0.011, 0.034), C.rubber, 0.044, 1.318, 0, 0, 0, Math.PI / 2); b.add(cyl(0.009, 0.026), C.rubber, 0.04, 1.397, 0, 0, 0, Math.PI / 2);
  },
  vtripod(b) {
    const y = 1.2; legs(b, 0.48, y, C.graphite, 0, 0.02, 0.5); b.add(cyl(0.05, 0.085, 0.064), C.black, 0, 1.215, 0); b.add(ring(0.062, 0.006), C.dark, 0, 1.25, 0, Math.PI / 2); b.add(cyl(0.028, 0.04), C.black, 0, y * 0.45, 0);
    b.add(cyl(0.013, 0.1), C.black, 0, 1.13, 0); b.add(lathe([[0, 1.232], [0.03, 1.236], [0.053, 1.256], [0.05, 1.27], [0.04, 1.31], [0, 1.312]]), C.dark); // bowl
    b.add(box(0.1, 0.1, 0.105, 0.022), C.graphite, 0, 1.352, 0); b.add(cyl(0.043, 0.128), C.black, 0, 1.372, 0, 0, 0, Math.PI / 2); b.add(cyl(0.033, 0.14), C.dark, 0, 1.372, 0, 0, 0, Math.PI / 2);
    b.add(box(0.062, 0.05, 0.13, 0.008), C.graphite, 0, 1.422, 0); b.add(box(0.07, 0.018, 0.175, 0.004), C.black, 0, 1.453, 0); b.add(cyl(0.008, 0.03), C.red, -0.045, 1.445, 0.02, 0, 0, Math.PI / 2);
    b.add(cyl(0.019, 0.03), C.black, 0.082, 1.4, -0.03, 0, 0, Math.PI / 2); b.add(rod([0.09, 1.4, -0.02], [0.16, 1.18, -0.42], 0.0085), C.steel); b.add(rod([0.138, 1.248, -0.296], [0.163, 1.17, -0.438], 0.016), C.rubber);
  },
  light(b) {
    legs(b, 0.52, 1.02, C.yellow, 0, 0.017); b.add(rod([0, 0.28, 0], [0, 1.92, 0], 0.014), C.steel); b.add(cyl(0.022, 0.05), C.rubber, 0, 1.03, 0); b.add(rod([-0.27, 1.93, 0], [0.27, 1.93, 0], 0.013), C.yellow);
    for (const x of [-0.2, 0.2]) {
      b.add(box(0.27, 0.2, 0.045, 0.02), C.yellow, x, 2.06, 0.01, 0.22); b.add(box(0.24, 0.17, 0.02, 0.012), C.graphite, x, 2.052, 0.027, 0.22);
      for (let i = 0; i < 7; i++) b.add(box(0.005, 0.15, 0.03, 0.001), C.graphite, x - 0.09 + i * 0.03, 2.065, -0.02, 0.22);
      b.add(pipe([[x - 0.14, 2.06, 0], [x - 0.12, 1.95, 0], [x + 0.12, 1.95, 0], [x + 0.14, 2.06, 0]], 0.007), C.dark);
      b.live(box(0.215, 0.145, 0.006, 0.006), lampMat, 'lamp', x, 2.05, 0.037, 0.22);
    }
  },
  panel(b) {
    legs(b, 0.45, 0.9, C.black, 0, 0.012); b.add(cyl(0.045, 0.06), C.black, 0, 0.9, 0); b.add(cyl(0.022, 0.04), C.black, 0, 0.41, 0); b.add(rod([0, 0.25, 0], [0, 1.62, 0], 0.012), C.dark); b.add(box(0.62, 0.42, 0.05, 0.02), C.graphite, 0, 1.78, 0, 0.12);
    b.add(pipe([[-0.33, 1.78, 0], [-0.3, 1.58, 0], [0.3, 1.58, 0], [0.33, 1.78, 0]], 0.009), C.dark); b.live(box(0.57, 0.37, 0.008, 0.008), softMat, 'lamp', 0, 1.777, 0.028, 0.12);
  },
  torch(b) { for (let i = 0; i < 6; i++) { const x = -0.075 + (i % 3) * 0.075, z = i < 3 ? -0.045 : 0.045; b.add(ring(0.03, 0.006, 22), i % 2 ? C.orange : C.graphite, x, 0.02, z, Math.PI / 2 - 0.2, 0, i); b.add(box(0.026, 0.024, 0.022, 0.006), C.black, x, 0.022, z + 0.032); b.add(box(0.016, 0.012, 0.004, 0.003), C.white, x, 0.022, z + 0.044); } },
  tent(b) {
    const W = 2.25, D = 1.5, H = 2.05;
    for (const x of [-W, 0, W]) for (const z of [-D, D]) {
      b.add(rod([x, 0, z], [x, H + 0.05, z], 0.02, 0.02, 8), C.light); b.add(box(0.1, 0.01, 0.1, 0.004), C.steel, x, 0.006, z);
      b.add(box(0.06, 0.13, 0.06, 0.01), C.black, x, H + 0.012, z);
    }
    const truss = (a, c, n) => { for (let i = 0; i < n; i++) { const p = a.map((v, k) => v + (c[k] - v) * i / n), q = a.map((v, k) => v + (c[k] - v) * (i + 1) / n); b.add(rod([p[0], H - 0.02, p[2]], [q[0], H - 0.27, q[2]], 0.009, 0.009, 6), C.light); b.add(rod([p[0], H - 0.27, p[2]], [q[0], H - 0.02, q[2]], 0.009, 0.009, 6), C.light); } };
    truss([-W, 0, -D], [W, 0, -D], 6); truss([-W, 0, D], [W, 0, D], 6); truss([-W, 0, -D], [-W, 0, D], 4); truss([W, 0, -D], [W, 0, D], 4);
    const ridge = 0.95, top = 2.86; // roof: a hip roof, cut finely enough to ripple
    const roof = new PlaneGeometry(1, 1, 72, 48), p = roof.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i) * 2, x = Math.sign(u) * (Math.abs(u) < 1 / 3 ? Math.abs(u) * 3 * ridge : ridge + (Math.abs(u) - 1 / 3) * 1.5 * (W + 0.04 - ridge)), z = p.getY(i) * 2 * (D + 0.04);
      const ta = (D + 0.04 - Math.abs(z)) / (D + 0.04), tb = (W + 0.04 - Math.abs(x)) / (W + 0.04 - ridge);
      const t = Math.max(0, -Math.log(Math.exp(-16 * ta) + Math.exp(-16 * tb)) / 16 + 0.0433 * (1 - Math.min(1, 14 * Math.abs(ta - tb)))) ;
      p.setXYZ(i, x, H + 0.06 + (top - H) * (t - 0.12 * Math.sin(Math.PI * t)), -z);
    }
    const f = roof.index; for (let i = 0; i < f.count; i += 6) { const [a, c, d, e] = [f.getX(i), f.getX(i + 1), f.getX(i + 4), f.getX(i + 2)]; if ((p.getX(a) + p.getX(d)) * (p.getZ(a) + p.getZ(d)) > 0) [a, c, d, a, d, e].forEach((v, k) => f.setX(i + k, v)); } // the edges of the roof run along the edges of its faces
    roof.computeVertexNormals();
    b.live(roof, tentMat, 'cloth');
    const skirt = (w, x, z, r) => { const g = new PlaneGeometry(w, 0.24, Math.round(w * 12), 4); g.translate(0, -0.12, 0); b.live(g, skirtMat, 'cloth', x, H + 0.065, z, 0, r); };
    skirt(2 * W + 0.08, 0, D + 0.04, 0); skirt(2 * W + 0.08, 0, -D - 0.04, Math.PI); skirt(2 * D + 0.08, W + 0.04, 0, Math.PI / 2); skirt(2 * D + 0.08, -W - 0.04, 0, -Math.PI / 2);
  },
  ballast(b) {
    for (const [x, z, r, y] of [[-0.12, 0, 0.1, 0.055], [0.14, 0.02, -0.2, 0.055], [0.01, 0, 0.9, 0.15]]) { b.add(box(0.27, 0.1, 0.17, 0.048, 5), C.tan, x, y, z, 0, r); b.add(box(0.05, 0.03, 0.15, 0.012), C.canvas, x, y + 0.045, z, 0, r); }
    for (let i = 0; i < 4; i++) b.add(rod([-0.2 + i * 0.05, 0.012, 0.2], [-0.12 + i * 0.05, 0.012, 0.36], 0.007, 0.004), C.steel);
  },
  table(b) {
    b.add(box(1.8, 0.036, 0.75, 0.014), C.light, 0, 0.717, 0); b.add(box(1.72, 0.02, 0.67, 0.005), C.grey, 0, 0.692, 0);
    for (const x of [-0.72, 0.72]) { b.add(pipe([[x, 0.69, -0.28], [x, 0.4, -0.29], [x, 0.03, -0.31], [x, 0.014, -0.28], [x, 0.014, 0.28], [x, 0.03, 0.31], [x, 0.4, 0.29], [x, 0.69, 0.28]], 0.0135, 48), C.dark); b.add(rod([x, 0.36, 0], [x * 0.35, 0.69, 0], 0.009), C.dark); b.add(rod([x, 0.36, -0.29], [x, 0.36, 0.29], 0.011), C.dark); }
  },
  chair(b) {
    for (const x of [-0.25, 0.25]) {
      b.add(rod([x, 0.01, 0.24], [x, 0.62, -0.2], 0.011), C.dark); b.add(rod([x, 0.01, -0.26], [x, 0.6, 0.22], 0.011), C.dark); b.add(rod([x, 0.4, -0.18], [x, 0.93, -0.32], 0.011), C.dark);
      b.add(box(0.05, 0.02, 0.44, 0.009), C.rubber, x, 0.62, 0.0); b.add(rod([x, 0.42, 0.093], [x, 0.62, 0.093], 0.01), C.dark); b.add(rod([x, 0.4, -0.18], [x, 0.42, 0.1], 0.01), C.dark);
    } b.add(rod([-0.25, 0.4, -0.18], [0.25, 0.4, -0.18], 0.01), C.dark); b.add(rod([-0.25, 0.42, 0.1], [0.25, 0.42, 0.1], 0.01), C.dark);
    const seat = new PlaneGeometry(0.5, 0.44, 10, 8).rotateX(-Math.PI / 2), q = seat.attributes.position; for (let i = 0; i < q.count; i++) q.setY(i, 0.43 - 0.045 * Math.cos(q.getX(i) * 6.2) + q.getZ(i) * 0.08); seat.computeVertexNormals(); b.add(seat, clothSeat);
    const back = new PlaneGeometry(0.5, 0.42, 10, 6), r = back.attributes.position; for (let i = 0; i < r.count; i++) r.setZ(i, -0.05 * Math.cos(r.getX(i) * 6.2)); back.computeVertexNormals(); b.add(back, clothSeat, 0, 0.72, -0.24, -0.26);
  },
  covers(b) {
    b.add(box(0.37, 0.12, 0.27, 0.05, 5), C.canvas, 0, 0.062, 0); b.add(pipe([[-0.17, 0.115, 0], [-0.05, 0.13, 0], [0.05, 0.13, 0], [0.17, 0.115, 0]], 0.005), C.steel);
    b.add(ball(0.035), C.red, 0.1, 0.155, 0.06); b.add(cyl(0.008, 0.07, 0.003), C.black, 0.1, 0.185, 0.095, 1.1); b.add(box(0.12, 0.03, 0.09, 0.008), C.white, -0.08, 0.137, 0.05, 0, 0.3); handle(b, 0.14, 0.11, C.rubber, -0.09);
  },
  hood(b) { const t = 0.006; b.add(box(0.58, t, 0.26, 0.002), C.black, 0, 0.36, 0.13); for (const s of [-1, 1]) b.add(box(t, 0.36, 0.26, 0.002), C.black, s * 0.287, 0.18, 0.13); },
  cooler(b) { b.add(box(0.55, 0.3, 0.36, 0.035, 5), C.blue, 0, 0.16, 0); b.add(box(0.57, 0.085, 0.38, 0.03, 5), C.white, 0, 0.345, 0); b.add(pipe([[-0.29, 0.28, 0], [-0.29, 0.39, 0], [-0.24, 0.425, 0], [0.24, 0.425, 0], [0.29, 0.39, 0], [0.29, 0.28, 0]], 0.012, 40), C.light); b.add(box(0.06, 0.06, 0.012, 0.004), C.white, 0, 0.29, 0.185); },
  tools(b) {
    b.add(box(0.44, 0.17, 0.22, 0.018), C.graphite, 0, 0.09, 0); b.add(box(0.45, 0.06, 0.23, 0.018), C.orange, 0, 0.19, 0); handle(b, 0.2, 0.215); for (const x of [-0.14, 0.14]) b.add(box(0.035, 0.05, 0.012, 0.004), C.steel, x, 0.165, 0.115);
    b.add(cyl(0.055, 0.05), C.grey, 0.3, 0.026, 0.05); b.add(cyl(0.038, 0.052), C.tape, 0.3, 0.026, 0.05); b.add(cyl(0.03, 0.054), C.black, 0.3, 0.026, 0.05);
  },
  aid(b) { b.add(box(0.25, 0.11, 0.17, 0.02), mat('#1f8f4e', 0.5), 0, 0.057, 0); for (const f of [[0.07, 0.022], [0.022, 0.07]]) { b.add(box(f[0], f[1], 0.004, 0.001), C.white, 0, 0.057, 0.086); b.add(box(f[0], 0.004, f[1], 0.001), C.white, 0, 0.113, 0); } },
  banner(b) {
    b.add(box(0.88, 0.075, 0.14, 0.03), C.steel, 0, 0.04, 0); b.add(rod([0, 0.05, -0.02], [0, 2.02, -0.02], 0.009), C.steel); b.add(box(0.87, 0.025, 0.022, 0.006), C.steel, 0, 2.03, 0);
    b.live(new PlaneGeometry(0.85, 1.95, 10, 24), bannerMat(), 'cloth', 0, 1.05, 0.008);
  },
  flag(b) {
    b.add(rod([0, -0.02, 0], [0, 1.4, 0], 0.014), C.graphite); const top = [[0, 1.4, 0], [0.02, 2.3, 0], [0.12, 2.85, 0], [0.36, 3.12, 0], [0.62, 3.1, 0]]; b.add(pipe(top, 0.009, 40), C.graphite);
    b.add(cyl(0.17, 0.03, 0.15), C.graphite, 0, 0.015, 0);
    const g = new PlaneGeometry(1, 1, 14, 34), p = g.attributes.position, curve = new CatmullRomCurve3(top.map((q) => V(...q)), false, 'centripetal');
    for (let i = 0; i < p.count; i++) { const u = p.getX(i) + 0.5, v = p.getY(i) + 0.5, c = curve.getPoint(0.02 + v * 0.98); const right = 0.62 * Math.min(1, 0.35 + v * 1.4) + 0.02; const x = c.x + (right - c.x) * u, low = 0.95 + 0.35 * u * u; p.setXYZ(i, x, c.y - (1 - v) * 0 + (v < 0.02 ? 0 : 0) + (low - c.y) * (1 - v) * 0.25, 0); }
    g.computeVertexNormals(); b.live(g, flagMat, 'cloth');
  },
  fpv(b) { // open carbon frame with a battery on top, our own shapes; it stands on its landing pad
    const y = 0.034, carbon = mat('#1a1b1d', 0.4, 0.2); b.add(cyl(0.2, 0.006, 0.2, 48), C.graphite, 0, 0.003, 0); b.add(ring(0.17, 0.004, 48), C.green, 0, 0.006, 0, Math.PI / 2);
    for (const q of [0.72, -0.72]) b.add(box(0.302, 0.008, 0.018, 0.002), carbon, 0, y, 0, 0, q); for (const h of [0.004, 0.032]) b.add(box(0.042, 0.005, 0.14, 0.002), carbon, 0, y + h, 0); for (const x of [-0.016, 0.016]) for (const z of [-0.055, 0, 0.055]) b.add(cyl(0.003, 0.03), C.green, x, y + 0.018, z);
    for (const a of [0.72, -0.72, Math.PI - 0.72, Math.PI + 0.72]) { const x = Math.cos(a) * 0.142, z = -Math.sin(a) * 0.142; b.add(cyl(0.009, 0.03), C.rubber, x, y - 0.016, z); b.add(cyl(0.0135, 0.02), C.dark, x, y + 0.012, z); b.add(cyl(0.006, 0.016), C.steel, x, y + 0.028, z); for (let i = 0; i < 3; i++) b.add(box(0.062, 0.002, 0.012, 0.0008, 1), C.green, x + Math.cos(a + i * 2.09) * 0.032, y + 0.029, z - Math.sin(a + i * 2.09) * 0.032, 0.15, a + i * 2.09); }
    b.add(box(0.036, 0.034, 0.075, 0.006), C.yellow, 0, y + 0.051, -0.008); b.add(box(0.04, 0.037, 0.014, 0.001), C.black, 0, y + 0.052, -0.008); b.add(box(0.026, 0.026, 0.024, 0.005), C.dark, 0, y + 0.018, 0.066, -0.35); b.add(cyl(0.008, 0.012), C.lens, 0, y + 0.022, 0.078, Math.PI / 2 - 0.35); b.add(rod([0, y + 0.03, -0.065], [0, y + 0.075, -0.1], 0.0025), C.black); b.add(cyl(0.008, 0.012), C.black, 0, y + 0.078, -0.102, -0.6);
  },
  goggles(b) { b.add(box(0.18, 0.09, 0.085, 0.026, 5), C.graphite, 0, 0.045, 0); b.add(box(0.15, 0.06, 0.02, 0.012, 4), C.black, 0, 0.045, 0.038); for (const x of [-0.032, 0.032]) b.add(cyl(0.02, 0.02), C.lens, x, 0.046, 0.044, Math.PI / 2); for (const x of [-0.07, 0.07]) { b.add(rod([x, 0.08, -0.02], [x * 1.25, 0.14, -0.03], 0.004), C.black); b.add(cyl(0.012, 0.012), C.black, x * 1.25, 0.14, -0.03, 0.2); } b.add(pipe([[-0.088, 0.045, 0.01], [-0.1, 0.045, 0.1], [0, 0.04, 0.17], [0.1, 0.045, 0.1], [0.088, 0.045, 0.01]], 0.012, 40), C.canvas); },
  radio(b) { b.add(box(0.17, 0.045, 0.13, 0.02, 5), C.graphite, 0, 0.024, 0); for (const x of [-0.062, 0.062]) b.add(box(0.05, 0.05, 0.1, 0.022, 5), C.black, x, 0.026, 0.045, 0, x * 3); for (const x of [-0.045, 0.045]) { b.add(cyl(0.02, 0.008), C.dark, x, 0.047, -0.012); b.add(rod([x, 0.045, -0.012], [x + 0.004, 0.076, -0.01], 0.0035), C.steel); b.add(cyl(0.007, 0.006), C.steel, x + 0.004, 0.077, -0.01); } b.add(box(0.05, 0.006, 0.026, 0.002), LED.blue, 0, 0.045, 0.036); b.add(rod([0, 0.03, -0.06], [0, 0.1, -0.09], 0.005), C.black); for (const x of [-0.075, 0.075]) b.add(cyl(0.006, 0.016), C.light, x, 0.048, -0.05, -0.4); },
  lipo(b) { b.add(box(0.2, 0.012, 0.13, 0.005), C.dark, 0, 0.006, 0); for (const [w, h, d, x, y, z] of [[0.2, 0.06, 0.008, 0, 0.034, 0.061], [0.2, 0.06, 0.008, 0, 0.034, -0.061], [0.008, 0.06, 0.13, 0.096, 0.034, 0], [0.008, 0.06, 0.13, -0.096, 0.034, 0]]) b.add(box(w, h, d, 0.003), C.dark, x, y, z); for (let i = 0; i < 6; i++) { const x = -0.075 + i * 0.03; b.add(box(0.026, 0.075, 0.038, 0.004), i % 2 ? C.yellow : C.green, x, 0.046, -0.03 + 0.055 * (i % 2)); b.add(pipe([[x, 0.08, -0.03 + 0.055 * (i % 2)], [x + 0.004, 0.1, -0.015 + 0.055 * (i % 2)], [x, 0.095, 0.01 + 0.04 * (i % 2)]], 0.003, 14), i % 2 ? C.red : C.black); } },
  balancer(b) { b.add(box(0.13, 0.055, 0.1, 0.008, 4), C.graphite, 0, 0.029, 0); b.add(box(0.075, 0.03, 0.006, 0.002), LED.blue, -0.018, 0.034, 0.049); for (let i = 0; i < 3; i++) b.add(cyl(0.006, 0.008), C.light, 0.043, 0.046 - i * 0.014, 0.05, Math.PI / 2); for (const z of [-0.025, 0.02]) b.add(box(0.006, 0.02, 0.03, 0.002), C.yellow, 0.065, 0.026, z); b.add(pipe([[0.065, 0.026, 0.02], [0.11, 0.02, 0.03], [0.13, 0.01, 0.07]], 0.004, 20), C.red); b.add(box(0.024, 0.016, 0.02, 0.003), C.yellow, 0.13, 0.009, 0.078); for (let i = 0; i < 5; i++) b.add(box(0.006, 0.006, 0.07, 0.001, 1), C.black, -0.04 + i * 0.02, 0.057, 0); },
  fpvspares(b) { b.add(box(0.26, 0.06, 0.18, 0.012, 4), mat('#4a4f45', 0.8), 0, 0.03, 0); b.add(box(0.262, 0.006, 0.182, 0.003), C.black, 0, 0.042, 0); b.add(box(0.05, 0.02, 0.012, 0.003), C.black, 0, 0.042, 0.092); for (const [x, z, a, m] of [[-0.06, 0, 0.3, C.green], [-0.052, 0.005, 1.3, C.green], [0.05, -0.01, 0.8, C.orange]]) for (let i = 0; i < 3; i++) b.add(box(0.064, 0.003, 0.014, 0.001, 1), m, x + Math.cos(a + i * 2.09) * 0.03, 0.0605, z - Math.sin(a + i * 2.09) * 0.03, 0, a + i * 2.09); b.add(rod([0.02, 0.066, 0.055], [0.11, 0.066, 0.06], 0.007), C.blue); b.add(rod([-0.03, 0.066, 0.052], [0.02, 0.066, 0.055], 0.002), C.steel); },
  hardcase(b) { const c = mat('#2f3336', 0.6), e = mat('#24272a', 0.65); b.add(box(0.56, 0.125, 0.36, 0.03, 4), c, 0, 0.066, 0); b.add(box(0.56, 0.09, 0.36, 0.03, 4), c, 0, 0.178, 0); b.add(box(0.575, 0.018, 0.375, 0.008), e, 0, 0.131, 0); for (const x of [-0.2, 0, 0.2]) { b.add(box(0.03, 0.2, 0.37, 0.008), e, x, 0.112, 0); } for (const x of [-0.13, 0.13]) b.add(box(0.05, 0.06, 0.02, 0.006), C.graphite, x, 0.125, 0.193); b.add(pipe([[-0.07, 0.11, 0.18], [-0.06, 0.1, 0.225], [0.06, 0.1, 0.225], [0.07, 0.11, 0.18]], 0.011, 24), C.rubber); b.add(cyl(0.012, 0.01), C.steel, 0, 0.16, 0.183, Math.PI / 2); },
  walls(b) { for (const [y, z, m] of [[0.06, -0.07, C.white], [0.06, 0.07, C.white], [0.16, 0, C.white]]) { b.add(cyl(0.06, 1.05), m, 0, y, z, 0, 0, Math.PI / 2); for (const x of [-0.32, 0.32]) b.add(cyl(0.063, 0.03), C.graphite, x, y, z, 0, 0, Math.PI / 2); } },
  groundsheet(b) { for (let i = 0; i < 4; i++) b.add(box(0.53 - i * 0.008, 0.03, 0.33 - i * 0.006, 0.013, 4), i % 2 ? C.canvas : mat('#7f8a6a', 0.9), 0, 0.018 + i * 0.031, 0); for (const x of [-0.15, 0.15]) b.add(box(0.03, 0.128, 0.335, 0.004), C.black, x, 0.064, 0); },
  sunkit(b) { b.add(box(0.36, 0.11, 0.26, 0.04, 5), C.canvas, 0, 0.056, 0); b.add(cyl(0.15, 0.008), C.tan, 0.03, 0.118, 0); b.add(lathe([[0.095, 0], [0.09, 0.05], [0.075, 0.085], [0, 0.09]], 28), C.tan, 0.03, 0.12, 0); b.add(ring(0.094, 0.006), C.graphite, 0.03, 0.132, 0, Math.PI / 2); b.add(box(0.05, 0.13, 0.028, 0.012, 4), C.yellow, -0.13, 0.17, 0.06, 0, 0.3); b.add(cyl(0.012, 0.022), C.white, -0.13, 0.245, 0.06); },
  pickup(b) { // a double-cab pickup of no particular make, kept plain: few parts, and every one of them joined to the next
    const paint = carMat, trim = C.graphite, W = 0.86;
    const side = new Shape(); side.moveTo(-2.55, 0.5); side.lineTo(-2.6, 0.62); side.lineTo(-2.6, 1.08); side.lineTo(-0.62, 1.09); side.lineTo(-0.5, 1.13); side.lineTo(1.05, 1.11); side.quadraticCurveTo(1.8, 1.09, 2.36, 0.99); side.quadraticCurveTo(2.56, 0.93, 2.58, 0.8); side.lineTo(2.56, 0.5);
    side.lineTo(2.1, 0.46); side.absarc(1.62, 0.44, 0.48, 0, Math.PI, false); side.lineTo(-1.07, 0.42); side.absarc(-1.55, 0.44, 0.48, 0, Math.PI, false); side.lineTo(-2.45, 0.46); side.closePath();
    for (const sx of [-1, 1]) { const g = new ExtrudeGeometry(side, { depth: 0.07, bevelEnabled: true, bevelThickness: 0.035, bevelSize: 0.03, bevelSegments: 4, curveSegments: 20 }); g.rotateY(-Math.PI / 2); g.translate(sx > 0 ? W : -W + 0.07, 0, 0); b.add(g, paint); }
    const nose = new Shape(); nose.moveTo(0.9, 0.55); nose.lineTo(0.9, 1.115); nose.quadraticCurveTo(1.8, 1.12, 2.4, 1.0); nose.quadraticCurveTo(2.57, 0.95, 2.57, 0.8); nose.lineTo(2.55, 0.55); nose.closePath();
    const ng = new ExtrudeGeometry(nose, { depth: 2 * W - 0.1, bevelEnabled: false, curveSegments: 20 }); ng.rotateY(-Math.PI / 2); ng.translate(W - 0.05, 0, 0); b.add(ng, paint);
    b.add(box(2 * W - 0.1, 0.1, 1.62, 0.02), C.graphite, 0, 0.52, 0.16); b.add(box(1.5, 0.16, 5.0, 0.04), C.black, 0, 0.44, 0); // floor and frame
    // load bed
    b.add(box(1.62, 0.05, 2.0, 0.01), trim, 0, 0.68, -1.56); b.add(box(1.62, 0.42, 0.05, 0.01), trim, 0, 0.9, -0.58); for (const x of [-0.79, 0.79]) { b.add(box(0.04, 0.42, 2.0, 0.01), trim, x, 0.88, -1.57); b.add(box(0.13, 0.035, 2.02, 0.012), trim, x * 1.09, 1.105, -1.59); b.add(box(0.2, 0.2, 0.86, 0.05), trim, x * 0.9, 0.78, -1.55); }
    b.add(box(1.66, 0.46, 0.075, 0.025), paint, 0, 0.87, -2.6); b.add(box(0.3, 0.05, 0.02, 0.01), trim, 0, 1.0, -2.645); for (let i = 0; i < 7; i++) b.add(box(0.03, 0.012, 1.9, 0.004, 1), C.black, -0.6 + i * 0.2, 0.709, -1.56);
    // cab: painted frame, glass set into it
    const lo = 1.09, hi = 1.77, B = [[0.835, -0.66], [0.835, 1.3]], T = [[0.67, -0.46], [0.67, 0.46]], P = (sx, i, top) => { const [x, z] = (top ? T : B)[i]; return V(sx * x, top ? hi : lo, z); };
    const quad = (p, m, off = 0) => { const n = p[1].clone().sub(p[0]).cross(p[3].clone().sub(p[0])).normalize().multiplyScalar(off), g = new PlaneGeometry(1, 1), q = g.attributes.position; [p[3], p[2], p[0], p[1]].forEach((v, i) => q.setXYZ(i, v.x + n.x, v.y + n.y, v.z + n.z)); g.computeVertexNormals(); b.add(g, m); };
    const inset = (p, l, r, d, u) => { const at = (s, t) => p[0].clone().lerp(p[1], s).lerp(p[3].clone().lerp(p[2], s), t); return [at(l, d), at(1 - r, d), at(1 - r, 1 - u), at(l, 1 - u)]; };
    const lining = mat('#6b6a66', 0.9), WINDOWS = { front: [[0.06, 0.06, 0.06, 0.1]], back: [[0.12, 0.12, 0.2, 0.16]], left: [[0.07, 0.52, 0.09, 0.13], [0.52, 0.14, 0.09, 0.13]], right: [[0.14, 0.52, 0.09, 0.13], [0.52, 0.07, 0.09, 0.13]] };
    const faces = { front: [P(1, 1), P(-1, 1), P(-1, 1, 1), P(1, 1, 1)].map((v) => v), back: [P(-1, 0), P(1, 0), P(1, 0, 1), P(-1, 0, 1)], left: [P(1, 0), P(1, 1), P(1, 1, 1), P(1, 0, 1)], right: [P(-1, 1), P(-1, 0), P(-1, 0, 1), P(-1, 1, 1)] };
    for (const [name, f] of Object.entries(faces)) { const n = f[1].clone().sub(f[0]).cross(f[3].clone().sub(f[0])); const out = f[0].clone().add(f[2]).multiplyScalar(0.5).sub(V(0, 1.4, 0.2)); if (n.dot(out) < 0) f.splice(0, 4, f[1], f[0], f[3], f[2]);
      // the painted frame around the windows: all of the face but the windows, and the lining on its inside
      const holes = WINDOWS[name], S = [...new Set([0, 1, ...holes.flatMap(([l, r]) => [l, 1 - r])])].sort(), T4 = [...new Set([0, 1, ...holes.flatMap(([, , d, u]) => [d, 1 - u])])].sort();
      for (let i = 1; i < S.length; i++) for (let j = 1; j < T4.length; j++) { const s = (S[i] + S[i - 1]) / 2, t = (T4[j] + T4[j - 1]) / 2; if (holes.some(([l, r, d, u]) => s > l && s < 1 - r && t > d && t < 1 - u)) continue; const q = inset(f, S[i - 1], 1 - S[i], T4[j - 1], 1 - T4[j]); quad(q, paint); quad([q[1], q[0], q[3], q[2]], lining, 0.03); }
      for (const h of holes) quad(inset(f, ...h), carGlass, -0.003); }
    b.add(box(1.37, 0.075, 0.99, 0.036, 5), paint, 0, hi + 0.006, 0);
    // front and back: one steel bumper each, lamps let into the body
    const steel = mat('#26282a', 0.5, 0.3); b.add(box(1.2, 0.22, 0.08, 0.02), C.black, 0, 0.82, 2.55); for (let i = 0; i < 3; i++) b.add(box(1.14, 0.022, 0.04, 0.006), steel, 0, 0.76 + i * 0.06, 2.58);
    b.add(box(1.9, 0.24, 0.3, 0.05, 4), steel, 0, 0.56, 2.6); b.add(box(1.8, 0.18, 0.22, 0.04, 4), steel, 0, 0.53, -2.68); b.add(box(0.5, 0.11, 0.02, 0.004), C.yellow, 0, 0.55, -2.79); b.add(box(0.5, 0.11, 0.02, 0.004), C.yellow, 0, 0.56, 2.75);
    b.add(pipe([[-0.5, 0.6, 2.7], [-0.5, 0.9, 2.74], [-0.42, 1.0, 2.74], [0.42, 1.0, 2.74], [0.5, 0.9, 2.74], [0.5, 0.6, 2.7]], 0.034, 60), steel);
    for (const sx of [-1, 1]) {
      b.add(box(0.26, 0.15, 0.12, 0.035, 4), C.light, sx * 0.735, 0.86, 2.53, 0, sx * 0.16); b.add(box(0.2, 0.09, 0.03, 0.012), headMat, sx * 0.735, 0.865, 2.588, 0, sx * 0.16); b.add(box(0.08, 0.3, 0.1, 0.02), tailMat, sx * 0.865, 0.92, -2.6);
      for (const z of [-0.6, 0.32, 1.1]) b.add(box(0.02, z > 1 ? 0.48 : 0.56, 0.008, 0.002, 1), C.dark, sx * 0.888, 0.8, z); for (const z of [-0.42, 0.5]) b.add(box(0.05, 0.03, 0.17, 0.012), steel, sx * 0.905, 0.975, z);
      b.add(box(0.13, 0.09, 1.95, 0.03), steel, sx * 0.9, 0.42, 0.035); // sill and step in one
      b.add(rod([sx * 0.84, 1.1, 1.02], [sx * 1.02, 1.17, 1.02], 0.02), steel); b.add(box(0.12, 0.2, 0.09, 0.035), steel, sx * 1.04, 1.2, 1.02);
      for (const z of [1.62, -1.55]) { const flare = new Shape(); flare.absarc(0, 0, 0.545, 0, Math.PI, false); flare.absarc(0, 0, 0.465, Math.PI, 0, true); const g = new ExtrudeGeometry(flare, { depth: 0.12, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 2, curveSegments: 28 }); g.rotateY(-Math.PI / 2); g.translate(sx * 0.93 + 0.06, 0, 0); b.add(g, steel, 0, 0.44, z); b.add(new CylinderGeometry(0.47, 0.47, 0.3, 28, 1, true, 0, Math.PI), wellMat, sx * 0.78, 0.44, z, 0, 0, Math.PI / 2); }
    }
    // roll bar on the bed, rack on the roof with one lamp bar
    b.add(pipe([[-0.7, 0.7, -0.75], [-0.68, 1.45, -0.72], [-0.6, 1.62, -0.7], [0.6, 1.62, -0.7], [0.68, 1.45, -0.72], [0.7, 0.7, -0.75]], 0.034, 60), steel); for (const x of [-0.69, 0.69]) b.add(rod([x, 1.4, -0.72], [x * 1.02, 0.72, -1.45], 0.028), steel);
    { const y = 1.88; for (const x of [-0.6, 0.6]) { b.add(rod([x, y, -0.5], [x, y, 0.5], 0.02), steel); for (const z of [-0.36, 0.36]) b.add(rod([x, hi + 0.01, z], [x, y, z], 0.018), steel); } for (let i = 0; i < 6; i++) b.add(box(1.22, 0.022, 0.05, 0.006), steel, 0, y, -0.47 + i * 0.188); b.add(box(1.1, 0.07, 0.06, 0.015), C.black, 0, y + 0.03, 0.5); b.add(box(1.02, 0.045, 0.02, 0.006), headMat, 0, y + 0.03, 0.525); }
    // inside: dashboard, wheel, seats
    const seat = mat('#3a3b3d', 0.92), dash = mat('#1d1f21', 0.8);
    b.add(box(1.56, 0.26, 0.42, 0.07), dash, 0, 0.98, 1.02); b.add(box(0.46, 0.09, 0.2, 0.04), dash, 0.36, 1.12, 0.94); b.add(box(0.3, 0.075, 0.03, 0.004), glow('#7fd0ff', 0.35), 0.36, 1.115, 0.845, -0.25); b.add(box(0.24, 0.24, 0.9, 0.05), dash, 0, 0.68, 0.42);
    b.add(ring(0.18, 0.017, 32), C.black, 0.36, 1.1, 0.68, -0.42); b.add(box(0.36, 0.045, 0.024, 0.008), C.black, 0.36, 1.1, 0.68, -0.42); b.add(rod([0.36, 1.1, 0.67], [0.36, 1.0, 0.95], 0.03), dash);
    for (const x of [-0.36, 0.36]) { b.add(box(0.5, 0.2, 0.5, 0.06, 4), seat, x, 0.68, 0.3); b.add(box(0.48, 0.66, 0.14, 0.06, 4), seat, x, 1.06, 0.02, -0.16); b.add(box(0.26, 0.2, 0.09, 0.04, 4), seat, x, 1.45, -0.045, -0.12); }
    b.add(box(1.4, 0.2, 0.34, 0.05), seat, 0, 0.67, -0.32); b.add(box(1.38, 0.5, 0.13, 0.05), seat, 0, 0.98, -0.5, -0.1);
    // below: frame, axles, tank. They also keep the light of far lamps from shining through under the car
    for (const z of [1.62, -1.55]) { b.add(rod([-0.7, 0.396, z], [0.7, 0.396, z], 0.045), C.black); b.add(ball(0.13), C.black, z > 0 ? 0.12 : 0, 0.39, z); } b.add(box(1.0, 0.16, 1.1, 0.05), C.black, 0, 0.34, 2.0); b.add(box(0.5, 0.2, 1.2, 0.05), C.black, -0.42, 0.33, -0.35); b.add(box(0.4, 0.2, 1.5, 0.05), C.black, 0.36, 0.34, 0.3); b.add(rod([0, 0.4, 1.5], [0, 0.4, -1.5], 0.035), C.dark);
    for (const [x, z] of [[0.77, 1.62], [-0.77, 1.62], [0.77, -1.55], [-0.77, -1.55]]) {
      const w = new Build(), X = Math.PI / 2, o = Math.sign(x);
      w.add(lathe([[0.235, -0.115], [0.33, -0.13], [0.372, -0.112], [0.386, -0.06], [0.388, 0], [0.386, 0.06], [0.372, 0.112], [0.33, 0.13], [0.235, 0.115]], 48), C.rubber, 0, 0, 0, 0, 0, X);
      for (let i = 0; i < 20; i++) for (const e of [-1, 1]) { const a = (i + (e > 0 ? 0.5 : 0)) / 20 * Math.PI * 2; w.add(new BoxGeometry(0.105, 0.036, 0.07), C.rubber, e * 0.062, Math.cos(a) * 0.38, Math.sin(a) * 0.38, a); }
      w.add(lathe([[0.24, -0.09], [0.242, 0.09], [0.222, 0.1], [0.2, 0.06], [0.1, 0.05], [0.07, 0.08], [0, 0.082]], 40), mat('#8b9095', 0.4, 0.6), 0, 0, 0, 0, 0, -o * X); w.add(cyl(0.236, 0.02, 0.236, 32), C.black, -o * 0.05, 0, 0, 0, 0, X);
      for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2; w.add(cyl(0.034, 0.02, 0.034, 18), C.black, o * 0.048, Math.cos(a) * 0.15, Math.sin(a) * 0.15, 0, 0, X); }
      const g = new Group(); g.position.set(x, 0.396, z); g.userData.wheel = true; g.add(...bake(w.group).still.map(([q, m]) => new Mesh(q, m))); b.group.add(g);
    }
  },
  magcam(b) { mount(b, (m) => { for (let i = 0; i < 3; i++) { const a = i * 2.094 + 0.5, x = Math.sin(a) * 0.055, z = Math.cos(a) * 0.055; m.add(cyl(0.027, 0.014, 0.025), C.black, x, 0.007, z); m.add(cyl(0.027, 0.003), C.steel, x, 0.0015, z); m.add(rod([x, 0.015, z], [0, 0.034, 0], 0.007), C.dark); } m.add(cyl(0.016, 0.016), C.dark, 0, 0.036, 0); }); },
  suction(b) { mount(b, (m) => { m.add(lathe([[0, 0.002], [0.05, 0], [0.055, 0.004], [0.04, 0.016], [0.022, 0.026], [0, 0.028]]), C.rubber); m.add(cyl(0.024, 0.02), C.graphite, 0, 0.034, 0); m.add(box(0.05, 0.008, 0.014, 0.003), C.red, 0.02, 0.044, 0); }); },
  tether(b) { for (let i = 0; i < 3; i++) { b.add(ring(0.045, 0.0035, 30), C.steel, -0.05 + i * 0.05, 0.005 + i * 0.006, (i % 2) * 0.03, Math.PI / 2); b.add(box(0.03, 0.009, 0.014, 0.004), C.red, -0.05 + i * 0.05, 0.007 + i * 0.006, 0.05); } },
  carpower(b) { b.add(box(0.15, 0.055, 0.1, 0.01), C.graphite, 0, 0.029, 0); for (let i = 0; i < 6; i++) b.add(box(0.1, 0.004, 0.004, 0.001, 1), C.black, 0, 0.0575, -0.03 + i * 0.012); socket(b, -0.03, 0.03, 0.051, C.black); b.add(box(0.022, 0.009, 0.004, 0.001), C.black, 0.04, 0.036, 0.051); b.add(box(0.008, 0.005, 0.003, 0.001), LED.green, 0.04, 0.016, 0.051); b.add(pipe([[0.075, 0.03, 0], [0.13, 0.012, 0.02], [0.12, 0.007, 0.09], [0.0, 0.007, 0.12]], 0.004), C.rubber); b.add(cyl(0.011, 0.05), C.black, -0.02, 0.012, 0.12, 0, 0, Math.PI / 2); },
};
/** An action camera on an arm. The foot sticks to any surface; the camera stays level (see stage.js). */
function mount(b, foot) {
  const m = new Build(); foot(m); m.add(rod([0, 0.04, 0], [0, 0.092, 0], 0.0085), C.dark); m.add(ball(0.013, 16), C.steel, 0, 0.1, 0); const f = new Group(); f.userData.live = 'foot'; f.add(...bake(m.group).still.map(([g, q]) => new Mesh(g, q))); b.group.add(f);
  const c = new Build(); c.add(cyl(0.009, 0.03), C.dark, 0, 0.018, 0); BUILD.action({ add: (g, q, x = 0, y = 0, z = 0, ...r) => c.add(g, q, x, y + 0.025, z, ...r) }); const h = new Group(); h.userData.live = 'level'; h.position.y = 0.1; h.add(...bake(c.group).still.map(([g, q]) => new Mesh(g, q))); b.group.add(h);
}
export const GLASS = carGlass;
export const statusMat = moving(hazy(new MeshStandardMaterial({ color: '#dfe6df', roughness: 0.4, emissive: '#23ff5e', emissiveIntensity: 0 })));
export const haloMat = new ShaderMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms: { uK: { value: 0 }, uC: { value: statusMat.emissive }, uPx: { value: 800 } },
  vertexShader: `uniform float uPx; varying float vK; void main(){ vec4 p = modelViewMatrix * vec4(position, 1.0); vK = smoothstep(-0.25, 0.55, dot(normalize(-p.xyz), normalize(normalMatrix * vec3(0.0, 0.0, -1.0)))); gl_PointSize = clamp(uPx * 0.22 / -p.z, uPx * 0.012, uPx * 0.2); gl_Position = projectionMatrix * p; }`,
  fragmentShader: `uniform float uK; uniform vec3 uC; varying float vK; void main(){ float r = min(length(gl_PointCoord - 0.5) * 2.0, 1.0), e = 1.0 - r; gl_FragColor = vec4(uC * uK * vK * (1.1 * e * e * e + 3.0 * pow(e, 14.0)), 1.0); }` });
export const headMat = hazy(new MeshStandardMaterial({ color: '#f4f2ea', roughness: 0.2, emissive: '#fff2d8', emissiveIntensity: 0.15 }));
export const tailMat = hazy(new MeshStandardMaterial({ color: '#8d1712', roughness: 0.25, emissive: '#ff0000', emissiveIntensity: 0.4 }));
const wellMat = mat('#0c0c0d', 1, 0, { side: DoubleSide });
const carMat = mat('#e6e3db', 0.34, 0.05, { name: 'car' });
export const CAR = carMat;
const blurMat = hazy(new MeshStandardMaterial({ color: '#333', transparent: true, opacity: 0.13, side: DoubleSide, depthWrite: false }));
const lampMat = hazy(new MeshStandardMaterial({ color: '#e9e6dc', roughness: 0.4, emissive: '#fff3dc', emissiveIntensity: 0 }));
const softMat = hazy(new MeshStandardMaterial({ color: '#efece4', roughness: 0.6, emissive: '#ffe9c9', emissiveIntensity: 0 }));
export const lamps = [lampMat, softMat];
const tentMat = cloth('#eceae4', '(1.0 - pow(abs(uv.x * 2.0 - 1.0), 5.0)) * (1.0 - pow(abs(uv.y * 2.0 - 1.0), 5.0)) * 0.95', null, 'out');
const skirtMat = cloth('#e4e2db', '(1.0 - uv.y) * (1.0 - 0.96 * pow(abs(uv.x * 2.0 - 1.0), 14.0)) * 1.15', null, 'out'); // sewn together at the corners
const flagMat = cloth('#a6e22e', 'uv.x * 3.0');
const clothSeat = mat('#3c4a3a', 0.95, 0, { side: DoubleSide });
let bannerM;
const bannerMat = () => bannerM ||= cloth('#fff', 'sin(uv.x * 3.14) * sin(uv.y * 3.14) * 0.6', picture(512, 1174, (x, w, h) => {
  const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#16233f'); g.addColorStop(0.45, '#8a4a4a'); g.addColorStop(0.72, '#f0a860'); x.fillStyle = g; x.fillRect(0, 0, w, h);
  x.fillStyle = '#f7d9a6'; x.beginPath(); x.arc(w * 0.5, h * 0.7, 84, 0, 7); x.fill();
  x.fillStyle = '#2a1a1c'; x.beginPath(); x.moveTo(0, h * 0.76); x.bezierCurveTo(w * 0.3, h * 0.7, w * 0.6, h * 0.82, w, h * 0.74); x.lineTo(w, h); x.lineTo(0, h); x.fill();
  x.fillStyle = '#fbf6ec'; x.beginPath(); x.moveTo(w * 0.47, h * 0.5); x.lineTo(w * 0.47, h * 0.24); x.quadraticCurveTo(w * 0.5, h * 0.16, w * 0.53, h * 0.24); x.lineTo(w * 0.53, h * 0.5); x.fill();
  x.fillStyle = 'rgba(251,246,236,.35)'; x.fillRect(w * 0.485, h * 0.5, w * 0.03, h * 0.27);
}));

/** A plain parcel for gear people add themselves, in its real size (metres). */
function parcel(b, l, w, h) { b.add(box(l, h, w, 0.008), C.card, 0, h / 2, 0); b.add(box(Math.min(0.05, l * 0.3), h + 0.003, w + 0.003, 0.004), C.tape, 0, h / 2, 0); if (l > 0.2 && h > 0.15) shipLabel(b, l * 0.25, h * 0.55, w / 2 + 0.003, Math.min(0.12, l * 0.2)); }

const store = new Map();
/** A new copy of an item. `n` picks the picture on its screen; own = {l,w,h} for added parcels. */
export function model(id, n = 0, own = null) {
  const key = own ? `own${own.l}x${own.w}x${own.h}` : /monitor|laptop/.test(id) ? id + (n % 3) : id;
  if (!store.has(key)) { const b = new Build(); if (own) parcel(b, own.l / 100, own.w / 100, own.h / 100); else BUILD[id](b, n); store.set(key, bakeWithFlyers(b.group)); }
  const { still, live } = store.get(key), g = new Group();
  for (const [geo, material] of still) g.add(new Mesh(geo, material));
  for (const l of live) g.add(l.clone(true));
  g.traverse((m) => { if (m.isMesh) { m.castShadow = !m.userData.blur && m.material !== carGlass; m.receiveShadow = true; } });
  return g;
}
function bakeWithFlyers(group) {
  const fly = group.children.filter((c) => c.isGroup); fly.forEach((c) => group.remove(c));
  const r = bake(group); return { still: r.still, live: [...r.live, ...fly] };
}

// --- Things that belong to the place, not to the kit ---------------------------------------------------------
/** For the test that looks for loose parts: the parts of an item before they are merged. */
export const inspect = { seen: null, get kit() { return KIT; }, ids: () => Object.keys(BUILD), parts(id) { const b = new Build(); BUILD[id](b, 0); return b.group; } };
const KIT = { box, cyl, ball, ring, pipe, rod, lathe, C, V, PlaneGeometry, ConeGeometry, BoxGeometry, ExtrudeGeometry, Shape, IcosahedronGeometry, mat, LED };
export function structure(draw) { const b = new Build(); draw(b, KIT); inspect.seen?.(b.group); const g = new Group(); const r = bake(b.group); r.still.forEach(([geo, m]) => { const mesh = new Mesh(geo, m); mesh.castShadow = mesh.receiveShadow = true; g.add(mesh); }); r.live.forEach((l) => g.add(l)); return g; }
