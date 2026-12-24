import * as THREE from 'three';

/**
 * The floor's surfaces. Bark and ground read baked colour plus a data map made by surface.js
 * (rg normal, b height, a openness); moss creeps over both wherever the geometry asks for it
 * (vertex colour alpha), filling hollows first so its edge follows the bark and the litter.
 */
const MOSS_PARS = /* glsl */`
  uniform sampler2D uMossC, uMossD;
  float fMoss = 0.0; float fRough = 1.0; float fOpen = 1.0; vec3 fNormalW;
  /** World-space directions in which u and v grow, scaled per metre. */
  void uvFrame(vec3 n, vec3 p, vec2 uv, out vec3 gu, out vec3 gv) {
    vec3 q0 = dFdx(p), q1 = dFdy(p); vec2 s0 = dFdx(uv), s1 = dFdy(uv);
    vec3 a = cross(q1, n), b = cross(n, q0); float det = dot(q0, a); det = abs(det) < 1e-12 ? 1e-12 : det;
    gu = (a * s0.x + b * s1.x) / det; gv = (a * s0.y + b * s1.y) / det;
  }
  vec3 bumped(vec3 n, vec3 t, vec3 b, vec2 e) { return normalize(n * sqrt(max(1.0 - dot(e, e), 0.04)) + t * e.x + b * e.y); }
  vec3 worldNormal(vec3 n) { return normalize((vec4(n, 0.0) * viewMatrix).xyz); }
  /** Lay moss flat on whichever way a surface faces: q in metres, its screen slopes, and its axes. */
  void mossFrame(vec3 n, vec3 p, out vec2 q, out vec4 dq, out vec3 T, out vec3 B) {
    vec3 a = abs(n), px = dFdx(p), py = dFdy(p); // the slopes are taken first, so changing sides leaves no seam
    if (a.y > 0.8 * max(a.x, a.z)) { q = p.xz; dq = vec4(px.xz, py.xz); T = vec3(1.0, 0.0, 0.0); B = vec3(0.0, 0.0, 1.0); }
    else if (a.x > a.z) { q = p.zy; dq = vec4(px.zy, py.zy); T = vec3(0.0, 0.0, 1.0); B = vec3(0.0, 1.0, 0.0); }
    else { q = p.xy; dq = vec4(px.xy, py.xy); T = vec3(1.0, 0.0, 0.0); B = vec3(0.0, 1.0, 0.0); }
    T = normalize(T - n * dot(T, n)); B = normalize(B - n * dot(B, n));
  }
  /** Moss relief (rg slope, b height, a openness) from two turned copies that take turns, so no tile shows. */
  vec4 mossData(vec2 q, vec4 dq, float pick, out float w) {
    const mat2 turn = mat2(0.62, 0.785, -0.785, 0.62);
    vec4 a = textureGrad(uMossD, q, dq.xy, dq.zw), b = textureGrad(uMossD, turn * q * 0.77 + 0.31, dq.xy * 0.77, dq.zw * 0.77);
    w = smoothstep(0.42, 0.58, pick + (b.b - a.b) * 0.35);
    b.rg = ((b.rg * 2.0 - 1.0) * turn) * 0.5 + 0.5;
    return mix(a, b, w);
  }
  /** Moss colour at a spot: dark between the shoots, sunny at the tips, drifting from emerald to gold. */
  vec3 mossColour(vec2 q, vec4 dq, float w, float h, float drift) {
    const mat2 turn = mat2(0.62, 0.785, -0.785, 0.62);
    vec3 c = mix(textureGrad(uMossC, q, dq.xy, dq.zw).rgb, textureGrad(uMossC, turn * q * 0.77 + 0.31, dq.xy * 0.77, dq.zw * 0.77).rgb, w);
    c *= 0.48 + 0.95 * h * h;
    return c * mix(vec3(0.74, 0.98, 0.80), vec3(1.30, 1.16, 0.62), drift);
  }`;

const FINISH = {
  // relief finer than a pixel turns into roughness, otherwise it glitters
  surface: 'vec3 dn = fwidth(fNormalW); roughnessFactor = min(1.0, sqrt(fRough * fRough + 0.4 * dot(dn, dn)));',
  normal: 'normal = normalize((viewMatrix * vec4(fNormalW, 0.0)).xyz);',
  // openness darkens skylight only; the sun keeps its own shadows. Moss catches light on its edges like velvet
  post: /* glsl */`{
    outgoingLight = totalDiffuse * mix(1.0, fOpen, 0.55) + totalSpecular * fOpen + totalEmissiveRadiance;
    float rim = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.0);
    outgoingLight += diffuseColor.rgb * rim * fMoss * (0.05 + uSunCol * canopyGobo(vWPos) * 0.05);
  }`,
};

