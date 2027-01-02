// Field kit planner: the kit itself (what, how many, where), the panels, saving and sharing.
// The 3D picture is in stage.js; figures and rules are in catalog.js, pack.js, checks.js, climate.js.
import { CATEGORIES, HOW, ITEMS } from './catalog.js';
import { clock, compass, conditions, crossings, moonAt, sunAt, sunTimes, WEATHER } from './climate.js';
import { check, elsewhere } from './checks.js';
import { CONTAINER, plan, sheet, totals, where } from './pack.js';
import { decode, encode, fromText, toText } from './store.js';
import { fail, finish, step } from './loader.js';

const $ = (id) => document.getElementById(id);
const h = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); for (const [k, v] of Object.entries(props.attrs || {})) e.setAttribute(k, v); e.append(...kids.filter((k) => k != null && k !== false)); return e; };
const svg = (d) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 20 20'); s.setAttribute('aria-hidden', 'true'); const p = document.createElementNS(s.namespaceURI, 'path'); p.setAttribute('d', d); s.append(p); return s; };
const num = (v, d = 1) => v.toLocaleString('en', { maximumFractionDigits: d });
const app = $('app'), KEY = 'field-kit', SAVES = 'field-kit-saves', PREFS = 'field-kit-prefs';
const PLACE_NAMES = { view: 'Viewing area', base: 'Base', site: 'Launch site', coast: 'Coast' }; // the way from the road down to the sea
const ICONS = {
  clear: 'M10 6.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7M10 2v1.5M10 16.5V18M2 10h1.5M16.5 10H18M4.3 4.3l1.1 1.1M14.6 14.6l1.1 1.1M4.3 15.7l1.1-1.1M14.6 5.4l1.1-1.1',
  haze: 'M6 9.5a4 4 0 0 1 8 0M10 3v1.2M4 5.2l.9.9M16 5.2l-.9.9M2.5 12.5h15M4.5 15h11M7 17.5h6',
  wind: 'M2.5 8h9a2.3 2.3 0 1 0-2.2-3M2.5 11.5h12.3a2.3 2.3 0 1 1-2.2 3M2.5 15h5.5',
  dust: 'M3 4h14M4.5 7h11M6 10h9M7.5 13H13M9 16h2.5',
  fog: 'M5.5 9.5a3 3 0 0 1 .6-5.9 4.4 4.4 0 0 1 8.2 1.3 2.4 2.4 0 0 1 .2 4.6M3 12.5h14M5 15.2h10M7.5 18h5',
  rain: 'M5.7 11.5a3.2 3.2 0 0 1-.2-6.4 4.7 4.7 0 0 1 8.9-.4 3.4 3.4 0 0 1-.3 6.8zM7 14l-.9 2.6M10.4 14l-.9 2.6M13.8 14l-.9 2.6',
  cloud: 'M5.7 15.5a3.4 3.4 0 0 1-.3-6.8 5 5 0 0 1 9.5-.4 3.6 3.6 0 0 1-.4 7.2z',
};

// --- The kit people see first --------------------------------------------------------------------------
// The planned part is the list the PR team named; ideas are ours, and stay out of the totals until
// they are confirmed. Positions in metres; the desk looks towards the pad.
const A = -0.62 - 100 * Math.PI / 180;
const L = (x, z, r = 0) => [x * Math.cos(A) + z * Math.sin(A), -x * Math.sin(A) + z * Math.cos(A), r + A];
function starter() {
  const put = [
    ['tent', L(0, 0)], ['table', L(-0.98, -0.45)], ['table', L(0.98, -0.45)], ['chair', L(-0.95, 0.62, Math.PI + 0.15)], ['chair', L(0.62, 0.7, Math.PI - 0.3)],
    ['monitor', L(-1.56, -0.5, 0.16)], ['monitor', L(-0.97, -0.56)], ['monitor', L(-0.38, -0.5, -0.16)],
    ['laptop', L(0.42, -0.4, 0.06)], ['switch', L(0.88, -0.58)], ['cells', L(0.95, -0.24, 0.3)], ['gimbal', L(1.32, -0.48, -0.5)],
    ['vtripod', L(-4.0, -1.5, Math.PI - 0.12)], ['tele', L(-4.0, -1.5, Math.PI - 0.12)], ['tripod', L(3.5, 2.5, -2.3)], ['camera', L(3.5, 2.5, -2.3)], ['tripod', L(-5.3, 0.2, 2.4)],
    ['light', L(-3.0, 3.2, 2.35)], ['light', L(3.3, -1.9, -0.95)],
    ['dish', L(4.4, -0.6, 2.6)], ['drum', L(2.75, 0.55, 0.4)], ['drum', L(-2.8, 0.75, -0.3)], ['drum', L(5.4, -2.2, 0.9)],
    ['drone', L(6.3, -2.6, Math.PI + 0.2)], ['generator', L(7.6, -5.2, 0.5)],
    ['pickup', L(11.4, -2.4, -1.2)], ['magcam', L(11.4, -2.4, -1.2), [0.95, 0.82, 0.75, 1, 0, 0]], ['magcam', L(11.4, -2.4, -1.2 + Math.PI), [0, 1.12, 1.7, 0, 1, 0]],
  ];
  return { v: 1, where: 'site', date: today(), hour: 12, weather: 'clear', mains: false, mark: 'WARR Rocketry', items: put.map(([t, [x, z, r], m]) => ({ t, x, z, r, ...(m && { m }) })), ideas: ['tent', 'table', 'chair', 'laptop', 'generator', 'pickup', 'magcam'], own: {}, set: {} };
}

