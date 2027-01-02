// Page side of the deflicker tool: file choice, settings, progress, the before/after preview and
// the download. All video work happens in worker.js; this file only talks to it.

const $ = (id) => document.getElementById(id);
const el = {
  unsupported: $('unsupported'), pick: $('pick'), drop: $('drop'), file: $('file'),
  clip: $('clip'), clipName: $('clip-name'), clipFacts: $('clip-facts'), clipNote: $('clip-note'),
  work: $('work'), workText: $('work-text'), workBar: $('work-bar'), cancel: $('cancel'),
  error: $('error'), retryRow: $('retry-row'), retry: $('retry'),
  found: $('found'), foundText: $('found-text'), foundNote: $('found-note'),
  preview: $('preview'), stage: $('stage'), play: $('play'), split: $('split'),
  position: $('position'), positionText: $('position-text'),
  settings: $('settings'), fields: $('fields'), manual: $('manual'), captureFps: $('capture-fps'),
  harmonics: $('harmonics'), window: $('window'), gridW: $('grid-w'), gridH: $('grid-h'),
  smooth: $('smooth'), bitrate: $('bitrate'), defaults: $('defaults'), export: $('export'),
  result: $('result'), download: $('download'), resultNotes: $('result-notes'), resultVideo: $('result-video'),
  numbers: $('numbers'), numbersBody: $('numbers-body'), numbersHint: $('numbers-hint'),
};

const PREVIEW_FRAMES = 48;
const CODEC_NAMES = { avc: 'H.264', hevc: 'HEVC (H.265)', vp9: 'VP9', vp8: 'VP8', av1: 'AV1', prores: 'ProRes' };
// Size of the detected whole-frame flicker (log units, so 0.005 is half a percent) below which it
// is more likely ordinary movement: a clean test clip gives about 0.001, flickering ones 0.09 to 0.11.
const WEAK_DETECTION = 0.005;

let worker = null;
let nextId = 1;
const pending = new Map();
let onProgress = null;

let generation = 0;   // goes up with every new file, so answers for an old file are dropped
let info = null;      // what the worker read from the file
let analysis = null;  // result of pass 1 with the current settings
let shots = null;     // preview frames: { start, frames: [{ before, after, duration }] }
let playing = false;
let shotIndex = 0;
let lastTick = 0;
let resultUrl = null;
let replanTimer = 0;
let previewTimer = 0;

// --- worker ---------------------------------------------------------------------------------
function startWorker() {
  worker = new Worker('/tools/deflicker/worker.js', { type: 'module' });
  worker.onmessage = ({ data }) => {
    if (data.event === 'progress') {
      if (onProgress) onProgress(data);
      return;
    }
    const waiting = pending.get(data.id);
    if (!waiting) return;
    pending.delete(data.id);
    if (data.error) waiting.reject(Object.assign(new Error(data.error.message), { cancelled: data.error.cancelled }));
    else waiting.resolve(data.result);
  };
  worker.onerror = () => {
    for (const waiting of pending.values()) waiting.reject(new Error('The tool stopped unexpectedly. Reload the page and try again.'));
    pending.clear();
  };
}

function call(type, args) {
  return new Promise((resolve, reject) => {
    pending.set(nextId, { resolve, reject });
    worker.postMessage({ id: nextId++, type, args });
  });
}

// --- small helpers --------------------------------------------------------------------------
const show = (node, on = true) => { node.hidden = !on; };

function formatBytes(bytes) {
  return bytes >= 1e9 ? (bytes / 1e9).toFixed(2) + ' GB' : (bytes / 1e6).toFixed(bytes >= 1e7 ? 0 : 1) + ' MB';
}

function formatSeconds(seconds) {
  if (seconds < 60) return (seconds < 10 ? seconds.toFixed(1) : Math.round(seconds)) + ' s';
  return Math.floor(seconds / 60) + ' min ' + Math.round(seconds % 60) + ' s';
}

const trim = (value, digits) => String(+value.toFixed(digits));

