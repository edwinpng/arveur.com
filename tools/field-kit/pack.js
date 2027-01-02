// Packs the shipped gear the way it would really travel in a 20 ft container, and adds up what it takes. No page code in here.
export const CONTAINER = { l: 5.898, w: 2.352, h: 2.393 }; // inside, in metres
const STEP = 0.05;

/** Boxes ({l,w,h} in cm) placed from one end of a space ({l,w,h} in metres), on the floor or on each other.
    order: which one goes first; tall: how high stacked goods may reach; hold: share of the base that must rest on something. */
export function pack(boxes, { space = CONTAINER, order = null, tall = 1.45, hold = 0.8, low = 0.62 } = {}) {
  const nx = Math.floor(space.l / STEP + 1e-6), nz = Math.floor(space.w / STEP + 1e-6);
  const top = new Float32Array(nx * nz), placed = [], left = [];
  const line = boxes.map((b, i) => ({ ...b, i })).sort(order || ((a, b) => b.l * b.w * b.h - a.l * a.w * a.h || a.i - b.i));
  for (const b of line) {
    const [l, w, h] = [b.l / 100, b.w / 100, b.h / 100];
    const turns = b.up ? [[l, w, h], [w, l, h]] : [[l, w, h], [w, l, h], [l, h, w], [h, l, w]];
    let best = null;
    for (const [x, z, y] of turns) {
      const cx = Math.max(1, Math.ceil(x / STEP - 1e-6)), cz = Math.max(1, Math.ceil(z / STEP - 1e-6));
      for (let i = 0; i + cx <= nx; i++) {
        if (best && (i + cx) * STEP > best.score + 1.2) break;
        for (let k = 0; k + cz <= nz; k++) {
          let base = 0;
          for (let a = i; a < i + cx; a++) for (let c = k; c < k + cz; c++) { const t = top[a * nz + c]; if (t > base) base = t; }
          if (base + y > space.h - 0.05 || (base > 0 && base + y > tall)) continue;
          let held = 0;
          for (let a = i; a < i + cx; a++) for (let c = k; c < k + cz; c++) if (base - top[a * nz + c] < 0.011) held++;
          if (held / (cx * cz) < hold) continue;
          const score = (i + cx) * STEP + base * low + k * 0.004;
          if (!best || score < best.score - 1e-6) best = { score, i, k, cx, cz, x, y, z, base };
        }
      }
    }
    if (!best) { left.push(b.i); continue; }
    for (let a = best.i; a < best.i + best.cx; a++) for (let c = best.k; c < best.k + best.cz; c++) top[a * nz + c] = best.base + best.y;
    placed.push({ i: b.i, id: b.id, x: best.i * STEP + best.cx * STEP / 2, z: best.k * STEP + best.cz * STEP / 2, y: best.base, sx: best.x, sy: best.y, sz: best.z });
  }
  return { placed, left, length: placed.reduce((m, p) => Math.max(m, p.x + p.sx / 2), 0) };
}

// --- How it really travels: small gear in Euroboxes, those and the bulky gear on Euro pallets, long gear beside them ---
export const PALLET = { l: 1.2, w: 0.8, h: 0.144, kg: 25 };
/** Euroboxes with a lid: outside in cm, room inside in cm, weight empty. */
export const BOXES = [
  { l: 40, w: 30, h: 22, in: [36, 26, 19], kg: 1.4 },
  { l: 60, w: 40, h: 22, in: [56, 36, 19], kg: 2.3 },
  { l: 60, w: 40, h: 32, in: [56, 36, 29], kg: 2.9 },
];
const FULL = 0.72, HEAVY = 22; // a box is never filled without gaps, and one person has to lift it
// What needs no box: it has a case or bag of its own, is a box itself, or is too bulky
const AS = { avbox: 'box', monitor: 'carton', dish: 'carton', speaker: 'carton', hood: 'carton', drum: 'gear', netdrum: 'gear', generator: 'gear', tools: 'gear', cooler: 'gear', station: 'gear', hardcase: 'gear', tripod: 'bag', vtripod: 'bag', light: 'bag', panel: 'bag', tent: 'bag', chair: 'bag', banner: 'bag', flag: 'bag', walls: 'bag', groundsheet: 'bag', table: 'flat' };
const GROUP = { power: 'Power, network', net: 'Power, network', stream: 'Livestream', camera: 'Cameras, light', light: 'Cameras, light', car: 'Cameras, light', camp: 'Camp', fpv: 'Cameras, light', own: 'Other' };
const size = (r) => [r.l, r.w, r.h].sort((a, b) => b - a), fits = (r, box) => size(r).every((v, i) => v <= [...box.in].sort((a, b) => b - a)[i] + 0.01), vol = (r) => r.l * r.w * r.h, room = (box) => box.in[0] * box.in[1] * box.in[2] * FULL;

