// Finds the emoji in a profile screenshot's text, cuts them out and works out which ones they are.
//
// Text recognition only knows letters, so emoji are handled here. Finding them needs no font: an
// emoji is a small, square, coloured shape of about the height of a text line. Naming them does:
// each one is compared with every emoji as this device draws it. That works when the device draws
// emoji the way the screenshot's phone does (an iPhone screenshot opened on an iPhone, iPad or
// Mac). Elsewhere the drawings differ; an emoji without a clear match is never guessed, and the
// planner shows its cut-out picture instead.

import { EMOJI } from './emoji-list.js';

const SIG = 12;            // emoji are compared as SIG x SIG colour pictures
const MATCH = 26;          // largest mean colour difference that still counts as the same emoji
const SURE = 8;            // below this the match is taken as it is
const CLEAR = 1.25;        // above it, the runner-up must be this much worse

// Returns [{x, y, w, h}] in canvas pixels. `skip` lists rectangles to ignore (pictures).
export function findEmoji(canvas, bg, top, bottom, skip) {
  const W = canvas.width;
  const height = bottom - top;
  const data = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, top, W, height).data;
  const ink = new Uint8Array(W * height);   // 1: differs from the page, 2: and is coloured
  for (let i = 0, p = 0; p < ink.length; i += 4, p++) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    if (Math.max(Math.abs(r - bg[0]), Math.abs(g - bg[1]), Math.abs(b - bg[2])) <= 40) continue;
    ink[p] = Math.max(r, g, b) - Math.min(r, g, b) > 60 ? 2 : 1;
  }
  for (const s of skip) {
    for (let y = Math.max(0, s.y - top); y < Math.min(height, s.y + s.h - top); y++) {
      ink.fill(0, y * W + Math.max(0, s.x), y * W + Math.min(W, s.x + s.w));
    }
  }

  // Shapes: pixels that touch or lie within two pixels of each other, so that the parts of one
  // emoji stay together while neighbouring letters and emoji stay apart.
  const seen = new Uint8Array(ink.length);
  const stack = [];
  const minSide = W * 0.03, maxSide = W * 0.06;
  const boxes = [];
  for (let start = 0; start < ink.length; start++) {
    if (!ink[start] || seen[start]) continue;
    let x0 = W, x1 = 0, y0 = height, y1 = 0, count = 0, coloured = 0;
    const shades = new Map();
    stack.push(start);
    seen[start] = 1;
    while (stack.length) {
      const p = stack.pop();
      const x = p % W, y = (p - x) / W;
      count++;
      if (ink[p] === 2) coloured++;
      const i = p * 4;
      const shade = (data[i] >> 4) << 8 | (data[i + 1] >> 4) << 4 | (data[i + 2] >> 4);
      shades.set(shade, (shades.get(shade) || 0) + 1);
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (let dy = -2; dy <= 2; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -2; dx <= 2; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= W) continue;
          const q = ny * W + nx;
          if (ink[q] && !seen[q]) { seen[q] = 1; stack.push(q); }
        }
      }
    }
    const w = x1 - x0 + 1, h = y1 - y0 + 1;
    if (h < minSide || h > maxSide || w < h * 0.6) continue;
    // Emoji that stand directly side by side may have grown together: split evenly.
    const n = Math.max(1, Math.round(w / (h * 1.08)));
    if (n > 4 || w > n * h * 1.3) continue;
    // Coloured and shaded. Letters, coloured words and icons are one flat colour: most of their
    // pixels share a single shade. Emoji drawn in flat colours (Android, Windows) pass when they
    // are solid and mostly coloured, which thin letters are not.
    if (count < w * h * 0.2 || coloured < count * 0.15) continue;
    let most = 0;
    for (const share of shades.values()) if (share > most) most = share;
    const flat = count >= w * h * 0.5 && coloured >= count * 0.5 && most <= count * 0.75;
    if (most > count * 0.32 && !flat) continue;
    for (let k = 0; k < n; k++) {
      const bx = Math.round(x0 + (w * k) / n), bx1 = Math.round(x0 + (w * (k + 1)) / n);
      boxes.push({ x: bx, y: y0 + top, w: bx1 - bx, h });
    }
  }
  return boxes;
}

