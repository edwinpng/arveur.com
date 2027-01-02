// Deflicker worker: everything heavy happens here so the page stays responsive.
//   open     read the file's tracks
//   analyse  pass 1: decode every frame, shrink it to the measuring grid, find the flicker frequency
//   plan     apply settings that need no new decode (frequency, harmonics, window, smoothing)
//   preview  a short run of frames, before and after, as bitmaps for the page
//   export   pass 2: decode again, apply the gain maps, encode to MP4, copy the audio packets
// The video is read from the File the page hands over and never leaves this browser.

import {
  ALL_FORMATS, BlobSource, BufferTarget, EncodedAudioPacketSource, EncodedPacketSink, Input,
  Mp4OutputFormat, Output, VideoSample, VideoSampleSink, VideoSampleSource, getFirstEncodableVideoCodec,
} from '/vendor/mediabunny/mediabunny.min.mjs';
import * as core from './core.js';
import { GLPipeline } from './gl.js';

class Cancelled extends Error {}
// Errors whose message is written for the person using the page, not for a developer.
class UserError extends Error {}

let file = null;
let input = null;
let track = null;
let audioTrack = null;
let info = null;
let glp = null;
let uploadViaBitmap = false;
let analysis = null; // { frames, ts, dur, W, H, gw, gh, gridReduced, auto, plan }
const scratch = {};

// --- messages -------------------------------------------------------------------------------
const handlers = { open, analyse, plan: replan, preview, export: exportVideo, frame: debugFrame };
const jobs = new Set();
let chain = Promise.resolve();

self.onmessage = (event) => {
  const { id, type, args } = event.data;
  if (type === 'cancel') {
    for (const job of jobs) job.cancelled = true;
    return;
  }
  // One job at a time, in order. A new request overtakes whatever is still running or queued.
  for (const job of jobs) if (job.type !== 'open') job.cancelled = true;
  const job = { cancelled: false, type };
  jobs.add(job);
  chain = chain.then(async () => {
    try {
      if (job.cancelled) throw new Cancelled();
      const { result, transfer } = await handlers[type](args, job);
      self.postMessage({ id, result }, transfer || []);
    } catch (error) {
      if (!(error instanceof Cancelled || error instanceof UserError)) console.error(error);
      self.postMessage({
        id,
        error: {
          cancelled: error instanceof Cancelled || job.cancelled,
          message: error instanceof UserError ? error.message : 'Something went wrong: ' + (error && error.message || error),
        },
      });
    } finally {
      jobs.delete(job);
    }
  });
};

function progress(job, phase, done, total, force) {
  const now = performance.now();
  if (!force && job.lastProgress && now - job.lastProgress < 100) return;
  job.lastProgress = now;
  self.postMessage({ event: 'progress', phase, done, total });
}

function check(job) {
  if (job.cancelled) throw new Cancelled();
}

// --- open -----------------------------------------------------------------------------------
async function open({ file: newFile }) {
  if (input) input.dispose();
  analysis = null;
  file = newFile;
  input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    track = await input.getPrimaryVideoTrack();
  } catch (error) {
    throw new UserError('This file could not be read as a video. MP4, MOV, WebM and MKV files work.');
  }
  if (!track) throw new UserError('There is no video track in this file.');
  audioTrack = await input.getPrimaryAudioTrack().catch(() => null);

  const [stats, duration, first, codecString, canDecode, hdr, rotation] = await Promise.all([
    track.computePacketStats(), track.computeDuration(), track.getFirstTimestamp(),
    track.getCodecParameterString(), track.canDecode(), track.hasHighDynamicRange().catch(() => false),
    track.getRotation(),
  ]);
  info = {
    name: file.name,
    size: file.size,
    codec: track.codec,
    codecString,
    canDecode,
    hdr,
    rotation,
    width: await track.getCodedWidth(),
    height: await track.getCodedHeight(),
    displayWidth: await track.getDisplayWidth(),
    displayHeight: await track.getDisplayHeight(),
    duration: duration - first,
    frames: stats.packetCount,
    fps: stats.averagePacketRate,
    bitrate: stats.averageBitrate,
    audio: audioTrack ? {
      codec: audioTrack.codec,
      channels: await audioTrack.getNumberOfChannels(),
      sampleRate: await audioTrack.getSampleRate(),
    } : null,
  };
  return { result: info };
}

// --- shared decoding ------------------------------------------------------------------------
function ensureGL() {
  if (!glp) glp = new GLPipeline(new OffscreenCanvas(16, 16));
  return glp;
}

// Put a decoded sample into the source texture. Browsers that cannot hand a VideoFrame to WebGL
// directly go through an ImageBitmap.
async function upload(sample) {
  const frame = sample.toVideoFrame();
  try {
    glp.setSize(frame.displayWidth, frame.displayHeight);
    if (!uploadViaBitmap && glp.upload(frame)) return;
    uploadViaBitmap = true;
    const bitmap = await createImageBitmap(frame);
    try {
      if (!glp.upload(bitmap)) throw new UserError('This browser cannot pass video frames to WebGL.');
    } finally {
      bitmap.close();
    }
  } finally {
    frame.close();
  }
}

