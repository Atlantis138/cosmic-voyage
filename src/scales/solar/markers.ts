// At the true scale most bodies are far below a pixel: a small fixed-size dot in the body's colour marks where each
// one is, fading out as its disc grows to a few pixels. One draw call; positions are rewritten every frame.
import { AdditiveBlending, BufferGeometry, Color, Float32BufferAttribute, Points, ShaderMaterial } from 'three';

const VS = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec3 aCol; attribute float aA;
uniform float uSize;
varying vec3 vCol; varying float vA;
void main(){
  vCol = aCol; vA = aA;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aA > 0.003 ? uSize : 0.0;
  #include <logdepthbuf_vertex>
}`;

const FS = /* glsl */ `
#include <logdepthbuf_pars_fragment>
varying vec3 vCol; varying float vA;
void main(){
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float r = dot(q, q);
  if (r > 1.0) discard;
  float a = vA * (1.0 - smoothstep(0.35, 1.0, r));
  gl_FragColor = vec4(vCol * a, 1.0);
  #include <logdepthbuf_fragment>
}`;

export class Markers {
  readonly points: Points;
  readonly mat: ShaderMaterial;
  private pos: Float32Array;
  private alpha: Float32Array;

  constructor(colors: string[]) {
    const n = colors.length;
    this.pos = new Float32Array(n * 3);
    this.alpha = new Float32Array(n);
    const col = new Float32Array(n * 3);
    const c = new Color();
    colors.forEach((h, i) => {
      // a lighter version of the body's colour, so that dark bodies stay visible on black
      c.set(h).lerp(new Color(1, 1, 1), 0.35);
      col.set([c.r * 1.4, c.g * 1.4, c.b * 1.4], i * 3);
    });
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.pos, 3));
    g.setAttribute('aCol', new Float32BufferAttribute(col, 3));
    g.setAttribute('aA', new Float32BufferAttribute(this.alpha, 1));
    this.mat = new ShaderMaterial({
      uniforms: { uSize: { value: 5 } },
      vertexShader: VS,
      fragmentShader: FS,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
    });
    this.points = new Points(g, this.mat);
    this.points.frustumCulled = false;
  }

  set(i: number, x: number, y: number, z: number, a: number) {
    this.pos[i * 3] = x;
    this.pos[i * 3 + 1] = y;
    this.pos[i * 3 + 2] = z;
    this.alpha[i] = a;
  }

  commit(size: number) {
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.aA.needsUpdate = true;
    this.mat.uniforms.uSize.value = size;
  }
}
