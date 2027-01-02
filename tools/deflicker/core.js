// Deflicker maths: a port of scripts/deflicker.py, which stays the source of truth.
// No DOM and no imports, so the same file runs in the page's worker and in Node (tests/deflicker/).
//
// Data layout used throughout: one Float32Array per frame holding ln(value + OFFSET) for every grid
// cell, row by row, three channels per cell (length gw * gh * 3).

export const OFFSET = 4.0; // log offset: keeps near-black pixels from exploding
export const MIN_FRAMES = 16;

export function fold(f) {
  f = ((f % 1) + 1) % 1;
  return f > 0.5 ? 1 - f : f;
}

// Harmonics k * f0 folded into [0, 0.5], de-duplicated, near-DC dropped.
export function freqList(f0, K, minF = 0.03) {
  const out = [];
  for (let k = 1; k <= K; k++) {
    const fk = fold(k * f0);
    if (fk < minF || out.some((g) => Math.abs(fk - g) < 1e-3)) continue;
    out.push(fk);
  }
  return out;
}

// One row of the fit basis at frame offset tau: quadratic trend, then cos/sin per frequency.
function basisRow(tau, freqs) {
  const u = tau / 24; // scaled trend terms: same fit, better conditioning
  const row = [1, u, u * u];
  for (const f of freqs) {
    row.push(Math.cos(2 * Math.PI * f * tau));
    if (Math.abs(f - 0.5) > 1e-6) row.push(Math.sin(2 * Math.PI * f * tau)); // sin vanishes at Nyquist
  }
  return row;
}

// Row vector w such that flicker(at offset 0) = w . samples(at offsets).
// Same as numpy's b0[3:] @ pinv(B)[3:]; the pseudo-inverse comes from a one-sided Jacobi SVD, which
// is short, accurate and copes with rank-deficient bases the way numpy does.
export function flickerWeights(offsets, freqs) {
  const m = offsets.length;
  const rows = [];
  for (let t = 0; t < m; t++) rows.push(basisRow(offsets[t], freqs));
  const nc = rows[0].length;

  // U starts as the columns of B; V accumulates the rotations.
  const U = [];
  const V = [];
  for (let c = 0; c < nc; c++) {
    const col = new Float64Array(m);
    for (let t = 0; t < m; t++) col[t] = rows[t][c];
    U.push(col);
    const v = new Float64Array(nc);
    v[c] = 1;
    V.push(v); // V[c] is column c
  }
  for (let sweep = 0; sweep < 60; sweep++) {
    let rotated = false;
    for (let p = 0; p < nc - 1; p++) {
      for (let q = p + 1; q < nc; q++) {
        const up = U[p], uq = U[q];
        let alpha = 0, beta = 0, gamma = 0;
        for (let t = 0; t < m; t++) {
          alpha += up[t] * up[t];
          beta += uq[t] * uq[t];
          gamma += up[t] * uq[t];
        }
        if (Math.abs(gamma) <= 1e-15 * Math.sqrt(alpha * beta) || gamma === 0) continue;
        rotated = true;
        const zeta = (beta - alpha) / (2 * gamma);
        const tan = Math.sign(zeta || 1) / (Math.abs(zeta) + Math.sqrt(1 + zeta * zeta));
        const cos = 1 / Math.sqrt(1 + tan * tan);
        const sin = cos * tan;
        for (let t = 0; t < m; t++) {
          const a = up[t], b = uq[t];
          up[t] = cos * a - sin * b;
          uq[t] = sin * a + cos * b;
        }
        const vp = V[p], vq = V[q];
        for (let r = 0; r < nc; r++) {
          const a = vp[r], b = vq[r];
          vp[r] = cos * a - sin * b;
          vq[r] = sin * a + cos * b;
        }
      }
    }
    if (!rotated) break;
  }

  const sigma2 = U.map((col) => col.reduce((acc, x) => acc + x * x, 0));
  const cutoff = Math.max(...sigma2) * 1e-30; // (1e-15 * largest singular value)^2, numpy's rcond
  const b0 = basisRow(0, freqs);
  const w = new Float64Array(m);
  for (let j = 0; j < nc; j++) {
    if (!(sigma2[j] > cutoff)) continue;
    let coef = 0;
    for (let r = 3; r < nc; r++) coef += b0[r] * V[j][r]; // only the flicker part
    coef /= sigma2[j];
    const col = U[j];
    for (let t = 0; t < m; t++) w[t] += coef * col[t];
  }
  return w;
}

