// Profile grid planner. Everything happens in this browser: pictures are scaled down on a canvas,
// kept as blobs in IndexedDB (one record per draft) and shown through blob: addresses. Nothing is
// sent anywhere. Positions are set through el.style, never style="" attributes, because the page's
// Content Security Policy forbids inline styles.

import { analyse } from './screenshot.js';

const $ = (id) => document.getElementById(id);
const FORMAT = 'arveur-grid-planner';
const CURRENT_KEY = 'grid-planner:current';
const PROFILE_FIELDS = ['handle', 'name', 'category', 'bio', 'link', 'posts', 'followers', 'following'];
const COLUMNS = 3;
// The phone frame follows the phone a screenshot came from, which is told by the screenshot's size
// in pixels. Several models share a size, so the name says which. style picks the frame: 'island'
// (pill cut-out), 'notch', 'classic' (home button) or 'android' (punch hole). Sizes that are not
// listed keep the default frame.
const DEVICE_STYLES = { island: [1179, 2556], notch: [1170, 2532], classic: [750, 1334], android: [1080, 2340] };
// The frame around the screen of each kind, in pixels of a phone 406 wide: [left and right, top + bottom]. Same as in planner.css.
const FRAMES = { island: [12, 24], notch: [12, 24], classic: [14, 156], android: [8, 16] };
const DEVICES = {
  '1179x2556': ['island', 'iPhone 14 Pro, 15, 15 Pro or 16'],
  '1206x2622': ['island', 'iPhone 16 Pro, 17 or 17 Pro'],
  '1290x2796': ['island', 'iPhone 14 Pro Max, 15 Plus, 15 Pro Max or 16 Plus'],
  '1320x2868': ['island', 'iPhone 16 Pro Max or 17 Pro Max'],
  '1260x2736': ['island', 'iPhone Air'],
  '1170x2532': ['notch', 'iPhone 12, 13, 14 or 16e'],
  '1284x2778': ['notch', 'iPhone 12 Pro Max, 13 Pro Max or 14 Plus'],
  '1125x2436': ['notch', 'iPhone X, XS or 11 Pro'],
  '1242x2688': ['notch', 'iPhone XS Max or 11 Pro Max'],
  '828x1792': ['notch', 'iPhone XR or 11'],
  '750x1334': ['classic', 'iPhone SE, 6, 7 or 8'],
  '1242x2208': ['classic', 'iPhone 6, 7 or 8 Plus'],
  '640x1136': ['classic', 'iPhone 5, 5s or SE'],
  '1080x2340': ['android', 'Android phone such as a Galaxy S or A'],
  '1080x2400': ['android', 'Android phone such as a Galaxy A or Pixel'],
  '1080x2424': ['android', 'Android phone such as a Pixel 9 or 10'],
  '1080x2408': ['android', 'Android phone'],
  '1080x2412': ['android', 'Android phone'],
  '1280x2856': ['android', 'Android phone such as a Pixel 9 Pro'],
  '1344x2992': ['android', 'Android phone such as a Pixel Pro'],
  '1440x3088': ['android', 'Android phone such as a Galaxy S Ultra'],
  '1440x3120': ['android', 'Android phone such as a Galaxy S Ultra or S Plus'],
  '1440x3200': ['android', 'Android phone'],
  '1220x2712': ['android', 'Android phone'],
  '1260x2800': ['android', 'Android phone'],
};

function deviceFor(width, height) {
  const known = DEVICES[width + 'x' + height];
  return known ? { style: known[0], w: width, h: height, name: known[1] } : null;
}

function applyDevice() {
  const device = draft.device || { style: 'island', w: DEVICE_STYLES.island[0], h: DEVICE_STYLES.island[1], name: '' };
  $('device').dataset.device = device.style;
  $('phone').style.setProperty('--p-aspect', device.w + ' / ' + device.h);
  const [side, ends] = FRAMES[device.style];
  $('device-box').style.setProperty('--outer', String(406 / ((406 - 2 * side) * device.h / device.w + ends)));
  $('device-style').value = device.style;
  $('device-note').hidden = !device.name;
  $('device-note').textContent = device.name ? 'From your screenshot: ' + device.name + '.' : '';
}

// Circled numbers stand in the text fields for emoji that are shown as pictures from a screenshot.
const MARKS = [];
for (const [from, to] of [[0x2460, 0x2473], [0x3251, 0x325F], [0x32B1, 0x32BF]]) for (let c = from; c <= to; c++) MARKS.push(String.fromCharCode(c));

let db = null;          // IndexedDB handle, or null when the browser offers none (drafts then live in memory)
let drafts = [];        // [{ id, name }] for the draft menu
let draft = null;       // the open draft, see newDraft()
let selectedId = null;
let adjustId = null;    // the post whose picture is being moved inside its thumbnail, see startPan()
let saveTimer = 0;
let askedToPersist = false;

const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));

function newDraft(name) {
  return {
    id: uid(),
    name,
    updated: Date.now(),
    theme: 'light',
    ratio: '3x4',
    showPlanned: true,
    profile: { handle: '', name: '', category: '', bio: '', link: '', posts: '', followers: '', following: '' },
    avatar: null,       // Blob
    highlights: [],     // [{ id, label, blob }]
    posts: [],          // [{ id, blob, planned, sig?, crop? }], newest first; sig: see signature();
                        // crop { x, y, zoom }: the part of the picture its thumbnail shows, see applyCrop()
    glyphs: [],         // [{ ch, blob }]: emoji cut out of a screenshot; ch stands for one in the text
    device: null,       // { style, w, h, name }: the phone the frame imitates, see DEVICES; null: the default
  };
}

