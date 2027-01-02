// The pickup on the move, for the film: carphys.js says how it moves; here are the dust from its wheels,
// the clods they throw and the tracks they leave.
import { BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, Mesh, Matrix4, Points, Quaternion, ShaderMaterial, Vector3 } from '/vendor/three/three.min.mjs';
import { CAR, createCar } from './carphys.js';
import { NOISE, shared } from './materials.js';

const PUFFS = 420, CLODS = 170, MARKS = 620, UP = new Vector3(0, 1, 0);
export function createDrive(scene, world) {
  const [ax, az] = world.track.from, dx = world.track.to[0] - ax, dz = world.track.to[1] - az, len = Math.hypot(dx, dz), ux = dx / len, uz = dz / len;
  // the plain is drawn in large triangles; ruts and stones of a few centimetres are added for the springs
  const rough = (x, z) => 0.022 * Math.sin(x * 1.9 + z * 0.7) * Math.sin(x * 0.31 - z * 0.23) + 0.016 * Math.sin(z * 3.1 - x * 1.3) + 0.03 * Math.sin(x * 0.52 + z * 0.61), ground = (x, z) => world.surface(x, z) + Math.max(0, rough(x, z));
  let run = null, line = null, phys = null, seed = 1; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

  // --- Dust: each puff is thrown by a wheel, slowed by the air, carried by the wind and spreads ---
  const p = { x: new Float32Array(PUFFS * 3), v: new Float32Array(PUFFS * 3), a: new Float32Array(PUFFS * 4), b: new Float32Array(PUFFS * 2), age: new Float32Array(PUFFS).fill(99), life: new Float32Array(PUFFS).fill(1), size: new Float32Array(PUFFS), thick: new Float32Array(PUFFS) }; let nextPuff = 0;
  const pg = new BufferGeometry(), dyn = (g, name, array, n) => { const q = new BufferAttribute(array, n); q.setUsage(DynamicDrawUsage); g.setAttribute(name, q); }; dyn(pg, 'position', p.x, 3); dyn(pg, 'aA', p.a, 4); dyn(pg, 'aB', p.b, 2);
  const du = { ...shared, uPx: { value: 900 }, uLit: { value: new Color() }, uShade: { value: new Color() } };
  const puffs = new Points(pg, new ShaderMaterial({ transparent: true, depthWrite: false, uniforms: du,
    vertexShader: `attribute vec4 aA; attribute vec2 aB; uniform float uPx; uniform vec3 uSun; varying float vA, vSeed, vLow, vSize, vBack; varying vec3 vSunV;
      void main(){ vec4 m = viewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * m; float d = -m.z; gl_PointSize = min(aA.y * uPx * projectionMatrix[1][1] * 0.4 / d, 1000.0); vA = aA.x * smoothstep(0.3, 1.6, d); vSeed = aA.z; vLow = position.y - aA.w; vSize = aA.y; vSunV = mat3(viewMatrix) * uSun; vBack = pow(max(dot(normalize(m.xyz), vSunV), 0.0), 5.0); if (aA.x < 0.004) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }`,
    fragmentShader: `uniform vec3 uLit, uShade, uGlow; varying float vA, vSeed, vLow, vSize, vBack; varying vec3 vSunV; ${NOISE}
      void main(){ vec2 q = vec2(gl_PointCoord.x - 0.5, 0.5 - gl_PointCoord.y) * 2.0; float r = length(q); if (r > 1.0) discard; float c = cos(vSeed * 6.28), s = sin(vSeed * 6.28); vec2 n = mat2(c, -s, s, c) * q;
        float cloud = gf(n * 1.7 + vSeed * 31.0) * 0.65 + gf(n * 4.3 + vSeed * 17.0) * 0.35, a = vA * smoothstep(1.0, 0.25, r) * smoothstep(0.34, 0.68, cloud + 0.26 * (1.0 - r));
        a *= smoothstep(0.0, 0.35 * vSize, vLow + q.y * vSize * 0.5 + 0.12 * vSize); // melts into the ground instead of being cut by it
        float lit = clamp(0.5 + 0.55 * dot(normalize(vec3(q + (cloud - 0.5) * 1.1, sqrt(max(1.0 - r * r, 0.0)) + 0.2)), vSunV), 0.0, 1.0);
        gl_FragColor = vec4(mix(uShade, uLit, lit) + uLit * vBack * 0.9 * (1.0 - a), a); }` })); puffs.frustumCulled = false; puffs.renderOrder = 5;

  // --- Clods: small, heavy, on a real throw ---
  const k = { x: new Float32Array(CLODS * 3), v: new Float32Array(CLODS * 3), s: new Float32Array(CLODS) }; let nextClod = 0; const kg = new BufferGeometry(); dyn(kg, 'position', k.x, 3); dyn(kg, 'aS', k.s, 1);
  const clods = new Points(kg, new ShaderMaterial({ uniforms: du, vertexShader: 'attribute float aS; uniform float uPx; void main(){ vec4 m = viewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * m; gl_PointSize = aS * uPx * projectionMatrix[1][1] * 0.4 / -m.z; if (aS < 0.001) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }', fragmentShader: 'uniform vec3 uLit, uShade; void main(){ vec2 q = gl_PointCoord - 0.5; if (length(q) > 0.5) discard; gl_FragColor = vec4(mix(uLit, uShade, 0.45 + q.y) * 0.62, 1.0); }' })); clods.frustumCulled = false;

  // --- Tracks: one ribbon per wheel, pressed into the sand; darker and wider where the tyre slid ---
  const tracks = [0, 1, 2, 3].map(() => {
    const g = new BufferGeometry(), pos = new Float32Array(MARKS * 6), uv = new Float32Array(MARKS * 6), idx = []; for (let i = 1; i < MARKS; i++) { const a = i * 2 - 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    dyn(g, 'position', pos, 3); dyn(g, 'aU', uv, 3); g.setIndex(idx); g.setDrawRange(0, 0);
    const m = new Mesh(g, new ShaderMaterial({ transparent: true, depthWrite: false, side: 2, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8, vertexShader: 'attribute vec3 aU; varying vec3 vU; void main(){ vU = aU; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec3 vU; void main(){ float x = abs(vU.x), far = clamp(1.0 - 24.0 * fwidth(vU.y), 0.0, 1.0), bar = smoothstep(-0.25, 0.25, sin(vU.y * 48.0 + x * 5.0 * sign(vU.x))) * (1.0 - vU.z), edge = smoothstep(1.0, 0.86, x);
        float a = edge * mix(0.30, mix(0.17, 0.44, bar), far * step(x, 0.8)) + 0.16 * vU.z * edge; gl_FragColor = vec4(0.02, 0.01, 0.0, a); }` })); m.frustumCulled = false; m.renderOrder = 1; return { m, g, pos, uv, n: 0, last: null, way: 0 };
  });
  const all = [puffs, clods, ...tracks.map((t) => t.m)]; for (const m of all) { m.visible = false; scene.add(m); }

  function throwDust(w, i, c, dt) {
    const sin = Math.sin(c.yaw), cos = Math.cos(c.yaw), wx = c.v * sin + c.side * cos, wz = c.v * cos - c.side * sin, slip = Math.min(w.slip, 7), y = world.surface(w.x, w.z); if (w.load < 300) return;
    w.due = (w.due || 0) + dt * (9 + (i > 1 ? 4 : 0) + 13 * slip);
    while (w.due > 1) { w.due--; const n = nextPuff++ % PUFFS, j = n * 3, back = 0.10 + 0.05 * slip, r = rnd(), side = (i % 2 ? -1 : 1) * (0.25 + 0.5 * rnd());
      p.x[j] = w.x + (rnd() - 0.5) * 0.3 - sin * 0.25; p.x[j + 1] = y + 0.08; p.x[j + 2] = w.z + (rnd() - 0.5) * 0.3 - cos * 0.25;
      p.v[j] = wx * (0.34 - back) + cos * side + (rnd() - 0.5) * 1.2 + c.side * cos * 0.35; p.v[j + 1] = 0.5 + 1.1 * rnd() + 0.24 * slip * rnd(); p.v[j + 2] = wz * (0.34 - back) - sin * side + (rnd() - 0.5) * 1.2 - c.side * sin * 0.35;
      p.age[n] = 0; p.life[n] = 2.4 + 2.6 * r; p.size[n] = 0.45 + 0.25 * rnd(); p.thick[n] = Math.min(0.42, 0.13 + 0.05 * slip) * (0.7 + 0.5 * rnd()); p.a[n * 4 + 2] = rnd(); }
    w.clods = (w.clods || 0) + dt * Math.max(0, slip - 1.1) * 26;
    while (w.clods > 1) { w.clods--; const n = nextClod++ % CLODS, j = n * 3, f = 0.35 + 0.5 * rnd(); k.x[j] = w.x; k.x[j + 1] = y + 0.05; k.x[j + 2] = w.z; k.v[j] = wx * (1 - f) + (rnd() - 0.5) * 2.4; k.v[j + 1] = 1.2 + 2.6 * rnd(); k.v[j + 2] = wz * (1 - f) + (rnd() - 0.5) * 2.4; k.s[n] = 0.012 + 0.03 * rnd() ** 2; }
  }
  function press(t, w, c) {
    if (t.last && Math.hypot(w.x - t.last[0], w.z - t.last[1]) < 0.2) return; const n = t.n % MARKS; if (t.last) t.way += Math.hypot(w.x - t.last[0], w.z - t.last[1]); let hx = w.x - (t.last?.[0] ?? w.x - ux), hz = w.z - (t.last?.[1] ?? w.z - uz); const q = Math.hypot(hx, hz); hx /= q; hz /= q;
    const slide = Math.min(1, w.slip / 5), wide = 0.135 + 0.10 * Math.abs(Math.sin(Math.atan2(c.side, c.v))) + 0.02 * slide; t.last = [w.x, w.z]; if (t.n >= MARKS) return;
    for (const s of [0, 1]) { const e = s ? wide : -wide, x = w.x + hz * e, z = w.z - hx * e, i = (n * 2 + s) * 3; t.pos.set([x, world.surface(x, z) + 0.012, z], i); t.uv.set([s ? 1 : -1, t.way, slide], i); } t.n++; t.g.setDrawRange(0, Math.max(0, t.n - 1) * 6);
  }
  function air(dt) { // every puff and clod moves on
    const wind = 1 + shared.uWind.value * 5, wx = 0.88 * wind * shared.uBlow.value.x, wz = 0.88 * wind * shared.uBlow.value.y, slow = Math.exp(-dt * 2.1);
    for (let n = 0; n < PUFFS; n++) { if ((p.age[n] += dt) > p.life[n]) { p.a[n * 4] = 0; continue; } const j = n * 3, a = p.age[n], t = a / p.life[n], swirl = p.a[n * 4 + 2] * 40;
      p.v[j] = wx + (p.v[j] - wx) * slow + Math.sin(a * 2.3 + swirl) * 0.9 * dt; p.v[j + 1] = 0.16 + (p.v[j + 1] - 0.16) * slow; p.v[j + 2] = wz + (p.v[j + 2] - wz) * slow + Math.cos(a * 1.9 + swirl) * 0.9 * dt; for (let i = 0; i < 3; i++) p.x[j + i] += p.v[j + i] * dt;
      p.a[n * 4] = p.thick[n] * Math.min(1, a / 0.10) * (1 - t) ** 1.4; p.a[n * 4 + 1] = p.size[n] + 1.35 * Math.sqrt(a) + 0.32 * a; p.a[n * 4 + 3] = run.level; }
    for (let n = 0; n < CLODS; n++) if (k.s[n]) { const j = n * 3; k.v[j + 1] -= 9.81 * dt; for (let i = 0; i < 3; i++) k.x[j + i] += k.v[j + i] * dt; if (k.x[j + 1] < run.level - 0.05 && k.v[j + 1] < 0) k.s[n] = 0; }
  }
  const frame = new Matrix4(), body = new Matrix4(), tilt = new Quaternion(), ink = new Color('#e2b08a'), eye = new Vector3();
  function start(o) {
    run = o; seed = 4711; line = (s) => { const at = o.start + s, bend = o.wide * Math.sin(s / o.long * 2 * Math.PI), q = ((s - o.hand) % (o.long / 2) + o.long / 2) % (o.long / 2); return { x: ax + ux * at - uz * bend, z: az + uz * at + ux * bend, v: o.speed, hand: o.hand && s > o.hand - 1 && q < 5, push: o.push }; };
    phys = createCar(ground, line); phys.car.grip = o.grip; p.age.fill(99); k.s.fill(0); nextPuff = nextClod = 0; for (const t of tracks) { t.n = 0; t.last = null; t.way = 0; t.g.setDrawRange(0, 0); } const c = phys.place(0); run.level = world.surface(c.x, c.z); run.at = -(o.before ?? 1.6); run.yaw = c.yaw; run.eye = null;
  }
  return {
    /** Puts the car `t` seconds into its run `o` = { start, speed, wide, long, hand, push, grip, before }. */
    pose(car, t, o, px) {
      if (run !== o || t < run.at - 1e-6) start(o); let rest = Math.min(t - run.at, 12); run.at = t;
      while (rest > 1e-6) { const d = Math.min(rest, 1 / 60); rest -= d; const c = phys.run(d); run.level += (world.surface(c.x, c.z) - run.level) * Math.min(1, d * 3); c.wheels.forEach((w, i) => { throwDust(w, i, c, d); press(tracks[i], w, c); }); air(d); run.yaw += (Math.atan2(Math.sin(c.yaw - run.yaw), Math.cos(c.yaw - run.yaw))) * Math.min(1, d * 1.4); }
      const c = phys.car; car.position.set(c.x, c.y, c.z); car.rotation.set(c.pitch, c.yaw, c.roll, 'YXZ'); let i = 0;
      for (const q of car.children) { if (q.userData.wheel) { const w = c.wheels[i]; q.position.y = CAR.wheel + w.y; q.rotation.set(w.spin % (Math.PI * 2), i < 2 ? c.steer : 0, 0, 'YXZ'); i++; } }
      car.updateMatrixWorld(true); const shade = car.userData.shade; if (shade) { shade.quaternion.copy(car.quaternion).invert().multiply(tilt.setFromAxisAngle(UP, c.yaw)); shade.position.set(0, run.level + 0.03 - c.y, 0); shade.updateMatrixWorld(); } // the soft dark stays flat on the ground
      for (const [g, names] of [[pg, ['position', 'aA']], [kg, ['position', 'aS']], ...tracks.map((r) => [r.g, ['position', 'aU']])]) for (const n of names) g.attributes[n].needsUpdate = true; for (const m of all) m.visible = true;
      const day = Math.max(0.03, Math.min(1, (world.info.el + 3) / 14)); du.uPx.value = px; du.uLit.value.copy(ink).lerp(world.sun.color, 0.18).multiplyScalar(1.12 * day).lerp(shared.uHor.value, 0.25); du.uShade.value.copy(shared.uHor.value).lerp(ink, 0.45).multiplyScalar(0.42);
      frame.makeRotationY(run.yaw).setPosition(eye.set(c.x, run.level, c.z)); return { body: car.matrixWorld, side: frame, lean: -c.roll * 0.8, spin: c.wheels[2].w };
    },
    stop(car) { run = null; for (const m of all) m.visible = false; if (car) { car.rotation.set(0, car.rotation.y, 0, 'XYZ'); for (const c of car.children) if (c.userData.wheel) { c.rotation.set(0, 0, 0); c.position.y = CAR.wheel; } const s = car.userData.shade; if (s) { s.quaternion.identity(); s.position.set(0, 0.006, 0); } } },
  };
}
