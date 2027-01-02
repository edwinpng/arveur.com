// How much detail a device can draw fluently. No page code here, so Node can test it.
// At the start a guess from what the browser tells about the device, then a measurement behind the loading screen,
// then a judge that keeps watching: first it changes the resolution of the scene, then whole levels of detail.

/** pixels, dpr: most points of the canvas, all in all and per point of the page. least, most: share of it that the
    scene is drawn at. calm: several pictures are put together to a sharp one at full size (CALM in lens.js), so a smaller share is enough and edges need no
    smoothing of their own. samples: edge smoothing where that is off. sun, lamp: size of their shadow pictures. lights: how many of the
    site's fixed lamps light their surroundings. lens: depth of field, hot
    air and light rays. glow: steps of the glow. people, stones, plants, dust: share of them. far: how far away small
    things are drawn. fine: second layer of ground detail. idle: pause between pictures while nobody touches anything. */
export const LEVELS = [
  { name: 'Minimal', lights: 2, pixels: 0.42e6, dpr: 1, least: 0.7, most: 1, calm: 0, samples: 0, sun: 1024, lamp: 256, lens: 0, glow: 4, flare: 0, people: 0.35, stones: 0.2, plants: 0.35, dust: 0.3, far: 0.42, fine: 0, idle: 48 },
  { name: 'Low', lights: 4, pixels: 0.95e6, dpr: 1.25, least: 0.5, most: 0.85, calm: 1, samples: 0, sun: 1024, lamp: 512, lens: 0, glow: 4, flare: 1, people: 0.6, stones: 0.4, plants: 0.6, dust: 0.5, far: 0.6, fine: 0, idle: 33 },
  { name: 'Medium', lights: 6, pixels: 2.1e6, dpr: 1.75, least: 0.45, most: 0.75, calm: 1, samples: 2, sun: 2048, lamp: 512, lens: 1, glow: 5, flare: 1, people: 0.85, stones: 0.7, plants: 0.8, dust: 0.75, far: 0.8, fine: 1, idle: 28 },
  { name: 'High', lights: 8, pixels: 5.2e6, dpr: 2, least: 0.45, most: 0.75, calm: 1, samples: 4, sun: 4096, lamp: 1024, lens: 1, glow: 6, flare: 1, people: 1, stones: 1, plants: 1, dust: 1, far: 1, fine: 1, idle: 28 },
  { name: 'Best', lights: 8, pixels: 9.5e6, dpr: 3, least: 0.6, most: 1, calm: 1, samples: 4, sun: 4096, lamp: 2048, lens: 1, glow: 6, flare: 1, people: 1, stones: 1, plants: 1, dust: 1, far: 1.6, fine: 1, idle: 15 },
];
export const TOP = LEVELS.length - 1;

/** gpu: name of the graphics chip, if known; coarse: made for fingers; cores, memory (GB): if known. */
export function guess({ gpu = '', coarse = false, tablet = false, cores = 8, memory = 8 }) {
  if (/swiftshader|llvmpipe|software|basic render/i.test(gpu)) return 0;
  if (/^Apple GPU/.test(gpu)) return tablet ? 3 : 2; // Safari names neither the chip nor the true number of cores; the measurement behind the loading screen tells old ones apart
  let l = coarse ? 2 : 3;
  if (/Adreno \(TM\) [2-5]\d\d|Mali-(4|T|G3|G5[0-2])|PowerVR|Apple A([7-9]|1[01])\b|Tegra/i.test(gpu)) l = 0; else if (/Adreno \(TM\) 6[01]\d|Mali-G(5|6[018])|Intel.*(HD Graphics( [2-5]\d\d\d?)?\b|UHD Graphics 6)/i.test(gpu)) l = 1; else if (/RTX|Radeon (RX|Pro) ?[5-9]\d{3}|Apple M\d+ (Pro|Max|Ultra)|Arc.*[AB]\d{3}/i.test(gpu)) l = 4;
  if (memory <= 3 || cores <= 3) l -= 1; return Math.min(TOP, Math.max(0, l));
}

