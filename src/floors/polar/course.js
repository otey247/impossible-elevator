import * as THREE from 'three';
import { ease } from '../../core/moment.js';
import { SHIP } from './layout.js';

/*
 * The course she sails: out of her berth, toward the visitor and over their head, round behind the gate, and home.
 * Everything is a function of the second, so the wake can ask where she was and falling ice where it let go.
 */
export const T = { crack: 2.6, heave: 5.2, free: 8.4, set: 10.5, away: 13, home: 53.5, end: 60 };

const through = (pts) => (x) => { // smooth through [x, y] pairs, without overshoot
  let i = 1; while (i < pts.length - 1 && x > pts[i][0]) i++;
  const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], h = x1 - x0, u = Math.min(1, Math.max(0, (x - x0) / h)), slope = (k) => {
    if (k <= 0 || k >= pts.length - 1) return 0;
    const a = (pts[k][1] - pts[k - 1][1]) / (pts[k][0] - pts[k - 1][0]), b = (pts[k + 1][1] - pts[k][1]) / (pts[k + 1][0] - pts[k][0]); return a * b > 0 ? 2 * a * b / (a + b) : 0;
  }, m0 = slope(i - 1) * h, m1 = slope(i) * h, u2 = u * u, u3 = u2 * u;
  return y0 * (2 * u3 - 3 * u2 + 1) + m0 * (u3 - 2 * u2 + u) + y1 * (3 * u2 - 2 * u3) + m1 * (u3 - u2);
};
const HEIGHT = through([[T.heave + 1, SHIP.y], [T.free - 0.6, SHIP.y + 0.35], [T.free + 0.4, SHIP.y + 0.55], [11.5, 2.7], [14.5, 4.7], [18, 5.5], [24, 7.2], [30, 12.2], [36.5, 18], [42.5, 15], [47.5, 7.0], [T.home, SHIP.y]]);
const SPEED = through([[T.away, 0], [19, 8], [31, 8], [36, 16], [42.5, 16], [49.5, 3.8], [T.home, 0]]);
const N = 600, RUN = new Float32Array(N + 1); // share of the way she has made
{ const dt = (T.home - T.away) / N; for (let i = 1; i <= N; i++) RUN[i] = RUN[i - 1] + SPEED(T.away + (i - 0.5) * dt); for (let i = 1; i <= N; i++) RUN[i] /= RUN[N]; }
const made = (t) => { const f = Math.min(1, Math.max(0, (t - T.away) / (T.home - T.away))) * N, i = Math.min(N - 1, Math.floor(f)); return RUN[i] + (RUN[i + 1] - RUN[i]) * (f - i); };

export class Course {
  /** aim: the visitor she passes over (x, z), and how near to her berth they stand. calm: hardly any roll. */
  constructor(aim, calm = false) {
    this.calm = calm;
    const B = new THREE.Vector2(SHIP.x, SHIP.z), A = new THREE.Vector2(aim.x, aim.z), d = A.clone().sub(B), way = d.length(); d.divideScalar(way);
    const at = (p, f, s) => new THREE.Vector3(p.x + d.x * f - d.y * s, 0, p.y + d.y * f + d.x * s), back = (s) => new THREE.Vector3(SHIP.x - Math.cos(SHIP.yaw) * s, 0, SHIP.z + Math.sin(SHIP.yaw) * s); // s: to starboard; astern of the berth
    this.line = new THREE.CatmullRomCurve3([at(B, 0, 0), at(B, way * 0.33, 0), at(B, way * 0.67, 0), at(A, 0, 0), at(A, 22, 0), at(A, 38, 25), new THREE.Vector3(-54, 0, Math.min(24, A.y + 28)), new THREE.Vector3(-62, 0, -14), back(56), back(24), back(0)], false, 'centripetal');
    this.line.arcLengthDivisions = 400;
    this.length = this.line.getLength();
    // whoever stands close to her sees her pass no lower than anyone else, and she is well up before her bow swings round over them
    this.meets = way; this.lift = Math.max(0, 11 - HEIGHT(T.away + (T.home - T.away) * RUN.findIndex((r) => r * this.length >= way) / N)); this.close = 1 - THREE.MathUtils.smoothstep(aim.near ?? 99, 18, 36);
  }

