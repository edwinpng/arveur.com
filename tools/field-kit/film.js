// The film that runs when nobody touches the planner: slow moves past the gear that is really in the
// kit, in other places, at other hours and in other weather. Each shot is drawn from what is there.
import { MathUtils, Vector3 } from '/vendor/three/three.min.mjs';
import { moonAt } from './climate.js';
import { before, levelOf, on } from './land.js';
import { aim, PLACES } from './world.js';

const V = (x, y, z) => new Vector3(x, y, z);
const at = (x, y, z) => { const [a, b] = aim(x, z); return V(a, y, b); }; // on the layout drawing, see world.js
const here = (x, y, z) => { const [a, b] = aim(x, z, PLACES.site.look); return V(a, y, b); }; // the same at the launch site, which is seen from another side
const ahead = (d, s, y) => { const [a, b] = before('base', d, s); return V(a, y, b); }; // metres ahead of the first camera, and to its right
/** A point given in an item's own frame: right, up, forward. */
const by = (i, x, y, z) => V(i.x + x * Math.cos(i.r) + z * Math.sin(i.r), i.y + y, i.z - x * Math.sin(i.r) + z * Math.cos(i.r));
const later = (date, days) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 864e5).toISOString().slice(0, 10);
/** The closest night to this date with (almost) no moon. */
function darkNight(date) { for (let d = 0; d < 16; d++) for (const s of [d, -d]) { const n = later(date, s); if (moonAt(n, 23).lit < 0.04) return n; } return date; }

/** items: what stands there; name: item => text. Returns shots with start and end of the camera's move. */
export function shots(items, date, name, height, track) {
  const one = (t, n = 0) => items.filter((i) => i.t === t)[n], label = (t) => { const n = items.filter((i) => i.t === t).length; return n > 1 ? `${n} × ${name(t)}` : name(t); };
  const pad = PLACES.site.pad, padY = height(...pad) + 0.5, night = darkNight(date), list = [];
  const shot = (o) => list.push({ sec: 4.6, fov: 32, blur: 7, where: 'site', date, weather: 'clear', ...o });
  const with_ = (t, f, n) => { const i = one(t, n); if (i) f(i); };

  shot({ sec: 6, hour: 5.72, hourTo: 6.2, fov: 26, blur: 3, a: here(-15, 1.0, 13.5), b: here(-10.5, 1.7, 12.5), ta: here(3, 1.9, -4), tb: here(3, 2.1, -4), label: 'First light at the launch site' });
  const P = PLACES.site.at, to = (a, x, y, z) => { const p = on(a, x, z); return V(p[0] - P[0], levelOf(a) - PLACES.site.level + y, p[1] - P[1]); }; // the real buildings, from a drone
  shot({ sec: 7, hour: 6.35, hourTo: 6.5, fov: 27, blur: 5, a: to('pad', 112, 24, 70), b: to('pad', 82, 32, 92), ta: to('pad', 34, 5, -4), tb: to('pad', 32, 6, -8), label: 'Etlaq Spaceport from above' });
  with_('monitor', (i) => shot({ hour: 20.4, blur: 9, fov: 30, a: by(i, -0.75, 0.46, 1.0), b: by(i, 0.95, 0.4, 0.95), ta: by(i, 0.1, 0.31, 0), tb: by(i, 0.8, 0.3, 0), label: label('monitor') }));
  with_('tele', (i) => shot({ hour: 17.9, blur: 10, fov: 30, a: by(i, -0.62, 0.26, -0.72), b: by(i, -0.3, 0.17, -0.62), ta: by(i, 0, 0.07, 0.12), tb: by(i, 0.02, 0.08, 0.2), label: label('tele') }));
  // the pickup on the plain: from a car beside it, sliding past a camera in the sand, and through the camera on its door
  with_('pickup', (i) => {
    const calm = { speed: 14.5, wide: 2.6, long: 56, grip: 0.74 }, wild = { start: 44, speed: 16.5, wide: 3.6, long: 60, hand: 24, push: 2400, grip: 0.58 }, [ax, az] = track.from, dx = track.to[0] - ax, dz = track.to[1] - az, n = Math.hypot(dx, dz);
    const post = (s, east, up) => { const x = ax + dx / n * s + dz / n * east, z = az + dz / n * s - dx / n * east; return V(x, height(x, z) + up, z); };
    shot({ sec: 5.4, hour: 17.4, fov: 37, blur: 2, cam: 'side', drive: { ...calm, start: 40 }, a: V(-6.8, 0.75, 6.2), b: V(-8.2, 1.15, -0.5), ta: V(0, 0.8, -0.2), tb: V(0, 0.85, -1.4), label: label('pickup') });
    shot({ sec: 5.6, hour: 17.55, fov: 30, blur: 2, cam: 'post', drive: wild, a: post(wild.start + 74, 11.5, 0.5), b: post(wild.start + 75, 11.2, 0.66), ta: V(0, 0.75, 0.6), tb: V(0, 0.8, -1.2), label: 'Sideways through the sand' });
    if (items.some((q) => q.m)) shot({ sec: 5.2, hour: 17.9, fov: 62, blur: 2, cam: 'body', drive: { ...calm, start: 120, wide: 2.2 }, a: V(1.34, 0.95, -0.7), b: V(1.3, 0.88, -0.35), ta: V(1.02, 0.62, 2.4), tb: V(1.0, 0.66, 2.4), label: 'Shot from the car mount' }); });
  with_('light', (i) => shot({ hour: 18.9, weather: 'dust', blur: 6, fov: 40, a: by(i, 2.3, 0.55, 2.7), b: by(i, 1.3, 0.8, 2.9), ta: by(i, 0, 1.75, 0), tb: by(i, 0, 1.9, 0), label: label('light') }));
  shot({ sec: 5.4, hour: 18.15, fov: 24, blur: 6, a: to('pad', 52, 1.4, -25), b: to('pad', 50, 1.7, -24), ta: to('pad', 37, 3.6, 4), tb: to('pad', 37.4, 5.2, 4), label: 'Launch pad' });
  shot({ sec: 5.4, where: 'base', hour: 17.35, fov: 28, blur: 6, a: ahead(34.5, 11, 1.25), b: ahead(36.5, 8.6, 1.5), ta: ahead(49, 2.6, 2.2), tb: ahead(49, 3, 2.1), label: 'Integration hangar' });
  with_('drum', (i) => shot({ hour: 17.6, blur: 10, fov: 30, a: by(i, 1.05, 0.13, 1.0), b: by(i, 0.42, 0.2, 1.05), ta: by(i, 0, 0.22, 0), tb: by(i, 0, 0.23, 0), label: label('drum') }));
  shot({ sec: 7, where: 'coast', hour: 5.98, hourTo: 6.14, fov: 30, blur: 4, a: V(4.5, 0.3, 40), b: V(6.5, -0.2, 39.2), ta: V(15, -0.9, 35.6), tb: V(16, -0.8, 35.4), label: 'Arabian Sea, 750 m from the pad' });
  shot({ sec: 6, hour: 18.42, hourTo: 18.55, fov: 26, blur: 5, a: to('camp', 104, 11, 62), b: to('camp', 88, 9, 66), ta: to('camp', 20, 2, 6), tb: to('camp', 14, 2, 6), label: 'Camp and mission control' });
  with_('drone', (i) => shot({ hour: 18.75, blur: 6, fov: 30, a: by(i, 1.15, 2.85, -1.25), b: by(i, 0.35, 3.1, -1.6), ta: by(i, 0, 3.3, 0), tb: by(i, 0, 3.3, 0), label: label('drone') }));
  with_('dish', (i) => shot({ sec: 6.5, date: night, hour: 22.4, hourTo: 23.9, fov: 46, blur: 2, a: V(i.x - 1.35, i.y + 0.32, i.z - 1.75), b: V(i.x - 1.1, i.y + 0.42, i.z - 1.6), ta: V(i.x + 0.9, i.y + 1.02, i.z + 1.2), tb: V(i.x + 0.9, i.y + 1.2, i.z + 1.2), focus: 1.8, stars: true, label: label('dish') }));
  shot({ where: 'base', hour: 12.6, fov: 9, blur: 5, a: at(6, 1.5, 8), b: at(8.5, 1.5, 7), ta: at(66, 1.9, 0.5), tb: at(66, 1.9, 2), label: `Midday heat` });
  with_('gimbal', (i) => shot({ hour: 17.8, blur: 10, fov: 30, a: by(i, -0.45, 0.2, 0.62), b: by(i, 0.32, 0.32, 0.66), ta: by(i, 0.02, 0.26, 0), tb: by(i, 0.02, 0.29, 0), label: label('gimbal') }));
  shot({ hour: 6.4, weather: 'fog', fov: 34, blur: 4, a: here(-8.5, 1.35, 6.2), b: here(-3.5, 1.3, 7.4), ta: here(-1, 1.35, -1), tb: here(1.2, 1.35, -1), label: 'Sea fog before sunrise' });
  shot({ sec: 5.2, where: 'view', hour: 18.2, fov: 30, blur: 3, a: at(-13, 2.2, 6), b: at(-9, 1.7, 7.5), ta: at(-3, 2.0, -8), tb: at(0.5, 1.8, -8), label: 'Viewing area' });
  with_('generator', (i) => shot({ hour: 18.05, blur: 9, fov: 32, a: by(i, -1.1, 0.3, 1.15), b: by(i, -0.5, 0.42, 1.25), ta: by(i, 0, 0.24, 0), tb: by(i, 0, 0.22, 0), label: label('generator') }));
  return list;
}

