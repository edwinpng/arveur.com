// Turns a setup into a few hundred bytes and back: for the file, the link and the list of saved setups.
// Numbers become whole centimetres, gear is grouped by kind, and the result is compressed.
// No page code in here, so the tests can run it in Node.
const HEAD = [70, 75, 50]; // "FK2"
const PLACES = ['site', 'view', 'coast', 'base'], // files hold the number: only add at the end
  c = (v) => Math.round(v * 100), LIMIT = 400000;

async function pipe(bytes, stream, limit = Infinity) {
  const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader(), parts = []; let n = 0;
  for (;;) { const { done, value } = await reader.read(); if (done) break; n += value.length; if (n > limit) { reader.cancel(); throw new Error('too large'); } parts.push(value); }
  const out = new Uint8Array(n); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out;
}

export async function encode(s) {
  const g = {}; for (const i of s.items) (g[i.t] ||= []).push([c(i.x), c(i.z), c(i.r), ...(i.m ? i.m.map((v) => Math.round(v * 1000)) : [])]);
  const o = { w: PLACES.indexOf(s.where), d: s.date, h: c(s.hour), s: s.weather, g }; if (s.mains) o.m = 1; if (s.mark) o.k = s.mark; if (s.ideas.length) o.i = s.ideas; if (Object.keys(s.own).length) o.o = s.own; if (Object.keys(s.set).length) o.f = s.set;
  const body = await pipe(new TextEncoder().encode(JSON.stringify(o)), new CompressionStream('deflate-raw')), out = new Uint8Array(body.length + 3); out.set(HEAD); out.set(body, 3); return out;
}
/** The setup as app.js knows it, still unchecked: app.js runs it through clean(). Throws if it is no setup. */
export async function decode(bytes) {
  if (bytes.length > LIMIT || HEAD.some((v, i) => bytes[i] !== v)) throw new Error('not a setup');
  const o = JSON.parse(new TextDecoder().decode(await pipe(bytes.slice(3), new DecompressionStream('deflate-raw'), LIMIT))), items = [];
  for (const [t, l] of Object.entries(o.g || {})) for (const p of Array.isArray(l) ? l.slice(0, 250) : []) if (Array.isArray(p)) items.push({ t, x: p[0] / 100, z: p[1] / 100, r: p[2] / 100, ...(p.length === 9 ? { m: p.slice(3).map((v) => v / 1000) } : {}) });
  return { v: 1, where: PLACES[o.w], date: o.d, hour: o.h / 100, weather: o.s, mains: o.m === 1, mark: o.k ?? '', items, ideas: o.i || [], own: o.o || {}, set: o.f || {} };
}
export const toText = (b) => { let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
export const fromText = (t) => Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/')), (x) => x.charCodeAt(0));
