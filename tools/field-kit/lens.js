// From the scene to the finished picture. The scene is drawn once, at a size the graphics chip can keep
// up with (see `fit` in stage.js). Depth of field, sun rays and hot air (`lens`) run only when they show.
// Everything else happens in one last step at the full size of the screen: sharpening, glow, exposure,
// colour, grain and darker corners. Few steps matter more than anything else on a laptop.
import { FullScreenQuad, DepthTexture, HalfFloatType, Matrix4, RGBFormat, ShaderMaterial, UnsignedInt101111Type, Vector2, Vector3, WebGLRenderTarget } from '/vendor/three/three.min.mjs';
import { shared } from './materials.js';

const vertexShader = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 1.0, 1.0); }';
const quad = (uniforms, fragmentShader, vertex = vertexShader) => { const q = new FullScreenQuad(new ShaderMaterial({ uniforms, vertexShader: vertex, fragmentShader, depthTest: false, depthWrite: false, toneMapped: false })); q.u = uniforms; return q; };

// Depth of field at half the size: a quarter of the points, and what is blurred does not miss the rest.
// Colour, and in the fourth channel how far the blur of things in front reaches over this point.
const SOFT = /* glsl */`
  uniform sampler2D tPic, tDepth; uniform vec2 uPx; uniform float uNear, uFar, uFocus, uAp, uMax; varying vec2 vUv;
  float dist(vec2 p){ float z = texture2D(tDepth, p).x; return uNear * uFar / (uFar - z * (uFar - uNear)); }
  float blurAt(float d){ return clamp(abs(1.0 / uFocus - 1.0 / d) * uAp, 0.0, uMax); }
  vec3 pic(vec2 p){ vec3 c = texture2D(tPic, p).rgb; return c.r + c.g + c.b < 1e5 ? min(c, vec3(10.0)) : vec3(0.0); }
  void main(){
    float d = dist(vUv), size = blurAt(d), total = 1.0, over = 0.0, a = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2832; vec3 col = pic(vUv);
    for (int i = 0; i < 44; i++) { // even over the disc; a sharp point never bleeds into a blurred one
      float r = uMax * sqrt((float(i) + 0.5) / 44.0); a += 2.39996; vec2 p = vUv + vec2(cos(a), sin(a)) * uPx * r; float e = dist(p), s = blurAt(e); if (e < d) over += smoothstep(r - 1.0, r + 1.0, s) * s; else s = min(s, size * 2.0);
      col += mix(col / total, pic(p), smoothstep(r - 1.0, r + 1.0, s)); total += 1.0;
    }
    gl_FragColor = vec4(col / total, max(size, over / 44.0 * 2.5));
  }`;
const LENS = /* glsl */`
  uniform sampler2D tPic, tDepth, tSoft; uniform vec2 uPx; uniform float uNear, uFar, uFocus, uAp, uMax, uHeat, uTime; uniform vec3 uSun, uRay; varying vec2 vUv;
  float dist(vec2 p){ float z = texture2D(tDepth, p).x; return uNear * uFar / (uFar - z * (uFar - uNear)); }
  float blurAt(float d){ return clamp(abs(1.0 / uFocus - 1.0 / d) * uAp, 0.0, uMax); }
  void main(){
    vec2 uv = vUv; float d = dist(uv);
    // hot air: only far away, and only where the view skims the ground
    if (uHeat > 0.0) { float k = uHeat * smoothstep(60.0, 420.0, d) * (d > uFar * 0.9 ? 0.55 : 1.0); vec2 q = uv / uPx; float m = sin(q.x * 0.013 + uTime * 0.9) * 0.25 + 0.5; vec2 to = uv + uPx * k * m * vec2(1.5 * sin(q.y * 0.42 + uTime * 5.1) + 1.3 * sin(q.y * 0.17 - uTime * 3.3 + q.x * 0.02), 1.5 * sin(q.x * 0.10 + q.y * 0.31 + uTime * 6.2) + 0.9 * sin(q.x * 0.043 - uTime * 4.1)); if (dist(to) > 40.0) uv = to; /* things close by stand still */ }
    vec3 col = texture2D(tPic, uv).rgb; if (!(col.r + col.g + col.b < 1e5)) col = vec3(0.0); // one broken pixel must not spread
    if (uMax > 0.02) { // out of focus: the blurred picture of half the size, taken wherever this point or something in front of it is blurred
      vec2 h = uPx * 1.1; vec4 b = 0.25 * (texture2D(tSoft, uv + h) + texture2D(tSoft, uv - h) + texture2D(tSoft, uv + vec2(h.x, -h.y)) + texture2D(tSoft, uv + vec2(-h.x, h.y)));
      col = mix(col, b.rgb, smoothstep(0.7, 2.4, max(blurAt(d), b.a))); }
    float a = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2832;
    if (uSun.z > 0.001) { // rays: how much open sky lies between this point and the sun
      vec2 st = (uSun.xy - uv) / 22.0, p = uv + st * fract(a); float open = 0.0, w = 1.0, sum = 0.0;
      for (int i = 0; i < 22; i++) { if (p.x > 0.0 && p.x < 1.0 && p.y > 0.0 && p.y < 1.0) open += w * step(0.999995, texture2D(tDepth, p).x); sum += w; w *= 0.955; p += st; }
      vec2 q = (uSun.xy - uv) * vec2(uPx.y / uPx.x, 1.0); col += uRay * uSun.z * pow(open / sum, 1.6) * exp(-dot(q, q) * 2.6);
    }
    gl_FragColor = vec4(col, 1.0);
  }`;
