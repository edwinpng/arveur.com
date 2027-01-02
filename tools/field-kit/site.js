// The buildings of the spaceport as published photos and satellite pictures show them in late 2026:
// camp with mission control, integration hangar, launch pad. Simplified, and without any lettering or marks.
// Built once in the axes of the map; world.js moves the whole group to where the gear stands.
import { BufferAttribute, BufferGeometry, DoubleSide, Group, Mesh, ShaderMaterial } from '/vendor/three/three.min.mjs';
import { structure } from './models.js';
import { shared } from './materials.js';
import { AREAS, ground, levelOf, on } from './land.js';
import { crowd, HALLS, lots, pane, walkers } from './life.js';
import { createPeople } from './people.js';

const boxes = []; // what throws a long shadow: [x, z, half width, half depth, turn, height, foot]
/** `lit`: materials of windows and of the red lights on masts, switched by the time of day. */
const VANES = ['sock', 'pole'];
/** Wanders softly between -1 and 1 and never repeats. */
const veer = (x) => { const r = (n) => { const s = Math.sin(n * 127.1) * 43758.5453; return (s - Math.floor(s)) * 2 - 1; }, i = Math.floor(x), f = x - i; return r(i) + (r(i + 1) - r(i)) * f * f * (3 - 2 * f); };
export function createSite(lit) {
  const site = new Group(); site.userData.site = true;
  const put = (area, draw) => { const g = structure(draw), [x, z] = AREAS[area].at; g.position.set(x, levelOf(area), z); g.rotation.y = AREAS[area].turn; g.traverse((m) => { m.castShadow = false; }); site.add(g); return g; };
  const casts = (area, x, z, w, d, h, r = 0, foot = 0) => { const [a, b] = on(area, x, z); boxes.push([a, b, w / 2, d / 2, AREAS[area].turn + r, h, foot, levelOf(area)]); };
  const plain = (k, w, h, d) => new k.BoxGeometry(w, h, d);
  /** Notes what a lamp of a building gives off: where, which way, how strong, how large. */
  const shines = (area, x, y, z, [u, v, w], power, size = 0.8, colour = '#fff0d6') => { const [a, b] = on(area, x, z), t = AREAS[area].turn, c = Math.cos(t), s = Math.sin(t); lights.push({ at: [a, levelOf(area) + y, b], to: [u * c + w * s, v, -u * s + w * c], power, size, colour }); };
  // vehicles and equipment around the buildings, in clusters of about 25 m: what is out of view or far away is not drawn
  const { things, people, shadows, blocks, walks, lights } = lots(), clusters = [], vanes = [];
  // windsock and flags turn with the wind, so each stands for itself
  for (const q of things) if (VANES.includes(q.item[0])) { const [kind, x, y, z, , o] = q.item, g = crowd([[kind, 0, 0, 0, 0, o]], lit); g.position.set(x, y, z); g.traverse((m) => { m.castShadow = false; }); site.add(g); vanes.push(g); clusters.push({ g, x, z, far: 330 }); }
  { const by = new Map(); for (const q of things) { if (VANES.includes(q.item[0])) continue; const key = `${q.near} ${Math.round(q.x / 25)} ${Math.round(q.z / 25)}`; if (!by.has(key)) by.set(key, []); by.get(key).push(q); } for (const l of by.values()) { const g = crowd(l.map((q) => q.item), lit); g.traverse((m) => { m.castShadow = false; }); site.add(g); clusters.push({ g, x: l.reduce((s, q) => s + q.x, 0) / l.length, z: l.reduce((s, q) => s + q.z, 0) / l.length, far: { pad: 1300, hangar: 900, camp: 900, halls: 500 }[l[0].near] || 330 }); } boxes.push(...shadows); }

  /** A chain-link fence along these corners: posts with a slanted top, wires, and a veil of mesh. */
  const fences = [], fence = (area, b, k, corners, gap, tall = 2.3) => {
    for (let i = 1; i < corners.length; i++) { const [p, q] = [corners[i - 1], corners[i]], [x, z] = on(area, (p[0] + q[0]) / 2, (p[1] + q[1]) / 2); fences.push([x, z, Math.hypot(q[0] - p[0], q[1] - p[1]) / 2, 0.12, AREAS[area].turn + Math.atan2(-(q[1] - p[1]), q[0] - p[0])]); } // nobody walks through it

    const steel = k.mat('#7d7f7d', 0.55, 0.4), veil = k.mat('#8d918f', 0.8, 0, { transparent: true, opacity: 0.2, side: DoubleSide, depthWrite: false });
    for (let i = 1; i < corners.length; i++) {
      const [ax, az] = corners[i - 1], [bx, bz] = corners[i], len = Math.hypot(bx - ax, bz - az), n = Math.round(len / gap), r = Math.atan2(-(bz - az), bx - ax);
      for (let j = 0; j < n; j++) { const x = ax + (bx - ax) * j / n, z = az + (bz - az) * j / n; b.add(plain(k, 0.07, tall, 0.07), steel, x, tall / 2, z); b.add(plain(k, 0.05, 0.5, 0.05), steel, x + Math.sin(r) * 0.14, tall + 0.2, z + Math.cos(r) * 0.14, 0.6, r, 0); }
      b.add(new k.PlaneGeometry(len, tall - 0.1), veil, (ax + bx) / 2, tall / 2, (az + bz) / 2, 0, r, 0);
      for (const y of [0.15, tall]) b.add(plain(k, len, 0.03, 0.03), steel, (ax + bx) / 2, y, (az + bz) / 2, 0, r, 0);
    }
  };

  put('camp', (b, k) => {
    const white = k.mat('#dfe3e4', 0.6), edge = k.mat('#7f8b93', 0.5, 0.2), bench = k.mat('#a98655', 0.9), blue = k.mat('#2f6fb5', 0.5), roof = k.mat('#c3cbd0', 0.5, 0.1), foot = k.mat('#85827a', 0.9), door = k.mat('#8f9ba3', 0.5, 0.2), panel = k.mat('#16202e', 0.22, 0.5), frame = k.mat('#9aa0a2', 0.45, 0.4);
    const cabin = (x, z, turned = false, len = 12, busy = 1) => {
      const r = turned ? Math.PI / 2 : 0, c = Math.cos(r), s = Math.sin(r), at = (dx, dz) => [x + dx * c + dz * s, z - dx * s + dz * c], add = (g, m, dx, y, dz) => { const [a, q] = at(dx, dz); b.add(g, m, a, y, q, 0, r, 0); };
const tone = ['#dfe3e4', '#d9d3c4', '#c9d3d8'][Math.abs(Math.round(x + z)) % 3], wall = k.mat(tone, 0.6), kind = Math.abs(Math.round(x * 3 + z)); let row = 0; // no two rows quite alike
      add(plain(k, len, 2.55, 3.1), wall, 0, 1.7, 0); add(plain(k, len + 0.16, 0.14, 3.26), roof, 0, 3.02, 0); add(plain(k, len + 0.06, 0.14, 3.16), edge, 0, 0.5, 0); for (let i = 0; i <= Math.round(len / 3); i++) add(plain(k, 0.4, 0.44, 2.5), foot, -len / 2 + 0.4 + i * (len - 0.8) / Math.round(len / 3), 0.21, 0);
      for (const u of [-1, 1]) for (const v of [-1, 1]) add(plain(k, 0.12, 2.6, 0.12), edge, u * (len / 2 - 0.03), 1.7, v * 1.52); for (let i = 0; i < len * 2 - 1; i++) { const dx = -len / 2 + 0.5 + i * 0.5; add(plain(k, 0.09, 2.3, 0.04), wall, dx, 1.72, -1.56); } for (const u of [-1, 1]) for (let i = 0; i < 6; i++) add(plain(k, 0.04, 2.3, 0.09), wall, u * (len / 2 + 0.01), 1.72, -1.25 + i * 0.5);
      for (let i = 0; i < Math.round(len / 4); i++) { const dx = -len / 2 + 2 + i * 4; add(plain(k, 1.16, 0.96, 0.05), frame, dx + 0.9, 1.95, 1.555); add((i + busy) % 2 ? pane(k, 1.0, 0.8, (kind + i) % 4) : plain(k, 1.0, 0.8, 0.02), (i + busy) % 2 ? lit[0] : k.C.glass, dx + 0.9, 1.95, 1.592); add(plain(k, 0.04, 0.82, 0.03), frame, dx + 0.9, 1.95, 1.6); add(plain(k, 0.85, 0.6, 0.35), k.C.light, dx - 0.3, 2.2, -1.74); add(plain(k, 0.4, 0.4, 0.03), k.C.graphite, dx - 0.42, 2.2, -1.925); if (i) for (const u of [-0.45, 0.35, 1.9]) add(plain(k, 0.09, 2.3, 0.04), wall, dx - 0.4 + (u > 1 ? u : u - 0.4), 1.72, 1.56); }
      const dx = -len / 2 + 1.1; add(plain(k, 1.1, 2.15, 0.05), frame, dx, 1.62, 1.555); add(plain(k, 0.95, 2.02, 0.06), door, dx, 1.58, 1.57); add(plain(k, 0.05, 0.16, 0.06), k.C.steel, dx + 0.36, 1.5, 1.61); add(plain(k, 1.5, 0.05, 0.95), edge, dx, 2.82, 2.0); add(plain(k, 0.3, 0.08, 0.14), lit[3], dx, 2.75, 1.65); for (const u of [-0.7, 0.7]) { add(plain(k, 0.05, 2.75, 0.05), frame, dx + u, 1.42, 2.42); add(plain(k, 0.05, 0.05, 0.85), frame, dx + u, 1.45, 2.0); }
      add(plain(k, 1.4, 0.44, 0.9), foot, dx, 0.27, 2.0); add(plain(k, 1.4, 0.22, 0.45), foot, dx, 0.13, 2.65);
      if (kind % 3 === 0) { add(k.cyl(0.42, 0.06, 0.36, 14).rotateX(1.0), k.C.white, len / 2 - 1, 3.5, 0.4); add(plain(k, 0.05, 0.5, 0.05), frame, len / 2 - 1, 3.3, 0.35); } if (kind % 4 === 1) { add(k.cyl(0.55, 1.0), k.C.white, len / 2 - 2.6, 3.58, -0.6); }
      if (kind % 3 === 1 && len > 8) { add(plain(k, 1.8, 0.05, 0.4), bench, 1.2, 0.45, 2.0); for (const u of [-0.75, 0.75]) add(plain(k, 0.06, 0.44, 0.36), frame, 1.2 + u, 0.22, 2.0); } if (kind % 5 === 2) add(k.cyl(0.29, 0.88), blue, len / 2 - 0.6, 0.44, 2.0);
      casts('camp', x, z, len, 3.1, 3.1, r);
    };
    for (const x of [-54, -44]) for (const z of [-13, 1.5, 16, 30]) cabin(x, z, true, 12, z > 0 ? 1 : 0);
    for (const x of [0, 14.5, 29, 43.5, 58]) { cabin(x, 8, false, 12, x > 20 ? 1 : 0); if (x > 5) cabin(x, 17.5, false, 12, 0); }
    for (const x of [-12, 4.5, 21]) cabin(x, 31, false, 12, 1);
    cabin(-58, -34); cabin(-43, -34); cabin(-25, -31, false, 6); cabin(5, -14); cabin(5, -24, false, 12, 0); cabin(66, -9, true, 9); cabin(74, 22, true, 6);
    for (const [cx, cz, nx, nz] of [[29, -10, 4, 4], [62, -30, 3, 2]]) for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) { const x = cx + (i - (nx - 1) / 2) * 5.2, z = cz + (j - (nz - 1) / 2) * 4.6; b.add(plain(k, 5, 0.06, 3), panel, x, 1.25, z, 0.31, 0, 0); b.add(plain(k, 5.04, 0.05, 0.07), frame, x, 1.72, z - 1.44); b.add(plain(k, 5.04, 0.05, 0.07), frame, x, 0.78, z + 1.44); for (const dx of [-2.2, 2.2]) { b.add(plain(k, 0.07, 1.7, 0.07), frame, x + dx, 0.85, z - 1.3); b.add(plain(k, 0.07, 0.8, 0.07), frame, x + dx, 0.4, z + 1.3); } }
    casts('camp', 29, -10, 20, 18, 1.4, 0, 0.6); casts('camp', 62, -30, 15, 8, 1.4, 0, 0.6);
    // cloths against the sun between two rows, on thin poles
    for (const [x, z, c] of [[22.8, 12.7, '#d9cfb6'], [-34, 22, '#c9b48a']]) { b.add(plain(k, 7, 0.03, 4.2), k.mat(c, 0.9, 0, { side: DoubleSide }), x, 2.95, z, 0.06); for (const u of [-3.45, 3.45]) for (const v of [-2.05, 2.05]) b.add(k.rod([x + u, 0, z + v], [x + u, 2.97 - v * 0.06, z + v], 0.035, 0.035, 6), frame); }
    fence('camp', b, k, [[-78, 42], [78, 42], [78, 12]], 3.2); fence('camp', b, k, [[78, 2], [78, -42], [-78, -42], [-78, 42]], 3.2);
    // the radio mast on its trailer, in a round fence by the corner
    const X = 100, Z = 26, ring = Array.from({ length: 13 }, (_, i) => [X + 11 * Math.cos(i * Math.PI / 6), Z + 11 * Math.sin(i * Math.PI / 6)]); fence('camp', b, k, ring, 2.9, 2.2);
    for (let i = 0; i < 4; i++) b.add(k.rod([X, i * 5.4, Z], [X, (i + 1) * 5.4 + 0.3, Z], 0.24 - i * 0.045, 0.24 - i * 0.045, 10), k.C.dark); for (const [y, r] of [[20.6, 0], [20.6, 2.09], [20.6, 4.19], [17.4, 1]]) b.add(plain(k, 0.32, 1.9, 0.16), k.C.light, X + 0.45 * Math.sin(r), y, Z + 0.45 * Math.cos(r), 0, r, 0); b.add(k.ball(0.16, 8), lit[1], X, 22.1, Z);
    b.add(plain(k, 2.3, 1.2, 5), k.C.dark, X, 0.9, Z); b.add(plain(k, 2.2, 2.3, 2.2), k.mat('#3b5f93', 0.5), X - 3.2, 1.3, Z + 1.5); casts('camp', X, Z, 0.5, 0.5, 21); casts('camp', X, Z, 2.3, 5, 1.5);
    // water tanks, a bus and a lorry with a flat bed at the gate
    for (const [x, z] of [[-26, -20], [-23, -20], [48, -22]]) { b.add(k.cyl(1.15, 2.3), k.mat('#e9e8e2', 0.5), x, 1.5, z); b.add(plain(k, 2.6, 0.35, 2.6), foot, x, 0.18, z); }
    b.add(plain(k, 9.2, 2.35, 2.45), white, 91, 1.75, -4); b.add(plain(k, 9.0, 0.85, 2.5), k.C.glass, 91.1, 2.2, -4); for (const x of [88, 94.3]) for (const z of [-5, -3]) b.add(k.cyl(0.5, 0.3), k.C.dark, x, 0.5, z, Math.PI / 2, 0, 0); casts('camp', 91, -4, 9.2, 2.45, 2.9);
    b.add(plain(k, 12, 0.35, 2.5), k.mat('#5a4a3c', 0.9), 112, 1.25, -22); b.add(plain(k, 2.3, 2.5, 2.5), k.C.light, 119.6, 1.95, -22); b.add(plain(k, 0.05, 0.9, 2.2), k.C.glass, 120.78, 2.5, -22); for (const x of [107, 108.4, 109.8, 116.5, 119.8]) for (const z of [-23, -21]) b.add(k.cyl(0.5, 0.35), k.C.dark, x, 0.5, z, Math.PI / 2, 0, 0); casts('camp', 113, -22, 14, 2.5, 1.6);
  });

  put('hangar', (b, k) => {
    const W = 18, L = 50, E = 6.6, R = 8.9, low = k.mat('#eceeee', 0.6), high = k.mat('#aaa9a2', 0.65), roof = k.mat('#e3e6e6', 0.45, 0.1), trim = k.mat('#8d9093', 0.5, 0.2), duct = k.mat('#b9bcba', 0.35, 0.7);
    b.add(plain(k, W, 2.7, L), low, 0, 1.35, 0); b.add(plain(k, W, E - 2.7, L), high, 0, (E + 2.7) / 2, 0);
    const g = new k.Shape(); g.moveTo(-W / 2, E - 0.02); g.lineTo(W / 2, E - 0.02); g.lineTo(0, R); b.add(new k.ExtrudeGeometry(g, { depth: L, bevelEnabled: false }).translate(0, 0, -L / 2), high);
    const slope = Math.atan2(R - E, W / 2), len = Math.hypot(W / 2 + 0.4, (R - E) * (W / 2 + 0.4) / (W / 2)); for (const s of [-1, 1]) { b.add(plain(k, len, 0.12, L + 0.7), roof, s * (W / 4 + 0.2), (E + R) / 2 - 0.02, 0, 0, 0, -s * slope); b.add(plain(k, 0.22, 0.22, L + 0.7), trim, s * (W / 2 + 0.36), E - 0.12, 0); }
    // the large door faces the pad; beside it a small one and a window
    b.add(plain(k, 5.6, 5.3, 0.16), trim, -1.5, 2.65, L / 2 + 0.04); for (let i = 0; i < 12; i++) b.add(plain(k, 5.2, 0.36, 0.1), k.mat('#9ba1a4', 0.5, 0.3), -1.5, 0.35 + i * 0.41, L / 2 + 0.12); b.add(plain(k, 2.2, 1.0, 0.1), k.C.glass, 5.4, 1.75, L / 2 + 0.03); b.add(pane(k, 2.0, 0.85, 0), lit[0], 5.4, 1.75, L / 2 + 0.1); b.add(plain(k, 1.0, 2.1, 0.1), trim, 7.6, 1.05, L / 2 + 0.03);
    // cooling units with their ducts along the east wall, and lamps under the eaves
    for (const z of [-15, 6]) { b.add(plain(k, 2.2, 1.5, 4.6), k.C.light, W / 2 + 1.4, 0.95, z); for (const dz of [-1.1, 0.5]) { b.add(plain(k, 0.75, 4.7, 0.8), duct, W / 2 + 0.55, 3.9, z + dz); b.add(plain(k, 0.9, 0.8, 0.85), duct, W / 2 + 0.4, 6.0, z + dz); } }
    for (const z of [-22, -9, 0, 13, 22]) { b.add(plain(k, 0.3, 0.16, 0.5), lit[3], W / 2 + 0.2, 5.6, z); if (z % 22 === 0 && z) shines('hangar', W / 2 + 0.6, 5.4, z, [0.45, -0.89, 0], 26); } for (const x of [-6.5, 3.6]) { b.add(plain(k, 0.5, 0.16, 0.3), lit[3], x, 6.0, L / 2 + 0.2); shines('hangar', x, 5.8, L / 2 + 0.6, [0, -0.89, 0.45], 24); }
    // sheet-metal walls: ribs, a plinth, windows, gutters with their pipes
    const rib = k.mat('#d3d6d6', 0.6), rib2 = k.mat('#94938c', 0.65), con = k.mat('#a8a399', 0.92), dark = k.C.graphite;
    for (let z = -L / 2 + 0.5; z < L / 2; z += 1) for (const s of [-1, 1]) { b.add(plain(k, 0.07, 2.5, 0.14), rib, s * (W / 2 + 0.02), 1.45, z); b.add(plain(k, 0.07, E - 2.8, 0.14), rib2, s * (W / 2 + 0.02), (E + 2.8) / 2, z); }
    for (let x = -W / 2 + 0.5; x < W / 2; x += 1) for (const s of [-1, 1]) if (s < 0 || x < -4.6 || x > 1.6) { const h = E - 2.8 + (R - E) * (1 - Math.abs(x) / (W / 2)); b.add(plain(k, 0.14, h, 0.07), rib2, x, 2.8 + h / 2, s * (L / 2 + 0.02)); if (s < 0) b.add(plain(k, 0.14, 2.5, 0.07), rib, x, 1.45, -L / 2 - 0.02); }
    b.add(plain(k, W + 0.3, 0.3, L + 0.3), con, 0, 0.1, 0); for (const s of [-1, 1]) { b.add(plain(k, 0.1, 0.12, L), trim, s * (W / 2 + 0.05), 2.72, 0); b.add(plain(k, W, 0.12, 0.1), trim, 0, 2.72, s * (L / 2 + 0.05)); for (const z of [-24.6, -8, 9, 24.6]) b.add(k.cyl(0.07, E - 0.3), trim, s * (W / 2 + 0.16), E / 2, z); }
    for (const z of [-20, -15, -10, 10.5, 15.5, 20.5]) { b.add(plain(k, 0.12, 1.15, 2.7), trim, -W / 2 - 0.03, 4.3, z); b.add(plain(k, 0.1, 0.95, 2.5), k.C.glass, -W / 2 - 0.06, 4.3, z); b.add(pane(k, 2.4, 0.85, z % 2 ? 1 : 4), lit[0], -W / 2 - 0.115, 4.3, z, 0, -Math.PI / 2); b.add(plain(k, 0.1, 0.95, 0.06), trim, -W / 2 - 0.08, 4.3, z); }
    // a second gate in the long wall, half open, and what one sees of the bright hall behind it
    b.add(plain(k, 0.12, 4.7, 6.4), dark, -W / 2 - 0.02, 2.35, 0); b.add(pane(k, 3.0, 4.3, 4), lit[0], -W / 2 - 0.09, 2.2, 1.55, 0, -Math.PI / 2); for (let i = 0; i < 6; i++) b.add(plain(k, 0.12, 4.5, 0.5), k.mat('#c9cdcf', 0.5, 0.2), -W / 2 - 0.16, 2.3, -2.9 + i * 0.52); b.add(plain(k, 0.2, 0.2, 7.4), trim, -W / 2 - 0.16, 4.75, 0); b.add(plain(k, 4.4, 0.14, 7.4), con, -W / 2 - 2.3, 0.05, 0);
    for (const [y, w] of [[0.55, 1.4], [1.0, 1.4], [1.45, 1.4]]) b.add(plain(k, 0.05, 0.05, w), dark, -W / 2 - 0.12, y, 1.9); b.add(plain(k, 0.05, 1.5, 0.05), dark, -W / 2 - 0.12, 0.8, 1.2); b.add(plain(k, 0.05, 1.5, 0.05), dark, -W / 2 - 0.12, 0.8, 2.6);
    // the gable towards the camp: door, windows, grilles, a ladder to the roof and a cable tray
    const G = -L / 2; b.add(plain(k, 1.1, 2.2, 0.1), k.mat('#5b6a72', 0.5), -5.4, 1.25, G - 0.06); b.add(plain(k, 1.6, 0.1, 1.0), trim, -5.4, 2.6, G - 0.5); b.add(plain(k, 0.35, 0.16, 0.2), lit[3], -5.4, 2.5, G - 0.25); shines('hangar', -5.4, 2.4, G - 0.7, [0, -0.95, -0.3], 5, 0.4); shines('hangar', -W / 2 - 1.2, 3.2, 1.6, [-0.8, -0.6, 0], 9, 1.2); for (const z of [-13, 13]) { b.add(plain(k, 0.4, 0.16, 0.5), lit[3], -W / 2 - 0.25, 5.8, z); shines('hangar', -W / 2 - 0.8, 5.6, z, [-0.5, -0.86, 0], 40, 1.5); } b.add(plain(k, 1.8, 0.2, 1.2), con, -5.4, 0.1, G - 0.7);
    for (const x of [-1.6, 1.4, 4.4]) { b.add(plain(k, 2.0, 1.15, 0.1), trim, x, 1.75, G - 0.04); b.add(plain(k, 1.8, 0.95, 0.08), k.C.glass, x, 1.75, G - 0.07); b.add(pane(k, 1.7, 0.85, x < 0 ? 0 : x > 3 ? 3 : 1), lit[0], x, 1.75, G - 0.12, 0, Math.PI); } for (const x of [-3.4, 3.4]) { b.add(plain(k, 1.7, 1.3, 0.1), dark, x, 5.2, G - 0.04); for (let i = 0; i < 6; i++) b.add(plain(k, 1.6, 0.09, 0.12), trim, x, 4.7 + i * 0.2, G - 0.09, 0.5); }
    for (const x of [7.4, 7.9]) b.add(plain(k, 0.06, 7.2, 0.06), k.C.yellow, x, 3.8, G - 0.3); for (let i = 0; i < 22; i++) b.add(plain(k, 0.5, 0.04, 0.04), k.C.yellow, 7.65, 0.45 + i * 0.32, G - 0.3); for (const y of [1.5, 4, 6.6]) b.add(plain(k, 0.06, 0.06, 0.34), k.C.yellow, 7.4, y, G - 0.15);
    b.add(plain(k, W - 1, 0.1, 0.25), k.C.steel, 0, 3.4, G - 0.14); b.add(plain(k, 0.9, 1.5, 0.4), k.C.grey, 6.2, 1.1, G - 0.22); b.add(plain(k, 0.12, 2.0, 0.12), k.C.steel, 6.2, 2.5, G - 0.14);
    // on the roof: fans along the ridge, bright strips, a lightning rod and an aerial
    for (const z of [-18, -6, 6, 18]) { b.add(plain(k, 1.0, 0.6, 1.0), trim, 0, R + 0.15, z); b.add(k.cyl(0.42, 0.4, 0.55, 14), k.C.steel, 0, R + 0.62, z); } for (const s of [-1, 1]) for (const z of [-20, -12, -4, 4, 12, 20]) b.add(plain(k, 2.6, 0.05, 1.1), k.mat('#c9d8dc', 0.2, 0.2), s * 4.6, E + (R - E) * (1 - 4.6 / (W / 2)) + 0.07, z, 0, 0, -s * slope); b.add(k.rod([0, R, G + 0.6], [0, R + 2.6, G + 0.6], 0.03, 0.012, 6), k.C.steel); b.add(k.rod([-6.5, 7.2, G + 1.2], [-6.5, 10, G + 1.2], 0.04, 0.04, 6), k.C.steel); for (const y of [9.1, 9.5, 9.9]) b.add(plain(k, 1.1, 0.03, 0.03), k.C.steel, -6.5, y, G + 1.2);
    casts('hangar', 0, 0, W, L, 7.9);
    b.add(k.cyl(1.2, 5).rotateX(Math.PI / 2), k.C.light, -18, 1.7, 34); for (const z of [32.4, 35.6]) b.add(plain(k, 2.2, 0.7, 0.3), trim, -18, 0.35, z);
  });

  // the visitors' tents: where a satellite picture of 29 April 2025 shows them, four white halls
  put('stand', (b, k) => {
    const cloth = lit[4], seam = k.mat('#d3cec2', 0.85), pole = k.mat('#b9bdbf', 0.45, 0.4), deck = k.mat('#8d7a5f', 0.9), rim = k.mat('#6f6250', 0.9), carpet = k.mat('#5d6a5a', 0.95), clear = k.mat('#8fa5ae', 0.25, 0.1), rope = k.mat('#cfc9ba', 0.9);
    for (const [x, z, L, W, r] of HALLS) {
      const c = Math.cos(r), s = Math.sin(r), add = (g, m, dx, y, dz, rx = 0, rz = 0) => b.add(g.rotateZ(rz).rotateX(rx).rotateY(r), m, x + dx * c + dz * s, y, z - dx * s + dz * c), bar = (p, q, w, m) => { const [ax, ay, az] = p, [bx, by, bz] = q; b.add(k.rod([x + ax * c + az * s, ay, z - ax * s + az * c], [x + bx * c + bz * s, by, z - bx * s + bz * c], w, w, 5), m); };
      const E = 3, R = 5.4, H = W / 2, len = Math.hypot(H + 0.3, (R - E) * (H + 0.3) / H), slope = Math.atan2(R - E, H), n = Math.round(L / 5), bay = L / n;
      for (const q of [-1, 1]) add(plain(k, L + 0.5, 0.05, len), cloth, 0, (E + R) / 2 - 0.06, q * (H + 0.3) / 2, q * slope);
      for (const q of [-1, 1]) { const g = new k.Shape(); g.moveTo(-H, 0); g.lineTo(-H, E); g.lineTo(0, R - 0.02); g.lineTo(H, E); g.lineTo(H, 0); b.add(new k.ExtrudeGeometry(g, { depth: 0.04, bevelEnabled: false }).rotateY(Math.PI / 2 + r), cloth, x + q * L / 2 * c, 0, z - q * L / 2 * s); for (const dz of [-W / 4, W / 4]) { add(plain(k, 0.1, 1.5, W * 0.3), clear, q * (L / 2 + 0.03), 1.75, dz); add(plain(k, 0.13, 1.5, 0.05), seam, q * (L / 2 + 0.03), 1.75, dz); add(plain(k, 0.13, 0.05, W * 0.3), seam, q * (L / 2 + 0.03), 1.75, dz); } }
      add(plain(k, L, E, 0.04), cloth, 0, E / 2, -H); add(plain(k, L + 0.2, 0.14, W + 0.4), rim, 0, 0.04, 0.1); add(plain(k, L - 0.1, 0.04, W - 0.1), deck, 0, 0.11, 0); add(plain(k, 2.6, 0.02, W + 2.6), carpet, 0, 0.13, 1.3); add(plain(k, 2.6, 0.1, 1.6), rim, 0, 0.07, H + 1.1); // open on the side of the pad
      for (let i = 0; i <= n; i++) { const a = -L / 2 + i * bay, e = i === 0 || i === n ? 0.07 : 0; // frames of aluminium, seams in the cloth above them, and ropes to the ground
        for (const q of [-1, 1]) { add(plain(k, 0.12, E, 0.12), pole, a - Math.sign(a) * e, E / 2, q * (H - 0.08)); add(plain(k, 0.12, 0.14, len - 0.35), pole, a - Math.sign(a) * e, (E + R) / 2 - 0.13, q * H / 2, q * slope); add(plain(k, 0.1, 0.02, len), seam, a, (E + R) / 2 - 0.025, q * (H + 0.3) / 2, q * slope); bar([a, E - 0.05, q * (H + 0.2)], [a, 0.05, q * (H + 1.7)], 0.012, rope); add(plain(k, 0.06, 0.3, 0.06), pole, a, 0.1, q * (H + 1.7)); }
        add(plain(k, 0.1, E, 0.07), seam, a - Math.sign(a) * 0.05, E / 2, -H); }
      for (const [y, dz] of [[R - 0.16, 0], [E + 0.05, H - 0.08], [E + 0.05, 0.08 - H]]) add(plain(k, L, 0.1, 0.1), pole, 0, y, dz);
      for (let i = 0; i < n; i++) { const a = -L / 2 + (i + 0.5) * bay, g = new k.Shape(), w = bay / 2; g.moveTo(-w, 0.05); g.lineTo(w, 0.05); for (let t = 0; t <= 10; t++) { const u = 1 - t / 5; g.lineTo(u * w, -0.12 - 0.42 * u ** 4); } add(new k.ExtrudeGeometry(g, { depth: 0.02, bevelEnabled: false }), cloth, a, E, H + 0.12); // the front hangs in shallow arches
        add(plain(k, bay * 0.55, 1.2, 0.09), clear, a, 1.8, -H); for (const u of [-0.17, 0, 0.17]) add(plain(k, 0.05, 1.2, 0.12), seam, a + u * bay, 1.8, -H); add(plain(k, 1.3, 0.07, 0.18), lit[3], a, R - 0.62, 0); for (const u of [-0.5, 0.5]) add(plain(k, 0.02, 0.45, 0.02), pole, a + u, R - 0.39, 0); }
      for (const u of L > 20 ? [-L / 4, L / 4] : [0]) { add(plain(k, 1.1, 0.95, 0.7), k.C.light, u, 0.6, -H - 0.75); add(plain(k, 0.5, 0.4, 0.75), k.C.grey, u, 0.75, -H - 0.3); add(k.cyl(0.33, 0.04, 0.33, 16), k.C.graphite, u, 1.09, -H - 0.75); const [px, pz] = on('stand', x + u * c, z - u * s), y = levelOf('stand'); lights.push({ at: [px, y + 4.6, pz], to: [0, -1, 0], power: L > 20 ? 20 : 15, size: 1.4, colour: '#ffdcae' }); }
      casts('stand', x, z, L, W, 4.4, r); boxes.at(-1).open = true; // one can walk in
    }
  });;

  put('pad', (b, k) => {
    fence('pad', b, k, [[-63, -53], [-47, -53]], 3.6, 2.6); /* open where the crew has its cabin and its tables */ fence('pad', b, k, [[6, -53], [63, -53], [63, 53], [-63, 53], [-63, -53]], 3.6, 2.6);
    const steel = k.mat('#a9aeb0', 0.42, 0.55), con = k.mat('#b5afa3', 0.92), white = k.mat('#f1efe9', 0.35), X = 38, Z = 14;
    // the rail: a lattice of three pipes, leaning a little towards the sea and held by wires
    b.add(plain(k, 9, 0.5, 9), con, X, 0.1, Z); b.add(plain(k, 3.4, 0.7, 3.4), con, X, 0.6, Z);
    const H = 15, lean = 0.085, tip = (y, dx = 0, dz = 0) => [X + dx, 0.9 + y * Math.cos(lean), Z + dz + y * Math.sin(lean)], legs = [[-0.32, 0.25], [0.32, 0.25], [0, -0.3]];
    for (const [dx, dz] of legs) b.add(k.rod(tip(0, dx, dz), tip(H, dx, dz), 0.045, 0.045, 6), steel);
    for (let i = 0; i < 20; i++) for (let j = 0; j < 3; j++) { const p = legs[j], q = legs[(j + 1) % 3], y = i * H / 20; b.add(k.rod(tip(y, ...p), tip(y + H / 20, ...q), 0.018, 0.018, 4), steel); b.add(k.rod(tip(y, ...p), tip(y, ...q), 0.018, 0.018, 4), steel); }
    for (const [dx, dz] of [[-15, -13], [15, -13], [17, 14], [-17, 14]]) { b.add(k.rod(tip(H * 0.86), [X + dx, 0.1, Z + dz], 0.012, 0.012, 4), k.C.dark); b.add(k.rod(tip(H * 0.45), [X + dx * 0.72, 0.1, Z + dz * 0.72], 0.012, 0.012, 4), k.C.dark); b.add(plain(k, 0.9, 0.6, 0.9), con, X + dx, 0.2, Z + dz); }
    // an invented sounding rocket: two stages, four fins
    const rk = (g, m) => b.add(g.scale(1.25, 0.86, 1.25).translate(0, 0, 0.62).rotateX(lean).translate(X, 1.1, Z), m);
    rk(k.lathe([[0, 0.9], [0.17, 0.9], [0.2, 1.1], [0.2, 5.6], [0.15, 5.85], [0.15, 9.2], [0.13, 9.7], [0.08, 10.4], [0, 10.9]], 28), white); rk(k.lathe([[0.203, 5.2], [0.203, 5.45]], 28), k.C.graphite); rk(k.lathe([[0.203, 1.5], [0.203, 1.75]], 28), k.C.graphite); rk(k.lathe([[0.153, 8.9], [0.153, 9.05]], 28), k.mat('#a6e22e', 0.5));
    for (let i = 0; i < 4; i++) for (const [y, s, r] of [[1.1, 0.8, 0.2], [5.9, 0.5, 0.15]]) { const f = new k.Shape(); f.moveTo(0, 0); f.lineTo(0.5 * s, 0.05); f.lineTo(0.5 * s, 0.5 * s); f.lineTo(0, 1.2 * s); const g = new k.ExtrudeGeometry(f, { depth: 0.03, bevelEnabled: false }); g.translate(r - 0.02, y, -0.015); g.rotateY(i * Math.PI / 2 + Math.PI / 4); rk(g, k.C.graphite); }
    // generator behind concrete blocks, cable cabinet, and the row of containers seen from above
    b.add(plain(k, 3.6, 2.1, 1.7), k.C.light, 16, 1.2, 24); for (let i = 0; i < 4; i++) b.add(plain(k, 1.9, 0.8, 0.8), k.mat('#c2a25e', 0.9), 13.4 + i * 1.95, 0.4, 21.6); b.add(plain(k, 0.9, 1.5, 0.5), k.C.grey, 21, 0.75, 23); casts('pad', 16, 24, 3.6, 1.7, 2.25);
    for (const [x, z] of [[-50, -10], [-46.6, -10]]) { b.add(k.cyl(1.4, 2.7), k.mat('#6d6f69', 0.7), x, 1.4, z); casts('pad', x, z, 2.4, 2.4, 2.7); }
    for (const [x, z] of [[10, -4], [58, 40]]) { b.add(k.rod([x, 0, z], [x, 9, z], 0.1, 0.07, 8), k.C.steel); b.add(plain(k, 1.8, 0.5, 0.25), lit[3], x, 9.1, z, 0.3, Math.atan2(X - x, Z - z), 0); { const d = Math.hypot(X - x, Z - z); shines('pad', x, 9, z, [(X - x) / d * 0.75, -0.66, (Z - z) / d * 0.75], 280, 4); } casts('pad', x, z, 0.25, 0.25, 9); }
    casts('pad', X, Z, 0.7, 0.7, 14.5); casts('pad', X, Z, 9, 9, 0.35);
  });

  // --- Long shadows far away. Around the gear they are real (shade.js); beyond that, every building lays its own outline on the level ground around it. ---
  const P = 8, sg = new BufferGeometry(), pos = new Float32Array(boxes.length * P * 3), idx = []; boxes.forEach((_, i) => { for (let j = 2; j < P; j++) idx.push(i * P, i * P + j - 1, i * P + j); }); sg.setAttribute('position', new BufferAttribute(pos, 3)); sg.setIndex(idx);
  const shadeU = { uK: { value: 0 }, uFarM: shared.uFarM, uFarP: shared.uFarP }, shade = new Mesh(sg, new ShaderMaterial({ transparent: true, depthWrite: false, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8, uniforms: shadeU, vertexShader: 'uniform mat4 uFarM; varying float vD; varying vec3 vF; void main(){ vec4 p = modelViewMatrix * vec4(position, 1.0); vD = length(p.xyz); vF = (uFarM * modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * p; }', fragmentShader: 'uniform float uK; uniform vec4 uFarP; varying float vD; varying vec3 vF; void main(){ if (uFarP.x > 0.5 && abs(vF.x - 0.5) < 0.497 && abs(vF.y - 0.5) < 0.497) discard; gl_FragColor = vec4(0.02, 0.025, 0.035, uK * exp(-vD * vD * 1.2e-7)); }' })); shade.frustumCulled = false; shade.renderOrder = 1; site.add(shade);
  // Under cloud, in dust and fog the sun throws no shadow, but less sky reaches the ground right next to a thing. Without this soft dark at its foot everything seems to float.
  const low = boxes.filter((b) => b[6] < 0.3), rg = new BufferGeometry(), rp = new Float32Array(low.length * 12), rl = new Float32Array(low.length * 8), rs = new Float32Array(low.length * 12), ri = []; low.forEach(([x, z, w, d, r, h, , y], i) => {
    const m = Math.min(1.7, 0.28 + 0.3 * h), c = Math.cos(r), s = Math.sin(r); [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([u, v], j) => { const a = u * (w + m), b = v * (d + m), k = i * 4 + j; rp.set([x + a * c + b * s, y + 0.04, z - a * s + b * c], k * 3); rl.set([a, b], k * 2); rs.set([w, d, m], k * 3); }); ri.push(i * 4, i * 4 + 2, i * 4 + 1, i * 4, i * 4 + 3, i * 4 + 2); });
  rg.setAttribute('position', new BufferAttribute(rp, 3)); rg.setAttribute('aAt', new BufferAttribute(rl, 2)); rg.setAttribute('aBox', new BufferAttribute(rs, 3)); rg.setIndex(ri); const rimU = { uK: { value: 0.4 } };
  const rim = new Mesh(rg, new ShaderMaterial({ transparent: true, depthWrite: false, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8, uniforms: rimU, vertexShader: 'attribute vec2 aAt; attribute vec3 aBox; varying vec2 vAt; varying vec3 vBox; varying float vD; void main(){ vAt = aAt; vBox = aBox; vec4 p = modelViewMatrix * vec4(position, 1.0); vD = length(p.xyz); gl_Position = projectionMatrix * p; }', fragmentShader: 'uniform float uK; varying vec2 vAt; varying vec3 vBox; varying float vD; void main(){ vec2 q = abs(vAt) - vBox.xy; float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0), a = 1.0 - clamp(d / vBox.z, 0.0, 1.0); gl_FragColor = vec4(0.02, 0.022, 0.03, uK * a * a * exp(-vD * vD * 1.2e-6)); }' })); rim.frustumCulled = false; rim.renderOrder = 1; site.add(rim);
  let was = [9, 9, 9], lit_ = null; const hulls = [];
  /** dir: towards the sun (or moon); k: how dark. Convex outline of each box and its shadow. */
  /** Returns whether the shadows have moved. */
  function light(dir, k) { const on = k > 0.01 && dir.y > 0.02, turned = on !== lit_; lit_ = on;
    shadeU.uK.value = k; shade.visible = k > 0.01 && dir.y > 0.02; if (!shade.visible || Math.abs(dir.x - was[0]) + Math.abs(dir.y - was[1]) + Math.abs(dir.z - was[2]) < 0.002) return turned; was = [dir.x, dir.y, dir.z];
    const run = Math.min(1 / Math.max(dir.y, 0.05), 9), sx = -dir.x * run, sz = -dir.z * run;
    boxes.forEach(([x, z, w, d, r, h, foot, y], i) => {
      const c = Math.cos(r), s = Math.sin(r), pts = []; for (const [a, b] of [[-w, -d], [w, -d], [w, d], [-w, d]]) for (const t of [foot, h]) pts.push([x + a * c + b * s + sx * t, z - a * s + b * c + sz * t]);
      pts.sort((p, q) => p[0] - q[0] || p[1] - q[1]); const half = (l) => { const o = []; for (const p of l) { while (o.length > 1 && (o.at(-1)[0] - o.at(-2)[0]) * (p[1] - o.at(-2)[1]) - (o.at(-1)[1] - o.at(-2)[1]) * (p[0] - o.at(-2)[0]) <= 0) o.pop(); o.push(p); } o.pop(); return o; }, hull = [...half(pts), ...half([...pts].reverse())];
      hulls[i] = { p: hull, x0: Math.min(...hull.map((q) => q[0])), x1: Math.max(...hull.map((q) => q[0])), z0: Math.min(...hull.map((q) => q[1])), z1: Math.max(...hull.map((q) => q[1])) };
      for (let j = 0; j < P; j++) { const q = hull[Math.min(j, hull.length - 1)]; pos.set([q[0], y + 0.05, q[1]], (i * P + j) * 3); }
    }); sg.attributes.position.needsUpdate = true; return true;
  }
  // people, at each place their own crew; the buildings are in their way, too
  const walls = [...blocks, ...fences, ...boxes.slice(shadows.length).filter((b) => b[6] < 1 && !b.open).map((b) => b.slice(0, 5))], crews = [...new Set([...Object.keys(people), ...Object.keys(walks)])].map((near) => { const c = createPeople([...walkers(walks[near] || [], walls), ...(people[near] || [])], ground, shadeU.uK); site.add(c.group); return c; });
  let far = 1; // how far one sees things and people: less on weak devices
  const all = lights.map((l) => ({ ...l, k: 0, tile: -1 })); // every lamp that lights its surroundings
  return { group: site, covered: (x, z) => [...boxes, ...blocks].some(([a, b, w, d, r]) => { const c = Math.cos(r), s = Math.sin(r), u = x - a, v = z - b; return Math.abs(u * c - v * s) < w + 0.4 && Math.abs(u * s + v * c) < d + 0.4; }), lights: all, avoid(extra) { for (const c of crews) c.avoid(extra, walls); }, light(dir, k, soft = 0, night = 0) { rimU.uK.value = 0.34 + 0.34 * soft; const moved = light(dir, k); for (const c of crews) c.light(dir, all, night); return moved; }, blocks: walls, crews, detail(q) { far = q.far; for (const c of crews) c.some(q.people); }, step(t, dt, eye, seen) {
    const to = Math.atan2(-shared.uBlow.value.y, shared.uBlow.value.x); vanes.forEach((g, i) => { if (g.visible) g.rotation.y = to + 0.16 * veer(t * 0.22 + i * 7.3); }); // the wind veers a little; the cloth does the rest
    const away = (p) => Math.hypot(p.x + site.position.x - eye.x, p.z + site.position.z - eye.z); for (const p of clusters) p.g.visible = away(p) < p.far * far;
    for (const c of crews) { const d = away(c), was = c.group.visible; c.group.visible = d < 260 * far && seen(c.x + site.position.x, c.z + site.position.z, c.reach); if (c.group.visible) c.step(t, was ? dt : 0.05, d > 90); }
   }, move(place) { site.position.set(-place.at[0], -place.level, -place.at[1]); } };
}