// One emoji as a PNG with a see-through background, so it also sits well on the other theme.
export function cutEmoji(canvas, box, bg) {
  const out = document.createElement('canvas');
  out.width = box.w;
  out.height = box.h;
  const ctx = out.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(canvas, box.x, box.y, box.w, box.h, 0, 0, box.w, box.h);
  const image = ctx.getImageData(0, 0, box.w, box.h);
  const d = image.data, w = box.w, h = box.h;
  const far = (p) => Math.max(Math.abs(d[p * 4] - bg[0]), Math.abs(d[p * 4 + 1] - bg[1]), Math.abs(d[p * 4 + 2] - bg[2]));
  // Page colour that is connected to the edge is outside the emoji; the same colour inside stays.
  const outside = new Uint8Array(w * h);
  const stack = [];
  const visit = (p) => { if (!outside[p] && far(p) <= 40) { outside[p] = 1; stack.push(p); } };
  for (let x = 0; x < w; x++) { visit(x); visit((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { visit(y * w); visit(y * w + w - 1); }
  while (stack.length) {
    const p = stack.pop(), x = p % w, y = (p - x) / w;
    if (x > 0) visit(p - 1);
    if (x < w - 1) visit(p + 1);
    if (y > 0) visit(p - w);
    if (y < h - 1) visit(p + w);
  }
  for (let p = 0; p < w * h; p++) {
    if (outside[p]) { d[p * 4 + 3] = Math.round(Math.max(0, far(p) - 12) / 28 * 90); continue; }
    const x = p % w, y = (p - x) / w;
    const edge = (x > 0 && outside[p - 1]) || (x < w - 1 && outside[p + 1]) || (y > 0 && outside[p - w]) || (y < h - 1 && outside[p + w]);
    if (!edge) continue;
    // The rim is the emoji's colour mixed with the page: take the page's share out again.
    const a = Math.min(1, Math.max(0.35, far(p) / 120));
    for (let c = 0; c < 3; c++) d[p * 4 + c] = Math.max(0, Math.min(255, Math.round((d[p * 4 + c] - bg[c] * (1 - a)) / a)));
    d[p * 4 + 3] = Math.round(a * 255);
  }
  ctx.putImageData(image, 0, 0);
  return new Promise((resolve) => out.toBlob(resolve, 'image/png'));
}

function signatureSheet(sheet, cells, cell, bg) {
  // One SIG x SIG picture per cell, each cut to the cell's own shape first.
  const ctx = sheet.getContext('2d', { willReadFrequently: true });
  const cols = Math.floor(sheet.width / cell);
  const data = ctx.getImageData(0, 0, sheet.width, sheet.height).data;
  const small = document.createElement('canvas');
  small.width = cols * SIG;
  small.height = Math.ceil(cells / cols) * SIG;
  const sctx = small.getContext('2d', { willReadFrequently: true });
  sctx.fillStyle = `rgb(${bg[0]},${bg[1]},${bg[2]})`;
  sctx.fillRect(0, 0, small.width, small.height);
  sctx.imageSmoothingQuality = 'high';
  const info = [];
  for (let c = 0; c < cells; c++) {
    const cx = (c % cols) * cell, cy = Math.floor(c / cols) * cell;
    let x0 = cell, x1 = -1, y0 = cell, y1 = -1, coloured = 0;
    for (let y = 0; y < cell; y++) {
      for (let x = 0; x < cell; x++) {
        const i = ((cy + y) * sheet.width + cx + x) * 4;
        const r = data[i], g = data[i + 1], b = data[i + 2];
        if (Math.max(Math.abs(r - bg[0]), Math.abs(g - bg[1]), Math.abs(b - bg[2])) <= 40) continue;
        if (Math.max(r, g, b) - Math.min(r, g, b) > 60) coloured++;
        if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
    const ok = x1 >= x0 && coloured > 0 && x0 > 0 && y0 > 0 && x1 < cell - 1 && y1 < cell - 1;
    info.push(ok ? { w: x1 - x0 + 1, h: y1 - y0 + 1 } : null);
    if (ok) sctx.drawImage(sheet, cx + x0, cy + y0, x1 - x0 + 1, y1 - y0 + 1, (c % cols) * SIG, Math.floor(c / cols) * SIG, SIG, SIG);
  }
  const out = sctx.getImageData(0, 0, small.width, small.height).data;
  const sigs = info.map((item, c) => {
    if (!item) return null;
    const sig = new Uint8Array(SIG * SIG * 3);
    const sx = (c % cols) * SIG, sy = Math.floor(c / cols) * SIG;
    for (let y = 0, k = 0; y < SIG; y++) {
      for (let x = 0; x < SIG; x++) {
        const i = ((sy + y) * small.width + sx + x) * 4;
        sig[k++] = out[i]; sig[k++] = out[i + 1]; sig[k++] = out[i + 2];
      }
    }
    return sig;
  });
  return { sigs, info };
}

function difference(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
  return sum / a.length;
}

// Every emoji as this device draws it, on the screenshot's page colour. Kept for the next call.
let cache = null;
async function knownEmoji(bg, size, cell, onProgress) {
  const key = bg.join(',');
  if (cache && cache.key === key) return cache.known;
  const cols = 48;
  const drawn = document.createElement('canvas');
  drawn.width = cols * cell;
  drawn.height = Math.ceil(EMOJI.length / cols) * cell;
  const ctx = drawn.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = `rgb(${bg[0]},${bg[1]},${bg[2]})`;
  ctx.fillRect(0, 0, drawn.width, drawn.height);
  ctx.font = `${Math.round(size * 0.86)}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#888';
  for (let c = 0; c < EMOJI.length; c++) {
    ctx.fillText(EMOJI[c], (c % cols) * cell + cell / 2, Math.floor(c / cols) * cell + cell / 2);
    // Drawing them all takes a moment: let the page breathe and report how far it is.
    if (c % 120 === 119) {
      if (onProgress) onProgress(c / EMOJI.length);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }
  const known = signatureSheet(drawn, EMOJI.length, cell, bg);
  cache = { key, known };
  return known;
}

// Returns one entry per box: the emoji, or '' where none matches clearly. With `detail`, the
// best candidates and their scores are returned instead (used by the tests).
export async function nameEmoji(canvas, boxes, bg, onProgress, detail) {
  if (!boxes.length) return [];
  const size = 32, cell = 48;   // everything is compared at this size
  const fill = `rgb(${bg[0]},${bg[1]},${bg[2]})`;
  const known = await knownEmoji(bg, size, cell, onProgress);

  // The emoji from the screenshot, laid out the same way.
  const cut = document.createElement('canvas');
  cut.width = boxes.length * cell;
  cut.height = cell;
  const cctx = cut.getContext('2d', { willReadFrequently: true });
  cctx.fillStyle = fill;
  cctx.fillRect(0, 0, cut.width, cut.height);
  cctx.imageSmoothingQuality = 'high';
  boxes.forEach((b, c) => {
    const k = size / Math.max(b.w, b.h);
    const w = Math.round(b.w * k), h = Math.round(b.h * k);
    cctx.drawImage(canvas, b.x, b.y, b.w, b.h, c * cell + Math.round((cell - w) / 2), Math.round((cell - h) / 2), w, h);
  });
  const wanted = signatureSheet(cut, boxes.length, cell, bg);

  return boxes.map((box, c) => {
    const sig = wanted.sigs[c];
    if (!sig) return detail ? [] : '';
    const scores = [];
    known.sigs.forEach((other, k) => {
      if (!other) return;
      // A different outline cannot be the same emoji.
      const shape = (known.info[k].w / known.info[k].h) / (wanted.info[c].w / wanted.info[c].h);
      if (shape < 0.8 || shape > 1.25) return;
      scores.push({ emoji: EMOJI[k], score: difference(sig, other) });
    });
    scores.sort((a, b) => a.score - b.score);
    if (detail) return scores.slice(0, 5);
    const [best, next] = scores;
    if (!best || best.score > MATCH) return '';
    return best.score <= SURE || !next || next.score >= best.score * CLEAR ? best.emoji : '';
  });
}