// --- Storage ---------------------------------------------------------------------------------

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('grid-planner', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('drafts', { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function store(mode, run) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction('drafts', mode);
    const req = run(tx.objectStore('drafts'));
    tx.oncomplete = () => resolve(req && req.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

const memory = new Map();   // stands in for IndexedDB when there is none
const dbAll = () => (db ? store('readonly', (s) => s.getAll()) : Promise.resolve([...memory.values()]));
const dbGet = (id) => (db ? store('readonly', (s) => s.get(id)) : Promise.resolve(memory.get(id)));
const dbPut = (d) => (db ? store('readwrite', (s) => s.put(d)) : Promise.resolve(memory.set(d.id, d)));
const dbDelete = (id) => (db ? store('readwrite', (s) => s.delete(id)) : Promise.resolve(memory.delete(id)));

function rememberCurrent(id) {
  try { localStorage.setItem(CURRENT_KEY, id); } catch { /* storage blocked: the first draft opens next time */ }
}

function touch() {
  draft.updated = Date.now();
  rememberCurrent(draft.id);
  $('saved').textContent = '';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 400);
}

async function saveNow() {
  clearTimeout(saveTimer);
  saveTimer = 0;
  try {
    await dbPut(draft);
    $('saved').textContent = db ? 'Saved in this browser' : 'Not saved: this browser blocks storage. Use Save to file.';
  } catch (err) {
    showError('Could not save the draft in this browser (' + (err && err.name === 'QuotaExceededError' ? 'storage is full' : 'storage error') + '). Use Save to file to keep it.');
  }
}

// --- Pictures --------------------------------------------------------------------------------

const urls = new WeakMap();
function urlFor(blob) {
  let url = urls.get(blob);
  if (!url) { url = URL.createObjectURL(blob); urls.set(blob, url); }
  return url;
}

// Decodes a picture file and returns a JPEG blob no wider or taller than the limits.
async function shrink(file, maxWidth, maxHeight) {
  let bitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error('"' + file.name + '" could not be read as a picture. JPEG, PNG and WebP work in every browser.');
  }
  const scale = Math.min(1, maxWidth / bitmap.width, maxHeight / bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';   // JPEG has no transparency
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.86));
  if (!blob) throw new Error('"' + file.name + '" could not be converted.');
  return blob;
}

async function shrinkAll(fileList, maxWidth, maxHeight) {
  const files = [...fileList].filter((f) => f.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|avif|heic)$/i.test(f.name));
  const blobs = [];
  const failed = [];
  for (const file of files) {
    try { blobs.push(await shrink(file, maxWidth, maxHeight)); } catch (err) { failed.push(err.message); }
  }
  if (failed.length) showError(failed.join(' '));
  else if (files.length) hideError();
  // Ask once to keep the drafts when the device runs short of space (some browsers show a prompt).
  if (blobs.length && !askedToPersist && navigator.storage && navigator.storage.persist) {
    askedToPersist = true;
    navigator.storage.persist().catch(() => {});
  }
  return blobs;
}

function showError(text) {
  $('error').textContent = text;
  $('error').hidden = false;
}

function hideError() { $('error').hidden = true; }

// --- Progress --------------------------------------------------------------------------------
// Cutting up and reading a screenshot takes seconds. The note under the button says what is
// happening and how far it is, so that the page never looks stuck.

let busy = false;

function progress(text, fraction) {
  const box = $('import-note');
  box.hidden = false;
  box.setAttribute('aria-busy', 'true');
  if ($('import-text').textContent !== text) $('import-text').textContent = text;
  const bar = $('import-progress');
  bar.hidden = false;
  bar.value = Math.max(bar.value, Math.min(1, fraction));
  $('import-percent').textContent = Math.round(bar.value * 100) + ' %';
  // The same, large, over the preview: that is where the visitor is looking.
  $('working').hidden = false;
  $('working-text').textContent = text;
  $('working-progress').value = bar.value;
  $('working-percent').textContent = $('import-percent').textContent;
}

function progressDone(text) {
  const box = $('import-note');
  box.setAttribute('aria-busy', 'false');
  box.hidden = !text;
  $('import-text').textContent = text || '';
  $('import-progress').hidden = true;
  $('import-progress').value = 0;
  $('import-percent').textContent = '';
  $('working').hidden = true;
}

// Gives the browser a moment to draw the progress before the next heavy step.
const breathe = () => new Promise((resolve) => setTimeout(resolve, 20));

// --- Screenshots -----------------------------------------------------------------------------
// screenshot.js finds the thumbnails, profile picture and highlight covers; this cuts them out.

const SIG_W = 12, SIG_H = 16;

// A tiny colour copy of a thumbnail, to recognise the same post in two overlapping screenshots.
function signature(source, rect) {
  const canvas = document.createElement('canvas');
  canvas.width = SIG_W;
  canvas.height = SIG_H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(source, rect.x, rect.y, rect.w, rect.h, 0, 0, SIG_W, SIG_H);
  const data = ctx.getImageData(0, 0, SIG_W, SIG_H).data;
  const sig = [];
  for (let i = 0; i < data.length; i += 4) sig.push(data[i], data[i + 1], data[i + 2]);
  return sig;
}

function sameSignature(a, b) {
  // Strict on purpose: the same thumbnail in two screenshots is almost pixel for pixel the same,
  // while posts made from one template differ only in a small area and must stay apart.
  if (a.length !== b.length) return false;
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    const diff = Math.abs(a[i] - b[i]);
    if (diff > 40) return false;
    sum += diff;
  }
  return sum / a.length < 3;
}

function cut(source, rect, maxSize) {
  const scale = Math.min(1, maxSize / rect.w, maxSize / rect.h);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(rect.w * scale));
  canvas.height = Math.max(1, Math.round(rect.h * scale));
  canvas.getContext('2d').drawImage(source, rect.x, rect.y, rect.w, rect.h, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
}

const isPicture = (file) => file.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|avif|heic)$/i.test(file.name);

// Adds pictures to the draft, however they arrive (button or drop). A phone screenshot of a
// profile page is recognised by what screenshot.js finds in it and is cut up: its thumbnails go to
// the end of the grid as existing posts. Any other picture becomes one new post at the front.
async function addFiles(fileList) {
  const files = [...fileList].filter(isPicture);
  if (!files.length || busy) return;
  busy = true;
  $('file').disabled = true;
  try {
    await addPictures(files);
  } catch {
    progressDone('');
    showError('Something went wrong while adding the pictures. Reload the page and try again.');
  } finally {
    busy = false;
    $('file').disabled = false;
  }
}

