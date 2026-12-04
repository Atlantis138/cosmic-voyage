// About 137 000 asteroids and trans-Neptunian objects, propagated on the GPU: each vertex carries osculating elements
// and the vertex shader solves Kepler's equation for the current time (two-body motion; good for decades).
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  InterleavedBuffer,
  InterleavedBufferAttribute,
  Matrix3,
  Points,
  ShaderMaterial,
} from 'three';
import { equatorialToFrameMatrix } from '../../engine/core/frames';
import { AU, D2R, OBLIQUITY_J2000 } from '../../engine/core/units';

export const GROUP_COLORS = ['#ff7a6b', '#ffb36b', '#c9b48a', '#7fd48a', '#7fb8ff', '#b99cff'];

const VS = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec4 el0; // a (AU), e, i, node (deg)
attribute vec4 el1; // peri, M (deg), epoch (days from J2000), group
uniform float uT; uniform mat3 uEcl; uniform float uAU; uniform float uSize; uniform vec3 uCols[6]; uniform float uOn[6];
uniform float uK;
varying vec3 vCol; varying float vA;
void main(){
  float a = el0.x, e = el0.y, inc = radians(el0.z), node = radians(el0.w), peri = radians(el1.x);
  float n = 0.01720209895 / (a * sqrt(a));
  float M = mod(radians(el1.y) + n * (uT - el1.z), 6.2831853);
  float E = e < 0.8 ? M : 3.14159265;
  for (int k = 0; k < 12; k++) E = E - (E - e * sin(E) - M) / (1.0 - e * cos(E));
  vec2 q = vec2(a * (cos(E) - e), a * sqrt(1.0 - e * e) * sin(E));
  float cw = cos(peri), sw = sin(peri), cn = cos(node), sn = sin(node), ci = cos(inc), si = sin(inc);
  float x1 = cw * q.x - sw * q.y, y1 = sw * q.x + cw * q.y;
  vec3 ecl = vec3(cn * x1 - sn * ci * y1, sn * x1 + cn * ci * y1, si * y1);
  vec3 p = uEcl * ecl * uAU;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  int g = int(el1.w + 0.5);
  vCol = uCols[g];
  vA = uK * uOn[g];
  gl_PointSize = uSize;
  #include <logdepthbuf_vertex>
}`;

const FS = /* glsl */ `
#include <logdepthbuf_pars_fragment>
varying vec3 vCol; varying float vA;
void main(){
  vec2 d = gl_PointCoord - 0.5; float r2 = dot(d, d) * 4.0;
  if (r2 > 1.0 || vA < 1e-4) discard;
  gl_FragColor = vec4(vCol * vA * exp(-r2 * 3.0), 1.0);
  #include <logdepthbuf_fragment>
}`;

export interface OrbitsManifest {
  files: [string, number][];
  groups: { id: number; name: string; count: number }[];
  count: number;
}

/** seeded pseudo-random numbers in 0..1 (fixed, so the sketch never reshuffles) */
const rnd = (i: number, salt: number) => {
  const v = Math.sin((i + 1) * 127.1 + salt * 311.7) * 43758.5453;
  return v - Math.floor(v);
};

/** a sketch of the main belt for when the catalogue is off: a few hundred made-up orbits with the belt's typical
 * spread (a 2.1-3.3 AU, low e and i), drawn sparse and faint. Illustrative, not catalogue objects. */
function sketchBelt(n: number): Float32Array {
  const f = new Float32Array(n * 8);
  for (let i = 0; i < n; i++) {
    const a = 2.1 + 1.2 * rnd(i, 1);
    f.set([a, 0.02 + 0.2 * rnd(i, 2), 18 * rnd(i, 3) ** 2, 360 * rnd(i, 4), 360 * rnd(i, 5), 360 * rnd(i, 6), 0, 2], i * 8);
  }
  return f;
}

export const SKETCH_MAX = 800;

export class SmallBodies {
  readonly group = new Group();
  readonly mat: ShaderMaterial;
  /** the illustrative main belt (shown when the catalogue's main belt is off) */
  readonly sketch: Points;
  readonly sketchMat: ShaderMaterial;
  manifest: OrbitsManifest | null = null;
  /** share of the catalogue drawn (the quality setting) */
  private frac = 1;
  loaded = 0;
  private requested = false;

  constructor(
    readonly url: string,
    readonly onChange: () => void,
  ) {
    // ecliptic -> equatorial -> common-frame axes
    const e = OBLIQUITY_J2000 * D2R;
    const ecl2eq = new Matrix3().set(1, 0, 0, 0, Math.cos(e), -Math.sin(e), 0, Math.sin(e), Math.cos(e));
    const m = equatorialToFrameMatrix().multiply(ecl2eq);
    this.mat = new ShaderMaterial({
      vertexShader: VS,
      fragmentShader: FS,
      uniforms: {
        uT: { value: 0 },
        uEcl: { value: m },
        uAU: { value: AU },
        uSize: { value: 2 },
        uK: { value: 0.5 },
        uCols: { value: GROUP_COLORS.map((c) => new Color(c)) },
        uOn: { value: [1, 1, 1, 1, 1, 1] },
      },
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
    });
    this.sketchMat = this.mat.clone();
    this.sketchMat.uniforms.uOn.value = [0, 0, 1, 0, 0, 0];
    this.sketch = this.points(sketchBelt(SKETCH_MAX), this.sketchMat);
    this.group.add(this.sketch);
  }

  private points(f: Float32Array, mat: ShaderMaterial): Points {
    const ib = new InterleavedBuffer(f, 8);
    const g = new BufferGeometry();
    g.setAttribute('el0', new InterleavedBufferAttribute(ib, 4, 0));
    g.setAttribute('el1', new InterleavedBufferAttribute(ib, 4, 4));
    // three needs a position attribute to know the vertex count
    g.setAttribute('position', new BufferAttribute(new Float32Array((f.length / 8) * 3), 3));
    const p = new Points(g, mat);
    p.frustumCulled = false;
    return p;
  }

  /** fetch the catalogue (once, when first needed) */
  load() {
    if (this.requested || !this.url) return;
    this.requested = true;
    fetch(`${this.url}manifest.json`)
      .then((r) => r.json())
      .then((m: OrbitsManifest) => {
        this.manifest = m;
        for (const [name] of m.files)
          fetch(this.url + name)
            .then((r) => r.arrayBuffer())
            .then((buf) => this.add(buf));
      })
      .catch((e) => console.error('small bodies', e));
  }

  /** draw only a share of the catalogue and of the sketch (each chunk is a random sample of the sky) */
  setFraction(f: number) {
    this.frac = f;
    for (const c of this.group.children) {
      const p = c as Points;
      const n = p.geometry.attributes.position.count;
      p.geometry.setDrawRange(0, Math.ceil(n * f));
    }
    this.onChange();
  }

  private add(buf: ArrayBuffer) {
    const f = new Float32Array(buf);
    const p = this.points(f, this.mat);
    p.geometry.setDrawRange(0, Math.ceil((f.length / 8) * this.frac));
    this.group.add(p);
    this.loaded += f.length / 8;
    this.onChange();
  }
}