// Index of the analysed frame that a decoded sample belongs to. Both passes decode the same
// packets, so this is normally just the running count; the timestamp check guards against drift.
function frameIndex(timestamp, guess) {
  const { ts } = analysis;
  if (guess < ts.length && Math.abs(ts[guess] - timestamp) < 1e-4) return guess;
  let best = 0;
  for (let i = 1; i < ts.length; i++) if (Math.abs(ts[i] - timestamp) < Math.abs(ts[best] - timestamp)) best = i;
  return best;
}

// --- pass 1 ---------------------------------------------------------------------------------
async function analyse(settings, job) {
  if (!info.canDecode) throw new UserError('This browser cannot decode this video.');
  ensureGL();
  analysis = null;
  const frames = [], ts = [], dur = [];
  let grid = null;
  const sink = new VideoSampleSink(track);
  for await (const sample of sink.samples()) {
    try {
      check(job);
      await upload(sample);
      if (!grid) {
        grid = settings.grid
          ? { gw: settings.grid[0], gh: settings.grid[1], reduced: false }
          : core.chooseGrid(glp.W, glp.H, info.frames);
        glp.setGrid(grid.gw, grid.gh);
      }
      frames.push(glp.measure());
      ts.push(sample.timestamp);
      dur.push(sample.duration);
    } finally {
      sample.close();
    }
    progress(job, 'analyse', frames.length, info.frames);
  }
  check(job);
  if (frames.length < core.MIN_FRAMES) {
    throw new UserError(`This clip is too short: it has ${frames.length} frames and the tool needs at least ${core.MIN_FRAMES}.`);
  }
  progress(job, 'analyse', frames.length, frames.length, true);
  analysis = {
    frames, ts, dur, W: glp.W, H: glp.H, gw: grid.gw, gh: grid.gh, gridReduced: grid.reduced,
    auto: core.detectFreq(core.globalMeans(frames)),
  };
  return replan(settings);
}

// Settings that only change the fit. Also measures the clip as it is ("before").
async function replan(settings) {
  if (!analysis) throw new UserError('Analyse the clip first.');
  const { frames, gw, gh, auto } = analysis;
  const manual = settings.mode === 'manual';
  const f0 = manual ? core.fold((2 * settings.mains) / settings.captureFps) : auto.f0;
  const plan = core.makePlan(frames.length, f0, settings);
  analysis.plan = plan;

  const meter = new core.FlickerMeter(f0, gw, gh);
  for (const L of frames) meter.add(L);
  analysis.before = meter.result();
  return {
    result: {
      frames: frames.length, width: analysis.W, height: analysis.H,
      gw, gh, gridReduced: analysis.gridReduced,
      manual, f0, auto, harmonics: plan.freqs, window: plan.Wn,
      guess: core.guessCapture(f0),
      before: analysis.before,
    },
  };
}

// --- preview --------------------------------------------------------------------------------
async function decodeRange(start, count, job, each) {
  const { ts, dur } = analysis;
  const a = Math.max(0, Math.min(start, ts.length - count));
  const b = Math.min(ts.length, a + count) - 1;
  const sink = new VideoSampleSink(track);
  let guess = a;
  for await (const sample of sink.samples(ts[a], ts[b] + Math.max(dur[b], 1e-3) / 2)) {
    try {
      check(job);
      const i = frameIndex(sample.timestamp, guess);
      if (i < a || i > b) continue;
      guess = i + 1;
      await upload(sample);
      await each(i);
    } finally {
      sample.close();
    }
  }
  return a;
}

async function snapshot(width, height) {
  try {
    return await createImageBitmap(glp.canvas, { resizeWidth: width, resizeHeight: height, resizeQuality: 'medium' });
  } catch (error) {
    return createImageBitmap(glp.canvas); // no resize support: the page scales when drawing
  }
}

async function preview({ start, count, maxSide }, job) {
  if (!analysis || !analysis.plan) throw new UserError('Analyse the clip first.');
  const { frames, plan, gw, gh, W, H, dur } = analysis;
  const scale = Math.min(1, maxSide / Math.max(W, H));
  const w = Math.max(1, Math.round(W * scale)), h = Math.max(1, Math.round(H * scale));
  const out = [];
  try {
    const first = await decodeRange(start, count, job, async (i) => {
      glp.render(null);
      const before = await snapshot(w, h);
      out.push({ before, after: null, duration: dur[i] });
      glp.render(core.gainMap(frames, plan, i, gw, gh, scratch));
      out[out.length - 1].after = await snapshot(w, h);
    });
    const done = out.filter((f) => f.after);
    return { result: { start: first, frames: done }, transfer: done.flatMap((f) => [f.before, f.after]) };
  } catch (error) {
    for (const f of out) { f.before.close(); if (f.after) f.after.close(); }
    throw error;
  }
}

