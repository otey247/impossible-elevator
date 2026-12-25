import * as THREE from 'three';

const FLIP = new THREE.Matrix4().makeRotationY(Math.PI);
const REFLECT = new THREE.Matrix4().makeScale(1, 1, -1);
const _m = new THREE.Matrix4();
const _v = new THREE.Vector3();
const _n = new THREE.Vector3();
const _sphere = new THREE.Sphere();

/**
 * A rectangular window in `world`. Its quad lies on the local XY plane, centred at the
 * origin of `matrix`; local +Z faces the viewer side. When `link` is set, looking into the
 * front of this portal shows the world of `link` as seen out of the front of `link`.
 */
export class Portal {
  constructor(world, matrix, width, height, opts = {}) {
    this.world = world;
    this.matrix = matrix.clone();
    this.width = width;
    this.height = height;
    this.link = null;
    this.name = opts.name || 'portal';
    this.enabled = opts.enabled || (() => true); // function -> bool
    this.maxDepth = opts.maxDepth ?? 3; // how deep recursion through this portal may go
    this.traversable = opts.traversable ?? true;
    this.mirror = !!opts.mirror; // a mirror reflects its own world (link it to itself)
    this.sees = opts.sees || null; // optional occlusion hint: (camPos, portal) -> could this portal be in sight?

    const geo = new THREE.PlaneGeometry(width, height);
    this.maskMesh = new THREE.Mesh(geo, null);
    this.maskMesh.matrixAutoUpdate = false;
    this.maskMesh.matrix.copy(this.matrix);
    this.maskMesh.matrixWorld.copy(this.matrix);
    this.maskMesh.frustumCulled = false;
    this.maskScene = new THREE.Scene();
    this.maskScene.add(this.maskMesh);
    this.maskScene.matrixWorldAutoUpdate = false;

    this.updateDerived();
    world.portals.push(this);
  }

  setMatrix(m) {
    this.matrix.copy(m);
    this.maskMesh.matrix.copy(m);
    this.maskMesh.matrixWorld.copy(m);
    this.updateDerived();
  }

  updateDerived() {
    this.position = new THREE.Vector3().setFromMatrixPosition(this.matrix);
    this.normal = new THREE.Vector3(0, 0, 1).transformDirection(this.matrix).normalize();
    this.inverse = new THREE.Matrix4().copy(this.matrix).invert();
    // plane that keeps the front side (signed distance >= 0 in front)
    this.plane = new THREE.Plane().setFromNormalAndCoplanarPoint(this.normal, this.position);
    this.radius = Math.hypot(this.width, this.height) * 0.5;
  }

  /** Matrix mapping points in this portal's world to the linked world. */
  transferMatrix(target = new THREE.Matrix4()) {
    if (this.mirror) return target.multiplyMatrices(this.matrix, REFLECT).multiply(this.inverse);
    return target.multiplyMatrices(this.link.matrix, FLIP).multiply(this.inverse);
  }

  /** This portal as it stands in its world while that is bent: moved and tipped with the ground it is on. */
  bent(bend) {
    const p = Object.create(this);
    p.matrix = bend.matrix(this.matrix);
    p.sees = null; // written for the flat world
    p.updateDerived();
    return p;
  }

  isActive() { return !!this.link && this.enabled() && this.link.enabled(); }

  /** Visible (front-facing, in frustum) from the camera? */
  visibleFrom(camera, frustum) {
    _v.setFromMatrixPosition(camera.matrixWorld);
    const d = this.plane.distanceToPoint(_v);
    if (d < -0.001) return false;
    if (this.sees && !this.sees(_v, this)) return false;
    _sphere.set(this.position, this.radius);
    return frustum.intersectsSphere(_sphere);
  }

  /** Point (world space of this portal) inside the rectangle when projected to its plane. */
  containsProjected(p, margin = 0) {
    _v.copy(p).applyMatrix4(this.inverse);
    return Math.abs(_v.x) <= this.width * 0.5 + margin && Math.abs(_v.y) <= this.height * 0.5 + margin;
  }

  localPoint(p, target = new THREE.Vector3()) { return target.copy(p).applyMatrix4(this.inverse); }

  /** This portal's rectangle as four world-space corners. */
  corners() {
    const w = this.width / 2, h = this.height / 2;
    return [[-w, -h], [w, -h], [w, h], [-w, h]].map(([x, y]) => new THREE.Vector3(x, y, 0).applyMatrix4(this.matrix));
  }
}

const _e = new THREE.Vector3(), _f = new THREE.Vector3(), _pn = new THREE.Vector3();
/**
 * Exact test: can any part of `portal` be seen from `eye` through the convex `opening`
 * (world-space polygon, e.g. the mouth of a corridor)? Clips the portal rectangle by the
 * pyramid from the eye through the opening.
 */
export function seenThrough(eye, portal, opening) {
  const centre = opening.reduce((a, v) => a.add(v), new THREE.Vector3()).multiplyScalar(1 / opening.length);
  let poly = portal.corners();
  const clip = (n, d) => {
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      const da = n.dot(a) - d, db = n.dot(b) - d;
      if (da >= 0) out.push(a);
      if ((da >= 0) !== (db >= 0)) out.push(a.clone().lerp(b, da / (da - db)));
    }
    poly = out;
  };
  for (let i = 0; i < opening.length && poly.length; i++) {
    const a = opening[i], b = opening[(i + 1) % opening.length];
    _pn.crossVectors(_e.subVectors(a, eye), _f.subVectors(b, eye)).normalize();
    if (_pn.dot(centre) - _pn.dot(eye) < 0) _pn.negate();
    clip(_pn.clone(), _pn.dot(eye));
  }
  if (poly.length) { // and only the part beyond the opening counts
    _pn.crossVectors(_e.subVectors(opening[1], opening[0]), _f.subVectors(opening[2], opening[0])).normalize();
    if (_pn.dot(eye) - _pn.dot(opening[0]) > 0) _pn.negate();
    clip(_pn.clone(), _pn.dot(opening[0]));
  }
  return poly.length > 0;
}

/** Link two portals both ways. */
export function linkPortals(a, b) {
  a.link = b;
  b.link = a;
}

export { FLIP };
