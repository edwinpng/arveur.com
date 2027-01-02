// Reads the text of a profile screenshot's header (username, name, the three numbers, bio, link,
// highlight names) with Tesseract.js, which runs in a worker in this browser. The library, its
// engine and its language files are all served from /vendor/tesseract/: nothing is sent anywhere.
// This module is loaded only when a screenshot with a profile header is added, because the engine
// and language data are several megabytes.
//
// Tesseract knows letters only. Emoji are found and named by emoji.js, painted over before the
// text is read, and put back into the text at their places afterwards.
//
// Tesseract only returns words with positions. Which word is what is decided here from where it
// sits relative to the profile picture and the highlight covers that screenshot.js found.

import Tesseract from '/vendor/tesseract/tesseract.esm.min.js';
import { findEmoji, nameEmoji, cutEmoji } from './emoji.js';

const BASE = new URL('/vendor/tesseract/', location.href).href;

// onProgress(step, fraction): step is 'emoji', 'load' or 'read', fraction runs from 0 to 1.
export async function readProfile(canvas, found, onProgress = () => {}) {
  const W = canvas.width, H = canvas.height;
  const avatar = found.avatar;
  const top = Math.round(H * 0.06);   // below the phone's status bar
  let bottom = found.gridTop;
  if (bottom === null) {
    bottom = found.highlights.length
      ? Math.max(...found.highlights.map((h) => h.y + h.h)) + Math.round(W * 0.12)
      : Math.round(H * 0.6);
  }
  bottom = Math.min(H, bottom);
  if (!avatar || bottom - top < 50) return null;

  // Black text on white reads best: grey out the colours, invert dark mode, and paint over the
  // pictures so that nothing in them is taken for letters.
  const source = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, top, W, bottom - top);
  const page = document.createElement('canvas');
  page.width = W;
  page.height = bottom - top;
  const ctx = page.getContext('2d');
  const grey = ctx.createImageData(W, bottom - top);
  const [br, bg, bb] = found.bg;
  const bgLight = 0.299 * br + 0.587 * bg + 0.114 * bb;
  for (let i = 0; i < source.data.length; i += 4) {
    const light = 0.299 * source.data[i] + 0.587 * source.data[i + 1] + 0.114 * source.data[i + 2];
    // Distance from the page colour, stretched: text of any colour ends up dark on white.
    const v = 255 - Math.min(255, Math.abs(light - bgLight) * 1.6);
    grey.data[i] = grey.data[i + 1] = grey.data[i + 2] = v;
    grey.data[i + 3] = 255;
  }
  ctx.putImageData(grey, 0, 0);
  ctx.fillStyle = '#fff';
  const pad = Math.round(W * 0.03);
  // Also a strip above the picture, where the app may hang a note bubble, but not as far up as
  // the username.
  const over = Math.round(avatar.h * 0.3);
  const pictures = [{ x: avatar.x - pad, y: avatar.y - over, w: avatar.w + 2 * pad, h: avatar.h + over + pad }];
  for (const h of found.highlights) {
    const grow = Math.round(h.w * 0.2);
    pictures.push({ x: h.x - grow, y: h.y - grow, w: h.w + 2 * grow, h: h.h + 2 * grow });
  }
  for (const p of pictures) ctx.fillRect(p.x, p.y - top, p.w, p.h);

  // Emoji, from the picture's top edge down: above it is the app's title bar with its badges.
  const emoji = findEmoji(canvas, found.bg, Math.max(top, avatar.y - over), bottom, pictures);
  onProgress('emoji', 0);
  const names = await nameEmoji(canvas, emoji, found.bg, (f) => onProgress('emoji', f));
  // An emoji that this device cannot name is kept as its picture. In the text a private-use
  // character stands for it; the caller swaps that for a character of its own choice.
  const glyphs = [];
  for (let i = 0; i < emoji.length; i++) {
    if (names[i]) continue;
    const blob = await cutEmoji(canvas, emoji[i], found.bg);
    if (!blob || glyphs.length >= 200) continue;
    names[i] = String.fromCharCode(0xE000 + glyphs.length);
    glyphs.push({ ch: names[i], blob });
  }
  onProgress('load', 0);
  for (const e of emoji) ctx.fillRect(e.x - 2, e.y - top - 2, e.w + 4, e.h + 4);

  const langs = /^de\b/i.test(navigator.language || '') ? ['eng', 'deu'] : ['eng'];
  const worker = await Tesseract.createWorker(langs, 1, {
    workerPath: BASE + 'worker.min.js',
    corePath: BASE + 'core',
    langPath: BASE + 'lang',
    workerBlobURL: false,   // the Content Security Policy allows workers from this site only
    cacheMethod: 'none',    // the browser's own cache is enough; keep nothing extra in storage
    logger: (m) => {
      if (/recogni/.test(m.status)) onProgress('read', m.progress || 0);
      else onProgress('load', /traineddata/.test(m.status) ? 0.5 + (m.progress || 0) * 0.4 : /initializ/.test(m.status) ? 0.9 : (m.progress || 0) * 0.5);
    },
  });
  // Phone screenshots have very large letters. Tesseract reads them best a little smaller: at
  // full size it loses small marks such as the comma in "2,9 M".
  const SCALE = 0.8;
  const large = document.createElement('canvas');
  large.width = Math.round(page.width * SCALE);
  large.height = Math.round(page.height * SCALE);
  const lctx = large.getContext('2d');
  lctx.imageSmoothingQuality = 'high';
  lctx.drawImage(page, 0, 0, large.width, large.height);
  let words = [];
  try {
    await worker.setParameters({ tessedit_pageseg_mode: Tesseract.PSM.SPARSE_TEXT, user_defined_dpi: '300' });
    const { data } = await worker.recognize(large, {}, { blocks: true });
    for (const block of data.blocks || []) {
      for (const paragraph of block.paragraphs) {
        for (const line of paragraph.lines) {
          for (const word of line.words) {
            const text = word.text.trim();
            if (!text || word.confidence < 30) continue;
            words.push({ text, x0: word.bbox.x0 / SCALE, x1: word.bbox.x1 / SCALE, y0: word.bbox.y0 / SCALE + top, y1: word.bbox.y1 / SCALE + top });
          }
        }
      }
    }
  } finally {
    await worker.terminate();
  }

  // The emoji take their places among the words.
  emoji.forEach((e, i) => words.push({ text: names[i], x0: e.x, x1: e.x + e.w, y0: e.y, y1: e.y + e.h, emoji: true }));

  // --- Words into lines ---
  words.sort((a, b) => (a.y0 + a.y1) - (b.y0 + b.y1));
  const lines = [];
  for (const word of words) {
    const mid = (word.y0 + word.y1) / 2;
    const line = lines.find((l) => Math.abs(l.mid - mid) < Math.max(l.height, word.y1 - word.y0) * 0.5);
    if (line) {
      line.words.push(word);
      line.height = Math.max(line.height, word.y1 - word.y0);
    } else {
      lines.push({ mid, height: word.y1 - word.y0, words: [word] });
    }
  }
  for (const line of lines) line.words.sort((a, b) => a.x0 - b.x0);
  lines.sort((a, b) => a.mid - b.mid);
  // Emoji that stand directly side by side are written without a space between them.
  const textOf = (list) => list
    .map((w, i) => (i && !(w.emoji && list[i - 1].emoji && w.x0 - list[i - 1].x1 < (w.x1 - w.x0) * 0.4) ? ' ' : '') + w.text)
    .join('').replace(/\s+/g, ' ').trim();
  // Shortens without cutting an emoji in half.
  const shorten = (text, max) => {
    if (text.length <= max || !Intl.Segmenter) return text.slice(0, max);
    let out = '';
    for (const { segment } of new Intl.Segmenter().segment(text)) {
      if (out.length + segment.length > max) break;
      out += segment;
    }
    return out;
  };

  const pixels = canvas.getContext('2d', { willReadFrequently: true });
  const isBg = (x, y) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return true;
    const p = pixels.getImageData(x, y, 1, 1).data;
    return Math.abs(p[0] - br) <= 18 && Math.abs(p[1] - bg) <= 18 && Math.abs(p[2] - bb) <= 18;
  };

  const result = { handle: '', name: '', posts: '', followers: '', following: '', bio: '', link: '', labels: [], glyphs };

  // Username: the first line of text, above the profile picture.
  const isName = (w) => /^[\w.]{3,30}$/.test(w.text) && w.x0 < W * 0.8;
  const above = lines.find((l) => l.mid < avatar.y - avatar.h * 0.15 && l.words.some(isName));
  if (above) {
    const names = above.words.filter(isName).map((w) => w.text);
    result.handle = names.sort((a, b) => b.length - a.length)[0].toLowerCase();
  }

  // Beside the picture: the name, then a line of three numbers, then their labels.
  const right = avatar.x + avatar.w;
  const beside = lines
    .filter((l) => l.mid > avatar.y - avatar.h * 0.1 && l.mid < avatar.y + avatar.h * 1.05)
    .map((l) => l.words.filter((w) => w.x0 > right))
    .filter((list) => list.length);
  const numbersAt = beside.findIndex((list) => list.filter((w) => /\d/.test(w.text)).length >= 2);
  if (numbersAt >= 0) {
    const groups = [];
    for (const word of beside[numbersAt]) {
      const last = groups[groups.length - 1];
      if (last && word.x0 - last[last.length - 1].x1 < W * 0.05) last.push(word); else groups.push([word]);
    }
    if (groups.length === 3) [result.posts, result.followers, result.following] = groups.map(textOf);
    if (numbersAt > 0) result.name = textOf(beside[numbersAt - 1]);
  }

  // Below the picture, down to the first button: the bio at the left margin, then the link, which
  // is indented by its icon. Text inside a box or an outlined pill belongs to the app, not the bio.
  const margin = W * 0.055;
  const firstCover = found.highlights.length ? Math.min(...found.highlights.map((h) => h.y)) : bottom;
  const bio = [];
  let bioEnded = false;
  const bioMids = [];
  for (const line of lines) {
    if (line.mid < avatar.y + avatar.h || line.mid > firstCover) continue;
    const list = line.words;
    const x0 = list[0].x0, x1 = list[list.length - 1].x1;
    const y = Math.round(line.mid);
    if (!isBg(Math.max(0, Math.round(x0 - W * 0.012)), y)) break;  // inside a box: the buttons start here
    // The link has an icon in front of it, which comes out as a stray mark such as "(2)" at the
    // margin, and it sits a little further below the bio than the bio's lines are apart.
    let x0text = x0, textWords = list;
    const mark = list[0].text;
    if (list.length > 1 && !list[0].emoji && mark.length <= 4 && /^[^A-Za-z0-9]|\)$/.test(mark) && list[1].x0 > W * 0.09 && list[1].x0 < W * 0.125) {
      const apart = bioMids.length > 1 ? bioMids[1] - bioMids[0] : 0;
      if (!apart || line.mid - bioMids[bioMids.length - 1] > apart * 1.15) { textWords = list.slice(1); x0text = list[1].x0; }
    }
    // The bio comes first. Anything else ends it: the link, a pill, or a line set further in.
    if (x0text <= margin && !bioEnded) { bio.push(textOf(list)); bioMids.push(line.mid); continue; }
    bioEnded = true;
    if (x0text <= margin || x0text > W * 0.15) continue;
    const lineText = textOf(textWords).replace(/\s+and \d+ more$/i, '');
    if (/add banners/i.test(lineText)) continue;
    // Indented. An outline close under all of the text means a pill.
    const y1 = Math.max(...list.map((w) => w.y1));
    const outlined = [0.15, 0.5, 0.85].every((f) => {
      const x = Math.round(x0text + (x1 - x0text) * f);
      for (let dy = 3; dy < line.height * 0.7; dy++) if (!isBg(x, Math.round(y1) + dy)) return true;
      return false;
    });
    if (!outlined && !result.link) result.link = lineText;
  }
  result.bio = shorten(bio.filter(Boolean).join('\n'), 150);

  // Highlight names: the words centred under each cover.
  for (const h of found.highlights) {
    const under = words.filter((w) => {
      const mid = (w.y0 + w.y1) / 2, cx = (w.x0 + w.x1) / 2;
      return mid > h.y + h.h && mid < h.y + h.h + W * 0.13 && Math.abs(cx - h.cx) < W * 0.1;
    }).sort((a, b) => a.x0 - b.x0);
    result.labels.push(shorten(textOf(under), 30));
  }
  return result;
}
