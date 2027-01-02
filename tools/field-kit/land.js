// The real place: heights, shoreline, roads and buildings of the Etlaq spaceport and 11 km around it.
// Everything is in metres east (x) and south (z) of ORIGIN, heights are above the sea.
// Sources: heights from the Copernicus 30 m model (heights.js holds them on a 60 m grid), the coast road and the
// shoreline from OpenStreetMap, tracks, pad and buildings measured in Sentinel-2 pictures of November and
// December 2026 (10 m per point, so edges are good to about 5 m), their look and use from published photos.
import { HEIGHTS } from './heights.js';

export const ORIGIN = { lat: 18.7862, lon: 56.8220 };
const EAST = 105392, SOUTH = 110650; // metres per degree here
export const coordinates = ([x, z]) => [ORIGIN.lat - z / SOUTH, ORIGIN.lon + x / EAST];

const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), lerp = (a, b, t) => a + (b - a) * t, smoothstep = (v, a, b) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
function noise(x, y) { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v); return lerp(lerp(hash(i, j), hash(i + 1, j), a), lerp(hash(i, j + 1), hash(i + 1, j + 1), a), b); }
export const fbm = (x, y, n = 4) => { let s = 0, a = 0.5; for (let i = 0; i < n; i++) { s += a * noise(x, y); x = x * 2.03 + 17; y = y * 2.03 + 9; a *= 0.5; } return s; };