function showError(message) {
  el.error.textContent = message;
  show(el.error);
}

// --- settings -------------------------------------------------------------------------------
function numberOr(input, fallback, min, max, integer) {
  const value = integer ? Math.round(Number(input.value)) : Number(input.value);
  return input.value.trim() !== '' && Number.isFinite(value) && value >= min && value <= max ? value : fallback;
}

function readSettings() {
  const form = new FormData(el.settings);
  const captureFps = numberOr(el.captureFps, null, 1, 100000);
  const gw = numberOr(el.gridW, null, 8, 512, true), gh = numberOr(el.gridH, null, 8, 512, true);
  const bitrate = numberOr(el.bitrate, null, 1, 200);
  return {
    mode: form.get('mode') === 'manual' && captureFps ? 'manual' : 'auto',
    captureFps,
    mains: Number(form.get('mains')),
    harmonics: numberOr(el.harmonics, 6, 1, 12, true),
    window: numberOr(el.window, 48, 16, 480, true),
    smooth: numberOr(el.smooth, 1.5, 0, 10),
    grid: gw && gh ? [gw, gh] : null,
    bitrate: bitrate ? bitrate * 1e6 : null,
  };
}

function syncManual() {
  const manual = new FormData(el.settings).get('mode') === 'manual';
  el.manual.classList.toggle('off', !manual);
}

// --- one file -------------------------------------------------------------------------------
function clearResult() {
  show(el.result, false);
  el.resultVideo.removeAttribute('src');
  el.resultVideo.load();
  if (resultUrl) URL.revokeObjectURL(resultUrl);
  resultUrl = null;
}

function clearShots() {
  playing = false;
  if (shots) for (const frame of shots.frames) { frame.before.close(); frame.after.close(); }
  shots = null;
}

function resetForNewFile() {
  generation++;
  clearTimeout(replanTimer);
  clearTimeout(previewTimer);
  info = analysis = null;
  clearShots();
  clearResult();
  for (const node of [el.clip, el.clipNote, el.work, el.error, el.retryRow, el.found, el.foundNote, el.preview, el.settings, el.numbers]) show(node, false);
  el.fields.disabled = false;
  el.export.disabled = false;
}

async function openFile(file) {
  resetForNewFile();
  const mine = generation;
  el.drop.classList.add('compact');
  el.clipName.textContent = file.name;
  el.clipFacts.textContent = 'Reading the file…';
  show(el.clip);
  try {
    info = await call('open', { file });
  } catch (error) {
    if (mine !== generation) return;
    el.clipFacts.textContent = formatBytes(file.size);
    showError(error.message);
    return;
  }
  if (mine !== generation) return;

  const facts = [
    `${info.displayWidth} × ${info.displayHeight}`,
    formatSeconds(info.duration),
    `${info.frames} frames`,
    `${trim(info.fps, 2)} fps playback`,
    CODEC_NAMES[info.codec] || info.codec || 'unknown codec',
    formatBytes(info.size),
    info.audio ? 'with sound' : 'no sound',
  ];
  el.clipFacts.textContent = facts.join(' · ');
  if (info.hdr) {
    el.clipNote.textContent = 'HDR clip: the result will be standard dynamic range, so colours can look different.';
    show(el.clipNote);
  }
  if (!info.canDecode) {
    const name = CODEC_NAMES[info.codec] || 'this format';
    showError(`This browser cannot decode ${name}. Try Chrome, Edge or Safari, or export the clip as H.264 first.`);
    return;
  }
  await analyse();
}

function trackProgress(label) {
  const started = performance.now();
  el.workText.textContent = label + '…';
  el.workBar.removeAttribute('value');
  show(el.work);
  onProgress = ({ done, total }) => {
    const fraction = total ? Math.min(1, done / total) : 0;
    el.workBar.value = fraction;
    const elapsed = (performance.now() - started) / 1000;
    const left = done > 0 && fraction < 1 && elapsed > 1 ? ', about ' + formatSeconds(Math.max(1, elapsed * (total - done) / done)) + ' left' : '';
    el.workText.textContent = `${label}: frame ${Math.min(done, total)} of ${total}${left}`;
  };
}