// Motion blur: every point looks back along the way it has come since the last picture. The ground and the sky
// follow the camera, the car has its own way, and its wheels turn; all of it is worked out from the depth.
const MOVE = /* glsl */`
  uniform sampler2D tPic, tDepth; uniform mat4 uInv, uSee, uWas, uCar, uCarInv, uCarWas; uniform float uOpen, uSpin; varying vec2 vUv;
  vec3 place(vec2 p){ vec4 w = uInv * vec4(vec3(p, texture2D(tDepth, p).x) * 2.0 - 1.0, 1.0); return w.xyz / w.w; }
  bool own(vec3 q){ return abs(q.x) < 1.17 && q.y > 0.05 && q.y < 2.1 && abs(q.z) < 2.86; }
  vec2 seen(mat4 m, vec3 p){ vec4 o = m * vec4(p, 1.0); return o.xy / o.w * 0.5 + 0.5; }
  void main(){
    vec3 p = place(vUv), q = (uCarInv * vec4(p, 1.0)).xyz; bool car = own(q); vec3 sum = texture2D(tPic, vUv).rgb; float n = 1.0, j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
    if (car) { vec2 hub = vec2(0.396, q.z > 0.0 ? 1.62 : -1.55), r = q.yz - hub;
      if (abs(q.x) > 0.62 && dot(r, r) < 0.168) { for (int i = 0; i < 12; i++) { float a = uSpin * uOpen * ((float(i) + 0.5 + j) / 12.0 - 0.5), c = cos(a), s = sin(a); vec2 t = vec2(r.x * c - r.y * s, r.x * s + r.y * c) + hub; sum += min(texture2D(tPic, seen(uSee, (uCar * vec4(q.x, t, 1.0)).xyz)).rgb, vec3(20.0)); n += 1.0; } gl_FragColor = vec4(sum / n, 1.0); return; }
      p = (uCarWas * vec4(q, 1.0)).xyz; }
    vec2 v = (vUv - seen(uWas, p)) * uOpen; float k = length(v); if (k < 0.0006) { gl_FragColor = vec4(sum, 1.0); return; } v *= min(1.0, 0.09 / k);
    for (int i = 0; i < 14; i++) { vec2 at = vUv + v * ((float(i) + 0.5 + j) / 14.0 - 0.5); if (at.x < 0.0 || at.x > 1.0 || at.y < 0.0 || at.y > 1.0) continue; if (own((uCarInv * vec4(place(at), 1.0)).xyz) != car) continue; sum += min(texture2D(tPic, at).rgb, vec3(20.0)); n += 1.0; } // the car does not smear into the ground, nor the ground into the car
    gl_FragColor = vec4(sum / n, 1.0);
  }`;
