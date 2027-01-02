// Shadows of what stands still. The sun's own shadow picture (world.js) only covers the gear; here the buildings, vehicles and masts around it are seen once more from
// the sun, in a wider picture, and from the strongest fixed lamps, in one picture with a tile for each. They are drawn again only when something has changed: the sun
// has moved on, gear was put down, another place. Every material reads them (see `hazy` in materials.js), so they look the same on the ground, on walls and on gear.
import { DepthTexture, DoubleSide, LinearFilter, Matrix4, OrthographicCamera, PerspectiveCamera, RedFormat, Scene, ShaderMaterial, Vector3, WebGLRenderTarget } from '/vendor/three/three.min.mjs';
import { CASTS, shared } from './materials.js';

const SUN = 5, LAMP = 6, HALF = 105, WIDE = 132; // layers: what the sun and what the lamps see; metres around the gear; opening angle of a lamp
export function createShades(renderer, scene, isGear) {
  const flat = new ShaderMaterial({ side: DoubleSide, vertexShader: 'void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: 'void main(){ gl_FragColor = vec4(1.0); }' });
  const sheet = () => { const t = new WebGLRenderTarget(4, 4, { format: RedFormat, minFilter: LinearFilter, magFilter: LinearFilter }); t.depthTexture = new DepthTexture(4, 4); Object.assign(t.depthTexture, { compareFunction: 515, minFilter: LinearFilter, magFilter: LinearFilter }); return t; };
  const far = sheet(), cast = sheet(), sunCam = new OrthographicCamera(-HALF, HALF, HALF, -HALF, 1, 420), lampCam = new PerspectiveCamera(WIDE, 1, 0.9, 160), half = new Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1), was = new Vector3(), at = new Vector3();
  sunCam.layers.set(SUN); lampCam.layers.set(LAMP); shared.tFar.value = far.depthTexture; shared.tCast.value = cast.depthTexture;
  /** Who throws a shadow here: everything solid that does not move by itself. Gear has its own picture from the sun. */
  // The same things in a scene of its own: three.js keeps the lights by scene, and a picture without lights would make it build the other shadows' shaders again
  const copy = new Scene(); copy.children = scene.children; copy.matrixWorldAutoUpdate = false; copy.overrideMaterial = flat;
  const hosts = new Set(); // groups that hold them; what is far from the camera may be switched off right now, but it still throws its shadow
  function mark() { hosts.clear(); scene.traverse((m) => { if (!m.isMesh) return; const q = m.material, solid = m.visible && !m.isSkinnedMesh && !m.isInstancedMesh && !q.transparent && !q.isShaderMaterial && q.visible && !(q.moves?.value) && m.geometry.attributes.position.count < 4e5; let site = false, gear = false; for (let p = m; p; p = p.parent) { if (p.userData.site) site = true; if (isGear(p)) gear = true; } m.layers.disable(SUN); m.layers.disable(LAMP); if (solid && site) { m.layers.enable(SUN); for (let p = m.parent; p; p = p.parent) hosts.add(p); } if (solid && (site || gear)) m.layers.enable(LAMP); }); }
  function look(cam, target, x, y, size) {
    const off = [...hosts].filter((g) => !g.visible); for (const g of off) g.visible = true;
    const map = renderer.shadowMap, due = map.needsUpdate, old = renderer.getRenderTarget(), auto = renderer.autoClear; map.needsUpdate = false; renderer.autoClear = true; scene.updateMatrixWorld(); target.viewport.set(x, y, size, size); target.scissor.set(x, y, size, size); target.scissorTest = true;
    renderer.setRenderTarget(target); renderer.render(copy, cam); renderer.setRenderTarget(old); for (const g of off) g.visible = false; map.needsUpdate = due; renderer.autoClear = auto;
    return new Matrix4().copy(half).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
  }
  // Cleared at once: a shadow picture that nothing was ever drawn into may not be read, not even where it does not count
  const fit = (t, w) => { if (t.width === w) return; t.setSize(w, w); t.viewport.set(0, 0, w, w); t.scissorTest = false; const old = renderer.getRenderTarget(), auto = renderer.autoClear; renderer.setRenderTarget(t); renderer.clear(); renderer.setRenderTarget(old); renderer.autoClear = auto; }; let lamps = [], due = [], marked = false;
  return {
    /** Sizes of the two pictures. */
    size(sun, lamp) { if (far.width !== sun) { fit(far, sun); was.set(0, 0, 0); } if (cast.width !== lamp * 2) { fit(cast, lamp * 2); due = lamps.map((_, i) => i); } shared.uFarP.value.y = 1 / sun; shared.uFarP.value.w = 1 / (lamp * 2); },
    /** Something has changed: other lamps, or gear in another spot. lamps: { at (on the map), to }, origin: where the map lies. */
    change(list, origin) { marked = false; lamps = list.slice(0, CASTS).map((l) => ({ at: new Vector3(...l.at).add(origin), to: new Vector3(...l.to) })); due = lamps.map((_, i) => i); was.set(0, 0, 0); },
    /** Before a picture. dir: towards the sun or moon, strong: whether it throws shadows at all, night: whether lamps are on. all: at once instead of one by one. */
    update(dir, strong, night, all = false) {
      shared.uFarP.value.x = strong ? 1 : 0; const sun = strong && was.distanceToSquared(dir) > 1.4e-5; if (!sun && !(night && due.length)) return; if (!marked) { mark(); marked = true; }
      if (sun) { was.copy(dir); sunCam.position.copy(dir).multiplyScalar(210); sunCam.up.set(0, 1, 0); if (Math.abs(dir.y) > 0.98) sunCam.up.set(0, 0, 1); sunCam.lookAt(0, 0, 0); sunCam.updateMatrixWorld(); shared.uFarM.value.copy(look(sunCam, far, 0, 0, far.width)); }
      if (night) do { const i = due.shift(); if (i === undefined) break; const l = lamps[i], s = cast.width / 2; lampCam.position.copy(l.at); lampCam.up.set(0, 1, 0); lampCam.lookAt(at.copy(l.at).add(l.to)); lampCam.updateMatrixWorld(); shared.uCastM.value[i].copy(look(lampCam, cast, (i & 1) * s, (i >> 1) * s, s)); } while (all);
    },
  };
}
