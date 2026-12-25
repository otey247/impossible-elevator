import * as THREE from 'three';

/**
 * Bends a whole world while it is being drawn: the ground curls up ahead of and behind the visitor
 * like a sheet of paper being rolled, and carries everything that stands on it along.
 *
 *   world.bend = new Bend({ across: [1, 0], keep: 4 });
 *   world.bend.ahead = world.bend.behind = 1 / 60;   // rolled round a circle of 60 m
 *
 * Only the picture bends. Walking, collisions, light and shadow all go on in the flat world, so a
 * floor needs no other change. The ground stays level where the visitor stands (or at the doorway the
 * world is seen through), which keeps the way in and out continuous.
 *
 * The bending happens at the end of every vertex shader (added as it is compiled, see `installBend`).
 * A shader drawn far away on purpose, such as a sky, opts out with `defines: { NO_BEND: '' }`.
 */

const GLSL = /* glsl */`
layout(std140) uniform Bend { vec4 bendK; vec4 bendFrom; vec4 bendTall; mat4 bendView; mat4 bendEye; };
vec3 bendPoint(vec3 p) {
  float s = dot(p.xz - bendFrom.xy, bendFrom.zw), level = clamp(s, -bendK.z, bendK.z), k = s > 0.0 ? bendK.x : bendK.y;
  float h = p.y - bendTall.x, along = s - level;
  h = min(h, bendTall.y) + max(h - bendTall.y, 0.0) * bendK.w;
  if (abs(k) > 1e-6) {
    // past the top of the roll the ground runs level again, until both ends meet
    float turn = k * along, a = clamp(turn, -3.1415927, 3.1415927), half_ = sin(a * 0.5);
    along = sin(a) / k - h * sin(a) - clamp((turn - a) / k, -bendK.z, bendK.z);
    h = h * cos(a) + 2.0 * half_ * half_ / k;
  }
  p.xz += bendFrom.zw * (level + along - s);
  return vec3(p.x, bendTall.x + h, p.z);
}
// where the eye is for something standing at foot that thinks it stands upright: use it to turn flat cards to the eye
vec3 eyeFrom(vec3 foot) {
  if (bendK.w <= 0.0) return cameraPosition;
  float s = dot(foot.xz - bendFrom.xy, bendFrom.zw), k = s > 0.0 ? bendK.x : bendK.y, a = clamp(k * (s - clamp(s, -bendK.z, bendK.z)), -3.1415927, 3.1415927);
  vec3 d = cameraPosition - bendPoint(foot); float along = dot(d.xz, bendFrom.zw);
  d.xz += bendFrom.zw * (along * cos(a) + d.y * sin(a) - along);
  return foot + vec3(d.x, d.y * cos(a) - along * sin(a), d.z);
}`;

const MAIN = (points) => /* glsl */`
void main() {
  flatMain();
  if (bendK.w > 0.0) {
    vec4 flat_ = gl_Position;
    vec3 seen = (bendEye * vec4(flat_.x * bendTall.z, flat_.y * bendTall.w, -flat_.w, 1.0)).xyz;
    gl_Position = projectionMatrix * (bendView * vec4(bendPoint(seen), 1.0));
    ${points ? 'gl_PointSize *= clamp(flat_.w / max(gl_Position.w, 0.01), 0.1, 10.0);' : ''}
  }
}`;

/** The way back, for light that is gathered along straight lines through the bent world. */
export const UNBEND = /* glsl */`
  uniform vec4 bendK, bendFrom, bendTall;
  vec3 unbend(vec3 p) {
    if (bendK.w <= 0.0) return p;
    float s = dot(p.xz - bendFrom.xy, bendFrom.zw), h = p.y - bendTall.x, to = s;
    float k = s > 0.0 ? bendK.x : bendK.y, over = s - clamp(s, -bendK.z, bendK.z);
    if (abs(k) > 1e-6 && (abs(over) > 0.0 || h * k > 1.0)) {
      float r = 1.0 / k; vec2 q = vec2(over, r - h);
      to = s - over + atan(q.x * sign(k), q.y * sign(k)) * r; h = r - sign(k) * length(q);
    }
    h = min(h, bendTall.y) + max(h - bendTall.y, 0.0) / bendK.w;
    p.xz += bendFrom.zw * (to - s);
    return vec3(p.x, bendTall.x + h, p.z);
  }`;

const FLOATS = 44;
let gl = null, buffer = null, isOn = false;
const data = new Float32Array(FLOATS);

