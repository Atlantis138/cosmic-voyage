// Point-cloud material shared by every catalogue layer (stars and galaxies).
//
// One brightness system for both (docs/ARCHITECTURE.md §4.6). A point is drawn by blending two renderings:
// - the map (uEye = 0), either 光度 (light: every object by the light it emits, independent of how close the camera is,
//   so a view reads evenly; uDens = 0) or 密度 (density: every catalogue record the same, to show how the sources were
//   sampled; uDens = 1);
// - the naked eye (uEye = 1): the apparent magnitude seen from the camera against a limiting magnitude, so near
//   objects are bright and far ones faint, as the eye or a photograph sees the sky.
// Light is added up (additive blending) in a half-float buffer and tone-mapped once per frame (render/engine.ts).
//
// Points take no part in depth testing: they are drawn before the solid bodies, which then simply cover the stars
// behind them (engine.ts). This keeps the fragment shader free of a depth write, the costliest part for millions of
// overlapping additive dots.
//
// Positions are int16 codes inside the part's bounding box. The chunk object sits at the box corner `lo` (absolute,
// pc), so the GPU only ever sees offsets inside the box: everything that refers to an absolute place (the Sun, a slab
// plane, a clipping sphere) is passed relative to `lo`, computed in double precision on the CPU.
import { type Color, CustomBlending, OneFactor, ShaderMaterial, type Texture, Vector3 } from 'three';

export type PointFlavour = 'stars' | 'galaxies';

/** render order of the point clouds: before every solid body (see the note above) */
export const POINTS_RENDER_ORDER = -100;