/** Decides from the time that pictures take. feed(ms, now) returns true when level or fit has changed. */
/** small: a phone or tablet. Its memory is shared and a page that takes too much is closed without a word, so the largest pictures stay smaller there; on its small screen nobody sees that. */
export function createJudge({ level = 3, fit = null, fixed = false, small = false }) {
  const failed = {}, fell = (now) => { const f = failed[J.level] ??= { n: 0 }; f.until = now + 60000 * 4 ** f.n++; }; /* a level that was too slow is tried again after one, four, sixteen … minutes */ let list = [], changed = 0, calm = 0;
  const levels = small ? LEVELS.map((q) => ({ ...q, sun: Math.min(q.sun, 2048), pixels: Math.min(q.pixels, 3.2e6) })) : LEVELS;
  const J = {
    level, fit: fit ?? 0.7, fixed, cost: 0,
    get q() { return levels[J.level]; },
    set(l, f = J.fit) { J.level = Math.min(TOP, Math.max(0, l)); J.fit = Math.min(J.q.most, Math.max(J.q.least, f)); list = []; calm = 0; },
    /** Nothing has changed for a while, so measuring now and then is enough. */
    settled(now) { return now - changed > 20000; },
    /** After a jump (a new window size, a cut in the film) old times say nothing. */
    clear(now) { list = []; changed = now; },
    /** Behind the loading screen, with the best of a few pictures. The same laptop can be half as fast while it is busy
        with something else, so this only steps down when it is clearly too slow. Returns true to measure again. */
    first(ms) { if (J.fixed) return false; J.cost = ms; if (ms > 34 && J.level > 0) { J.set(J.level - (ms > 150 ? 3 : ms > 75 ? 2 : 1), 0.75); return true; } if (ms > 16) J.fit = Math.max(J.q.least, J.fit * Math.max(0.6, Math.sqrt(13 / ms))); else if (ms < 10) J.fit = Math.min(J.q.most, J.fit * Math.sqrt(11.5 / ms)); /* now, and not in many small steps in front of the visitor */ return false; },
    /** Between two shots of the film, in the dark: `list` holds the times of the shot that just ended. A film may run a little
        slower, but it keeps its look: first fewer points, and a level only when that is not enough. Returns true after a change. */
    film(list) {
      if (list.length < 6) return false; const m = [...list].sort((a, b) => a - b)[list.length >> 1]; if (m < 23) return false;
      if (J.fit > J.q.least + 0.02) { J.fit = Math.max(J.q.least, J.fit * Math.sqrt(18 / m)); return true; }
      if (J.fixed || m < 34 || J.level === 0 || (J.level === 1 && m < 60)) return false; J.set(J.level - 1, 0.8); return true;
    },
    feed(ms, now) {
      list.push(ms); if (list.length > 15) list.shift(); const slow = J.level > 1 ? 14.5 : 20, bad = list.length > 3 && Math.min(...list.slice(-4)) > slow * 1.9; /* four in a row that are far too slow: nobody should have to wait for the fifteenth */ if (list.length < 11 && !bad) return false; const m = J.cost = [...list].sort((a, b) => a - b)[list.length >> 1]; if (now - changed < (bad ? 700 : 2200)) return false;
      const done = () => { changed = now; list = []; return true; };
      if (m > slow) {
        calm = 0; const need = J.fit * Math.sqrt((slow - 3.5) / m);
        if (need >= J.q.least - 0.04 || (J.fixed && J.fit > J.q.least) || (J.level === 0 && J.fit > J.q.least)) { const f = Math.max(J.q.least, need, J.fit * 0.7); if (J.fit - f < 0.015) return false; J.fit = f; return done(); }
        if (J.fixed || J.level === 0) return false; fell(now); J.set(J.level - (m > 45 ? 2 : 1), Math.min(0.9, J.fit + 0.15)); return done();
      }
      if (m < 10 && J.fit < J.q.most) { const f = Math.min(J.q.most, J.fit * Math.min(1.35, Math.sqrt(11.5 / m))); if (f - J.fit < 0.02 && f < J.q.most) return false; J.fit = f; return done(); /* one big step rather than many: each one builds all pictures anew */ }
      // One level up, drawn at a smaller share at first, costs about as much as this one at full size.
      if (!J.fixed && J.level < TOP && J.fit >= J.q.most && m < 10.5) { if (++calm < 30 || now < (failed[J.level + 1]?.until ?? 0)) return false; J.set(J.level + 1, LEVELS[J.level + 1].least + 0.05); return done(); }
      calm = 0; return false;
    },
  };
  J.set(level, J.fit); return J;
}
