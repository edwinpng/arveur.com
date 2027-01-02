// The place around the gear: sky, sun, moon, stars, terrain, sea, buildings, dust and fog.
// x points east, z points south, and the gear stands around the origin on level ground.
// Geography: heights, roads, buildings and places are real, see land.js; the ground takes its colour from
// Sentinel-2 pictures. What those are too coarse for (stones, wheel tracks, ripples) is made here.
import {
  AdditiveBlending, BackSide, CanvasTexture, BufferAttribute, BufferGeometry, Color, ConeGeometry, LineSegments, CylinderGeometry, DirectionalLight, DoubleSide, Fog, Group, LinearMipmapLinearFilter,
  HemisphereLight, IcosahedronGeometry, InstancedMesh, MathUtils, Mesh, MeshStandardMaterial, Object3D, PlaneGeometry, PMREMGenerator, Points, Float32BufferAttribute, Matrix3, Matrix4,
  HalfFloatType, Scene, ShaderMaterial, SphereGeometry, Vector3, WebGLRenderTarget,
} from '/vendor/three/three.min.mjs';
import { HAZE, hazy, makeGrain, makeNoise, mat, NOISE, shadersOf, shared } from './materials.js';
import { createCamel } from './camel.js';
import { structure } from './models.js';
import { createPlants } from './plants.js';
import { windows } from './life.js';
import { aim, AIM, AREAS, before, COAST, fbm, ground as groundAt, inland, model, PLACES, ROADS } from './land.js';
import { createSite } from './site.js';
import { conditions, moonAt, siderealAt, starDirection, sunAt } from './climate.js';
import { STARS } from '/vendor/d3-celestial/stars.js';

const { lerp, clamp, smoothstep, degToRad } = MathUtils;

// --- Repeatable numbers -------------------------------------------------------------------------------
const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
function random(seed) { return () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }; }

// --- Places ----------------------------------------------------------------------------------------------
// The camera looks south-east from the start, towards the pad and the sea behind it. The layout below
// was drawn facing north-east; `aim` turns a point or a direction from the drawing onto the map.
export { aim, AIM };
export { PLACES };
const LEVEL = [18.5, 34]; // the gear stands on level ground this far out, and the real ground takes over there
function heightAt(place, x, z) {
  const p = PLACES[place], r = Math.hypot(x, z); if (r < LEVEL[0]) return 0;
  return (groundAt(p.at[0] + x, p.at[1] + z) - p.level) * smoothstep(r, ...LEVEL);
}

// --- The ground from above ---------------------------------------------------------------------------------
// Two pictures of 875 points: 7.4 km around the spaceport and 22.2 km. They hold 1.5 times the reflected light.
// Contains modified Copernicus Sentinel data 2026.
const picture = async (src) => { const im = new Image(); im.src = src; try { await im.decode(); } catch { im.width = im.height = 1; const c = document.createElement('canvas'); c.width = c.height = 4; const x = c.getContext('2d'); x.fillStyle = '#e0c8ae'; x.fillRect(0, 0, 4, 4); return c; } return im; };
export const FROM_ABOVE = { near: await picture('/tools/field-kit/ground-near.webp'), far: await picture('/tools/field-kit/ground-far.webp'), corner: [-3701.7, -3699.4], size: 7400 };

// --- Colours of the sky by height of the sun ------------------------------------------------------------------
// [sun elevation, zenith, horizon, glow around the sun, glow strength, sunlight, its strength, light from the sky, exposure]
const SKY = [
  [-18, '#04070f', '#0b1220', '#000000', 0, '#8fa8d8', 0.42, 0.20, 1.75],
  [-9, '#091229', '#1d2947', '#4a3a55', 0.35, '#8fa8d8', 0.36, 0.30, 1.6],
  [-4, '#1a2f58', '#7d6260', '#d9705a', 0.85, '#8f94b8', 0.35, 0.55, 1.4],
  [0, '#2c5088', '#c99a7e', '#ff8a48', 1.15, '#ff9555', 1.7, 0.85, 1.42],
  [5, '#3a70b2', '#ecbf92', '#ffa860', 0.85, '#ffae68', 4.4, 1.0, 1.38],
  [14, '#2f74bf', '#dccfb4', '#ffd3a0', 0.4, '#ffca90', 4.8, 1.0, 1.16],
  [35, '#1f68bf', '#b9d3e0', '#fff0d8', 0.18, '#fff0dc', 4.1, 1.05, 0.88],
  [80, '#165cb4', '#aecde2', '#ffffff', 0.1, '#fff6ea', 4.1, 1.05, 0.82],
];
const c1 = new Color(), c2 = new Color();
function skyAt(el) {
  let i = 0; while (i < SKY.length - 2 && el > SKY[i + 1][0]) i++;
  const a = SKY[i], b = SKY[i + 1], t = clamp((el - a[0]) / (b[0] - a[0]), 0, 1);
  return a.map((v, k) => (typeof v === 'string' ? c1.set(v).clone().lerp(c2.set(b[k]), t) : lerp(v, b[k], t)));
}
/** Zenith and horizon as CSS colours, for the strip at the bottom of the page. */
export const skyHex = (el) => { const [, zen, hor, glow, k] = skyAt(el); return [`#${zen.getHexString()}`, `#${hor.lerp(glow, Math.min(0.45, k * 0.4)).getHexString()}`]; };
// how much each weather hides: fog density, share of dust or grey in the sky, sun left, clouds
const AIR = {
  clear: { fog: 0.00014, veil: 0.05, tint: '#d9c4a2', sun: 1, cloud: 0.2, dust: 0.05, soft: 0.02 },
  haze: { fog: 0.00042, veil: 0.5, tint: '#d3b48a', sun: 0.8, cloud: 0.12, dust: 0.12, soft: 0.25 },
  wind: { fog: 0.0008, veil: 0.4, tint: '#cfa978', sun: 0.85, cloud: 0.2, dust: 0.65, soft: 0.2 },
  dust: { fog: 0.0105, veil: 0.96, tint: '#c18f56', sun: 0.13, cloud: 0, dust: 1, soft: 0.9 },
  fog: { fog: 0.0165, veil: 0.96, tint: '#d3d9da', sun: 0.12, cloud: 0, dust: 0, soft: 0.95 },
  cloud: { fog: 0.0005, veil: 0.72, tint: '#a9b2b8', sun: 0.2, cloud: 0.95, dust: 0, soft: 0.8 },
  rain: { fog: 0.0021, veil: 0.86, tint: '#87929a', sun: 0.06, cloud: 0.98, dust: 0, soft: 0.96, rain: 1 },
};