async function addPictures(files) {
  const planned = $('add-planned').checked;
  // Nothing from a screenshot yet: pictures added by hand do not count.
  const wasEmpty = !draft.posts.some((p) => p.sig) && !draft.avatar && !draft.highlights.length;
  const fresh = [], shots = [], failed = [];
  for (const [n, file] of files.entries()) {
    progress(files.length === 1 ? 'Looking at the picture' : 'Looking at picture ' + (n + 1) + ' of ' + files.length, 0.02 + 0.28 * (n / files.length));
    await breathe();
    let bitmap;
    try {
      bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
      failed.push('"' + file.name + '" could not be read as a picture. JPEG, PNG and WebP work in every browser.');
      continue;
    }
    let found = null, canvas = null;
    if (bitmap.height >= bitmap.width * 1.5) {   // phone screens are tall
      canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(bitmap, 0, 0);
      found = analyse(ctx.getImageData(0, 0, canvas.width, canvas.height));
      if (!found.tiles.length && !found.highlights.length) found = null;
    }
    bitmap.close();
    if (found) { shots.push({ file, canvas, found }); continue; }
    try { fresh.push({ id: uid(), blob: await shrink(file, 1080, 1920), planned }); } catch (err) { failed.push(err.message); }
  }

  // Screenshots in the order they were taken, so a scrolled one continues the one before it.
  shots.sort((a, b) => a.file.lastModified - b.file.lastModified || a.file.name.localeCompare(b.file.name, undefined, { numeric: true }));
  const known = draft.posts.filter((p) => p.sig).map((p) => p.sig);
  let added = 0, repeats = 0;
  const extras = [];
  let tookCoversFrom = null;
  for (const [n, shot] of shots.entries()) {
    const { canvas, found } = shot;
    progress('Cutting out the thumbnails', 0.3 + 0.1 * (n / shots.length));
    await breathe();
    for (const rect of found.tiles) {
      const sig = signature(canvas, rect);
      if (known.some((other) => sameSignature(other, sig))) { repeats++; continue; }
      known.push(sig);
      draft.posts.push({ id: uid(), blob: await cut(canvas, rect, 1080), planned: false, sig });
      added++;
    }
    if (found.avatar && !draft.avatar) {
      draft.avatar = await cut(canvas, found.avatar, 320);
      extras.push('the profile picture');
    }
    if (found.highlights.length && !draft.highlights.length) {
      for (const rect of found.highlights) draft.highlights.push({ id: uid(), label: '', blob: await cut(canvas, rect, 320) });
      extras.push(found.highlights.length + (found.highlights.length === 1 ? ' highlight cover' : ' highlight covers'));
      tookCoversFrom = shot;
    }
  }
  // A first screenshot also sets the phone's frame, if its size is that of a known phone,
  if (shots.length && (wasEmpty || !draft.device)) {
    const device = deviceFor(shots[0].canvas.width, shots[0].canvas.height);
    if (device) { draft.device = device; applyDevice(); }
  }
  // and light or dark mode, so that its cut-outs sit on the colour they came from.
  if (shots.length && wasEmpty) {
    draft.theme = shots[0].found.dark ? 'dark' : 'light';
    $('phone').dataset.theme = draft.theme;
    for (const radio of document.querySelectorAll('input[name="theme"]')) radio.checked = radio.value === draft.theme;
  }
  draft.posts.unshift(...fresh);

  renderProfile();
  renderHighlights();
  renderGrid();
  if (fresh.length || added || extras.length) {
    touch();
    if (!askedToPersist && navigator.storage && navigator.storage.persist) {
      askedToPersist = true;   // some browsers show a prompt, so ask once
      navigator.storage.persist().catch(() => {});
    }
  }
  if (failed.length) showError(failed.join(' ')); else hideError();
  if (!shots.length) { progressDone(''); return; }

  // Text: read once, from the first screenshot that shows the top of the profile.
  const header = shots.find((shot) => shot.found.avatar);
  let read = null, readFailed = false;
  if (header) {
    progress('Loading the text recognition (a few megabytes the first time)', 0.4);
    await breathe();
    const steps = {
      emoji: ['Looking for emoji', 0.42, 0.14],
      load: ['Loading the text recognition (a few megabytes the first time)', 0.56, 0.14],
      read: ['Reading the text', 0.7, 0.3],
    };
    try {
      const { readProfile } = await import('./ocr.js');
      read = await readProfile(header.canvas, header.found, (step, fraction) => {
        const [label, from, span] = steps[step];
        progress(label, from + span * fraction);
      });
    } catch {
      readFailed = true;
    }
  }
  let filled = 0, pictured = 0;
  if (read) {
    // Emoji that came as pictures: each gets a free circled number as its place in the text.
    const marks = new Map();
    const place = (value) => [...value].map((ch) => {
      const glyph = read.glyphs.find((g) => g.ch === ch);
      if (!glyph) return ch;
      if (!marks.has(ch)) {
        const used = new Set(draft.glyphs.map((g) => g.ch));
        const texts = Object.values(draft.profile).join('') + draft.highlights.map((h) => h.label).join('');
        const mark = MARKS.find((m) => !used.has(m) && !texts.includes(m));
        if (mark) { draft.glyphs.push({ ch: mark, blob: glyph.blob }); pictured++; }
        marks.set(ch, mark || '');
      }
      return marks.get(ch);
    }).join('').replace(/ {2,}/g, ' ').trim();
    for (const key of ['handle', 'name', 'posts', 'followers', 'following', 'bio', 'link']) {
      if (read[key] && !draft.profile[key]) { draft.profile[key] = place(read[key]); filled++; }
    }
    // Names for the covers taken from this same screenshot.
    if (tookCoversFrom === header) {
      draft.highlights.forEach((h, i) => { if (!h.label && read.labels[i]) { h.label = place(read.labels[i]); filled++; } });
    }
    if (filled) {
      for (const key of PROFILE_FIELDS) $('profile').elements[key].value = draft.profile[key];
      renderProfile();
      renderHighlights();
      touch();
    }
  }
  const count = shots.length === 1 ? 'the screenshot' : shots.length + ' screenshots';
  let first = added ? 'Took ' + added + (added === 1 ? ' thumbnail' : ' thumbnails') + ' from ' + count + ' and put ' + (added === 1 ? 'it' : 'them') + ' at the end of the grid' : 'No new thumbnails in ' + count;
  if (extras.length) first += (added ? ', plus ' : ', but took ') + extras.join(' and ');
  const parts = [first + '.'];
  if (repeats) parts.push(repeats + (repeats === 1 ? ' was' : ' were') + ' already there and skipped.');
  if (!added && !repeats) parts.push('A row of thumbnails counts only when it is fully visible, with no toolbar over it: scroll a little and take another screenshot.');
  if (filled) parts.push('The profile text was read from the screenshot: check it, since unusual letters are sometimes misread.');
  if (pictured) parts.push(pictured + (pictured === 1 ? ' emoji is' : ' emoji are') + ' shown as cut out of the screenshot. In the text fields a circled number such as ' + MARKS[0] + ' marks the place of each.');
  if (readFailed) parts.push('The text could not be read in this browser: type the profile details in.');
  progressDone(parts.join(' '));
}

