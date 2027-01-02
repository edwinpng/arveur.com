// How the pickup moves: a car with weight, four springs with dampers and four tyres that can slip, driven
// along a line by a simple driver. No page code in here, so the tests can run it in Node.
// Own frame of the car: +x left, +y up, +z forward (as the model in models.js). Metres, seconds, kilograms.
const G = 9.81, STEP = 1 / 240;
export const CAR = { mass: 2150, yaw: 4300, pitch: 3700, roll: 980, cg: 0.72, front: 1.62, rear: 1.55, half: 0.77, wheel: 0.396, spring: 43000, damp: 4300, bar: 9000, grip: 0.74, wheelTurn: 2.6 };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), REST = CAR.mass * G / 4 / CAR.spring;

/** ground(x, z): height of the sand. line(s): { x, z, v }, the point and the wanted speed after s metres;
    with `hand` the driver pulls the handbrake there, `push` is the torque on each rear wheel. */
export function createCar(ground, line) {
  const W = [[CAR.half, CAR.front], [-CAR.half, CAR.front], [CAR.half, -CAR.rear], [-CAR.half, -CAR.rear]];
  const c = { s: 0, t: 0, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, v: 0, side: 0, up: 0, turn: 0, pitching: 0, rolling: 0, steer: 0, wheels: W.map(() => ({ y: 0, spin: 0, w: 0, load: 0, slip: 0, x: 0, z: 0, ground: 0 })) };
  /** Puts the car on its line at s, already rolling. */
  function place(s) {
    const a = line(s), b = line(s + 1); c.s = s; c.t = 0; c.x = a.x; c.z = a.z; c.yaw = Math.atan2(b.x - a.x, b.z - a.z); c.v = a.v; c.side = c.up = c.turn = c.pitch = c.roll = c.pitching = c.rolling = c.steer = 0; c.y = ground(a.x, a.z);
    for (const w of c.wheels) { w.w = a.v / CAR.wheel; w.spin = 0; w.y = 0; } for (let i = 0; i < 240; i++) springs(STEP); return c;
  }
  function springs(dt) { // body on four springs: heave, pitch and roll
    const sin = Math.sin(c.yaw), cos = Math.cos(c.yaw); let lift = 0, nod = 0, lean = 0; const squeeze = [];
    W.forEach(([x, z], i) => { const w = c.wheels[i]; w.x = c.x + x * cos + z * sin; w.z = c.z - x * sin + z * cos; w.ground = ground(w.x, w.z);
      const body = c.y - z * c.pitch + x * c.roll, speed = c.up - z * c.pitching + x * c.rolling, q = w.ground - body + REST, last = w.q ?? q, qv = clamp((q - last) / dt, -4, 4); w.q = q; squeeze[i] = q;
      let f = CAR.spring * q + CAR.damp * (qv * 0.9 + (speed < 0 ? -speed * 0.1 : 0)); if (q > REST + 0.13) f += 260000 * (q - REST - 0.13); w.load = Math.max(0, f); w.y = clamp(q - REST, -0.13, 0.17); });
    for (const [a, b] of [[0, 1], [2, 3]]) { const f = CAR.bar * (squeeze[a] - squeeze[b]); c.wheels[a].load = Math.max(0, c.wheels[a].load + f); c.wheels[b].load = Math.max(0, c.wheels[b].load - f); }
    W.forEach(([x, z], i) => { const f = c.wheels[i].load; lift += f; nod -= f * z; lean += f * x; });
    c.up += (lift / CAR.mass - G) * dt; c.pitching += (nod + c.push[0]) / CAR.pitch * dt; c.rolling += (lean + c.push[1]) / CAR.roll * dt; c.y += c.up * dt; c.pitch += c.pitching * dt; c.roll += c.rolling * dt;
  }
  c.push = [0, 0];
  function drive(dt) {
    // the driver looks ahead along the line and steers for that point; the foot keeps the wanted speed
    let best = 1e9, at = c.s; for (let q = c.s; q < c.s + 3; q += 0.25) { const p = line(q), d = (p.x - c.x) ** 2 + (p.z - c.z) ** 2; if (d < best) { best = d; at = q; } } c.s = at;
    const far = 4 + c.v * 0.42, p = line(c.s + far), dx = p.x - c.x, dz = p.z - c.z, sin = Math.sin(c.yaw), cos = Math.cos(c.yaw), left = dx * cos - dz * sin, ahead = dx * sin + dz * cos;
    const want = clamp(Math.atan2(2 * (CAR.front + CAR.rear) * left, dx * dx + dz * dz) * 1.05 - 0.16 * c.turn + 1.0 * Math.atan2(c.side, Math.max(3, c.v)), -0.6, 0.6); c.steer += clamp(want - c.steer, -5 * dt, 5 * dt);
    const gas = clamp((line(c.s).v - c.v) * 0.7, -1, 1); let fx = 0, fy = 0, mz = 0;
    W.forEach(([x, z], i) => {
      const w = c.wheels[i], a = i < 2 ? c.steer : 0, vx = c.side + c.turn * z, vz = c.v - c.turn * x, sa = Math.sin(a), ca = Math.cos(a), roll = vx * sa + vz * ca, slide = vx * ca - vz * sa;
      const now = line(c.s), torque = now.hand && i > 1 ? -clamp(w.w * 400, -2600, 2600) : gas > 0 ? (i < 2 ? 240 : (now.push || 1150) * clamp(1.6 - 3.2 * Math.abs(Math.atan2(c.side, Math.max(3, c.v))), 0.25, 1)) * gas : -clamp(w.w * 400, -1500, 1500) * -gas, sx = (w.w * CAR.wheel - roll) / Math.max(2.5, Math.abs(roll)), sy = -Math.atan2(slide, Math.max(2.5, Math.abs(roll))), s = Math.hypot(sx * 1.0, sy) + 1e-6;
      const mu = (c.grip || CAR.grip) * Math.sin(1.45 * Math.atan(7.5 * s)), f = mu * w.load, along = f * sx / s, across = f * sy / s; w.slip = Math.hypot(w.w * CAR.wheel - roll, slide) * Math.min(1, w.load / 5000);
      w.w += (torque - along * CAR.wheel - w.w * 1.2) / CAR.wheelTurn * dt; w.spin += w.w * dt; const Fx = along * sa + across * ca, Fz = along * ca - across * sa; fx += Fx; fy += Fz; mz += Fx * z - Fz * x;
    });
    fy -= 0.9 * c.v * Math.abs(c.v) + 160 * Math.sign(c.v); // air and soft sand
    c.push = [-fy * CAR.cg, -fx * CAR.cg * -1]; const ax = fx / CAR.mass, az = fy / CAR.mass; c.side += (ax - c.turn * c.v) * dt; c.v += (az + c.turn * c.side) * dt; c.turn += mz / CAR.yaw * dt; c.yaw += c.turn * dt;
    const s2 = Math.sin(c.yaw), c2 = Math.cos(c.yaw); c.x += (c.v * s2 + c.side * c2) * dt; c.z += (c.v * c2 - c.side * s2) * dt;
  }
  let rest = 0;
  return { car: c, place(s) { rest = 0; return place(s); },
    /** Runs on by dt seconds in small, always equal steps, so that the same shot looks the same on every computer. */
    run(dt, each) { rest += Math.min(dt, 3); while (rest >= STEP) { rest -= STEP; drive(STEP); springs(STEP); c.t += STEP; each?.(STEP); } return c; } };
}