// --- Reading kits from storage or a link: nothing in them is trusted ----------------------------------------
const isNum = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const isDate = (v) => /^20[23]\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v);
const dayName = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const figures = (o) => { const r = {}; for (const [k, hi] of [['l', 600], ['w', 600], ['h', 600], ['kg', 2000]]) if (isNum(o?.[k], 0.01, hi)) r[k] = o[k]; if (o?.how in HOW) r.how = o.how; return r; };
function clean(raw) {
  if (!raw || raw.v !== 1 || !Array.isArray(raw.items)) return null;
  const s = { v: 1, where: Object.hasOwn(PLACE_NAMES, raw.where) ? raw.where : 'site', date: isDate(raw.date) ? raw.date : today(), hour: isNum(raw.hour, 0, 23.99) ? raw.hour : 12, weather: Object.hasOwn(WEATHER, raw.weather) ? raw.weather : 'clear', mains: raw.mains === true, mark: String(raw.mark ?? 'WARR Rocketry').slice(0, 28), items: [], ideas: [], own: {}, set: {} };
  for (const [id, o] of Object.entries(raw.own || {}).slice(0, 60)) if (o) { const f = figures(o); if (/^own\d{1,6}$/.test(id) && f.l && f.w && f.h && f.kg) s.own[id] = { name: String(o.name || 'Item').slice(0, 60), how: 'ship', ...f }; }
  const known = (t) => typeof t === 'string' && (Object.hasOwn(ITEMS, t) || Object.hasOwn(s.own, t));
  for (const [id, o] of Object.entries(raw.set || {})) if (Object.hasOwn(ITEMS, id)) { const f = figures(o); if (Object.keys(f).length) s.set[id] = f; }
  for (const i of raw.items.slice(0, 250)) if (i && known(i.t) && isNum(i.x, -40, 40) && isNum(i.z, -40, 40)) s.items.push({ t: i.t, x: i.x, z: i.z, r: isNum(i.r, -10, 10) ? i.r : 0, ...(Array.isArray(i.m) && i.m.length === 6 && i.m.every((v) => isNum(v, -4, 4)) && Math.hypot(...i.m.slice(3)) > 0.5 && { m: [...i.m] }) });
  if (Array.isArray(raw.ideas)) s.ideas = raw.ideas.filter(known);
  return s;
}
const stored = (key) => { try { return clean(JSON.parse(localStorage.getItem(key))); } catch { return null; } };
const r2 = (v) => Math.round(v * 100) / 100;
const pure = () => ({ ...state, items: state.items.map(({ t, x, z, r, m }) => ({ t, x: r2(x), z: r2(z), r: r2(r), ...(m && { m }) })) });
/** A setup in the address: #s= is the compact form, #k= the longer one of the first version. */
async function fromLink() {
  const m = /^#(s|k)=([\w-]{10,60000})$/.exec(location.hash); if (!m) return null;
  try { return clean(m[1] === 's' ? await decode(fromText(m[2])) : JSON.parse(new TextDecoder().decode(fromText(m[2])))); } catch { return null; }
}
const readList = (key, empty) => { try { return JSON.parse(localStorage.getItem(key)) ?? empty; } catch { return empty; } }, keep = (key, v) => { try { localStorage.setItem(key, JSON.stringify(v)); return true; } catch { return false; } };
// The page opens on today's date, not on any planned one.
const today = () => { const d = new Date(), y = Math.min(2035, Math.max(2026, d.getFullYear())); return `${y}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const prefs = { mouse: 'fusion', reverse: false, locked: false, quality: 'auto', ...readList(PREFS, {}) };

const shared = await fromLink();
let guest = !!shared, state = shared || stored(KEY) || starter(), opening = false, stage = null, nextId = 1;
const number = () => { const seen = {}; for (const i of state.items) { i.id ||= nextId++; if (i.n == null) i.n = seen[i.t] || 0; seen[i.t] = Math.max(seen[i.t] || 0, i.n + 1); } };
number();
const typeOf = (t) => (state.own[t] ? { id: t, cat: 'own', own: true, r: Math.max(0.15, Math.hypot(state.own[t].l, state.own[t].w) / 220), ...state.own[t] } : { ...ITEMS[t], ...state.set[t] });
const isIdea = (t) => state.ideas.includes(t);
function rows() {
  const order = [...Object.keys(ITEMS), ...Object.keys(state.own)], by = new Map();
  for (const i of state.items) by.set(i.t, (by.get(i.t) || 0) + 1);
  return order.filter((t) => by.has(t)).map((t) => ({ ...typeOf(t), count: by.get(t), idea: isIdea(t), measured: !!(state.set[t] && ['l', 'w', 'h', 'kg'].some((k) => k in state.set[t])) || !!state.own[t] }));
}

let saveTimer = 0;
function save() { if (guest) return; clearTimeout(saveTimer); saveTimer = setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(pure())); } catch { /* private window: the kit lasts until the page closes */ } }, 250); }

// --- Drawing the state -----------------------------------------------------------------------------------------
const powered = () => state.mains || state.items.some((i) => ITEMS[i.t]?.supply);
function kitChanged({ drop = false } = {}) { number(); stage?.setItems(state.items, typeOf, { drop, powered: powered(), mains: state.mains, mark: state.mark }); sums(); if (app.dataset.view === 'container') loadUp(); refresh(); save(); }
// The small map on the page and the large one in the panel
let chart = null, heading = 0, mapped = '';
function drawMaps(force) { if (!chart) return; const key = `${state.where} ${Math.round(heading * 40)} ${panel}`; if (!force && key === mapped) return; mapped = key; chart.map.drawMap($('map'), state.where, heading, false); const big = document.querySelector('.chart'); if (big) chart.map.drawMap(big, state.where, heading, true); }
function go(n) { if (n === state.where) return; state.where = n; skyChanged(); if (panel) refresh(); }
function skyChanged() { drawMaps(); stage?.setSky(state); face(); sums(); if (panel === 'gaps') refresh(); save(); }
function read(v) { // the clock and the line below it, for the setup or for a shot of the film
  const c = conditions(v.date, v.hour, v.weather); $('clock').textContent = clock(v.hour);
$('now').replaceChildren(...[WEATHER[v.weather].name, `${c.temp} °C`, `Wind ${compass(c.from)} ${c.wind} km/h`, c.uv > 2 && [`UV ${c.uv}`, h('span', { className: 'word', textContent: ` ${UV.find(([to]) => c.uv <= to)[1]}` })]].filter(Boolean).map((t) => h('span', {}, ...[t].flat())));
}
function face() {
  read(state); $('hour').value = state.hour; $('hour').setAttribute('aria-valuetext', clock(state.hour)); drawDay();
  for (const s of document.querySelectorAll('[data-k]')) s.value = String(state[s.dataset.k]);
  for (const b of $('where').children) { const on = b.dataset.place === state.where; b.setAttribute('aria-checked', on); b.tabIndex = on ? 0 : -1; }
  for (const b of $('sky').children) { const on = b.dataset.w === state.weather; b.setAttribute('aria-checked', on); b.tabIndex = on ? 0 : -1; }
}
function conds() { return { date: state.date, hour: state.hour, weather: state.weather, where: state.where, mains: state.mains }; }
function kitMap() { return new Map(rows().map((r) => [r.id, r])); }
function sums() { const t = totals(rows()), kg = t.ship.kg + t.dg.kg; $('sum').textContent = `${num(kg, 0)} kg`; const n = check(kitMap(), conds()).filter((c) => !c.ask).length; $('gap-count').textContent = n || ''; }

// The strip: each column has the colour of the sky at that hour. The lines are the real heights of sun and
// moon through the day, from 90 degrees below to 90 degrees above the horizon, taken point by point from
// climate.js. In spring the sun climbs almost to the zenith here, which is why its line has such a sharp top.
let skyColour = null, plain = null, plainKey = '';
const HORIZON = 0.56, heightOn = (H, el) => H * (HORIZON - el / 90 * 0.5);
function drawDay() {
  const c = $('day'), b = c.getBoundingClientRect(), k = Math.min(devicePixelRatio, 2), W = Math.round(b.width * k), H = Math.round(b.height * k); if (!W || !skyColour) return;
  if (c.width !== W || c.height !== H) { c.width = W; c.height = H; } const x = c.getContext('2d'), y = (el) => heightOn(H, el), key = `${W} ${H} ${state.date} ${state.weather} ${document.fonts?.check('16px Barlow')}`;
  if (plainKey !== key) { plainKey = key; plain = document.createElement('canvas'); plain.width = W; plain.height = H; dayBack(plain.getContext('2d'), W, H, k, y); }
  x.drawImage(plain, 0, 0);
  // the line of now, with the sun and the moon each at its own height
  const px = Math.min(W - k, Math.max(k, state.hour / 24 * W)), at = (el, r) => [Math.min(W - r - k, Math.max(r + k, px)), Math.min(H - r - k, Math.max(r + k, y(el)))];
  x.strokeStyle = 'rgba(255,255,255,.9)'; x.lineWidth = 1.5 * k; x.beginPath(); x.moveTo(px, 0); x.lineTo(px, H); x.stroke();
  const mo = moonAt(state.date, state.hour), waxing = moonAt(state.date, state.hour + 6).lit > mo.lit, s = sunAt(state.date, state.hour);
  { const r = 5.5 * k, [mx, my] = at(mo.el, r); x.globalAlpha = mo.el > -0.8 ? 1 : 0.4; x.fillStyle = '#39415a'; x.beginPath(); x.arc(mx, my, r, 0, 7); x.fill(); x.save(); x.translate(mx, my); if (!waxing) x.scale(-1, 1); x.fillStyle = '#eef2ff'; x.beginPath(); x.arc(0, 0, r, -Math.PI / 2, Math.PI / 2); x.ellipse(0, 0, r * Math.abs(1 - 2 * mo.lit), r, 0, Math.PI / 2, -Math.PI / 2, mo.lit < 0.5); x.fill(); x.restore(); x.strokeStyle = '#c9d4f2'; x.lineWidth = k; x.beginPath(); x.arc(mx, my, r, 0, 7); x.stroke(); }
  { const r = 6.5 * k, [sx, sy] = at(s.el, r); x.globalAlpha = s.el > -0.8 ? 1 : 0.4; x.fillStyle = '#ffd27a'; x.beginPath(); x.arc(sx, sy, r, 0, 7); x.fill(); x.strokeStyle = '#fff'; x.lineWidth = 1.5 * k; x.stroke(); x.globalAlpha = 1; }
}
// UV index, in the steps and colours of the World Health Organization
const UV = [[2, 'low', ''], [5, 'moderate', '#f0c419'], [7, 'high', '#f08a24'], [10, 'very high', '#e0382c'], [99, 'extreme', '#a855d6']];
function dayBack(x, W, H, k, y) {
  const h0 = H * HORIZON, step = Math.max(2, Math.round(3 * k));
  for (let i = 0; i < W; i += step) { const { el } = sunAt(state.date, i / W * 24), [zen, hor] = skyColour(el), g = x.createLinearGradient(0, 0, 0, h0); g.addColorStop(0, zen); g.addColorStop(1, hor); x.fillStyle = g; x.fillRect(i, 0, step + 1, h0 + 1); x.fillStyle = el > 2 ? '#8d7150' : el > -7 ? '#5a4438' : '#1c1a1d'; x.fillRect(i, h0, step + 1, H); }
  for (let i = 0; i < W; i += step) { const { uv } = conditions(state.date, i / W * 24, state.weather), c = UV.find(([to]) => uv <= to)[2]; if (c) { x.fillStyle = c; x.fillRect(i, H - 4 * k, step + 1, 4 * k); } } // when to cover up
  // the part above the horizon is bright, the part below it faint; the moon's line is dashed and as bright as the moon is
  const line = (at, colour, faint, dash) => { for (const [top, tall, col] of [[0, h0, colour], [h0, H - h0, faint]]) { x.save(); x.beginPath(); x.rect(0, top, W, tall); x.clip(); x.lineWidth = 1.6 * k; x.lineCap = 'round'; x.setLineDash(dash); x.strokeStyle = col; x.beginPath(); for (let i = 0; i <= W; i += k) { const p = y(at(state.date, i / W * 24).el); i ? x.lineTo(i, p) : x.moveTo(i, p); } x.stroke(); x.restore(); } };
  const l = moonAt(state.date, 21).lit; line(moonAt, `rgba(214,226,255,${0.35 + 0.6 * l})`, 'rgba(214,226,255,.22)', [2.5 * k, 4 * k]); line(sunAt, 'rgba(255,240,205,.95)', 'rgba(255,240,205,.25)', []);
  const s = sunTimes(state.date); x.font = `${12 * k}px Barlow, sans-serif`; x.fillStyle = '#fff'; x.shadowColor = 'rgba(0,0,0,.8)'; x.shadowBlur = 4 * k; for (const [t, a] of [[s.rise, 'left'], [s.set, 'right']]) { x.textAlign = a; x.fillText(clock(t), t / 24 * W + (a === 'left' ? 6 : -6) * k, H - 6 * k); }
}

// Every visit opens at the launch site at the end of the night: stars and lamps are still out, then the sun comes up. A shared
// kit opens as it was sent. Where the day does not run by itself, the sun has just come up.
const sunUp = (edge) => crossings((h) => sunAt(state.date, h), edge).rise ?? 6.5;
// The day runs by itself, once around in four minutes, until someone stops it.
const DAY = 240; let running = !matchMedia('(prefers-reduced-motion: reduce)').matches && prefs.run !== false, scrubbing = false, shown = '', counted = -1;
function setRunning(v, remember) { running = v; if (remember) { prefs.run = v; keep(PREFS, prefs); } const b = $('run'); b.setAttribute('aria-pressed', v); b.title = v ? 'Stop the day here' : 'Let the day run'; b.setAttribute('aria-label', 'The day runs by itself'); stage?.wake(); if (!v) face(); }
function tick(dt) {
  if (!running || scrubbing || app.dataset.view === 'container') return;
  let pace = 1; if (opening) { const el = sunAt(state.date, state.hour).el; pace = 0.42 + 0.58 * Math.min(1, Math.max(0, (el - 4) / 6)); if (el > 10) opening = false; } // the first sunrise takes its time
  state.hour = (state.hour + dt * pace * 24 / DAY) % 24; stage.setSky(state); drawDay(); $('hour').value = state.hour;
  const five = Math.floor(state.hour * 12) / 12, t = clock(five); if (t !== shown) { shown = t; read({ ...state, hour: five }); $('hour').setAttribute('aria-valuetext', t); }
  const q = Math.floor(state.hour * 4); if (q !== counted) { counted = q; const n = $('gap-count').textContent; sums(); if (panel === 'gaps' && n !== $('gap-count').textContent) refresh(); }
}

// --- Panels ----------------------------------------------------------------------------------------------------------
let panel = '', open = '';
const inset = () => (innerWidth > 704 ? $('panel').offsetWidth + 20 : 0);
const TITLES = { map: 'Where things are', add: 'Add gear', list: 'Packing list', gaps: 'What’s missing', saves: 'Setups', more: 'Settings and help' };
const unfolded = new Set();
function openPanel(name) {
  panel = panel === name ? '' : name; app.dataset.panel = panel; $('panel').hidden = !panel; stage?.setInset(panel ? inset() : 0); if (panel) { $('panel-title').textContent = TITLES[panel]; $('panel-body').scrollTop = 0; }
  for (const b of document.querySelectorAll('[data-open]')) b.setAttribute('aria-expanded', b.dataset.open === panel); if (panel !== 'list' && app.dataset.view === 'container') setView('setup'); refresh(true);
}
function refresh(fresh) {
  if (!panel) return; const body = $('panel-body'), top = body.scrollTop, f = document.activeElement?.dataset?.f; body.replaceChildren(...VIEWS[panel]()); if (!fresh) body.scrollTop = top;
  if (f) body.querySelector(`[data-f="${CSS.escape(f)}"]`)?.focus({ preventScroll: true });
}
const thumbs = new Map(), queue = [];
function thumbFor(id) { if (thumbs.has(id)) return thumbs.get(id); const ph = h('span', { className: 'ph' }); queue.push([id, ph]); if (queue.length === 1) requestAnimationFrame(nextThumb); return ph; }
function nextThumb() { for (let i = 0; i < 2 && queue.length; i++) { const [id, ph] = queue[0]; if (stage) { if (!thumbs.has(id)) thumbs.set(id, stage.thumb(id)); if (ph.isConnected) ph.replaceWith(thumbs.get(id)); } queue.shift(); } if (queue.length) requestAnimationFrame(nextThumb); else stage?.wake(); }

const VIEWS = {
  add() {
    const n = kitMap(), out = [];
    for (const [c, name] of CATEGORIES) {
      out.push(h('h3', { textContent: name }), h('div', { className: 'things' }, ...Object.values(ITEMS).filter((i) => i.cat === c).map((i) => h('button', { type: 'button', onclick: () => add(i.id), attrs: { 'data-f': `add-${i.id}` } }, thumbFor(i.id), i.name, n.get(i.id) && h('em', { textContent: n.get(i.id).count, attrs: { 'aria-label': `${n.get(i.id).count} in the kit` } })))));
    }
    out[0].style.marginTop = 0;
    const f = (k, label, value, type = 'number') => h('label', {}, label, h('input', { type, id: `own-${k}`, value, maxLength: 60, min: 0.1, step: 'any', inputMode: type === 'number' ? 'decimal' : 'text' }));
    const name = f('name', 'Name', '', 'text'); name.className = 'wide';
    out.push(h('h3', { textContent: 'Something else' }), h('form', { className: 'edit', noValidate: true, onsubmit: addOwn }, name, h('div', { className: 'dims', style: 'margin-top:.6rem' }, f('l', 'Length, cm', 40), f('w', 'Width, cm', 30), f('h', 'Height, cm', 30), f('kg', 'Weight, kg', 5)), h('div', { className: 'row' }, h('button', { className: 'act', textContent: 'Add to the kit' }))));
    out.at(-1).querySelector('.dims').style.marginTop = '.6rem'; return out;
  },
  list() {
    const all = rows(), t = totals(all), ship = all.filter((r) => r.how === 'ship' || r.how === 'dg'), p = packed(ship.filter((r) => !r.idea)), q = packed(ship), kg = t.ship.kg + t.dg.kg, ik = t.ideas.ship.kg + t.ideas.dg.kg;
    const inside = app.dataset.view === 'container', line = (a, b) => [h('dt', { textContent: a }), h('dd', { textContent: b })], floor = (v) => (v.left ? 'does not fit' : `${v.pallets.length} pallet${v.pallets.length === 1 ? '' : 's'}, ${num(v.length)} of ${num(CONTAINER.l)} m`);
    const out = [h('dl', { className: 'load' }, h('dd', { className: 'big' }, h('strong', { textContent: `${num(kg, 0)} kg` }), h('span', { textContent: `planned, ${num(kg + p.extra, 0)} kg packed` })),
      ...line('In the container', floor(p)), ...(ik ? line('With ideas', `${num(kg + ik + q.extra, 0)} kg, ${floor(q)}`) : [])),
      h('div', { className: 'row' }, h('button', { type: 'button', className: 'act main', textContent: inside ? 'Back to the setup' : 'See it packed', onclick: () => setView(inside ? 'setup' : 'container'), attrs: { 'data-f': 'view' } }), h('button', { type: 'button', className: 'act', textContent: 'Copy table', onclick: copyTable, attrs: { 'data-f': 'copy' } }))];
    if (inside) { // what is in which box, pallet by pallet
      const piece = (x) => h('li', {}, h('b', { textContent: x.kind === 'box' ? x.name : `${x.name}` }), h('span', { textContent: x.kind === 'box' ? x.has.map(([, n, c]) => (c > 1 ? `${c} × ${n}` : n)).join(', ') : `${num(x.kg)} kg` }), x.kind === 'box' && h('span', { textContent: `${num(x.l)} × ${num(x.w)} × ${num(x.h)} cm, ${num(x.kg)} kg` })), merge = (l) => { const m = new Map(); for (const x of l) { const k = x.kind === 'box' ? x.name : x.name; const o = m.get(k); if (o) o.c++; else m.set(k, { x, c: 1 }); } return [...m.values()].map(({ x, c }) => piece(c > 1 ? { ...x, name: `${c} × ${x.name}`, kg: x.kg * c } : x)); };
      for (const a of q.pallets) out.push(h('h3', { textContent: `Pallet ${a.no}${a.idea ? ' (ideas)' : ''}: ${num(a.kg, 0)} kg, ${num(a.h * 100, 0)} cm high` }), h('ul', { className: 'spots' }, ...merge(a.load.map((l) => l.p))));
      if (q.loose.length) out.push(h('h3', { textContent: 'Loose, strapped down' }), h('ul', { className: 'spots' }, ...merge(q.loose.map((l) => l.p)))); return out;
    }
    for (const how of ['ship', 'dg', 'hand', 'site']) {
      const mine = all.filter((r) => r.how === how); if (!mine.length) continue;
      out.push(h('h3', { textContent: HOW[how] })); 
      out.push(h('ul', { className: 'items' }, ...mine.map(itemRow)));
    }
    if (!all.length) out.push(h('p', { textContent: 'The kit is empty. Add gear to start.' }));
    out.push(h('p', { className: 'small muted', textContent: 'Typical sizes and weights. Enter your own where you have them.' })); out.at(-1).style.marginTop = '1.2rem';
    return out;
  },
  gaps() {
    const kit = kitMap(), now = check(kit, conds()), gaps = now.filter((c) => !c.ask), asks = now.filter((c) => c.ask), later = elsewhere(kit, conds());
    const entry = (c) => h('li', {}, h('div', {}, h('strong', { textContent: c.title }), h('p', { textContent: c.text })), (c.add.length || c.when || c.id === 'source') && h('div', { className: 'row' }, ...c.add.map((id) => h('button', { type: 'button', className: 'act', textContent: c.add.length > 1 ? `+ ${ITEMS[id].short || ITEMS[id].name}` : 'Add', onclick: () => add(id, true), attrs: { 'data-f': `gap-${id}`, 'aria-label': `Add ${ITEMS[id].short || ITEMS[id].name}` } })), c.id === 'source' && !state.mains && h('button', { type: 'button', className: 'act', textContent: 'Mains there', onclick: () => { state.mains = true; kitChanged(); } }), c.when && h('button', { type: 'button', className: 'act', textContent: 'Show', onclick: () => { Object.assign(state, c.when); setRunning(false); skyChanged(); } })));
    const out = [];
    if (gaps.length) out.push(h('ul', { className: 'gaps' }, ...gaps.map(entry))); else { out.push(h('p', { textContent: 'Nothing right now.' })); }
    const fold = (title, l) => l.length && out.push(h('details', { open: unfolded.has(title), ontoggle: (e) => { unfolded[e.target.open ? 'add' : 'delete'](title); } }, h('summary', {}, title, h('i', { textContent: l.length })), h('ul', { className: 'gaps' }, ...l.map(entry))));
    fold('Other weather and hours', later.filter((c) => !c.ask)); fold('Before the trip', [...asks, ...later.filter((c) => c.ask)]);
    return out;
  },
  saves() {
    const list = readList(SAVES, []), name = h('input', { type: 'text', id: 'save-name', maxLength: 40, placeholder: 'Launch day, evening', attrs: { 'data-f': 'save-name' } });
    const out = [h('form', { className: 'edit', onsubmit: (e) => { e.preventDefault(); saveAs(name.value.trim() || `${PLACE_NAMES[state.where].split(',')[0]}, ${dayName(state.date)}`); } }, h('label', {}, 'Name', name), h('div', { className: 'row' }, h('button', { className: 'act main', textContent: 'Save' }), h('button', { type: 'button', className: 'act', textContent: 'Save as a file', onclick: () => saveFile(name.value.trim()), attrs: { 'data-f': 'save-file' } })))];
    if (list.length) out.push(h('ul', { className: 'items' }, ...list.map((s, i) => h('li', {}, h('div', { className: 'saved' }, h('button', { type: 'button', textContent: s.n, onclick: () => openSaved(i), attrs: { 'data-f': `open-${i}` } }), h('button', { type: 'button', className: 'x', onclick: () => dropSaved(i), attrs: { 'aria-label': `Delete ${s.n}` } }, svg('M5 5l10 10M15 5 5 15')))))));
    const file = h('input', { type: 'file', className: 'visually-hidden', id: 'open-file', onchange: () => openFile(file.files[0]) });
    out.push(h('div', { className: 'row' }, file, h('label', { className: 'act', htmlFor: 'open-file', textContent: 'Open a file' }), h('button', { type: 'button', className: 'act js-link', textContent: 'Copy a link', onclick: copyLink, attrs: { 'data-f': 'link' } }), h('button', { type: 'button', className: 'act', textContent: 'Start again', onclick: reset })),
      h('p', { className: 'small muted', textContent: 'Saved setups stay in this browser. Files and links can be sent to others.' })); out.at(-1).style.marginTop = '1rem'; return out;
  },
  map() {
    if (!chart) return [h('p', { textContent: 'The map is still loading.' })]; const { land, map } = chart, here = land.PLACES[state.where].at, deg = (p) => { const [a, b] = land.coordinates(p); return `${a.toFixed(5)}° N, ${b.toFixed(5)}° E`; }, far = (m) => (m < 950 ? `${Math.round(m / 10) * 10} m` : `${num(m / 1000)} km`);
    const big = h('canvas', { className: 'chart', attrs: { role: 'img', 'aria-label': 'Map of the spaceport with the gear, the pad, the hangar, the camp and the coast road. The lists below say the same in words.' } }); big.addEventListener('click', (e) => { const b = big.getBoundingClientRect(), n = map.placeAt((e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height); if (n) go(n); }); requestAnimationFrame(() => drawMaps(true));
    return [big, h('ul', { className: 'spots' }, ...Object.keys(PLACE_NAMES).map((n) => [n, land.PLACES[n]]).map(([n, p]) => h('li', {}, h('button', { type: 'button', onclick: () => go(n), attrs: { 'aria-pressed': n === state.where, 'data-f': `place-${n}` } }, h('b', { textContent: p.name }), h('span', { textContent: `${far(Math.hypot(...p.pad))} from the pad` }), h('span', { textContent: deg(p.at) }))))),
      h('p', { className: 'small muted', textContent: 'From satellite pictures of late 2026, good to about 10 m. The base and where our gear stands are our choice. People, vehicles, boat, small equipment and what is in the tents are invented.' }),
      h('p', { className: 'small muted' }, '© ', h('a', { href: 'https://www.openstreetmap.org/copyright', rel: 'noopener', textContent: 'OpenStreetMap contributors' }), '. Contains modified Copernicus Sentinel data 2026. Copernicus DEM © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018, provided under COPERNICUS by the European Union and ESA; all rights reserved.')];
  },
  more() {
    const tick = (label, on, set, f) => h('label', { className: 'tick' }, h('input', { type: 'checkbox', checked: on, onchange: (e) => set(e.target.checked), attrs: { 'data-f': f } }), label), act = (textContent, onclick, f, more = '') => h('button', { type: 'button', className: `act ${more}`, textContent, onclick, attrs: { 'data-f': f } });
    const fine = h('select', { onchange: () => { prefs.quality = fine.value; prefsChanged(); }, attrs: { 'data-f': 'quality' } }, ...[['auto', prefs.quality === 'auto' && stage ? `Automatic (now ${stage.quality.q.name.toLowerCase()})` : 'Automatic'], ['0', 'Minimal'], ['1', 'Low'], ['2', 'Medium'], ['3', 'High'], ['4', 'Best']].map(([v, t]) => h('option', { value: v, textContent: t, selected: v === prefs.quality })));
    const mouse = h('select', { onchange: () => { prefs.mouse = mouse.value; prefsChanged(); }, attrs: { 'data-f': 'mouse' } }, ...Object.entries({ fusion: 'Fusion 360', solidworks: 'SolidWorks', blender: 'Blender' }).map(([v, t]) => h('option', { value: v, textContent: t, selected: v === prefs.mouse })));
    const mark = h('input', { type: 'text', value: state.mark, maxLength: 28, onchange: () => { state.mark = mark.value.trim(); kitChanged(); }, attrs: { 'data-f': 'mark' } });
    return [h('div', { className: 'row' }, act('Setups', () => openPanel('saves'), 'saves'), act('Save a picture', savePicture, 'picture', 'js-save'), act('Save as CSV', saveCsv, 'csv', 'js-save')),
      tick('Lock all gear in place', prefs.locked, (v) => { prefs.locked = v; prefsChanged(); }, 'lock'), tick('Mains power on site', state.mains, (v) => { state.mains = v; kitChanged(); }, 'mains'), tick('Reverse the wheel', prefs.reverse, (v) => { prefs.reverse = v; prefsChanged(); }, 'reverse'),
      h('div', { className: 'edit' }, h('label', {}, 'Picture quality', fine), h('label', {}, 'Mouse works as in', mouse), h('label', {}, 'Name on the container', mark)),
      h('p', { className: 'small muted', textContent: 'Sun, moon and stars are calculated. Weather is a long-term average, not a forecast. Rocket and car are invented. Not connected to Etlaq or Starlink.' }),
      h('p', { className: 'small muted' }, 'Climate: world-climates.com, weather-atlas.com, weatherspark.com, windfinder.com. 3D: ', h('a', { href: 'https://threejs.org', rel: 'noopener', textContent: 'three.js' }), ' (MIT), d3-celestial (BSD). Map data: see the map.')];
  },
};

function itemRow(r) {
  const isOpen = open === r.id, li = h('li', {}, h('div', { className: 'item' },
    h('button', { type: 'button', onclick: () => { open = isOpen ? '' : r.id; const i = state.items.find((q) => q.t === r.id); if (!isOpen && app.dataset.view === 'setup' && innerWidth > 700) stage?.select(i.id); refresh(); }, attrs: { 'aria-expanded': isOpen, 'data-f': `row-${r.id}` } }, r.name, r.idea && h('span', { className: 'idea', textContent: 'Idea' })),
    h('div', { className: 'count' }, h('button', { type: 'button', textContent: '−', onclick: () => less(r.id), attrs: { 'aria-label': `One ${r.name} less`, 'data-f': `less-${r.id}` } }), h('output', { textContent: r.count }), h('button', { type: 'button', textContent: '+', onclick: () => add(r.id, true, r.idea), attrs: { 'aria-label': `One ${r.name} more`, 'data-f': `more-${r.id}` } })),
    h('span', { className: 'kg', textContent: r.how === 'site' ? '' : `${num(r.count * r.kg)} kg` })));
  if (isOpen) {
    const f = (k, label) => h('label', {}, label, h('input', { type: 'number', value: r[k], min: 0.1, step: 'any', inputMode: 'decimal', onchange: (e) => setFigure(r.id, k, parseFloat(e.target.value), e.target), attrs: { 'data-f': `fig-${k}` } }));
    const how = h('select', { onchange: (e) => setFigure(r.id, 'how', e.target.value), attrs: { 'data-f': 'fig-how' } }, ...Object.entries(HOW).map(([v, t]) => h('option', { value: v, textContent: t, selected: v === r.how })));
    li.append(h('div', { className: 'edit' }, h('div', { className: 'dims' }, f('l', 'Length, cm'), f('w', 'Width, cm'), f('h', 'Height, cm'), f('kg', 'Each, kg')), h('label', { className: 'wide' }, 'Travels as', how),
      h('label', { className: 'tick' }, h('input', { type: 'checkbox', checked: !r.idea, onchange: (e) => { state.ideas = state.ideas.filter((t) => t !== r.id); if (!e.target.checked) state.ideas.push(r.id); kitChanged(); }, attrs: { 'data-f': 'fig-idea' } }), 'We are really bringing this'),
      r.note && h('p', { className: 'small', textContent: r.note }), h('p', { className: 'small muted', textContent: r.measured ? 'Your own figures.' : r.spec || 'Typical values. Measure the packed item and overwrite them.' }), r.measured && !r.own && h('button', { type: 'button', className: 'act', textContent: 'Back to the typical values', onclick: () => { const { how: q } = state.set[r.id]; state.set[r.id] = q ? { how: q } : undefined; if (!q) delete state.set[r.id]; kitChanged(); } })));
  }
  return li;
}

// --- Changing the kit ----------------------------------------------------------------------------------------------------
function add(t, keep, idea = false) {
  if (state.items.length >= 250) return toast('That is the most this planner can hold.');
  const type = typeOf(t), spot = stage?.freeSpot(type) || { x: 0, z: 0, r: 0 }, i = { t, ...spot, id: nextId++ }; if (!i.m) delete i.m;
  if (!idea) state.ideas = state.ideas.filter((q) => q !== t); state.items.push(i); if (app.dataset.view === 'container' && panel !== 'list') setView('setup');
  kitChanged({ drop: true }); if (app.dataset.view === 'setup') stage?.select(i.id); if (keep) toast(`${type.name} added`);
}
function addOwn(e) {
  e.preventDefault(); const v = (k) => parseFloat($(`own-${k}`).value), name = $('own-name').value.trim(), f = figures({ l: v('l'), w: v('w'), h: v('h'), kg: v('kg') });
  if (!name) { toast('Give it a name first.'); return $('own-name').focus(); } if (!(f.l && f.w && f.h && f.kg)) return toast('Enter length, width, height and weight, each above zero.');
  let n = 1; while (state.own[`own${n}`]) n++; state.own[`own${n}`] = { name: name.slice(0, 60), how: 'ship', ...f }; add(`own${n}`, true);
}
function less(t) { const i = state.items.findLastIndex((q) => q.t === t); if (i >= 0) remove(state.items[i].id); }
function remove(id) {
  const n = state.items.findIndex((i) => i.id === id); if (n < 0) return; const before = structuredClone(state), [i] = state.items.splice(n, 1); const name = typeOf(i.t).name;
  if (!state.items.some((q) => q.t === i.t)) { delete state.own[i.t]; state.ideas = state.ideas.filter((q) => q !== i.t); }
  kitChanged(); toast(`${name} removed`, 'Undo', () => { state = { ...before, where: state.where, date: state.date, hour: state.hour, weather: state.weather }; kitChanged(); });
}
function setFigure(t, k, v, field) {
  if (k !== 'how' && !(k in figures({ [k]: v }))) { toast('Enter a number above zero.'); if (field) field.value = typeOf(t)[k]; return; }
  if (state.own[t]) state.own[t][k] = v; else state.set[t] = { ...state.set[t], [k]: v }; kitChanged();
}
const packMemo = new Map();
function packed(list) { const key = JSON.stringify(list.map((r) => [r.id, r.count, r.l, r.w, r.h, r.kg, !!r.idea])); if (!packMemo.has(key)) { if (packMemo.size > 8) packMemo.clear(); packMemo.set(key, plan(list)); } return packMemo.get(key); }
const shipped = () => rows().filter((r) => r.how === 'ship' || r.how === 'dg');
function loadUp() { stage?.setLoad(packed(shipped())); }
function setView(v) { app.dataset.view = v; if (v === 'container') loadUp(); stage?.show(v); $('tag').hidden = true; if (panel) refresh(); }
function reset() { const before = structuredClone(state); state = starter(); open = ''; kitChanged(); skyChanged(); setView('setup'); toast('Back to the first kit', 'Undo', () => { state = before; kitChanged(); skyChanged(); }); }

// --- Taking it elsewhere ------------------------------------------------------------------------------------------------------
async function copy(text, done) { try { await navigator.clipboard.writeText(text); toast(done); } catch { toast('The browser did not allow copying. Click the page once and try again.'); } }
const copyTable = () => copy(sheet(rows(), '\t', !/^en/.test(navigator.language), where(packed(shipped()))), 'Copied. Paste it into Excel or SharePoint.');
const copyLink = async () => copy(`${location.origin}${location.pathname}#s=${toText(await encode(pure()))}`, 'Link copied');
function download(blob, name) { const a = h('a', { href: URL.createObjectURL(blob), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }
// --- Saved setups: in this browser, or as a file ---
function useSetup(s, label) { const before = structuredClone(state); state = s; open = ''; guest = false; setView('setup'); kitChanged(); skyChanged(); toast(`${label} opened`, 'Undo', () => { state = before; kitChanged(); skyChanged(); }); }
async function saveAs(name) { const list = readList(SAVES, []).filter((s) => s.n !== name); list.unshift({ n: name.slice(0, 40), k: toText(await encode(pure())) }); if (keep(SAVES, list.slice(0, 60))) toast(`Saved as ${name}`); else toast('This browser keeps nothing for this page. Save a file instead.'); refresh(); }
async function openSaved(i) { const s = readList(SAVES, [])[i]; try { const k = clean(await decode(fromText(s.k))); if (!k) throw 0; useSetup(k, s.n); } catch { toast('This setup is damaged and cannot be opened.'); } }
function dropSaved(i) { const list = readList(SAVES, []), all = [...list], [s] = list.splice(i, 1); keep(SAVES, list); refresh(); toast(`${s.n} deleted`, 'Undo', () => { keep(SAVES, all); refresh(); }); }
const fileName = (s) => (s || 'setup').normalize('NFKD').replace(/[^\w .-]+/g, '').trim().replace(/\s+/g, '-').slice(0, 40) || 'setup';
async function saveFile(name) { download(new Blob([await encode(pure())], { type: 'application/octet-stream' }), `${fileName(name)}.fieldkit`); }
async function openFile(f) { if (!f) return; try { if (f.size > 400000) throw 0; const k = clean(await decode(new Uint8Array(await f.arrayBuffer()))); if (!k) throw 0; useSetup(k, f.name.replace(/\.fieldkit.*$/, '')); } catch { toast('This is not a setup file of this planner.'); } }
addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); });
addEventListener('drop', (e) => { if (e.dataTransfer?.files.length) { e.preventDefault(); openFile(e.dataTransfer.files[0]); } });
const saveCsv = () => { const de = !/^en/.test(navigator.language); download(new Blob(['\ufeff', sheet(rows(), de ? ';' : ',', de, where(packed(shipped())))], { type: 'text/csv' }), 'field-kit.csv'); };
const savePicture = async () => download(await stage.photo(), 'field-kit.png');