// --- Rendering -------------------------------------------------------------------------------

const tiles = new Map();   // post id -> <li>

function renderAll() {
  const phone = $('phone');
  phone.dataset.theme = draft.theme;
  phone.dataset.ratio = draft.ratio;
  phone.classList.toggle('show-planned', draft.showPlanned);
  for (const radio of document.querySelectorAll('input[name="theme"]')) radio.checked = radio.value === draft.theme;
  for (const radio of document.querySelectorAll('input[name="ratio"]')) radio.checked = radio.value === draft.ratio;
  $('show-planned').checked = draft.showPlanned;
  for (const key of PROFILE_FIELDS) $('profile').elements[key].value = draft.profile[key];
  applyDevice();
  selectedId = null;
  for (const li of tiles.values()) li.remove();
  tiles.clear();
  if (!busy) progressDone('');
  renderProfile();
  renderHighlights();
  renderGrid();
}

// Writes text into the preview, with the cut-out picture in place of each emoji mark.
function showText(el, value) {
  if (!draft.glyphs.length) { el.textContent = value; return; }
  el.replaceChildren();
  let run = '';
  for (const ch of value) {
    const glyph = draft.glyphs.find((g) => g.ch === ch);
    if (!glyph) { run += ch; continue; }
    if (run) { el.append(run); run = ''; }
    const img = document.createElement('img');
    img.className = 'glyph';
    img.src = urlFor(glyph.blob);
    img.alt = '';
    el.append(img);
  }
  if (run) el.append(run);
}

function renderProfile() {
  const p = draft.profile;
  $('v-handle').textContent = p.handle.replace(/^@/, '') || 'username';
  showText($('v-name'), p.name);
  showText($('v-category'), p.category);
  showText($('v-bio'), p.bio);
  showText($('v-link'), p.link);
  $('glyph-hint').hidden = !draft.glyphs.length;
  $('v-posts').textContent = p.posts || String(draft.posts.length);
  $('v-followers').textContent = p.followers || '0';
  $('v-following').textContent = p.following || '0';
  const img = $('v-avatar');
  img.hidden = !draft.avatar;
  if (draft.avatar) img.src = urlFor(draft.avatar); else img.removeAttribute('src');
  $('avatar-clear').disabled = !draft.avatar;
}

function renderHighlights() {
  const view = $('v-highlights');
  const list = $('hl-list');
  view.replaceChildren();
  list.replaceChildren();
  for (const h of draft.highlights) {
    const li = document.createElement('li');
    const ring = document.createElement('div');
    ring.className = 'ring';
    const img = document.createElement('img');
    img.src = urlFor(h.blob);
    img.alt = '';
    ring.append(img);
    const label = document.createElement('span');
    showText(label, h.label);
    li.append(ring, label);
    view.append(li);

    const row = document.createElement('li');
    const thumb = document.createElement('img');
    thumb.src = urlFor(h.blob);
    thumb.alt = '';
    const input = document.createElement('input');
    input.type = 'text';
    input.maxLength = 30;
    input.value = h.label;
    input.setAttribute('aria-label', 'Highlight name');
    input.addEventListener('input', () => { h.label = input.value; showText(label, h.label); touch(); });
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'button quiet';
    remove.textContent = 'Remove';
    remove.addEventListener('click', () => {
      draft.highlights = draft.highlights.filter((x) => x !== h);
      renderHighlights();
      touch();
    });
    row.append(thumb, input, remove);
    list.append(row);
  }
}

// A thumbnail shows the middle of its picture unless the post says otherwise: x and y (0 to 100)
// slide the picture under the tile, zoom (1 to 3) enlarges it around that same point.
function applyCrop(img, post) {
  const { x, y, zoom } = post.crop || { x: 50, y: 50, zoom: 1 };
  img.style.objectPosition = x + '% ' + y + '%';
  img.style.transformOrigin = x + '% ' + y + '%';
  img.style.transform = zoom > 1 ? 'scale(' + zoom + ')' : '';
}

const cropNumber = (value, min, max, fallback) => (Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback);

function tileFor(post) {
  let li = tiles.get(post.id);
  if (!li) {
    li = document.createElement('li');
    li.className = 'tile';
    li.tabIndex = 0;
    li.dataset.id = post.id;
    const img = document.createElement('img');
    img.src = urlFor(post.blob);
    img.alt = '';
    img.draggable = false;
    li.append(img);
    tiles.set(post.id, li);
  }
  return li;
}

// Puts the tiles in the DOM in the draft's order and refreshes labels, selection and counters.
function renderGrid() {
  const grid = $('grid');
  const live = new Set(draft.posts.map((p) => p.id));
  for (const [id, li] of tiles) if (!live.has(id)) { li.remove(); tiles.delete(id); }
  const focused = document.activeElement && document.activeElement.closest ? document.activeElement.closest('.tile') : null;
  draft.posts.forEach((post, i) => {
    const li = tileFor(post);
    li.style.order = '';
    applyCrop(li.firstChild, post);
    li.classList.toggle('planned', post.planned);
    li.classList.toggle('selected', post.id === selectedId);
    li.classList.toggle('adjusting', post.id === adjustId);
    li.setAttribute('aria-label', 'Post ' + (i + 1) + ' of ' + draft.posts.length + (post.planned ? ', planned' : ''));
    if (grid.children[i] !== li) grid.insertBefore(li, grid.children[i] || null);
  });
  if (focused && focused.isConnected) focused.focus({ preventScroll: true });
  $('empty').hidden = draft.posts.length > 0;
  $('v-posts').textContent = draft.profile.posts || String(draft.posts.length);
  const selected = draft.posts.find((p) => p.id === selectedId);
  $('tile-mark').textContent = selected && selected.planned ? 'Mark as published' : 'Mark as planned';
  // The thumbnail's buttons sit over the bottom of the phone's screen, and only while one is selected.
  if (!selected || adjustId !== selectedId) adjustId = null;
  $('tile-tools').hidden = !selected;
  $('phone').classList.toggle('has-bar', Boolean(selected));
  $('adjust-hint').hidden = !adjustId;
  $('tile-actions').hidden = Boolean(adjustId);
  $('tile-crop').hidden = !adjustId;
  $('crop-zoom').value = (selected && selected.crop ? selected.crop.zoom : 1);
}

