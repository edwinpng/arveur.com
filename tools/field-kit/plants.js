// What grows at the site. Surveys of Oman's central desert call it sparse: most of the plain is bare, and plants keep to shallow channels and hollows. Low
// succulent shrubs of the genus Zygophyllum are the most common on gravel, with tufts of a desert grass (Stipagrostis) between them and a few dry twigs.
// (Ghazanfar 2004, Turkish Journal of Botany 28; Taylor et al. 2025 on the central coast.) Numbers and sizes here are our estimate. Drawn in code,
// each kind once in full for nearby and once in few shapes for far away. All of it bends in the wind: gusts run over the plain and
// reach one plant after the other. Each plant also knows whether a building's long shadow lies on it (see site.js).
import { BufferAttribute, BufferGeometry, Color, DoubleSide, InstancedMesh, MeshStandardMaterial } from '/vendor/three/three.min.mjs';
import { hazy } from './materials.js';

function random(seed) { return () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }; }
const rgb = (h) => new Color(h).toArray();

/** Collects thin ribbons and leaves. Every point has a colour, a normal that points up and outwards (soft light, no hard facets), and how far it gives way. */
class Plant {
  constructor(high) { this.pos = []; this.nor = []; this.col = []; this.sway = []; this.high = high; }
  point([x, y, z], c, soft, phase) { const q = Math.hypot(x, z) || 1, up = 0.75, n = Math.hypot(x / q * 0.66, up, z / q * 0.66); this.pos.push(x, y, z); this.nor.push(x / q * 0.66 / n, up / n, z / q * 0.66 / n); this.col.push(...c); this.sway.push(soft * Math.min(1.4, y / this.high), phase); }
  tri(a, b, c, ...more) { for (const [p, k] of [a, b, c]) this.point(p, k, ...more); }
  /** A ribbon through points, as wide as `w` at its foot, running to a tip. turn: which way its flat side looks. */
  ribbon(pts, w, turn, from, to, soft, phase) {
    const c = Math.cos(turn), s = Math.sin(turn), at = (i, side) => { const k = i / (pts.length - 1), v = w * (1 - k * k) * 0.5 * side, [x, y, z] = pts[i]; return [[x + c * v, y, z + s * v], from.map((f, j) => f + (to[j] - f) * k)]; };
    for (let i = 1; i < pts.length; i++) { const a = at(i - 1, -1), b = at(i - 1, 1), e = at(i, -1), f = at(i, 1); this.tri(a, b, f, soft, phase); if (i < pts.length - 1) this.tri(a, f, e, soft, phase); }
  }
  leaf([x, y, z], l, turn, tilt, c, soft, phase) { const a = Math.cos(turn), b = Math.sin(turn), h = Math.sin(tilt) * l, r = Math.cos(tilt) * l, w = l * 0.3; this.tri([[x, y, z], c], [[x + a * r * 0.55 - b * w, y + h * 0.5, z + b * r * 0.55 + a * w], c], [[x + a * r, y + h, z + b * r], c], soft, phase); this.tri([[x, y, z], c], [[x + a * r, y + h, z + b * r], c], [[x + a * r * 0.55 + b * w, y + h * 0.5, z + b * r * 0.55 - a * w], c], soft, phase); }
  shape() { const g = new BufferGeometry(); for (const [n, a, k] of [['position', this.pos, 3], ['normal', this.nor, 3], ['color', this.col, 3], ['aSway', this.sway, 2]]) g.setAttribute(n, new BufferAttribute(new Float32Array(a), k)); return g; }
}
/** A tuft of grass: blades that rise steeply and hang over, green at the foot, straw at the tips, with a few stalks above them. */
function tuft(blades, parts, wide, seed) {
  const r = random(seed), p = new Plant(0.7), foot = rgb('#6f7343'), fresh = rgb('#9a9a5c'), dry = rgb('#cbb47c');
  for (let i = 0; i < blades; i++) {
    const a = r() * 6.283, out = r() ** 0.7, h = (0.72 - 0.34 * out) * (0.7 + 0.5 * r()), reach = (0.10 + 0.46 * out) * (0.7 + 0.5 * r()), x0 = Math.cos(a) * 0.10 * out, z0 = Math.sin(a) * 0.10 * out, b = a + (r() - 0.5) * 0.9, hang = 0.25 + 0.5 * out, pts = [];
    for (let j = 0; j <= parts; j++) { const k = j / parts; pts.push([x0 + Math.cos(b) * reach * k ** 1.5, h * (k - hang * k * k * 0.5) / (1 - hang * 0.25), z0 + Math.sin(b) * reach * k ** 1.5]); } p.ribbon(pts, wide * (0.7 + 0.6 * r()), r() * 3.14, foot, r() < 0.55 ? dry : fresh, 1, r());
  }
  for (let i = 0; i < blades / 14; i++) { const a = r() * 6.283, h = 0.75 + 0.22 * r(), t = 0.10 + 0.14 * r(), c = Math.cos(a), s = Math.sin(a); p.ribbon([[0, 0, 0], [c * t * 0.3, h * 0.55, s * t * 0.3], [c * t, h, s * t]], wide * 0.8, r() * 3, foot, dry, 1, r()); p.leaf([c * t * 0.82, h * 0.86, s * t * 0.82], wide * 7, a, 1.35, dry, 1, r()); }
  return p.shape();
}
/** A succulent shrub: a low, dense cushion of short stems with small fat leaves, dull green, some of them reddish from the drought. */
function cushion(stems, leaves, big, seed) {
  const r = random(seed), p = new Plant(0.5), wood = rgb('#7a6750'), bark = rgb('#9a8a6a'), greens = ['#7f8a5a', '#8d9566', '#727d52', '#9a9a6c', '#a5835f'].map(rgb), ends = [];
  for (let i = 0; i < stems; i++) { const a = i * 2.4 + r(), up = 0.25 + 1.15 * r(), l = 0.34 + 0.10 * r(), e = [Math.cos(a) * Math.cos(up) * l, Math.sin(up) * l * 0.85, Math.sin(a) * Math.cos(up) * l]; p.ribbon([[0, 0, 0], e.map((v, j) => v * 0.5 + (j === 1 ? 0.03 : 0)), e], 0.016, r() * 3, wood, bark, 0.4, r()); ends.push(e); }
  for (let i = 0; i < leaves; i++) { const e = ends[Math.floor(r() * ends.length)], k = 0.45 + 0.6 * r() ** 0.6, at = e.map((v) => v * k + (r() - 0.5) * big * 1.6); at[1] = Math.max(0.015, at[1]); p.leaf(at, big * (0.7 + 0.6 * r()), r() * 6.283, 0.2 + 1.1 * r(), greens[Math.floor(r() ** 1.3 * 5)], 0.45, r()); }
  return p.shape();
}
/** What is left of a shrub after a dry year: bare twigs, each forking twice. */
function twigs(stems, forks, seed) {
  const r = random(seed), p = new Plant(0.6), wood = rgb('#7d6a55'), pale = rgb('#a8927a');
  const grow = (at, a, up, l, w, left) => { const to = [at[0] + Math.cos(a) * Math.cos(up) * l, Math.max(0.01, at[1] + Math.sin(up) * l), at[2] + Math.sin(a) * Math.cos(up) * l]; p.ribbon([at, at.map((v, j) => (v + to[j]) / 2 + (r() - 0.5) * 0.03), to], w, a + 1.57, wood, pale, 0.35, r()); if (left) for (let i = 0; i < forks; i++) { const k = 0.45 + 0.5 * r(); grow(at.map((v, j) => v + (to[j] - v) * k), a + (r() - 0.5) * 1.9, up + (r() - 0.35) * 0.8, l * (0.5 + 0.25 * r()), w * 0.6, left - 1); } };
  for (let i = 0; i < stems; i++) grow([0, 0, 0], i * 2.4 + r(), 0.5 + 0.7 * r(), 0.28 + 0.2 * r(), 0.02, 2); return p.shape();
}