// Few points, sharp picture. The scene is drawn with fewer points than the screen has, each time a fraction of a point beside the last one. This step puts
// the pictures together at full size: the old result is moved along with the camera, and every new point counts most where it really lies. So after
// a few pictures edges and fine bars are as good as if many more points had been drawn, at a fraction of the cost (the idea behind FSR 2, DLSS and TAAU,
// here without a trained network or data about moving things). What has changed is held within the colours around it.
const CALM = /* glsl */`
  uniform sampler2D tPic, tDepth, tWas, tMove; uniform mat4 uInv, uWas; uniform vec2 uPx, uFine, uShift; uniform float uNew, uKeep, uSlide, uOdd, uNear, uFar; uniform vec3 uEye, uMoon, uMoonWas; varying vec2 vUv;
  vec3 small(vec3 c){ return c / (1.0 + max(c.r, max(c.g, c.b))); }
  vec3 pic(vec2 p){ vec3 c = texture2D(tPic, p).rgb; return c.r + c.g + c.b < 1e5 ? small(max(c, vec3(0.0))) : vec3(0.0); }
  vec3 was(vec2 p){ // the old picture, read with a curve through its points, so that it does not get softer every time
    vec2 at = p / uFine, c = floor(at - 0.5) + 0.5, f = at - c, a = f * (-0.5 + f * (1.0 - 0.5 * f)), b = 1.0 + f * f * (-2.5 + 1.5 * f), d = f * (0.5 + f * (2.0 - 1.5 * f)), e = f * f * (-0.5 + 0.5 * f), m = b + d;
    vec2 u = (c - 1.0) * uFine, v = (c + d / m) * uFine, w = (c + 2.0) * uFine; vec4 s = vec4(0.0);
    s += vec4(small(texture2D(tWas, vec2(v.x, u.y)).rgb), 1.0) * m.x * a.y; s += vec4(small(texture2D(tWas, vec2(u.x, v.y)).rgb), 1.0) * a.x * m.y; s += vec4(small(texture2D(tWas, v).rgb), 1.0) * m.x * m.y;
    s += vec4(small(texture2D(tWas, vec2(w.x, v.y)).rgb), 1.0) * e.x * m.y; s += vec4(small(texture2D(tWas, vec2(v.x, w.y)).rgb), 1.0) * m.x * e.y; return max(s.rgb / s.a, vec3(0.0)); }
  float dist(float z){ return uNear * uFar / (uFar - z * (uFar - uNear)); }
  float far2(float d){ return log2(max(d, 0.06) / 0.05); } // distance, always above zero; the fourth channel holds it to about half a percent
  void main(){
    vec2 at = vUv / uPx - uShift, mid = floor(at) + 0.5; vec3 sum = vec3(0.0), sq = sum, c = sum, lo = vec3(9.0), hi = sum; float near = 1.0, deep = 0.0, all = 0.0, best = 1e3, fixed1 = 1.0; vec2 from = vUv, grow = uPx / uFine; float l[9];
    for (int i = 0; i < 9; i++) { vec2 t = mid + vec2(float(i - i / 3 * 3), float(i / 3)) - 1.0, d = t - at, q = t * uPx; vec3 n = pic(q); float w = exp(-2.3 * dot(d, d)); c += n * w; all += w; l[i] = max(n.r, max(n.g, n.b)) + min(n.r, min(n.g, n.b)); d *= grow; best = min(best, dot(d, d)); sum += n; sq += n * n; lo = min(lo, n); hi = max(hi, n);
      fixed1 = min(fixed1, texture2D(tMove, q).a); float z = texture2D(tDepth, q).x; deep = max(deep, z); if (z < near) { near = z; from = q; } }
    c /= all; vec3 mean = sum / 9.0, wide = sqrt(max(sq / 9.0 - mean * mean, vec3(0.0)));
    vec4 w = uInv * vec4(vec3(from, near) * 2.0 - 1.0, 1.0); w.xyz /= w.w; if (near > 0.99999) { vec3 ray = w.xyz - uEye; float long1 = length(ray); if (distance(ray / long1, uMoon) < 0.0125) { w.xyz += (uMoonWas - uMoon) * long1; fixed1 = 1.0; } } // the old picture follows the moon across the sky
    vec4 o = uWas * vec4(w.xyz, 1.0); vec2 go = from - (o.xy / o.w * 0.5 + 0.5), p = vUv - go; float rest = 1.0 - smoothstep(0.02, 0.6, length(go / uFine)), away = dist(near), here = far2(away), span = far2(dist(deep)) - here;
    // The fourth channel: how far away this point was, negative where something thin is remembered.
    float off1 = 1e3, gone = -1e3, then = far2(o.w), slack = 0.02 + min(span * 0.5, 0.04 + away * 0.0009); bool had = false, live = fixed1 < 0.5, left = false; ivec2 cell = ivec2(floor(p / uFine - 0.5)), top = ivec2(1.0 / uFine + 0.5) - 1;
    for (int i = 0; i < 4; i++) { float a = texelFetch(tWas, clamp(cell + ivec2(i & 1, i >> 1), ivec2(0), top), 0).a; if (abs(a) > 26.0) { left = true; a = sign(a) * (abs(a) - 32.0); } float e = then - abs(a); off1 = min(off1, abs(e)); gone = max(gone, e); had = had || a < 0.0; }
    bool same = off1 <= slack, clear = gone > slack && rest < 0.5; // same: the surface of before. clear: something in front has moved away, and the old picture shows that, not this
    // What moves by itself (people, flags, camels, the drone), and where it was in the last picture: no camera tells how it moved, so here the newest picture counts most.
    bool own = live || left; if (own) had = false; float trust = own ? 0.0 : max(rest, same ? 1.0 - smoothstep(0.06, 0.2, span - away * 0.001) : 0.0);
    wide *= mix(1.15, 1.7, trust); vec3 out1 = (hi - lo) * 0.15 * trust; lo = max(lo - out1, mean - wide); hi = min(hi + out1, mean + wide); // on a surface that was there before, fine detail may stay that this picture happened to miss
    // Bars thinner than a point are hit by some of the small pictures and missed by others, and flickered. So a place remembers them for a few pictures. Thin is what differs from
    // both of its sides at once; the edge of a flag does not. In front of the sky this counts fully, on the ground less, where people walk. Not while the camera changes its place:
    // where a bar was missed, only the sky is known, which moves differently, and lamps and towers drew long trails.
    vec4 one = l[4] - vec4(l[3], l[1], l[0], l[2]), two = l[4] - vec4(l[5], l[7], l[8], l[6]), thin = max(min(one, two), min(-one, -two)); bool now1 = 0.5 * max(max(thin.x, thin.y), max(thin.z, thin.w)) > 0.006 && !own;
    bool still1 = uSlide < 0.12 && uKeep > 0.5 && uNew < 0.5; had = now1 || (had && still1 && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + uOdd) > 0.05); // forgotten after about twenty pictures without it
    float keep = had && still1 ? (near > 0.99999 ? 1.0 : 0.4) : 0.0; lo -= keep; hi += keep;
    float k = p.x < 0.0 || p.y < 0.0 || p.x > 1.0 || p.y > 1.0 ? 1.0 : max(uNew, live ? 0.22 + 0.30 * exp(-0.5 * best) : left ? 0.6 : !clear || keep > 0.5 ? 0.022 + 0.135 * exp(-1.2 * best) : 0.45 + 0.35 * exp(-0.5 * best)); vec3 r = c; if (k < 1.0) { vec3 h = was(p), held = clamp(h, lo, hi), off = abs(h - held) / (hi - lo + 0.03); k = max(k, mix(k, 0.12 + 0.38 * exp(-0.5 * best), smoothstep(mix(0.10, 0.25, trust), mix(0.7, 1.0, trust), max(off.r, max(off.g, off.b))))); r = mix(held, c, k); } // where something moved, the old picture counts less
    gl_FragColor = vec4(r / max(1.0 - max(r.r, max(r.g, r.b)), 0.002), (had ? -here : here) + (live ? 32.0 : 0.0));
  }`;
