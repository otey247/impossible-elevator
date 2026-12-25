import * as THREE from 'three';
import { settings } from '../../core/settings.js';

/*
 * The aurora, painted into a round picture of the whole sky.
 *
 * Curtains hang 100 km up and hundreds of kilometres away, so nobody can walk around them: one
 * picture (zenith in the middle, horizon at the rim) serves the sky, its reflection in the ice,
 * the haze and the snow light, however many doorways it is seen through. Each curtain is a sheet
 * of glowing air that follows a folded path over the map; a sheet seen edge-on is longer to look
 * through and therefore brighter, which is what draws the bright rims of real folds. Several
 * sheets side by side give it depth. The strokes are spread over a dozen frames and the last two
 * finished pictures are cross-faded, so it costs next to nothing.
 */

// paths in kilometres on the ground map (x right, z toward the viewer), seen from the origin
const CURTAINS = [
  // the great band: up from the horizon beyond the ship, sweeping left, then back across the zenith
  { pts: [[760, -1150], [420, -800], [120, -500], [-170, -375], [-330, -270], [-400, -90], [-170, -60], [-40, -100], [120, -128], [330, -60], [640, 120]], k: 1.0, thick: 11, seed: 1.7, base: 102, tall: 1.0, shells: 7 },
  // a quiet arc low over the sea ice, straight ahead
  { pts: [[-1700, -500], [-900, -930], [-300, -1010], [200, -940], [620, -1090], [1100, -900], [1800, -300]], k: 0.62, thick: 16, seed: 4.1, base: 100, tall: 1.25, shells: 5 },
  // its fainter twin behind the great band
  { pts: [[-1000, -120], [-560, -420], [-240, -560], [60, -640], [330, -560], [700, -640]], k: 0.5, thick: 14, seed: 8.3, base: 106, tall: 1.5, shells: 4 },
  // over the left wall
  { pts: [[-1000, 560], [-600, 270], [-400, 40], [-390, -170], [-560, -420], [-700, -760]], k: 0.5, thick: 16, seed: 21.4, base: 104, tall: 1.1, shells: 4 },
  // over the gate, for those who turn round
  { pts: [[860, -160], [420, 170], [120, 210], [-160, 330], [-420, 270], [-900, 480]], k: 0.7, thick: 9, seed: 12.9, base: 102, tall: 1.1, shells: 6 },
  { pts: [[-1300, 500], [-500, 860], [100, 760], [700, 980], [1500, 400]], k: 0.45, thick: 18, seed: 17.2, base: 100, tall: 1.3, shells: 4 },
];
const SLOTS = 10;

export class AuroraSky {
  constructor(renderer, U, quality) {
    this.renderer = renderer; this.U = U;
    const size = quality === 'low' ? 768 : 1024;
    const rt = (type, mips) => {
      const t = new THREE.WebGLRenderTarget(size, size, { type, depthBuffer: false, generateMipmaps: mips, minFilter: mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter, magFilter: THREE.LinearFilter });
      return t;
    };
    this.sum = rt(THREE.HalfFloatType, false);
    this.pictures = [0, 1, 2].map(() => rt(THREE.UnsignedByteType, true));
    U.uAurA.value = this.pictures[0].texture; U.uAurB.value = this.pictures[1].texture;
    this.camera = new THREE.Camera();
    this.jobs = [];
    CURTAINS.forEach((c, i) => {
      const n = quality === 'high' ? c.shells : Math.ceil(c.shells * 0.6);
      for (let s = 0; s < n; s++) { const w = n > 1 ? (s / (n - 1)) * 2 - 1 : 0; this.jobs.push([i, w, Math.exp(-w * w * 2.2)]); }
      const tot = this.jobs.filter((j) => j[0] === i).reduce((a, j) => a + j[2], 0);
      this.jobs.forEach((j) => { if (j[0] === i) j[2] /= tot; });
    });
    this.next = 0; this.back = 2; this.clock = 0; this.started = false;
    this._sheet(quality === 'high' ? 900 : 560);
    this._encoder();
  }

