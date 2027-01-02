// The interactive picture: draws the world and the gear, and handles looking around, moving,
// turning and stacking. It knows nothing about the panels; app.js passes the kit in and listens.
import {
  AdditiveBlending, Box3, BoxGeometry, ConeGeometry, DoubleSide, Group, MathUtils, Mesh, MeshBasicMaterial,
  OrbitControls, PCFShadowMap, PerspectiveCamera, Plane, PlaneGeometry, Raycaster, RingGeometry, Scene, ShaderMaterial,
  SphereGeometry, SpotLight, Vector2, Vector3, WebGLRenderer, WebGLRenderTarget, DirectionalLight, HemisphereLight, Color, Matrix4,
} from '/vendor/three/three.min.mjs';
import { createShades } from './shade.js';
import { CASTS, indoor, painted, paintedMoving, setLamps, shadersOf, shared } from './materials.js';
import { CAR, GLASS, haloMat, headMat, lamps, model, screenMaterials, statusMat, structure, tailMat } from './models.js';
import { createCables } from './cables.js';
import { createContainer } from './container.js';
import { createDrive } from './drive.js';
import { CONTAINER } from './pack.js';
import { aim, AIM, createWorld } from './world.js';
import { before, PLACES } from './land.js';
import { WEATHER } from './climate.js';
import { createJudge, guess, TOP } from './quality.js';
import { createPicture } from './lens.js';
import { frame as filmFrame, shots } from './film.js';

const REACH = 17; // how far from the middle gear may stand, in metres
const turned = (x, y, z) => { const [a, b] = aim(x, z); return [a, y, b]; };
const from = (place, d, s, y) => { const [a, b] = before(place, d, s); return [a, y, b]; }; // metres ahead, to the right, up
// The container stands on the left behind the gear, as seen in the first view of each place.
const containerAt = (place) => { const [x, , z] = from(place, 21, -5.3, 0); return { x, z, r: 0.5 + Math.PI - AIM - PLACES[place].look }; };
// The first view holds still and shows everything at once: the sunrise on the left, the gear in the middle, the launch rail on the right.
// Upright screens are too narrow for that and show gear and rail.
const VIEWS = { setup: (place) => ({ p: from(place, -8, 1, 5), t: from(place, 12, 0.6, 4.1) }), upright: (place) => ({ p: from(place, -13, -5, 6.4), t: from(place, 12, 1.5, 3.4) }) };
const WIDE = Math.tan(31 * Math.PI / 180); // half of what the picture shows from left to right, at least
const { clamp, lerp } = MathUtils;