export function createMaterials(env, T, { relief = true, puddles = [] } = {}) {
  const uniforms = { uMossC: { value: T.mossC }, uMossD: { value: T.mossD } };

  /* ---- bark: uv counts tiles of 2 x 4 m; close up the furrows are traced as real depth ---- */
  const bark = env.patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }), {
    extra: {
      key: `bark|${relief}`,
      uniforms: { ...uniforms, uBarkC: { value: T.barkC }, uBarkD: { value: T.barkD } },
      vpars: 'varying vec2 vBark;', vmain: 'vBark = uv;',
      pars: /* glsl */`varying vec2 vBark; uniform sampler2D uBarkC, uBarkD; ${MOSS_PARS}`,
      map: /* glsl */`{
        vec3 n = worldNormal(vNormal), gu, gv;
        vec2 uv = vBark, s0 = dFdx(uv), s1 = dFdy(uv);
        uvFrame(n, vWPos, uv, gu, gv);
        vec3 toEye = cameraPosition - vWPos; float far = length(toEye); toEye /= far;
        ${relief ? /* glsl */`
        float deep = 0.075 * (1.0 - smoothstep(5.0, 13.0, far)) * smoothstep(0.02, 0.25, dot(n, toEye));
        if (deep > 0.002) {
          vec3 slide = -toEye / max(dot(n, toEye), 0.22) * deep; vec2 step_ = vec2(dot(slide, gu), dot(slide, gv)) / 12.0;
          float z = 0.0, h = textureGrad(uBarkD, uv, s0, s1).b, zp = 0.0, hp = h;
          for (int i = 0; i < 12; i++) {
            if (1.0 - z <= h) break;
            zp = z; hp = h; z += 1.0 / 12.0; uv += step_; h = textureGrad(uBarkD, uv, s0, s1).b;
          }
          float a = hp - (1.0 - zp), b = (1.0 - z) - h; // where the ray crosses, between the last two samples
          uv -= step_ * clamp(b / min(a + b, -1e-4), 0.0, 1.0);
        }` : ''}
        vec4 d = textureGrad(uBarkD, uv, s0, s1); vec3 c = textureGrad(uBarkC, uv, s0, s1).rgb;
        // every trunk drifts between cinnamon and weathered grey over several metres
        vec3 slow = texture2D(uNoiseT, vec2(vBark.x * 0.31 + vWPos.y * 0.012, vBark.y * 0.17)).rgb;
        c = mix(c, vec3(dot(c, vec3(0.33, 0.45, 0.22))) * vec3(1.04, 1.0, 0.95), smoothstep(0.35, 0.75, slow.r) * 0.55) * (0.72 + 0.56 * slow.g);
        diffuseColor.rgb = c * vColor.rgb;
        fOpen = d.a; fRough = mix(0.62, 0.95, d.b);
        fNormalW = bumped(n, normalize(gu), normalize(gv), (d.rg * 2.0 - 1.0) * 1.05);
        if (vColor.a > 0.01) {
          vec2 q; vec4 dq; vec3 T, B; float w; mossFrame(n, vWPos, q, dq, T, B); vec4 m = mossData(q, dq, texture2D(uNoiseT, vec2(vBark.x * 0.9, vBark.y * 1.7)).g, w);
          float want = vColor.a + (slow.g - 0.5) * 0.7 + clamp(n.y, 0.0, 1.0) * vColor.a * 0.5;
          fMoss = smoothstep(0.42, 0.62, want + (m.b - 0.5) * 0.30 - (d.b - 0.5) * 0.24) * smoothstep(0.01, 0.12, vColor.a);
          vec3 mc = mossColour(q, dq, w, m.b, slow.r) * (0.62 + 0.76 * slow.b);
          diffuseColor.rgb = mix(diffuseColor.rgb, mc, fMoss); fRough = mix(fRough, 0.95, fMoss); fOpen = mix(fOpen, m.a, fMoss);
          fNormalW = normalize(mix(fNormalW, bumped(n, T, B, (m.rg * 2.0 - 1.0) * 0.8), fMoss));
        }
      }`,
      ...FINISH,
    },
  });

  /* ---- ground: duff seen at two turns and sizes so it never repeats, moss cushions, wet hollows ---- */
  const nP = Math.max(1, puddles.length);
  const ground = env.patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }), {
    extra: {
      key: `ground|${nP}`,
      uniforms: { ...uniforms, uDuffC: { value: T.duffC }, uDuffD: { value: T.duffD }, uPuddle: { value: puddles.length ? puddles.map((p) => new THREE.Vector3(...p)) : [new THREE.Vector3(0, 0, 0.001)] } },
      pars: /* glsl */`uniform sampler2D uDuffC, uDuffD; uniform vec3 uPuddle[${nP}]; float fWater = 0.0; ${MOSS_PARS}`,
      map: /* glsl */`{
        vec3 n = worldNormal(vNormal), T = vec3(1.0, 0.0, 0.0), B = vec3(0.0, 0.0, 1.0); vec2 p = vWPos.xz;
        const mat2 turn = mat2(0.62, 0.785, -0.785, 0.62);
        vec2 u1 = p / 2.4, u2 = turn * p / 2.95 + 0.37;
        vec3 slow = texture2D(uNoiseT, p * 0.021).rgb, mid = texture2D(uNoiseT, p * 0.093 + 0.4).rgb;
        vec4 d1 = texture2D(uDuffD, u1), d2 = texture2D(uDuffD, u2);
        float w = smoothstep(0.38, 0.62, mid.g + (d2.b - d1.b) * 0.5);
        vec4 d = mix(d1, d2, w); vec3 c = mix(texture2D(uDuffC, u1).rgb, texture2D(uDuffC, u2).rgb, w);
        vec2 e = mix(d1.rg * 2.0 - 1.0, (d2.rg * 2.0 - 1.0) * turn, w);
        c *= mix(vec3(0.80, 0.82, 0.86), vec3(1.22, 1.10, 0.98), slow.g) * 1.12;
        diffuseColor.rgb = c * vColor.rgb;
        fOpen = d.a; fRough = mix(0.74, 0.96, clamp(d.b * 0.7 + mid.r * 0.5, 0.0, 1.0));
        fNormalW = bumped(n, T, B, e);
        vec2 q = p * 0.95; float wm; vec4 dq = vec4(dFdx(q), dFdy(q)), m = mossData(q, dq, mid.r, wm); vec4 m2 = texture2D(uMossD, turn * p * 0.31);
        float cushion = m2.b;
        float want = vColor.a + (mid.g - 0.5) * 0.75 + (cushion - 0.5) * 0.35;
        fMoss = smoothstep(0.44, 0.60, want + (m.b - 0.5) * 0.30 - (d.b - 0.45) * 0.55);
        if (fMoss > 0.001) {
          vec3 mc = mossColour(q, dq, wm, m.b, slow.r * 0.6 + mid.r * 0.5 - 0.1) * (0.55 + 0.75 * cushion);
          diffuseColor.rgb = mix(diffuseColor.rgb, mc, fMoss); fRough = mix(fRough, 0.95, fMoss); fOpen = mix(fOpen, m.a * (0.6 + 0.4 * m2.a), fMoss);
          vec2 me = (m.rg * 2.0 - 1.0) * 0.8 + ((m2.rg * 2.0 - 1.0) * turn) * 0.9;
          fNormalW = normalize(mix(fNormalW, bumped(n, T, B, me * 0.8), fMoss));
        }
        // rain still standing in the low places
        float pool = -0.3; // so that small ones form anywhere, not only where uPuddle asks
        for (int i = 0; i < ${nP}; i++) pool = max(pool, 1.0 - length((p - uPuddle[i].xy) * vec2(1.0, 0.8)) / uPuddle[i].z);
        pool += (mid.g - 0.5) * 1.1 - fMoss * 0.35;
        if (pool > -0.8) pool -= (mix(texture2D(uDuffD, u1, 2.0).b, texture2D(uDuffD, u2, 2.0).b, w) - 0.3) * 0.95; // litter stands out of it (a softer copy: single needles would glitter)
        float damp = smoothstep(-0.2, 0.2, pool); float edge = max(0.03, fwidth(pool) * 0.8); fWater = smoothstep(0.25 - edge, 0.25 + edge, pool);
        diffuseColor.rgb *= 1.0 - 0.35 * damp; fRough = mix(fRough, 0.42, damp * 0.7);
        if (fWater > 0.0) {
          vec2 r = texture2D(uNoiseT, p * 0.9 + uTime * vec2(0.012, 0.009)).rg - 0.5;
          fNormalW = normalize(mix(fNormalW, vec3(r.x * 0.035, 1.0, r.y * 0.035), fWater)); diffuseColor.rgb *= 1.0 - 0.25 * fWater; fRough = mix(fRough, 0.045, fWater); fOpen = mix(fOpen, 1.0, fWater); fMoss *= 1.0 - fWater;
        }
      }`,
      surface: FINISH.surface, normal: FINISH.normal,
      // the sun in a puddle is a glint, not a lamp; and what water mirrors comes from mirrored(), not from the blurred surroundings
      post: `totalSpecular = mix(totalSpecular, min(reflectedLight.directSpecular, vec3(2.4, 2.0, 1.5)), fWater);
        ${FINISH.post}
        if (fWater > 0.0) {
          vec3 vd = normalize(vWPos - cameraPosition), r = reflect(vd, fNormalW);
          outgoingLight = mix(outgoingLight, mirrored(vWPos, r), fWater * (0.06 + 0.94 * pow(1.0 - max(dot(-vd, fNormalW), 0.0), 5.0)));
        }`,
    },
  });

  /* ---- boulders: grey stone under a cap of moss ---- */
  const rock = env.patch(new THREE.MeshStandardMaterial({ roughness: 1 }), {
    extra: {
      key: 'rock', uniforms: { ...uniforms, uBarkD: { value: T.barkD } }, pars: `uniform sampler2D uBarkD; ${MOSS_PARS}`,
      map: /* glsl */`{
        vec3 n = worldNormal(vNormal), T, B; vec2 q; vec4 dq; mossFrame(n, vWPos, q, dq, T, B);
        vec3 a = texture2D(uNoiseT, q * 0.55).rgb, b = texture2D(uNoiseT, q * 2.3).rgb; float w; vec4 m = mossData(q, dq, a.r, w);
        diffuseColor.rgb = vec3(0.105, 0.11, 0.105) * (0.45 + 1.1 * a.r) * (0.6 + 0.8 * b.g); fRough = 0.42 + 0.4 * b.g;
        fNormalW = bumped(n, T, B, (b.rg - 0.5) * 0.7 + (a.rg - 0.5) * 0.6);
        fMoss = smoothstep(0.40, 0.60, n.y * 0.62 + 0.30 + (a.g - 0.5) * 1.0 + (m.b - 0.5) * 0.4);
        diffuseColor.rgb = mix(diffuseColor.rgb, mossColour(q, dq, w, m.b, a.r), fMoss); fRough = mix(fRough, 0.95, fMoss); fOpen = mix(1.0, m.a, fMoss);
        fNormalW = normalize(mix(fNormalW, bumped(n, T, B, (m.rg * 2.0 - 1.0) * 0.8), fMoss));
      }`,
      ...FINISH,
    },
  });

  /* ---- the elevator's own bronze, taken over from the ground up ---- */
  const gate = env.patch(new THREE.MeshStandardMaterial({ color: 0x1c1814, roughness: 0.5, metalness: 0.3 }), {
    extra: {
      key: 'gate', uniforms, pars: MOSS_PARS,
      map: /* glsl */`{
        vec3 n = worldNormal(vNormal), T, B; vec2 q; vec4 dq; mossFrame(n, vWPos, q, dq, T, B);
        vec3 a = texture2D(uNoiseT, q * 0.45).rgb; float w; vec4 m = mossData(q, dq, a.b, w);
        fMoss = smoothstep(0.46, 0.60, 0.50 * exp(-vWPos.y * 1.3) + 0.55 * max(n.y, 0.0) + (a.r - 0.5) * 0.9 + (m.b - 0.5) * 0.4);
        diffuseColor.rgb = mix(diffuseColor.rgb * (0.7 + 0.6 * a.g), mossColour(q, dq, w, m.b, a.b), fMoss); fRough = mix(0.36 + 0.3 * a.g, 0.95, fMoss); fOpen = mix(1.0, m.a, fMoss);
        fNormalW = normalize(mix(n, bumped(n, T, B, (m.rg * 2.0 - 1.0) * 0.8), fMoss));
      }`,
      ...FINISH, surface: `${FINISH.surface} metalnessFactor *= 1.0 - fMoss;`,
    },
  });

  /* ---- everything green ---- */
  const leafy = (map, data, o, p) => env.patch(new THREE.MeshStandardMaterial({ map, normalMap: data, alphaTest: 0.5, alphaToCoverage: true, side: THREE.DoubleSide, vertexColors: true, ...o }), p);
  const under = leafy(T.underC, T.underD, { roughness: 0.5, normalScale: new THREE.Vector2(0.9, 0.9) }, { sway: 'leaf', leaf: 1.5 });
  const maple = leafy(T.underC, T.underD, { roughness: 0.55, normalScale: new THREE.Vector2(0.9, 0.9) }, { sway: 'leaf', leaf: 2.3 });
  const spray = leafy(T.coniferC, T.coniferD, { roughness: 0.55, normalScale: new THREE.Vector2(0.8, 0.8) }, { sway: 'bough', leaf: 1.3 });
  const trees = leafy(T.treesC, T.treesD, { roughness: 0.9, vertexColors: false, normalScale: new THREE.Vector2(0.7, 0.7) }, { billboard: true, leaf: 0.8 });
  return { bark, ground, rock, gate, under, maple, spray, trees };
}
