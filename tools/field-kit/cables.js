// Cables between the gear. Each one leaves a real socket and ends at the connector of a device: it
// bends out of the plug, falls to the ground, runs along it, and climbs up again. On a table it goes
// over the back edge, and two things on the same table are joined on the tabletop.
import { CatmullRomCurve3, CylinderGeometry, Group, Matrix4, Mesh, Quaternion, TubeGeometry, Vector3, mergeGeometries } from '/vendor/three/three.min.mjs';
import { mat } from './materials.js';

// Connectors in the item's own frame: [right, up, front, direction it points]. power / data: where the
// device takes its cable (via: points the cable is led along, for example down a stand).
const B = [0, 0, -1], F = [0, 0, 1], R = [1, 0, 0], L = [-1, 0, 0], D = [0, -1, 0], U = [0, 1, 0];
const PORTS = {
  monitor: { power: [0.05, 0.235, -0.045, B] }, laptop: { power: [0.166, 0.01, -0.07, R], data: [-0.166, 0.01, -0.07, L] },
  mixer: { power: [0.09, 0.02, -0.082, B], data: [-0.06, 0.02, -0.082, B] }, link: { power: [-0.065, 0.016, -0.062, B] },
  speaker: { power: [0.05, 1.45, -0.17, B], via: [[0.03, 1.2, -0.05], [0.025, 0.8, -0.03], [0.05, 0.42, -0.09], [0.1, 0.1, -0.2]] },
  dish: { power: [0.525, 0.024, 0.235, R], data: [0.4, 0.024, 0.245, F] }, switch: { power: [0.09, 0.02, -0.072, B], data: [-0.02, 0.02, -0.072, B] },
  router: { power: [0.05, 0.016, -0.062, B], data: [-0.03, 0.016, -0.062, B] }, padcam: { power: [0, 0.16, -0.116, B] }, netdrum: { data: [0.1, 0.055, 0.0, R] },
  light: { power: [0.02, 1.95, -0.02, B], via: [[0.022, 1.7, -0.012], [0.02, 1.25, -0.012], [0.03, 0.95, -0.03], [0.1, 0.55, 0.12], [0.2, 0.24, 0.26]] },
  panel: { power: [0.05, 1.68, -0.03, B], via: [[0.02, 1.4, -0.014], [0.018, 0.95, -0.014], [0.1, 0.5, 0.12], [0.19, 0.2, 0.24]] },
};
const grid = (xs, y, z, d) => xs.map((x) => [x, y, z, d]);
const SOCKETS = {
  drum: [[-0.036, 0.256, 0.107, F], [0.036, 0.184, 0.107, F], [0.036, 0.256, 0.107, F], [-0.036, 0.184, 0.107, F]], strip: grid([0.13, 0.074, 0.018, -0.038, -0.094, -0.15], 0.046, 0, U),
  generator: grid([-0.155, -0.07], 0.24, 0.155, F), station: grid([0.04, 0.12], 0.15, 0.112, F), cabinet: grid([-0.18, 0, 0.18], 0.35, 0.22, F),
};
const TAIL = { drum: [0.115, 0.075, 0, [0.8, -0.6, 0]], strip: [-0.212, 0.022, 0, L] }; // the item's own cable

const v = (x, y, z) => new Vector3(x, y, z);
const world = (i, x, y, z) => v(i.x + x * Math.cos(i.r) + z * Math.sin(i.r), i.y + y, i.z - x * Math.sin(i.r) + z * Math.cos(i.r));
const turn = (i, [x, y, z]) => v(x * Math.cos(i.r) + z * Math.sin(i.r), y, -x * Math.sin(i.r) + z * Math.cos(i.r)).normalize();
const bezier = (a, b, c, d, n) => Array.from({ length: n }, (_, k) => { const t = (k + 1) / n, u = 1 - t; return v(0, 0, 0).addScaledVector(a, u * u * u).addScaledVector(b, 3 * u * u * t).addScaledVector(c, 3 * u * t * t).addScaledVector(d, t * t * t); });