  _sheet(n) {
    const pos = [], idx = [], rows = 9;
    for (let i = 0; i <= n; i++) for (let j = 0; j <= rows; j++) pos.push(i / n, Math.pow(j / rows, 1.7), 0);
    for (let i = 0; i < n; i++) for (let j = 0; j < rows; j++) { const a = i * (rows + 1) + j, b = a + rows + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uC: { value: Array.from({ length: SLOTS }, () => new THREE.Vector2()) }, uN: { value: 4 }, uT: { value: 0 }, uP: { value: new THREE.Vector4() }, uQ: { value: new THREE.Vector4() } },
      vertexShader: /* glsl */`
        uniform vec2 uC[${SLOTS}]; uniform float uN, uT; uniform vec4 uP, uQ; // uP: thickness, seed, base, height   uQ: sheet offset, weight, strength
        varying float vL, vH; varying vec3 vDir; varying vec2 vNrm; varying float vEnds;
        float h1(float p){ p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
        float n1(float x){ float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(h1(i), h1(i + 1.0), f); }
        vec2 cp(int i){ return uC[clamp(i, 0, int(uN) - 1)]; }
        vec2 path(float u){
          float s = clamp(u, 0.0, 1.0) * (uN - 1.0); int i = int(min(floor(s), uN - 2.0)); float t = s - float(i), t2 = t * t, t3 = t2 * t;
          vec2 a = cp(i - 1), b = cp(i), c = cp(i + 1), d = cp(i + 2);
          return 0.5 * (2.0 * b + (c - a) * t + (2.0 * a - 5.0 * b + 4.0 * c - d) * t2 + (3.0 * b - a - 3.0 * c + d) * t3);
        }
        // folds: each scale pushes the sheet sideways and along itself, so big ones roll over into curls
        vec2 folded(float u, out float l){
          vec2 p = path(u), t = normalize(path(u + 0.004) - path(u - 0.004)), n = vec2(-t.y, t.x);
          float near = clamp(length(p) / 420.0, 0.30, 1.35);
          l = u * (uN - 1.0) * 130.0;
          float a1 = l * 0.021 + 3.0 * n1(l * 0.006 + uP.y) + uT * 0.020, a2 = l * 0.058 + 4.0 * n1(l * 0.017 + uP.y * 3.0) - uT * 0.034, a3 = l * 0.17 + 5.0 * n1(l * 0.05 - uT * 0.02) + uT * 0.07;
          float m1 = 0.4 + 1.2 * n1(l * 0.011 + uP.y * 5.0 + uT * 0.006), m2 = smoothstep(0.25, 0.9, n1(l * 0.013 + uP.y * 7.0 - uT * 0.008)), m3 = smoothstep(0.35, 0.95, n1(l * 0.03 + uP.y + uT * 0.012));
          return p + near * (m1 * 34.0 * (n * sin(a1) + t * 0.55 * cos(a1)) + m2 * 17.0 * (n * sin(a2) + t * 1.10 * cos(a2)) + m3 * 5.0 * (n * sin(a3) + t * 1.0 * cos(a3)));
        }
        void main(){
          float l, l2, u = position.x, e = 0.0012;
          vec2 p = folded(u, l), t = folded(u + e, l2) - folded(u - e, l2); t = normalize(t + 1e-6);
          vec2 n = vec2(-t.y, t.x);
          float near = clamp(length(p) / 420.0, 0.35, 1.6);
          p += (n + t * 1.6 * sin(l * 0.09 + uQ.x * 2.0)) * uQ.x * uP.x * near; // no two sheets fold in quite the same place
          float tall = uP.w * (0.55 + 0.9 * n1(l * 0.013 + uP.y * 2.0 - uT * 0.02));
          float h = uP.z - 6.0 + 5.0 * (n1(l * 0.03 + uP.y) - 0.5) + position.y * 210.0 * tall;
          p += (h - 100.0) * vec2(0.03, 0.13);  // field lines lean, so rays meet a little south of overhead
          vec3 w = vec3(p.x, h, p.y); vDir = normalize(w);
          vL = l + uQ.x * 2.4; vH = position.y; vNrm = n; vEnds = smoothstep(0.0, 0.10, u) * smoothstep(1.0, 0.88, u);
          float r = 1.0 - asin(vDir.y) / 1.5707963;
          gl_Position = vec4(normalize(p) * r * 0.984, 0.0, 1.0);
        }`,
      fragmentShader: /* glsl */`
        uniform float uT; uniform vec4 uP, uQ;
        varying float vL, vH; varying vec3 vDir; varying vec2 vNrm; varying float vEnds;
        float h1(float p){ p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
        float n1(float x){ float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(h1(i), h1(i + 1.0), f); }
        void main(){
          float l = vL, fw = fwidth(l) + 1e-4, sd = uP.y * 13.0;
          // rays: columns of falling electrons, bunched in groups, finer ones only where they can be resolved
          float g = n1(l * 0.045 + sd - uT * 0.05), a = n1(l * 0.22 + sd + uT * 0.11), b = n1(l * 0.85 - uT * 0.20 + sd), c = n1(l * 2.9 + uT * 0.33);
          float fb = smoothstep(1.1, 0.25, fw * 0.85), fc = smoothstep(1.1, 0.25, fw * 2.9);
          float rays = 0.30 + 1.05 * a * a + (0.95 * b * b * b - 0.12) * fb + (0.55 * c * c * c - 0.08) * fc;
          float lively = 0.28 + 1.05 * smoothstep(0.22, 0.85, g) + 0.5 * smoothstep(0.6, 0.95, n1(l * 0.016 + sd * 0.3 + uT * 0.022));
          // how the glow falls off with height: a crisp lower hem, green body, thin violet crown
          float v = vH, k = 0.7 + 0.6 * a;
          float hem = smoothstep(0.02 * b, 0.05 + 0.07 * (1.0 - a) + 0.002 * uP.x, v);
          float green = hem * (exp(-v * 7.5 / k) + 0.34 * exp(-v * 2.9 / k)) * smoothstep(1.0, 0.6, v);
          float crown = smoothstep(0.10, 0.42, v) * exp(-v * 1.9) * smoothstep(1.0, 0.65, v);
          float pink = hem * exp(-v * 34.0) * smoothstep(0.55, 0.95, g);
          vec3 col = green * mix(vec3(0.07, 1.0, 0.36), vec3(0.04, 0.74, 0.50), smoothstep(0.08, 0.45, v)) + crown * vec3(0.34, 0.11, 0.52) * 0.42 + pink * vec3(0.95, 0.22, 0.62) * 0.8;
          float through = min(1.0 / max(abs(dot(vNrm, vDir.xz)), 0.001), 3.6); // longer path through a sheet seen edge-on
          gl_FragColor = vec4(col * rays * lively * vEnds * through * uQ.y * uQ.z, 1.0);
        }`,
      transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendEquation: THREE.AddEquation, depthTest: false, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    });
    const m = new THREE.Mesh(g, this.mat); m.frustumCulled = false;
    this.scene = new THREE.Scene(); this.scene.add(m);
  }

  _encoder() {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.enc = new THREE.ShaderMaterial({
      uniforms: { tSum: { value: this.sum.texture }, uTexel: { value: 0.75 / this.sum.width } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      // four taps smooth sheets that are seen edge-on and thinner than a pixel; square root coding keeps the
      // faint veils free of steps in eight bits
      fragmentShader: `varying vec2 vUv; uniform sampler2D tSum; uniform float uTexel; float h(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
        void main(){ vec2 e = vec2(uTexel, uTexel * 0.45); vec3 c = (texture2D(tSum, vUv + e.xy).rgb + texture2D(tSum, vUv + vec2(-e.y, e.x)).rgb + texture2D(tSum, vUv - e.xy).rgb + texture2D(tSum, vUv + vec2(e.y, -e.x)).rgb) * 0.25; c /= 1.0 + 0.36 * max(c.g, max(c.r, c.b)); gl_FragColor = vec4(sqrt(c / 3.0) + (h(gl_FragCoord.xy) - 0.5) / 255.0, 1.0); }`,
      depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false,
    });
    const m = new THREE.Mesh(g, this.enc); m.frustumCulled = false;
    this.encScene = new THREE.Scene(); this.encScene.add(m);
  }

  _begin(time) { this.mat.uniforms.uT.value = time; this.renderer.setRenderTarget(this.sum); this.renderer.setClearColor(0x000000, 1); this.renderer.clear(true, false, false); this.next = 0; }
  _paint(count) {
    const r = this.renderer, u = this.mat.uniforms;
    r.setRenderTarget(this.sum);
    for (; count > 0 && this.next < this.jobs.length; count--) {
      const [i, w, k] = this.jobs[this.next++], c = CURTAINS[i];
      for (let j = 0; j < SLOTS; j++) u.uC.value[j].fromArray(c.pts[Math.min(j, c.pts.length - 1)]);
      u.uN.value = c.pts.length; u.uP.value.set(c.thick, c.seed, c.base, c.tall); u.uQ.value.set(w, k, c.k, 0);
      r.render(this.scene, this.camera);
    }
  }
  _finish() { this.renderer.setRenderTarget(this.pictures[this.back]); this.renderer.render(this.encScene, this.camera); }

  /** Call once a frame while the sky may be in view. */
  update(dt) {
    const r = this.renderer, keep = r.getRenderTarget(), auto = r.autoClear, alpha = r.getClearAlpha(); r.getClearColor(_c); r.autoClear = false;
    this.clock += dt * (settings.calm ? 0.35 : 1);
    if (!this.started) { // first sight: paint the two pictures the cross-fade starts from
      this.started = true;
      for (const [slot, t] of [[0, this.clock - STEP], [1, this.clock]]) { this._begin(t); this._paint(99); this.back = slot; this._finish(); }
      this.back = 2; this.from = this.clock; this._begin(this.clock + STEP);
    }
    this._paint(Math.max(2, Math.ceil(this.jobs.length / 14)));
    const f = (this.clock - this.from) / STEP;
    if (f >= 1 && this.next >= this.jobs.length) {
      this._finish();
      const [a, b, c] = this.order || [0, 1, 2]; this.order = [b, c, a]; this.back = a;
      this.U.uAurA.value = this.pictures[b].texture; this.U.uAurB.value = this.pictures[c].texture;
      this.from = this.clock; this._begin(this.clock + STEP); this.U.uAurMix.value = 0;
    } else this.U.uAurMix.value = Math.min(1, f);
    r.setRenderTarget(keep); r.autoClear = auto; r.setClearColor(_c, alpha);
  }
}
const STEP = 0.5; // seconds between pictures
const _c = new THREE.Color();