/** on.step announces what comes next on the loading screen, and lets the browser breathe. */
export async function createStage(canvas, on) {
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const coarse = matchMedia('(pointer: coarse)').matches;
  const renderer = new WebGLRenderer({ canvas, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = PCFShadowMap; renderer.shadowMap.autoUpdate = false;
  renderer.debug.checkShaderErrors = false; // asking for errors makes the page wait for every single shader; set it to true while working on one
  const scene = new Scene(), camera = new PerspectiveCamera(38, 1, 0.08, 24000);
  const world = await createWorld(scene, renderer, on.step, camera); await on.step('lens');
  const controls = new OrbitControls(camera, canvas);
  Object.assign(controls, { enableDamping: true, dampingFactor: 0.07, minDistance: 1.1, maxDistance: 42, maxPolarAngle: 1.53, zoomSpeed: 0.8, rotateSpeed: 0.62, panSpeed: 0.7, zoomToCursor: false });
  camera.position.set(...VIEWS.setup('site').p); controls.target.set(...VIEWS.setup('site').t);

  const known = renderer.getContext().getExtension('WEBGL_debug_renderer_info'), gpu = known ? renderer.getContext().getParameter(known.UNMASKED_RENDERER_WEBGL) : '';
  const wanted = on.quality?.() ?? {}, judge = createJudge(wanted.fixed !== undefined ? { small: coarse, level: wanted.fixed, fixed: true, fit: wanted.fit } : { small: coarse, level: wanted.level ?? guess({ gpu, coarse, tablet: Math.min(screen.width, screen.height) >= 700, cores: navigator.hardwareConcurrency, memory: navigator.deviceMemory }), fit: wanted.fit });
  const picture = createPicture(renderer, scene, camera, judge.q.samples), lens = { u: picture.lens }, film = { u: picture.last }, bloom = picture.bloom; picture.moon = world.moon;

  // --- Items ---
  const items = new Map(), gear = new Group(); scene.add(gear);
  // the soft dark under everything; black, because any colour of its own would glow at night
  const shade = new ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uA: { value: 0.46 } }, vertexShader: 'varying vec2 vP; attribute vec2 aSize; varying vec2 vS; void main(){ vS = aSize; vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: 'uniform float uA; varying vec2 vP, vS; void main(){ vec2 q = abs(vP) - vS; float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0); float a = uA * pow(1.0 - smoothstep(-0.05, 0.16, d), 1.6); gl_FragColor = vec4(0.0, 0.0, 0.0, a); }' });
  const shadeCar = shade.clone(); shadeCar.uniforms.uA.value = 0.9; const shadeCache = new Map();
  function contact(w, d, m_ = shade) {
    const key = `${w.toFixed(2)}x${d.toFixed(2)}`;
    if (!shadeCache.has(key)) { const g = new PlaneGeometry(w + 0.36, d + 0.36).rotateX(-Math.PI / 2), n = g.attributes.position.count, a = g.attributes.uv.clone(); for (let i = 0; i < n; i++) a.setXY(i, w / 2, d / 2); g.setAttribute('aSize', a); shadeCache.set(key, g); }
    const m = new Mesh(shadeCache.get(key), m_); m.position.y = 0.006; m.renderOrder = 1; return m;
  }
  // the same, wide and soft, around the container and under the tent: where less of the sky reaches the ground. It counts most when no sun throws shadows (see `rim` in site.js)
  const pools = [];
  function pool(w, d, m, clear, soft) {
    const g = new PlaneGeometry(w + 2 * m, d + 2 * m).rotateX(-Math.PI / 2), u = { uA: { value: clear } }, q = new Mesh(g, new ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8, uniforms: u, vertexShader: 'varying vec2 vP; void main(){ vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: `uniform float uA; varying vec2 vP; void main(){ vec2 q = abs(vP) - vec2(${(w / 2).toFixed(3)}, ${(d / 2).toFixed(3)}); float e = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0), a = 1.0 - smoothstep(${(-m * 0.4).toFixed(3)}, ${m.toFixed(3)}, e); gl_FragColor = vec4(0.0, 0.0, 0.0, uA * a * a); }` }));
    q.position.y = 0.008; q.renderOrder = 1; pools.push({ u, clear, soft }); return q;
  }
  const hitMat = new MeshBasicMaterial({ visible: false });
  const cones = new ShaderMaterial({ transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending, uniforms: { uK: { value: 0 } }, vertexShader: 'varying float vT; varying vec3 vN, vV; void main(){ vT = uv.y; vec4 m = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-m.xyz); gl_Position = projectionMatrix * m; }', fragmentShader: 'uniform float uK; varying float vT; varying vec3 vN, vV; void main(){ float f = pow(clamp(abs(dot(vN, vV)), 0.0, 1.0), 1.8); gl_FragColor = vec4(vec3(1.0, 0.9, 0.72) * uK * f * pow(max(vT, 0.0), 2.2), 1.0); }' });
  const coneGeo = new ConeGeometry(2.6, 6.5, 40, 1, true).translate(0, -3.25, 0).rotateX(-Math.PI / 2);

  function make(it, type) {
    const g = model(it.t, it.n || 0, type.own ? type : null);
    g.userData.item = it; it.g = g; it.type = type; it.y = 0; it.lift = 0;
    const b = new Box3(); g.updateMatrixWorld(true); g.traverse((m) => { if (m.isMesh && !m.userData.blur) b.expandByObject(m); });
    const s = b.getSize(new Vector3()), c = b.getCenter(new Vector3()); it.size = s;
    const hit = new Mesh(new BoxGeometry(Math.max(s.x, 0.16), Math.max(s.y, 0.12), Math.max(s.z, 0.16)), hitMat); hit.position.copy(c); hit.userData.hit = it; g.add(hit); it.hit = hit;
    it.body = g.children.filter((c) => c !== hit); it.contact = null;
    if (it.t === 'tent') g.add(pool(4.3, 2.8, 1.1, 0.06, 0.44)); if (it.t === 'pickup') g.add(g.userData.shade = contact(1.75, 4.9, shadeCar)); else if (!type.shade) g.add(it.contact = contact(type.head || type.lamp || it.t === 'speaker' ? 0.3 : Math.min(s.x, 1.9), type.head || type.lamp || it.t === 'speaker' ? 0.3 : it.t === 'drone' ? 0.6 : Math.min(s.z, 0.9)));
    it.parts = { spin: [], fly: null, cone: null, foot: null, level: null };
    g.traverse((m) => { if (m.userData.spin) it.parts.spin.push(m); if (m.userData.live === 'fly') { it.parts.fly = m; m.traverse((q) => { if (q.material === painted) q.material = paintedMoving; }); } if (m.userData.live === 'foot') it.parts.foot = m; if (m.userData.live === 'level') it.parts.level = m; });
    if (type.lamp) { const cone = new Mesh(coneGeo, cones); cone.position.set(0, it.t === 'panel' ? 1.78 : 2.05, 0.05); cone.rotation.x = 0.24; cone.userData.blur = true; g.add(cone); it.parts.cone = cone; }
    if (it.t === 'pickup') { const two = new Group(); for (const x of [-0.74, 0.74]) { const c = new Mesh(coneGeo, cones); c.position.set(x, 0.87, 2.62); c.rotation.x = 0.05; c.scale.set(0.62, 0.5, 1.15); c.userData.blur = true; two.add(c); } g.add(two); it.parts.cone = two; }
    gear.add(g);
  }

  // --- Things that stick to the car. it.m = place and direction on the car: [x, y, z, nx, ny, nz] ---
  const cars = () => [...items.values()].filter((i) => i.t === 'pickup'), up1 = new Vector3(0, 1, 0), tmpA = new Vector3(), tmpB = new Vector3();
  const closest = (it) => cars().sort((a, b) => Math.hypot(a.x - it.x, a.z - it.z) - Math.hypot(b.x - it.x, b.z - it.z))[0];
  const spin = (v, r) => v.applyAxisAngle(up1, r), surface = (h) => (h.object.material === GLASS ? 'glass' : h.object.material === CAR ? 'steel' : 'other');
  function onCar(car, h) { const p = spin(h.point.clone().sub(tmpA.set(car.x, car.y, car.z)), -car.r), n = spin(h.face.normal.clone().transformDirection(h.object.matrixWorld), -car.r); return [p.x, p.y, p.z, n.x, n.y, n.z].map((v) => Math.round(v * 1000) / 1000); }
  /** Moves a point near the car onto its surface. */
  function snap(car, m) { car.g.updateMatrixWorld(true); const n = spin(new Vector3(m[3], m[4], m[5]), car.r).normalize(), p = spin(new Vector3(m[0], m[1], m[2]), car.r).add(tmpA.set(car.x, car.g.position.y, car.z)); const h = new Raycaster(p.addScaledVector(n, 0.45), n.clone().negate(), 0, 1.2).intersectObjects(car.body, true)[0]; if (!h) return m; const q = onCar(car, h); q[1] += car.y - car.g.position.y; return q; }
  function stickTo(it) {
    const foot = it.parts.foot, head = it.parts.level, n = tmpB.set(0, 1, 0); if (it.contact) it.contact.visible = !it.m;
    if (it.m) { const car = it.rest, p = spin(new Vector3(...it.m.slice(0, 3)), car.r); it.x = car.x + p.x; it.z = car.z + p.z; it.y = car.y + p.y; n.set(...it.m.slice(3)); spin(n, car.r - it.r); }
    foot.quaternion.setFromUnitVectors(up1, n.normalize()); head.position.copy(n).multiplyScalar(0.1);
  }

  /** What carries an item at this spot: a table, a tripod, or the ground. */
  const holds = (o) => o.type.head || o.type.top?.[2] || o.type.bed; // the height at which something carries others
  const BED = { x: 0.76, back: -2.56, front: -0.6 }, inCar = (car, x, z) => { const c = Math.cos(car.r), s = Math.sin(car.r), dx = x - car.x, dz = z - car.z; return [dx * c - dz * s, dx * s + dz * c]; };
  /** Is this place in the bed of a car, and does the thing fit there? */
  function loaded(it) { if (it.type.big || it.type.shade || it.type.top || it.type.stick || it.type.mount || it.parts.fly || Math.min(it.size.x, it.size.z) > 1.3 || Math.max(it.size.x, it.size.z) > 1.9) return null; return cars().find((c) => { const [x, z] = inCar(c, it.x, it.z); return Math.abs(x) < BED.x && z > BED.back && z < BED.front; }) || null; }

  // --- Solid things: the car, the container and the socket box. Nothing goes through them ---
  const box = (x, z, r, w, l, o) => ({ x, z, r, w, l, o });
  const shell = (it) => (it.type.big ? box(it.x, it.z, it.r, 1.02, 2.74, it) : it.type.head || it.type.lamp || it.type.shade ? box(it.x, it.z, it.r, Math.min(0.34, it.size.x * 0.36), Math.min(0.34, it.size.z * 0.36), it) : box(it.x, it.z, it.r, it.size.x / 2, it.size.z / 2, it));
  function solids(it) {
    const C = containerAt(world.place || 'site'), l = [box(C.x + 0.5 * Math.cos(C.r), C.z - 0.5 * Math.sin(C.r), C.r, CONTAINER.l / 2 + 0.62, CONTAINER.w / 2 + 0.45)]; l.push(box(lamp20.position.x, lamp20.position.z, 0, 0.5, 0.5)); if (cabinet.visible) l.push(box(cabinet.position.x, cabinet.position.z, cabinet.rotation.y, 0.38, 0.22));
    for (const o of items.values()) { if (o === it || (it && o.rest === it) || o.m) continue; if (o.type.big) l.push(shell(o)); else if (it?.type.big && !o.rest) { if (o.type.shade) for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, -1], [0, 1]]) { const c = Math.cos(o.r), n = Math.sin(o.r), X = a * (o.size.x / 2 - 0.12), Z = b * (o.size.z / 2 - 0.12); l.push(box(o.x + X * c + Z * n, o.z - X * n + Z * c, o.r, 0.06, 0.06)); } else l.push(shell(o)); } } return l;
  }
  /** Where gear stands on the ground: no stones and plants there. */
  const footprints = () => { const C = containerAt(world.place || 'site'); return [box(C.x + 0.5 * Math.cos(C.r), C.z - 0.5 * Math.sin(C.r), C.r, 3.9, 1.9), box(lamp20.position.x, lamp20.position.z, 0, 0.5, 0.5), ...[...items.values()].filter((i) => !i.m && !i.rest).map((i) => box(i.x, i.z, i.r, i.size.x / 2 + 0.05, i.size.z / 2 + 0.05))]; };
  /** Moves a box out of everything solid, by the shortest way: it slides along what it touches. */
  function clear(a, list) {
    for (let round = 0; round < 5; round++) { let hit = false; for (const b of list) { const dx = a.x - b.x, dz = a.z - b.z; if (Math.hypot(dx, dz) > Math.hypot(a.w, a.l) + Math.hypot(b.w, b.l)) continue; let best = 1e9, nx = 0, nz = 0, apart = false;
      for (const [q, turn] of [[a, 0], [a, 1], [b, 0], [b, 1]]) { const c = Math.cos(q.r), s = Math.sin(q.r), ux = turn ? s : c, uz = turn ? c : -s, reach = (o) => o.w * Math.abs(ux * Math.cos(o.r) - uz * Math.sin(o.r)) + o.l * Math.abs(ux * Math.sin(o.r) + uz * Math.cos(o.r)), d = dx * ux + dz * uz, over = reach(a) + reach(b) - Math.abs(d); if (over <= 0) { apart = true; break; } if (over < best) { best = over; const g = d < 0 ? -1 : 1; nx = ux * g; nz = uz * g; } }
      if (!apart) { hit = true; a.x += nx * (best + 0.004); a.z += nz * (best + 0.004); } } if (!hit) break; } return a;
  }
  /** Keeps an item that is being moved out of solid things; what lies in the bed or on a table is not in the way. */
  function keepClear(it) { if (it.type.stick || it.type.mount && !it.type.big || loaded(it) || (it.type.small && support(it))) return; const a = clear(shell(it), solids(it)); it.x = a.x; it.z = a.z; }

  function support(it) {
    const bed = loaded(it); if (bed) return bed; if (!it.type.small) return null;
    let best = null;
    for (const o of items.values()) {
      if (o === it || o.rest === it) continue;
      const dx = it.x - o.x, dz = it.z - o.z;
      if (o.type.top) { const c = Math.cos(o.r), s = Math.sin(o.r), lx = dx * c - dz * s, lz = dx * s + dz * c; if (Math.abs(lx) < o.type.top[0] / 2 && Math.abs(lz) < o.type.top[1] / 2) best = best?.type.head ? best : o; }
      if (o.type.head && it.type.mount && Math.hypot(dx, dz) < 0.34 && ![...items.values()].some((q) => q !== it && q.rest === o)) best = o;
    }
    return best;
  }
  function settle(it, quick) {
    if (it.type.stick) { const car = it.m && closest(it); if (car) { it.rest = car; if (!it.snapped) { it.m = snap(car, it.m); it.snapped = true; } stickTo(it); return place(it, quick); } it.m = null; stickTo(it); }
    const s = support(it); it.rest = s; if (s?.type.head) { it.x = s.x; it.z = s.z; }
    it.y = (s ? s.y : world.height(it.x, it.z)) + (s ? holds(s) : 0);
    place(it, quick);
  }
  function place(it, quick) { it.g.position.x = it.x; it.g.position.z = it.z; it.g.rotation.y = it.r; if (quick) it.g.position.y = it.y; dirty.shadow = true; wake(); }
  const riders = (it) => [...items.values()].filter((o) => o.rest === it);

  // --- Selection ring with a handle for turning ---
  const lime = new MeshBasicMaterial({ color: '#a6e22e', transparent: true, opacity: 0.95, depthTest: false }), ringG = new Group(); ringG.visible = false; scene.add(ringG);
  const ringM = new Mesh(new RingGeometry(0.975, 1, 72).rotateX(-Math.PI / 2), lime), knob = new Mesh(new SphereGeometry(1, 20, 14), lime), knobHit = new Mesh(new SphereGeometry(1, 8, 6), hitMat);
  ringM.renderOrder = knob.renderOrder = 9; ringG.add(ringM, knob, knobHit);
  let selected = null, locked = false;
  function setLock(yes) { locked = yes; knob.visible = knobHit.visible = !yes; canvas.style.cursor = ''; wake(); }
  function select(it, quiet) { selected = it || null; ringG.visible = !!it; if (it) { const r = Math.max(it.type.r || Math.max(it.size.x, it.size.z) / 2, 0.14) * 1.18 + 0.04; ringG.userData.r = r; ringM.scale.set(r, 1, r); } if (!quiet) on.select?.(it); wake(); }

  // --- Lamps ---
  const spot = (color, reach, angle, soft, shadow) => { const s = new SpotLight(color, 0, reach, angle, soft, 1.7); s.castShadow = shadow; s.shadow.mapSize.setScalar(1024); s.shadow.bias = -0.0006; s.shadow.normalBias = 0.02; s.shadow.autoUpdate = false; s.shadow.camera.near = 0.3; s.shadow.camera.far = 24; scene.add(s, s.target); return s; }; // they stay visible and go dark instead: see lights_fragment_begin in materials.js
  const spots = [0, 1].map(() => spot('#ffeccb', 26, 0.6, 1, true)), work = spot('#ffeccb', 22, 0.64, 0.7, true), beam = spot('#fff0d2', 40, 0.62, 0.85, true); // the beam of both headlights together
  let powered = true, lampK = 0, lampGoal = 0; const own = new Map(), small = [];
  const SCREENS = ['#ff9a62', '#f0a274', '#58b8a8'], tint = (c) => new Color(c), SCREEN = SCREENS.map(tint), RED = tint('#ff2214'), WARM = tint('#ffeccb');
  /** Works out where the lamps stand and whether they should burn; `level` then fades them in or out. */
  function relight() {
    const el = world.info.el; lampGoal = el < 4 || world.info.density > 0.005 ? 1 : 0; const bright = el < 4 ? 1 : 1.6, list = [...items.values()].filter((i) => i.type.lamp);
    spots.forEach((s, i) => { const it = list[i]; own.set(s, it && powered ? (it.t === 'panel' ? 15 : 24) * bright : 0); if (!it) return; const c = Math.cos(it.r), n = Math.sin(it.r), h = it.t === 'panel' ? 1.78 : 2.05; s.position.set(it.x + n * 0.1, it.y + h, it.z + c * 0.1); s.target.position.set(it.x + n * 4.2, it.y + 0.1, it.z + c * 4.2); s.target.updateMatrixWorld(); });
    own.set(work, powered ? 50 * bright : 0); own.set(beam, cars().length ? 46 * bright : 0); for (const m of screenMaterials) if (m) m.emissiveIntensity = powered ? lerp(0.62, 1.5, clamp((el + 6) / 14, 0, 1)) : 0;
    const dark = Math.max(clamp((2 - el) / 8, 0, 1), clamp(world.info.density * 60, 0, 0.6)); headMat.emissiveIntensity = lerp(0.15, 7, dark); tailMat.emissiveIntensity = lerp(0.35, 1.0, dark); level();
  }
  function level() { // all lamps are switched together, so the shaders only have to be built for on and off
    const onNow = lampK > 0.004 && gear.visible, lamp = powered ? lampK : 0; for (const s of [...spots, work, beam]) s.intensity = onNow ? own.get(s) * lampK : 0; lamps[0].emissiveIntensity = 9 * lamp; lamps[1].emissiveIntensity = 4 * lamp; indoor.value.y = view === 'container' ? 0 : 0.06 * lamp;
    cones.uniforms.uK.value = lampK * clamp(0.012 + world.info.density * 9 + world.info.dust * 0.03 + world.info.rain * 0.03, 0, 0.13) * (world.info.el < 4 ? 1 : 0.5); for (const it of items.values()) if (it.parts.cone) it.parts.cone.visible = onNow && (powered || it.t === 'pickup');
  }
  // The lamps of the site: the most noticeable ones light their surroundings. They change softly while the camera moves, at a cut at once.
  let fixedAt = 0, fixedFor = null; const tints = {};
  function fixed(night) {
    const o = world.origin, p = camera.position, dt = Math.max(0, clock - fixedAt), key = reel ? reel.n : world.place, jump = key !== fixedFor; fixedAt = clock; fixedFor = key;
    for (const l of world.lights) l.rank = l.power / ((l.at[0] + o.x - p.x) ** 2 + (l.at[1] + o.y - p.y) ** 2 + (l.at[2] + o.z - p.z) ** 2 + 120); const best = [...world.lights].sort((a, b) => b.rank - a.rank); // rank: how bright it is about where one looks from
    best.forEach((l, i) => { const to = i < judge.q.lights && l.rank > 0.0006 ? 1 : 0; l.k = jump ? to : lerp(l.k, to, 1 - Math.exp(-dt * 3)); }); best.filter((l) => l.k > 0.02).sort((a, b) => b.k - a.k).slice(0, 8).forEach((l) => small.push({ at: new Vector3(l.at[0] + o.x, l.at[1] + o.y, l.at[2] + o.z), to: l.dir ||= new Vector3(...l.to).normalize(), color: tints[l.colour] ||= new Color(l.colour), power: l.power * l.k * night, size: l.size, tile: l.tile }));
  }
  // The four lamps that matter most around the gear throw shadows, and walkers go around what was put down. Both wait until nothing is being moved any more.
  const shades = createShades(renderer, scene, (g) => g === gear || g === box20.group || g === lamp20 || g === cables.group); let settleAt = 0;
  function settled1() {
    settleAt = 0; const o = world.origin, near = world.lights.map((l) => ({ l, k: l.power / ((l.at[0] + o.x) ** 2 + (l.at[1] + o.y) ** 2 + (l.at[2] + o.z) ** 2 + 400) })).filter((q) => q.l.power > 20).sort((a, b) => b.k - a.k).slice(0, CASTS).map((q) => q.l);
    for (const l of world.lights) l.tile = near.indexOf(l); shades.change(near, o); world.avoid(footprints().map((b) => [b.x - o.x, b.z - o.z, b.w, b.l, b.r]));
  }
  function castShades(all) { const i = world.info; shades.update(world.sun.userData.dir, world.sun.intensity > 0.02 && i.gloom > 0.012, i.el < 3, all); }
  const nose = new Vector3(), off = new Vector3();
  /** Before every picture: the small lights, and the headlights of a car that may be driving. */
  function shineOn() {
    small.length = 0; const night = clamp((3 - world.info.el) / 9, 0, 1), put = (it, x, y, z, dz, color, power, size) => { small.push({ at: new Vector3(x, y, z).applyMatrix4(it.g.matrixWorld), to: dz ? new Vector3(0, 0, dz).transformDirection(it.g.matrixWorld) : null, color, power: power * night, size }); };
    if (night > 0.01 && gear.visible) {
      let lampsSeen = 0; for (const it of items.values()) {
        if (it.t === 'pickup') for (const x of [-0.875, 0.875]) put(it, x, 0.92, -2.72, -1, RED, 0.3, 0.3);
        else if (it.parts.fly) put(it, 0, it.parts.fly.position.y + 0.06, -0.12, 0, statusMat.emissive, 0.07 * shine, 0.12);
        else if (powered && it.t === 'monitor') put(it, 0, it.size.y * 0.62, 0.06, 1, SCREEN[(it.n || 0) % 3], 0.42, 0.26);
        else if (powered && it.t === 'laptop') put(it, 0, it.size.y * 0.6, 0, 1, SCREEN[2], 0.2, 0.18);
        else if (powered && it.type.lamp && ++lampsSeen > spots.length) put(it, 0, 1.9, 0.2, 1, WARM, 9 * lampK, 0.3);
      }
      small.sort((a, b) => b.power - a.power); small.length = Math.min(small.length, 10); if (view === 'setup') fixed(night);
    }
    camera.updateMatrixWorld(); setLamps(small, camera);
    const car = cars()[0]; if (car && beam.intensity) { nose.set(0, 0.87, 2.66).applyMatrix4(car.g.matrixWorld); if (nose.distanceToSquared(beam.position) > 1e-6) { beam.position.copy(nose); dirty.shadow = true; } beam.target.position.copy(off.set(0, 0.25, 12).applyMatrix4(car.g.matrixWorld)); beam.target.updateMatrixWorld(); }
  }

  // --- Cables, and the site's own socket box ---
  const cables = createCables(world.height), cabinet = structure((b, k) => { b.add(k.box(0.7, 1.15, 0.38, 0.03), k.C.light, 0, 0.66, 0); b.add(k.box(0.74, 0.06, 0.42, 0.02), k.C.grey, 0, 1.25, 0); b.add(k.box(0.6, 0.1, 0.3, 0.02), k.mat('#8f8779', 0.9), 0, 0.05, 0); for (let i = 0; i < 3; i++) { b.add(k.cyl(0.045, 0.04), k.C.blue, -0.18 + i * 0.18, 0.35, 0.2, Math.PI / 2); } b.add(k.box(0.22, 0.19, 0.01, 0.004), k.C.yellow, 0.12, 0.92, 0.195); });
  cabinet.position.set(...turned(7.8, 0, 0.6)); cabinet.rotation.y = -0.6 - AIM; cabinet.visible = false; scene.add(cables.group, cabinet);
  const recable = () => cables.rebuild([...items.values()], cabinet.visible ? { x: cabinet.position.x, z: cabinet.position.z, y: 0, r: cabinet.rotation.y, t: 'cabinet', type: {} } : null);

  // --- Container ---
  const box20 = createContainer(() => wake()); scene.add(box20.group);
  // A work light in front of its open doors: it lights the lettered side, the doors and, through the opening, a part of the inside.
  const lampAt = [6.6, -3.0], lamp20 = model('light'); scene.add(lamp20);
  const putBox = (place) => { const C = containerAt(place), to = (x, y, z) => box20.group.localToWorld(new Vector3(x, y, z)); box20.group.position.set(C.x, 0, C.z); box20.group.rotation.y = C.r; box20.group.updateMatrixWorld(); const p = to(lampAt[0], 0, lampAt[1]), t = to(2.2, 1.05, -0.6); p.y = world.place ? world.height(p.x, p.z) : 0; lamp20.position.copy(p); lamp20.rotation.y = Math.atan2(t.x - p.x, t.z - p.z); work.position.set(p.x, p.y + 2.05, p.z).addScaledVector(t.clone().sub(p).setY(0).normalize(), 0.12); work.target.position.copy(t); work.target.updateMatrixWorld(); }; putBox('site');
  box20.group.add(box20.light, pool(5.9, 2.3, 1.3, 0.34, 0.68)); const load = box20.load;
  let depth = 2; const inBox = (x, y, z) => { scene.updateMatrixWorld(); return box20.group.localToWorld(new Vector3(x, y, z)).toArray(); };
  // In a storm or in rain somebody closes the container: one door, then the other, each falls shut and springs back a little. Afterwards they open again, slowly.
  let shutting = 0, shut = false; const bad = (w) => (WEATHER[w].wind || 0) >= 45;
  const leaf = (t) => { const u = clamp(t, 0, 1); if (!shut) return u * u * (3 - 2 * u); const v = clamp(t / 0.72, 0, 1), w = clamp((t - 0.72) / 0.28, 0, 1); return 1 - v * v + 0.05 * Math.sin(Math.PI * w); };
  function doors(dt, weather) { // dt: null puts them right at once
    if (bad(weather) !== shut) { shut = !shut; shutting = 0; } const long = shut ? 2.6 : 4.2; if (shutting >= long + 1) return; shutting = dt === null ? long + 1 : shutting + Math.min(dt, 0.1); const side = (wait) => leaf((shutting - wait) / (long - 0.6)); box20.swing(side(0.6), side(0)); if (dt !== null) { dirty.door = dirty.sun = true; wake(200); }
  }
  function setLoad(plan) { box20.setLoad(plan); depth = clamp(plan.length || 2, 1.6, CONTAINER.l); dirty.shadow = true; wake(); }

  // --- Camera moves ---
  let view = 'setup', move = null; const kept = {};
  const first = () => VIEWS[camera.aspect < 1 ? 'upright' : 'setup'](world.place || 'site');
  function show(next, instant) {
    if (next === view && !instant) return;
    if (next !== view) kept[view] = { p: camera.position.toArray(), t: controls.target.toArray() }; view = next; picture.forget();
    const inside = view === 'container'; gear.visible = cables.group.visible = !inside; box20.open(inside); lamp20.visible = !inside; box20.light.intensity = inside ? 9 : 0; if (inside) select(null);
    let v = kept[view] || first(); if (inside) { const x = -CONTAINER.l / 2 + depth / 2, d = 2.7 + depth * 0.55; v = { p: inBox(x + d * 0.42, 1.95, d), t: inBox(x + 0.1, 0.82, 0) }; } // the load fills the picture
    if (camera.aspect < 1 && inside) { const t = new Vector3(...v.t), d = new Vector3(...v.p).sub(t).multiplyScalar(1.75); v = { p: t.clone().add(d).toArray(), t: v.t }; }
    if (instant || still.matches) { camera.position.set(...v.p); controls.target.set(...v.t); } else move = { t: 0, a: camera.position.clone(), b: new Vector3(...v.p), c: controls.target.clone(), d: new Vector3(...v.t) };
    relight(); level(); dirty.shadow = true; wake();
  }

  /** Back to the first view of the gear. */
  function home() { if (view !== 'setup') return; kept.setup = null; const v = first(); move = { t: 0, a: camera.position.clone(), b: new Vector3(...v.p), c: controls.target.clone(), d: new Vector3(...v.t) }; wake(); }
  /** Mouse layouts. The left button always turns the view and the right one always moves it; they
      differ in the middle button. With Shift, Ctrl or Cmd, turning and moving swap (OrbitControls). */
  function setMouse(layout, reverse) { const TURN = 0, PAN = 2; controls.mouseButtons = { LEFT: TURN, MIDDLE: layout === 'fusion' ? PAN : TURN, RIGHT: PAN }; controls.zoomSpeed = reverse ? -0.8 : 0.8; }
  let middle = 0; canvas.addEventListener('mousedown', (e) => { if (e.button !== 1) return; e.preventDefault(); if (e.timeStamp - middle < 380) home(); middle = e.timeStamp; }); canvas.addEventListener('auxclick', (e) => e.preventDefault());

  // --- Pointer: pick, drag, turn ---
  const ray = new Raycaster(), at = new Vector2(), plane = new Plane(new Vector3(0, 1, 0)), hitP = new Vector3(); let act = null;
  const aim = (e) => { const b = canvas.getBoundingClientRect(); at.set((e.clientX - b.left) / b.width * 2 - 1, -(e.clientY - b.top) / b.height * 2 + 1); ray.setFromCamera(at, camera); };
  function pick() {
    const hits = ray.intersectObjects([...items.values()].filter((i) => !i.type.shade && !i.type.big).map((i) => i.hit), false);
    if (hits.length) { const d = hits[0].distance; return hits.filter((h) => h.distance < d + 1.2).sort((a, b) => (a.object.userData.hit.type.r - b.object.userData.hit.type.r) || a.distance - b.distance)[0].object.userData.hit; }
    const large = [...items.values()].filter((i) => i.type.shade || i.type.big).map((i) => [i, ray.intersectObjects(i.body, true)[0]?.distance]).filter(([, d]) => d).sort((a, b) => a[1] - b[1]); if (large.length) return large[0][0];
    return null;
  }
  /** Is the pointer on the turning handle? From far away it can lie over its own gear; then the nearer centre wins. */
  function onKnob() {
    if (!selected || locked || !ray.intersectObject(knobHit).length) return false; if (pick() !== selected) return true;
    const far = (o, up) => { o.getWorldPosition(tmpA); tmpA.y += up; tmpA.project(camera); return Math.hypot((tmpA.x - at.x) * camera.aspect, tmpA.y - at.y); }; return far(knob, 0) < far(selected.g, Math.min(selected.size.y / 2, 1));
  }
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button || act) return; aim(e); wake(); on.touch?.();
    if (view === 'container') { const h = ray.intersectObjects(load.children, true).find((q) => q.object.userData.box); on.box?.(h?.object.userData.box || null, e); return; }
    if (onKnob()) { act = { mode: 'turn', it: selected, id: e.pointerId }; plane.constant = -selected.y; }
    else {
      const it = pick(); act = { mode: it && it === selected && !locked ? 'press' : 'tap', it, id: e.pointerId, x: e.clientX, y: e.clientY };
      if (act.mode === 'press') { plane.constant = -it.y; if (ray.ray.intersectPlane(plane, hitP)) act.off = [it.x - hitP.x, it.z - hitP.z]; else act.mode = 'tap'; }
    }
    if (act.mode === 'press' || act.mode === 'turn') { controls.enabled = false; canvas.setPointerCapture(e.pointerId); }
  }, { capture: true });
  canvas.addEventListener('pointermove', (e) => {
    if (!act) { if (e.pointerType === 'mouse' && view === 'setup' && !e.buttons) { aim(e); const over = pick(); canvas.style.cursor = !locked && (onKnob() || (over && over === selected)) ? 'grab' : over ? 'pointer' : ''; } return; }
    if (e.pointerId !== act.id) { if (act.mode === 'tap') act.it = undefined; return; }
    if (act.mode === 'tap' || act.mode === 'press') { if (Math.hypot(e.clientX - act.x, e.clientY - act.y) < (act.mode === 'press' ? 4 : 9)) return; if (act.mode === 'tap') { act.it = undefined; return; } act.mode = 'drag'; act.with = riders(act.it).map((o) => [o, o.x - act.it.x, o.z - act.it.z]); select(act.it); canvas.style.cursor = 'grabbing'; }
    aim(e); const it = act.it;
    if (act.mode === 'drag' && it.type.stick) { // sticks to the car wherever its foot would hold
      const all = cars(), h = ray.intersectObjects(all.flatMap((c) => c.body), true)[0];
      if (h) { const kind = surface(h); if (kind !== it.type.stick) { if (!act.told) { act.told = true; on.refuse?.(it.type.stick, kind); } return; } const car = all.find((c) => { for (let o = h.object; o; o = o.parent) if (o === c.g) return true; return false; }); it.rest = car; it.m = onCar(car, h); it.snapped = true; it.lift = 0; stickTo(it); place(it, true); return; }
      if (it.m) { it.m = null; it.rest = null; plane.constant = 0; act.off = [0, 0]; stickTo(it); }
    }
    if (!ray.ray.intersectPlane(plane, hitP)) return;
    if (act.mode === 'turn') { const r = Math.atan2(hitP.x - it.x, hitP.z - it.z); turn(it, r - it.r, true); return; }
    let x = hitP.x + act.off[0], z = hitP.z + act.off[1]; const d = Math.hypot(x, z); if (d > REACH) { x *= REACH / d; z *= REACH / d; }
    it.x = x; it.z = z; keepClear(it); x = it.x; z = it.z; it.lift = 0.05; const s = support(it); it.y = s ? s.y + holds(s) : world.height(x, z); plane.constant = -it.y; place(it);
    for (const [o, dx, dz] of act.with) { o.x = x + dx; o.z = z + dz; o.lift = 0.05; place(o); }
  });
  const up = (e) => {
    if (!act || e.pointerId !== act.id) return; const a = act; act = null; controls.enabled = true; canvas.style.cursor = '';
    if (a.mode === 'tap' || a.mode === 'press') { if (a.it !== undefined && e.type === 'pointerup') select(a.it); return; }
    a.it.lift = 0; for (const o of riders(a.it)) o.lift = 0; (a.with || []).forEach(([o]) => { o.lift = 0; }); settleAll(); on.change?.();
  };
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up); canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  controls.addEventListener('start', () => { move = null; wake(); }); controls.addEventListener('change', () => wake());

  function turn(it, by, live) {
    if (locked) return;
    const c = Math.cos(by), s = Math.sin(by);
    for (const o of riders(it)) { const dx = o.x - it.x, dz = o.z - it.z; o.x = it.x + dx * c + dz * s; o.z = it.z - dx * s + dz * c; if (!o.m) o.r += by; else o.r = Math.atan2(Math.sin(o.r + by), Math.cos(o.r + by)); place(o); }
    it.r = Math.atan2(Math.sin(it.r + by), Math.cos(it.r + by)); { const x = it.x, z = it.z, l = riders(it); keepClear(it); for (const o of l) { o.x += it.x - x; o.z += it.z - z; if (!o.m) place(o); } } if (it.type.stick) stickTo(it); place(it); for (const o of riders(it)) if (o.m) { stickTo(o); place(o); } if (!live) { settleAll(); on.change?.(); }
  }
  function nudge(it, dx, dz) { if (locked) return; if (it.m) return; // relative to where the camera looks
    const a = Math.round(controls.getAzimuthalAngle() / (Math.PI / 2)) * Math.PI / 2, c = Math.cos(a), s = Math.sin(a), mx = dx * c + dz * s, mz = -dx * s + dz * c;
    const x = it.x, z = it.z, with_ = riders(it); it.x += mx; it.z += mz; keepClear(it); { const d = Math.hypot(it.x, it.z); if (d > REACH) { it.x *= REACH / d; it.z *= REACH / d; } } for (const o of with_) { o.x += it.x - x; o.z += it.z - z; } settleAll(); on.change?.();
  }
  function settleAll(quick) { const l = [...items.values()]; for (const i of l) if (i.type.big) settle(i, quick); for (const i of l) if (!i.type.small && !i.type.big) settle(i, quick); for (const i of l) if (i.type.small) settle(i, quick); recable(); relight(); }

  // --- The kit ---
  /** list: [{id, t, x, z, r, n}], types: id => type data. Keeps what is already there. */
  // A kit is kept the same way round for every place. In the scene it turns with the first view of the place, so that view always shows the
  // same side of it: `live` gives an item as it stands here, `plain` gives it back as it is kept, `face` turns all of them.
  let faced = 0; const round = (i, by) => { const c = Math.cos(by), s = Math.sin(by); return { ...i, x: i.x * c - i.z * s, z: i.x * s + i.z * c, r: i.r - by }; }, live = (i) => round(i, faced), plain = (i) => round(i, -faced);
  function face(look) { if (look === faced) return; for (const it of items.values()) { const { x, z, r } = round(it, look - faced); Object.assign(it, { x, z, r }); } faced = look; }
  function setItems(list, types, options = {}) {
    const want = new Set(list.map((i) => i.id));
    for (const [id, it] of items) if (!want.has(id)) { gear.remove(it.g); items.delete(id); if (selected === it) select(null); }
    for (const kept of list) { const i = live(kept); let it = items.get(i.id); if (!it) { it = { ...i }; make(it, types(i.t)); items.set(i.id, it); if (options.drop && !still.matches) it.g.position.y = 0.5; } else { it.type = types(i.t); if (it.x !== i.x || it.z !== i.z || it.r !== i.r) Object.assign(it, { x: i.x, z: i.z, r: i.r }); if (JSON.stringify(it.m || null) !== JSON.stringify(i.m || null)) { it.m = i.m || null; it.snapped = false; } } }
    powered = options.powered ?? powered; cabinet.visible = !!options.mains; box20.setMark(options.mark || ''); settleAll(!options.drop);
    for (const it of items.values()) if (options.drop && it.g.position.y > it.y + 0.4) it.g.position.y = it.y + 0.35;
  }
  /** A free spot close to where the camera looks. */
  function freeSpot(type) {
    if (type.mount) { const t = [...items.values()].find((o) => o.type.head && !riders(o).length); if (t) return { x: t.x, z: t.z, r: t.r }; }
    if (type.stick) { const car = cars()[0], taken = car ? riders(car).filter((o) => o.m) : []; if (car) for (const [x, y, z, nx, ny, nz, r] of type.stick === 'glass' ? [[0, 1.45, 0.88, 0, 0.7, 0.7, Math.PI], [0.76, 1.42, 0.5, 1, 0.2, 0, 0], [-0.76, 1.42, 0.5, -1, 0.2, 0, 0], [0, 1.45, -0.6, 0, 0.3, -1, Math.PI]] : [[0.95, 0.82, 0.75, 1, 0, 0, 0], [-0.95, 0.82, 0.75, -1, 0, 0, 0], [0, 1.12, 1.7, 0, 1, 0, Math.PI], [0, 1.82, 0.1, 0, 1, 0, 0], [0.95, 0.85, -0.85, 1, 0, 0, Math.PI], [-0.95, 0.85, -0.85, -1, 0, 0, Math.PI], [0, 0.95, -2.64, 0, 0, -1, Math.PI]]) { const m = snap(car, [x, y, z, nx, ny, nz]); if (taken.every((o) => Math.hypot(o.m[0] - m[0], o.m[1] - m[1], o.m[2] - m[2]) > 0.2)) return { x: car.x, z: car.z, r: car.r + r, m }; } }
    const c = controls.target, r = type.r || 0.3, busy = [...items.values()];
    if (type.small) for (const t of busy.filter((o) => o.type.top)) for (let i = 0; i < 24; i++) { const lx = -0.75 + (i % 8) * 0.215, lz = -0.2 + Math.floor(i / 8) * 0.2, cs = Math.cos(t.r), sn = Math.sin(t.r), x = t.x + lx * cs + lz * sn, z = t.z - lx * sn + lz * cs; if (riders(t).every((o) => Math.hypot(o.x - x, o.z - z) > (o.type.r + r) * 0.8) && Math.abs(lx) + r < 0.95) return { x, z, r: t.r }; }
    const a0 = controls.getAzimuthalAngle();
    for (let i = 0; i < 260; i++) { const q = 0.7 + 0.32 * Math.sqrt(i) * 1.5, a = a0 + i * 2.39996, x = c.x + Math.sin(a) * q, z = c.z + Math.cos(a) * q; if (Math.hypot(x, z) < REACH - 1 && busy.every((o) => Math.hypot(o.x - x, o.z - z) > (o.type.r || 0.4) + r + 0.12)) return { x, z, r: a0 }; }
    return { x: 0, z: 0, r: 0 };
  }

  // --- The film ---
  let reel = null, fade = 1; const look = new Vector3(), ahead = new Vector3();
  function play(date, name) {
    if (reel || view !== 'setup') return; select(null); move = null; face(PLACES.site.look); /* where most shots play; the first cut puts everything right */ const list = shots([...items.values()], date, name, world.height, world.track);
    reel = { list, n: -1, t: 0, date, home: { p: camera.position.clone(), t: controls.target.clone() }, loops: 0 }; controls.enabled = false; camera.clearViewOffset(); cut(0); fade = 0; wake();
  }
  const drive = createDrive(scene, world);
  function park() { const car = cars()[0]; drive.stop(car?.g); if (car) { for (const o of riders(car)) o.g.rotation.set(0, o.r, 0); settleAll(true); } }
  const wide = (s) => s.fov * (camera.aspect < 1 ? 1.35 : 1);
  function cut(n) { const r = reel, s = r.list[n], before = r.list[r.n]; fade = film.u.uFade.value = 0; if (before?.drive) park(); r.n = n; r.t = 0; judge.clear(performance.now()); if (r.times) { const was = judge.level; if (judge.film(r.times)) { if (judge.level !== was) detail(); else fine(); on.fitted?.(judge); } } r.times = []; picture.calm = judge.level > 0 && !s.stars; edges(picture.calm && !s.drive); picture.forget(); /* stars are single points and would be smoothed away */ apply({ where: s.where, date: s.date, hour: s.hour, weather: s.weather }); camera.fov = wide(s); camera.updateProjectionMatrix(); on.film?.(true, s, n + 1, r.list.length); }
  function stop() {
    if (!reel) return; const r = reel; if (r.list[r.n]?.drive) park(); reel = null; picture.bars = 0; picture.calm = !!judge.q.calm; edges(picture.calm); picture.forget(); judge.clear(performance.now()); controls.enabled = true; fade = 0; resize(); apply(sky); camera.position.copy(r.home.p); controls.target.copy(r.home.t); on.film?.(false); wake();
  }
  /** One shot on or back. */
  function skip(by) { if (!reel) return; const n = reel.list.length; cut((reel.n + by + n) % n); reel.loops = 0; fade = 0; wake(); }
  function runFilm(dt) {
    const r = reel, s = r.list[r.n]; r.t += dt; r.on = (r.on || 0) + dt; picture.bars = r.on > 1 ? clamp((h - w / 2.2) / 2, 0, 0.13 * h) / h * 0.985 : 0; /* as .bars in kit.css */ if (s.hourTo) { const hour = s.hour + (s.hourTo - s.hour) * clamp(r.t / s.sec, 0, 1); world.setSky({ where: s.where, date: s.date, weather: s.weather, hour }); lit(); on.filmTime?.(hour, s); }
    let car = null; if (s.drive) { const c = cars()[0]; if (c) { car = drive.pose(c.g, r.t, s.drive, h * ratio); dirty.shadow = true; for (const o of riders(c)) if (!o.m) { const [x, z] = inCar(c, o.x, o.z); o.g.position.set(x, o.y - c.y, z).applyMatrix4(car.body); o.g.quaternion.setFromAxisAngle(up1, o.r - c.r).premultiply(c.g.quaternion); } else { o.g.position.set(...o.m.slice(0, 3)).applyMatrix4(car.body); o.g.quaternion.setFromAxisAngle(up1, o.r - c.r).premultiply(c.g.quaternion); } } }
    const f = filmFrame(s, r.t, camera, look, car); const low = world.height(camera.position.x, camera.position.z) + 0.14; if (camera.position.y < low) { camera.position.y = low; camera.lookAt(look); } fade = clamp(Math.min(r.t / 0.4, (s.sec - r.t) / 0.35), 0, 1);
    if (r.air !== s) { r.air = s; if (world.info.wind < 0.5 && world.info.density < 0.005) for (const it of items.values()) if (it.parts.fly) { it.born = -9; it.parts.fly.position.y = 3.2; } } // already up when a shot begins
    if (r.t >= s.sec) { const n = (r.n + 1) % r.list.length; if (!n && ++r.loops > 1) { stop(); asleep = true; return f; } cut(n); }
    if (car) motion(car, dt); return f;
  }
  const seenAs = new Matrix4(), carWas = new Matrix4(), seenNow = new Matrix4(); let lastShot = null;
  /** What moved since the last picture, for the motion blur: the camera, the car and its wheels. */
  function motion(car, dt) {
    const m = picture.motion.u; camera.updateMatrixWorld(); seenNow.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); const s = reel?.list[reel.n], fresh = lastShot !== s || dt < 1e-4; lastShot = s;
    if (!fresh) { m.uInv.value.copy(seenNow).invert(); m.uSee.value.copy(seenNow); m.uWas.value.copy(seenAs); m.uCar.value.copy(car.body); m.uCarInv.value.copy(car.body).invert(); m.uCarWas.value.copy(carWas); m.uOpen.value = Math.min(1.2, 1 / 44 / dt); m.uSpin.value = car.spin * dt; } picture.motion.on = !fresh; seenAs.copy(seenNow); carWas.copy(car.body);
  }
  let focus = 9, blur = 2;
  function optics(dt, filmFocus) {
    const u = lens.u, k = h * ratio / 800, d = filmFocus || camera.position.distanceTo(selected ? selected.g.position : controls.target); focus = filmFocus || lerp(focus, d, 1 - Math.exp(-dt * 7));
    const plain = reel ? judge.level === 0 : !judge.q.lens; /* the film keeps its lens on all but the weakest devices */ blur = plain ? 0 : filmFocus ? reel?.list[reel.n].blur ?? blur : lerp(blur, 0, 1 - Math.exp(-dt * 2)); u.uFocus.value = focus; u.uAp.value = blur * focus * k; u.uMax.value = (filmFocus ? Math.min(15, blur * 1.8) : blur > 0.12 ? blur * 1.05 : 0) * k;
    u.uTime.value = film.u.uTime.value = clock; u.uHeat.value = plain ? 0 : world.info.heat * (camera.fov < 15 ? 1 : 0.3); /* through a long lens hot air is easy to see and to understand; in a wide view it only looks like a fault */ const deep = filmFocus ? 1 : 0.62; film.u.uDepth.value = deep; film.u.uSplit.value = filmFocus ? 1 : 0; film.u.uGrain.value = (filmFocus ? 0.05 : 0.028) * (1 + 0.35 * world.info.night); film.u.uFade.value = fade; if (!filmFocus) fade = Math.min(1, fade + dt * 1.6);
    const s = world.sun.userData.dir; ahead.copy(camera.position).addScaledVector(shared.uSun.value, 1000).project(camera); camera.getWorldDirection(look); const front = look.dot(shared.uSun.value), off = Math.max(Math.abs(ahead.x), Math.abs(ahead.y));
    picture.flare.uSun.value.set((ahead.x + 1) / 2, (ahead.y + 1) / 2, front > 0 && off < 1 ? 1 : 0); film.u.uFlare.value = lerp(film.u.uFlare.value, filmFocus ? 1 : 0.6, 1 - Math.exp(-dt * 3));
    u.uSun.value.set((ahead.x + 1) / 2, (ahead.y + 1) / 2, !plain && s && front > 0.1 ? world.info.rays * clamp(1.9 - off, 0, 1) : 0); u.uRay.value.set(shared.uGlow.value.r, shared.uGlow.value.g, shared.uGlow.value.b).lerp(ahead.set(1, 0.95, 0.85), 0.25);
  }

  // --- Drawing: only while something moves, slower when nobody touches it, and never in the background ---
  const dirty = { shadow: true, sun: true }; let awake = 0, asleep = false, touched = performance.now(), last = 0, full = 1, ratio = 1, w = 1, h = 1, running = false, clock = 0, drawn = 0, ready = false;
  function wake(ms = 900) { awake = Math.max(awake, performance.now() + ms); if (!running && !document.hidden) { running = true; last = performance.now(); requestAnimationFrame(frame); } }
  let inset = 0, shift = 0; // room a panel takes on the right: the picture moves aside for it
  function frameIn() { if (Math.abs(shift) > 0.5) camera.setViewOffset(w, h, shift, 0, w, h); else camera.clearViewOffset(); }
  function setInset(px) { inset = px; if (still.matches) { shift = inset / 2; frameIn(); } wake(); }
  function resize() { const b = canvas.parentElement.getBoundingClientRect(); w = Math.max(1, b.width); h = Math.max(1, b.height); camera.aspect = w / h; camera.fov = reel ? wide(reel.list[Math.max(0, reel.n)]) : w < h ? 50 : Math.max(38, 360 / Math.PI * Math.atan(WIDE * h / w)); camera.updateProjectionMatrix(); frameIn();
    full = Math.max(0.5, Math.min(devicePixelRatio, judge.q.dpr, Math.sqrt(judge.q.pixels / (w * h)))); if (renderer.getPixelRatio() !== full || canvas.width !== Math.floor(w * full) || canvas.height !== Math.floor(h * full)) { renderer.setPixelRatio(full); renderer.setSize(w, h, false); judge.clear(performance.now()); }
    fine(); if (ready) { draw(); wake(); } } // draws at once: a canvas that changes its size is empty until then
  /** The size at which the scene is drawn. The canvas stays as it is, so changing this never shows. */
  function fine() { const k = judge.fit; ratio = full * k; const cw = canvas.width, ch = canvas.height; picture.setSize(cw, ch, Math.round(cw * k), Math.round(ch * k)); }
  /** Puts a level of detail into effect (quality.js). */
  const edges = (calm) => { const q = judge.q; world.starlight(calm ? 1.8 : 1); picture.smooth(calm ? 0 : q.samples && devicePixelRatio >= 1.5 ? 2 : q.samples); }; // putting several pictures together smooths edges by itself
  function detail() { const q = judge.q; picture.steps = q.glow; picture.flares = q.flare > 0; if (!reel) picture.calm = !!q.calm; edges(picture.calm && !reel?.list[reel.n]?.drive); for (const s of [...spots, work, beam]) if (s.shadow.mapSize.x !== q.lamp) { s.shadow.mapSize.setScalar(q.lamp); s.shadow.map?.dispose(); s.shadow.map = null; } world.detail(q); shades.size(q.sun >= 4096 ? 4096 : 2048, Math.max(512, Math.min(1024, q.lamp))); dirty.shadow = dirty.sun = true; resize(); }
  // The graphics chip times its own work, where the browser allows it; the rest is the time this page needs for a
  // picture. Elsewhere, one picture in a while is waited for. The time between two pictures would say little: a
  // browser slows hidden pages down, and a fast chip still waits for the screen.
  const gl = renderer.getContext(), clockX = gl.getExtension('EXT_disjoint_timer_query_webgl2'), dot1 = new Uint8Array(4); let asked = null, work1 = 0, fence = null; const mail = new MessageChannel();
  let chip = 0;
  // First everything from before has to be done, then a question without work shows how long asking alone takes; neither counts.
  const answer = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, dot1), waited = () => { answer(); const a = performance.now(); answer(); const t = performance.now(); picture.render(); answer(); return Math.max(0.1, performance.now() - t - (t - a)); };
  function told(ms) { chip = ms; const now = performance.now(), was = judge.level; if (!ready || held) return; if (reel) { reel.times?.push(ms); return; } /* the film never changes its look within a shot, see cut() */ if (!judge.feed(ms, now)) return; if (judge.level !== was) detail(); else fine(); on.fitted?.(judge); }
  let held = false;
  function timed(work) {
    if (asked && gl.getQueryParameter(asked, gl.QUERY_RESULT_AVAILABLE)) { const ms = gl.getQueryParameter(asked, gl.QUERY_RESULT) / 1e6; if (!gl.getParameter(clockX.GPU_DISJOINT_EXT) && ms > 0.2) told(Math.max(ms, work1)); gl.deleteQuery(asked); asked = null; }
    if (!clockX) { // Safari: a flag at the end of the picture's work, looked at again and again until the chip has reached it. Nothing waits for it, so the picture does not stutter
      if (fence || drawn < 8 || drawn % (reel ? 12 : judge.settled(performance.now()) ? 20 : 5)) return work();
      const t = performance.now(); work(); fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); if (!fence) return;
      mail.port1.onmessage = () => { const ms = performance.now() - t; if (ms < 500 && !gl.isContextLost() && gl.clientWaitSync(fence, 0, 0) === gl.TIMEOUT_EXPIRED) { mail.port2.postMessage(0); return; } gl.deleteSync(fence); fence = null; if (!document.hidden) told(ms); }; mail.port2.postMessage(0); return;
    }
    if (asked || drawn < 40 || drawn % 5) return work(); asked = gl.createQuery(); gl.beginQuery(clockX.TIME_ELAPSED_EXT, asked); work(); gl.endQuery(clockX.TIME_ELAPSED_EXT);
  }
  /** Before the loading screen opens: draws a few pictures and takes as much detail away as it needs. */
  async function tryOut() { for (const part of picture.warm()) part(); /* the film's own steps */ const until = performance.now() + 2500, rest = () => new Promise((ok) => setTimeout(ok, 24)); /* leaves the chip time for the loading screen */ for (let i = 0; i < 4 && performance.now() < until; i++) { const l = []; for (let k = 0; k < 5; k++) { const t = waited(); if (k) l.push(t); await rest(); } const ms = Math.min(...l), was = judge.level, again = judge.first(ms); if (judge.level !== was) detail(); else fine(); if (!again) break; } judge.clear(performance.now()); on.fitted?.(judge); }
  new ResizeObserver(resize).observe(canvas.parentElement); document.addEventListener('visibilitychange', () => wake());
  const proj = new Vector3();
  // The drone's status light, after the manuals of small drones of this kind: red, green and yellow in turn
  // while it starts up, two short green flashes close to the ground, else one slow green flash.
  let shine = 0;
  function blink(up, y, dt) {
    const c = clock, twice = y > 0.04 && y < 1.1, b = c % 1.5, on = still.matches || (!up ? c * 5 % 1 < 0.6 : twice ? b < 0.13 || (b > 0.27 && b < 0.4) : b < 0.42), night = world.info.night;
    if (on) statusMat.emissive.set(up || still.matches ? '#23ff5e' : ['#ff2a1c', '#23ff5e', '#ffc21c'][Math.floor(c * 5) % 3]);
    shine = lerp(shine, on ? 1 : 0, 1 - Math.exp(-dt * (on ? 45 : 20))); statusMat.emissiveIntensity = 0.03 + shine * lerp(7, 16, night); haloMat.uniforms.uK.value = shine * lerp(0.5, 1.5, night); haloMat.uniforms.uPx.value = h * ratio;
  }
  // Whole meshes outside the picture are left out by three.js; for the people, whose movements cost time as well, this asks first
  const aimed = new Vector3(), inSight = (x, z, r) => { const p = camera.position, dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz); if (d < r + 1) return true; const l = Math.hypot(aimed.x, aimed.z) || 1, half = Math.atan(Math.tan(camera.fov * Math.PI / 360) * Math.max(1, camera.aspect) * 1.25); return Math.abs(aimed.y) > 0.6 || Math.acos(clamp((dx * aimed.x + dz * aimed.z) / d / l, -1, 1)) < half + Math.asin(clamp(r / d, 0, 1)); };
  let before = 0;
  function step(now, dt) {
    clock += still.matches && !reel ? 0 : dt; shared.uTime.value = clock; world.blow(still.matches && !reel ? 0 : dt); if (!reel) on.tick?.(Math.min((now - before) / 1000, 0.25)); skyStep(Math.max(dt, Math.min((now - before) / 1000, 0.6))); before = now; const filmFocus = reel ? runFilm(dt) : 0; if (!reel?.list[reel.n].drive) picture.motion.on = false; if (reel) wake(400);
    if (!reel && sky) doors(dt, sky.weather);
    if (move) { move.t = Math.min(1, move.t + dt / 1.5); const e = move.t < 0.5 ? 4 * move.t ** 3 : 1 - (-2 * move.t + 2) ** 3 / 2; camera.position.lerpVectors(move.a, move.b, e); controls.target.lerpVectors(move.c, move.d, e); if (move.t === 1) move = null; wake(); }
    if (!reel) {
    if (Math.abs(shift - inset / 2) > 0.4) { shift = lerp(shift, inset / 2, 1 - Math.exp(-dt * 7)); if (Math.abs(shift - inset / 2) <= 0.5) shift = inset / 2; frameIn(); wake(300); }
    controls.target.y = clamp(controls.target.y, 0.15, 4); const tr = Math.hypot(controls.target.x, controls.target.z); if (tr > REACH) { controls.target.x *= REACH / tr; controls.target.z *= REACH / tr; }
    controls.update(); camera.position.y = Math.max(camera.position.y, world.height(camera.position.x, camera.position.z) + 0.25); if (view === 'setup' && !move && camera.position.y < 2.95) { const l = solids(null).filter((b) => (b.o ? camera.position.y < 2.05 : b.w > 1)); if (l.length) { const a = clear(box(camera.position.x, camera.position.z, 0, 0.16, 0.16), l); camera.position.x = a.x; camera.position.z = a.z; } }
    }
    const calm = world.info.wind < 0.5 && world.info.density < 0.005 ? 1 : 0;
    for (const it of items.values()) {
      const y = it.y + it.lift, g = it.g; if (Math.abs(g.position.y - y) > 0.0008) { g.position.y = lerp(g.position.y, y, 1 - Math.exp(-dt * 13)); dirty.shadow = true; wake(300); } else g.position.y = y;
      if (it.parts.fly) { const f = it.parts.fly; it.born ??= clock; const up = clock - it.born > 2.6 || still.matches, t = (up ? calm : 0) * (3.2 + 0.07 * Math.sin(clock * 1.3 + it.x)); f.position.y = still.matches ? t : lerp(f.position.y, t, 1 - Math.exp(-dt * 1.8)); if (Math.abs(f.position.y - (it.shadowY ?? -1)) > 0.25) { it.shadowY = f.position.y; dirty.sun = true; if (Math.abs(f.position.y - (it.lampY ?? -9)) > 1) { it.lampY = f.position.y; dirty.shadow = true; } }
        blink(up, f.position.y, dt); f.rotation.x = calm * 0.03 * Math.sin(clock * 0.9); for (const p of it.parts.spin) p.rotation.y += f.position.y > 0.05 ? dt * 38 * p.userData.spin : 0; f.children.forEach((c) => { if (c.userData.blur) c.visible = f.position.y > 0.05; }); }
    }
    if (selected) { const r = ringG.userData.r, k = clamp(camera.position.distanceTo(selected.g.position) * 0.011, 0.018, 0.16); ringG.position.set(selected.x, selected.g.position.y + 0.012, selected.z); ringG.rotation.y = selected.r; knob.position.set(0, 0, r); knob.scale.setScalar(k); knobHit.position.copy(knob.position); knobHit.scale.setScalar(k * (coarse ? 3.4 : 2.2)); }
    if (world.follow(camera, reel ? look : controls.target, h * ratio * 1.25)) dirty.sun = true;
    camera.getWorldDirection(aimed); if (world.animals(clock, still.matches && !reel ? 0 : dt, reel ? look : controls.target, inSight)) dirty.sun = true;
    optics(dt, reel ? filmFocus : 0);
  }
  // As time passes, only the sun's shadow changes; the lamps' shadows wait until something moves.
  function draw() { if (settleAt && !act && performance.now() > settleAt) settled1(); castShades(false); shineOn(); if (dirty.shadow) { world.clear(footprints()); settleAt ||= performance.now() + 300; } if (dirty.door && !dirty.shadow) { work.shadow.needsUpdate = lampK > 0; dirty.door = false; } if (dirty.shadow || dirty.sun) { renderer.shadowMap.needsUpdate = world.sun.shadow.needsUpdate = true; if (dirty.shadow && lampK) for (const s of [...spots, work, beam]) s.shadow.needsUpdate = true; dirty.shadow = dirty.sun = false; } timed(() => picture.render()); drawn++; }
  const waves = () => world.place === 'coast' && view !== 'container' && judge.level > 1 && judge.cost < 14;
  function frame(now) {
    if (document.hidden) { running = false; return; }
    if (ready && on.covered?.()) { last = now; requestAnimationFrame(frame); return; } // nobody sees it behind the loading screen
    const busy = now < awake || act || move, gap = now - last;
    if (!busy && (still.matches || asleep)) { running = false; return; }
    // after ten quiet minutes the picture stops, to save the battery; any touch starts it again
    if (!reel && now - touched > 600000) asleep = true;
    if (busy && gap > (reel ? 15 : 10.5) || gap > (waves() ? 15 : judge.q.idle)) { // about 30 pictures a second while only wind and the clock move; waves need more, or they stutter
      const dt = Math.min(gap / 1000, 0.1); last = now; const t0 = performance.now(); step(now, dt); draw(); work1 = lerp(work1, performance.now() - t0, 0.1);
      if (selected && on.follow) { proj.set(selected.x, selected.g.position.y + Math.min(selected.size.y, 2.4) + 0.12, selected.z).project(camera); on.follow((proj.x + 1) / 2 * w, (1 - proj.y) / 2 * h, proj.z < 1); }
      on.heading?.(controls.getAzimuthalAngle());
      if (!ready && drawn > 1) { running = false; tryOut().then(() => { ready = true; on.ready?.(); setTimeout(warm, 1200); wake(); }); return; }
    }
    requestAnimationFrame(frame);
  }

  // --- Time, weather and place: the picture follows what is asked for, it never jumps ---
  let sky = null, hourNow = 0, tween = null, reflected = 0, shadowHour = -1, melt = 0;
  /** Something happened: the picture may move again. */
  function touch() { touched = performance.now(); if (asleep) { asleep = false; wake(); } }
  /** Everything outside world.js that depends on the sky. */
  let reflectedAs = [], making = [];
  /** New reflections take almost as long as a whole picture. So: only when the sky looks different, and while someone moves the view, seldom. */
  function reflect(now) {
    if (world.reflecting && reflected && world.reflectMore()) reflectedAs = making; // first, so that new reflections and their brightness come in the same picture
    const n = [shared.uHor.value, shared.uZen.value].flatMap((c) => c.toArray()).concat(shared.uGlowK.value * 0.3, shared.uSun.value.y * 0.4), old = reflectedAs, top = Math.max(...n.slice(0, 6), 0.002);
    const bright = (l) => Math.max(0.0005, l[0] + l[1] + l[2] + 0.5 * (l[3] + l[4] + l[5])); if (old.length) scene.environmentIntensity = 0.52 * clamp(bright(n) / bright(old), 0.4, 2.5); /* until new ones are made, the old ones get brighter or darker with the sky, so that nothing jumps */
    if (world.reflecting && reflected) return;
    if (now - reflected < (reel ? 900 : (now < awake || waves()) && !tween ? 2600 : 700) || (reflected && old.length && n.every((v, i) => Math.abs(v - old[i]) < (i < 6 ? top : 1) * 0.045))) return; const jump = !reflected; reflected = now; if (jump) { reflectedAs = n; world.refreshReflections(); } else { making = n; world.refreshReflections(false); }
  }
  function lit() { const i = world.info; for (const p of pools) p.u.uA.value = lerp(p.clear, p.soft, i.soft); renderer.toneMappingExposure = i.exposure; bloom.strength = lerp(0.16, 0.3, i.night); bloom.threshold = lerp(2.2, 1.2, i.night); relight(); if (tween || Math.abs((reel ? world.hour : hourNow) - shadowHour) > (reel ? 0.004 : 0.008)) { shadowHour = reel ? world.hour : hourNow; dirty.sun = true; } reflect(performance.now());  }
  /** Shows a state at once: at the start, and between two shots of the film. */
  function apply(s) { let placed = false; tween = null; picture.forget(); doors(null, s.weather); shadowHour = -1; hourNow = s.hour; if (s.where !== world.place) { const was = world.place; world.setPlace(s.where); putBox(s.where); face(PLACES[s.where].look); settleAll(true); placed = true; if (was && !reel && view === 'setup') { const v = first(); move = null; camera.position.set(...v.p); controls.target.set(...v.t); } } world.setSky(s); world.finish(); if (placed) { settled1(); castShades(true); } lampGoal = 0; reflected = 0; lit(); lampK = lampGoal; level(); wake(); }
  function setSky(s) {
    const first = !sky, before = sky; sky = { where: s.where, date: s.date, hour: s.hour, weather: s.weather }; if (reel) return; if (first || still.matches) return apply(sky);
    // past midnight, the day starts again: the moon is a little elsewhere, so it glides there
    if (before.hour - sky.hour > 22) { hourNow = sky.hour; tween = { t: 0, sec: 2, from: world.read() }; }
    // another place: the last picture stays for a moment and melts into the new one
    if (before.where !== sky.where) { if (ready) { picture.hold(); melt = 1; } apply(sky); return; }
    if (before.weather !== sky.weather || before.date !== sky.date) tween = { t: 0, sec: 1.8, from: world.read() };
    if (tween || Math.abs(sky.hour - hourNow) > 0.06) wake(); // a day that runs by itself needs no more than the calm pace
  }
  function skyStep(dt) {
    if (melt > 0) { melt = Math.max(0, melt - Math.min(dt, 0.04) / 1.3); film.u.uOld.value = melt * melt * (3 - 2 * melt); wake(200); }
    if (Math.abs(lampK - lampGoal) > 0.004) { const off = lampK <= 0.004; lampK = lerp(lampK, lampGoal, 1 - Math.exp(-dt * 5)); if (Math.abs(lampK - lampGoal) <= 0.004) lampK = lampGoal; level(); if (off) dirty.shadow = true; /* fading changes no shadow */ wake(200); }
    picture.keep = !reel && sky && (tween || Math.abs(sky.hour - hourNow) > 0.06) ? 0 : 1; if (reel || !sky || (!tween && hourNow === sky.hour)) return; const gap = sky.hour - hourNow, moved = !!tween || Math.abs(gap) > 0.06; hourNow = Math.abs(gap) < 0.004 ? sky.hour : hourNow + gap * (1 - Math.exp(-dt * (Math.abs(gap) > 1.2 ? 3.4 : 12)));
    world.setSky({ ...sky, hour: hourNow }); let done = !tween && hourNow === sky.hour;
    if (tween) {
      const T = tween; T.t = Math.min(1, T.t + dt / T.sec); const e = T.t * T.t * (3 - 2 * T.t); world.mixIn(T.from, world.read(), e);
      if (T.t === 1) { tween = null; done = hourNow === sky.hour; }
    } else world.finish();
    if (done && moved) reflected = 0; lit(); /* only after a change of the weather or a jump in time. While the day runs slowly, every picture is "done"; that once built all reflections anew for each one, and phones stuttered until the sun was up */ if (tween || Math.abs(sky.hour - hourNow) > 0.06) wake(300);
  }
  /** Builds what later clicks will need while nobody waits for it: shaders for lamps and container, and the other places. */
  async function warm() { // in small pieces, or the picture stands still; Safari does not know when the page is idle, so there it waits a fixed time; each piece takes about 3 ms
    const pause = () => new Promise((ok) => (window.requestIdleCallback ? requestIdleCallback(ok, { timeout: 1000 }) : setTimeout(ok, 30)));
    for (const p of ['base', 'coast', 'view', 'site']) { for (let done = false; !done;) { await pause(); if (!reel && !tween) done = world.prepareSome(p); } }
    await pause(); renderer.setRenderTarget(picture.main); const rest = shadersOf(renderer, scene, camera); renderer.setRenderTarget(null); await rest; // tents and flags of the places that were just made
  }

  /** Before the first picture: has all shaders made at once, in the background threads of the graphics driver, and hands over the large
      pictures one by one. Without this the first picture stops everything on the screen until each shader is there, one after the other. */
  async function prepare() {
    const rest = () => new Promise((ok) => setTimeout(ok, 12)); renderer.setRenderTarget(picture.main);
    if (coarse) { // on phones and tablets a few at a time: all at once takes so much memory that an iPad closed the page
      const seen = new Set(), jobs = []; scene.traverse((m) => { for (const q of [m.material].flat()) if (q) { const key = `${q.uuid} ${m.type} ${!!m.isInstancedMesh} ${m.receiveShadow} ${!!m.instanceColor}`; if (!seen.has(key)) { seen.add(key); jobs.push(m); } } });
      const parallel = renderer.extensions.has('KHR_parallel_shader_compile'), one = (m, all) => { renderer.setRenderTarget(picture.main); const p = parallel ? renderer.compileAsync(m, camera, all).catch(() => {}) : renderer.compile(m, camera, all); renderer.setRenderTarget(null); return p; };
      for (let i = 0; i < jobs.length; i += 4) { await Promise.race([Promise.all(jobs.slice(i, i + 4).map((m) => one(m, scene))), new Promise((ok) => setTimeout(ok, 6000))]); await rest(); }
      for (const q of picture.quads) { await one(q._mesh); await rest(); }
    } else { const all = [shadersOf(renderer, scene, camera), ...picture.quads.map((q) => shadersOf(renderer, q._mesh, camera))]; renderer.setRenderTarget(null); await Promise.race([Promise.all(all), new Promise((ok) => setTimeout(ok, 20000))]); }
    renderer.setRenderTarget(null);
    const seen = new Set(); scene.traverse((m) => { for (const q of [m.material].flat()) for (const t of [...Object.values(q || {}), ...Object.values(q?.uniforms || {}).map((u) => u?.value)]) if (t?.isTexture && t.image && !t.isRenderTargetTexture) seen.add(t); });
    for (const t of [...seen, ...world.textures()]) { renderer.initTexture(t); await rest(); }
  }

  // --- Small pictures for the catalogue ---
  let studio = null;
  function thumb(id, TW = 176, TH = 132, dir = null) {
    if (!studio) { const s = new Scene(), k = new DirectionalLight('#fff4e4', 3.4), f = new DirectionalLight('#bcd0ff', 1.1); k.position.set(-2, 3, 2.5); f.position.set(3, 1, -2); s.add(k, f, new HemisphereLight('#ffffff', '#6b6259', 1.5)); s.environment = scene.environment; s.environmentIntensity = 0.5; studio = { s, c: new PerspectiveCamera(24, TW / TH, 0.01, 60), t: new WebGLRenderTarget(TW, TH, { samples: 4 }), px: new Uint8Array(TW * TH * 4) }; }
    if (studio.t.width !== TW) { studio.t.setSize(TW, TH); studio.px = new Uint8Array(TW * TH * 4); }
    const { s, c, t, px } = studio, g = model(id, 0), b = new Box3(); shared.uLampN.value = 0; shared.uFarP.value.x = 0; /* set again before the next picture */ s.environment = scene.environment; s.add(g); g.updateMatrixWorld(true); g.traverse((m) => { if (m.userData.live === 'fly') m.position.y = 0.05; }); b.setFromObject(g);
    const m = b.getCenter(new Vector3()), R = b.getSize(new Vector3()).length() / 2; c.position.copy(m).add(new Vector3(...(dir || [-0.62, 0.5, 1])).normalize().multiplyScalar(R / Math.sin(0.2))); c.lookAt(m);
    renderer.setRenderTarget(t); renderer.setClearColor('#000', 0); renderer.clear(); renderer.render(s, c); renderer.readRenderTargetPixels(t, 0, 0, TW, TH, px); renderer.setRenderTarget(null); s.remove(g);
    const cv = document.createElement('canvas'); cv.width = TW; cv.height = TH; const x = cv.getContext('2d'), d = x.createImageData(TW, TH);
    for (let y = 0; y < TH; y++) for (let i = 0; i < TW; i++) { const a = ((TH - 1 - y) * TW + i) * 4, o = (y * TW + i) * 4, al = px[a + 3] / 255; for (let q = 0; q < 3; q++) d.data[o + q] = al ? 255 * Math.pow(Math.min(1, px[a + q] / 255 / al), 1 / 2.2) : 0; d.data[o + 3] = px[a + 3]; }
    x.putImageData(d, 0, 0); return cv;
  }
  const photo = () => new Promise((ok) => { const v = ringG.visible; ringG.visible = false; draw(); canvas.toBlob((b) => { ringG.visible = v; wake(); ok(b); }, 'image/png'); });

  detail();
  return { setItems, setSky, prepare, setLoad, show, select: (id) => select(items.get(id)), turn: (id, by) => turn(items.get(id), by), nudge: (id, x, z) => nudge(items.get(id), x, z), freeSpot: (type) => plain(freeSpot(type)), thumb, photo, wake, setInset, play, stop, skip, touch, get playing() { return !!reel; },
    get selected() { return selected; }, get view() { return view; }, layout: () => [...items.values()].map(plain).map((i) => ({ id: i.id, x: i.x, z: i.z, r: i.r, m: i.m || undefined })), setLock, setMouse, home, /** level: 0 to 4, or null for automatic. */
    setQuality(level) { const fixed = level !== null; if (judge.fixed === fixed && (!fixed || judge.level === level)) return; judge.fixed = fixed; judge.set(fixed ? level : judge.level, fixed && level === TOP ? 1 : judge.fit); detail(); wake(); }, get quality() { return judge; },
    debug: { tick(dt) { step(last += dt * 1000, dt); draw(); }, shine: () => shine, settle() { melt = 0; film.u.uOld.value = 0; if (sky) apply(sky); }, halt() { move = null; controls.maxDistance = 99; }, reel: () => reel, jump(n, k) { cut(n); reel.t = reel.list[n].sec * k; wake(); }, camera, controls, scene, renderer, picture, world, items, spots, beam, judge, get fit() { return judge.fit; }, get cost() { return chip; }, setFit(v) { held = true; judge.fit = v; fine(); }, setLevel(l, f = 0.85) { held = true; judge.set(l, f); detail(); }, get sky() { return sky; }, draw(shadows) { if (shadows) dirty.shadow = true; draw(); }, get ratio() { return ratio; } } };
}
