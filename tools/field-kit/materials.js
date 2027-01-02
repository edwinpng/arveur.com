// Materials shared by the gear and the landscape. Every material fades into the same haze as the
// sky, so distant things melt into the horizon at any time of day (see `sky` in world.js).
import { BufferAttribute, Color, DoubleSide, FullScreenQuad, HalfFloatType, LinearMipmapLinearFilter, Matrix4, MeshStandardMaterial, RepeatWrapping, RGFormat, ShaderChunk, ShaderMaterial, Vector2, Vector3, Vector4, WebGLRenderTarget } from '/vendor/three/three.min.mjs';

export const shared = {
  uHor: { value: new Color(0.8, 0.7, 0.6) }, uZen: { value: new Color(0.2, 0.4, 0.8) },
  uGlow: { value: new Color(1, 0.6, 0.3) }, uGlowK: { value: 0 },
  uSun: { value: new Vector3(0, 1, 0) }, uFog: { value: 0.0001 },
  uTime: { value: 0 }, uWind: { value: 0.3 },
  uWet: { value: 0 }, uDrift: { value: new Vector2() }, uBlow: { value: new Vector2(0.7, -0.7) }, /* where the wind blows to: east, south */ uNoise: { value: null }, uGrain: { value: null },
  uFlutter: { value: 0 }, // how far the wind has waved the cloth: grows faster in strong wind, never jumps
  // Small lights without a shadow: screens, tail lights, the drone (see setLamps). Cheap, because all of them
  // together cost less than one real lamp.
  uLampN: { value: 0 }, uLampP: { value: [] }, uLampD: { value: [] }, uLampC: { value: [] },
  // Shadows of what stands still, from the sun (far) and from the strongest fixed lamps (cast): see shade.js. uFarP: on or off, width of a point in the one, unused, in the other
  tFar: { value: null }, tCast: { value: null }, uFarM: { value: new Matrix4() }, uCastM: { value: [] }, uFarP: { value: new Vector4(0, 1 / 2048, 0, 1 / 2048) }, uTurn: { value: 0 }, // uTurn: number of the picture while several are put together, else 0
};
export const CASTS = 4; for (let i = 0; i < CASTS; i++) shared.uCastM.value.push(new Matrix4());
const LAMPS = 18; for (let i = 0; i < LAMPS; i++) { shared.uLampP.value.push(new Vector4()); shared.uLampD.value.push(new Vector4()); shared.uLampC.value.push(new Vector3()); }
/** list: { at, to (direction, or null for all round), color, power, size, tile (its place in the lamps' shadow picture, if it has one) }, brightest first. Call before every picture: the shader wants them as the camera sees them. */
export function setLamps(list, camera) {
  const n = shared.uLampN.value = Math.min(LAMPS, list.length), m = camera.matrixWorldInverse, p = new Vector3();
  for (let i = 0; i < n; i++) { const l = list[i]; p.copy(l.at).applyMatrix4(m); shared.uLampP.value[i].set(p.x, p.y, p.z, l.size * l.size); if (l.to) p.copy(l.to).transformDirection(m); shared.uLampD.value[i].set(p.x, p.y, p.z, l.to ? (l.tile >= 0 ? -1 - l.tile : 0) : 1); shared.uLampC.value[i].set(l.color.r, l.color.g, l.color.b).multiplyScalar(l.power); }
}

// One picture full of noise, made once by the graphics chip and repeating every 32 units: red holds four
// layers, green one. Looking it up is far cheaper than working noise out for every point of every picture.
/** Lets the graphics driver make the shaders of `what` in the background, for the render target that is set. Does nothing where a browser
    cannot do that: there they are made when they are first used. */
