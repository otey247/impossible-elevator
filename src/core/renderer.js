import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

const _frustum = new THREE.Frustum();
const _pm = new THREE.Matrix4();
const _m = new THREE.Matrix4();
const _camPos = new THREE.Vector3();
const NOCLIP = new THREE.Plane(new THREE.Vector3(0, 1, 0), 1e7);

/**
 * Recursive stencil portal renderer.
 *
 * For each level: (1) every visible portal increments the stencil where it is visible,
 * (2) depth is reset to far inside that region, (3) the linked world is rendered from the
 * transformed camera with a clip plane at the destination portal, (4) the region is
 * decremented and given the portal's real depth, (5) the world itself is drawn restricted
 * to the current stencil level. Recursion lets portals be seen through portals.
 */
export class PortalRenderer {
  constructor(renderer) {
    this.renderer = renderer;
    this.maxDepth = 3;
    this.clipPlane = new THREE.Plane().copy(NOCLIP);
    renderer.clippingPlanes = [this.clipPlane];
    renderer.localClippingEnabled = false;
    this.cameras = [];
    this.frame = 0;
    // a mirror's virtual camera has a reflection in it (det < 0), which reverses triangle winding
    // on screen: flip front faces while drawing a reflected world
    this.flip = false;
    const state = renderer.state, setMaterial = state.setMaterial.bind(state);
    state.setMaterial = (material, frontFaceCW, ...rest) => setMaterial(material, this.flip ? !frontFaceCW : frontFaceCW, ...rest);
    // shadow maps are drawn from the lights' own (unreflected) cameras
    const shadowRender = renderer.shadowMap.render.bind(renderer.shadowMap);
    renderer.shadowMap.render = (...args) => { const f = this.flip; this.flip = false; shadowRender(...args); this.flip = f; };
    this.stats = { portals: 0, worlds: 0 };

    this.maskIncr = new THREE.MeshBasicMaterial({
      colorWrite: false, depthWrite: false, depthTest: true, side: THREE.DoubleSide,
      stencilWrite: true, stencilFunc: THREE.EqualStencilFunc, stencilZPass: THREE.IncrementStencilOp,
      stencilFail: THREE.KeepStencilOp, stencilZFail: THREE.KeepStencilOp, stencilWriteMask: 0xff, stencilFuncMask: 0xff,
    });
    this.maskDecr = new THREE.MeshBasicMaterial({
      colorWrite: false, depthWrite: true, depthTest: true, depthFunc: THREE.AlwaysDepth, side: THREE.DoubleSide,
      stencilWrite: true, stencilFunc: THREE.EqualStencilFunc, stencilZPass: THREE.DecrementStencilOp,
      stencilFail: THREE.KeepStencilOp, stencilZFail: THREE.KeepStencilOp, stencilWriteMask: 0xff, stencilFuncMask: 0xff,
    });
    // fullscreen helpers
    const fsGeo = new THREE.BufferGeometry();
    fsGeo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.depthReset = new THREE.Mesh(fsGeo, new THREE.ShaderMaterial({
      vertexShader: 'void main(){ gl_Position = vec4(position.xy, 1.0, 1.0); }',
      fragmentShader: 'void main(){ gl_FragColor = vec4(0.0); }',
      colorWrite: false, depthWrite: true, depthTest: true, depthFunc: THREE.AlwaysDepth,
      stencilWrite: true, stencilFunc: THREE.EqualStencilFunc, stencilWriteMask: 0x00, stencilFuncMask: 0xff,
    }));
    this.depthReset.frustumCulled = false;
    this.fsScene = new THREE.Scene();
    this.fsScene.add(this.depthReset);
    // Near-plane fallback: a full-screen quad used as the portal mask when the eye is inside the portal plane.
    this.fsMask = new THREE.Mesh(fsGeo, null);
    this.fsMask.frustumCulled = false;
    this.fsMaskMatIncr = new THREE.ShaderMaterial({
      vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: 'void main(){ gl_FragColor = vec4(0.0); }',
      colorWrite: false, depthWrite: false, depthTest: false,
      stencilWrite: true, stencilFunc: THREE.EqualStencilFunc, stencilZPass: THREE.IncrementStencilOp, stencilWriteMask: 0xff, stencilFuncMask: 0xff,
    });
    this.fsMaskMatDecr = new THREE.ShaderMaterial({
      vertexShader: 'void main(){ gl_Position = vec4(position.xy, -1.0, 1.0); }',
      fragmentShader: 'void main(){ gl_FragColor = vec4(0.0); }',
      colorWrite: false, depthWrite: true, depthTest: true, depthFunc: THREE.AlwaysDepth,
      stencilWrite: true, stencilFunc: THREE.EqualStencilFunc, stencilZPass: THREE.DecrementStencilOp, stencilWriteMask: 0xff, stencilFuncMask: 0xff,
    });
    this.fsMaskScene = new THREE.Scene();
    this.fsMaskScene.add(this.fsMask);
    [this.fsScene, this.fsMaskScene].forEach((s) => { s.matrixWorldAutoUpdate = false; });
  }