// Glow: the bright parts, halved in size again and again and then added up on the way back
const DOWN = /* glsl */`
  uniform sampler2D tPic; uniform vec2 uPx; uniform float uFrom; varying vec2 vUv;
  vec3 at(vec2 o){ vec3 c = texture2D(tPic, vUv + o * uPx).rgb; if (!(c.r + c.g + c.b < 1e5)) return vec3(0.0); if (uFrom < 0.0) return c; float l = dot(c, vec3(0.2126, 0.7152, 0.0722)); return min(c, vec3(60.0)) * smoothstep(uFrom, uFrom + 0.25, l); }
  void main(){ gl_FragColor = vec4((at(vec2(0.0)) * 4.0 + at(vec2(-1.0, -1.0)) + at(vec2(1.0, -1.0)) + at(vec2(-1.0, 1.0)) + at(vec2(1.0, 1.0))) / 8.0, 1.0); }`;
const UP = /* glsl */`
  uniform sampler2D tPic, tMore; uniform vec2 uPx; varying vec2 vUv;
  vec3 at(vec2 o){ return texture2D(tMore, vUv + o * uPx).rgb; }
  void main(){ gl_FragColor = vec4(texture2D(tPic, vUv).rgb + (2.0 * (at(vec2(-1.0, 0.0)) + at(vec2(1.0, 0.0)) + at(vec2(0.0, -1.0)) + at(vec2(0.0, 1.0))) + at(vec2(-1.0, -1.0)) + at(vec2(1.0, -1.0)) + at(vec2(-1.0, 1.0)) + at(vec2(1.0, 1.0))) / 12.0, 1.0); }`;
// Lens flare. The sun: is it in the picture and free? The glow says so, once per picture (in the vertex shader).
// Then rays around it and the round of mirrored spots every zoom lens throws across the picture. Lamps get a
// short streak and soft spots, taken from the glow as well, so whatever hides a lamp hides its flare.
const FLARE_V = /* glsl */`
  uniform sampler2D tGlow; uniform vec3 uSun; uniform vec2 uPx; varying vec2 vUv; varying vec3 vSee;
  void main(){ vUv = uv; gl_Position = vec4(position.xy, 1.0, 1.0); vec3 s = vec3(0.0); if (uSun.z > 0.0) { for (int i = -2; i <= 2; i++) for (int j = -2; j <= 2; j++) s = max(s, texture2D(tGlow, uSun.xy + vec2(float(i), float(j)) * uPx * 0.7).rgb); }
    float l = max(s.r, max(s.g, s.b)); vec2 e = smoothstep(vec2(0.0), vec2(0.06), uSun.xy) * smoothstep(vec2(0.0), vec2(0.06), 1.0 - uSun.xy); vSee = s / max(l, 0.001) * smoothstep(1.2, 4.5, l) * uSun.z * e.x * e.y; }`;