// Global brightness series: mean of every cell and channel, per frame.
export function globalMeans(frames) {
  const g = new Float64Array(frames.length);
  for (let i = 0; i < frames.length; i++) {
    const L = frames[i];
    let sum = 0;
    for (let k = 0; k < L.length; k++) sum += L[k];
    g[i] = sum / L.length;
  }
  return g;
}

// Strongest periodic peak in the global brightness, in cycles per frame.
// `strength` is the peak height over the median of the scan: a clip without flicker gives a low
// value, which the page uses to warn that the detection may only have found scene motion.
export function detectFreq(g) {
  const n = g.length;
  let d = new Float64Array(n);
  for (let i = 0; i < n; i++) { // 25-frame moving average, zero-padded like np.convolve(..., "same")
    let sum = 0;
    for (let k = Math.max(0, i - 12); k <= Math.min(n - 1, i + 12); k++) sum += g[k];
    d[i] = g[i] - sum / 25;
  }
  if (n > 60) d = d.subarray(12, n - 12);
  const len = d.length;
  const STEPS = 4701;
  const amps = new Float64Array(STEPS);
  let best = 0;
  for (let s = 0; s < STEPS; s++) {
    const f = 0.03 + (0.47 * s) / (STEPS - 1);
    const w = 2 * Math.PI * f;
    let re = 0, im = 0;
    for (let t = 0; t < len; t++) {
      re += d[t] * Math.cos(w * t);
      im -= d[t] * Math.sin(w * t);
    }
    amps[s] = Math.hypot(re, im);
    if (amps[s] > amps[best]) best = s;
  }
  const sorted = Float64Array.from(amps).sort();
  const median = sorted[STEPS >> 1] || 1e-12;
  return {
    f0: 0.03 + (0.47 * best) / (STEPS - 1),
    strength: amps[best] / median,
    amplitude: (2 * amps[best]) / len, // rough size of the global flicker, in log units
  };
}

// Everything pass 2 needs to turn the stored grids into a gain map per frame.
export function makePlan(n, f0, opts = {}) {
  const harmonics = opts.harmonics ?? 6;
  const windowFrames = opts.window ?? 48;
  const freqs = freqList(f0, harmonics);
  const Wn = Math.min(windowFrames, n);
  const half = Wn >> 1;
  const mid = new Float64Array(Wn);
  for (let j = 0; j < Wn; j++) mid[j] = j - half;
  return {
    n, f0, freqs, Wn, half,
    smooth: opts.smooth ?? 1.5,
    wMid: freqs.length ? flickerWeights(mid, freqs) : new Float64Array(Wn), // shared by interior frames
    edge: new Map(),
  };
}

function weightsFor(plan, i) {
  const { n, Wn, half } = plan;
  const s = Math.max(0, Math.min(i - half, n - Wn));
  if (s === i - half) return { s, w: plan.wMid };
  let w = plan.edge.get(i);
  if (!w) {
    const offsets = new Float64Array(Wn);
    for (let j = 0; j < Wn; j++) offsets[j] = s + j - i;
    w = plan.freqs.length ? flickerWeights(offsets, plan.freqs) : new Float64Array(Wn);
    plan.edge.set(i, w);
  }
  return { s, w };
}

// Fitted flicker (log units) of frame i for every cell and channel: corr = sum_j w[j] * L[s + j].
export function correctionField(frames, plan, i, out) {
  const { s, w } = weightsFor(plan, i);
  out.fill(0);
  const len = out.length;
  for (let j = 0; j < plan.Wn; j++) {
    const wj = w[j];
    if (wj === 0) continue;
    const L = frames[s + j];
    for (let k = 0; k < len; k++) out[k] += wj * L[k];
  }
  return out;
}

function reflect101(i, n) {
  if (n === 1) return 0;
  while (i < 0 || i >= n) i = i < 0 ? -i : 2 * (n - 1) - i;
  return i;
}

