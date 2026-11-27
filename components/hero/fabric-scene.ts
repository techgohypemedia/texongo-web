// Real-time 3D fabric hero scene (raw three.js, no framework).
// - Cloth: GPU height-field with a pinch-and-twist "swirl" drape that unwinds into wind-blown folds.
// - Material: custom fabric shading (wrapped diffuse, velvet sheen, broad spec, fold AO)
//   over procedural, yarn-level knit normal maps.
// - Fabric switching: a moving "re-knit" seam sweeps across the cloth and lifts it as it passes.
// - Interaction: cursor presses into the cloth, click sends a shockwave ripple.

import * as THREE from 'three';
import { HERO_FABRICS, fabricFloat, smoothstep } from './fabrics-data';
import { generateKnitTexture } from './knit-textures';

const SHEET_W = 5.2;
const SHEET_H = 3.6;

const NOISE_GLSL = /* glsl */ `
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
`;

const CLOTH_VERT = /* glsl */ `
uniform float uTime;
uniform float uSwirl;
uniform float uWind;
uniform float uFlatten;
uniform vec2  uSize;
uniform vec2  uPointer;
uniform float uPress;
uniform vec2  uBurstPos;
uniform float uBurstT;
uniform vec2  uPeelDir;
uniform float uFold;
uniform float uPeelR;
uniform float uAway;
uniform float uLayer; // 0 = top cloth (can fold back), 1 = cloth lying underneath

varying vec2  vUv;
varying vec3  vWorldPos;
varying vec3  vN;
varying vec3  vT;
varying vec3  vB;
varying float vAO;
varying float vCurl;

${NOISE_GLSL}

const float PI = 3.14159265;

float heightAt(vec2 p){
  float t = uTime;

  // ── Pinch & twist drape: logarithmic spiral folds converging on a pulled-in centre ──
  float r  = length(p);
  float th = atan(p.y, p.x) + 0.45 * (vnoise(p * 0.9 + t * 0.05) - 0.5);
  float phase = 4.0 * th + 7.0 * log(r + 0.12) - t * 0.32;
  float s  = sin(phase);
  float fold = sign(s) * pow(abs(s), 0.75);
  float amp = 0.34 * smoothstep(0.0, 0.6, r) * exp(-r * 0.2);
  float swirl = fold * amp - 0.42 * exp(-r * r / 0.35);

  // ── Wind: domain-warped travelling waves + a slow whole-sheet billow ──
  vec2 q = p + 0.45 * vec2(vnoise(p * 0.55 + t * 0.12), vnoise(p * 0.55 - t * 0.1 + 7.3));
  float w = 0.0;
  w += 0.30 * sin(q.x * 1.10 + q.y * 0.35 - t * 1.05);
  w += 0.16 * sin(q.x * 0.60 - q.y * 1.40 - t * 0.80 + 1.3);
  w += 0.08 * sin(q.x * 2.30 + q.y * 1.70 - t * 1.65 + 2.1);
  w += 0.04 * sin(q.x * 3.70 - q.y * 2.90 - t * 2.30);
  w += 0.26 * sin(p.x * 0.55 - t * 0.45) * (0.6 + 0.4 * sin(p.y * 0.8 + t * 0.3));

  float h = uSwirl * swirl + uWind * w;
  h *= 1.0 - 0.82 * uFlatten;

  // ── Touch: cursor presses into the cloth with a soft trailing ripple ──
  float d = length(p - uPointer);
  h -= uPress * 0.26 * exp(-d * d * 3.2);
  h += uPress * 0.025 * sin(d * 14.0 - t * 9.0) * exp(-d * 2.4);

  // ── Click shockwave ──
  float bt = t - uBurstT;
  if (bt > 0.0 && bt < 4.0) {
    float db = length(p - uBurstPos);
    float ring = exp(-pow((db - bt * 2.0) * 2.6, 2.0));
    h += 0.16 * ring * sin(db * 9.0 - bt * 12.0) * exp(-bt * 0.9);
  }
  return h;
}

// Full surface position. The top cloth folds back over itself around a moving
// cylinder (like turning a page of a swatch book), keeping its own wind folds as it rolls.
vec3 posAt(vec2 p, out float curl){
  float h = heightAt(p);
  curl = 0.0;
  if (uLayer > 0.5) return vec3(p, h - 0.02);

  float s = dot(p, uPeelDir);
  float d = s - uFold;
  if (d <= 0.0) return vec3(p, h);

  vec2 perp = p - uPeelDir * s;
  float R = uPeelR;
  // Cloth relaxes as it is lifted: its own folds soften so the roll stays smooth.
  h *= mix(1.0, 0.25, smoothstep(0.0, R * 1.5, d));
  // Never let a fold be taller than the roll itself, or the roll would turn inside-out.
  h = mix(h, clamp(h, -0.6 * R, 0.6 * R), smoothstep(0.0, 0.3 * R, d));
  float ang = d / R;
  float sNew, z;
  if (ang < PI) {
    // Roll the surface (and its folds, along the rolled normal) round the cylinder.
    sNew = uFold + (R - h) * sin(ang);
    z = R - (R - h) * cos(ang);
    curl = ang / PI;
  } else {
    // Folded-over flap lying back across the cloth, fluttering softly in the air.
    float rest = d - PI * R;
    float lift = min(rest, 1.5);
    vec2 side = vec2(-uPeelDir.y, uPeelDir.x);
    sNew = uFold - rest;
    z = 2.0 * R - h + rest * 0.05
      + 0.07 * lift * sin(rest * 2.1 - uTime * 2.6)
      + 0.03 * lift * sin(dot(perp, side) * 2.4 + uTime * 1.7);
    curl = 1.0;
  }
  vec3 pos = vec3(perp + uPeelDir * sNew, z);
  // At the end of a change the folded cloth is lifted away.
  pos += vec3(-uPeelDir * uAway * 1.2, uAway * 1.4);
  return pos;
}

void main(){
  vUv = uv;
  vec2 p = (uv - 0.5) * uSize;

  float e = 0.012, c0, cx;
  vec3 P  = posAt(p, c0);
  vec3 T  = posAt(p + vec2(e, 0.0), cx) - posAt(p - vec2(e, 0.0), cx);
  vec3 Bv = posAt(p + vec2(0.0, e), cx) - posAt(p - vec2(0.0, e), cx);
  T = normalize(T);
  Bv = normalize(Bv);
  vec3 N = normalize(cross(T, Bv));
  vCurl = c0;

  // Fold ambient occlusion from large-scale curvature (valleys darken).
  float E = 0.16;
  float h = heightAt(p);
  float lap = (heightAt(p + vec2(E, 0.0)) + heightAt(p - vec2(E, 0.0)) +
               heightAt(p + vec2(0.0, E)) + heightAt(p - vec2(0.0, E)) - 4.0 * h) / (E * E);
  vAO = clamp(1.0 - lap * 0.3, 0.72, 1.0);

  vec4 world = modelMatrix * vec4(P, 1.0);
  vWorldPos = world.xyz;
  mat3 nm = mat3(modelMatrix);
  vN = normalize(nm * N);
  vT = normalize(nm * T);
  vB = normalize(nm * Bv);
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const CLOTH_FRAG = /* glsl */ `
uniform sampler2D uTex;
uniform vec3  uCol;
uniform vec3  uSheen;
uniform vec3  uParams; // x: density, y: normal strength, z: sheen strength
uniform vec2  uSize;
uniform vec3  uCamPos;
uniform vec3  uKeyDir;
uniform float uExposure;
uniform float uDetail;
uniform vec2  uPeelDir;
uniform float uFold;
uniform float uPeelR;
uniform float uLayer;
uniform float uAlpha;