const bending = (s) => {
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aSway; uniform float uWind, uFlutter; uniform vec2 uBlow; uniform sampler2D uNoise; float pN(vec2 p){ return textureLod(uNoise, p / 32.0, 0.0).g; }')
    .replace('#include <begin_vertex>', `#include <begin_vertex>
      { mat3 im = mat3(instanceMatrix); vec3 foot = instanceMatrix[3].xyz, s2 = max(vec3(dot(im[0], im[0]), dot(im[1], im[1]), dot(im[2], im[2])), 1e-6); float high = position.y * sqrt(s2.y);
        float gust = pN(foot.xz * 0.2 - uBlow * uFlutter * 0.2 + aSway.y * 0.25), own = pN(vec2(aSway.y * 23.0 + foot.x, uFlutter * 0.62 + foot.z)) * 2.0 - 1.0, shake = pN(vec2(aSway.y * 41.0 - foot.z, uFlutter * 1.7 + foot.x)) * 2.0 - 1.0;
        float lean = min(0.95, uWind * (0.25 + 3.4 * gust * gust) + (0.05 + 0.5 * uWind) * shake * 0.6), aside = (0.06 + 0.45 * uWind) * own; vec2 d = (uBlow * lean + vec2(-uBlow.y, uBlow.x) * aside) * aSway.x * high;
        transformed += transpose(im) * vec3(d.x, -0.55 * dot(d, d) / max(high, 0.04), d.y) / s2; }`);
  // the same light on both sides of a blade: thin leaves let it through
  s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;');
};

/** Instanced meshes with how many there are, from where to where they grow and how large they get. */
export function createPlants() {
  const m = hazy(new MeshStandardMaterial({ color: '#fff', roughness: 0.95, vertexColors: true, side: DoubleSide }), bending, 'plants');
  return [
    [cushion(13, 170, 0.045, 23), 26, 11, 46, 0.55, 0.75], [tuft(40, 3, 0.011, 11), 15, 11, 46, 0.35, 0.35], [twigs(6, 2, 31), 6, 11, 46, 0.45, 0.4],
    [cushion(3, 30, 0.11, 24), 70, 46, 240, 0.6, 0.8], [tuft(11, 2, 0.034, 12), 40, 46, 240, 0.4, 0.4], [twigs(3, 1, 32), 12, 46, 240, 0.5, 0.4],
  ].map(([shape, n, min, max, small, more], i) => { const mesh = new InstancedMesh(shape, m, n); mesh.castShadow = i < 3; mesh.receiveShadow = true; mesh.frustumCulled = false; return { mesh, n, min, max, size: (v) => small + more * v ** 1.6, wide: 0.5 }; });
}