const VS = /* glsl */ `
attribute vec2 cm;
uniform vec3 uSpan; uniform float uSize; uniform float uPx; uniform float uMinPx; uniform float uMaxPx; uniform float uCap;
uniform float uSharp; uniform float uColMode; uniform vec3 uColor; uniform sampler2D uRamp;
uniform float uMagA; uniform float uMagB; uniform float uMref;
uniform vec3 uHoleC; uniform float uHoleR; uniform float uHoleK;
uniform float uK; uniform float uDens; uniform float uS;
uniform float uEye; uniform float uKe; uniform float uMlim; uniform float uWt; uniform float uDiff;
uniform float uNear; uniform float uNearR; uniform float uCube; uniform float uLive;
#ifndef STARS
uniform float uComp; uniform float uSel[64]; uniform float uRmax; uniform vec3 uSunRel; uniform float uTint;
uniform vec3 uSlabN; uniform float uSlabD; uniform float uSlabW; uniform float uFocus; uniform float uFar; uniform float uLw;
#endif
varying vec3 vCol; varying float vA; varying float vK; varying float vS;
void main(){
  vec3 p = (position * 0.5 + 0.5) * uSpan;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float dist = max(length(mv.xyz), 1e-9);
  float depth = max(-mv.z, 1e-9);
  float M = uMagA + uMagB * cm.y;
  float L = pow(10.0, -0.4 * (M - uMref));
#ifdef STARS
  float wsz = uSize;
#else
  float wsz = uSize * mix(clamp(pow(L, 0.3), 0.12, 2.5), 1.0, uDens);
#endif
  float px0 = wsz * uPx / depth;

  // ---- the map: 光度 (light) or 密度 (density)
  float pxM = 1.0, aM = 0.0;
  if (uEye < 1.0) {
    if (uDens > 0.5) {
      // every record the same dot, carrying the same light: the image is the density of the catalogue's records
      // (uK includes records per drawn point). Nearer dots are larger, for depth, but not brighter.
      float p0 = uMinPx * 1.3;
      pxM = clamp(px0, p0, max(p0, uMaxPx));
      aM = uK * (p0 * p0) / (pxM * pxM);
    } else {
#ifdef STARS
      // the light of each point (stars it stands for x luminosity), received as 1/d^2 but never from closer than
      // the view distance uS: the region looked at reads evenly, with no dazzling foreground
      pxM = clamp(px0, uMinPx, uMaxPx);
      float dd = max(uS, dist);
      aM = uK * L * 100.0 * uPx * uPx / (pxM * pxM * dd * dd);
#else
      // every galaxy by its luminosity, whatever its distance; the survey's selection is compensated (a galaxy far
      // away stands for the fainter ones the survey missed); a resolved galaxy keeps its surface brightness
      pxM = clamp(px0, uMinPx, uMaxPx);
      float t = clamp(length(p - uSunRel) / uRmax, 0.0, 0.999) * 63.0; int i = int(floor(t));
      float w = mix(uSel[i], uSel[i < 63 ? i + 1 : 63], fract(t));
      // uLw: how much the luminosity weighs, from every galaxy alike (0: where the galaxies are) to light (1)
      aM = uK * pow(w, uComp) * pow(clamp(L, 0.02, 30.0), uLw);
      if (px0 > uMaxPx) aM *= sqrt(uMaxPx / px0);
#endif
    }
#ifndef STARS
    // depth cue: galaxies far behind the centre of the view fade, so that a cluster is not drowned by everything
    // behind it; the floor uFar (from 远处补偿) keeps the distant universe as a faint background, itself fading as 1/d^2
    // beyond 4 view distances: otherwise a survey's whole depth piles up into bright patches of its footprint (DESI
    // seen from the Local Volume)
    float fl = uFar * min(1.0, pow(uFocus * 4.0 / depth, 2.0));
    aM *= max(1.0 / (1.0 + pow(depth / (uFocus * 1.8), 3.0)), fl);
#endif
  }

  // ---- the naked eye: apparent magnitude against the limiting magnitude uMlim
  float pxE = 1.0, aE = 0.0, halo = 0.0;
  if (uEye > 0.0) {
    float I = uWt * pow(10.0, -0.4 * (M + 5.0 * log(dist / 10.0) / 2.302585 - uMlim));
#ifdef STARS
    // 突出近邻恒星: faint stars within uNearR of the camera are lifted towards a moderately bright star (never
    // above it, so the brightest stay as they are); the more distant stars and the glow behind them dimmed
    float nr = uNear * (1.0 - smoothstep(uNearR * 0.5, uNearR, dist));
    if (uWt < 1.5) {
      I = max(I, min(I * 3000.0, 60.0) * nr) * (1.0 - 0.6 * (uNear - nr));
      // the sky cached in a cube map (render/skyCache.ts) is split below the limiting magnitude: the stars one can
      // see one by one stay sharp points on the screen (uLive), the fainter ones go into the map with the glow (uCube)
      if (uCube + uLive > 0.0) {
        bool seen = M + 5.0 * log(dist / 10.0) / 2.302585 < uMlim + 2.0;
        if (uCube > 0.0 ? seen : !seen) I = 0.0;
      }
      // one star: a point that never grows with nearness, slightly larger when bright, with a soft halo
      pxE = uMinPx * clamp(pow(max(I, 1.0), 0.25), 1.0, 7.0);
      halo = clamp((pxE / uMinPx - 1.0) / 2.0, 0.0, 1.0);
      aE = uKe * I * (uMinPx * uMinPx) / (pxE * pxE);
    } else {
      // a point standing for many fainter stars: their light adds up to the glow of the Milky Way
      I *= uDiff * (1.0 - 0.65 * uNear);
      pxE = uMinPx * clamp(sqrt(I / 0.25), 1.0, 2.2);
      aE = uKe * I * (uMinPx * uMinPx) / (pxE * pxE) * smoothstep(80.0, 400.0, dist);
    }
#else
    // a galaxy: a point while unresolved, then its light spread over its apparent size
    pxE = clamp(max(uMinPx * clamp(pow(max(I, 1.0), 0.25), 1.0, 5.0), px0), uMinPx, uMaxPx * 3.0);
    aE = uKe * I * (uMinPx * uMinPx) / (pxE * pxE);
#endif
  }

  // blend the two renderings, conserving the light of the dot
  float px = mix(pxM, pxE, uEye);
  float a = ((1.0 - uEye) * aM * pxM * pxM + uEye * aE * pxE * pxE) / (px * px);
  // drawn into a cube map face (render/skyCache.ts): towards the face's edges a texel covers a smaller angle, so the
  // dot is drawn larger there, keeping its light, to keep its angular size
  if (uCube > 0.0) { float g = pow(dist / depth, 1.5); px *= g; a /= g * g; }
  vS = uEye * halo;
#ifndef STARS
  // slice mode: only a slab of fixed thickness through the Milky Way
  if (uSlabW > 0.0) a *= 1.0 - smoothstep(uSlabW * 0.6, uSlabW, abs(dot(p, uSlabN) - uSlabD));
#endif
  // sharpness: from a soft Gaussian (0) to a point-like core (1); the core never gets narrower than about a pixel,
  // and the brightness is rescaled so the dot keeps its light
  vK = max(3.2, min(mix(3.2, 40.0, uSharp), px * px / 1.4));
  a *= vK / 3.2 * (1.0 + 0.7 * vS);
#ifdef STARS
  vCol = uColMode > 0.5 ? uColor : texture2D(uRamp, vec2(cm.x, 0.5)).rgb;
#else
  vCol = uColMode > 0.5 || uTint > 0.5 ? uColor : texture2D(uRamp, vec2(cm.x, 0.5)).rgb;
#endif
  // a sphere where another dataset takes over (e.g. the complete 100 pc census replaces the sampled stars)
  if (uHoleK > 0.0) a *= 1.0 - uHoleK * (1.0 - smoothstep(uHoleR * 0.97, uHoleR, length(p - uHoleC)));
  gl_PointSize = px;
  vA = min(a, uCap);
  if (mv.z > -1e-12) vA = 0.0;
  // a dot too faint to matter even where a thousand overlap: dropped here, before any of its pixels are shaded
  if (vA < 2e-6) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; }
}`;

