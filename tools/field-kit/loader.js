// The loading screen: what is being built, and how far it is. survey.js draws it, in a worker where the browser can.
// Each step is a real one: step() is called right before the work it names. `ms` is how long a step takes on an
// ordinary laptop. It sets the step's share of the bar and how fast the bar moves within it, never beyond its end.
const STEPS = [
  ['engine', 'Starting the 3D engine', 500],
  ['land', 'Reading the height model', 200, 'road'],
  ['parts', 'Loading gear, people and camels', 250],
  ['sky', 'Putting up sun, moon and stars', 350],
  ['ground', 'Spreading sand and sea', 450, 'site'],
  ['site', 'Building camp, hangar and launch pad', 1300, 'places'],
  ['lens', 'Setting up the camera', 300],
  ['base', 'Levelling the ground', 700],
  ['gear', 'Placing your gear', 700, 'gear'],
  ['light', 'Lighting the scene', 2400],
];
const AT_LEAST = 2100; // milliseconds; a loading screen that only flashes up looks like a fault
const veil = document.getElementById('veil'), note = document.getElementById('veil-text'), still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const total = STEPS.reduce((s, [, , ms]) => s + ms, 0), ends = STEPS.map((_, i) => STEPS.slice(0, i + 1).reduce((s, [, , ms]) => s + ms, 0) / total);
const began = performance.now(), wait = (ms) => new Promise((ok) => setTimeout(ok, ms));

let canvas = document.getElementById('survey'), send = () => {}, stop = () => {}; const early = []; let ready = false;
const size = () => ({ w: veil.clientWidth, h: veil.clientHeight, dpr: devicePixelRatio || 1 });
const tell = (...m) => { if (ready) send(...m); else early.push(m); };
const begin = () => { ready = true; send('steps', ends); early.splice(0).forEach((m) => send(...m)); veil.classList.add('drawn'); };
async function onPage() { const run = (await import('./survey.js')).start(canvas, size(), still); send = (what, ...rest) => run[what](...rest); stop = run.stop; begin(); document.fonts?.load('16px Barlow').then(run.font, () => {}); }
try {
  if (!canvas.transferControlToOffscreen) throw 0;
  const worker = new Worker('/tools/field-kit/survey.js', { type: 'module' }); let known = false;
  worker.onmessage = ({ data }) => { if (data !== 'here') { console.debug('Loading screen:', data); return; } known = true; const c = canvas.transferControlToOffscreen(); worker.postMessage(['start', c, size(), still], [c]); send = (...m) => worker.postMessage(m); stop = () => worker.terminate(); begin(); };
  worker.onerror = (e) => { e.preventDefault(); if (!known) onPage().catch(() => {}); };
} catch { onPage().catch(() => {}); }
const fit = () => tell('resize', size()); addEventListener('resize', fit);

/** Announces the next step and gives the browser a moment before the page gets busy with it. */
export async function step(name, more = {}) {
  const i = STEPS.findIndex(([n]) => n === name), [, text, ms, ...layers] = STEPS[i];
  tell('step', { text, ms, layers, from: i ? ends[i - 1] : 0, to: ends[i], ...more }); await wait(0);
}
/** Everything is there: the bar fills up, then `show` runs and the picture changes as from page to page: one step into the display. */
export async function finish(show) {
  await wait(AT_LEAST - (performance.now() - began)); tell('finish'); await wait(320);
  show(); veil.classList.add('gone'); document.getElementById('app').classList.add('entered'); document.body.classList.remove('loading'); removeEventListener('resize', fit); note.textContent = '';
  await wait(1000); veil.hidden = true; tell('report'); await wait(200); stop();
}
export function fail(text) { stop(); document.body.classList.remove('loading'); note.textContent = text; note.className = ''; veil.classList.add('failed'); }
