// The Local Bubble: the dust-traced surface of the cavity around the Sun, from the shell model of O'Neill et al. (2024)
// on the 3D dust map of Edenhofer et al. (2024) (dataset `local-bubble`, derived). Drawn like the illustrative shells
// (a faint glowing outline, never as points), but brighter where the wall holds more dust: the thin northern wall
// of the "chimney" stays faint.
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  type Group,
  Mesh,
  ShaderMaterial,
  Vector3,
} from 'three';
import { STRUCT_NAMES } from '../../content/strings/zh/neighbourhood';
import { smoothstep } from '../../engine/core/units';
import type { Engine, FrameContext } from '../../engine/render/engine';
import { type ShellGrid, shellCount, shellIndex, shellVertexAt } from './shellGrid';

interface Manifest {
  schema: string;
  grid: ShellGrid;
  record: { stride: number; quantum: number };
  file: string;
  count: number;
}

const VS = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute float aWall;
varying vec3 vN; varying vec3 vV; varying float vW;
void main(){
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal);
  vV = normalize(-mv.xyz);
  vW = aWall;
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}`;

// the outline glows (as the illustrative shells), scaled by how much dust the wall holds; dusty walls also show a
// little face-on
const FS = /* glsl */ `
#include <logdepthbuf_pars_fragment>
uniform vec3 uCol; uniform float uOp;
varying vec3 vN; varying vec3 vV; varying float vW;
void main(){
  float rim = 1.0 - abs(dot(normalize(vN), normalize(vV)));
  float w = clamp(vW, 0.0, 1.0);
  float a = uOp * (mix(0.12, 1.0, w) * pow(rim, 4.0) + 0.18 * w * w);
  gl_FragColor = vec4(uCol * a, 1.0);
  #include <logdepthbuf_fragment>
}`;

/** view scales (pc) between which it shows: fade in a..b, out c..d */
const RANGE = [650, 950, 2500, 9000];
const OP = 0.2;

export class LocalBubble {
  private mesh: Mesh | null = null;
  private mat = new ShaderMaterial({
    uniforms: { uCol: { value: new Color('#e8a088') }, uOp: { value: 0 } },
    vertexShader: VS,
    fragmentShader: FS,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    side: DoubleSide,
  });
  private grid: ShellGrid | null = null;
  /** distance of the surface from the Sun at each vertex (pc) */
  private radius: Float32Array | null = null;
  private cam = new Vector3();
  private on = true;
  /** 0..1: how far the view scale has brought the wall in */
  private shown = 0;

  constructor(
    readonly engine: Engine,
    /** the Sun-centred group it is drawn in (its world matrix up to date when update runs) */
    readonly parent: Group,
    readonly sunAt: (v: Vector3) => (out: Vector3) => Vector3,
  ) {}

  async load(url: string) {
    const r = await fetch(`${url}manifest.json`);
    if (!r.ok) throw new Error(`local-bubble manifest ${r.status}`);
    const m = (await r.json()) as Manifest;
    if (!m.schema.startsWith('cosmic-voyage/shell@1')) throw new Error(`unknown schema ${m.schema}`);
    const b = await fetch(`${url}${m.file}`);
    if (!b.ok) throw new Error(`local-bubble ${m.file} ${b.status}`);
    const buf = await b.arrayBuffer();
    const n = shellCount(m.grid);
    if (n !== m.count || buf.byteLength !== n * m.record.stride) throw new Error('local-bubble: size mismatch');
    const dv = new DataView(buf);
    const pos = new Float32Array(3 * n);
    const wall = new Float32Array(n);
    const radius = new Float32Array(n);
    const q = m.record.quantum;
    for (let i = 0; i < n; i++) {
      const o = i * m.record.stride;
      for (let j = 0; j < 3; j++) pos[3 * i + j] = dv.getInt16(o + 2 * j, true) * q;
      wall[i] = dv.getUint8(o + 6) / 255;
      radius[i] = Math.hypot(pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(pos, 3));
    g.setAttribute('aWall', new BufferAttribute(wall, 1));
    g.setIndex(new BufferAttribute(shellIndex(m.grid), 1));
    g.computeVertexNormals();
    this.mesh = new Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.parent.add(this.mesh);
    this.grid = m.grid;
    this.radius = radius;
    // an area around the Sun: named above it, sized with the wall's typical distance
    this.engine.labels.add({
      text: STRUCT_NAMES.bubble,
      kind: 'shell',
      shape: 'area',
      at: 'top',
      tier: 1,
      radius: 170,
      pr: 8,
      pos: this.sunAt(new Vector3()),
      // named while the wall is drawn (the inscription also fades by its size on screen)
      rule: () => this.on && this.shown > 0.3,
    });
    this.engine.dirty();
  }

  setOn(on: boolean) {
    this.on = on;
  }

  update(ctx: FrameContext) {
    const { mesh, grid, radius } = this;
    if (!mesh || !grid || !radius) return;
    const s = ctx.s;
    const [a, b, c, d] = RANGE;
    // the camera's place relative to the surface (1 on it): fade out while it passes through, so that the wall never
    // fills the screen edge-on; seen from inside, a little fainter
    const v = this.parent.worldToLocal(this.cam.copy(this.engine.camera.position));
    const p = v.length() / radius[shellVertexAt(grid, v.x, v.y, v.z)];
    const near = smoothstep(0.08, 0.4, Math.abs(p - 1)) * (p < 1 ? 0.6 : 1);
    const hdr = this.engine.hdr ? 1 : 2;
    this.shown = smoothstep(a, b, s) * (1 - smoothstep(c, d, s));
    const o = this.on ? OP * this.shown * near * hdr : 0;
    this.mat.uniforms.uOp.value = o;
    mesh.visible = o > 0.003;
  }
}
