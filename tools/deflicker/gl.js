// WebGL2 half of the deflicker tool: shrinks frames to the measuring grid and applies the gain map.
// Every texture and framebuffer here keeps row 0 as the top of the picture; only the final copy to
// the canvas flips, because a canvas shows its framebuffer bottom row first.

import { OFFSET } from './core.js';

const VERTEX = `#version 300 es
void main() { // one triangle that covers the viewport, no buffers needed
  gl_Position = vec4(float((gl_VertexID << 1) & 2) * 2.0 - 1.0, float(gl_VertexID & 2) * 2.0 - 1.0, 0.0, 1.0);
}`;

// Area average (what OpenCV calls INTER_AREA): each grid cell is the mean of the pixels it covers,
// with partly covered pixels weighted by the covered fraction.
const SHRINK = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
uniform sampler2D uSrc;
uniform ivec2 uSrcSize, uGrid;
out vec4 o;
void main() {
  ivec2 cell = ivec2(gl_FragCoord.xy);
  vec2 scale = vec2(uSrcSize) / vec2(uGrid);
  vec2 p0 = vec2(cell) * scale, p1 = vec2(cell + 1) * scale;
  ivec2 i0 = ivec2(floor(p0)), i1 = min(ivec2(ceil(p1)), uSrcSize);
  vec3 acc = vec3(0.0);
  float total = 0.0;
  for (int y = i0.y; y < i1.y; y++) {
    float wy = min(float(y + 1), p1.y) - max(float(y), p0.y);
    for (int x = i0.x; x < i1.x; x++) {
      float w = wy * (min(float(x + 1), p1.x) - max(float(x), p0.x));
      acc += w * texelFetch(uSrc, ivec2(x, y), 0).rgb;
      total += w;
    }
  }
  o = vec4(acc / total, 1.0);
}`;

// out = (in + OFFSET) * gain - OFFSET, with the gain map upscaled like cv2.resize(INTER_CUBIC):
// same pixel-centre mapping, A = -0.75, edge cells repeated.
const APPLY = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
uniform sampler2D uSrc, uGain;
uniform ivec2 uSrcSize, uGrid;
uniform float uOn;
out vec4 o;
vec4 cubic(float x) {
  const float A = -0.75;
  float c0 = ((A * (x + 1.0) - 5.0 * A) * (x + 1.0) + 8.0 * A) * (x + 1.0) - 4.0 * A;
  float c1 = ((A + 2.0) * x - (A + 3.0)) * x * x + 1.0;
  float c2 = ((A + 2.0) * (1.0 - x) - (A + 3.0)) * (1.0 - x) * (1.0 - x) + 1.0;
  return vec4(c0, c1, c2, 1.0 - c0 - c1 - c2);
}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec3 src = texelFetch(uSrc, p, 0).rgb;
  vec2 f = (vec2(p) + 0.5) * vec2(uGrid) / vec2(uSrcSize) - 0.5;
  vec2 base = floor(f);
  vec4 wx = cubic(f.x - base.x), wy = cubic(f.y - base.y);
  vec3 gain = vec3(0.0);
  for (int j = 0; j < 4; j++) {
    for (int i = 0; i < 4; i++) {
      ivec2 q = clamp(ivec2(base) + ivec2(i - 1, j - 1), ivec2(0), uGrid - 1);
      gain += wx[i] * wy[j] * texelFetch(uGain, q, 0).rgb;
    }
  }
  vec3 corrected = ((src * 255.0 + ${OFFSET.toFixed(1)}) * gain - ${OFFSET.toFixed(1)}) / 255.0;
  o = vec4(clamp(mix(src, corrected, uOn), 0.0, 1.0), 1.0);
}`;