export const shadersOf = (renderer, what, camera) => (renderer.extensions.has('KHR_parallel_shader_compile') ? renderer.compileAsync(what, camera).catch(() => {}) : Promise.resolve());
export async function makeNoise(renderer, camera) {
  const t = new WebGLRenderTarget(1024, 1024, { type: HalfFloatType, format: RGFormat, depthBuffer: false, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, wrapS: RepeatWrapping, wrapT: RepeatWrapping }); t.texture.anisotropy = 4;
  const q = new FullScreenQuad(new ShaderMaterial({ depthTest: false, toneMapped: false, vertexShader: 'varying vec2 vP; void main(){ vP = uv * 32.0; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: `varying vec2 vP;
    float h(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
    float n(vec2 p, float k){ p *= k; float w = 32.0 * k; vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); vec2 j = mod(i + 1.0, w); i = mod(i, w); return mix(mix(h(i), h(vec2(j.x, i.y)), f.x), mix(h(vec2(i.x, j.y)), h(j), f.x), f.y); }
    void main(){ gl_FragColor = vec4(0.5 * n(vP, 1.0) + 0.27 * n(vP + 7.0, 2.0) + 0.15 * n(vP + 3.0, 4.0) + 0.08 * n(vP, 9.0), n(vP + 13.0, 1.0), 0.0, 1.0); }` }));
  renderer.setRenderTarget(t); const made = shadersOf(renderer, q._mesh, camera); renderer.setRenderTarget(null); await made; renderer.setRenderTarget(t); q.render(renderer); renderer.setRenderTarget(null); q.material.dispose(); q.dispose(); shared.uNoise.value = t.texture;
}
// Sand and pebbles seen from close by, also made once by the chip: 2.4 m of ground, 2.3 mm per point, repeating.
// Red and green: slope to the east and south, blue: how light or dark, alpha: the sand without stones, for a second, wider layer. Because the pebbles bring their own light and
// dark, the ground keeps its structure in the shade, where a slope alone hardly shows.
export async function makeGrain(renderer, camera) {
  const t = new WebGLRenderTarget(1024, 1024, { depthBuffer: false, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, wrapS: RepeatWrapping, wrapT: RepeatWrapping }); t.texture.anisotropy = 8;
  const q = new FullScreenQuad(new ShaderMaterial({ depthTest: false, toneMapped: false, vertexShader: 'varying vec2 vP; void main(){ vP = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: `varying vec2 vP;
    float h(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
    float n(vec2 p, float w){ p *= w; vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); vec2 j = mod(i + 1.0, w); i = mod(i, w); return mix(mix(h(i), h(vec2(j.x, i.y)), f.x), mix(h(vec2(i.x, j.y)), h(j), f.x), f.y); }
    // one layer of stones: w cells across, share of cells that hold one. Returns height in metres and tone
    vec2 stones(vec2 p, float w, float share, float flat_){ vec2 q = p * w, i = floor(q), best = vec2(0.0, 0.0); float rim = 0.0; for (int a = -1; a <= 1; a++) for (int b = -1; b <= 1; b++) { vec2 c = i + vec2(float(a), float(b)), m = mod(c, w) + w * 3.1; float r1 = h(m), r2 = h(m + 17.3), r3 = h(m + 41.7); if (r1 > share) continue; float r = 0.10 + 0.30 * r2 * r2; vec2 o = q - c - 0.2 - 0.6 * vec2(h(m + 5.5), h(m + 9.2)); float s = r3 * 6.28; o = mat2(cos(s), -sin(s), sin(s), cos(s)) * o; o.y *= 1.0 + 0.7 * r3; float t = atan(o.y, o.x), d = length(o) * (1.0 + 0.10 * cos(t * 3.0 + r2 * 9.0) + 0.08 * cos(t * 5.0 + r3 * 20.0) + 0.22 * (n(p + r3, 64.0) - 0.5)) / r; if (d < 1.0) { float y = pow(1.0 - d * d, 0.42) * r / w * 2.4 * flat_; if (y > best.x) best = vec2(y, 0.5 * (r2 + r3) - 0.42); } rim = max(rim, smoothstep(1.55, 1.0, d) * step(1.0, d) * min(1.0, r * 5.0)); } if (best.x <= 0.0) best.y = -0.16 * rim; return best; }
    float sand(vec2 p){ return 0.44 * n(p, 7.0) + 0.26 * n(p, 15.0) + 0.15 * n(p, 33.0) + 0.09 * n(p, 70.0) + 0.06 * n(p, 141.0); }
    vec2 at(vec2 p){ float f = sand(p); vec2 a = stones(p, 13.0, 0.10, 0.42), b = stones(p + 0.37, 34.0, 0.24, 0.45), c = stones(p + 0.71, 83.0, 0.42, 0.5); float y = 0.030 * f + 0.0011 * n(p, 256.0) + max(a.x, max(b.x, c.x)), tone = 0.42 * (f - 0.5) + 0.10 * (n(p, 300.0) - 0.5) + 0.05 * (n(p, 190.0) - 0.5); tone += a.x > 0.0 ? a.y * 0.62 : b.x > 0.0 ? b.y * 0.6 + a.y : c.y * 0.5 + b.y + a.y; return vec2(y, tone); }
    void main(){ const float e = 1.0 / 1024.0; vec2 m = at(vP), s = vec2(at(fract(vP + vec2(e, 0.0))).x - m.x, at(fract(vP + vec2(0.0, e))).x - m.x) / (e * 2.4); gl_FragColor = vec4(clamp(s / 2.4, -0.5, 0.5) + 0.5, clamp(0.5 + m.y, 0.0, 1.0), sand(vP)); }` }));
  renderer.setRenderTarget(t); const made = shadersOf(renderer, q._mesh, camera); renderer.setRenderTarget(null); await made; renderer.setRenderTarget(t); q.render(renderer); renderer.setRenderTarget(null); q.material.dispose(); q.dispose(); shared.uGrain.value = t.texture;
}
export const NOISE = 'uniform sampler2D uNoise; float gn(vec2 p){ return texture2D(uNoise, p / 32.0).g; } float gf(vec2 p){ return texture2D(uNoise, p / 32.0).r; }';

export const HAZE = /* glsl */`
uniform vec3 uHor, uGlow, uSun; uniform float uGlowK, uFog;
vec3 hazeAt(vec3 d) {
  vec2 a = normalize(d.xz + 1e-5), b = normalize(uSun.xz + 1e-5);
  return uHor + uGlow * uGlowK * pow(max(dot(a, b), 0.0), 5.0);
}`;

// The number of lights never changes, or three.js would build all shaders again in the middle of a picture (on an iPad that froze the
// page for many seconds when the lamps went out at sunrise). Lamps that are off are skipped here instead, and so is every point outside a lamp's cone.
ShaderChunk.lights_fragment_begin = ShaderChunk.lights_fragment_begin.replace(/(get(Point|Spot|Directional)LightInfo\([^;]*;)([\s\S]*?)(RE_Direct\( directLight,[^;]*;)/g, (_, info, kind, rest, lit) => `${info} if (directLight.visible && directLight.color != vec3(0.0)) {${rest}${kind === 'Directional' ? '\n#if defined( HAZY ) && ! defined( INDOORS )\ndirectLight.color *= farSun(normal);\n#endif\n' : ''}${lit} }`);

ShaderChunk.fog_pars_vertex = 'varying vec3 vFogDir;';
ShaderChunk.fog_vertex = 'vFogDir = transpose(mat3(viewMatrix)) * mvPosition.xyz;';
ShaderChunk.fog_pars_fragment = `varying vec3 vFogDir;${HAZE}`;
ShaderChunk.fog_fragment = `{
  float d = length(vFogDir); float f = 1.0 - exp(-uFog * uFog * d * d);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, hazeAt(vFogDir / d), f);
}`;

/** Links the shared values into a material; `extra` may change its shader further. What moves by itself says so (`moves`): it writes 0 into the fourth channel of
    the picture, and the step that puts several pictures together (CALM in lens.js) then goes by the newest one there, or walkers and flags smear. */
export function hazy(material, extra, key = '') {
  material.moves ||= { value: 0 };
  material.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, shared, { uMoves: material.moves }); extra?.(s);
    s.fragmentShader = '#define HAZY\n' + s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uMoves;').replace('#include <opaque_fragment>', '#include <opaque_fragment>\ngl_FragColor.a *= 1.0 - uMoves;').replace('#include <lights_pars_begin>', `#include <lights_pars_begin>\nuniform int uLampN; uniform vec4 uLampP[${LAMPS}], uLampD[${LAMPS}]; uniform vec3 uLampC[${LAMPS}];
      uniform highp sampler2DShadow tFar, tCast; uniform mat4 uFarM, uCastM[${CASTS}]; uniform vec4 uFarP; uniform float uTurn;
      vec3 spotHere(vec3 n, float off){ return cameraPosition + vFogDir + (transpose(mat3(viewMatrix)) * n) * off; } // a little in front of the surface, or it would shade itself
      float soft4(highp sampler2DShadow t, vec3 q, vec2 e){ // four points around this one; turned a little further in every picture, so that together they make a soft edge
        float a = uTurn > 0.0 ? 6.2832 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + uTurn * 0.618) : 0.4; vec2 x = vec2(cos(a), sin(a)) * (uTurn > 0.0 ? 2.1 : 1.4), y = vec2(-x.y, x.x) * 0.55;
        return 0.25 * (texture(t, vec3(q.xy + e * x, q.z)) + texture(t, vec3(q.xy + e * y, q.z)) + texture(t, vec3(q.xy - e * x, q.z)) + texture(t, vec3(q.xy - e * y, q.z))); }
      float farSun(vec3 n){ if (uFarP.x < 0.5) return 1.0; vec3 q = (uFarM * vec4(spotHere(n, 0.09), 1.0)).xyz; if (abs(q.x - 0.5) > 0.497 || abs(q.y - 0.5) > 0.497 || q.z > 1.0) return 1.0; q.z -= 0.0003; return soft4(tFar, q, vec2(uFarP.y)); }
      float fromLamp(int i, vec3 n, float away){ vec4 w = uCastM[i] * vec4(spotHere(n, 0.03 + 0.006 * away), 1.0); if (w.w <= 0.0) return 1.0; vec3 q = w.xyz / w.w; if (abs(q.x - 0.5) > 0.494 || abs(q.y - 0.5) > 0.494 || q.z > 1.0) return 1.0; q.z -= 0.0002; q.xy = (q.xy + vec2(float(i & 1), float(i >> 1))) * 0.5; return soft4(tCast, q, vec2(uFarP.w)); }`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
#ifndef INDOORS
        for (int i = 0; i < ${LAMPS}; i++) { if (i >= uLampN) break; vec3 L = uLampP[i].xyz + vViewPosition; float q = dot(L, L); L *= inversesqrt(q);
          float k = max(dot(normal, L), 0.0) * max(uLampD[i].w > 0.5 ? 1.0 : dot(-L, uLampD[i].xyz), 0.0) / (q + uLampP[i].w); if (k > 0.0 && uLampD[i].w < -0.5) k *= fromLamp(int(-uLampD[i].w - 0.5), normal, sqrt(q));
          reflectedLight.directDiffuse += uLampC[i] * k * material.diffuseContribution; }
#endif`);
  };
  material.customProgramCacheKey = () => `hazy${key}`;
  return material;
}

