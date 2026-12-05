// The Milky Way's dark matter halo (derived): the spherical NFW halo of the mass model of McMillan (2017), fitted to
// the rotation curve, maser parallaxes and other kinematic data. Drawn as a faint haze: each pixel shows the halo's
// column density along its line of sight, integrated in the fragment shader through a sphere at about the virial
// radius. Smooth on purpose: the model has no clumps, and the haze must not suggest any.
import { AdditiveBlending, BackSide, Color, Mesh, ShaderMaterial, SphereGeometry, Vector3 } from 'three';
import { smoothstep } from '../../engine/core/units';
import type { Engine, FrameContext } from '../../engine/render/engine';

/** NFW scale radius (pc), McMillan (2017) */
export const HALO_RS = 19_600;
/** the haze ends softly at about the virial radius of that model (r200 ~ 230 kpc) */
export const HALO_RT = 230_000;
/** a small core: the cusp of the formula would otherwise make a bright point at the centre */
const RC = 1_500;

const VS = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
varying vec3 vW;
void main(){
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
  #include <logdepthbuf_vertex>
}`;

// column density of rho = 1 / (x (1 + x)^2) (x = r / rs, softened by the core), tapered to zero at the edge; sampled
// densely around the point of the ray closest to the centre, where nearly all of it lies
const FS = /* glsl */ `
#include <logdepthbuf_pars_fragment>
uniform vec3 uC; uniform float uRs; uniform float uRt; uniform float uRc; uniform vec3 uCol; uniform float uK;
varying vec3 vW;
float rho(vec3 p){
  float r = length(p - uC);
  float x = sqrt(r * r + uRc * uRc) / uRs;
  return (1.0 - smoothstep(0.55 * uRt, uRt, r)) / (x * (1.0 + x) * (1.0 + x));
}
void main(){
  vec3 o = cameraPosition;
  vec3 d = normalize(vW - o);
  vec3 oc = o - uC;
  float b = dot(oc, d);
  float h = b * b - dot(oc, oc) + uRt * uRt;
  if (h <= 0.0) discard;
  h = sqrt(h);
  float t0 = max(-b - h, 0.0), t1 = -b + h;
  if (t1 <= t0) discard;
  float tc = clamp(-b, t0, t1);
  float sum = 0.0;
  const int N = 28;
  for (int side = 0; side < 2; side++) {
    float len = side == 0 ? tc - t0 : t1 - tc;
    float sg = side == 0 ? -1.0 : 1.0;
    float prev = 0.0;
    for (int i = 1; i <= N; i++) {
      float u = float(i) / float(N);
      float s = len * u * u;
      float mid = 0.5 * (s + prev);
      sum += rho(o + d * (tc + sg * mid)) * (s - prev);
      prev = s;
    }
  }
  gl_FragColor = vec4(uCol * (uK * sum / uRs), 1.0);
  #include <logdepthbuf_fragment>
}`;

export class DarkHalo {
  readonly mesh: Mesh;
  private mat: ShaderMaterial;
  private c = new Vector3();

  constructor(readonly engine: Engine) {
    this.mat = new ShaderMaterial({
      uniforms: {
        uC: { value: new Vector3() },
        uRs: { value: HALO_RS },
        uRt: { value: HALO_RT },
        uRc: { value: RC },
        uCol: { value: new Color('#7d8fd8') },
        uK: { value: 0 },
      },
      vertexShader: VS,
      fragmentShader: FS,
      transparent: true,
      depthWrite: false,
      // solid bodies (planets) hide it; points write no depth, so stars never do
      depthTest: true,
      blending: AdditiveBlending,
      // the far side of the sphere: there from inside and from outside alike
      side: BackSide,
    });
    this.mesh = new Mesh(new SphereGeometry(HALO_RT, 48, 24), this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1;
    this.mesh.visible = false;
  }

  /** on: the reader's switch; fade: the Galaxy's own fade on intergalactic scales */
  update(ctx: FrameContext, on: boolean, fade: number) {
    // a whole-Galaxy structure: shown from views of tens of kiloparsecs, where it reads as a haze around the disc
    // (from the solar neighbourhood it would only veil the sky)
    const k = on ? fade * smoothstep(4000, 25000, ctx.s) : 0;
    this.mesh.visible = k > 0.003;
    if (!this.mesh.visible) return;
    this.mesh.updateWorldMatrix(true, false);
    this.mat.uniforms.uC.value.copy(this.c.setFromMatrixPosition(this.mesh.matrixWorld));
    this.mat.uniforms.uK.value = k * (this.engine.hdr ? 0.075 : 0.13);
  }
}