export class GLPipeline {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', {
      alpha: false, antialias: false, depth: false, stencil: false,
      premultipliedAlpha: false, preserveDrawingBuffer: true, powerPreference: 'high-performance',
    });
    if (!gl) throw new Error('WebGL2 is not available in this browser.');
    this.gl = gl;
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.pixelStorei(gl.PACK_ALIGNMENT, 1);
    gl.disable(gl.BLEND);
    gl.disable(gl.DITHER);

    // Grid read-back precision: float when the GPU can render to it, otherwise 8 bit (which is
    // what the Python reference works with anyway).
    if (gl.getExtension('EXT_color_buffer_float')) this.gridFormat = { internal: gl.RGBA32F, type: gl.FLOAT };
    else if (gl.getExtension('EXT_color_buffer_half_float')) this.gridFormat = { internal: gl.RGBA16F, type: gl.FLOAT };
    else this.gridFormat = { internal: gl.RGBA8, type: gl.UNSIGNED_BYTE };

    this.shrink = this.program(SHRINK);
    this.apply = this.program(APPLY);
    this.srcTex = this.texture();
    this.gainTex = this.texture();
    this.outTex = this.texture();
    this.gridTex = this.texture();
    this.outFbo = gl.createFramebuffer();
    this.gridFbo = gl.createFramebuffer();
    this.W = this.H = this.gw = this.gh = 0;
    this.checkedUpload = false;
  }

  program(fragment) {
    const gl = this.gl;
    const prog = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, fragment]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error('Shader: ' + gl.getShaderInfoLog(shader));
      gl.attachShader(prog, shader);
    }
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('Shader link: ' + gl.getProgramInfoLog(prog));
    const uniforms = {};
    for (const name of ['uSrc', 'uGain', 'uSrcSize', 'uGrid', 'uOn']) uniforms[name] = gl.getUniformLocation(prog, name);
    return { prog, uniforms };
  }

  texture() {
    const gl = this.gl;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }

  attach(fbo, tex, internal, w, h) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, internal, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('The GPU refused a render target.');
  }

  // Frame size in pixels. Textures are immutable once sized, so a change means new ones.
  setSize(W, H) {
    if (W === this.W && H === this.H) return;
    const gl = this.gl;
    const max = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    if (W > max || H > max) throw new Error(`This video (${W}×${H}) is larger than the GPU's limit of ${max} px.`);
    this.W = W; this.H = H;
    this.canvas.width = W; this.canvas.height = H;
    gl.deleteTexture(this.outTex);
    this.outTex = this.texture();
    this.attach(this.outFbo, this.outTex, gl.RGBA8, W, H);
  }

  setGrid(gw, gh) {
    if (gw === this.gw && gh === this.gh) return;
    const gl = this.gl;
    this.gw = gw; this.gh = gh;
    gl.deleteTexture(this.gridTex);
    this.gridTex = this.texture();
    this.attach(this.gridFbo, this.gridTex, this.gridFormat.internal, gw, gh);
    gl.deleteTexture(this.gainTex);
    this.gainTex = this.texture();
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGB32F, gw, gh);
    this.readBuf = this.gridFormat.type === gl.FLOAT ? new Float32Array(gw * gh * 4) : new Uint8Array(gw * gh * 4);
  }

  // Upload a VideoFrame (or an ImageBitmap of one) as the current source frame.
  // Returns false if the browser rejected this kind of source, so the caller can try another.
  upload(source) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
    try {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    } catch (error) {
      return false;
    }
    if (!this.checkedUpload) {
      this.checkedUpload = true;
      if (gl.getError() !== gl.NO_ERROR) { this.checkedUpload = false; return false; }
    }
    return true;
  }

  draw(program, fbo, w, h, tex) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.viewport(0, 0, w, h);
    gl.useProgram(program.prog);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(program.uniforms.uSrc, 0);
    gl.uniform2i(program.uniforms.uGrid, this.gw, this.gh);
    gl.uniform2i(program.uniforms.uSrcSize, this.W, this.H);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  // ln(value + OFFSET) of a frame on the measuring grid: gh x gw x 3, top row first.
  // `output` false measures the uploaded source frame, true the last corrected frame.
  measure(output = false) {
    const gl = this.gl;
    this.draw(this.shrink, this.gridFbo, this.gw, this.gh, output ? this.outTex : this.srcTex);
    gl.readPixels(0, 0, this.gw, this.gh, gl.RGBA, this.gridFormat.type, this.readBuf);
    const buf = this.readBuf, scale = this.gridFormat.type === gl.FLOAT ? 255 : 1;
    const L = new Float32Array(this.gw * this.gh * 3);
    for (let i = 0, k = 0; k < L.length; i += 4, k += 3) {
      L[k] = Math.log(buf[i] * scale + OFFSET);
      L[k + 1] = Math.log(buf[i + 1] * scale + OFFSET);
      L[k + 2] = Math.log(buf[i + 2] * scale + OFFSET);
    }
    return L;
  }

  // Draw the uploaded frame to the canvas, corrected with `gain` (gh x gw x 3 floats) or, with
  // null, untouched (the "before" side of the preview goes through the same path as "after").
  render(gain) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.gainTex);
    if (gain) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, this.gw, this.gh, gl.RGB, gl.FLOAT, gain);
    gl.useProgram(this.apply.prog);
    gl.uniform1i(this.apply.uniforms.uGain, 1);
    gl.uniform1f(this.apply.uniforms.uOn, gain ? 1 : 0);
    this.draw(this.apply, this.outFbo, this.W, this.H, this.srcTex);

    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.outFbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    gl.blitFramebuffer(0, 0, this.W, this.H, 0, this.H, this.W, 0, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  }

  // Raw RGBA bytes of the last corrected frame, top row first (tests only).
  readOutput() {
    const gl = this.gl;
    const out = new Uint8Array(this.W * this.H * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.outFbo);
    gl.readPixels(0, 0, this.W, this.H, gl.RGBA, gl.UNSIGNED_BYTE, out);
    return out;
  }
}