// cv2.GaussianBlur(src, (0, 0), sigma) for float images: kernel size round(8 * sigma + 1) | 1,
// reflect-101 border. `src` is gh x gw x 3 and is blurred in place; `tmp` is scratch of the same size.
export function gaussianBlur(src, gw, gh, sigma, tmp) {
  if (!(sigma > 0)) return src;
  const radius = ((Math.round(sigma * 8 + 1) | 1) - 1) >> 1;
  const kernel = new Float64Array(2 * radius + 1);
  let sum = 0;
  for (let k = -radius; k <= radius; k++) sum += (kernel[k + radius] = Math.exp((-k * k) / (2 * sigma * sigma)));
  for (let k = 0; k < kernel.length; k++) kernel[k] /= sum;

  const xi = new Int32Array(gw * kernel.length);
  for (let x = 0; x < gw; x++) for (let k = -radius; k <= radius; k++) xi[x * kernel.length + k + radius] = reflect101(x + k, gw) * 3;
  const yi = new Int32Array(gh * kernel.length);
  for (let y = 0; y < gh; y++) for (let k = -radius; k <= radius; k++) yi[y * kernel.length + k + radius] = reflect101(y + k, gh) * gw * 3;

  for (let y = 0; y < gh; y++) { // horizontal: src -> tmp
    const row = y * gw * 3;
    for (let x = 0; x < gw; x++) {
      let r = 0, g = 0, b = 0;
      for (let k = 0; k < kernel.length; k++) {
        const o = row + xi[x * kernel.length + k], kv = kernel[k];
        r += kv * src[o]; g += kv * src[o + 1]; b += kv * src[o + 2];
      }
      const o = row + x * 3;
      tmp[o] = r; tmp[o + 1] = g; tmp[o + 2] = b;
    }
  }
  for (let y = 0; y < gh; y++) { // vertical: tmp -> src
    for (let x = 0; x < gw; x++) {
      let r = 0, g = 0, b = 0;
      for (let k = 0; k < kernel.length; k++) {
        const o = yi[y * kernel.length + k] + x * 3, kv = kernel[k];
        r += kv * tmp[o]; g += kv * tmp[o + 1]; b += kv * tmp[o + 2];
      }
      const o = (y * gw + x) * 3;
      src[o] = r; src[o + 1] = g; src[o + 2] = b;
    }
  }
  return src;
}

// Gain map of frame i: exp(-blurred correction), gh x gw x 3, ready to upload as a float texture.
export function gainMap(frames, plan, i, gw, gh, scratch) {
  const len = gw * gh * 3;
  const s = scratch;
  if (!s.corr || s.corr.length !== len) {
    s.corr = new Float64Array(len);
    s.tmp = new Float64Array(len);
    s.gain = new Float32Array(len);
  }
  correctionField(frames, plan, i, s.corr);
  gaussianBlur(s.corr, gw, gh, plan.smooth, s.tmp);
  for (let k = 0; k < len; k++) s.gain[k] = Math.exp(-s.corr[k]);
  return s.gain;
}

// cv2.resize(..., INTER_CUBIC) weights for a fractional position (A = -0.75).
// The fragment shader in gl.js repeats this; the Node test checks this version against OpenCV.
export function cubicWeights(x) {
  const A = -0.75;
  const c0 = ((A * (x + 1) - 5 * A) * (x + 1) + 8 * A) * (x + 1) - 4 * A;
  const c1 = ((A + 2) * x - (A + 3)) * x * x + 1;
  const c2 = ((A + 2) * (1 - x) - (A + 3)) * (1 - x) * (1 - x) + 1;
  return [c0, c1, c2, 1 - c0 - c1 - c2];
}

// CPU version of the shader's upscale, used by the tests only.
export function resizeCubic(src, gw, gh, W, H) {
  const out = new Float32Array(W * H * 3);
  const clamp = (v, hi) => (v < 0 ? 0 : v > hi ? hi : v);
  for (let y = 0; y < H; y++) {
    const fy = ((y + 0.5) * gh) / H - 0.5, sy = Math.floor(fy), wy = cubicWeights(fy - sy);
    for (let x = 0; x < W; x++) {
      const fx = ((x + 0.5) * gw) / W - 0.5, sx = Math.floor(fx), wx = cubicWeights(fx - sx);
      for (let c = 0; c < 3; c++) {
        let v = 0;
        for (let j = 0; j < 4; j++) {
          const row = clamp(sy - 1 + j, gh - 1) * gw;
          for (let i = 0; i < 4; i++) v += wy[j] * wx[i] * src[(row + clamp(sx - 1 + i, gw - 1)) * 3 + c];
        }
        out[(y * W + x) * 3 + c] = v;
      }
    }
  }
  return out;
}

// Flicker metrics in %, the numbers `deflicker.py --measure` prints. Frames are added one at a
// time so the corrected video can be measured while it is being written, without keeping it.
//   harmonic: amplitude at the flicker harmonics, mean over all cells / per quarter of the height
//   coherent: the part of each quarter's brightness that repeats in step with the flicker
//             (the thing being removed); null when the flicker has no short exact repeat.
export class FlickerMeter {
  constructor(f0, gw, gh) {
    this.f0 = f0; this.gw = gw; this.gh = gh;
    this.freqs = freqList(f0, 6);
    this.len = gw * gh * 3;
    this.sum = new Float64Array(this.len);
    this.re = this.freqs.map(() => new Float64Array(this.len));
    this.im = this.freqs.map(() => new Float64Array(this.len));
    this.cre = new Float64Array(this.freqs.length); // sums of the carriers, to remove the mean later
    this.cim = new Float64Array(this.freqs.length);
    this.quarters = [[], [], [], []];
    this.n = 0;
  }