const FLARE = /* glsl */`
  uniform sampler2D tNear, tFar; uniform vec3 uSun; uniform float uWide; varying vec2 vUv; varying vec3 vSee;
  float hexa(vec2 p){ p = abs(p); return max(p.x * 0.866 + p.y * 0.5, p.y); }
  vec3 spot(vec2 q, vec2 s, float k, float r, vec3 c){ float d = hexa(q - s * k) / r; return c * smoothstep(1.0, 0.90, d) * (0.30 + 0.70 * smoothstep(0.25, 1.0, d)); }
  void main(){
    vec2 q = (vUv - 0.5) * vec2(uWide, 1.0); vec3 o = vec3(0.0);
    if (vSee.r + vSee.g + vSee.b > 0.004) { vec2 s = (uSun.xy - 0.5) * vec2(uWide, 1.0), d = q - s; float r = length(d), a = atan(d.y, d.x);
      vec3 g = spot(q, s, -0.24, 0.030, vec3(0.9, 0.55, 0.25)) + spot(q, s, -0.42, 0.055, vec3(0.30, 0.62, 0.55)) + spot(q, s, -0.66, 0.024, vec3(1.0, 0.75, 0.45)) + spot(q, s, -0.92, 0.095, vec3(0.42, 0.40, 0.75)) + spot(q, s, -1.30, 0.150, vec3(0.70, 0.36, 0.22)) + spot(q, s, 0.38, 0.020, vec3(0.45, 0.75, 0.9)) + spot(q, s, 0.62, 0.042, vec3(0.75, 0.55, 0.30));
      float rays = pow(abs(cos(a * 3.0 + 0.35)), 70.0) + 0.45 * pow(abs(cos(a * 8.0 + 1.1)), 40.0) * (0.6 + 0.4 * sin(a * 5.0));
      vec3 ring = exp(-pow((r - vec3(0.405, 0.415, 0.425)) / 0.012, vec3(2.0))) * (0.35 + 0.65 * smoothstep(-0.2, 0.9, dot(normalize(d), normalize(-s + 1e-4))));
      o += vSee * (g * 0.30 + ring * 0.10 + rays * 0.60 * exp(-r * 6.5) * smoothstep(0.0, 0.03, r) + vec3(0.7, 0.85, 1.0) * 0.20 * exp(-abs(d.y) * 260.0 - abs(d.x) * 3.2) + 1.6 * exp(-r * 38.0) + 0.24 * exp(-r * 5.0) + 0.018); } // the last two: light that strays inside the lens and takes away some contrast
    vec3 l = vec3(0.0); for (int i = 1; i <= 7; i++) { float x = float(i) * 0.016, w = 1.0 - float(i) / 8.0; l += w * w * (texture2D(tNear, vUv + vec2(x, 0.0)).rgb + texture2D(tNear, vUv - vec2(x, 0.0)).rgb); } o += min(l, vec3(8.0)) * vec3(0.55, 0.75, 1.0) * 0.022;
    for (int i = 0; i < 3; i++) { float k = i == 0 ? 0.55 : i == 1 ? 0.95 : 1.7; vec2 p = 0.5 + (0.5 - vUv) * k; float e = smoothstep(0.0, 0.12, p.x) * smoothstep(0.0, 0.12, p.y) * smoothstep(0.0, 0.12, 1.0 - p.x) * smoothstep(0.0, 0.12, 1.0 - p.y); o += e * min(texture2D(tFar, p).rgb, vec3(4.0)) * (i == 0 ? vec3(0.25, 0.5, 0.45) : i == 1 ? vec3(0.5, 0.35, 0.2) : vec3(0.3, 0.3, 0.55)) * 0.022; }
    gl_FragColor = vec4(o, 1.0);
  }`;