function select(id) {
  selectedId = id;
  if (id !== adjustId) adjustId = null;
  renderGrid();
}

// --- Moving a picture inside its thumbnail -----------------------------------------------------
// Double-click, Enter or the button starts it for one thumbnail. Then dragging moves the picture
// under the tile and the wheel zooms, where otherwise a drag would move the thumbnail in the grid.

function toggleAdjust(id) {
  selectedId = id;
  adjustId = adjustId === id ? null : id;
  renderGrid();
}

function setCrop(post, crop) {
  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
  const next = { x: Math.round(clamp(crop.x, 0, 100) * 10) / 10, y: Math.round(clamp(crop.y, 0, 100) * 10) / 10, zoom: Math.round(clamp(crop.zoom, 1, 3) * 100) / 100 };
  if (next.x === 50 && next.y === 50 && next.zoom === 1) delete post.crop; else post.crop = next;
  applyCrop(tiles.get(post.id).firstChild, post);
  if (post.id === selectedId) $('crop-zoom').value = next.zoom;
  touch();
}

// How far the picture reaches beyond its tile, in screen pixels, at a given zoom.
function overflow(li, zoom) {
  const img = li.firstChild;
  const box = li.getBoundingClientRect();
  const fit = Math.max(box.width / img.naturalWidth, box.height / img.naturalHeight) * zoom;
  return { box, width: img.naturalWidth * fit, height: img.naturalHeight * fit, x: img.naturalWidth * fit - box.width, y: img.naturalHeight * fit - box.height };
}

let pan = null;

function startPan(event, li) {
  const post = draft.posts.find((p) => p.id === li.dataset.id);
  pan = { post, li, pointerId: event.pointerId, x: event.clientX, y: event.clientY };
  event.preventDefault();
  window.addEventListener('pointermove', onPanMove);
  window.addEventListener('pointerup', endPan);
  window.addEventListener('pointercancel', endPan);
}

function onPanMove(event) {
  if (!pan || event.pointerId !== pan.pointerId) return;
  const crop = pan.post.crop || { x: 50, y: 50, zoom: 1 };
  const over = overflow(pan.li, crop.zoom);
  const dx = event.clientX - pan.x, dy = event.clientY - pan.y;
  pan.x = event.clientX;
  pan.y = event.clientY;
  setCrop(pan.post, {
    x: over.x > 0.5 ? crop.x - (dx / over.x) * 100 : crop.x,
    y: over.y > 0.5 ? crop.y - (dy / over.y) * 100 : crop.y,
    zoom: crop.zoom,
  });
}

function endPan(event) {
  if (!pan || (event && event.pointerId !== pan.pointerId)) return;
  pan = null;
  window.removeEventListener('pointermove', onPanMove);
  window.removeEventListener('pointerup', endPan);
  window.removeEventListener('pointercancel', endPan);
}

// Zooms around the point under the pointer, as a map does.
function onWheel(event) {
  const li = event.target.closest('.tile');
  if (!li || li.dataset.id !== adjustId) return;
  event.preventDefault();
  const post = draft.posts.find((p) => p.id === adjustId);
  const crop = post.crop || { x: 50, y: 50, zoom: 1 };
  const zoom = Math.max(1, Math.min(3, crop.zoom * Math.exp(-event.deltaY * 0.0004)));
  const before = overflow(li, crop.zoom), after = overflow(li, zoom);
  const at = (size, over, percent, pointer) => (pointer + (percent / 100) * over) / size;   // 0..1 across the picture
  const back = (size, over, share, pointer, old) => (over > 0.5 ? ((share * size - pointer) / over) * 100 : old);
  const px = event.clientX - before.box.left, py = event.clientY - before.box.top;
  setCrop(post, {
    x: back(after.width, after.x, at(before.width, before.x, crop.x, px), px, crop.x),
    y: back(after.height, after.y, at(before.height, before.y, crop.y, py), py, crop.y),
    zoom,
  });
}

function movePost(id, to) {
  const from = draft.posts.findIndex((p) => p.id === id);
  to = Math.max(0, Math.min(draft.posts.length - 1, to));
  if (from < 0 || from === to) return;
  draft.posts.splice(to, 0, draft.posts.splice(from, 1)[0]);
  renderGrid();
  touch();
}

function removePost(id) {
  const i = draft.posts.findIndex((p) => p.id === id);
  if (i < 0) return;
  draft.posts.splice(i, 1);
  const next = draft.posts[Math.min(i, draft.posts.length - 1)];
  selectedId = next ? next.id : null;
  renderGrid();
  if (next) tiles.get(next.id).focus({ preventScroll: true });
  touch();
}

// --- Dragging thumbnails ---------------------------------------------------------------------
// Pointer events, so mouse, pen and touch work alike. While a tile is dragged the DOM order stays
// as it is and the tiles are rearranged with the CSS "order" property; the new order is written to
// the draft when the tile is dropped.

let drag = null;

function onPointerDown(event) {
  const li = event.target.closest('.tile');
  if (!li || drag || pan || (event.pointerType === 'mouse' && event.button !== 0)) return;
  if (li.dataset.id === adjustId) { startPan(event, li); return; }
  drag = {
    id: li.dataset.id,
    li,
    pointerId: event.pointerId,
    touch: event.pointerType === 'touch',
    startX: event.clientX,
    startY: event.clientY,
    x: event.clientX,
    y: event.clientY,
    active: false,
    order: null,
    timer: 0,
  };
  // A finger scrolls the page unless it rests on the tile first.
  if (drag.touch) drag.timer = setTimeout(() => { if (drag && !drag.active) beginDrag(); }, 320);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerCancel);
}