/** The same material for something that moves. */
export const moving = (m) => { m.moves.value = 1; return m; };

const cache = new Map();
/** A material by colour and finish; the same request always returns the same object. */
export function mat(color, rough = 0.6, metal = 0, more = {}) {
  const key = JSON.stringify([color, rough, metal, more]);
  if (!cache.has(key)) { const m = hazy(new MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...more })); m.userData.plain = Object.keys(more).every((k) => k === 'emissive' || k === 'emissiveIntensity'); cache.set(key, m); }
  return cache.get(key);
}

/** All plain materials in one: colour and finish are stored in the shape itself (see `bake` in models.js),
    so a whole item is drawn in one go instead of once per colour. */
const painting = (s) => {
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aPaint; attribute vec4 aFinish; varying vec3 vPaint, vFinish;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvPaint = pow(aPaint.rgb, vec3(2.2)); vFinish = vec3(aPaint.a, aFinish.xy);');
  s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vPaint, vFinish;').replace('#include <color_fragment>', 'diffuseColor.rgb = vFinish.z > 0.004 ? vec3(0.0) : vPaint;')
    .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vFinish.x;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vFinish.y;').replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance = vPaint * vFinish.z * 8.0;');
};
export const painted = hazy(new MeshStandardMaterial({ color: '#fff' }), painting, 'painted');
export const paintedMoving = moving(hazy(new MeshStandardMaterial({ color: '#fff' }), painting, 'painted'));
/** The same, half see-through: gear that is only an idea so far. */
export const ghost = hazy(new MeshStandardMaterial({ color: '#fff', transparent: true, opacity: 0.34 }), painting, 'painted');
/** For what stands in the container. Shadow maps are good to a few centimetres, and its walls are thinner: light came through the folds. So each
    light is followed from the point it falls on: it counts only if it came in through the door opening. The small lamps, which have no shadows at all, are left
    out. Light from the sky gets less towards the back. x: 1 when the container is shown cut open, y: light thrown back by the walls. */