const LAST = /* glsl */`
  uniform sampler2D tPic, tGlow, tFlare, tOld; uniform vec2 uPx; uniform float uGlow, uFlare, uExpose, uSharp, uTime, uGrain, uFade, uDepth, uSplit, uOld; varying vec2 vUv;
  float h(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  vec3 small(vec3 c){ return c / (1.0 + max(c.r, max(c.g, c.b))); } // squeezed, so that a lamp does not ring
  vec3 pic(vec2 p){ vec3 c = texture2D(tPic, p).rgb; return c.r + c.g + c.b < 1e5 ? c : vec3(0.0); }
  vec3 aces(vec3 c){ // the same curve as three.js uses (Stephen Hill's fit)
    c = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777) * (c * uExpose / 0.6);
    c = (c * (c + 0.0245786) - 0.000090537) / (c * (0.983729 * c + 0.4329510) + 0.238081);
    return clamp(mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602) * c, 0.0, 1.0); }
  void main(){
    vec2 c = vUv - 0.5; float r2 = dot(c, c); vec3 m = pic(vUv);
    { vec3 s = small(m), n = small(pic(vUv + vec2(0.0, uPx.y))), t = small(pic(vUv - vec2(0.0, uPx.y))), e = small(pic(vUv + vec2(uPx.x, 0.0))), w = small(pic(vUv - vec2(uPx.x, 0.0)));
      if (uSplit > 0.0) { float k = 0.0032 * uDepth * uSplit * r2 * 4.0; s.r = small(pic(vUv + c * k)).r; s.b = small(pic(vUv - c * k)).b; } // glass splits colours a little towards the corners
      vec3 lo = min(s, min(min(n, t), min(e, w))), hi = max(s, max(max(n, t), max(e, w))); s = clamp(s + uSharp * (4.0 * s - n - t - e - w), lo, hi); m = s / max(1.0 - max(s.r, max(s.g, s.b)), 0.002); }
    vec3 col = aces(m + texture2D(tGlow, vUv).rgb * uGlow + texture2D(tFlare, vUv).rgb * uFlare); col = mix(1.055 * pow(col, vec3(0.41666)) - 0.055, col * 12.92, vec3(lessThanEqual(col, vec3(0.0031308))));
    float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = mix(col, col * col * (3.0 - 2.0 * col), 0.26 * uDepth); // contrast
    col += uDepth * (vec3(-0.012, 0.004, 0.020) * (1.0 - smoothstep(0.0, 0.45, l)) + vec3(0.030, 0.008, -0.026) * smoothstep(0.35, 0.95, l)); // cool shadows, warm light
    col = mix(vec3(dot(col, vec3(0.2126, 0.7152, 0.0722))), col, 1.0 - 0.07 * uDepth);
    col *= 1.0 - uDepth * 0.62 * smoothstep(0.12, 0.62, r2 * (1.0 + 0.3 * uDepth));
    float t = floor(uTime * 24.0); vec2 p = gl_FragCoord.xy; // film grain: strongest in the midtones, new for every picture
    float g = h(p + t * 17.13) + h(p * 0.5 + t * 9.71 + 40.0) * 0.8 - 0.9; col += g * uGrain * (0.45 + 1.1 * sqrt(max(l, 0.0)) * (1.0 - 0.6 * l));
    col *= uFade; if (uOld > 0.0) col = mix(col, texture2D(tOld, vUv).rgb, uOld);
    gl_FragColor = vec4(col, 1.0);
  }`;