  add(L) {
    const t = this.n++;
    const { len, sum, gw, gh } = this;
    for (let k = 0; k < len; k++) sum[k] += L[k];
    this.freqs.forEach((f, fi) => {
      const c = Math.cos(2 * Math.PI * f * t), s = -Math.sin(2 * Math.PI * f * t);
      const re = this.re[fi], im = this.im[fi];
      for (let k = 0; k < len; k++) { re[k] += c * L[k]; im[k] += s * L[k]; }
      this.cre[fi] += c; this.cim[fi] += s;
    });
    const q = gh >> 2, rowLen = gw * 3;
    for (let k4 = 0; k4 < 4; k4++) {
      let acc = 0;
      for (let k = k4 * q * rowLen; k < (k4 + 1) * q * rowLen; k++) acc += L[k];
      this.quarters[k4].push(acc / (q * rowLen));
    }
  }

  result() {
    const { n, len, gw, gh, f0 } = this;
    const amp = new Float64Array(len);
    this.freqs.forEach((f, fi) => {
      const re = this.re[fi], im = this.im[fi];
      for (let k = 0; k < len; k++) {
        const mean = this.sum[k] / n;
        const a = (re[k] - mean * this.cre[fi]) * 2 / n, b = (im[k] - mean * this.cim[fi]) * 2 / n;
        amp[k] += a * a + b * b;
      }
    });
    const q = gh >> 2, rowLen = gw * 3;
    let total = 0;
    const harmonicQuarters = [0, 0, 0, 0];
    for (let k = 0; k < len; k++) {
      const a = Math.sqrt(amp[k]) * 100;
      total += a;
      const k4 = Math.floor(k / (q * rowLen));
      if (k4 < 4) harmonicQuarters[k4] += a / (q * rowLen);
    }

    let period = null;
    for (let p = 2; p <= 60; p++) { // exact repeat length in frames, if any
      if (Math.abs(p * f0 - Math.round(p * f0)) < 0.01) { period = p; break; }
    }
    let coherent = null;
    if (period && n > 3 * period) {
      const lead = (period - 1) >> 1;
      coherent = this.quarters.map((b) => {
        const phaseSum = new Float64Array(period), phaseCount = new Float64Array(period);
        for (let t = period; t < n - period; t++) {
          let ma = 0; // moving average over one period, aligned like np.convolve(..., "same")
          for (let j = t + lead - period + 1; j <= t + lead; j++) if (j >= 0 && j < n) ma += b[j];
          phaseSum[t % period] += b[t] - ma / period;
          phaseCount[t % period]++;
        }
        let mean = 0;
        for (let j = 0; j < period; j++) mean += (phaseSum[j] /= phaseCount[j]) / period;
        let variance = 0;
        for (let j = 0; j < period; j++) variance += (phaseSum[j] - mean) ** 2 / period;
        return Math.sqrt(variance) * 100;
      });
    }
    return { frames: n, f0, period, harmonicMean: total / len, harmonicQuarters, coherent };
  }
}

// Capture settings that would produce flicker at f0, for the "looks like 240 fps under 50 Hz" hint.
export function guessCapture(f0, tolerance = 0.002) {
  const out = [];
  for (const mains of [50, 60]) {
    for (const fps of [100, 120, 200, 240, 400, 480, 960]) {
      if (Math.abs(fold((2 * mains) / fps) - f0) < tolerance && fold((2 * mains) / fps) >= 0.03) out.push({ fps, mains });
    }
  }
  return out;
}

// Default grid: cells of about 20 x 10 px (finer down the frame, where rolling-shutter bands run),
// made coarser if storing every frame at that size would take more than `budget` bytes.
export function chooseGrid(W, H, frames, budget = 1 << 30) {
  let gw = Math.max(8, Math.round(W / 20)), gh = Math.max(8, Math.round(H / 10));
  let reduced = false;
  const bytes = () => frames * gw * gh * 3 * 4;
  if (bytes() > budget) {
    const k = Math.sqrt(budget / bytes());
    gw = Math.max(8, Math.floor(gw * k));
    gh = Math.max(8, Math.floor(gh * k));
    reduced = true;
  }
  return { gw, gh, reduced };
}