function beginDrag() {
  const rect = drag.li.getBoundingClientRect();
  drag.active = true;
  drag.offsetX = drag.x - rect.left;
  drag.offsetY = drag.y - rect.top;
  drag.order = draft.posts.map((p) => p.id);
  const ghost = document.createElement('div');
  ghost.className = 'ghost';
  ghost.style.width = rect.width + 'px';
  ghost.style.height = rect.height + 'px';
  const img = document.createElement('img');
  img.src = drag.li.querySelector('img').src;
  img.alt = '';
  applyCrop(img, draft.posts.find((p) => p.id === drag.id));
  ghost.append(img);
  document.body.append(ghost);
  drag.ghost = ghost;
  drag.li.classList.add('lifted');
  document.documentElement.classList.add('dragging');
  if (drag.touch && navigator.vibrate) navigator.vibrate(10);
  selectedId = null;
  drag.frame = requestAnimationFrame(dragFrame);
}

function onPointerMove(event) {
  if (!drag || event.pointerId !== drag.pointerId) return;
  drag.x = event.clientX;
  drag.y = event.clientY;
  if (drag.active) return;
  const moved = Math.hypot(drag.x - drag.startX, drag.y - drag.startY);
  if (drag.touch) { if (moved > 10) endDrag(false); }   // the finger is scrolling
  else if (moved > 5) beginDrag();
}

// Runs every frame while dragging: follows the pointer, scrolls near the window's edges and
// works out which slot the tile is over.
function dragFrame() {
  if (!drag || !drag.active) return;
  // Near the top or bottom of the phone's screen the grid scrolls; near the window's, the page.
  const edge = 60;
  const screen = $('screen').getBoundingClientRect();
  if (drag.y < screen.top + edge) $('screen').scrollBy(0, -Math.ceil((screen.top + edge - drag.y) / 5));
  else if (drag.y > screen.bottom - edge) $('screen').scrollBy(0, Math.ceil((drag.y - (screen.bottom - edge)) / 5));
  if (drag.y < 30) window.scrollBy(0, -8);
  else if (drag.y > window.innerHeight - 30) window.scrollBy(0, 8);
  drag.ghost.style.transform = 'translate(' + (drag.x - drag.offsetX) + 'px,' + (drag.y - drag.offsetY) + 'px) scale(1.05)';

  const grid = $('grid');
  const box = grid.getBoundingClientRect();
  const tile = drag.li.getBoundingClientRect();
  const gap = parseFloat(getComputedStyle(grid).rowGap) || 0;
  const col = Math.max(0, Math.min(COLUMNS - 1, Math.floor((drag.x - box.left) / (box.width / COLUMNS))));
  const row = Math.max(0, Math.floor((drag.y - box.top) / (tile.height + gap)));
  const to = Math.min(drag.order.length - 1, row * COLUMNS + col);
  const from = drag.order.indexOf(drag.id);
  if (to !== from) {
    drag.order.splice(to, 0, drag.order.splice(from, 1)[0]);
    drag.order.forEach((id, i) => { tiles.get(id).style.order = String(i); });
  }
  drag.frame = requestAnimationFrame(dragFrame);
}

function onPointerUp(event) {
  if (!drag || event.pointerId !== drag.pointerId) return;
  const { id, active } = drag;
  endDrag(true);
  if (!active) select(id);   // a plain click or tap selects
}

function onPointerCancel(event) {
  if (drag && event.pointerId === drag.pointerId) endDrag(false);
}

function endDrag(commit) {
  if (!drag) return;
  clearTimeout(drag.timer);
  cancelAnimationFrame(drag.frame);
  window.removeEventListener('pointermove', onPointerMove);
  window.removeEventListener('pointerup', onPointerUp);
  window.removeEventListener('pointercancel', onPointerCancel);
  const finished = drag;
  drag = null;
  if (!finished.active) return;
  finished.ghost.remove();
  finished.li.classList.remove('lifted');
  document.documentElement.classList.remove('dragging');
  if (commit) {
    const byId = new Map(draft.posts.map((p) => [p.id, p]));
    const before = draft.posts.map((p) => p.id).join();
    draft.posts = finished.order.map((id) => byId.get(id));
    if (before !== finished.order.join()) touch();
  }
  renderGrid();
}

// --- Drafts ----------------------------------------------------------------------------------

function renderDraftMenu() {
  const menu = $('draft');
  menu.replaceChildren();
  for (const d of drafts) {
    const option = document.createElement('option');
    option.value = d.id;
    option.textContent = d.name;
    menu.append(option);
  }
  menu.value = draft.id;
  $('draft-delete').disabled = false;
}

// persist = false opens an untouched empty draft without writing anything to the browser's storage:
// the first write then happens with the visitor's first change (see touch()).
async function openDraft(next, persist = true) {
  if (saveTimer) await saveNow();
  draft = next;
  // Drafts from before emoji pictures have none; pictures whose mark was deleted are dropped.
  const texts = Object.values(draft.profile).join('') + draft.highlights.map((h) => h.label).join('');
  draft.glyphs = (draft.glyphs || []).filter((g) => texts.includes(g.ch));
  if (!drafts.some((d) => d.id === draft.id)) {
    drafts.push({ id: draft.id, name: draft.name });
    if (persist) await saveNow();
  }
  if (persist) rememberCurrent(draft.id);
  renderDraftMenu();
  renderAll();
}

function freeName(base) {
  const taken = new Set(drafts.map((d) => d.name));
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(base + ' ' + n)) n++;
  return base + ' ' + n;
}

const blobToDataUrl = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

// Decoded by hand: fetch() of a data: address would be blocked by the Content Security Policy.
function dataUrlToBlob(text) {
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(typeof text === 'string' ? text : '');
  if (!match) throw new Error('bad picture');
  const binary = atob(match[2]);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: match[1] });
}