export async function createWorld(scene, renderer, step, camera) {
  await step('sky');
  await makeNoise(renderer, camera); await makeGrain(renderer, camera);
  scene.fog = new Fog('#fff', 1, 2); // switches the haze in materials.js on; its own values are unused

  // --- Sky ---
  const skyU = { ...shared, uStars: { value: 0 }, uCloud: { value: 0.2 }, uDisc: { value: 1 }, uLit: { value: new Color() }, uMoon: { value: new Vector3(0, -1, 0) }, uMoonK: { value: 0 }, uGal: { value: new Matrix3() }, uGal2: { value: new Matrix3() }, uTwo: { value: 0 } };
  const skyMat = new ShaderMaterial({
    side: BackSide, depthWrite: false, uniforms: skyU,
    vertexShader: 'varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.0); gl_Position = p.xyww; }',
    fragmentShader: `${HAZE}
      varying vec3 vD; uniform vec3 uZen, uLit, uMoon; uniform float uStars, uCloud, uDisc, uTime, uMoonK; uniform mat3 uGal, uGal2; uniform float uTwo; ${NOISE}
      float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float fb(vec2 p){ return 0.97 * gf(p); }
      // the Milky Way, brightest towards its centre
      vec3 milky(vec3 g, vec3 d, float k) {
        if (abs(g.z) > 0.46 || k < 0.01) return vec3(0.0);
        float lat = asin(g.z), lon = atan(g.y, g.x), core = exp(-lon * lon / 0.55), wide = 0.10 + 0.09 * core;
        float band = exp(-pow(lat / wide, 2.0)), rift = smoothstep(0.35, 0.75, fb(vec2(lon * 9.0, lat * 22.0) + 3.0)) * exp(-pow((lat - 0.015) / 0.07, 2.0)) * smoothstep(1.9, 0.4, abs(lon));
        float grain = fb(vec2(lon * 16.0, lat * 26.0)), cloud = 0.3 + 2.2 * grain * grain * grain + 0.25 * fb(vec2(lon * 40.0, lat * 60.0));
        vec2 cell = vec2(lon * cos(lat), lat) * 260.0, ci = floor(cell); float fine = smoothstep(0.42, 0.0, length(fract(cell) - 0.25 - 0.5 * vec2(h21(ci + 3.0), h21(ci + 9.0)))) * step(0.86, h21(ci)) * pow(h21(ci + 5.0), 3.0);
        return k * band * ((1.0 - 0.8 * rift) * fine * (0.35 + 0.8 * core) * 0.55 + uStars * 0.62 * cloud * (0.35 + 1.5 * core) * (1.0 - 0.85 * rift) * mix(vec3(0.050, 0.054, 0.070), vec3(0.074, 0.062, 0.056), core));
      }
      void main(){
        vec3 d = normalize(vD); float y = max(d.y, 0.0);
        vec3 col = mix(hazeAt(d), uZen, 1.0 - exp(-y * 5.2));
        float s = max(dot(d, uSun), 0.0);
        col += uGlow * uGlowK * (0.32 * pow(s, 10.0) + 0.5 * pow(s, 90.0)) * exp(-y * 1.5);
        if (uStars > 0.01 && d.y > 0.0) {
          float air = exp(-0.20 / (d.y + 0.03)), veil = 0.45 + 0.55 * smoothstep(0.30, 0.62, gf(d.xz / (d.y + 0.3) * 0.9 + uTime * 0.006)); // thick air low down, and thin haze that drifts across
          col += uStars * air * veil * (milky(uGal * d, d, 1.0 - uTwo) + milky(uGal2 * d, d, uTwo));
          // the faint glow of the air itself, and the light of the port behind the hills
          col += uStars * (vec3(0.0065, 0.0110, 0.0080) * exp(-pow((d.y - 0.17) / 0.13, 2.0)) * (0.6 + 0.8 * gf(d.xz * 1.6 + uTime * 0.004)) + vec3(0.0070, 0.0095, 0.0170) * (1.0 - d.y) * 0.45 + vec3(0.060, 0.038, 0.019) * exp(-y * 11.0) * pow(max(dot(normalize(d.xz), vec2(0.42, -0.907)), 0.0), 6.0));
        }
        { // the moon as a ball lit by the sun, drawn a little larger than life
          float m = dot(d, uMoon); const float R = 0.0085; vec3 q = (d - uMoon * m) / R; float r2 = dot(q, q);
          if (m > 0.0 && r2 < 1.0) { vec3 nn = q - uMoon * sqrt(1.0 - r2); float lit = smoothstep(-0.04, 0.12, dot(nn, uSun)); float sea = 0.72 + 0.4 * fb(q.xy * 2.6 + q.zz * 1.7 + 4.0), dark = smoothstep(0.0, 0.15, uStars), edge = uMoonK * smoothstep(1.0, 0.86, r2) * smoothstep(-0.02, 0.03, d.y); vec3 mc = vec3(1.0, 0.96, 0.88) * 2.1 * lit * sea;
            col = mix(col, mc + 0.02, edge * dark) + mc * edge * 0.22 * (1.0 - dark); } // by day only its lit part shows
          col += uMoonK * uStars * vec3(0.25, 0.32, 0.5) * 0.3 * pow(max(m, 0.0), 260.0);
        }
        if (d.y > 0.015 && uCloud > 0.01) {
          vec2 p = d.xz / (d.y + 0.12) * vec2(0.55, 0.9) + uTime * 0.0016;
          float c = fb(p * 1.7 + fb(p * 0.8)), k = smoothstep(0.78 - uCloud * 0.62, 1.0 - uCloud * 0.42, c);
          float under = fb(p * 1.7 + uSun.xz * 0.35);
          vec3 cc = mix(hazeAt(d) * 0.72, uLit, clamp(0.35 + (c - under) * 1.8 + 0.3 * pow(s, 4.0), 0.0, 1.0));
          col = mix(col, cc, k * smoothstep(0.015, 0.16, d.y) * (0.72 + 0.2 * uCloud));
        }
        col += uDisc * uGlow * 70.0 * smoothstep(0.99985, 0.99995, dot(d, uSun)) * step(-0.01, d.y);
        float fixed1 = d.y > -0.03 && (dot(d, uMoon) > cos(0.0085 * 1.35) || dot(d, uSun) > cos(0.0173 * 1.3)) ? 0.0 : 1.0; // moon and sun move across the sky: see "moving" in materials.js. Without this the moon left a trail and looked like an asteroid
        gl_FragColor = vec4(col * (1.0 + (h21(gl_FragCoord.xy) - 0.5) * 0.03), fixed1); // the picture format has few steps between two brightnesses: this hides them
      }`,
  });
  const dome = new Mesh(new SphereGeometry(1, 48, 32), skyMat); dome.frustumCulled = false; dome.renderOrder = 10; /* after everything solid: most of it is then hidden and costs nothing */ scene.add(dome);

  // The real stars. Their positions never change; the whole sphere turns with the hour and the date.
  const N0 = STARS.length / 4, sg = new BufferGeometry(), sp = new Float32Array(N0 * 3), sc = new Float32Array(N0 * 4), RAD = Math.PI / 180;
  for (let i = 0; i < N0; i++) {
    const [ra, de, mag, bv] = STARS.slice(i * 4, i * 4 + 4), a = ra / 50 * RAD, d = de / 50 * RAD, warm = clamp((bv / 10 + 0.1) / 1.7, 0, 1); sp.set([Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d)], i * 3);
    sc.set([lerp(0.72, 1.12, warm), lerp(0.85, 0.86, warm), lerp(1.18, 0.62, warm), Math.pow(10, -0.4 * (mag / 10 - 1))], i * 4);
  }
  sg.setAttribute('position', new Float32BufferAttribute(sp, 3)); sg.setAttribute('aC', new Float32BufferAttribute(sc, 4));
  // Turning at the speed of the running day, the sky would look like a painted ball. So there are two sets of the same stars: each
  // stands almost still, and while one fades out, the other fades in where the stars are by then (see setStars).
  const starU = { ...shared, uK: { value: 0 }, uPx: { value: 1 }, uGain: { value: 1 } }, starSet = () => { const w = { value: 1 }, m = new Points(sg, new ShaderMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms: { ...starU, uPart: w },
    vertexShader: `attribute vec4 aC; uniform float uK, uPx, uPart, uTime, uGain; varying vec3 vC; ${NOISE}
      void main(){ vec3 d = mat3(modelMatrix) * position; float up = max(d.y, 0.0), b = sqrt(aC.a), h = fract(dot(position, vec3(127.1, 311.7, 74.7)) * 43.7);
        float air = exp(-0.20 / (up + 0.03)), veil = 0.35 + 0.65 * smoothstep(0.30, 0.62, texture2D(uNoise, (d.xz / (up + 0.3) * 0.9 + uTime * 0.006) / 32.0).r);
        float shake = 1.0 + (0.10 + 0.55 * pow(1.0 - up, 4.0)) * sin(uTime * (5.0 + 9.0 * h) + h * 60.0) * sin(uTime * (2.3 + 3.0 * h) + h * 31.0);
        gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * d, 1.0); gl_Position.z = gl_Position.w * 0.999999; gl_PointSize = uPx * (1.9 + 3.6 * min(b, 1.8));
        vC = (mix(vec3(dot(aC.rgb, vec3(0.34))), aC.rgb, 0.75) * vec3(1.0, 0.75 + 0.25 * air, 0.5 + 0.5 * air) * uK * uPart * air * veil * shake * (0.05 + 1.75 * pow(aC.a, 0.56))) * uGain; }`,
    fragmentShader: 'varying vec3 vC; void main(){ float r = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(vC * (exp(-r * r * 6.0) + 0.09 * max(1.0 - r, 0.0)) * step(r, 1.0), 1.0); }' }));
    m.frustumCulled = false; m.renderOrder = -5; m.matrixAutoUpdate = false; scene.add(m); return { m, w }; }, starSets = [starSet(), starSet()];
  const unit = (ra, de) => new Vector3(Math.cos(de * RAD) * Math.cos(ra * RAD), Math.cos(de * RAD) * Math.sin(ra * RAD), Math.sin(de * RAD));
  const gz = unit(192.859, 27.128), gx = unit(266.405, -28.936), gy = gz.clone().cross(gx), turnSky = new Matrix4(), galaxy = new Vector3();
  const SPELL = 0.4, SLOW = 0.12; // hours that one set lasts, and how much of the real turning it shows
  function setStars(date, hour) {
    starSets.forEach(({ m, w }, n) => {
      const u = (((hour / SPELL + n / 2) % 1) + 1) % 1, at = hour - (u - 0.5) * SPELL * (1 - SLOW); w.value = Math.sin(Math.PI * u) ** 2;
      const t = siderealAt(date, at), X = starDirection(0, 0, t), Y = starDirection(90, 0, t), Z = starDirection(0, 90, t);
      turnSky.set(X[0], Y[0], Z[0], 0, X[1], Y[1], Z[1], 0, X[2], Y[2], Z[2], 0, 0, 0, 0, 1); m.matrix.copy(turnSky); m.matrixWorldNeedsUpdate = true;
      const r = [gx, gy, gz].map((v) => galaxy.copy(v).applyMatrix4(turnSky).toArray()); (n ? skyU.uGal2 : skyU.uGal).value.set(...r[0], ...r[1], ...r[2]); if (n) skyU.uTwo.value = w.value;
    });
  }

  // --- Light ---
  const sun = new DirectionalLight('#fff', 4); sun.castShadow = true;
  const R = 26; Object.assign(sun.shadow.camera, { left: -R, right: R, top: R, bottom: -R, near: 1, far: 190 });
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.025; sun.shadow.radius = 2.2;
  const hemi = new HemisphereLight('#fff', '#b08c5c', 0.4); scene.add(sun, sun.target, hemi);
  const pm = new PMREMGenerator(renderer), envScene = new Scene(); envScene.add(new Mesh(dome.geometry, skyMat));
  // the sky's reflection needs ground below the horizon, or shiny things look lit from underneath
  const envGround = new Mesh(new CylinderGeometry(0.9, 0.9, 0.02, 32), new MeshStandardMaterial()); envGround.material = hazy(new MeshStandardMaterial({ color: '#000', emissive: '#a88a5c' })); envGround.position.y = -0.2; envScene.add(envGround);
  let env = 0, baking = null; const envs = [0, 1].map(() => { pm._setSize(64); return pm._allocateTarget(); }); { const t = new WebGLRenderTarget(4, 4, { type: HalfFloatType }); renderer.setRenderTarget(t); const ready = shadersOf(renderer, envScene, camera); renderer.setRenderTarget(null); await ready; t.dispose(); }

  // --- Ground ---
  await step('ground');
  /** The slopes of the height model as a picture, 11 km around: far away the shape of the ground is finer than its mesh. Red: to the east, green: to the south. */
  function slopes() {
    const S = 512, c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d'), d = x.createImageData(S, S), at = (i) => (i + 0.5) / S * 22000 - 11000;
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const a = at(i), b = at(j), wet = inland(a, b) < 60, q = (j * S + i) * 4, e = (v) => 127.5 + 127.5 * clamp(wet ? 0 : Math.sign(v) * Math.sqrt(Math.abs(v) / 0.5), -1, 1); d.data[q] = e((model(a + 22, b) - model(a - 22, b)) / 44); d.data[q + 1] = e((model(a, b + 22) - model(a, b - 22)) / 44); d.data[q + 3] = 255; }
    x.putImageData(d, 0, 0); return c;
  }
  const above = (im) => { const t = new CanvasTexture(im); t.flipY = false; t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = LinearMipmapLinearFilter; return t; };
  const groundU = { uFine: { value: 1 }, tLand: { value: above(FROM_ABOVE.near) }, tWide: { value: above(FROM_ABOVE.far) }, tMark: { value: null }, tSlope: { value: above(slopes()) }, uHere: { value: new Vector3(0, 0, 460) } };
  /** What people leave on the ground around a place: red asphalt, green gravel and tracks, blue single wheel marks. 0.6 m per point. */
  function marks(p) {
    const S = 1536, half = groundU.uHere.value.z, k = S / 2 / half, c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d'), g = random(Math.round(p.at[0] + 5000)); x.fillStyle = '#000'; x.fillRect(0, 0, S, S); x.setTransform(k, 0, 0, k, S / 2 - p.at[0] * k, S / 2 - p.at[1] * k); x.globalCompositeOperation = 'lighter'; x.lineCap = x.lineJoin = 'round';
    const line = (pts, w, style, dx = 0) => { x.strokeStyle = style; x.lineWidth = w; x.beginPath(); pts.forEach(([a, b], i) => { const q = pts[Math.min(i + 1, pts.length - 1)], o = pts[Math.max(i - 1, 0)], n = Math.hypot(q[0] - o[0], q[1] - o[1]) || 1, u = a - (q[1] - o[1]) / n * dx, v = b + (q[0] - o[0]) / n * dx; if (i) x.lineTo(u, v); else x.moveTo(u, v); }); x.stroke(); };
    for (const r of ROADS) if (r.kind === 'asphalt') { line(r.p, r.width + 7, 'rgb(0,90,0)'); line(r.p, r.width, 'rgb(255,0,0)'); } else { line(r.p, r.width + 2.5, 'rgb(0,60,0)'); line(r.p, r.width, 'rgb(0,110,0)'); for (const d of [-2.3, -0.7, 0.8, 2.3]) line(r.p, 0.5, 'rgb(0,0,150)', d); }
    for (const [name, a] of Object.entries(AREAS)) { x.save(); x.translate(...a.at); x.rotate(-a.turn); for (const e of [4, 1.5, 0]) { x.fillStyle = `rgb(0,${name === 'camp' ? 40 : 84},0)`; x.fillRect(-a.half[0] - e, -a.half[1] - e, 2 * a.half[0] + 2 * e, 2 * a.half[1] + 2 * e); } x.restore(); }
    // wheel marks: wide curves over the plain, more of them where people work
    const lane = (a, b, dir, n, bend, w) => { const pts = []; for (let i = 0; i < n; i++) { pts.push([a, b]); a += Math.cos(dir) * 9; b += Math.sin(dir) * 9; dir += bend + (g() - 0.5) * 0.05; } for (const d of [-0.8, 0.8]) line(pts, 0.42, `rgb(0,0,${w})`, d); };
    for (let i = 0; i < 46; i++) { const a = p.at[0] + (g() - 0.5) * 760, b = p.at[1] + (g() - 0.5) * 760; if (inland(a, b) > 90) lane(a, b, g() * 6.28, 20 + g() * 50, (g() - 0.5) * 0.05, 60 + g() * 90); }
    for (const a of Object.values(AREAS)) if (Math.hypot(a.at[0] - p.at[0], a.at[1] - p.at[1]) < 460) for (let i = 0; i < 30; i++) lane(a.at[0] + (g() - 0.5) * a.half[0] * 3.4, a.at[1] + (g() - 0.5) * a.half[1] * 3.4, g() * 6.28, 6 + g() * 14, (g() - 0.5) * 0.3, 50 + g() * 90);
    for (let i = 0; i < 7; i++) lane(p.at[0] + (g() - 0.5) * 70, p.at[1] + (g() - 0.5) * 70, 1.1 + (g() - 0.5) * 1.6, 12 + g() * 14, (g() - 0.5) * 0.16, 90 + g() * 70);
    const t = above(c); t.anisotropy = 4; return t;
  }
  const groundMat = hazy(new MeshStandardMaterial({ color: '#fff', roughness: 0.97, vertexColors: true }), (s) => {
    Object.assign(s.uniforms, groundU);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <fog_vertex>', '#include <fog_vertex>\nvW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vW; uniform float uWet, uTime; uniform float uFine; uniform sampler2D tLand, tWide, tMark, tSlope, uGrain; vec4 grainA, grainB; const mat2 TURN = mat2(0.829, 0.559, -0.559, 0.829); uniform vec3 uHere; float puddle = 0.0, sandy, away; vec2 mp; vec4 mark = vec4(0.0); vec2 markAt;
      ${NOISE}
      float gh(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      // The grain is one picture of a few metres. So that nobody sees it repeat, the ground is split into irregular
      // patches, each with its own piece of it, moved and turned at random; where two meet, one fades into the other.
      vec4 piece(vec2 p, vec2 dx, vec2 dy, float i){ float a = gh(vec2(i, 3.7)) * 6.2832, c = cos(a), s = sin(a); mat2 R = mat2(c, s, -s, c); vec4 t = textureGrad(uGrain, R * p + vec2(gh(vec2(i, 11.3)), gh(vec2(i, 27.9))), R * dx, R * dy); t.rg = (t.rg - 0.5) * R + 0.5; return t; }
      vec4 grain(vec2 p, float k){ vec2 dx = dFdx(p) * 0.62, dy = dFdy(p) * 0.62; float n = 9.0 * (0.6 * gn(p * 0.83 + k) + 0.4 * gn(TURN * p * 0.37 + k)), i = floor(n), f = smoothstep(0.25, 0.75, n - i); // (0.62: a little sharper than usual)
        if (f <= 0.0) return piece(p, dx, dy, i + k); if (f >= 1.0) return piece(p, dx, dy, i + 1.0 + k); return mix(piece(p, dx, dy, i + k), piece(p, dx, dy, i + 1.0 + k), f); }
      // wind ripples, only in patches of loose sand, broken and uneven (even waves look like a raked garden)
      float ripple(vec2 p){ return gn(vec2(p.x * 0.93 + p.y * 0.37 + 0.5 * gf(p * 0.8), p.y * 0.93 - p.x * 0.37) * vec2(1.7, 7.5)); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        away = length(vFogDir); mp = vW.xz + uHere.xy; 
        vec3 sat, soft; { vec2 a = (mp + vec2(3701.7, 3699.4)) / 7400.0, b = (mp + vec2(11101.7, 11099.4)) / 22200.0, ax = dFdx(a), ay = dFdy(a); float e = smoothstep(3300.0, 3600.0, max(abs(mp.x), abs(mp.y))); // two pictures, but only one of them is read almost everywhere
          if (e < 1.0) { sat = textureGrad(tLand, a, ax, ay).rgb; soft = textureLod(tLand, a, 5.0).rgb; } if (e > 0.0) { vec3 c = textureGrad(tWide, b, ax / 3.0, ay / 3.0).rgb, d = textureLod(tWide, b, 4.0).rgb; if (e < 1.0) { sat = mix(sat, c, e); soft = mix(soft, d, e); } else { sat = c; soft = d; } } }
        sat *= clamp(1.0 + 2.2 * dot(sat - soft, vec3(0.33)) / max(dot(soft, vec3(0.33)), 0.1), 0.4, 1.5); // brings out gullies and tracks that the bright sand drowns
        sat = pow(sat, vec3(2.2));
        const vec3 SAND = vec3(0.76, 0.585, 0.43); sat = mix(SAND * 1.12, sat, smoothstep(0.95, 1.2, sat.r / sat.b)); // where the picture shows water, the beach goes on below it
        { float l = dot(sat, vec3(0.30, 0.55, 0.15)); sat = mix(SAND * l / 0.614, sat, 0.45); sat *= clamp(1.0 + 0.8 * (l - 0.614) / 0.614, 0.5, 1.6); } // mostly its brightness: the colours are faint and carry the marks of compression
        sat *= vec3(0.90, 0.86, 0.79) / (1.0 + 0.55 * max(dot(sat, vec3(0.33)) - 0.60, 0.0) * 2.2);
        float big = gf(vW.xz * 0.045), mid = 0.5 + 0.7 * (gf(vW.xz * 0.6 + 5.0) + gf(TURN * vW.xz * 0.43 + 9.0) - 1.0); grainA = grain(vW.xz / 2.4, 0.0); grainB = uFine > 0.5 ? grain(TURN * vW.xz / 8.7, 40.0) : vec4(0.5); sandy = smoothstep(0.42, 0.60, gf(vW.xz * 0.13 + 4.0) * 0.7 + 0.3 * mid);
        diffuseColor.rgb *= sat * (0.90 + 0.20 * big) * mix(1.0, 0.86 + 0.28 * mid, 1.0 - smoothstep(60.0, 500.0, away));
        diffuseColor.rgb *= mix(vec3(1.0), mix(vec3(0.80, 0.79, 0.79), vec3(1.05, 1.04, 1.01), sandy), 1.0 - 0.75 * smoothstep(40.0, 400.0, away)); // dark stony ground, light loose sand
        // low shrubs and loose stones, from where single ones are no longer drawn
        { float far = smoothstep(70.0, 160.0, away) * (1.0 - smoothstep(700.0, 1500.0, away)); if (far > 0.0) { vec2 q = mp * 0.17, c = floor(q); float r = gh(c), here = step(0.90 - 0.26 * gf(mp * 0.011), r), f = length(fwidth(q)); vec2 o = fract(q) - 0.28 - 0.44 * vec2(gh(c + 3.7), gh(c + 9.1)); float R = 0.03 + 0.07 * fract(r * 37.0); o += 0.05 * (vec2(gf(mp * 1.3), gf(mp * 1.3 + 7.0)) - 0.5);
          diffuseColor.rgb = mix(diffuseColor.rgb, fract(r * 91.0) < 0.6 ? vec3(0.16, 0.15, 0.085) : vec3(0.34, 0.25, 0.17), far * here * clamp(R / max(f * 0.7, R), 0.0, 1.0) * (1.0 - smoothstep(R, R + max(f, 0.03), length(o))) * 0.7); } }
        markAt = vW.xz / (2.0 * uHere.z) + 0.5; if (max(abs(vW.x), abs(vW.z)) < uHere.z - 2.0) { mark = texture2D(tMark, markAt); } if (mark.r + mark.g + mark.b > 0.006) { float rag = 0.65 + 0.7 * gf(vW.xz * 0.8);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.44, 0.385, 0.30) * (0.80 + 0.40 * gf(vW.xz * 1.7)), clamp(mark.g * 1.7 * rag, 0.0, 0.72)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.115, 0.11, 0.108) + 0.05 * gf(vW.xz * 0.3), clamp(mark.r * 1.4, 0.0, 1.0) * (0.98 - 0.3 * smoothstep(0.55, 0.75, gf(vW.xz * 0.12)))); diffuseColor.rgb *= 1.0 - 0.52 * mark.b * rag; }
        if (uWet > 0.0) { puddle = uWet * smoothstep(0.60, 0.70, gf(vW.xz * 0.23 + 2.0) * 0.72 + 0.3 * gf(vW.xz * 0.9) + 0.08 * uWet) * (1.0 - smoothstep(120.0, 400.0, away)); diffuseColor.rgb *= mix(1.0, 0.50, uWet) * mix(1.0, 0.55, puddle); }
diffuseColor.rgb *= max(0.35, 1.0 + (1.0 - puddle) * ((grainA.b - 0.5) * mix(1.7, 0.95, sandy) + (grainB.a - 0.5) * mix(0.85, 0.5, sandy)));`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(mix(roughnessFactor, 0.62, uWet), 0.06, puddle);')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        if (puddle > 0.01) { vec2 p = vW.xz * 7.0, c = floor(p); float r = gh(c), t = fract(uTime * 1.4 + r * 7.0), q = length(fract(p) - 0.25 - 0.5 * vec2(gh(c + 3.0), gh(c + 8.0))); float w = sin((q - t * 0.55) * 42.0) * exp(-abs(q - t * 0.55) * 16.0) * (1.0 - t); normal = normalize(normal + puddle * 0.30 * w * (mat3(viewMatrix) * vec3(1.0, 0.0, 0.6))); }
        { float nk = (1.0 - puddle) * (1.0 - smoothstep(30.0, 90.0, away)); if (nk > 0.0) { vec2 p = vW.xz, g = (grainA.rg - 0.5) * 2.4 * mix(0.75, 0.45, sandy);
          float w = sandy * smoothstep(0.55, 0.78, gf(p * 0.19 + 11.0)) * (1.0 - smoothstep(14.0, 40.0, away)); if (w > 0.01) { const float e = 0.016; float h0 = ripple(p); g += w * 0.0065 / e * vec2(ripple(p + vec2(e, 0.0)) - h0, ripple(p + vec2(0.0, e)) - h0); }
          const float m = 0.4; vec2 q = vec2(m / (2.0 * uHere.z), 0.0); if (away < 45.0 && textureLod(tMark, markAt, 3.0).b > 0.004) g -= 0.16 * vec2(texture2D(tMark, markAt + q.xy).b - texture2D(tMark, markAt - q.xy).b, texture2D(tMark, markAt + q.yx).b - texture2D(tMark, markAt - q.yx).b) / m;
          normal = normalize(normal - nk * (mat3(viewMatrix) * vec3(g.x, 0.0, g.y))); }
          float fk = smoothstep(120.0, 420.0, away); if (fk > 0.0) { vec2 q = texture2D(tSlope, mp / 22000.0 + 0.5).rg * 2.0 - 1.0; q = sign(q) * q * q * 0.5; vec3 n = normalize(mat3(viewMatrix) * vec3(-q.x * 2.2, 1.0, -q.y * 2.2)); normal = normalize(mix(normal, n, fk)); }
          float mk = smoothstep(20.0, 80.0, away) * (1.0 - smoothstep(500.0, 1400.0, away)); if (mk > 0.0) { vec2 p = vW.xz * 0.16; float h0 = gf(p); normal = normalize(normal - mk * 1.15 * (mat3(viewMatrix) * vec3(gf(p + vec2(0.05, 0.0)) - h0, 0.0, gf(p + vec2(0.0, 0.05)) - h0))); } }`);
  }, 'ground');
  const RINGS = 125, SEG = 200, count = 1 + RINGS * SEG, gg = new BufferGeometry();
  const idx = [];
  const radius = (r) => 2.5 * Math.pow(1.0735, r) + r * 0.55;
  for (let r = 0; r < RINGS; r++) for (let s = 0; s < SEG; s++) {
    const a = 1 + r * SEG + s, b = 1 + r * SEG + (s + 1) % SEG;
    if (!r) idx.push(0, b, a); else { const c = a - SEG, d = b - SEG; idx.push(c, d, a, d, b, a); }
  }
  gg.setAttribute('position', new BufferAttribute(new Float32Array(count * 3), 3)); gg.setAttribute('color', new BufferAttribute(new Float32Array(count * 3), 3)); gg.setIndex(idx); gg.setAttribute('normal', new BufferAttribute(new Float32Array(count * 3), 3));
  const rings = Array.from({ length: RINGS }, (_, r) => radius(r));
  /** Height of the ground as it is drawn: in the triangle that lies at this point. heightAt() is the exact height, which large triangles far out cut short. */
  function surface(x, z) {
    const P = gg.attributes.position.array, q = Math.hypot(x, z), a = (Math.atan2(z, x) / (Math.PI * 2) + 1) % 1 * SEG, s = Math.floor(a) % SEG, n = (s + 1) % SEG; let lo = 0, hi = RINGS - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (rings[m] < q) lo = m + 1; else hi = m; }
    const at = (r, i) => (r < 0 ? 0 : 1 + r * SEG + i) * 3; for (const r of [lo, Math.min(lo + 1, RINGS - 1)]) for (const [i, j, k] of r ? [[at(r - 1, s), at(r - 1, n), at(r, s)], [at(r - 1, n), at(r, n), at(r, s)]] : [[0, at(0, s), at(0, n)]]) {
      const bx = P[j] - P[i], bz = P[j + 2] - P[i + 2], cx = P[k] - P[i], cz = P[k + 2] - P[i + 2], px = x - P[i], pz = z - P[i + 2], D = bx * cz - cx * bz, u = (px * cz - cx * pz) / D, v = (bx * pz - px * bz) / D;
      if (u >= -1e-4 && v >= -1e-4 && u + v <= 1.0001) return P[i + 1] + u * (P[j + 1] - P[i + 1]) + v * (P[k + 1] - P[i + 1]); }
    return heightAt(place, x, z);
  }
  const ground = new Mesh(gg, groundMat); ground.receiveShadow = true; ground.frustumCulled = false; scene.add(ground);

  // --- Sea ---
  // Swell runs to the shore, wind waves cross it. What is too fine for a distant point becomes roughness there:
  // that is what draws the broad glitter under a low sun, and keeps the water from flickering.
  const seaU = { uAt: { value: new Vector3() } };
  const seaMat = hazy(new MeshStandardMaterial({ color: '#0f4657', roughness: 0.1, metalness: 0, transparent: true }), (s) => {
    Object.assign(s.uniforms, seaU, { uLit: skyU.uLit, uCloud: skyU.uCloud });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <fog_vertex>', '#include <fog_vertex>\nvW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vW; uniform float uTime, uWind, uCloud; uniform vec3 uAt, uZen, uLit; ${NOISE}
      vec3 offshore(vec2 p){ p += uAt.xy; float x = clamp(p.x, -9000.0, 14000.0), k = ${COAST[1]} + 2.0 * ${COAST[2]} * x + 3.0 * ${COAST[3]} * x * x; // distance from the shore line, and the way to the open sea
        float y = ${COAST[0]} + x * (${COAST[1]} + x * (${COAST[2]} + x * ${COAST[3]})) + k * (p.x - x), n = 1.0 / sqrt(1.0 + k * k); return vec3(-(y - p.y) * n - 2.5 * sin(p.x * 0.021) - 1.2 * sin(p.x * 0.067), vec2(-k, 1.0) * n); }
      vec2 slope; float lost, crest;
      void wave(vec2 p, vec2 d, float len, float steep, float foot, float shift){ float k = 6.2832 / len, f = 1.0 - smoothstep(0.10, 0.42, foot / len), a = dot(p, d) * k - sqrt(9.81 * k) * uTime + shift, c = cos(a), v = steep * f; slope += d * v * c * (1.0 + 0.35 * sin(a)); lost += steep * steep * 0.5 * (1.0 - f * f); crest += v * sin(a); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 sh = offshore(vW.xz); float off = sh.x, far = length(vFogDir), foot = length(fwidth(vW.xz)); vec2 in_ = -sh.yz, along = vec2(in_.y, -in_.x), p = vW.xz; float gust = 0.55 + 0.9 * gf(p * 0.012 + uTime * 0.012), bend = (gf(p * 0.021) - 0.5) * 9.0, W = (0.35 + 1.5 * uWind) * gust; slope = vec2(0.0); lost = 0.0; crest = 0.0;
        wave(p, in_, 23.0, 0.050, foot, bend); wave(p, normalize(in_ + along * 0.35), 13.0, 0.055, foot, bend * 1.4); wave(p, normalize(in_ - along * 0.55), 7.1, 0.060 * W, foot, bend * 0.8 + 1.0); wave(p, normalize(in_ + along * 0.95), 4.3, 0.066 * W, foot, 2.0); wave(p, normalize(in_ - along * 1.4), 2.6, 0.070 * W, foot, bend); wave(p, normalize(in_ + along * 0.15), 1.55, 0.070 * W, foot, 4.0); wave(p, normalize(in_ - along * 0.3), 0.92, 0.065 * W, foot, 1.3);
        { float f = 1.0 - smoothstep(0.03, 0.14, foot); if (f > 0.0) { vec2 q = p * 2.6 + in_ * uTime * -1.1, r = p * 4.7 + along * uTime * 0.9; float e = 0.06, h = gn(q) + 0.6 * gn(r); slope += f * W * 0.055 / e * 0.35 * vec2(gn(q + vec2(e, 0.0)) + 0.6 * gn(r + vec2(e, 0.0)) - h, gn(q + vec2(0.0, e)) + 0.6 * gn(r + vec2(0.0, e)) - h); } lost += 0.0016 * W; }
        slope *= mix(0.35, 1.0, smoothstep(0.0, 14.0, off));
        float swash = off - 2.2 - 1.7 * sin(uTime * 0.62 + bend) - 1.6 * gf(p * 0.16), lace = 1.0 - smoothstep(0.015, 0.10, abs(gf(p * 0.9 + in_ * sin(uTime * 0.62 + bend) * 0.35) - 0.5)), froth = smoothstep(0.42, 0.62, gf(p * 2.1 - in_ * uTime * 0.25));
        float roll = off * 0.42 + uTime * 0.85 + bend * 0.8, br = pow(0.5 + 0.5 * sin(roll), 14.0) * smoothstep(30.0, 15.0, off) * smoothstep(2.0, 6.0, off) * smoothstep(0.36, 0.60, gf(p * 0.055 + 7.0 + floor(roll / 6.2832) * 0.37)); // breakers: only some of the crests, and not along their whole length
        float foam = clamp(exp(-abs(swash) * 1.7) * (0.55 + 0.6 * froth) + 0.65 * lace * smoothstep(9.0, 1.0, swash) * smoothstep(-0.3, 0.5, swash) + br * (0.45 + 0.75 * froth) + 0.35 * lace * br, 0.0, 1.0);
        foam = max(foam, smoothstep(0.60, 0.74, gf(p * 0.19 - in_ * uTime * 0.12) + 0.6 * crest) * smoothstep(0.24, 0.75, uWind) * froth * smoothstep(12.0, 40.0, off)); foam *= 1.0 - smoothstep(300.0, 1800.0, far);
        vec3 water = mix(vec3(0.115, 0.36, 0.34), mix(vec3(0.035, 0.175, 0.21), vec3(0.016, 0.085, 0.13), smoothstep(40.0, 500.0, off)), smoothstep(0.0, 48.0, off)); water *= 0.85 + 0.45 * clamp(0.5 + crest * 2.2, 0.0, 1.0); // light comes through the crests
        diffuseColor.rgb = mix(water, vec3(0.86, 0.89, 0.88), foam); diffuseColor.a = max(smoothstep(-0.25, 5.5, swash) * 0.5 + 0.5 * smoothstep(3.0, 16.0, off), foam * smoothstep(-0.6, 0.0, swash)) * smoothstep(-0.6, 0.15, swash);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(clamp(sqrt(0.0060 + 1.7 * lost), 0.07, 0.42), 0.9, foam);')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(mat3(viewMatrix) * vec3(-slope.x, 1.0, -slope.y));').replace('#include <aomap_fragment>', 'reflectedLight.directSpecular *= 0.4;')
      // The mirror image comes straight from the colours of the sky: the small picture that the gear uses is renewed in steps, and on this much water every step would show.
      .replace('#include <lights_fragment_maps>', `{ vec3 R = reflect(vFogDir / far, normalize(vec3(-slope.x, 1.0, -slope.y))); float y = abs(R.y) + 0.22 * roughnessFactor, s = max(dot(R, uSun), 0.0);
        vec3 c = mix(hazeAt(R), uZen, 1.0 - exp(-y * 5.2)) + uGlow * uGlowK * 0.32 * pow(s, 9.0) * exp(-y * 1.5); c = mix(c, mix(uHor * 0.72, uLit, 0.42), 0.6 * smoothstep(0.4, 0.95, uCloud));
        radiance += 0.52 * c; irradiance += PI * 0.52 * mix(uHor, uZen, 0.62); }`);
  }, 'sea');
  // rings that grow with the distance: one huge plane would make the waves jump, because its points lie too far apart to be placed exactly
  const seaGeo = (() => { const N = 92, S = 96, p = [0, 0, 0], n = [0, 1, 0], ix = []; for (let r = 0; r < N; r++) for (let s = 0; s < S; s++) { const q = 3 * 1.1025 ** r, a = s / S * Math.PI * 2; p.push(Math.cos(a) * q, 0, Math.sin(a) * q); n.push(0, 1, 0); const A = 1 + r * S + s, B = 1 + r * S + (s + 1) % S; if (r) ix.push(A - S, B - S, A, B - S, B, A); else ix.push(0, B, A); } const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute(p, 3)); g.setAttribute('normal', new Float32BufferAttribute(n, 3)); g.setIndex(ix); return g; })();
  const sea = new Mesh(seaGeo, seaMat); sea.receiveShadow = false; sea.frustumCulled = false; scene.add(sea);

  // --- Stones and bushes, drawn as one object each ---
  const o = new Object3D(), rnd = random(77);
  const stone = (detail) => { const rockGeo = new IcosahedronGeometry(1, detail), rp = rockGeo.attributes.position; for (let i = 0; i < rp.count; i++) { const k = 0.78 + 0.4 * hash(Math.round(rp.getX(i) * 9) + 2, Math.round(rp.getY(i) * 9 + rp.getZ(i) * 5)); rp.setXYZ(i, rp.getX(i) * k, rp.getY(i) * k * 0.62, rp.getZ(i) * k); } rockGeo.computeVertexNormals(); return rockGeo; };
  const rockMat = hazy(new MeshStandardMaterial({ color: '#fff', roughness: 0.95, flatShading: true }), null, 'stones'), pebbles = new InstancedMesh(stone(0), rockMat, 2200), rocks = new InstancedMesh(stone(1), rockMat, 420); for (const m of [pebbles, rocks]) { m.castShadow = m.receiveShadow = true; m.frustumCulled = false; scene.add(m); } pebbles.castShadow = false;
  const plants = createPlants(); for (const p of plants) scene.add(p.mesh); for (const m of [pebbles, rocks, ...plants.map((p) => p.mesh)]) { m.setMatrixAt(0, o.matrix); for (let i = 0; i < m.count; i++) m.setColorAt(i, new Color('#fff')); }
  // Stones and plants make way for the gear.
  // Shadow maps reach 30 m at most. Stones and plants stand in order of distance, so the sun takes only the first ones, and the lamps none.
  const only = (m) => { let n = 0; m.onBeforeShadow = (_r, _o, _c, from) => { n = m.count; m.count = from === sun.shadow.camera ? Math.min(n, m.userData.close ?? n) : 0; }; m.onAfterShadow = () => { m.count = n; }; }; for (const m of [rocks, ...plants.map((p) => p.mesh)]) only(m);
  const loose = [{ mesh: rocks, wide: 1.1 }, ...plants]; let taken = [];
  function clear(boxes) {
    taken = boxes; for (const l of loose) { const a = l.mesh.instanceMatrix.array, b = l.base; if (!b) continue; let changed = false;
      for (let i = 0; i < l.mesh.instanceMatrix.count; i++) { const k = i * 16, x = b[k + 12], z = b[k + 14], r = Math.hypot(b[k], b[k + 2]) * l.wide, off = b[k + 5] > 0 && x * x + z * z < 900 && boxes.some((q) => { const c = Math.cos(q.r), s = Math.sin(q.r), dx = x - q.x, dz = z - q.z; return Math.abs(dx * c - dz * s) < q.w + r && Math.abs(dx * s + dz * c) < q.l + r; }); if (off !== (a[k + 5] === 0 && b[k + 5] > 0)) { changed = true; for (let j = 0; j < 11; j++) a[k + j] = off ? 0 : b[k + j]; } }
      if (changed) l.mesh.instanceMatrix.needsUpdate = true; }
  }

  // --- Dust in the air ---
  const N = 1500, dg = new BufferGeometry(), dp = new Float32Array(N * 3), dr = new Float32Array(N * 2);
  for (let i = 0; i < N; i++) { dp.set([rnd() * 60, Math.pow(rnd(), 1.7) * 14, rnd() * 60], i * 3); dr.set([rnd(), i < 170 ? 1 : 0], i * 2); }
  dg.setAttribute('position', new BufferAttribute(dp, 3)); dg.setAttribute('aR', new BufferAttribute(dr, 2));
  const dustU = { ...shared, uDust: { value: 0 }, uAt: { value: new Vector3() }, uPx: { value: 900 }, uLight: { value: new Color() } };
  const dust = new Points(dg, new ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: dustU,
    vertexShader: `attribute vec2 aR; uniform float uTime, uDust, uPx; uniform vec2 uDrift; uniform vec3 uAt; varying float vA;
      void main(){ vec3 p = position; 
        p.xz += uDrift * (0.75 + 0.6 * aR.x); p.y += 0.35 * sin(uTime * (1.0 + 2.0 * aR.x) + aR.x * 40.0);
        p.xz = uAt.xz + mod(p.xz - uAt.xz, 60.0) - 30.0; p.y = max(p.y, 0.03);
        vec4 mv = viewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv; float dist = -mv.z;
        float size = aR.y > 0.5 ? 5.5 + 5.0 * aR.x : 0.012 + 0.022 * aR.x; gl_PointSize = min(size * uPx / dist, 620.0);
        float edge = 1.0 - smoothstep(18.0, 29.0, length(p.xz - uAt.xz));
        vA = edge * smoothstep(0.6, 3.0, dist) * (aR.y > 0.5 ? 0.075 * smoothstep(0.3, 1.0, uDust) * smoothstep(3.0, 9.0, dist) : 0.55 * uDust * exp(-p.y * 0.12)); }`,
    fragmentShader: 'uniform vec3 uLight; varying float vA; void main(){ float r = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(uLight, vA * smoothstep(1.0, 0.0, r)); }',
  })); dust.frustumCulled = false; dust.renderOrder = 5; scene.add(dust);

  // --- Rain: short streaks in a box around the camera ---
  const RN = 2600, rg = new BufferGeometry(), ra = new Float32Array(RN * 6), re = new Float32Array(RN * 4);
  for (let i = 0; i < RN; i++) { const x = rnd() * 26, y = rnd() * 13, z = rnd() * 26, k = rnd(); ra.set([x, y, z, x, y, z], i * 6); re.set([0, k, 1, k], i * 4); }
  rg.setAttribute('position', new BufferAttribute(ra, 3)); rg.setAttribute('aE', new BufferAttribute(re, 2));
  const rainU = { ...shared, uRain: { value: 0 }, uEye: { value: new Vector3() }, uInk: { value: new Color() } };
  const rain = new LineSegments(rg, new ShaderMaterial({ transparent: true, depthWrite: false, uniforms: rainU,
    vertexShader: `attribute vec2 aE; uniform float uTime, uRain, uWind; uniform vec2 uBlow; uniform vec3 uEye; varying float vA;
      void main(){ vec3 v = vec3(uBlow.x * uWind * 7.7, -10.5 - 2.5 * aE.y, uBlow.y * uWind * 7.7), p = position + v * uTime; p = uEye + mod(p - uEye, vec3(26.0, 13.0, 26.0)) - vec3(13.0, 5.0, 13.0); p -= v * aE.x * 0.042;
        vec4 mv = viewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv; float d = length(mv.xyz); vA = step(aE.y, uRain) * uRain * (0.42 - 0.2 * aE.x) * smoothstep(0.5, 2.0, d) * (1.0 - smoothstep(7.0, 13.0, d)) * step(0.0, p.y + 0.02); }`,
    fragmentShader: 'uniform vec3 uInk; varying float vA; void main(){ gl_FragColor = vec4(uInk, vA); }' })); rain.frustumCulled = false; rain.renderOrder = 6; rain.visible = false; scene.add(rain);

  // --- Buildings, by place ---
  const props = new Group(); scene.add(props);
  const built = {};
  // windows, red lights on masts, the big screen (life.js makes it), lamps, and the white halls' cloth, which shimmers when it is lit inside
  const tentCloth = hazy(new MeshStandardMaterial({ color: '#f0ede5', roughness: 0.8, side: DoubleSide, emissive: '#ffc987', emissiveIntensity: 0 }), (s) => { // daylight comes through it: seen from below it is bright
    s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += uHor * vec3(0.42, 0.40, 0.36) * smoothstep(0.3, 0.8, -dot(normal, mat3(viewMatrix) * vec3(0.0, 1.0, 0.0)));');
  }, 'tentcloth');
  const lit = [windows(), mat('#ff5a3c', 0.5, 0, { emissive: '#ff3a20', emissiveIntensity: 0, name: 'beacon' }), null, mat('#d9dcda', 0.4, 0, { emissive: '#ffe9c8', emissiveIntensity: 0, name: 'lamp' }), tentCloth];

  await step('site'); const site = createSite(lit); props.add(site.group);
  const pole = (n, gap) => structure((b, k) => { for (let i = 0; i < n; i++) { b.add(k.rod([i * gap, 0, 0], [i * gap, 1.1, 0], 0.03, 0.03, 6), k.C.orange); if (i < n - 1) b.add(k.pipe([[i * gap, 0.95, 0], [(i + 0.5) * gap, 0.82, 0], [(i + 1) * gap, 0.95, 0]], 0.012, 12), k.C.white); } });

  const herd = {};
  /** Moves the herd on. True if one of them stands where shadows are drawn, so that its shadow moves too. */
  let restedAt = null;
  function animals(t, dt, eye, seen) { let near = false; const jump = !restedAt || restedAt[1] !== place || Math.abs(restedAt[0] - hourIs) > 0.3; restedAt = [hourIs, place]; for (const c of herd[place] || []) { const here = c.group.position.distanceTo(eye) < R * 0.9; c.pose(t, dt, surface, here, info.el, jump); near ||= here; } site.step(t, dt, eye, seen); return near; }
  function furnish(place, show) {
    if (!built[place]) {
      const g = new Group(), P = PLACES[place], set = (m, x, z, r = 0, s = 1) => { m.position.set(x, heightAt(place, x, z), z); m.rotation.y = r - AIM; m.scale.setScalar(s); g.add(m); };
      // the herd: some stand and graze, some walk a wide round
      const beast = (c, s) => { c.group.scale.setScalar(s); g.add(c.group); (herd[place] ||= []).push(c); }, stand = (x, z, r, s, seed, dressed) => { const c = createCamel({ seed, dressed, slow: 1 / Math.sqrt(s) }), [a, b] = aim(x, z); c.group.position.set(a, heightAt(place, a, b), b); c.group.rotation.y = r - AIM; beast(c, s); };
      const round = (x, z, r, s, seed, from, dressed) => { const [a, b] = aim(x, z); beast(createCamel({ seed, dressed, slow: 1 / Math.sqrt(s), walk: { x: a, z: b, r, speed: 0.92 * (s < 0.8 ? r / (r + 0.9) : 1), from } }), s); };
      const put = (m, x, z, ...rest) => set(m, ...aim(x, z), ...rest);
      // at the launch site they keep 150 m and more away from the pad
      if (place === 'site') { put(pole(12, 4), 78, -26, 0.75); stand(-42, -80, 1.9, 1, 11, true); stand(-47, -75, 0.6, 0.93, 12); round(-55, -84, 6, 1, 13, 0.9, true); }
      if (place === 'base') { stand(56, 5, 2.7, 1, 1); stand(60, 1, 2.2, 0.94, 2, true); round(67, 7, 6.5, 1, 3, 0.4, true); round(67, 7, 5.6, 0.62, 4, -0.15); }
      if (place === 'view') { stand(52, -42, 2.4, 1, 5, true); round(60, -38, 6, 0.66, 6, 1); }
      if (place === 'coast') { stand(-24, -22, 0.4, 1, 7); round(-31, -24, 6, 0.95, 8, 2, true); round(-31, -24, 5.1, 0.62, 9, 1.5); }
      built[place] = g; g.visible = false; props.add(g);
    }
    if (show) for (const [k, g] of Object.entries(built)) g.visible = k === place;
  }

  const rockC = new Color('#a88a70'), wet = new Color('#9b7f62');
  let place = ''; const made = {};
  /** The driving shots of the film need a clear track: no stones along it. */
  const TRACK = { from: [-150, -152], to: [-62, 70] }, offTrack = (x, z) => { const [ax, az] = TRACK.from, dx = TRACK.to[0] - ax, dz = TRACK.to[1] - az, t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1); return Math.hypot(x - ax - dx * t, z - az - dz * t) > 14; };
  /** Works a place out once; the page calls this for the other places while nothing else is going on. */
  // A place is worked out in parts, so that it can happen in the background without the picture standing still
  const drafts = {}; let until = 0; const late = () => performance.now() > until;
  /** Works for about `ms` and returns true when the place is ready. */
  function prepareSome(next, ms = 3) { until = performance.now() + ms; return !!made[next] || (drafts[next] ||= parts(next)).next().done; }
  function prepare(next) { while (!prepareSome(next, Infinity)); return made[next]; }
  function* parts(next) {
    const P = PLACES[next], pos = new Float32Array(count * 3), col = new Float32Array(count * 3), c = new Color();
    const set = (i, x, z) => {
      const y = heightAt(next, x, z), i3 = i * 3; pos[i3] = x; pos[i3 + 1] = y; pos[i3 + 2] = z;
      const e = 6 + Math.hypot(x, z) * 0.02, sl = Math.abs(heightAt(next, x + e, z) - y) / e + Math.abs(heightAt(next, x, z + e) - y) / e;
c.setRGB(1, 1, 1).lerp(rockC, clamp(sl * 1.5 - 0.10, 0, 0.55)); if (y < -P.level + 0.9) c.lerp(wet, clamp(1 - (y + P.level) / 0.9, 0, 1) * 0.75); col.set([c.r, c.g, c.b], i3);
    };
    set(0, 0, 0); for (let r = 0; r < RINGS; r++) for (let s = 0; s < SEG; s++) { if (!(s & 15) && late()) yield; const a = s / SEG * Math.PI * 2, q = radius(r); set(1 + r * SEG + s, Math.cos(a) * q, Math.sin(a) * q); }
    const t = new BufferGeometry(); t.setAttribute('position', new BufferAttribute(pos, 3)); t.setIndex(idx); yield; t.computeVertexNormals(); yield;
    const g = random(next.length * 911 + 5), boxAt = before(next, 21, -5.3), tint2 = new Color();
    const runnel = (x, z) => 1 - Math.abs(fbm(x * 0.021, z * 0.021) * 2 - 1) * 2 + 0.25 * fbm(x * 0.11 + 40, z * 0.11); // shallow channels wind over the plain; most of it is bare
    const scatter = function* (mesh, n, min, max, size, tint) {
      const N = mesh.instanceMatrix.count, m = new Float32Array(N * 16), k = new Float32Array(N * 3), list = [], plant = mesh.geometry.attributes.aSway;
      for (let i = 0; i < N; i++) { if (!(i & 7) && late()) yield; let a, r, wet = -1; for (let t = plant ? 6 : 1; t > 0; t--) { const a1 = g() * 6.283, r1 = min + Math.pow(g(), 1.9) * (max - min), w1 = plant ? runnel(P.at[0] + Math.cos(a1) * r1, P.at[1] + Math.sin(a1) * r1) : 0; if (w1 > wet) { wet = w1; a = a1; r = r1; } } // plants: where of several spots water would run
        const x = Math.cos(a) * r, z = Math.sin(a) * r, away = inland(P.at[0] + x, P.at[1] + z) < 9 || Math.hypot(x - boxAt[0], z - boxAt[1]) < 5.2 || (next === 'site' && !offTrack(x, z)) || site.covered(P.at[0] + x, P.at[1] + z), s = away || i >= n ? 0 : size(g(), r); o.position.set(x, heightAt(next, x, z) - s * (plant ? 0.03 : 0.12), z); o.rotation.set(0, g() * 6.28, 0); o.scale.set(s * (0.8 + g() * 0.5), s, s * (0.8 + g() * 0.5)); o.updateMatrix(); tint(g(), tint2); if (s) list.push([r, o.matrix.toArray(), tint2.toArray()]); }
      list.sort((p, q) => p[0] - q[0]).forEach(([, a, b], i) => { m.set(a, i * 16); k.set(b, i * 3); }); m.close = list.filter((q) => q[0] < 30).length;
      return [mesh, m, k];
    };
    const stoneTint = (v, k) => k.set('#c7a77c').lerp(c2.set('#8d6f50'), v), size = (v, r) => (0.018 + 0.05 * v ** 3) * (1 + r * 0.008);
    furnish(next, false); yield; const mark = marks(P); yield; const spread = [], todo = [() => scatter(pebbles, 2200, 2.6, 130, size, stoneTint), () => scatter(rocks, 420, 9, 170, (v, r) => 0.05 + 0.55 * v ** 7 * (1 + r * 0.004), stoneTint), ...plants.map((p) => () => scatter(p.mesh, next === 'coast' ? Math.round(p.n * 0.4) : p.n, p.min, p.max, p.size, (v, k) => k.set('#ffffff').lerp(c2.set('#cdb58f'), v * 0.8)))]; for (const f of todo) { spread.push(yield* f()); yield; }
    made[next] = { mark, pos, col, normal: t.attributes.normal.array, spread };
  }
  function setPlace(next) {
    if (next === place) return; const m = prepare(next), P = PLACES[next]; place = next;
    gg.attributes.position.array.set(m.pos); gg.attributes.color.array.set(m.col); gg.attributes.normal.array.set(m.normal); for (const k of ['position', 'color', 'normal']) gg.attributes[k].needsUpdate = true;
    for (const [mesh, a, k] of m.spread) { mesh.instanceMatrix.array.set(a); mesh.instanceColor.array.set(k); mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = true; const l = loose.find((q) => q.mesh === mesh); if (l) l.base = a; mesh.userData.close = a.close; }
    clear([]);
    sea.position.set(0, -P.level + (place === 'coast' ? 0.12 : 0.3), 0); seaU.uAt.value.set(P.at[0], P.at[1], 0);
    groundU.tMark.value = m.mark; groundU.uHere.value.set(P.at[0], P.at[1], groundU.uHere.value.z); site.move(P); furnish(place, true);
  }

  // --- Time of day and weather ------------------------------------------------------------------------------
  const dir = new Vector3(), dayTint = new Color();
  const info = { el: 0, night: 0, wind: 0.2, exposure: 1, density: 0, veil: 0 };
  const toDir = (v, { el, az }) => { const e = degToRad(el), z = degToRad(az); return v.set(Math.cos(e) * Math.sin(z), Math.sin(e), -Math.cos(e) * Math.cos(z)); };
  let hourIs = 0;
  function setSky({ date, hour, weather }) {
    hourIs = hour;
    const { el, az } = sunAt(date, hour), M = moonAt(date, hour), A = AIR[weather], [, zen, hor, glowC, gk, light, power, amb, exposure] = skyAt(el);
    toDir(dir, { el, az }); shared.uSun.value.copy(dir); toDir(skyU.uMoon.value, M); setStars(date, hour);
    // moonlight: a half moon gives only about a tenth of the light of a full one
    const moonlight = Math.pow(M.lit, 2.6) * smoothstep(M.el, -1, 24);
    const day = smoothstep(el, -7, 16), night = 1 - smoothstep(el, -12, -3);
    // dust and fog glow in the light they catch: bright by day, orange at dusk, nearly black at night
    if (A.tint) { dayTint.set(A.tint).lerp(c1.copy(light), weather === 'fog' ? 0.08 : 0.25).multiplyScalar(lerp(0.018, weather === 'fog' ? 0.86 : weather === 'cloud' ? 0.8 : 0.74, day)); if (el < 12 && el > -8) dayTint.lerp(c1.copy(glowC).multiplyScalar(0.42), (weather === 'fog' ? 0.16 : 0.35) * (1 - Math.abs(el - 2) / 10)); hor.lerp(dayTint, A.veil); zen.lerp(c1.copy(dayTint).multiplyScalar(weather === 'cloud' ? 0.8 : 0.9), A.veil * (weather === 'haze' || weather === 'wind' ? 0.45 : 1)); }
    shared.uZen.value.copy(zen); shared.uHor.value.copy(hor); shared.uGlow.value.copy(glowC); shared.uGlowK.value = gk * (1 - A.soft * 0.75); shared.uFog.value = A.fog * (night > 0.5 && A.fog > 0.005 ? 0.8 : 1);
    skyU.uStars.value = night * (1 - A.veil) * (1 - A.cloud * 0.6) * (1 - 0.62 * moonlight); starU.uK.value = skyU.uStars.value * 2.6; skyU.uCloud.value = A.cloud * (A.cloud < 0.5 ? 1 - night : 1); skyU.uDisc.value = A.sun > 0.5 ? A.sun : A.sun * 0.12; skyU.uLit.value.copy(light).multiplyScalar(lerp(0.03, 0.95, day)); skyU.uMoonK.value = (1 - A.veil) * lerp(0.3, 1, smoothstep(-el, -4, 8));
    const moon = el < -5; sun.userData.dir = (moon ? skyU.uMoon.value : dir).clone(); if (!moon && el < 2) sun.userData.dir.y = Math.max(sun.userData.dir.y, 0.03);
    sun.color.copy(light); sun.intensity = power * (moon ? lerp(1, 0.2, A.soft) * moonlight * 2.3 * smoothstep(-el, 5, 9) : A.sun * (el < 0 ? smoothstep(el, -5, 0) : 1));
    const dark = lerp(1, 0.42 + 0.58 * moonlight, night); zen.multiplyScalar(lerp(1, 0.62 + 0.75 * moonlight, night)); hor.multiplyScalar(lerp(1, 0.72 + 0.5 * moonlight, night));
    hemi.color.copy(hor).lerp(zen, 0.22); hemi.groundColor.set('#b98f5f').multiplyScalar(lerp(0.03, 0.8, day)); hemi.intensity = amb * dark * lerp(0.45, 1.15, A.soft); hemi.color.add(c1.set('#8fa8d8').multiplyScalar(night * (0.12 + 0.55 * moonlight) * (1 - 0.7 * A.veil))); // a moonlit sky lights the shadows a little
    envGround.material.emissive.set('#a88456').multiplyScalar(lerp(0.012, 0.55, day) * lerp(1, 0.7, A.soft));
    { const on = 1 - smoothstep(el, -6, 3); lit[0].emissiveIntensity = 0.62 * on; lit[3].emissiveIntensity = 7 * on; lit[4].emissiveIntensity = 0.018 * on; lit[2].emissiveIntensity = lerp(0.75, 0.42, on); } lit[1].emissiveIntensity = lerp(9, 0.4, smoothstep(el, -4, 6)) * starU.uGain.value ** 2;
    const { wind: w, from } = conditions(date, hour, weather); shared.uBlow.value.set(-Math.sin(degToRad(from)), Math.cos(degToRad(from))); shared.uWind.value = clamp(w / 75, 0.08, 1); dustU.uDust.value = A.dust; rainU.uRain.value = A.rain || 0; shared.uWet.value = A.rain || 0; rainU.uInk.value.copy(hor).lerp(c1.set('#ffffff'), 0.35 * day + 0.05).multiplyScalar(1.1); dustU.uLight.value.copy(hor).lerp(light, 0.22 * day).multiplyScalar(1.1);
    const gloom = moon ? 0.5 * moonlight * A.sun : 0.66 * A.sun * smoothstep(el, 0.5, 4); info.gloom = gloom; info.soft = A.soft;
    const c = conditions(date, hour, weather); Object.assign(info, { el, night, moonlight, rays: A.sun * smoothstep(el, -3, 1.5) * (0.16 + 0.42 * (1 - smoothstep(el, 4, 26))), heat: A.sun * smoothstep(c.temp, 26, 35) * smoothstep(el, 9, 40), wind: shared.uWind.value, exposure: exposure * lerp(1, 1.06, A.soft), density: A.fog, veil: A.veil, dust: A.dust, rain: A.rain || 0 });
    return info;
  }

  // Everything that a change of time or weather moves, so that one state can fade into another.
  const V_ = (u) => [u, 'value'], colours = [shared.uZen, shared.uHor, shared.uGlow, skyU.uLit, dustU.uLight, rainU.uInk].map((u) => u.value).concat(sun.color, hemi.color, hemi.groundColor, envGround.material.emissive);
  const numbers = [[shared.uBlow.value, 'x'], [shared.uBlow.value, 'y'], V_(shared.uGlowK), V_(shared.uWind), V_(shared.uWet), V_(skyU.uStars), V_(skyU.uCloud), V_(skyU.uDisc), V_(skyU.uMoonK), V_(starU.uK), V_(dustU.uDust), V_(rainU.uRain), [sun, 'intensity'], [hemi, 'intensity'], [lit[0], 'emissiveIntensity'], [lit[1], 'emissiveIntensity'], [lit[2], 'emissiveIntensity'], [lit[3], 'emissiveIntensity'], [lit[4], 'emissiveIntensity'], ...['el', 'night', 'moonlight', 'rays', 'heat', 'wind', 'exposure', 'veil', 'dust', 'rain', 'gloom', 'soft'].map((k) => [info, k])];
  const read = () => ({ c: colours.map((x) => x.clone()), n: numbers.map(([o_, k]) => o_[k]), fog: shared.uFog.value, density: info.density, sun: shared.uSun.value.clone(), moon: skyU.uMoon.value.clone(), dir: sun.userData.dir.clone() });
  function finish() { site.light(sun.userData.dir, info.gloom, info.soft, clamp((3 - info.el) / 9, 0, 1)); for (const { m } of starSets) m.visible = starU.uK.value > 0.01; dust.visible = dustU.uDust.value > 0.004; rain.visible = rainU.uRain.value > 0.01; }
  /** Shows a mix of two states: 0 is all `a`, 1 is all `b`. */
  function mixIn(a, b, t) {
    colours.forEach((x, i) => x.copy(a.c[i]).lerp(b.c[i], t)); numbers.forEach(([o_, k], i) => { o_[k] = lerp(a.n[i], b.n[i], t); });
    shared.uFog.value = Math.exp(lerp(Math.log(a.fog), Math.log(b.fog), t)); info.density = Math.exp(lerp(Math.log(a.density), Math.log(b.density), t));
    shared.uSun.value.copy(a.sun).lerp(b.sun, t).normalize(); skyU.uMoon.value.copy(a.moon).lerp(b.moon, t).normalize();
    if (a.dir.dot(b.dir) > 0.5) sun.userData.dir.copy(a.dir).lerp(b.dir, t).normalize(); // from sun to moon: one fades out, then the other in
    else { sun.userData.dir.copy(t < 0.5 ? a.dir : b.dir); sun.intensity = t < 0.5 ? a.n[12] * (1 - t * 2) : b.n[12] * (t * 2 - 1); const at = numbers.findIndex((q) => q[1] === 'gloom'); info.gloom = t < 0.5 ? a.n[at] * (1 - t * 2) : b.n[at] * (t * 2 - 1); }
    finish(); return info;
  }
  /** Wind moves cloth and dust by distance, not by time: a gust speeds them up without a jump. */
  function blow(dt) { shared.uFlutter.value += dt * (3 + shared.uWind.value * 5); shared.uDrift.value.addScaledVector(shared.uBlow.value, dt * (0.6 + shared.uWind.value * 15)); }
  // The sky's reflections: three.js draws the sky into a small cube and then blurs it in several strengths, about 45 small pictures in all. Phones are slow at many
  // small pictures, so here they are spread: each picture of the scene makes one strength, in a spare cube, and the finished one takes its turn. Nothing new is allocated.
  function* bake() {
    const next = envs[env = 1 - env], disc = skyU.uDisc.value, steps = [], target = renderer.getRenderTarget(); skyU.uDisc.value = 0; // the sun shines as a lamp; as a dot in this small picture it would come and go
    pm._allocateTarget = () => next; pm._applyPMREM = (t) => { const real = pm._cubeMapGenerator; pm._cubeMapGenerator = { render: (...a) => steps.push([a, Object.entries(a[2].uniforms).map(([, u]) => [u, u.value])]) }; PMREMGenerator.prototype._applyPMREM.call(pm, t); pm._cubeMapGenerator = real; };
    pm.fromScene(envScene, 0, 0.1, 10, { size: 64 }); skyU.uDisc.value = disc; renderer.setRenderTarget(target);
    for (const [a, values] of steps) { yield; const to = renderer.getRenderTarget(); for (const [u, v] of values) u.value = v; pm._cubeMapGenerator.render(...a); renderer.setRenderTarget(to); }
    scene.environment = next.texture;
  }
  /** Starts new reflections; with atOnce they are finished right away. */
  function refreshReflections(atOnce = true) { if (atOnce) while (baking && !reflectMore()); baking ||= bake(); if (atOnce) { while (!reflectMore()); scene.environmentIntensity = 0.52; } }
  /** The next part. True when they are finished. */
  function reflectMore() { if (!baking) return false; const done = baking.next().done; if (done) baking = null; return done; }
  const snap = new Vector3(), side = new Vector3(), high = new Vector3();
  function follow(camera, target, px) {
    rainU.uEye.value.copy(camera.position); dome.position.copy(camera.position); dome.scale.setScalar(10); dustU.uAt.value.copy(target); dustU.uPx.value = px; starU.uPx.value = px / 900;
    // moves in whole steps, or the shadow edges would crawl while the camera turns
    // The shadow's picture moves in steps of whole points of its own grid, or its edges would crawl and flicker.
    const D = sun.userData.dir, step = 2 * R / sun.shadow.mapSize.x * 156; side.set(0, 1, 0).cross(D).normalize(); high.copy(D).cross(side); snap.set(target.x, 0, target.z); const a = Math.round(snap.dot(side) / step) * step, b = Math.round(snap.dot(high) / step) * step, c = snap.dot(D);
    snap.copy(side).multiplyScalar(a).addScaledVector(high, b).addScaledVector(D, Math.round(c / step) * step); const moved = sun.target.position.distanceToSquared(snap) > 0.01;
    sun.target.position.copy(snap); sun.position.copy(snap).addScaledVector(sun.userData.dir, 95); sun.target.updateMatrixWorld(); return moved;
  }
  return { textures: () => [groundU.tLand.value, groundU.tWide.value, groundU.tSlope.value, groundU.tMark.value].filter(Boolean), sun, ground, setPlace, clear, /** Single points lose light where several pictures are put together. */ starlight(k) { lit[1].emissiveIntensity *= (k / starU.uGain.value) ** 2; starU.uGain.value = k; }, prepare, prepareSome, setSky, read, mixIn, finish, blow, surface, animals, track: TRACK, refreshReflections, reflectMore, get reflecting() { return !!baking; }, follow, info, crews: () => site.crews, moon: skyU.uMoon.value, lights: site.lights, avoid: site.avoid, origin: site.group.position, detail(q) { groundU.uFine.value = q.fine; pebbles.count = Math.round(2200 * q.stones); rocks.count = Math.round(420 * q.stones); for (const p of plants) p.mesh.count = Math.round(p.n * q.plants); dg.setDrawRange(0, Math.round(N * q.dust)); rg.setDrawRange(0, Math.round(RN * q.dust) * 2); if (sun.shadow.mapSize.x !== q.sun) { sun.shadow.mapSize.setScalar(q.sun); sun.shadow.map?.dispose(); sun.shadow.map = null; } site.detail(q); }, height: (x, z) => heightAt(place, x, z), get place() { return place; }, get hour() { return hourIs; } };
}