const LEVELS = 6;
export function createPicture(renderer, scene, camera, samples) {
  const v = (value) => ({ value }), hdr = renderer.extensions.has('EXT_color_buffer_float') ? { type: UnsignedInt101111Type, format: RGBFormat } : { type: HalfFloatType }; // half the memory traffic of the usual format
  const main = new WebGLRenderTarget(8, 8, { type: HalfFloatType, samples }); main.depthTexture = new DepthTexture(8, 8); // with a fourth channel: 0 where something moves by itself
  const flat = () => new WebGLRenderTarget(8, 8, { ...hdr, depthBuffer: false }), second = flat(), third = flat(), downs = Array.from({ length: LEVELS }, flat), ups = Array.from({ length: LEVELS - 1 }, flat);
  let old = null, cw = 8, ch = 8, full = [8, 8]; const size = new Vector2();
  const half = new WebGLRenderTarget(8, 8, { type: HalfFloatType, depthBuffer: false });
  const lens = quad({ tPic: v(null), tSoft: v(half.texture), tDepth: v(main.depthTexture), uPx: v(new Vector2(1, 1)), uNear: v(camera.near), uFar: v(camera.far), uFocus: v(10), uAp: v(0), uMax: v(3), uSun: v(new Vector3()), uRay: v(new Vector3()), uHeat: v(0), uTime: v(0) }, LENS);
  const soft = quad({ tPic: v(null), tDepth: lens.u.tDepth, uPx: lens.u.uPx, uNear: lens.u.uNear, uFar: lens.u.uFar, uFocus: lens.u.uFocus, uAp: lens.u.uAp, uMax: lens.u.uMax }, SOFT);
  const move = quad({ tPic: v(null), tDepth: v(main.depthTexture), uInv: v(new Matrix4()), uSee: v(new Matrix4()), uWas: v(new Matrix4()), uCar: v(new Matrix4()), uCarInv: v(new Matrix4()), uCarWas: v(new Matrix4()), uOpen: v(0), uSpin: v(0) }, MOVE), motion = { on: false, u: move.u };
  const calm = quad({ tPic: v(null), tWas: v(null), tDepth: v(main.depthTexture), tMove: v(main.texture), uInv: v(new Matrix4()), uWas: v(new Matrix4()), uPx: lens.u.uPx, uFine: v(new Vector2(1, 1)), uShift: v(new Vector2()), uNew: v(1), uKeep: v(1), uSlide: v(0), uOdd: v(0), uNear: lens.u.uNear, uFar: lens.u.uFar, uEye: v(new Vector3()), uMoon: v(new Vector3(0, -1, 0)), uMoonWas: v(new Vector3(0, -1, 0)) }, CALM), past = [0, 1].map(() => new WebGLRenderTarget(8, 8, { type: HalfFloatType, depthBuffer: false })), see = new Matrix4(), seen = new Matrix4(), eye = new Vector3(), stood = new Vector3(); let turn = 0, fresh = true, soft1 = 0.2;
  const round = (n, b) => { let r = 0; for (let f = 1 / b; n > 0; n = Math.floor(n / b), f /= b) r += f * (n % b); return r - 0.5; }; // spreads the small shifts evenly
  const down = quad({ tPic: v(null), uPx: v(new Vector2()), uFrom: v(1.2) }, DOWN), up = quad({ tPic: v(null), tMore: v(null), uPx: v(new Vector2()) }, UP);
  const spots = flat(), flare = quad({ tGlow: v(null), tNear: v(null), tFar: v(null), uSun: v(new Vector3()), uPx: v(new Vector2()), uWide: v(1) }, FLARE, FLARE_V);
  const last = quad({ tPic: v(null), tGlow: v(null), tFlare: v(null), uFlare: v(0.5), tOld: v(null), uPx: v(new Vector2(1, 1)), uGlow: v(0.1), uExpose: v(1), uSharp: v(0.2), uTime: v(0), uGrain: v(0.03), uFade: v(1), uDepth: v(0.5), uSplit: v(0), uOld: v(0) }, LAST);
  const run = (q, target) => { renderer.setRenderTarget(target); q.render(renderer); };
  return {
    main, quads: [lens, soft, calm, move, down, up, flare, last], steps: LEVELS, flares: true, lens: lens.u, last: last.u, bloom: { strength: 0.2, threshold: 1.5 }, motion, flare: flare.u,
    /** cw, ch: size of the finished picture; sw, sh: size at which the scene is drawn. */
    setSize(w, h, sw, sh) {
      cw = w; ch = h; if (sw !== main.width || sh !== main.height) fresh = true; /* put together at the size of the screen, but never more than about 2.6 million points */ const big = Math.min(1, Math.sqrt(2.6e6 / (w * h))); full = [Math.max(sw, Math.round(w * big)), Math.max(sh, Math.round(h * big))]; for (const t of past) t.setSize(...(this.calm ? full : [2, 2])); main.setSize(sw, sh); second.setSize(sw, sh); half.setSize(Math.ceil(sw / 2), Math.ceil(sh / 2)); third.setSize(motion.on ? sw : 2, motion.on ? sh : 2); lens.u.uPx.value.set(1 / sw, 1 / sh); last.u.uPx.value.set(1 / sw, 1 / sh); soft1 = Math.min(0.34, 0.10 + 0.6 * (1 - sw / w));
      // the glow has the same width on every screen, so its first level has a fixed share of the picture's size
      for (let i = 0; i < LEVELS; i++) { const k = 2 ** (i + 2), a = Math.max(2, Math.round(w / k)), b = Math.max(2, Math.round(h / k)); downs[i].setSize(a, b); ups[i]?.setSize(a, b); }
      spots.setSize(downs[0].width, downs[0].height); flare.u.uPx.value.set(1 / downs[0].width, 1 / downs[0].height); flare.u.uWide.value = w / h;
    },
    /** calm: puts the picture together from several. forget: after a cut, the old ones say nothing. */
    calm: false, forget() { fresh = true; }, /** While the light changes fast, thin things are not held on to, or they would keep the old sky around them. */ set keep(k) { calm.u.uKeep.value = k; },
    /** Edge smoothing, from none (0) to four samples per point. */
    smooth(n) { if (main.samples === n) return; main.samples = n; main.dispose(); },
    /** Share of the height that black bars cover at the top and at the bottom; nothing is drawn behind them. */
    bars: 0, barred: 0, moon: new Vector3(0, -1, 0), // where the moon stands: `CALM` lets the old picture follow it
    render() {
      const B = this.bars, all = [main, second, third, half, ...past]; if (B !== this.barred) { this.barred = B; for (const t of all) { t.scissorTest = false; renderer.setRenderTarget(t); renderer.clear(); } renderer.setRenderTarget(null); renderer.setScissorTest(false); }
      if (B) { for (const t of all) { t.scissorTest = true; t.scissor.set(0, Math.floor(t.height * B), t.width, Math.ceil(t.height * (1 - 2 * B))); } }
      const L = lens.u, needs = motion.on || L.uMax.value > 0.02 || L.uSun.value.z > 0.001 || L.uHeat.value > 0, steady = this.calm && !motion.on; main.resolveDepthBuffer = needs || steady;
      const P = camera.projectionMatrix.elements, [px, py] = [P[8], P[9]]; if (steady) { if (past[0].width !== full[0] || past[0].height !== full[1]) { for (const t of past) t.setSize(...full); fresh = true; } turn++; camera.updateMatrixWorld(); see.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); const x = round(turn % 32 + 1, 2), y = round(turn % 32 + 1, 3); calm.u.uShift.value.set(x, y); calm.u.uFine.value.set(1 / full[0], 1 / full[1]); P[8] += x * 2 / main.width; P[9] += y * 2 / main.height; }
      shared.uTurn.value = steady ? turn % 64 + 1 : 0; renderer.setRenderTarget(main); renderer.render(scene, camera); let pic = main.texture; P[8] = px; P[9] = py;
      if (needs) { if (L.uMax.value > 0.02) { soft.u.tPic.value = pic; run(soft, half); } L.tPic.value = pic; run(lens, second); pic = second.texture; }
      if (steady) { const [a, b] = turn % 2 ? past : [past[1], past[0]], c = calm.u; c.tPic.value = pic; c.tWas.value = b.texture; c.uInv.value.copy(see).invert(); c.uWas.value.copy(fresh ? see : seen); c.uNew.value = fresh ? 1 : 0; eye.setFromMatrixPosition(camera.matrixWorld); c.uSlide.value = eye.distanceTo(stood) * P[5] * full[1] / 2 / 120; /* by how many points something 120 m away moves against the sky */ stood.copy(eye); c.uEye.value.copy(eye); c.uMoonWas.value.copy(fresh ? this.moon : c.uMoon.value); c.uMoon.value.copy(this.moon); c.uOdd.value = turn * 0.618 % 1; run(calm, a); pic = a.texture; seen.copy(see); fresh = false; } else fresh = true;
      if (motion.on) { if (third.width !== main.width) third.setSize(main.width, main.height); move.u.tPic.value = pic; run(move, third); pic = third.texture; }
      const auto = renderer.autoClear; renderer.autoClear = false;
      const S = this.steps; for (let i = 0; i < S; i++) { const from = i ? downs[i - 1] : main; down.u.tPic.value = i ? from.texture : pic; down.u.uPx.value.set(i ? 1 / from.width : 1 / downs[0].width / 2, i ? 1 / from.height : 1 / downs[0].height / 2); down.u.uFrom.value = i ? -1 : this.bloom.threshold; run(down, downs[i]); }
      for (let i = S - 2; i >= 0; i--) { const more = i === S - 2 ? downs[i + 1] : ups[i + 1]; up.u.tPic.value = downs[i].texture; up.u.tMore.value = more.texture; up.u.uPx.value.set(1 / more.width, 1 / more.height); run(up, ups[i]); }
      if (this.flares) { flare.u.tGlow.value = downs[0].texture; flare.u.tNear.value = downs[1].texture; flare.u.tFar.value = downs[3].texture; run(flare, spots); last.u.tFlare.value = spots.texture; } else last.u.uFlare.value = 0;
      last.u.tPic.value = pic; last.u.uSharp.value = steady ? 0.65 : soft1; last.u.uPx.value.set(1 / (steady ? full[0] : main.width), 1 / (steady ? full[1] : main.height)); last.u.tGlow.value = ups[0].texture; last.u.uGlow.value = this.bloom.strength * 0.6; last.u.uExpose.value = renderer.toneMappingExposure; if (B) { renderer.setRenderTarget(null); const q = renderer.getSize(size); renderer.setScissorTest(true); renderer.setScissor(0, Math.floor(q.y * B), q.x, Math.ceil(q.y * (1 - 2 * B))); } run(last, null); if (B) renderer.setScissorTest(false);
      renderer.autoClear = auto;
    },
    /** Runs the steps that only the film needs once, on a few points, so that it does not stop when they are first used. Returns them one by one. */
    warm() { return [[calm, { tWas: main.texture }], [soft, {}], [move, {}], [lens, {}]].map(([q, more]) => () => { const t = flat(), tPic = main.texture, keep = {}; for (const [k, x] of Object.entries({ tPic, ...more })) { keep[k] = q.u[k].value; q.u[k].value = x; } run(q, t); for (const k in keep) q.u[k].value = keep[k]; renderer.setRenderTarget(null); t.dispose(); }); },
    /** Keeps the picture as it is now; it then lies over the new one as far as last.uOld says. */
    hold() {
      if (!last.u.tPic.value) return; old ||= new WebGLRenderTarget(8, 8, { depthBuffer: false }); old.setSize(cw, ch); const was = last.u.uOld.value; last.u.uOld.value = 0; last.u.tOld.value = null; run(last, old); renderer.setRenderTarget(null);
      last.u.tOld.value = old.texture; last.u.uOld.value = 1; return was;
    },
  };
}