async function exportDraft() {
  if (saveTimer) await saveNow();
  const out = {
    format: FORMAT,
    version: 1,
    name: draft.name,
    theme: draft.theme,
    ratio: draft.ratio,
    showPlanned: draft.showPlanned,
    profile: draft.profile,
    avatar: draft.avatar ? await blobToDataUrl(draft.avatar) : null,
    highlights: await Promise.all(draft.highlights.map(async (h) => ({ label: h.label, image: await blobToDataUrl(h.blob) }))),
    posts: await Promise.all(draft.posts.map(async (p) => ({ planned: p.planned, sig: p.sig, crop: p.crop, image: await blobToDataUrl(p.blob) }))),
    glyphs: await Promise.all(draft.glyphs.map(async (g) => ({ ch: g.ch, image: await blobToDataUrl(g.blob) }))),
    device: draft.device,
  };
  const url = URL.createObjectURL(new Blob([JSON.stringify(out)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = (draft.name.replace(/[^\w\- ]+/g, '').trim() || 'draft') + '.gridplan.json';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

const text = (value, max) => (typeof value === 'string' ? value.slice(0, max) : '');

async function importDraft(file) {
  let data;
  try {
    data = JSON.parse(await file.text());
    if (!data || data.format !== FORMAT || !Array.isArray(data.posts)) throw new Error('wrong format');
    const next = newDraft(freeName(text(data.name, 60) || 'Imported draft'));
    next.theme = data.theme === 'dark' ? 'dark' : 'light';
    next.ratio = ['3x4', '4x5', '1x1'].includes(data.ratio) ? data.ratio : '3x4';
    next.showPlanned = data.showPlanned !== false;
    for (const key of PROFILE_FIELDS) next.profile[key] = text(data.profile && data.profile[key], 150);
    next.avatar = data.avatar ? dataUrlToBlob(data.avatar) : null;
    next.highlights = (Array.isArray(data.highlights) ? data.highlights : []).map((h) => ({ id: uid(), label: text(h.label, 30), blob: dataUrlToBlob(h.image) }));
    next.posts = data.posts.map((p) => {
      const post = { id: uid(), planned: p.planned === true, blob: dataUrlToBlob(p.image) };
      if (p.crop && typeof p.crop === 'object') post.crop = { x: cropNumber(p.crop.x, 0, 100, 50), y: cropNumber(p.crop.y, 0, 100, 50), zoom: cropNumber(p.crop.zoom, 1, 3, 1) };
      if (Array.isArray(p.sig) && p.sig.length === SIG_W * SIG_H * 3) post.sig = p.sig.map((v) => Math.max(0, Math.min(255, v | 0)));
      return post;
    });
    next.glyphs = (Array.isArray(data.glyphs) ? data.glyphs : []).filter((g) => MARKS.includes(g.ch)).map((g) => ({ ch: g.ch, blob: dataUrlToBlob(g.image) }));
    const d = data.device;
    if (d && DEVICE_STYLES[d.style] && d.w >= 300 && d.w <= 4000 && d.h >= d.w && d.h <= 8000) next.device = { style: d.style, w: Math.round(d.w), h: Math.round(d.h), name: text(d.name, 80) };
    hideError();
    await openDraft(next);
  } catch {
    showError('"' + file.name + '" is not a draft file from this tool, or it is damaged.');
  }
}

function openPanel(name) {
  for (const button of document.querySelectorAll('[data-panel]')) {
    const on = button.dataset.panel === name;
    button.setAttribute('aria-expanded', String(on));
    button.classList.toggle('on', on);
  }
  for (const panel of document.querySelectorAll('.panel')) panel.hidden = panel.id !== 'panel-' + name;
  $('panels').hidden = !name;
}

// --- Wiring ----------------------------------------------------------------------------------

function wire() {
  const grid = $('grid');
  grid.addEventListener('pointerdown', onPointerDown);
  // Once a tile is lifted, the finger moves the tile and no longer the page.
  grid.addEventListener('touchmove', (event) => { if (((drag && drag.active) || pan) && event.cancelable) event.preventDefault(); }, { passive: false });
  grid.addEventListener('wheel', onWheel, { passive: false });
  grid.addEventListener('dblclick', (event) => {
    const li = event.target.closest('.tile');
    if (li) toggleAdjust(li.dataset.id);
  });
  $('tile-adjust-start').addEventListener('click', () => { if (selectedId) toggleAdjust(selectedId); });
  $('tile-adjust-done').addEventListener('click', () => { adjustId = null; renderGrid(); });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (adjustId) { adjustId = null; renderGrid(); } else openPanel(null);
  });

  // Everything that is not needed all the time lives in a panel that opens on request.
  for (const button of document.querySelectorAll('[data-panel]')) {
    button.addEventListener('click', () => openPanel(button.getAttribute('aria-expanded') === 'true' ? null : button.dataset.panel));
  }
  for (const button of document.querySelectorAll('.panel-close')) button.addEventListener('click', () => openPanel(null));
  $('import-close').addEventListener('click', () => { if (!busy) progressDone(''); });

  // The mock-up's status bar shows the real time.
  $('device-style').addEventListener('change', (event) => {
    const [w, h] = DEVICE_STYLES[event.target.value];
    draft.device = { style: event.target.value, w, h, name: '' };
    applyDevice();
    touch();
  });

  // The status bar shows the real time, written like a phone's 24-hour clock: "03:55".
  const clock = () => {
    const now = new Date();
    $('v-clock').textContent = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
  };
  clock();
  setInterval(clock, 20000);
  grid.addEventListener('contextmenu', (event) => { if (drag) event.preventDefault(); });
  grid.addEventListener('focusin', (event) => {
    const li = event.target.closest('.tile');
    if (li && li.dataset.id !== selectedId && !drag) select(li.dataset.id);
  });
  // A click anywhere but on a thumbnail or its buttons takes the selection frame away.
  document.addEventListener('pointerdown', (event) => {
    if (selectedId && !event.target.closest('.tile, #tile-tools')) select(null);
  });
  grid.addEventListener('keydown', (event) => {
    const li = event.target.closest('.tile');
    if (!li || event.altKey || event.ctrlKey || event.metaKey) return;
    const id = li.dataset.id;
    const at = draft.posts.findIndex((p) => p.id === id);
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -COLUMNS, ArrowDown: COLUMNS }[event.key];
    if (event.key === 'Enter') {
      event.preventDefault();
      toggleAdjust(id);
    } else if (id === adjustId && (step || '+-='.includes(event.key))) {
      // While the picture is being moved, the keys move and zoom it, not the thumbnail.
      event.preventDefault();
      const post = draft.posts[at];
      const crop = post.crop || { x: 50, y: 50, zoom: 1 };
      const by = { ArrowLeft: [-2, 0, 1], ArrowRight: [2, 0, 1], ArrowUp: [0, -2, 1], ArrowDown: [0, 2, 1], '+': [0, 0, 1.03], '=': [0, 0, 1.03], '-': [0, 0, 1 / 1.03] }[event.key];
      setCrop(post, { x: crop.x + by[0], y: crop.y + by[1], zoom: crop.zoom * by[2] });
    } else if (step) {
      event.preventDefault();
      movePost(id, at + step);
      li.focus();
      li.scrollIntoView({ block: 'nearest' });
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      removePost(id);
    }
  });

  $('tile-remove').addEventListener('click', () => removePost(selectedId));
  $('tile-mark').addEventListener('click', () => {
    const post = draft.posts.find((p) => p.id === selectedId);
    if (!post) return;
    post.planned = !post.planned;
    renderGrid();
    touch();
  });

  $('crop-zoom').addEventListener('input', () => {
    const post = draft.posts.find((p) => p.id === selectedId);
    if (post) setCrop(post, { ...(post.crop || { x: 50, y: 50 }), zoom: Number($('crop-zoom').value) });
  });
  $('crop-reset').addEventListener('click', () => {
    const post = draft.posts.find((p) => p.id === selectedId);
    if (post) setCrop(post, { x: 50, y: 50, zoom: 1 });
  });

  $('file').addEventListener('change', async (event) => {
    await addFiles(event.target.files);
    event.target.value = '';
  });

  // Pictures can be dropped anywhere on the page.
  const hasFiles = (event) => event.dataTransfer && [...event.dataTransfer.types].includes('Files');
  let over = 0;
  window.addEventListener('dragenter', (event) => { if (hasFiles(event)) { over++; document.body.classList.add('drop-over'); } });
  window.addEventListener('dragleave', (event) => { if (hasFiles(event) && --over <= 0) { over = 0; document.body.classList.remove('drop-over'); } });
  window.addEventListener('dragover', (event) => { if (hasFiles(event)) event.preventDefault(); });
  window.addEventListener('drop', (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    over = 0;
    document.body.classList.remove('drop-over');
    const files = [...event.dataTransfer.files];
    if (files.length === 1 && /\.json$/i.test(files[0].name)) importDraft(files[0]);
    else addFiles(files);
  });

  for (const radio of document.querySelectorAll('input[name="theme"]')) {
    radio.addEventListener('change', () => { draft.theme = radio.value; $('phone').dataset.theme = draft.theme; touch(); });
  }
  for (const radio of document.querySelectorAll('input[name="ratio"]')) {
    radio.addEventListener('change', () => { draft.ratio = radio.value; $('phone').dataset.ratio = draft.ratio; touch(); });
  }
  $('show-planned').addEventListener('change', (event) => {
    draft.showPlanned = event.target.checked;
    $('phone').classList.toggle('show-planned', draft.showPlanned);
    touch();
  });

  $('profile').addEventListener('input', (event) => {
    if (!PROFILE_FIELDS.includes(event.target.name)) return;
    draft.profile[event.target.name] = event.target.value;
    renderProfile();
    touch();
  });
  $('profile').addEventListener('submit', (event) => event.preventDefault());

  $('avatar-file').addEventListener('change', async (event) => {
    const [blob] = await shrinkAll(event.target.files, 320, 320);
    event.target.value = '';
    if (!blob) return;
    draft.avatar = blob;
    renderProfile();
    touch();
  });
  $('avatar-clear').addEventListener('click', () => { draft.avatar = null; renderProfile(); touch(); });

  $('hl-file').addEventListener('change', async (event) => {
    const blobs = await shrinkAll(event.target.files, 320, 320);
    event.target.value = '';
    if (!blobs.length) return;
    draft.highlights.push(...blobs.map((blob) => ({ id: uid(), label: '', blob })));
    renderHighlights();
    touch();
  });

  $('draft').addEventListener('change', async (event) => {
    const next = await dbGet(event.target.value);
    if (next) await openDraft(next); else renderDraftMenu();
  });
  $('draft-new').addEventListener('click', async () => {
    const name = prompt('Name of the new draft', freeName('New draft'));
    if (name && name.trim()) await openDraft(newDraft(name.trim().slice(0, 60)));
  });
  $('draft-rename').addEventListener('click', () => {
    const name = prompt('Name of this draft', draft.name);
    if (!name || !name.trim()) return;
    draft.name = name.trim().slice(0, 60);
    drafts.find((d) => d.id === draft.id).name = draft.name;
    renderDraftMenu();
    touch();
  });
  $('draft-delete').addEventListener('click', async () => {
    if (!confirm('Delete the draft "' + draft.name + '" from this browser? This cannot be undone.')) return;
    clearTimeout(saveTimer);
    saveTimer = 0;
    await dbDelete(draft.id);
    drafts = drafts.filter((d) => d.id !== draft.id);
    const next = drafts.length ? await dbGet(drafts[0].id) : null;
    if (next) await openDraft(next); else await openDraft(newDraft('My grid'), false);
  });
  $('draft-export').addEventListener('click', () => exportDraft().catch(() => showError('The draft could not be written to a file.')));
  $('draft-import').addEventListener('change', async (event) => {
    const [file] = event.target.files;
    event.target.value = '';
    if (file) await importDraft(file);
  });

  // Do not lose the last half second of changes when the tab is closed or put in the background.
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && saveTimer) saveNow(); });
}

async function start() {
  try { db = await openDb(); } catch { db = null; }
  let all = [];
  try { all = await dbAll(); } catch { db = null; }
  all.sort((a, b) => b.updated - a.updated);
  drafts = all.map((d) => ({ id: d.id, name: d.name }));
  let current = null;
  try { current = localStorage.getItem(CURRENT_KEY); } catch { /* storage blocked */ }
  wire();
  const last = all.find((d) => d.id === current) || all[0];
  if (last) await openDraft(last); else await openDraft(newDraft('My grid'), false);
  if (!db) $('saved').textContent = 'Not saved: this browser blocks storage. Use Save to file.';
}

start();