let toastTimer = 0;
function toast(text, label, action) { $('hint').hidden = true; $('toast-text').textContent = text; const b = $('toast-do'); b.hidden = !label; b.textContent = label || ''; b.onclick = () => { $('toast').hidden = true; action?.(); }; $('toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, label ? 7000 : 3200); }

// --- Wiring --------------------------------------------------------------------------------------------------------------------------
{ const d = dateField(); d.id = 'date'; d.setAttribute('aria-label', 'Date'); $('date').replaceWith(d); }
$('where').append(...Object.entries(PLACE_NAMES).map(([n, t]) => h('button', { type: 'button', textContent: t, onclick: () => go(n), attrs: { role: 'radio', 'data-place': n } })));
$('where').addEventListener('keydown', (e) => { const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!d) return; e.preventDefault(); const l = [...$('where').children], b = l[(l.findIndex((q) => q.dataset.place === state.where) + d + l.length) % l.length]; b.click(); b.focus(); });
function dateField() { const d = h('input', { type: 'date', min: '2026-01-01', max: '2035-12-31', required: true, value: state.date, onchange: () => { if (!isDate(d.value)) { d.value = state.date; return; } state.date = d.value; skyChanged(); if (panel === 'more') refresh(); }, attrs: { 'data-k': 'date', 'data-f': 'date' } }); return d; }
$('sky').append(...Object.entries(WEATHER).map(([w, d]) => h('button', { type: 'button', title: d.name, onclick: () => { state.weather = w; skyChanged(); }, attrs: { role: 'radio', 'data-w': w, 'aria-label': d.name } }, svg(ICONS[w]), h('span', { textContent: d.name }))));
$('sky').addEventListener('keydown', (e) => { const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!d) return; e.preventDefault(); const l = [...$('sky').children], n = l[(l.findIndex((b) => b.dataset.w === state.weather) + d + l.length) % l.length]; n.click(); n.focus(); });
$('hour').addEventListener('input', () => { opening = false; state.hour = +$('hour').value; skyChanged(); });
$('hour').addEventListener('pointerdown', () => { scrubbing = true; }); for (const t of ['pointerup', 'pointercancel']) addEventListener(t, () => { scrubbing = false; });
$('hour').addEventListener('keydown', (e) => { const d = { ArrowRight: 0.25, ArrowUp: 0.25, ArrowLeft: -0.25, ArrowDown: -0.25, PageUp: 2, PageDown: -2 }[e.key]; if (!d) return; e.preventDefault(); state.hour = Math.min(23.99, Math.max(0, Math.round((state.hour + d) * 4) / 4)); skyChanged(); });
$('run').addEventListener('click', () => setRunning(!running, true));
for (const b of document.querySelectorAll('[data-open]')) b.addEventListener('click', () => openPanel(b.dataset.open));
$('panel-close').addEventListener('click', () => { const b = document.querySelector(`[data-open="${panel}"]`); openPanel(panel); b?.focus(); });
new ResizeObserver(() => { drawDay(); stage?.setInset(panel ? inset() : 0); }).observe($('day')); document.fonts?.load('16px Barlow').then(drawDay);
function prefsChanged() { stage?.setMouse(prefs.mouse, prefs.reverse); stage?.setLock(prefs.locked); stage?.setQuality(prefs.quality === 'auto' ? null : Number(prefs.quality)); $('t-turn').hidden = prefs.locked; keep(PREFS, prefs); }
const sel = () => stage?.selected?.id;
$('t-turn').addEventListener('click', () => stage.turn(sel(), -Math.PI / 4));
$('t-copy').addEventListener('click', () => { const i = state.items.find((q) => q.id === sel()); if (i) add(i.t, false, isIdea(i.t)); });
$('t-del').addEventListener('click', () => remove(sel()));
$('t-info').addEventListener('click', () => { const i = state.items.find((q) => q.id === sel()); if (!i) return; open = i.t; if (panel !== 'list') openPanel('list'); else refresh(); $('panel-body').querySelector(`[data-f="row-${i.t}"]`)?.scrollIntoView({ block: 'center' }); });
addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { if (sel()) stage.select(null); else if (panel) $('panel-close').click(); return; }
  if (!sel() || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName) || e.target.closest?.('#sky') || e.ctrlKey || e.metaKey || e.altKey) return;
  const d = e.shiftKey ? 0.5 : 0.1, m = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, -d], ArrowDown: [0, d] }[e.key];
  if (m) stage.nudge(sel(), ...m); else if (e.key === 'r' || e.key === 'R') stage.turn(sel(), (e.shiftKey ? 1 : -1) * Math.PI / 12); else if (e.key === 'Delete' || e.key === 'Backspace') remove(sel()); else return; e.preventDefault();
});
addEventListener('hashchange', async () => { if (await fromLink()) location.reload(); });

