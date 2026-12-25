import * as THREE from 'three';
import { createIdMaterial } from './post.js';
import { useBend } from './bend.js';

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
    // shadow maps are drawn from the lights' own (unreflected) cameras, of the world as it is before it bends
    const shadowRender = renderer.shadowMap.render.bind(renderer.shadowMap);
    renderer.shadowMap.render = (lights, scene, camera) => {
      if (!renderer.shadowMap.needsUpdate && !renderer.shadowMap.autoUpdate) return;
      const f = this.flip;
      this.flip = false; useBend(null);
      shadowRender(lights, scene, camera);
      this.flip = f; useBend(this.bend, camera);
    };
    this.bend = null; // how the world being drawn is bent (see bend.js)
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
    // each world drawn this frame is noted here, and stamps its id on the pixels it covers (see post.js)
    this.records = [];
    this.recordIds = true;
    this.idMat = createIdMaterial();
    const idQuad = new THREE.Mesh(fsGeo, this.idMat);
    idQuad.frustumCulled = false;
    this.idScene = new THREE.Scene();
    this.idScene.add(idQuad);
    [this.fsScene, this.fsMaskScene, this.idScene].forEach((s) => { s.matrixWorldAutoUpdate = false; });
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
    this.records.length = 0;
    this.renderLevel(world, camera, 0, null, new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld));
    useBend(null);
  }

  /** `at`: the spot around which this world stays level when it bends: the visitor, or the doorway it is seen through. */
  renderLevel(world, camera, level, viaPortal, at) {
    const r = this.renderer;
    this.stats.worlds++;
    _pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_pm);
    const frustum = _frustum.clone();
    _camPos.setFromMatrixPosition(camera.matrixWorld);
    const camPos = _camPos.clone();
    const savedPlane = this.clipPlane.clone();
    // the bend belongs to the world, but its shape to this one view of it
    const bend = world.bend?.on ? world.bend.around(at).clone() : null;
    world.cullable(!bend);

    if (level < this.maxDepth) {
      for (const portal of world.portals) {
        if (!portal.isActive()) continue;
        const p = bend ? portal.bent(bend) : portal;
        if (level >= p.maxDepth) continue;
        if (viaPortal && portal === viaPortal.link) continue; // never look back through the portal we came from
        if (!p.visibleFrom(camera, frustum)) continue;
        this.stats.portals++;
        const close = p.plane.distanceToPoint(camPos) < camera.near * 4 + 0.02 && p.containsProjected(camPos, -0.01);

        // 1. mark visible portal pixels: stencil level -> level+1
        useBend(bend, camera);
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
        this.renderLevel(dst.world, vcam, level + 1, portal, portal.mirror ? at : dst.position);
        this.clipPlane.copy(savedPlane);
        useBend(bend, camera);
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
    this.bend = bend;
    useBend(bend, camera);
    r.render(world.scene, camera);
    this.flip = false;
    this.bend = null;
    r.shadowMap.needsUpdate = false;
    if (this.recordIds) {
      // deeper worlds get higher ids, so the nearer world's stamp never replaces theirs
      const deep = Math.min(level, 4); // ids run to 40; the far end of a hall of mirrors shares the last few
      const id = deep * 8 + Math.min(8, this.records.filter((x) => Math.min(x.level, 4) === deep).length + 1);
      this.records.push({ id, level, world, matrixWorld: camera.matrixWorld.clone(), bend, plane: new THREE.Vector4(...(viaPortal ? [...viaPortal.link.plane.normal, viaPortal.link.plane.constant] : [0, 0, 0, 0])) });
      this.clipPlane.copy(NOCLIP);
      this.idMat.stencilRef = level;
      this.idMat.uniforms.uId.value = id;
      r.render(this.idScene, camera);
      this.clipPlane.copy(savedPlane);
    }
  }
}
