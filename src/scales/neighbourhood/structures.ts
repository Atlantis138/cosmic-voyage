// Illustrative structures around the Sun: the heliosphere, the (hypothetical) Oort cloud, the Local Bubble and the
// course of the Radcliffe Wave, plus the names of the nearby star-forming clouds. The shells are sketches after the
// literature, drawn as faint glowing outlines (never as points, which would look like measured objects).
import {
  AdditiveBlending,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  DoubleSide,
  Group,
  Line,
  LineDashedMaterial,
  Mesh,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
} from 'three';
import { CRADLES, GROUPS, STRUCT_NAMES } from '../../content/strings/zh/neighbourhood';
import { eclipticToFrameQuaternion, galacticToHelio } from '../../engine/core/frames';
import { AU, smoothstep } from '../../engine/core/units';
import type { Engine, FrameContext } from '../../engine/render/engine';

const VS = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
varying vec3 vN; varying vec3 vV;
void main(){
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal);
  vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}`;

const FS = /* glsl */ `
#include <logdepthbuf_pars_fragment>
uniform vec3 uCol; uniform float uOp;
varying vec3 vN; varying vec3 vV;
void main(){
  float rim = 1.0 - abs(dot(normalize(vN), normalize(vV)));
  float a = uOp * pow(rim, 6.0);
  gl_FragColor = vec4(uCol * a, 1.0);
  #include <logdepthbuf_fragment>
}`;

interface Shell {
  mesh: Mesh;
  mat: ShaderMaterial;
  /** view scales (pc) between which it shows: fade in a..b, out c..d */
  range: [number, number, number, number];
  op: number;
  /** semi-axes (pc, in the mesh's own frame): to tell how close the camera is to the surface */
  r: Vector3;
}

function shellMat(col: string): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { uCol: { value: new Color(col) }, uOp: { value: 0 } },
    vertexShader: VS,
    fragmentShader: FS,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    side: DoubleSide,
  });
}

/** a sphere squeezed along its axes and, for irregular shapes, rippled by a few low-order waves */
function blob(r: [number, number, number], ripple: number, seed: number): SphereGeometry {
  const g = new SphereGeometry(1, 64, 40);
  const p = g.attributes.position;
  const v = new Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const w =
      1 +
      ripple *
        (0.5 * Math.sin(3 * v.x + seed) * Math.cos(2 * v.z + 1.3 * seed) +
          0.35 * Math.sin(5 * v.y + 2 * seed) +
          0.25 * Math.cos(4 * v.x - 3 * v.z + seed));
    p.setXYZ(i, v.x * r[0] * w, v.y * r[1] * w, v.z * r[2] * w);
  }
  g.computeVertexNormals();
  return g;
}

export class Structures {
  readonly root = new Group();
  private shells: Shell[] = [];
  private wave: Line;
  private waveMat: LineDashedMaterial;
  private on = true;
  private cam = new Vector3();

  constructor(
    readonly engine: Engine,
    private sunAt: (v: Vector3) => (out: Vector3) => Vector3,
    on: () => boolean,
  ) {
    // heliosphere: the nose faces the interstellar wind (from Galactic l 5, b 12), the tail trails behind
    const up = galacticToHelio(5, 12, 1).normalize();
    const add = (
      r: [number, number, number],
      ripple: number,
      seed: number,
      unit: number,
      col: string,
      range: Shell['range'],
      op: number,
      dir?: Vector3,
      shift = 0,
    ) => {
      const geo = blob(r, ripple, seed).scale(unit, unit, unit);
      const mat = shellMat(col);
      const mesh = new Mesh(geo, mat);
      mesh.frustumCulled = false;
      if (dir) {
        mesh.quaternion.setFromUnitVectors(new Vector3(1, 0, 0), dir);
        mesh.position.copy(dir).multiplyScalar(shift);
      }
      this.root.add(mesh);
      this.shells.push({ mesh, mat, range, op, r: new Vector3(...r).multiplyScalar(unit) });
    };
    const H: Shell['range'] = [15 * AU, 60 * AU, 3000 * AU, 12000 * AU];
    // heliopause ~120 AU at the nose, a tail downwind; the termination shock inside it, ~90 AU, nearly round
    add([200, 140, 140], 0, 0, AU, '#8fc8e8', H, 0.16, up, -80 * AU);
    add([105, 92, 92], 0, 0, AU, '#7aa8d8', H, 0.07, up, -15 * AU);
    // Oort cloud: a flattened inner (Hills) cloud near the ecliptic and a round outer cloud to ~100 000 AU
    add([20000, 20000, 9000], 0.04, 1, AU, '#c9b48a', [800 * AU, 3000 * AU, 0.4, 1.5], 0.12);
    // flattened towards the ecliptic (the geometry's z is the ecliptic pole)
    this.shells[this.shells.length - 1].mesh.quaternion.copy(eclipticToFrameQuaternion());
    add([100000, 100000, 100000], 0.03, 2, AU, '#d8c69a', [0.02, 0.1, 1.6, 4], 0.12);
    // Local Bubble: a cavity of hot thin gas ~300 pc across, open towards the halo (a "chimney"); Sun near its middle
    add([170, 230, 140], 0.12, 3, 1, '#e8a088', [650, 950, 2500, 9000], 0.16);
    this.shells[this.shells.length - 1].mesh.position.set(-20, 30, 10);
    // the Radcliffe Wave: through the clouds it links, from Canis Major to Cygnus X
    const pts = [
      [224, -2, 1150],
      [209, -19, 420],
      [172, -15, 140],
      [159, -20, 295],
      [110, 15, 350],
      [85, -1, 795],
      [80, 1, 1400],
    ].map(([l, b, d]) => galacticToHelio(l, b, d));
    const curve = new CatmullRomCurve3(pts, false, 'centripetal');
    this.waveMat = new LineDashedMaterial({
      color: 0x9fd8ff,
      dashSize: 30,
      gapSize: 20,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.wave = new Line(new BufferGeometry().setFromPoints(curve.getPoints(120)), this.waveMat);
    this.wave.computeLineDistances();
    this.wave.frustumCulled = false;
    this.root.add(this.wave);
    // labels
    const L = engine.labels;
    const lab = (text: string, v: Vector3, show: (s: number) => boolean, pr = 4) =>
      L.add({ text, kind: 'illus', pr, pos: sunAt(v), rule: (ctx) => on() && this.on && show(ctx.s) });
    const nose = up.clone();
    lab(STRUCT_NAMES.helio, nose.clone().multiplyScalar(122 * AU), (s) => s > H[1] && s < H[2]);
    lab(STRUCT_NAMES.shock, nose.clone().multiplyScalar(90 * AU), (s) => s > H[1] && s < 600 * AU, 3);
    lab(STRUCT_NAMES.hills, new Vector3(20000 * AU, 0, 0), (s) => s > 3000 * AU && s < 0.3);
    lab(STRUCT_NAMES.oort, new Vector3(0, 0.49, 0), (s) => s > 0.1 && s < 2.5);
    lab(STRUCT_NAMES.bubble, new Vector3(-20, 270, 10), (s) => s > 800 && s < 3000);
    lab(STRUCT_NAMES.wave, curve.getPoint(0.72), (s) => s > 400 && s < 2e4);
    for (const [name, l, b, d] of GROUPS)
      L.add({
        text: name,
        kind: 'cl',
        pr: 6,
        pos: sunAt(galacticToHelio(l, b, d)),
        rule: (ctx) => ctx.s > 3 && ctx.s < 1500,
      });
    for (const [name, l, b, d] of CRADLES)
      L.add({
        text: name,
        kind: 'cl',
        pr: 5,
        pos: sunAt(galacticToHelio(l, b, d)),
        rule: (ctx) => on() && ctx.s > 60 && ctx.s < 6000,
      });
  }

  /** shown at all (the switch in the panel) */
  setOn(on: boolean) {
    this.on = on;
  }

  update(ctx: FrameContext): boolean {
    const s = ctx.s;
    const hdr = this.engine.hdr ? 1 : 2;
    this.root.updateWorldMatrix(true, true);
    for (const sh of this.shells) {
      const [a, b, c, d] = sh.range;
      // the camera's place relative to the surface (1 on it): fade out while it passes through, so that the shell
      // never fills the screen edge-on; seen from inside, a little fainter
      const p = sh.mesh.worldToLocal(this.cam.copy(this.engine.camera.position)).divide(sh.r).length();
      const near = smoothstep(0.08, 0.4, Math.abs(p - 1)) * (p < 1 ? 0.6 : 1);
      const o = this.on ? sh.op * smoothstep(a, b, s) * (1 - smoothstep(c, d, s)) * near * hdr : 0;
      sh.mat.uniforms.uOp.value = o;
      sh.mesh.visible = o > 0.003;
    }
    const w = this.on ? 0.7 * smoothstep(200, 600, s) * (1 - smoothstep(1.5e4, 4e4, s)) : 0;
    this.waveMat.opacity = w;
    this.wave.visible = w > 0.01;
    return false;
  }
}