// The film starts by itself after one quiet day, which is four minutes, and ends with the first touch.
let quietTimer = 0, filmSince = 0;
const playFilm = () => { if (!stage) return; if (panel) openPanel(panel); filmSince = performance.now(); $('toast').hidden = true; filmAwake(); stage.play(state.date, (t) => typeOf(t).name); };
function quiet() { clearTimeout(quietTimer); if (matchMedia('(prefers-reduced-motion: reduce)').matches) return; quietTimer = setTimeout(() => { if (stage && !panel && !document.hidden && app.dataset.view === 'setup' && !/INPUT|SELECT/.test(document.activeElement?.tagName)) playFilm(); else quiet(); }, DAY * 1000); }
for (const type of ['pointerdown', 'pointermove', 'wheel', 'keydown']) addEventListener(type, () => { stage?.touch(); quiet(); }, { capture: true, passive: true });
// In the film: a click on the picture, the arrow keys or a swipe go to the next shot, Escape or the button leaves it.
let wakeTimer = 0, swipe = null; const filmAwake = () => { document.body.classList.add('awake'); clearTimeout(wakeTimer); wakeTimer = setTimeout(() => document.body.classList.remove('awake'), 2600); };
addEventListener('pointermove', (e) => { if (stage?.playing && Math.hypot(e.movementX, e.movementY) > 1) filmAwake(); }, { capture: true, passive: true });
addEventListener('pointerdown', (e) => { if (!stage?.playing) return; filmAwake(); if (e.target.closest('.reel')) return; e.preventDefault(); e.stopPropagation(); swipe = e.button ? null : e.clientX; }, { capture: true });
addEventListener('pointerup', (e) => { if (!stage?.playing || swipe === null || e.target.closest?.('.reel')) { swipe = null; return; } const by = e.clientX - swipe; swipe = null; if (performance.now() - filmSince > 250) stage.skip(by > 40 ? -1 : 1); }, { capture: true });
addEventListener('wheel', (e) => { if (stage?.playing) e.preventDefault(); }, { capture: true, passive: false });
addEventListener('keydown', (e) => {
  if (!stage?.playing || e.ctrlKey || e.metaKey || e.altKey) return; const by = { ArrowRight: 1, ArrowDown: 1, PageDown: 1, ArrowLeft: -1, ArrowUp: -1, PageUp: -1 }[e.key], button = e.target.closest?.('.reel') && (e.key === 'Enter' || e.key === ' ');
  filmAwake(); if (e.key === 'Tab' || button) return; e.preventDefault(); e.stopPropagation(); if (by) stage.skip(by); else if (e.key === ' ' || e.key === 'Enter') stage.skip(1); else if (e.key === 'Escape') stage.stop();
}, { capture: true });
$('reel-back').addEventListener('click', () => stage.skip(-1)); $('reel-next').addEventListener('click', () => stage.skip(1)); $('reel-end').addEventListener('click', () => { stage.stop(); $('play').focus({ preventScroll: true }); });
$('play').addEventListener('click', playFilm);