  camFor(level, base) {
    let c = this.cameras[level];
    if (!c) {
      c = new THREE.PerspectiveCamera();
      c.matrixAutoUpdate = false;
      // we set matrixWorld + matrixWorldInverse ourselves; three's own update would strip the
      // reflection out of a mirror's view matrix (it removes camera scale for glTF conformance)
      c.matrixWorldAutoUpdate = false;
      this.cameras[level] = c;
    }
    c.projectionMatrix.copy(base.projectionMatrix);
    c.projectionMatrixInverse.copy(base.projectionMatrixInverse);
    c.near = base.near; c.far = base.far; c.fov = base.fov; c.aspect = base.aspect;
    return c;
  }

  beginFrame() {
    this.frame++;
    this.stats.portals = 0;
    this.stats.worlds = 0;
  }

  /** Render `world` from `camera` (already updated) into the current render target. */
  render(world, camera) {
    const r = this.renderer;
    r.autoClear = false;
    r.clear(true, true, true);
    this.clipPlane.copy(NOCLIP);
    this.renderLevel(world, camera, 0, null);
  }

  renderLevel(world, camera, level, viaPortal) {
    const r = this.renderer;
    this.stats.worlds++;
    _pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_pm);
    const frustum = _frustum.clone();
    _camPos.setFromMatrixPosition(camera.matrixWorld);
    const camPos = _camPos.clone();
    const savedPlane = this.clipPlane.clone();

    if (level < this.maxDepth) {
      for (const p of world.portals) {
        if (!p.isActive()) continue;
        if (level >= p.maxDepth) continue;
        if (viaPortal && p === viaPortal.link) continue; // never look back through the portal we came from
        if (!p.visibleFrom(camera, frustum)) continue;
        this.stats.portals++;
        const close = p.plane.distanceToPoint(camPos) < camera.near * 4 + 0.02 && p.containsProjected(camPos, -0.01);

        // 1. mark visible portal pixels: stencil level -> level+1
        if (close) {
          this.fsMaskMatIncr.stencilRef = level;
          this.fsMask.material = this.fsMaskMatIncr;
          r.render(this.fsMaskScene, camera);
        } else {
          this.maskIncr.stencilRef = level;
          p.maskMesh.material = this.maskIncr;
          r.render(p.maskScene, camera);
        }
        // 2. reset depth inside the portal region
        this.depthReset.material.stencilRef = level + 1;
        r.render(this.fsScene, camera);
        // 3. render the destination
        const vcam = this.camFor(level + 1, camera);
        p.transferMatrix(_m).multiply(camera.matrixWorld);
        vcam.matrix.copy(_m);
        vcam.matrixWorld.copy(_m);
        vcam.matrixWorldInverse.copy(_m).invert();
        const dst = p.link;
        this.clipPlane.copy(dst.plane);
        this.clipPlane.constant += 0.002;
        this.renderLevel(dst.world, vcam, level + 1, p);
        this.clipPlane.copy(savedPlane);
        // 4. restore stencil and write the portal surface depth
        if (close) {
          this.fsMaskMatDecr.stencilRef = level + 1;
          this.fsMask.material = this.fsMaskMatDecr;
          r.render(this.fsMaskScene, camera);
        } else {
          this.maskDecr.stencilRef = level + 1;
          p.maskMesh.material = this.maskDecr;
          r.render(p.maskScene, camera);
        }
      }
    }

    // 5. the world itself
    world.setStencilLevel(level);
    const flipped = camera.matrixWorld.determinant() < 0;
    if (!world.renderedThisFrame) {
      world.renderedThisFrame = true;
      r.shadowMap.needsUpdate = true;
    }
    world.visible = true;
    this.flip = flipped;
    r.render(world.scene, camera);
    this.flip = false;
    r.shadowMap.needsUpdate = false;
  }
}