  height(t, way) {
    const d = (way - this.meets) / 20, { smoothstep } = THREE.MathUtils;
    return HEIGHT(t) + Math.max(this.lift * Math.exp(-d * d) * smoothstep(way, 0, this.meets * 0.8), 6 * this.close * ease(T.free + 0.6, 13.5, t) * (1 - smoothstep(way, this.meets, this.meets + 60)));
  }

  /** Where she is at second t: { x, y, z, yaw, roll, pitch, way (metres run) }. */
  at(t, out = {}) {
    const u = made(t), k = this.calm ? 0.3 : 1; this.line.getPointAt(u, _p); this.line.getTangentAt(Math.min(0.999, Math.max(0.001, u)), _t);
    let run = Math.atan2(-_t.z, _t.x); if (run > 0.3) run -= Math.PI * 2; // she keeps turning the same way, all the way round
    const from = ease(T.free + 1.6, 21, t), to = ease(T.home - 9, T.home - 1, t), last = SHIP.yaw - Math.PI * 2;
    out.yaw = t > 40 ? run + (last - run) * to : SHIP.yaw + (run - SHIP.yaw) * from;
    const work = ease(T.heave - 0.8, T.heave + 1, t) * (1 - ease(T.free, T.free + 3, t)), aloft = ease(T.free, T.free + 5, t) * (1 - ease(T.home - 5, T.home + 0.6, t)), jar = t > T.home ? Math.exp(-(t - T.home) * 1.3) * Math.sin((t - T.home) * 5.2) : 0;
    out.x = _p.x; out.z = _p.z; out.y = this.height(t, u * this.length) + k * (0.10 * work * Math.sin(t * 5.1) * Math.sin(t * 1.3) + 0.35 * aloft * Math.sin(t * 0.83)) - 0.14 * jar;
    out.roll = SHIP.roll * (1 - 0.8 * aloft) + k * (0.055 * work * Math.sin(t * 2.7) + 0.085 * aloft * Math.sin(t * 0.72 + 0.6) + 0.17 * ease(30, 34.5, t) * (1 - ease(40.5, 46, t)) + 0.03 * jar);
    out.pitch = SHIP.pitch + k * (0.02 * work * Math.sin(t * 3.4 + 1) + 0.075 * ease(T.free, 14, t) * (1 - ease(27, 34, t)) + 0.02 * aloft * Math.sin(t * 0.9) - 0.05 * ease(41, 45.5, t) * (1 - ease(49.5, T.home, t)));
    out.way = u * this.length;
    return out;
  }

  /** Where she was after so many metres: { x, y, z, tx, tz } with the direction she went. */
  trail(way, out = {}) {
    const u = Math.min(1, Math.max(0, way / this.length)); let a = 0, b = N; while (b - a > 1) { const m = (a + b) >> 1; if (RUN[m] < u) a = m; else b = m; }
    this.line.getPointAt(u, _p); this.line.getTangentAt(Math.min(0.999, Math.max(0.001, u)), _t);
    out.x = _p.x; out.z = _p.z; out.y = this.height(T.away + (T.home - T.away) * b / N, u * this.length); out.tx = _t.x; out.tz = _t.z; return out;
  }

  frame(t, m) { const p = this.at(t, _o); return m.compose(_p.set(p.x, p.y, p.z), _q.setFromEuler(_e.set(p.roll, p.yaw, p.pitch, 'YXZ')), _s); }
}
const _p = new THREE.Vector3(), _t = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(1, 1, 1), _o = {};