// --- The height model -----------------------------------------------------------------------------------
const N = 368, STEP = 60;
const packed = new Uint8Array(await new Response(new Blob([Uint8Array.from(atob(HEIGHTS), (c) => c.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
const grid = new Float32Array(N * N);
{ const n = N * N, v = new Int32Array(n); for (let i = 0; i < n; i++) { const z = packed[i] | packed[n + i] << 8, d = z & 1 ? -(z + 1) / 2 : z / 2; v[i] = d + (i % N ? v[i - 1] : i ? v[i - N] : 0); grid[i] = v[i] / 10; } }
const cubic = (a, b, c, d, t) => b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
/** Height of the model at this point, smooth between its points. */
export function model(x, z) {
  const u = clamp(x / STEP + (N - 1) / 2, 1, N - 2.001), v = clamp(z / STEP + (N - 1) / 2, 1, N - 2.001), i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, r = (q) => { const k = q * N + i; return cubic(grid[k - 1], grid[k], grid[k + 1], grid[k + 2], a); };
  return cubic(r(j - 1), r(j), r(j + 1), r(j + 2), b);
}

// --- Shoreline: metres south as a cubic of metres east; within 40 m of the real one for 3 km around the site ---------
export const COAST = [2495.61, -0.691230, 2.42818e-5, -7.48466e-10];
/** Distance from the water in metres; negative is out at sea. */
export function inland(x, z) {
  const q = clamp(x, -9000, 14000), [a, b, c, d] = COAST, y = a + b * q + c * q * q + d * q * q * q + (b + 2 * c * q) * (x - q), slope = b + 2 * c * q + 3 * d * q * q;
  return (y - z) / Math.hypot(1, slope) + 2.5 * Math.sin(x * 0.021) + 1.2 * Math.sin(x * 0.067);
}

// --- What people have built ---------------------------------------------------------------------------------
/** Levelled ground: middle, half its size across and along, its turn (0 = along runs due south), how much it is raised. */
export const AREAS = {
  camp: { at: [5, 10], half: [78, 42], turn: 0.39, raise: 0.1 },
  hangar: { at: [52, 360], half: [26, 38], turn: 0.38, raise: 0.25 },
  pad: { at: [425, 1240], half: [66, 56], turn: 0.30, raise: 0.7 },
  stand: { at: [-553, -390], half: [52, 54], turn: 0.17, raise: 0.4 },
};
/** A point of such an area on the map: metres across (to the east) and along (to the south). */
export function on(area, p, q) { const { at, turn } = AREAS[area], c = Math.cos(turn), s = Math.sin(turn); return [at[0] + p * c + q * s, at[1] - p * s + q * c]; }
/** kind: asphalt or track; width in metres. The A11 is OpenStreetMap's line. */
export const ROADS = [
  { kind: 'asphalt', width: 9, p: [[8590, -4821], [8340, -4704], [4731, -3423], [3934, -3131], [3576, -2976], [3217, -2805], [2920, -2650], [2553, -2443], [2068, -2159], [1952, -2101], [1803, -2045], [1339, -1911], [1017, -1792], [777, -1685], [531, -1558], [-65, -1239], [-186, -1182], [-331, -1132], [-510, -1091], [-2320, -689], [-2482, -644], [-2645, -583], [-2832, -490], [-2975, -401], [-3670, 55], [-3989, 266], [-4252, 473], [-4511, 747], [-5542, 1939], [-5711, 2072], [-6623, 2618], [-7128, 2801], [-7586, 2994], [-8352, 3515], [-8896, 3978]] },
  { kind: 'track', width: 7, p: [[-240, -1160], [-190, -1010], [-110, -880], [-60, -755], [-20, -630], [-4, -500], [-8, -340], [2, -200], [30, -90], [92, -44], [104, 12]] },
  { kind: 'track', width: 7, p: [[104, 12], [102, 48], [150, 160], [178, 220], [212, 305], [482, 985], [506, 1050], [530, 1110], [548, 1172], [500, 1206]] },
  { kind: 'track', width: 7, p: [[-58, 84], [-28, 170], [4, 250], [34, 314], [73, 368], [86, 430], [106, 482], [302, 985], [345, 1060], [372, 1120], [394, 1192]] },
  { kind: 'track', width: 6, p: [[-58, 84], [-2, 60], [102, 14]] },
  { kind: 'track', width: 6, p: [[73, 352], [112, 324], [208, 296]] },
  { kind: 'track', width: 5, p: [[-512, -434], [-470, -530], [-330, -680], [-200, -800], [-118, -872]] },
];
for (const r of ROADS) r.box = [Math.min(...r.p.map((p) => p[0])) - 40, Math.min(...r.p.map((p) => p[1])) - 40, Math.max(...r.p.map((p) => p[0])) + 40, Math.max(...r.p.map((p) => p[1])) + 40];
/** Distance to the middle of the nearest road, up to 40 m. */
function roadAt(x, z) {
  let best = 40, kind = null;
  for (const r of ROADS) { if (x < r.box[0] || z < r.box[1] || x > r.box[2] || z > r.box[3]) continue;
    for (let i = 1; i < r.p.length; i++) { const [ax, az] = r.p[i - 1], dx = r.p[i][0] - ax, dz = r.p[i][1] - az, t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1), d = Math.hypot(x - ax - dx * t, z - az - dz * t) - r.width / 2; if (d < best) { best = d; kind = r.kind; } } }
  return [best, kind];
}
const levels = Object.fromEntries(Object.entries(AREAS).map(([k, a]) => [k, model(...a.at) + a.raise]));
export const levelOf = (area) => levels[area];

/** Height of the ground: the model, a beach, the small shapes the model is too coarse for, and level ground where people built. */
export function ground(x, z) {
  const d = inland(x, z); if (d < 0) return Math.max(d * 0.05, -9);
  const beach = 3 * smoothstep(d, -14, 62) - 0.28, m = model(x, z); let h = lerp(beach, Math.max(m, 1.6), smoothstep(d, 45, 220));
  const steep = Math.hypot(model(x + 45, z) - model(x - 45, z), model(x, z + 45) - model(x, z - 45)) / 90; let wild = smoothstep(d, 35, 200) * (0.55 + 9 * Math.min(steep, 0.3)), lift = 0;
  const [road, kind] = roadAt(x, z); if (kind) { const k = smoothstep(road, 0, kind === 'asphalt' ? 14 : 5); wild *= k; if (kind === 'asphalt') lift = 0.9 * (1 - smoothstep(road, 1, 7)); }
  // low mounds of sand around shrubs, shallow gullies, and swells the size of a football field
  if (wild > 0.01) h += wild * ((fbm(x * 0.013 + 3, z * 0.013 + 8, 3) - 0.45) * 2.6 + (fbm(x * 0.055, z * 0.055, 3) - 0.44) * 1.25 + 1.0 * Math.max(0, noise(x * 0.12 + 7, z * 0.12) - 0.66) - 0.8 * (1 - smoothstep(Math.abs(fbm(x * 0.0075 + z * 0.003 + 5, z * 0.0028 - x * 0.001 + 3, 3) - 0.44), 0.004, 0.03)));
  h += lift;
  for (const [k, a] of Object.entries(AREAS)) { const c = Math.cos(a.turn), s = Math.sin(a.turn), dx = x - a.at[0], dz = z - a.at[1], out = Math.max(Math.abs(dx * c - dz * s) - a.half[0], Math.abs(dx * s + dz * c) - a.half[1]); if (out < 16) h = lerp(levels[k], h, smoothstep(out, 0, 6 + a.raise * 8)); }
  return h;
}

// --- Places where the gear can stand, and what lies around them -----------------------------------------------------
export const RAIL = on('pad', 38, 14); // the launch rail
const at = (p, more) => ({ at: p, pad: [RAIL[0] - p[0], RAIL[1] - p[1]], ...more });
/** The layout of the gear is drawn with x to the right and -z ahead; ahead is 100 degrees round from the axes of the map. */
export const AIM = 100 * Math.PI / 180;
export const aim = (x, z, by = 0) => [x * Math.cos(AIM + by) - z * Math.sin(AIM + by), x * Math.sin(AIM + by) + z * Math.cos(AIM + by)];
export const PLACES = {
  base: at([-12, 300], { name: 'Base' }), // open ground between hangar and camp
  // west of the pad and its track, looking east: from here the launch rail stands beside the sunrise from winter to summer (bearing 65 to 115 degrees)
  site: at([RAIL[0] - 113, RAIL[1] - 62], { name: 'Launch site', look: -42 * Math.PI / 180 }),
  view: at([-538, -350], { name: 'Viewing area' }), // in front of the visitors' tents, on the side of the pad
  coast: at([966, 1806], { name: 'Coast' }),
};
for (const p of Object.values(PLACES)) { p.level = ground(...p.at); p.look ??= 0; }
/** 'Metres ahead of the first camera, metres to its right' as [x, z] from the middle of a place. `look` turns a place's first view from south-east. */
export const before = (place, d, s) => aim(-7.2 + d * 0.636 + s * 0.771, 8.6 - d * 0.771 + s * 0.636, PLACES[place].look);