/* ------------------------------------------------------------------ */

class PortalScenePass extends Pass {
  constructor(portalRenderer, getView) {
    super();
    this.pr = portalRenderer;
    this.getView = getView;
    this.needsSwap = false;
  }
  render(renderer, writeBuffer, readBuffer) {
    const { world, camera } = this.getView();
    renderer.setRenderTarget(this.renderToScreen ? null : readBuffer);
    this.pr.render(world, camera);
  }
}

const FinishShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uVignette: { value: 0.32 },
    uGrain: { value: 0.035 },
    uFade: { value: 0 },
    uFadeColor: { value: new THREE.Color(0, 0, 0) },
    uAberration: { value: 0.0015 },
    uGlitch: { value: 0 },
    uFlash: { value: 0 },
    uResolution: { value: new THREE.Vector2(1, 1) },
    uTint: { value: new THREE.Color(1, 1, 1) },
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform float uTime, uVignette, uGrain, uFade, uAberration, uGlitch, uFlash;
    uniform vec3 uFadeColor, uTint;
    uniform vec2 uResolution;
    varying vec2 vUv;
    float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
    void main(){
      vec2 uv = vUv;
      // glitch: horizontal tearing bands
      if (uGlitch > 0.0) {
        float band = floor(uv.y * 38.0 + floor(uTime * 24.0) * 7.0);
        float h = hash(vec2(band, floor(uTime * 24.0)));
        if (h < uGlitch * 0.45) uv.x += (hash(vec2(band, 3.1)) - 0.5) * 0.12 * uGlitch;
        float block = hash(floor(uv * vec2(14.0, 9.0)) + floor(uTime * 12.0));
        if (block < uGlitch * 0.08) uv = fract(uv + vec2(0.07, -0.03) * block * 10.0);
      }
      vec2 c = uv - 0.5;
      float r2 = dot(c, c);
      float ab = uAberration * (0.6 + r2 * 3.0) + uGlitch * 0.012;
      vec3 col;
      col.r = texture2D(tDiffuse, uv + c * ab).r;
      col.g = texture2D(tDiffuse, uv).g;
      col.b = texture2D(tDiffuse, uv - c * ab).b;
      col *= uTint;
      // vignette
      float vig = smoothstep(0.85, 0.15, r2 * (1.0 + uVignette * 1.6));
      col *= mix(1.0, vig, uVignette * 1.8);
      // grain (display space)
      float g = hash(uv * uResolution + fract(uTime * 13.7) * 100.0) - 0.5;
      col += g * uGrain;
      if (uGlitch > 0.0) {
        float scan = sin(uv.y * uResolution.y * 1.4 + uTime * 60.0) * 0.5 + 0.5;
        col *= 1.0 - uGlitch * 0.25 * scan;
      }
      col = mix(col, vec3(1.0), uFlash);
      col = mix(col, uFadeColor, uFade);
      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

export class PostFX {
  constructor(renderer, portalRenderer, getView) {
    this.renderer = renderer;
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const rt = new THREE.WebGLRenderTarget(size.x, size.y, {
      type: THREE.HalfFloatType,
      depthBuffer: true,
      stencilBuffer: true,
      samples: 4,
    });
    this.composer = new EffectComposer(renderer, rt);
    this.scenePass = new PortalScenePass(portalRenderer, getView);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.55, 0.6, 0.82);
    this.output = new OutputPass();
    this.finish = new ShaderPass(FinishShader);
    this.composer.addPass(this.scenePass);
    this.composer.addPass(this.bloom);
    this.composer.addPass(this.output);
    this.composer.addPass(this.finish);
    this.uniforms = this.finish.uniforms;
    this.bloomTarget = { strength: 0.38, radius: 0.55, threshold: 1.0 };
  }

  setSize(w, h, pr) {
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    this.uniforms.uResolution.value.set(w * pr, h * pr);
  }

  render(dt, t) {
    this.uniforms.uTime.value = t;
    const b = this.bloom, bt = this.bloomTarget;
    const k = 1 - Math.exp(-dt * 3);
    b.strength += (bt.strength - b.strength) * k;
    b.radius += (bt.radius - b.radius) * k;
    b.threshold += (bt.threshold - b.threshold) * k;
    this.composer.render(dt);
  }
}