// Raw pixels of one corrected frame, for the automated comparison with the Python reference.
async function debugFrame({ index }, job) {
  const { frames, plan, gw, gh, W, H } = analysis;
  let pixels = null;
  await decodeRange(index, 1, job, async (i) => {
    glp.render(core.gainMap(frames, plan, i, gw, gh, scratch));
    pixels = glp.readOutput();
  });
  return { result: { width: W, height: H, pixels }, transfer: [pixels.buffer] };
}

// --- pass 2 ---------------------------------------------------------------------------------
function autoBitrate() {
  const floor = 12e6 * (analysis.W * analysis.H) / (1920 * 1080);
  return Math.round(Math.min(200e6, Math.max(1.5 * (info.bitrate || 0), floor)));
}

async function exportVideo(settings, job) {
  if (!analysis || !analysis.plan) throw new UserError('Analyse the clip first.');
  const { frames, plan, gw, gh, W, H, ts } = analysis;
  const notes = [];
  const format = new Mp4OutputFormat({ fastStart: 'in-memory' });
  const output = new Output({ format, target: new BufferTarget() });

  const bitrate = settings.bitrate ? Math.round(settings.bitrate) : autoBitrate();
  const candidates = ['avc', 'hevc', 'vp9', 'av1'].filter((c) => format.getSupportedVideoCodecs().includes(c));
  const codec = await getFirstEncodableVideoCodec(candidates, { width: W, height: H, bitrate });
  if (!codec) throw new UserError(`This browser has no video encoder for ${W}×${H}. Try a current version of Chrome or Edge.`);
  if (codec !== 'avc') notes.push({ key: 'codec', codec });
  const videoSource = new VideoSampleSource({ codec, bitrate, keyFrameInterval: 2 });
  output.addVideoTrack(videoSource, { rotation: info.rotation });

  // Audio is copied packet by packet, never re-encoded.
  let audioSource = null;
  if (audioTrack) {
    if (audioTrack.codec && format.getSupportedAudioCodecs().includes(audioTrack.codec)) {
      audioSource = new EncodedAudioPacketSource(audioTrack.codec);
      output.addAudioTrack(audioSource, { languageCode: await audioTrack.getLanguageCode().catch(() => undefined) });
      notes.push({ key: 'audio-kept' });
    } else {
      notes.push({ key: 'audio-dropped', codec: audioTrack.codec });
    }
  }
  try {
    const tags = await input.getMetadataTags();
    if (tags && Object.keys(tags).length) output.setMetadataTags(tags);
  } catch (error) { /* tags are a nicety */ }

  // The output starts at zero; both tracks move by the same amount, so they stay in sync.
  const audioFirst = audioSource ? await audioTrack.getFirstTimestamp() : Infinity;
  const t0 = Math.max(0, Math.min(ts[0], audioFirst));

  const meter = new core.FlickerMeter(plan.f0, gw, gh);
  let failed = false;
  const guard = (task) => task.catch((error) => { failed = true; throw error; });

  const videoTask = async () => {
    const sink = new VideoSampleSink(track);
    let done = 0;
    for await (const sample of sink.samples()) {
      try {
        check(job);
        if (failed) return;
        const i = frameIndex(sample.timestamp, done);
        await upload(sample);
        glp.render(core.gainMap(frames, plan, i, gw, gh, scratch));
        meter.add(glp.measure(true));
        const timestamp = Math.max(0, sample.timestamp - t0);
        const frame = new VideoFrame(glp.canvas, {
          timestamp: Math.round(timestamp * 1e6),
          duration: sample.duration > 0 ? Math.round(sample.duration * 1e6) : undefined,
        });
        const fixed = new VideoSample(frame);
        try {
          fixed.setTimestamp(timestamp);
          if (sample.duration > 0) fixed.setDuration(sample.duration);
          await videoSource.add(fixed);
        } finally {
          fixed.close();
        }
      } finally {
        sample.close();
      }
      progress(job, 'export', ++done, ts.length);
    }
    videoSource.close();
  };

  const audioTask = async () => {
    if (!audioSource) return;
    const decoderConfig = await audioTrack.getDecoderConfig();
    const sink = new EncodedPacketSink(audioTrack);
    let first = true;
    for await (const packet of sink.packets()) {
      check(job);
      if (failed) return;
      // Packets before zero are the encoder's priming; they are kept so the sound starts exactly as it did.
      await audioSource.add(packet.clone({ timestamp: packet.timestamp - t0 }), first ? { decoderConfig } : undefined);
      first = false;
    }
    audioSource.close();
  };

  try {
    await output.start();
    await Promise.all([guard(videoTask()), guard(audioTask())]);
    check(job);
    progress(job, 'export', ts.length, ts.length, true);
    await output.finalize();
  } catch (error) {
    await output.cancel().catch(() => {});
    throw error;
  }

  const buffer = output.target.buffer;
  const base = info.name.replace(/\.[^.]+$/, '') || 'video';
  return {
    result: {
      buffer, name: base + '_deflickered.mp4', mime: 'video/mp4',
      codec, bitrate, notes,
      before: analysis.before, after: meter.result(),
    },
    transfer: [buffer],
  };
}