function endProgress() {
  onProgress = null;
  show(el.work, false);
}

async function analyse() {
  const mine = generation;
  clearShots();
  clearResult();
  for (const node of [el.error, el.retryRow, el.found, el.preview, el.settings, el.numbers]) show(node, false);
  trackProgress('Analysing');
  try {
    analysis = await call('analyse', readSettings());
  } catch (error) {
    if (mine !== generation) return;
    endProgress();
    if (error.cancelled) show(el.retryRow); else showError(error.message);
    return;
  }
  if (mine !== generation) return;
  endProgress();
  show(el.settings);
  showAnalysis();
  const count = Math.min(PREVIEW_FRAMES, analysis.frames);
  el.position.max = analysis.frames - count;
  el.position.value = Math.floor((analysis.frames - count) / 2);
  await refreshPreview();
}

// Settings that change the fit but need no new decode.
async function replan() {
  if (!analysis) return;
  const mine = generation;
  clearResult();
  try {
    analysis = await call('plan', readSettings());
  } catch (error) {
    if (mine === generation && !error.cancelled) showError(error.message);
    return;
  }
  if (mine !== generation) return;
  showAnalysis();
  await refreshPreview();
}

function showAnalysis() {
  const { f0, auto, manual, harmonics, guess, gridReduced, gw, gh } = analysis;
  const period = (f) => trim(1 / f, 2);
  const fits = guess.length ? ' That fits ' + guess.map((g) => `${g.fps} fps under ${g.mains} Hz mains`).join(' or ') + '.' : '';
  let text, note = '';
  if (!harmonics.length) {
    text = 'At this frame rate the light pulses in step with the frames, so there is nothing to remove. Check the capture frame rate.';
  } else if (manual) {
    text = `Set by hand: repeats every ${period(f0)} frames.`;
    if (auto.amplitude >= WEAK_DETECTION && Math.abs(auto.f0 - f0) > 0.002) {
      note = `The clip looks more like every ${period(auto.f0)} frames. If it still flickers, try automatic detection.`;
    }
  } else if (auto.amplitude >= WEAK_DETECTION) {
    text = `Found: repeats every ${period(f0)} frames.${fits}`;
  } else {
    text = 'No clear flicker found.';
    note = 'If the clip does flicker, set the frame rate by hand below.';
  }
  if (gridReduced) note += (note ? ' ' : '') + `Long clip: measured on a coarser grid (${gw} × ${gh}) to save memory.`;
  el.foundText.textContent = text;
  el.foundNote.textContent = note;
  show(el.foundNote, !!note);
  show(el.found);
  showNumbers(analysis.before, null);
}

// --- measured flicker -----------------------------------------------------------------------
function showNumbers(before, after) {
  const percent = (v) => v.toFixed(v < 1 ? 2 : 1) + ' %';
  const rows = [];
  if (before.coherent) {
    ['Top quarter', 'Upper middle', 'Lower middle', 'Bottom quarter'].forEach((name, i) => {
      rows.push([name, percent(before.coherent[i]), after && after.coherent ? percent(after.coherent[i]) : '']);
    });
    el.numbersHint.textContent = 'Share of the brightness that pulses with the lights. The last row also picks up some ordinary movement.';
  } else {
    el.numbersHint.textContent = 'Strength of the flicker, averaged over the picture. Ordinary movement counts too, so it never reaches zero.';
  }
  rows.push(['Whole frame, per cell', percent(before.harmonicMean), after ? percent(after.harmonicMean) : '']);
  el.numbersBody.replaceChildren(...rows.map((cells, r) => {
    const tr = document.createElement('tr');
    if (r === rows.length - 1 && rows.length > 1) tr.className = 'total';
    cells.forEach((text, c) => {
      const cell = document.createElement(c === 0 ? 'th' : 'td');
      if (c === 0) cell.scope = 'row';
      cell.textContent = text || (after ? '–' : '');
      tr.append(cell);
    });
    return tr;
  }));
  show(el.numbers);
}