export function createCables(height) {
  const group = new Group(), paint = { feed: mat('#d9601e', 0.6), power: mat('#1c1c1d', 0.7), net: mat('#dfe3e4', 0.6) }, G = 0.011;

  /** From a connector down to the ground, heading for `to`. `k` keeps neighbours a hand's width apart. */
  function down(i, [x, y, z, dir], to, k, via, plug = 0) {
    const e = turn(i, dir), p0 = world(i, x, y, z), start = p0.clone().addScaledVector(e, plug), out = [start], table = i.rest?.type.top ? i.rest : null;
    if (table) {
      const top = table.y + table.type.top[2] + 0.006, c = Math.cos(table.r), s = Math.sin(table.r), local = (q) => { const dx = q.x - table.x, dz = q.z - table.z; return [dx * c - dz * s, dx * s + dz * c]; }, back = -table.type.top[1] / 2;
      const a = start.clone().addScaledVector(e, 0.045); a.y = Math.max(top, start.y - 0.25 * Math.max(0, start.y - top - 0.03)); out.push(a); const [lx] = local(start), [ax, az] = local(a), ex = Math.max(-0.85, Math.min(0.85, lx + (k - 1.5) * 0.02));
      const at = (qx, h, qz) => world({ x: table.x, y: table.y, z: table.z, r: table.r }, qx, h - table.y, qz);
      if (az > back + 0.1) out.push(at((ax + ex) / 2, top, (az + back) / 2 + 0.03)); // across the tabletop
      out.push(at(ex, top, back + 0.02), at(ex, top - 0.012, back - 0.008), at(ex, top - 0.06, back - 0.018), at(ex, table.y + 0.36, back - 0.03));
      const foot = at(ex, table.y, back - 0.04), t = to.clone().sub(foot).setY(0).normalize(); foot.y = height(foot.x, foot.z);
      out.push(foot.clone().addScaledVector(t, 0.012).setY(foot.y + 0.1), foot.clone().addScaledVector(t, 0.09).setY(foot.y + G), foot.clone().addScaledVector(t, 0.2).setY(foot.y + G)); return out;
    }
    let from = start, dirNow = e; if (via) { for (const q of via) out.push(world(i, ...q)); from = out.at(-1); dirNow = from.clone().sub(out.at(-2)).normalize(); }
    const drop = Math.max(0, from.y - height(from.x, from.z)), t = to.clone().sub(from).setY(0).normalize(), reach = 0.07 + drop * 0.42;
    const g = from.clone().addScaledVector(dirNow.clone().setY(0), reach * 0.8).addScaledVector(t, reach * 0.9 + 0.05); g.y = height(g.x, g.z) + G;
    const c1 = from.clone().addScaledVector(dirNow, 0.03 + drop * 0.34), c2 = g.clone().addScaledVector(t, -(0.05 + drop * 0.3)); c2.y = g.y + drop * 0.02; out.push(...bezier(from, c1, c2, g, 7)); return out;
  }
  function route(a, pa, b, pb, k, { viaA, viaB, plugA = 0, plugB = 0 } = {}) {
    const ca = world(a, ...pa), cb = world(b, ...pb);
    if (a.rest?.type.top && a.rest === b.rest) { // same table: stay on it
      const top = a.rest.y + a.rest.type.top[2] + 0.006, ea = turn(a, pa[3]), eb = turn(b, pb[3]), p = ca.clone().addScaledVector(ea, plugA), q = cb.clone().addScaledVector(eb, plugB), p1 = p.clone().addScaledVector(ea, 0.06).setY(top), q1 = q.clone().addScaledVector(eb, 0.06).setY(top), m = p1.clone().add(q1).multiplyScalar(0.5).addScaledVector(ea.clone().add(eb).setY(0), 0.035).setY(top);
      return [p, p1, m, q1, q];
    }
    const s = down(a, pa, cb, k, viaA, plugA), e = down(b, pb, ca, k + 1.3, viaB, plugB).reverse(), p = s.at(-1), q = e[0], dx = q.x - p.x, dz = q.z - p.z, d = Math.hypot(dx, dz), mid = [], n = Math.max(1, Math.round(d / 0.45));
    const bow = Math.min(0.42, d * 0.07) * (Math.sin(k * 2.7 + 1) > 0 ? 1 : -1) * (0.55 + 0.45 * Math.abs(Math.sin(k * 1.9)));
    for (let i = 1; i < n; i++) { const t = i / n, w = bow * Math.sin(Math.PI * t) ** 2 * (1 + 0.35 * Math.sin(t * 9 + k * 2)) + 0.016 * Math.sin(t * d * 4 + k) * Math.sin(Math.PI * t), x = p.x + dx * t - dz / (d || 1) * w, z = p.z + dz * t + dx / (d || 1) * w; mid.push(v(x, height(x, z) + G, z)); }
    return [...s, ...mid, ...e];
  }

  /** Draws every cable for what stands there. cabinet: the site's own socket box, or null. */
  function rebuild(items, cabinet) {
    group.children.forEach((c) => c.geometry.dispose()); group.clear(); const lists = { feed: [], power: [], net: [] }, used = new Map(); let k = 0;
    const tube = (kind, pts, r) => { const clean = pts.filter((p, i) => !i || p.distanceTo(pts[i - 1]) > 0.004), c = new CatmullRomCurve3(clean, false, 'centripetal'), l = c.getLength(); if (l > 0.05 && l < 90) lists[kind].push(new TubeGeometry(c, Math.max(12, Math.min(260, Math.round(l * 22))), r, 7)); };
    const plug = (kind, i, [x, y, z, dir]) => { const e = turn(i, dir), m = new Matrix4().compose(world(i, x, y, z).addScaledVector(e, 0.018), new Quaternion().setFromUnitVectors(v(0, 1, 0), e), v(1, 1, 1)); for (const [r1, r2, h, o] of [[0.0185, 0.017, 0.034, 0], [0.011, 0.006, 0.026, 0.028]]) { const g = new CylinderGeometry(r2, r1, h, 14).translate(0, o, 0); lists[kind].push(g.applyMatrix4(m)); } };
    const free = (hub) => SOCKETS[hub.t].length - (used.get(hub) || 0), take = (hub) => { const n = used.get(hub) || 0; used.set(hub, n + 1); return SOCKETS[hub.t][n % SOCKETS[hub.t].length]; };
    const pick = (i, hubs) => { let best = null, score = 1e9; for (const h of hubs) { if (h === i) continue; const d = Math.hypot(h.x - i.x, h.z - i.z) + (free(h) > 0 ? 0 : 50); if (d < score) { best = h; score = d; } } return best; };
    const join = (kind, i, port, via, hub, r) => { if (!hub) return; const s = take(hub); plug(kind, hub, s); tube(kind, route(hub, s, i, port, k++, { viaB: via, plugA: 0.05 }), r); };

    const sources = items.filter((i) => i.type.supply); if (cabinet) sources.push(cabinet); const drums = items.filter((i) => i.t === 'drum'), strips = items.filter((i) => i.t === 'strip');
    if (sources.length) { const live = [...sources], s0 = sources[0]; for (const d of [...drums].sort((a, b) => Math.hypot(a.x - s0.x, a.z - s0.z) - Math.hypot(b.x - s0.x, b.z - s0.z))) { join('feed', d, TAIL.drum, null, pick(d, live), 0.0072); live.push(d); } }
    for (const s of strips) join('power', s, TAIL.strip, null, pick(s, drums.length ? drums : sources), 0.0055);
    const hubs = drums.length || strips.length ? [...drums, ...strips] : sources;
    for (const i of items) if (i.type.watts && PORTS[i.t]?.power) join('power', i, PORTS[i.t].power, PORTS[i.t].via, pick(i, hubs), 0.0044);
    const hub = items.find((i) => i.t === 'switch') || items.find((i) => i.t === 'router') || items.find((i) => i.t === 'laptop'); let n = 0;
    if (hub) for (const i of items) if (i !== hub && ['dish', 'router', 'laptop', 'mixer', 'netdrum'].includes(i.t) && PORTS[i.t].data) { const p = PORTS[hub.t].data, q = [p[0] - 0.023 * n++, p[1], p[2], p[3]]; tube('net', route(hub, q, i, PORTS[i.t].data, k++), 0.0036); }
    for (const [kind, l] of Object.entries(lists)) if (l.length) { const m = new Mesh(mergeGeometries(l), paint[kind]); m.castShadow = m.receiveShadow = true; group.add(m); l.forEach((g) => g.dispose()); }
  }
  return { group, rebuild };
}
