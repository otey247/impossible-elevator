import * as THREE from 'three';

/**
 * Gets floors ready before anybody sees them, and lets go of what nobody has seen for a while.
 *
 * Shaders are compiled in the background from the start, one floor after another, so that no doors open onto a
 * picture that stands still. Images are sent to the graphics card only when a ride to their floor begins, a few a
 * frame, and are given back once the visitor has been elsewhere for a while: all floors at once would be more than
 * a phone can hold. The images themselves stay in the page, so a floor can always be made ready again.
 */
const KEEP = 25; // seconds a floor out of sight keeps its images
const PER_FRAME = 2; // images sent in one frame

export class Warmer {
  /** worlds: the floors. car: the world of the car itself, which is always at hand. */
  constructor({ renderer, post, camera, worlds, car }) {
    Object.assign(this, { renderer, post, camera, worlds, car });
    this.compiled = new Set(); // worlds whose shaders are ready
    this.shown = new Set(); // worlds whose images and shapes are on the graphics card too
    this.queue = [...worlds]; // still to be compiled, in no hurry
    this.wanted = []; // to be made ready now
    this.busy = null; // the one being compiled
    this.images = null; // those still to be sent
    this.eye = new THREE.PerspectiveCamera(120, 1, 0.05, 6000);
    this.next = 0; // when to look for floors to let go
  }

  /** Somebody is on the way to this world: it comes first. */
  want(world) {
    this.wanted = [world, ...neighbours(world)].filter((w) => !this.shown.has(w));
    this.images = null;
  }

  ready(world) { return this.shown.has(world); }

  /** Start compiling a world's shaders. Where the browser can, this happens beside everything else. */
  _compile(world) {
    const r = this.renderer, before = r.getRenderTarget();
    r.setRenderTarget(this.post.scene); // shaders depend on what they draw into
    const materials = r.compile(world.scene, this.camera);
    r.setRenderTarget(before);
    this.busy = { world, waiting: [...materials], since: performance.now() };
  }

  _step(world) {
    if (!this.compiled.has(world)) { if (!this.busy) this._compile(world); return; }
    // images, then everything else the first picture of a floor needs: one picture, too small to take any time
    this.images ??= texturesOf(this.renderer, world);
    for (let i = 0; i < PER_FRAME && this.images.length; i++) this.renderer.initTexture(this.images.pop());
    if (this.images.length) return;
    this.images = null;
    this._glance(world);
    this.shown.add(world);
    world.seenAt = performance.now() / 1000; // from now on its images are let go like any other's
  }

  _glance(world) {
    const r = this.renderer, { scene } = this.post, at = world.landing?.anchor, before = r.getRenderTarget(), auto = r.autoClear;
    const tiny = new THREE.WebGLRenderTarget(8, 8, { type: THREE.HalfFloatType, depthBuffer: true, stencilBuffer: true, samples: scene.samples, count: scene.textures.length });
    if (at) this.eye.position.set(0, 1.6, -2.5).applyMatrix4(at); else this.eye.position.set(0, 1.6, 1.4);
    this.eye.updateMatrixWorld();
    world.setStencilLevel(0);
    r.shadowMap.needsUpdate = true; r.autoClear = true;
    r.setRenderTarget(tiny); r.render(world.scene, this.eye); r.setRenderTarget(before);
    r.shadowMap.needsUpdate = false; r.autoClear = auto;
    tiny.dispose();
  }

  /** Once a frame. `here`: worlds that must stay as they are (where the visitor is, and what the car opens onto). */
  update(here) {
    const now = performance.now() / 1000;
    if (this.busy) {
      const { world, waiting, since } = this.busy, props = this.renderer.properties;
      this.busy.waiting = waiting.filter((m) => props.get(m).currentProgram?.isReady() === false);
      if (!this.busy.waiting.length || performance.now() - since > 20000) { this.compiled.add(world); this.busy = null; }
    }
    this.wanted = this.wanted.filter((w) => !this.shown.has(w));
    if (this.wanted.length) this._step(this.wanted[0]);
    else if (!this.busy) {
      this.images = null;
      this.queue = this.queue.filter((w) => !this.compiled.has(w));
      if (this.queue.length) this._compile(this.queue[0]);
    }
    for (const w of this.worlds) if (w.visible) { w.visible = false; w.seenAt = now; this.compiled.add(w); this.shown.add(w); }
    if (now > this.next) { this.next = now + 3; this._letGo(now, here); }
  }

  _letGo(now, here) {
    const near = new Set([...here, ...here.flatMap(neighbours), ...this.wanted]);
    const old = this.worlds.filter((w) => w.seenAt && !near.has(w) && now - w.seenAt > KEEP);
    if (!old.length) return;
    const used = new Set([this.car, ...this.worlds.filter((w) => !old.includes(w))].flatMap((w) => texturesOf(this.renderer, w)));
    for (const w of old) {
      for (const t of texturesOf(this.renderer, w)) if (!used.has(t)) t.dispose(); // three.js sends it again when it is next drawn
      w.seenAt = 0;
      this.shown.delete(w);
    }
  }
}

const neighbours = (world) => world.portals.filter((p) => p.link && p.link.world.floor && p.link.world !== world).map((p) => p.link.world);

/** Every image a world's surfaces use (not what was drawn at run time: that could not be sent again). */
function texturesOf(renderer, world) {
  const found = new Set();
  const add = (t) => { if (t?.isTexture && !t.isRenderTargetTexture && !t.isDepthTexture && t.image && t.version > 0) found.add(t); };
  for (const m of world.materials) {
    for (const k in m) if (m[k]?.isTexture) add(m[k]);
    const uniforms = renderer.properties.get(m).uniforms ?? m.uniforms ?? {};
    for (const k in uniforms) { const v = uniforms[k]?.value; if (Array.isArray(v)) v.forEach(add); else add(v); }
  }
  return [...found];
}