// --- preview --------------------------------------------------------------------------------
async function refreshPreview() {
  if (!analysis || !analysis.harmonics.length) {
    clearShots();
    show(el.preview, false);
    return;
  }
  const mine = generation;
  const count = Math.min(PREVIEW_FRAMES, analysis.frames);
  const maxSide = Math.min(960, Math.round(Math.max(360, Math.min(window.innerWidth, 736)) * Math.min(2, window.devicePixelRatio || 1)));
  let fresh;
  try {
    fresh = await call('preview', { start: Number(el.position.value), count, maxSide });
  } catch (error) {
    if (mine === generation && !error.cancelled) showError(error.message);
    return;
  }
  if (mine !== generation || !fresh.frames.length) {
    for (const frame of fresh.frames) { frame.before.close(); frame.after.close(); }
    return;
  }
  const wasPlaying = shots ? playing : !matchMedia('(prefers-reduced-motion: reduce)').matches;
  clearShots();
  shots = fresh;
  shotIndex = 0;

  const first = shots.frames[0].before;
  const turned = info.rotation % 180 !== 0;
  el.stage.width = turned ? first.height : first.width;
  el.stage.height = turned ? first.width : first.height;
  const seconds = analysis.frames > 1 ? (shots.start / analysis.frames) * info.duration : 0;
  el.positionText.textContent = `from ${formatSeconds(seconds)}, ${shots.frames.length} frames`;
  show(el.preview);
  setPlaying(wasPlaying);
  draw();
}

function draw() {
  if (!shots) return;
  const ctx = el.stage.getContext('2d');
  const { width, height } = el.stage;
  const frame = shots.frames[shotIndex];
  const x = Math.round((Number(el.split.value) / 100) * width);
  const paint = (bitmap, left, right) => {
    ctx.save();
    ctx.beginPath();
    ctx.rect(left, 0, right - left, height);
    ctx.clip();
    ctx.translate(width / 2, height / 2);
    ctx.rotate((info.rotation * Math.PI) / 180);
    const turned = info.rotation % 180 !== 0;
    const w = turned ? height : width, h = turned ? width : height;
    ctx.drawImage(bitmap, -w / 2, -h / 2, w, h);
    ctx.restore();
  };
  paint(frame.before, 0, x);
  paint(frame.after, x, width);
  ctx.fillStyle = '#a6e22e';
  ctx.fillRect(x - 1, 0, 2, height);
}

function tick(now) {
  if (!playing || !shots) return;
  const hold = Math.max(1 / 120, shots.frames[shotIndex].duration || 1 / 30) * 1000;
  if (now - lastTick >= hold) {
    lastTick = now - lastTick > 4 * hold ? now : lastTick + hold;
    shotIndex = (shotIndex + 1) % shots.frames.length;
    draw();
  }
  requestAnimationFrame(tick);
}

function setPlaying(on) {
  playing = on && !!shots;
  el.play.textContent = playing ? 'Pause' : 'Play';
  if (playing) {
    lastTick = performance.now();
    requestAnimationFrame(tick);
  }
}

function dragSplit(event) {
  const box = el.stage.getBoundingClientRect();
  el.split.value = Math.max(0, Math.min(100, ((event.clientX - box.left) / box.width) * 100));
  draw();
}