const swing = (t, k) => Math.sin(t * 0.9 + k) * 0.5 + Math.sin(t * 1.7 + k * 2.3) * 0.3 + Math.sin(t * 2.9 + k * 1.1) * 0.12;
/** Puts the camera where it belongs `t` seconds into a shot, with a trace of a held camera. */
export function frame(shot, t, camera, look, car) {
  const k = MathUtils.clamp(t / shot.sec, 0, 1), e = k + 0.16 * Math.sin(Math.PI * 2 * k) / -6.283 * 2; // nearly even speed, soft at both ends
  camera.position.lerpVectors(shot.a, shot.b, e); look.lerpVectors(shot.ta, shot.tb, e);
  if (car) { if (shot.cam === 'post') { look.applyMatrix4(car.side); shot.eye = t < (shot.was ?? 9) || !shot.eye ? look.clone() : shot.eye.lerp(look, 1 - Math.exp(-(t - shot.was) * 9)); shot.was = t; look.copy(shot.eye); } else { const m = car[shot.cam]; camera.position.applyMatrix4(m); look.applyMatrix4(m); } } // a tripod pans after the car, a little late
  const d = camera.position.distanceTo(look), s = d * (shot.cam === 'post' ? 0.005 : 0.0028);
  look.x += swing(t, 1) * s; look.y += swing(t, 4) * s; look.z += swing(t, 7) * s; camera.lookAt(look); if (shot.cam === 'body') camera.rotateZ(car.lean); return shot.focus || d;
}