/** rows: { type data, count, idea } of what is shipped. Returns pieces (boxes and single items), pallets, loose long goods and what does not fit. */
export function plan(rows) {
  const pieces = [], open = [];
  for (const idea of [false, true]) {
    const small = [];
    for (const r of rows) { if (!!r.idea !== idea) continue; for (let i = 0; i < r.count; i++) { const as = AS[r.id] || (BOXES.some((b) => fits(r, b)) ? null : 'carton'); if (as) pieces.push({ kind: as, id: r.id, l: r.l, w: r.w, h: r.h, kg: r.kg, up: r.up || !['bag', 'carton'].includes(as) || r.id === 'monitor', idea, name: r.name, how: r.how, cat: r.cat, has: [[r.id, r.name, 1]] }); else small.push(r); } }
    // largest first, each into the first box of its group with room left
    for (const r of small.sort((a, b) => vol(b) - vol(a))) {
      const group = GROUP[r.cat] || GROUP.own, big = BOXES.at(-1); let box = open.find((b) => b.idea === idea && b.group === group && b.v + vol(r) <= room(big) && b.kg + r.kg <= HEAVY && b.dg === (r.how === 'dg'));
      if (!box) open.push(box = { idea, group, v: 0, kg: 0, list: [], dg: r.how === 'dg' }); box.v += vol(r); box.kg += r.kg; box.list.push(r);
    }
  }
  open.sort((a, b) => a.idea - b.idea || a.group.localeCompare(b.group));
  for (const b of open) { const t = BOXES.find((q) => room(q) >= b.v && b.list.every((r) => fits(r, q))) || BOXES.at(-1), has = new Map(); for (const r of b.list) has.set(r.id, [r.id, r.name, (has.get(r.id)?.[2] || 0) + 1]); pieces.push({ kind: 'box', id: 'box', group: b.group, l: t.l, w: t.w, h: t.h, kg: b.kg + t.kg, empty: t.kg, up: true, idea: b.idea, how: b.dg ? 'dg' : 'ship', has: [...has.values()] }); }
  let n = 0; for (const p of pieces) if (p.kind === 'box') p.no = ++n; for (const p of pieces) if (p.kind === 'box') p.name = `Box ${p.no}`;
  // pallets: flat and heavy pieces below, light ones on top. What is longer than a pallet travels beside them
  const weight = (p) => p.kg / (p.l * p.w) * 1e4, layer = (p) => (p.kind === 'flat' ? 3 : p.kg >= 15 && p.kind === 'gear' ? 2.5 : p.kind === 'box' ? 2 : p.kind === 'bag' ? 0 : 1), order = (a, b) => layer(b) - layer(a) || b.l * b.w - a.l * a.w || weight(b) - weight(a);
  const pallets = [], long = pieces.filter((p) => p.l > 120), over = [];
  for (const idea of [false, true]) { // ideas get pallets of their own, so the planned ones stay as they are
    let rest = pieces.filter((p) => p.l <= 120 && p.idea === idea).sort(order);
    while (rest.length && pallets.length < 12) {
      const r = pack(rest.map((p) => ({ ...p })), { space: { l: PALLET.l, w: PALLET.w, h: 1.05 }, order: (a, b) => a.i - b.i, tall: 0.96, hold: 0.72, low: 2.6 }); if (!r.placed.length) break;
      pallets.push({ load: r.placed.map((q) => ({ ...q, p: rest[q.i] })), kg: PALLET.kg + r.placed.reduce((s, q) => s + rest[q.i].kg, 0), h: PALLET.h + Math.max(...r.placed.map((q) => q.y + q.sy)), idea }); rest = r.left.map((i) => rest[i]);
    }
    over.push(...rest);
  }
  const boxed = (p) => p.load.filter((q) => q.p.kind === 'box').length; pallets.sort((a, b) => a.idea - b.idea || boxed(a) - boxed(b)); // boxes stand at the front, where one gets at them
  // the floor: pallets first, long goods in what is left beside and behind them
  const floor = pack([...pallets.map((p, i) => ({ id: `pallet${i}`, l: 120, w: 80, h: p.h * 100, up: true })), ...long.map((p) => ({ ...p, up: false })), ...over], { order: (a, b) => a.i - b.i, tall: 0.6 });
  const loose = []; for (const f of floor.placed) if (f.i < pallets.length) Object.assign(pallets[f.i], { x: f.x, z: f.z, turned: f.sx < f.sz, no: 0 }); else loose.push({ ...f, p: [...long, ...over][f.i - pallets.length] });
  pallets.forEach((p, i) => { p.no = i + 1; for (const q of p.load) q.p.on = `Pallet ${p.no}`; }); for (const l of loose) l.p.on = 'Loose';
  return { pieces, pallets, loose, left: floor.left.length, length: floor.length, extra: pallets.length * PALLET.kg + pieces.reduce((s, p) => s + (p.empty || 0), 0) };
}
/** Where each kind of gear travels: id => 'Box 3 on pallet 1'. */
export function where(plan) { const m = new Map(); for (const p of plan.pieces) for (const [id] of p.has) { const t = p.kind === 'box' ? `${p.name}${p.on ? `, ${p.on.toLowerCase()}` : ''}` : p.on || ''; m.set(id, m.has(id) ? (m.get(id).includes(t) ? m.get(id) : `${m.get(id)}; ${t}`) : t); } return m; }