// --- export ---------------------------------------------------------------------------------
async function runExport() {
  if (!analysis || !analysis.harmonics.length) return;
  const mine = generation;
  clearResult();
  show(el.error, false);
  el.fields.disabled = true;
  el.export.disabled = true;
  el.position.disabled = true;
  trackProgress('Deflickering');
  let lock = null;
  try {
    lock = await navigator.wakeLock.request('screen'); // keep a phone from sleeping mid-way
  } catch (error) { /* not supported or not allowed: fine */ }
  let done;
  try {
    done = await call('export', readSettings());
  } catch (error) {
    if (mine === generation && !error.cancelled) showError(error.message);
    return;
  } finally {
    if (lock) lock.release().catch(() => {});
    if (mine === generation) {
      endProgress();
      el.fields.disabled = false;
      el.export.disabled = false;
      el.position.disabled = false;
    }
  }
  if (mine !== generation) return;

  const blob = new Blob([done.buffer], { type: done.mime });
  resultUrl = URL.createObjectURL(blob);
  el.download.href = resultUrl;
  el.download.download = done.name;
  el.download.textContent = `Download ${done.name} (${formatBytes(blob.size)})`;
  el.resultVideo.src = resultUrl;
  const notes = done.notes.map((note) => {
    if (note.key === 'audio-kept') return 'The sound was copied unchanged.';
    if (note.key === 'audio-dropped') return `The sound could not be copied into an MP4 (${note.codec || 'unknown format'}), so the result is silent.`;
    if (note.key === 'codec') return `This browser cannot encode H.264 at this size, so the video is ${CODEC_NAMES[note.codec] || note.codec}. Some players may not open it.`;
    return '';
  }).filter(Boolean);
  el.resultNotes.replaceChildren(...notes.map((text) => Object.assign(document.createElement('li'), { textContent: text })));
  show(el.result);
  showNumbers(done.before, done.after);
  el.result.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

// --- wiring ---------------------------------------------------------------------------------
function init() {
  const canvas = document.createElement('canvas');
  const supported = 'VideoDecoder' in window && 'VideoEncoder' in window && 'OffscreenCanvas' in window
    && !!canvas.getContext('webgl2');
  if (!supported) {
    show(el.unsupported);
    show(el.pick, false);
    return;
  }
  startWorker();

  el.file.addEventListener('change', () => {
    if (el.file.files[0]) openFile(el.file.files[0]);
    el.file.value = '';
  });
  // Dropping anywhere on the page works; the box only shows where to aim.
  let depth = 0;
  document.addEventListener('dragenter', (event) => { event.preventDefault(); depth++; el.drop.classList.add('over'); });
  document.addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; el.drop.classList.remove('over'); } });
  document.addEventListener('dragover', (event) => event.preventDefault());
  document.addEventListener('drop', (event) => {
    event.preventDefault();
    depth = 0;
    el.drop.classList.remove('over');
    const file = event.dataTransfer && event.dataTransfer.files[0];
    if (file) openFile(file);
  });

  el.cancel.addEventListener('click', () => worker.postMessage({ type: 'cancel' }));
  el.retry.addEventListener('click', analyse);

  el.settings.addEventListener('submit', (event) => { event.preventDefault(); runExport(); });
  el.settings.addEventListener('input', (event) => {
    syncManual();
    if (!analysis || event.target === el.bitrate) return;
    clearTimeout(replanTimer);
    const needsDecode = event.target === el.gridW || event.target === el.gridH;
    if (needsDecode && !!el.gridW.value.trim() !== !!el.gridH.value.trim()) return; // wait for both numbers
    replanTimer = setTimeout(needsDecode ? analyse : replan, needsDecode ? 900 : 350);
  });
  el.defaults.addEventListener('click', () => {
    const hadGrid = !!readSettings().grid;
    for (const input of [el.harmonics, el.window, el.gridW, el.gridH, el.smooth, el.bitrate]) input.value = input.defaultValue;
    if (analysis) (hadGrid ? analyse : replan)();
  });
  syncManual();

  el.play.addEventListener('click', () => setPlaying(!playing));
  el.split.addEventListener('input', draw);
  el.stage.addEventListener('pointerdown', (event) => {
    el.stage.setPointerCapture(event.pointerId);
    dragSplit(event);
  });
  el.stage.addEventListener('pointermove', (event) => {
    if (el.stage.hasPointerCapture(event.pointerId)) dragSplit(event);
  });
  el.position.addEventListener('input', () => {
    clearTimeout(previewTimer);
    previewTimer = setTimeout(refreshPreview, 250);
  });
}

init();
