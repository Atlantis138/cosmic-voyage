// Point-cloud material shared by every catalogue layer (stars and galaxies).
//
// Each point carries energy uK x (stars or galaxies per point) x (luminosity, in the luminosity mode). Points have a
// world size; when clamped to [uMinPx, uMaxPx] pixels their intensity is rescaled so the energy is conserved, i.e. the
// received flux falls off as 1/d^2 and a resolved cloud keeps its surface brightness. Light is added up (additive
// blending) in a half-float buffer and tone-mapped once per frame (render/engine.ts).
//
// Positions are int16 codes inside the part's bounding box. The chunk object sits at the box corner `lo` (absolute,
// pc), so the GPU only ever sees offsets inside the box: everything that refers to an absolute place (the Sun, a slab
// plane, a clipping sphere) is passed relative to `lo`, computed in double precision on the CPU.
import { AdditiveBlending, type Color, CustomBlending, OneFactor, ShaderMaterial, type Texture, Vector3 } from 'three';

export type PointFlavour = 'stars' | 'galaxies';

const VS = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec2 cm;
uniform vec3 uSpan; uniform float uSize; uniform float uK; uniform float uLum; uniform float uPx; uniform float uMinPx;
uniform float uMaxPx; uniform float uCap; uniform float uSharp; uniform float uColMode; uniform vec3 uColor;
uniform sampler2D uRamp; uniform float uMagA; uniform float uMagB; uniform float uMref;
uniform vec3 uHoleC; uniform float uHoleR; uniform float uHoleK;
#ifdef STARS
uniform float uFlat; uniform float uKm; uniform float uEye; uniform float uWt; uniform float uMlim; uniform float uDiff;
varying float vS;
#else
uniform float uComp; uniform float uSel[64]; uniform float uRmax; uniform vec3 uSunRel; uniform float uTint;
uniform vec3 uSlabN; uniform float uSlabD; uniform float uSlabW; uniform float uFocus;
#endif
varying vec3 vCol; varying float vA; varying float vK;
void main(){
  vec3 p = (position * 0.5 + 0.5) * uSpan;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float M = uMagA + uMagB * cm.y;
  float L = pow(10.0, -0.4 * (M - uMref));
  float px, a;
#ifdef STARS
  vS = 0.0;
  if (uEye > 0.5) {
    // naked eye: the apparent magnitude seen from the camera, relative to the limiting magnitude uMlim. A star is a
    // fixed-size point (never resolved), brighter stars slightly larger; a point standing for many sampled stars
    // (uWt > 1) is never one star: its light is spread so that the sum makes the glow of the Milky Way.
    float I = uWt * pow(10.0, -0.4 * (M + 5.0 * log(max(length(mv.xyz), 1e-9) / 10.0) / 2.302585 - uMlim));
    if (uWt < 1.5) {
      px = uMinPx * clamp(pow(max(I, 1.0), 0.25), 1.0, 7.0); vS = clamp((px / uMinPx - 1.0) / 2.0, 0.0, 1.0);
      a = uK * I * (uMinPx * uMinPx) / (px * px);
    } else {
      I *= uDiff; px = uMinPx * clamp(sqrt(I / 0.25), 1.0, 2.2);
      a = uK * I * (uMinPx * uMinPx) / (px * px) * smoothstep(80.0, 400.0, length(mv.xyz));
    }
  } else {
    float Lx = mix(1.0, L, uLum);
    float px0 = uSize * uPx / max(-mv.z, 1e-9);
    px = clamp(px0, uMinPx * (1.0 + 0.5 * uFlat), uMaxPx);
    a = uK * Lx * (px0 * px0) / (px * px) * (100.0 / (uSize * uSize));
  }
  // high significance blends (geometrically) towards a distribution map: every point of a part equally bright
  if (uFlat > 0.0) a = exp(mix(log(max(a, 1e-12)), log(uKm), uFlat));
  vK = max(3.2, min(mix(3.2, 40.0, uSharp), px * px / 1.4));
  a *= mix(vK / 3.2, 1.0, uFlat) * (1.0 + 0.7 * vS);
  vCol = uColMode > 0.5 ? uColor : texture2D(uRamp, vec2(cm.x, 0.5)).rgb;
#else
  float s = uSize * clamp(pow(L, 0.3), 0.12, 2.5);
  float px0 = s * uPx / max(-mv.z, 1e-9);
  px = clamp(px0, uMinPx, uMaxPx);
  // compensation of the survey's selection: a galaxy far away stands for the fainter ones the survey missed
  float t = clamp(length(p - uSunRel) / uRmax, 0.0, 0.999) * 63.0; int i = int(floor(t));
  float w = mix(uSel[i], uSel[i < 63 ? i + 1 : 63], fract(t));
  a = uK * pow(w, uComp) * mix(1.0, clamp(L, 0.02, 30.0), uLum);
  if (px0 > uMaxPx) a *= sqrt(uMaxPx / px0);
  // slice mode: only a slab through the centre of the view
  if (uSlabW > 0.0) a *= 1.0 - smoothstep(uSlabW * 0.6, uSlabW, abs(dot(p, uSlabN) - uSlabD));
  vK = max(3.2, min(mix(3.2, 40.0, uSharp), px * px / 1.4));
  a *= vK / 3.2;
  // depth cue: galaxies far behind the centre of the view fade
  a /= 1.0 + pow(max(-mv.z, 0.0) / (uFocus * 1.8), 3.0);
  vCol = uColMode > 0.5 || uTint > 0.5 ? uColor : texture2D(uRamp, vec2(cm.x, 0.5)).rgb;
#endif
  // a sphere where another dataset takes over (e.g. the complete 100 pc census replaces the sampled stars)
  if (uHoleK > 0.0) a *= 1.0 - uHoleK * (1.0 - smoothstep(uHoleR * 0.97, uHoleR, length(p - uHoleC)));
  gl_PointSize = px;
  vA = min(a, uCap);
  if (mv.z > -1e-12) vA = 0.0;
  #include <logdepthbuf_vertex>
}`;

const FS = /* glsl */ `
#include <logdepthbuf_pars_fragment>
varying vec3 vCol; varying float vA; varying float vK;
#ifdef STARS
varying float vS;
#endif
void main(){
  vec2 d = gl_PointCoord - 0.5; float r2 = dot(d, d) * 4.0;
  if (r2 > 1.0 || vA < 1e-6) discard;
#ifdef STARS
  float g = exp(-r2 * vK) + 0.22 * vS * exp(-r2 * 3.0);
#else
  float g = exp(-r2 * vK);
#endif
  gl_FragColor = vec4(vCol * vA * g, 1.0);
  #include <logdepthbuf_fragment>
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
    uLum: { value: 1 },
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
  };
  if (o.flavour === 'stars') {
    Object.assign(u, {
      uFlat: { value: 0 },
      uKm: { value: 0 },
      uEye: { value: 0 },
      uWt: { value: 1 },
      uMlim: { value: 6.5 },
      uDiff: { value: 5 },
    });
  } else {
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
    });
  }
  return new ShaderMaterial({
    vertexShader: VS,
    fragmentShader: FS,
    defines: o.flavour === 'stars' ? { STARS: 1 } : {},
    uniforms: u,
    transparent: true,
    depthWrite: false,
    // tested against the depth of solid bodies (planets hide the stars behind them), never written
    depthTest: true,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneFactor,
  });
}

export { AdditiveBlending };