export const indoor = { value: new Vector2(1, 0) }, OPENING = { x: 2.95, z: 1.13, low: 0.17, high: 2.47 }; // in the container's own axes
const roofed = (s) => {
  s.uniforms.uIndoor = indoor; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vBox;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvBox = position;');
  s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
    uniform vec2 uIndoor; uniform mat4 modelViewMatrix; varying vec3 vBox;
    float opening(vec3 to){ vec3 l = transpose(mat3(modelViewMatrix)) * to; if (l.x < 0.002) return uIndoor.x; float t = max(${OPENING.x} - vBox.x, 0.0) / l.x, w = 0.008 + 0.012 * t; vec2 q = vBox.yz + l.yz * t;
      return max(uIndoor.x, smoothstep(-w, w, ${OPENING.z} - abs(q.y)) * smoothstep(-w, w, q.x - ${OPENING.low}) * smoothstep(-w, w, ${OPENING.high} - q.x)); }`)
    .replace('#include <lights_fragment_begin>', ShaderChunk.lights_fragment_begin.replaceAll('RE_Direct( directLight,', 'directLight.color *= opening(directLight.direction); RE_Direct( directLight,'))
    .replace('#include <aomap_fragment>', '#include <aomap_fragment>\n{ float deep = smoothstep(3.2, -3.0, vBox.x), into = mix(mix(0.75, 0.16, deep), 1.0, uIndoor.x); reflectedLight.indirectDiffuse *= into; reflectedLight.indirectSpecular *= into; reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(1.0, 0.88, 0.70) * uIndoor.y * mix(1.0, 0.45, deep); }');
};
const indoors = (m, extra, key) => { m.defines = { ...m.defines, INDOORS: '' }; return hazy(m, extra, key); };
export const paintedIndoors = indoors(new MeshStandardMaterial({ color: '#fff' }), (s) => { painting(s); roofed(s); }, 'painted indoors');
export const sheetIndoors = (o) => indoors(new MeshStandardMaterial(o), roofed, 'indoors');
/** What `painted` needs to know about a plain material: eight bytes per point. */
export function paint(geometry, m) {
  const n = geometry.attributes.position.count, on = m.emissiveIntensity > 0 && m.emissive.getHex() > 0, c = (on ? m.emissive : m.color).toArray().map((v) => Math.round(255 * Math.min(1, v) ** (1 / 2.2))), a = new Uint8Array(n * 4), b = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) { a.set([...c, Math.round(m.roughness * 255)], i * 4); b[i * 4] = Math.round(m.metalness * 255); b[i * 4 + 1] = on ? Math.min(255, Math.round(m.emissiveIntensity / 8 * 255)) : 0; }
  geometry.setAttribute('aPaint', new BufferAttribute(a, 4, true)); geometry.setAttribute('aFinish', new BufferAttribute(b, 4, true)); return geometry;
}

/** Car windows: they let one see inside, and reflect the sky the more, the flatter one looks at them. */
export const carGlass = hazy(new MeshStandardMaterial({ color: '#070b0d', roughness: 0.03, metalness: 0, transparent: true, opacity: 0.5, premultipliedAlpha: true, depthWrite: false }), (s) => {
  s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', `vec3 shine = reflectedLight.directSpecular + reflectedLight.indirectSpecular; float edge = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 4.0), cover = clamp(opacity + 0.5 * edge, 0.0, 1.0);
    gl_FragColor = vec4((reflectedLight.directDiffuse + reflectedLight.indirectDiffuse) + shine * (1.0 + 1.2 * edge) / cover, cover);`);
}, 'glass');

/** Cloth in the wind. `pin` is GLSL for how far a point may move (0 = held). way: 'both', or 'out' for cloth that lies
    against a frame and can only lift off it. Everything is made of noise that travels with the wind and slowly changes
    as it goes, so it never repeats: gusts that pass over the cloth, slow bellies, and small folds running through them. */
/** A flag or a windsock on its pole, flying towards +x. It is not pushed in and out like the tent's cloth but laid along a line that the wind
    bends: waves run from the pole to the free end and grow on the way, the cloth keeps its length, and in light wind it hangs down.
    long, tall: its size; bands: a windsock with that many rings instead of a flat flag. */
export function flying(color, long, tall, bands = 0) {
  const n = (v) => v.toFixed(4), m = new MeshStandardMaterial({ color, roughness: 0.85, side: DoubleSide });
  return moving(hazy(m, (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
      uniform float uWind, uFlutter; uniform vec2 uBlow; uniform sampler2D uNoise; varying float vAlong; float fN(vec2 p){ return textureLod(uNoise, p / 32.0, 0.0).g; }
      vec3 fly(float s, float row, float seed) {
        float w = uWind * mix(0.55, 1.5, fN(vec2(seed * 3.1 + uFlutter * 0.085, seed))), open = smoothstep(0.015, 0.21, w), ds = s / 7.0; vec3 p = vec3(0.0);
        for (int i = 0; i < 7; i++) { float q = (float(i) + 0.5) * ds, k = q / ${n(long)};
          float big = fN(vec2(q * 0.85 - uFlutter * 0.40, seed + row * 0.30 + uFlutter * 0.06)) * 2.0 - 1.0, fine = fN(vec2(q * 2.6 + row * 0.9 - uFlutter * 1.05, seed + 9.0 + row * 0.5)) * 2.0 - 1.0;
          float turn = ${bands ? '(0.15 + 0.5 * k) * big + 0.12 * k * fine' : '(0.45 + 1.7 * k) * big * (0.75 + 0.6 * w) + (0.25 + 0.9 * k) * fine * (0.55 + 0.9 * w)'}, sink = mix(${bands ? '1.15, 0.06' : '1.30, 0.07'}, open) * (0.45 + 0.55 * k) + 0.22 * k * fine;
          p += ds * vec3(cos(turn) * cos(sink), -sin(sink), sin(turn) * cos(sink)); }
        return p; }
      vec3 flyAt, flyN;`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        { float seed = fract(dot(modelMatrix[3].xz, vec2(0.137, 0.271))) * 31.0, s = clamp(position.x, 0.0, ${n(long)}); vAlong = s / ${n(long)}; vec3 o = fly(s, ${bands ? '0.0' : 'position.y'}, seed), t = fly(s + 0.06, ${bands ? '0.0' : 'position.y'}, seed) - o;
          ${bands ? 'vec3 T = normalize(t), S = normalize(cross(T, vec3(0.0, 1.0, 0.0))), U = cross(S, T); flyAt = o + U * position.y + S * position.z; flyN = normalize(U * normal.y + S * normal.z);'
            : 'vec3 u = vec3(0.0, 0.08, 0.0) + fly(s, position.y + 0.08, seed) - o; flyAt = o + vec3(0.0, position.y, 0.0); flyN = normalize(cross(t, u));'} objectNormal = flyN; }`)
      .replace('#include <begin_vertex>', 'vec3 transformed = flyAt;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vAlong;'); if (bands) s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', `if (mod(floor(vAlong * ${n(bands)} * 0.999), 2.0) > 0.5) diffuseColor.rgb = vec3(0.86, 0.85, 0.81);`);
  }, `flying ${long} ${tall} ${bands}`));
}
export function cloth(color, pin, map = null, way = 'both') {
  const m = new MeshStandardMaterial({ color, roughness: 0.82, side: DoubleSide, map });
  return hazy(m, (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
      uniform float uTime, uWind, uFlutter; uniform vec2 uBlow; varying vec3 vPlain;
      uniform sampler2D uNoise; float cG(vec2 p){ return textureLod(uNoise, p / 32.0, 0.0).g; }
      // two layers that slide over each other: together they change all the time (as a formula this took seconds to compile)
      float cN(vec3 p){ float a = cG(p.xy + p.z * vec2(0.7, -0.45)), b = cG(vec2(-p.y, p.x) + vec2(5.3, 11.7) + p.z * vec2(-0.5, 0.85)); return clamp(0.5 + (a + b - 1.0) * 0.85, 0.0, 1.0); }
      float cW(vec3 p){ // how far the wind lifts the cloth here, about -1 to 1
        float along = dot(p.xz, uBlow), side = dot(p.xz, vec2(-uBlow.y, uBlow.x)), gust = 0.35 + 1.1 * smoothstep(0.25, 0.8, cN(vec3(along * 0.16 - uFlutter * 0.11, side * 0.12, uTime * 0.13 + 7.0)));
        float belly = cN(vec3(along * 0.75 - uFlutter * 0.21, side * 0.6 + p.y * 0.7, uFlutter * 0.17)) * 2.0 - 1.0, bend = cN(vec3(p.xz * 0.45, uFlutter * 0.12 + 31.0)) * 2.4;
        float folds = cN(vec3(along * 2.3 - uFlutter * 0.6 + bend, side * 1.0 + p.y * 2.0, uFlutter * 0.35 + 3.0)) * 2.0 - 1.0;
        return gust * (1.15 * belly + (0.18 + 0.5 * uWind) * folds); }`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        float cK; vPlain = normalMatrix * normal; { cK = (${pin}) * (0.016 + 0.095 * uWind); vec3 a = normalize(abs(normal.y) > 0.9 ? vec3(1.0, 0.0, 0.0) : cross(vec3(0.0, 1.0, 0.0), normal)), b = cross(normal, a), at = (modelMatrix * vec4(position, 1.0)).xyz; mat3 turn = mat3(modelMatrix);
          float o = cW(at), e = 0.07; vec2 g = cK / e * vec2(cW(at + turn * a * e) - o, cW(at + turn * b * e) - o); g /= max(1.0, length(g) * 2.2); objectNormal = normalize(objectNormal - a * g.x - b * g.y); cK *= ${way === 'out' ? 'max(0.0, 0.55 + 0.75 * o)' : 'o'}; }`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        transformed += normal * cK;`);
    // from below, folds catch no sun: it would come through the cloth as jagged streaks of light
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vPlain;').replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nif (!gl_FrontFacing) normal = -normalize(vPlain);');
  }, pin + way);
}