varying vec2  vUv;
varying vec3  vWorldPos;
varying vec3  vN;
varying vec3  vT;
varying vec3  vB;
varying float vAO;
varying float vCurl;

${NOISE_GLSL}

vec3 aces(vec3 x){
  const float a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

void main(){
  vec2 world = (vUv - 0.5) * uSize;
  bool back = !gl_FrontFacing;

  // Face shows V-stitches; the technical back shows the loops turned sideways (purl-like bumps).
  vec2 tuv = back ? world.yx * vec2(1.0, 1.15) * uParams.x : world * uParams.x;
  vec4 s = texture2D(uTex, tuv);
  float stitchesPerPx = length(fwidth(tuv)) * 18.0;
  float att = 1.0 - smoothstep(0.45, 1.1, stitchesPerPx);
  vec3 nTS = s.rgb * 2.0 - 1.0;
  if (back) nTS.xy = nTS.yx;
  nTS.xy *= uParams.y * mix(0.3, 1.0, att) * (1.0 + 0.35 * uDetail);
  nTS = normalize(nTS);
  float height = s.a;

  vec3 N = normalize(vN), T = normalize(vT), B = normalize(vB);
  if (back) N = -N;
  vec3 n = normalize(T * nTS.x + B * nTS.y + N * nTS.z);

  vec3 V = normalize(uCamPos - vWorldPos);

  float heather = 0.93 + 0.12 * vnoise(world * vec2(9.0, 1.4));
  vec3 albedo = uCol * mix(0.58, 1.06, height) * heather;
  if (back) albedo *= 0.8;

  // Hem: slightly darker, denser edge band.
  float edge = min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y));
  albedo *= mix(0.72, 1.0, smoothstep(0.0, 0.012, edge));

  float ao = vAO * mix(0.55, 1.0, height);

  // Shadows from the turning fold.
  float sd = dot(world, uPeelDir) - uFold;
  if (uLayer > 0.5) {
    // Cloth underneath: darkest right under the roll, with a soft cast shadow.
    ao *= sd > 0.0 ? 1.0 - 0.62 * exp(-sd / (uPeelR * 1.4)) : 0.3;
  } else {
    // Contact shadow where the flat cloth meets the roll, and inside the curl.
    if (sd < 0.0) ao *= 1.0 - 0.35 * exp(sd / 0.22);
    ao *= 1.0 - 0.3 * sin(clamp(vCurl, 0.0, 1.0) * 3.14159) * (back ? 1.0 : 0.4);
  }

  vec3 Lk = normalize(uKeyDir);
  vec3 Lf = normalize(vec3(0.85, -0.15, 0.55));
  vec3 Lr = normalize(vec3(0.2, 0.9, -0.6));
  vec3 keyCol  = vec3(1.0, 0.95, 0.88) * 3.1;
  vec3 fillCol = vec3(0.55, 0.68, 0.95) * 0.55;
  vec3 rimCol  = vec3(0.75, 1.0, 0.7) * 0.9;

  float wrap = 0.1;
  float dk = max((dot(n, Lk) + wrap) / (1.0 + wrap), 0.0);
  float df = max((dot(n, Lf) + wrap) / (1.0 + wrap), 0.0);
  float dr = max(dot(n, Lr), 0.0);

  vec3 col = albedo * (keyCol * dk + fillCol * df + rimCol * dr * 0.35);
  col += albedo * mix(vec3(0.02, 0.02, 0.025), vec3(0.10, 0.11, 0.13), n.y * 0.5 + 0.5);
  col *= ao;

  // Velvet-like sheen at grazing angles: the signature look of knitted cotton.
  float NdV = max(dot(n, V), 0.0);
  float sheen = pow(1.0 - NdV, 4.0);
  col += uSheen * sheen * uParams.z * (0.35 + 0.65 * dk) * 0.6 * ao;

  // Broad, soft specular on yarn crowns.
  vec3 H = normalize(Lk + V);
  col += keyCol * pow(max(dot(n, H), 0.0), 28.0) * 0.05 * height;

  col = aces(col * uExposure);
  gl_FragColor = vec4(pow(col, vec3(1.0 / 2.2)), uAlpha);
}
`;

const PARTICLE_VERT = /* glsl */ `
uniform float uTime;
uniform float uPixelRatio;
attribute float aSeed;
varying float vAlpha;
void main(){
  vec3 p = position;
  float t = uTime * (0.04 + aSeed * 0.05);
  p.y = mod(p.y + t * 4.0 + 4.0, 8.0) - 4.0;
  p.x += sin(uTime * 0.3 + aSeed * 30.0) * 0.25;
  p.z += cos(uTime * 0.25 + aSeed * 20.0) * 0.2;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_PointSize = (6.0 + aSeed * 14.0) * uPixelRatio * (1.0 / -mv.z);
  vAlpha = 0.25 + 0.55 * fract(aSeed * 7.13);
  gl_Position = projectionMatrix * mv;
}
`;

const PARTICLE_FRAG = /* glsl */ `
uniform float uOpacity;
varying float vAlpha;
void main(){
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.0, d);
  gl_FragColor = vec4(vec3(1.0, 0.96, 0.88), a * a * vAlpha * uOpacity);
}
`;

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export interface FabricSceneOptions {
  mobile: boolean;
  reducedMotion: boolean;
}

export class FabricScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private cloth = new THREE.Group(); // rig holding both cloth layers
  private top: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private under: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private shared: Record<string, THREE.IUniform>;
  private particles: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private textures: (THREE.DataTexture | null)[] = HERO_FABRICS.map(() => null);
  private colors = HERO_FABRICS.map((f) => new THREE.Color(f.color));
  private sheens = HERO_FABRICS.map((f) => new THREE.Color(f.sheen));
  private opts: FabricSceneOptions;
  private time = 0;
  private aspect = 1;
  private disposed = false;
  private genQueue: number[] = [];
  private genHandle: number | null = null;

  // Interaction state
  private pointerNdc = new THREE.Vector2(0, 0);
  private pointerSmooth = new THREE.Vector2(0, 0);
  private pointerLocal = new THREE.Vector2(0, 0);
  private pointerActive = false;
  private lastPointerMove = -10;
  private pointerSpeed = 0;
  private press = 0;
  private raycaster = new THREE.Raycaster();
  private tmpMat = new THREE.Matrix4();
  private tmpRay = new THREE.Ray();

  constructor(canvas: HTMLCanvasElement, opts: FabricSceneOptions) {
    this.opts = opts;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: !opts.mobile,
      alpha: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, opts.mobile ? 1.5 : 1.75));

    this.camera = new THREE.PerspectiveCamera(35, 1, 0.05, 60);
    this.camera.position.set(0, 0, 2.4);

    // Cloth
    const segX = opts.mobile ? 150 : 260;
    const segY = Math.round(segX * (SHEET_H / SHEET_W));
    const geo = new THREE.PlaneGeometry(1, 1, segX, segY);
    // Uniforms shared by both cloth layers (same objects, so one update drives both).
    this.shared = {
      uTime: { value: 0 },
      uSwirl: { value: 1 },
      uWind: { value: 0.35 },
      uFlatten: { value: 0 },
      uSize: { value: new THREE.Vector2(SHEET_W, SHEET_H) },
      uPointer: { value: new THREE.Vector2(99, 99) },
      uPress: { value: 0 },
      uBurstPos: { value: new THREE.Vector2(0, 0) },
      uBurstT: { value: -100 },
      uPeelDir: { value: new THREE.Vector2(-0.8, -0.6).normalize() },
      uFold: { value: 99 },
      uPeelR: { value: 0.42 },
      uAway: { value: 0 },
      uCamPos: { value: new THREE.Vector3() },
      uKeyDir: { value: new THREE.Vector3(-0.7, 0.55, 0.45) },
      uExposure: { value: 1.0 },
      uDetail: { value: 0 },
    };
    const makeLayer = (layer: number) => {
      const f0 = HERO_FABRICS[0];
      const mat = new THREE.ShaderMaterial({
        vertexShader: CLOTH_VERT,
        fragmentShader: CLOTH_FRAG,
        side: THREE.DoubleSide,
        transparent: layer === 0,
        uniforms: {
          ...this.shared,
          uLayer: { value: layer },
          uTex: { value: null },
          uCol: { value: this.colors[0].clone() },
          uSheen: { value: this.sheens[0].clone() },
          uParams: { value: new THREE.Vector3(f0.density, f0.normalStrength, f0.sheenStrength) },
          uAlpha: { value: 1 },
        },
      });
      if (layer === 1) {
        mat.polygonOffset = true;
        mat.polygonOffsetFactor = 2;
        mat.polygonOffsetUnits = 4;
      }
      const mesh = new THREE.Mesh(geo, mat);
      mesh.frustumCulled = false; // positions are generated in the shader
      mesh.renderOrder = layer === 1 ? 0 : 1;
      this.cloth.add(mesh);
      return mesh;
    };
    this.top = makeLayer(0);
    this.under = makeLayer(1);
    this.under.visible = false;
    this.scene.add(this.cloth);

    // Floating lint / dust motes catching the light.
    const count = opts.mobile ? 140 : 320;
    const pos = new Float32Array(count * 3);
    const seed = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 12;
      pos[i * 3 + 1] = (Math.random() - 0.5) * 8;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 6 + 0.5;
      seed[i] = Math.random();
    }
    const pgeo = new THREE.BufferGeometry();
    pgeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    pgeo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    const pmat = new THREE.ShaderMaterial({
      vertexShader: PARTICLE_VERT,
      fragmentShader: PARTICLE_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: this.renderer.getPixelRatio() * 4 },
        uOpacity: { value: 0.6 },
      },
    });
    this.particles = new THREE.Points(pgeo, pmat);
    this.particles.frustumCulled = false;
    this.scene.add(this.particles);

    // First fabric synchronously (needed for the first frame), the rest when idle.
    this.ensureTexture(0);
    this.genQueue = HERO_FABRICS.map((_, i) => i).slice(1);
    this.scheduleGeneration();
  }

  private ensureTexture(i: number) {
    if (this.textures[i]) return this.textures[i]!;
    const size = this.opts.mobile ? 256 : 512;
    const data = generateKnitTexture(HERO_FABRICS[i].id, size);
    const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    tex.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    tex.colorSpace = THREE.NoColorSpace;
    tex.needsUpdate = true;
    this.textures[i] = tex;
    return tex;
  }

  private scheduleGeneration() {
    if (!this.genQueue.length || this.disposed) return;
    const run = () => {
      this.genHandle = null;
      const i = this.genQueue.shift();
      if (i !== undefined && !this.disposed) this.ensureTexture(i);
      this.scheduleGeneration();
    };
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
    this.genHandle = w.requestIdleCallback ? w.requestIdleCallback(run, { timeout: 400 }) : window.setTimeout(run, 60);
  }

  private applyFabric(mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>, i: number) {
    const mu = mesh.material.uniforms;
    const fab = HERO_FABRICS[i];
    mu.uTex.value = this.ensureTexture(i);
    (mu.uCol.value as THREE.Color).copy(this.colors[i]);
    (mu.uSheen.value as THREE.Color).copy(this.sheens[i]);
    (mu.uParams.value as THREE.Vector3).set(fab.density, fab.normalStrength, fab.sheenStrength);
  }

  setSize(width: number, height: number) {
    this.aspect = width / Math.max(1, height);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = this.aspect;
    this.camera.updateProjectionMatrix();
  }

  /** Pointer in normalised device coords (-1..1). */
  setPointer(nx: number, ny: number) {
    const dx = nx - this.pointerNdc.x, dy = ny - this.pointerNdc.y;
    this.pointerSpeed += Math.sqrt(dx * dx + dy * dy) * 60;
    this.pointerNdc.set(nx, ny);
    this.pointerActive = true;
    this.lastPointerMove = this.time;
  }

  pointerLeave() {
    this.pointerActive = false;
  }

  /** Click: send a shockwave from the cursor's spot on the cloth. */
  pulse() {
    const u = this.shared;
    (u.uBurstPos.value as THREE.Vector2).copy(this.pointerLocal);
    u.uBurstT.value = this.time;
  }

  private updatePointerLocal() {
    // Intersect the cursor ray with the cloth's rest plane (local z = 0).
    this.raycaster.setFromCamera(this.pointerSmooth, this.camera);
    this.tmpMat.copy(this.cloth.matrixWorld).invert();
    this.tmpRay.copy(this.raycaster.ray).applyMatrix4(this.tmpMat);
    const { origin, direction } = this.tmpRay;
    if (Math.abs(direction.z) < 1e-4) return;
    const t = -origin.z / direction.z;
    if (t < 0) return;
    this.pointerLocal.set(origin.x + direction.x * t, origin.y + direction.y * t);
  }

  render(dt: number, progress: number) {
    if (this.disposed) return;
    const { mobile, reducedMotion } = this.opts;
    const clampedDt = Math.min(dt, 1 / 20);
    this.time += reducedMotion ? clampedDt * 0.15 : clampedDt;
    const t = this.time;
    const p = progress;
    const u = this.shared;

    // ── Choreography ──
    const reveal = smoothstep(0.03, 0.2, p);
    const macro = smoothstep(0.8, 0.95, p);
    const portrait = this.aspect < 1;
    const dist = portrait ? Math.min(2.1, (1 / this.aspect) * 0.78) : 1;

    u.uSwirl.value = 1 - smoothstep(0.02, 0.17, p);
    u.uWind.value = lerp(0.3, 1.0, reveal) * (1 - 0.6 * macro);
    u.uFlatten.value = macro;
    u.uDetail.value = macro;

    let rx = lerp(0, -0.62, reveal);
    let ry = lerp(0, 0.32, reveal);
    let rz = lerp(0, -0.12, reveal) + 0.05 * Math.sin(t * 0.2) * reveal;
    rx = lerp(rx, -0.3, macro);
    ry = lerp(ry, 0.05, macro);
    rz = lerp(rz, 0.0, macro);
    // Slow turn of the swirl while in the hero frame.
    rz += (1 - reveal) * t * 0.015;
    this.cloth.rotation.set(rx, ry, rz);

    const shiftX = portrait ? 0 : 1.55;
    const shiftY = portrait ? 0.75 : 0;
    this.cloth.position.set(lerp(0, shiftX, reveal) * (1 - macro), lerp(0, shiftY, reveal) * (1 - macro), 0);

    const camZ = lerp(lerp(2.9, 7.2, reveal), 0.8, macro) * dist;
    const camY = lerp(lerp(0, 0.45, reveal), 0.1, macro);

    // Pointer smoothing + parallax.
    const k = 1 - Math.exp(-clampedDt * 8);
    let targetNdc = this.pointerNdc;
    const idle = !this.pointerActive || t - this.lastPointerMove > 3;
    if (idle) {
      // A phantom touch wanders the cloth so it always feels alive (and hints at interactivity).
      targetNdc = new THREE.Vector2(Math.sin(t * 0.37) * 0.45, Math.cos(t * 0.29) * 0.3);
    }
    this.pointerSmooth.lerp(targetNdc, k);
    this.camera.position.set(this.pointerSmooth.x * 0.18 * (1 - macro), camY + this.pointerSmooth.y * 0.12 * (1 - macro), camZ);
    this.camera.lookAt(this.cloth.position.x * 0.55, portrait ? 0 : this.cloth.position.y * 0.6, 0);
    this.camera.updateMatrixWorld();
    this.cloth.updateMatrixWorld();

    this.updatePointerLocal();
    (u.uPointer.value as THREE.Vector2).copy(this.pointerLocal);
    this.pointerSpeed *= Math.exp(-clampedDt * 3);
    const pressTarget = idle ? 0.35 : Math.min(1, 0.35 + this.pointerSpeed * 0.02);
    this.press += (pressTarget - this.press) * (1 - Math.exp(-clampedDt * 5));
    u.uPress.value = this.press * (1 - macro * 0.7);
    u.uTime.value = t;

    // ── Fabric change: the current cloth folds back like a swatch-book page,
    //    revealing the next fabric lying underneath, then lifts away. ──
    const f = fabricFloat(p);
    const iA = Math.min(HERO_FABRICS.length - 1, Math.floor(f));
    const iB = Math.min(HERO_FABRICS.length - 1, iA + 1);
    const local = f - iA;
    const transitioning = local > 0.002 && iA !== iB;
    this.applyFabric(this.top, iA);
    this.under.visible = transitioning;
    if (transitioning) {
      this.applyFabric(this.under, iB);
      const dir = u.uPeelDir.value as THREE.Vector2;
      const sMax = Math.abs(dir.x) * SHEET_W * 0.5 + Math.abs(dir.y) * SHEET_H * 0.5;
      const foldT = smoothstep(0, 0.82, local);
      u.uFold.value = lerp(sMax + 0.05, -sMax - 0.1, foldT);
      const away = smoothstep(0.62, 1, local);
      u.uAway.value = away;
      this.top.material.uniforms.uAlpha.value = 1 - away;
      // Wind settles slightly while the cloth is handled, so the fold reads clearly.
      u.uWind.value = (u.uWind.value as number) * (1 - 0.35 * Math.sin(Math.PI * local));
    } else {
      u.uFold.value = 99;
      u.uAway.value = 0;
      this.top.material.uniforms.uAlpha.value = 1;
    }

    // Lighting: key swings to a grazing angle for the macro shot to reveal stitch depth.
    (u.uKeyDir.value as THREE.Vector3).set(lerp(-0.7, -0.95, macro), lerp(0.55, 0.45, macro), lerp(0.45, 0.3, macro));
    u.uExposure.value = lerp(1.0, 1.3, macro);
    (u.uCamPos.value as THREE.Vector3).copy(this.camera.position);

    const pu = this.particles.material.uniforms;
    pu.uTime.value = t;
    pu.uOpacity.value = (mobile ? 0.45 : 0.6) * (1 - macro);

    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.disposed = true;
    if (this.genHandle !== null) {
      const w = window as Window & { cancelIdleCallback?: (h: number) => void };
      if (w.cancelIdleCallback) w.cancelIdleCallback(this.genHandle);
      else clearTimeout(this.genHandle);
    }
    this.textures.forEach((t) => t?.dispose());
    this.top.geometry.dispose();
    this.top.material.dispose();
    this.under.material.dispose();
    this.particles.geometry.dispose();
    this.particles.material.dispose();
    this.renderer.dispose();
  }
}