const FS = /* glsl */ `
varying vec3 vCol; varying float vA; varying float vK; varying float vS;
void main(){
  vec2 d = gl_PointCoord - 0.5; float r2 = dot(d, d) * 4.0;
  if (r2 > 1.0 || vA < 1e-6) discard;
  float g = exp(-r2 * vK) + 0.22 * vS * exp(-r2 * 3.0);
  gl_FragColor = vec4(vCol * vA * g, 1.0);
}`;

export interface PointMaterialOptions {
  flavour: PointFlavour;
  span: Vector3;
  size: number;
  ramp: Texture;
  color: Color;
  magA: number;
  magB: number;
  mref: number;
  hdr: boolean;
  sel?: number[];
  rmax?: number;
}

export function makePointMaterial(o: PointMaterialOptions): ShaderMaterial {
  const u: Record<string, { value: unknown }> = {
    uSpan: { value: o.span },
    uSize: { value: o.size },
    uK: { value: 0 },
    uDens: { value: 0 },
    uS: { value: 1 },
    uEye: { value: 0 },
    uKe: { value: 0 },
    uMlim: { value: 6.5 },
    uWt: { value: 1 },
    uDiff: { value: 5 },
    uPx: { value: 1 },
    uMinPx: { value: 1.5 },
    uMaxPx: { value: 6 },
    uCap: { value: o.hdr ? 2000 : 1 },
    uSharp: { value: 0.8 },
    uColMode: { value: 0 },
    uColor: { value: o.color },
    uRamp: { value: o.ramp },
    uMagA: { value: o.magA },
    uMagB: { value: o.magB },
    uMref: { value: o.mref },
    uHoleC: { value: new Vector3() },
    uHoleR: { value: 0 },
    uHoleK: { value: 0 },
    uNear: { value: 0 },
    uNearR: { value: 20 },
    uCube: { value: 0 },
    uLive: { value: 0 },
  };
  if (o.flavour === 'galaxies') {
    const sel = o.sel && o.sel.length === 64 ? o.sel : new Array(64).fill(1);
    Object.assign(u, {
      uComp: { value: 0.6 },
      uSel: { value: sel },
      uRmax: { value: o.rmax || 1 },
      uSunRel: { value: new Vector3() },
      uTint: { value: 0 },
      uSlabN: { value: new Vector3(0, 0, 1) },
      uSlabD: { value: 0 },
      uSlabW: { value: 0 },
      uFocus: { value: 1e9 },
      uFar: { value: 1 },
      uLw: { value: 0 },
    });
  }
  return new ShaderMaterial({
    vertexShader: VS,
    fragmentShader: FS,
    defines: o.flavour === 'stars' ? { STARS: 1 } : {},
    uniforms: u,
    // drawn in the opaque pass, before the solid bodies (POINTS_RENDER_ORDER), with additive blending
    transparent: false,
    depthWrite: false,
    depthTest: false,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneFactor,
  });
}