/** Call once, before anything is drawn. */
export function installBend(renderer) {
  gl = renderer.getContext();
  const shaderSource = gl.shaderSource.bind(gl);
  gl.shaderSource = (shader, src) => {
    // (asking the driver for the shader's type would make it finish all it is compiling, for every shader)
    if (src.includes('gl_Position') && /projectionMatrix\s*\*/.test(src) && !src.includes('#define NO_BEND')) {
      src = src.replace(/void\s+main\s*\(\s*(void)?\s*\)/, `${GLSL}\nvoid flatMain()`) + MAIN(src.includes('gl_PointSize'));
    }
    shaderSource(shader, src);
  };
  buffer = gl.createBuffer();
  gl.bindBuffer(gl.UNIFORM_BUFFER, buffer);
  gl.bufferData(gl.UNIFORM_BUFFER, data, gl.DYNAMIC_DRAW);
  gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, buffer); // three.js leaves binding 0 alone unless a material uses uniform groups
}

/** Draw what follows with this bend (null: flat), as seen by `camera`. */
export function useBend(bend, camera) {
  if (!bend) {
    if (!isOn) return;
    data[3] = 0; // see bendK.w in the shader
  } else {
    bend.k.toArray(data, 0); bend.from.toArray(data, 4); bend.tall.toArray(data, 8);
    data[10] = camera.projectionMatrixInverse.elements[0]; data[11] = camera.projectionMatrixInverse.elements[5];
    camera.matrixWorldInverse.toArray(data, 12); camera.matrixWorld.toArray(data, 28);
  }
  isOn = !!bend;
  gl.bindBuffer(gl.UNIFORM_BUFFER, buffer);
  gl.bufferSubData(gl.UNIFORM_BUFFER, 0, data);
}

const _v = new THREE.Vector3(), _r = new THREE.Matrix4(), _axis = new THREE.Vector3();

export class Bend {
  /**
   * across: the level direction [x, z] in which the ground curls; ahead lies along it, behind the other way
   * keep, top: things up to `keep` metres keep their size, and the tallest, `top`, are lowered as the roll
   *            tightens so that the middle of it stays clear
   * flat: metres each way that stay level; base: height of the ground
   * from: a fixed place [x, z] to bend from, or null to stay level around the visitor
   */
  constructor({ across = [0, -1], keep = 1e6, top = 0, flat = 1.6, base = 0, from = null } = {}) {
    this.ahead = 0; this.behind = 0; // curvature, 1 / metres: positive curls up
    this.flat = flat; this.fixed = from; this.top = top;
    this.k = new THREE.Vector4(); this.from = new THREE.Vector4(0, 0, ...across); this.tall = new THREE.Vector4(base, keep, 0, 0);
  }

  get on() { return Math.abs(this.ahead) + Math.abs(this.behind) > 1e-6; }

  /** This shape, safe from later changes to the world's own. */
  clone() {
    const b = Object.create(Bend.prototype);
    return Object.assign(b, this, { k: this.k.clone(), from: this.from.clone(), tall: this.tall.clone() });
  }

  /** Take up the shape for one drawing of the world, level around `at`. */
  around(at) {
    const most = Math.max(this.ahead, this.behind, 1e-9), keep = this.tall.y, room = Math.max(0.68 / most - keep, 1);
    this.k.set(this.ahead, this.behind, this.flat, this.top > keep ? (1 + ((this.top - keep) / room) ** 4) ** -0.25 : 1);
    this.from.x = this.fixed ? this.fixed[0] : at.x; this.from.y = this.fixed ? this.fixed[1] : at.z;
    return this;
  }

  /** Where a point of the flat world is seen, and how far the ground there has tipped. (the same sum as bendPoint above) */
  point(p) {
    const { k, from, tall } = this, s = (p.x - from.x) * from.z + (p.z - from.y) * from.w, level = Math.min(k.z, Math.max(-k.z, s)), c = s > 0 ? k.x : k.y;
    let h = p.y - tall.x, along = s - level, a = 0;
    h = Math.min(h, tall.y) + Math.max(h - tall.y, 0) * k.w;
    if (Math.abs(c) > 1e-6) {
      const turn = c * along;
      a = Math.min(Math.PI, Math.max(-Math.PI, turn));
      along = Math.sin(a) / c - h * Math.sin(a) - Math.min(k.z, Math.max(-k.z, (turn - a) / c));
      h = h * Math.cos(a) + (2 * Math.sin(a / 2) ** 2) / c;
    }
    p.x += from.z * (level + along - s); p.z += from.w * (level + along - s); p.y = tall.x + h;
    return a;
  }

  /** The same for something rigid, like a doorway: moved and tipped, not curved. */
  matrix(m, target = new THREE.Matrix4()) {
    const a = this.point(_v.setFromMatrixPosition(m));
    _r.makeRotationAxis(_axis.set(-this.from.w, 0, this.from.z), a);
    return target.copy(m).setPosition(0, 0, 0).premultiply(_r).setPosition(_v);
  }
}