// If the browser closed the page while it was loading, this was too much for the device: the next start takes much less, and then works its way up again
const START = 'field-kit-start', failed = !!readList(START, 0), over = () => { try { localStorage.removeItem(START); } catch { /* no storage here */ } }; addEventListener('pagehide', over);

async function start() {
  try {
    keep(START, 1);
    if (!guest) { opening = running; Object.assign(state, { where: 'site', weather: 'clear', hour: sunUp(running ? -10 : 2) }); }
    await step('engine', { place: state.where }); await import('/vendor/three/three.min.mjs'); await step('land'); const land = await import('./land.js'); await step('parts');
    const [{ createStage }, { skyHex }] = await Promise.all([import('./stage.js'), import('./world.js')]); skyColour = skyHex; chart = { land, map: await import('./map.js') }; await document.fonts?.load('600 20px Barlow').catch(() => {});
    let drawn = false, built = false, covered = true; const open = () => finish(() => { over(); covered = false; stage.wake(1500); welcome(); });
    const made = await createStage($('view'), {
      step, covered: () => covered,
      select(it) { $('tag').hidden = !it; if (it) $('tag-name').textContent = typeOf(it.t).name; },
      follow(x, y, front) { const t = $('tag'), b = t.offsetWidth, W = app.clientWidth - (panel ? inset() : 0); t.style.visibility = front ? '' : 'hidden'; t.style.transform = `translate(${Math.round(Math.min(W - b - 8, Math.max(8, x - b / 2)))}px, ${Math.round(Math.max(96, y - 52))}px)`; },
      change() { for (const p of stage.layout()) { const i = state.items.find((q) => q.id === p.id); if (i) { Object.assign(i, p); if (!p.m) delete i.m; } } save(); },
      box(t) { if (t) toast(`${t.name}: ${num(t.l)} × ${num(t.w)} × ${num(t.h)} cm, ${num(t.kg)} kg${t.idea ? ' (idea)' : ''}`); },
      heading(a) { heading = a; drawMaps(); $('needle').style.transform = `rotate(${(a * 180 / Math.PI).toFixed(1)}deg)`; },
      film(on, shot, n, of) { document.body.classList.toggle('film', on); $('reel').inert = !on; if (on) $('reel-at').textContent = `${n}/${of}`; else document.body.classList.remove('awake'); $('shot').textContent = on ? shot.label : ''; if (on) read(shot); else face(); },
      filmTime(hour, shot) { if (clock(hour) !== $('clock').textContent) read({ ...shot, hour }); },
      refuse(wants, got) { toast(wants === 'steel' ? got === 'glass' ? 'Magnets do not hold on glass. Use a suction mount there.' : 'No steel here for the magnets.' : 'Suction cups only hold on the windows.'); },
      touch() { $('hint').hidden = true; },
      tick, running: () => running && !scrubbing,
quality: () => { const l = Number(prefs.quality), fit = prefs.fine >= 0.3 && prefs.fine <= 1 ? prefs.fine : undefined; return prefs.quality !== 'auto' && l >= 0 && l <= 4 ? { fixed: l, fit: l === 4 ? 1 : fit } : failed ? { level: Math.min(1, prefs.level ?? 1), fit: 0.6 } : prefs.by === 2 && Number.isInteger(prefs.level) && prefs.level >= 0 && prefs.level <= 4 ? { level: prefs.level, fit } : {}; },
      fitted(j) { prefs.fine = Math.round(j.fit * 100) / 100; prefs.by = 2; /* measured in the second way; older values were too low on iPads */ if (!j.fixed) prefs.level = j.level; keep(PREFS, prefs); }, // what this device can draw fluently
      ready() { drawn = true; if (built) open(); },
    });
    const welcome = () => { if (guest) toast('You are looking at a shared kit', 'Keep it as mine', () => { guest = false; history.replaceState(null, '', location.pathname); save(); }); else { const hint = () => { $('hint').hidden = false; setTimeout(() => { $('hint').hidden = true; }, 9000); }; if (opening) addEventListener('pointermove', hint, { once: true }); else hint(); } }; // nothing lies over the sunrise until someone moves the mouse
    await step('base'); stage = made; stage.setSky(state); drawMaps(true); drawDay(); await step('gear'); kitChanged(); prefsChanged(); await step('light'); await stage.prepare();
    setRunning(running); stage.show('setup', true); stage.wake(1500); quiet(); window.fieldKit = { stage, get state() { return state; } }; built = true; if (drawn) open();
  } catch (e) { console.error(e); fail('This browser cannot show the 3D view. It needs WebGL 2, which may be switched off in the settings. The packing list still works.'); $('veil').style.pointerEvents = 'none'; $('veil').style.zIndex = 0; }
}
face(); sums(); start();