/** Rows of {type data, count, idea}: totals per way of travelling, confirmed gear apart from ideas. */
export function totals(rows) {
  const sum = () => ({ n: 0, kg: 0, m3: 0 });
  const all = () => ({ ship: sum(), dg: sum(), hand: sum(), site: sum() }), out = { ...all(), ideas: all() };
  for (const r of rows) {
    const t = r.idea ? out.ideas[r.how] : out[r.how];
    t.n += r.count; t.kg += r.count * r.kg; t.m3 += r.count * r.l * r.w * r.h / 1e6;
  }
  return out;
}

/** The list as rows for a spreadsheet, without what is only rented on site. `sep` is a tab for pasting, a semicolon for a German Excel file. */
export function sheet(rows, sep = '\t', comma = false, at = new Map()) {
  const num = (v) => { const s = String(Math.round(v * 1000) / 1000); return comma ? s.replace('.', ',') : s; };
  const cell = (text) => {
    const s = text.replace(/[\t\r\n]/g, ' ').replace(/^(?=[=+@-])/, "'"); // a name must not turn into a formula
    return sep !== '\t' && /[;,"]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const head = ['Item', 'Quantity', 'Length (cm)', 'Width (cm)', 'Height (cm)', 'Weight each (kg)', 'Weight total (kg)', 'Volume total (m³)', 'Travels as', 'Packed in', 'Status', 'Figures'];
  const how = { ship: 'Container', dg: 'Dangerous goods', hand: 'Hand luggage' };
  return [head.join(sep), ...rows.filter((r) => r.how !== 'site').map((r) => [cell(r.name), r.count, num(r.l), num(r.w), num(r.h), num(r.kg), num(r.count * r.kg),
    num(r.count * r.l * r.w * r.h / 1e6), how[r.how], at.get(r.id) || '', r.idea ? 'Idea' : 'Planned',
    r.measured ? 'Entered by hand' : r.spec ? 'Data sheet' : 'Typical value'].join(sep))].join('\n');
}
