// The universe of galaxies (ported from my-pages/cosmic-web/map3d, aligned with its #34): the Local Group, nearby
// galaxies, all-sky and deep redshift surveys, quasars, and the overlays that explain them (supercluster contours,
// filaments, voids, the cosmic microwave background). Positions are absolute Galactocentric parsecs inside the
// engine's world. Brightness: the shared modes of scales/brightness.ts; exposure and compensation are the galaxies' own.
import {
  AdditiveBlending,
  BackSide,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  Line,
  LineBasicMaterial,
  LineSegments,
  Matrix3,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  ShaderMaterial,
  SphereGeometry,
  SRGBColorSpace,
  TextureLoader,
  Vector3,
} from 'three';
import { CMB_NAME, MW_NAME, VIEWS, ZOA_NAME } from '../../content/strings/zh/cosmic';
import { COSMIC_RINGS, fmtGyr, zRing } from '../../content/strings/zh/units';
import { galacticToFrameQuaternion, galacticToHelio, radecToHelio, SUN } from '../../engine/core/frames';
import { Store } from '../../engine/core/store';
import { D2R, smoothstep } from '../../engine/core/units';
import { type LayerSpec, PointDataset } from '../../engine/data/pointCloud';
import type { LabelSpec } from '../../engine/labels/labels';
import type { Engine, FrameContext, Landmark, SceneModule } from '../../engine/render/engine';
import { rampTexture, rawColor } from '../../engine/render/ramps';
import { type BrightnessState, eyeWeight, limitingMag } from '../brightness';
import { absPos, goTo, type NamedView, PC_LY, sph } from '../common';

/** the CMB sphere: brightness and saturation of the map (1 = as the image) */
const CMB_GAIN = 0.09;
const CMB_SAT = 0.6;

const MPC = 1e6;
const UP = new Vector3(0, 1, 0);

interface CLayer extends LayerSpec {
  sc: string;
  tint?: string;
  maxPx: number;
  minPx?: number;
  gain?: number;
  deep?: boolean;
  sharp?: number;
  hidden?: boolean;
  off?: boolean;
}

// sizes in pc (a galaxy is ~ 30 kpc across; scaled with luminosity in the shader)
const LAYERS: CLayer[] = [
  { id: 'lg', sc: '#ffffff', size: 12000, maxPx: 22, minPx: 2.2, full: true, gain: 2 },
  { id: 'lv', sc: '#ffe7a3', size: 12000, maxPx: 18, minPx: 2, full: true, gain: 2.5 },
  { id: 'mpp', sc: '#ffc46b', size: 15000, maxPx: 14, minPx: 1.6, full: true, gain: 1.6 },
  { id: 'cf4', sc: '#5fe0c0', tint: '#5fe0c0', size: 15000, maxPx: 10, full: true, off: true, gain: 1.6 },
  { id: 'sdss', sc: '#ff9f7a', size: 12000, maxPx: 8 },
  { id: 'desi', sc: '#8fd0ff', size: 12000, maxPx: 8 },
  { id: 'boss', sc: '#ffb070', tint: '#ffb070', size: 20000, maxPx: 6, minPx: 1.8, deep: true },
  { id: 'lrg', sc: '#ff6a5a', tint: '#ff7a52', size: 20000, maxPx: 6, minPx: 1.8, deep: true },
  { id: 'elg', sc: '#6f8cff', tint: '#7aa6ff', size: 20000, maxPx: 6, minPx: 1.8, deep: true },
  { id: 'qso', sc: '#c08cff', tint: '#d2b4ff', size: 30000, maxPx: 6, minPx: 1.8, deep: true },
  { id: 'void', sc: '#3d6bff', tint: '#2f5cff', size: 9e6, maxPx: 60, minPx: 4, sharp: 0, hidden: true, gain: 0.35 },
];
export const COSMIC_LAYERS = LAYERS;

export type SlabKind = 'eq' | 'view';

export interface CosmicState {
  /** weight of the luminosity in the light map: 0 every galaxy alike, 1 in proportion to its light */
  lw: number;
  survey: boolean;
  sys: boolean;
  comp: number;
  exposure: number;
  sharp: number;
  layers: Record<string, boolean>;
  iso: boolean;
  fil: boolean;
  void: boolean;
  cmb: boolean;
  /** brightness of the CMB sphere (1: the default) */
  cmbK: number;
  zoa: boolean;
  sg: boolean;
  slab: boolean;
  /** the slice: through the Milky Way, along the celestial equator or facing the view */
  slabKind: SlabKind;
  /** thickness of the slice, 0..1 -> 3 .. 300 Mpc */
  slabW: number;
  rings: boolean;
  budget: number;
}

/** full thickness of the slice (pc) */
export const slabThickness = (w: number) => 3 * 100 ** w * 1e6;
/** slider value for a thickness in Mpc */
const thickW = (mpc: number) => Math.log(mpc / 3) / Math.log(100);

const gr = (v: number) => (v - 0.1) / 1.0;
// gains: light (galaxies per point x luminosity), density (records per point), naked eye
const K0 = 0.05;
const KD = 0.05;
const KE = 0.05;
/** a galaxy is ~26 magnitudes brighter than a star like the Sun: the same limiting magnitude would be far too deep */
const EYE_OFFSET = -26;

interface Extras {
  labels: [string, number, number, number, number, number, number, string][];
  galaxies: (string | number)[][];
  filaments: { file: string; lo: number[]; hi: number[] };
  iso: { meshes: { file: string; level: number; lo: number[]; hi: number[] }[] };
  sg: { x: number[]; y: number[]; z: number[] };
  cmb: { file: string; r: number };
  ztab: { z: number[]; d: number[]; t: number[] };
}

function interp(x: number, xs: number[], ys: number[]): number {
  if (x <= xs[0]) return ys[0];
  for (let i = 1; i < xs.length; i++)
    if (x <= xs[i]) {
      const t = (x - xs[i - 1]) / (xs[i] - xs[i - 1]);
      return ys[i - 1] + t * (ys[i] - ys[i - 1]);
    }
  return ys[ys.length - 1];
}

/** galaxy disc texture: a soft spiral, elliptical or irregular sketch */
function discTexture(kind: string, seed: number) {
  const N = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = N;
  const g = cv.getContext('2d')!;
  const c = N / 2;
  const r = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const core = kind === 'e' ? 0.9 : 0.55;
  const rg = g.createRadialGradient(c, c, 0, c, c, c);
  rg.addColorStop(0, `rgba(255,236,205,${core})`);
  rg.addColorStop(0.12, `rgba(255,226,190,${core * 0.55})`);
  rg.addColorStop(kind === 'e' ? 0.5 : 0.45, `rgba(225,225,255,${kind === 'e' ? 0.18 : 0.12})`);
  rg.addColorStop(1, 'rgba(200,210,255,0)');
  g.fillStyle = rg;
  g.fillRect(0, 0, N, N);
  g.globalCompositeOperation = 'lighter';
  if (kind === 'sb' || kind === 'sc') {
    for (let arm = 0; arm < 2; arm++)
      for (let k = 0; k < 520; k++) {
        const tt = k / 520;
        const ang = arm * Math.PI + tt * 4.2 + (r() - 0.5) * 0.35;
        const rad = c * (0.1 + 0.85 * tt) * (1 + (r() - 0.5) * 0.12);
        g.fillStyle = `rgba(170,195,255,${(0.05 + 0.06 * (1 - tt)).toFixed(3)})`;
        g.beginPath();
        g.arc(c + rad * Math.cos(ang), c + rad * Math.sin(ang), 2 + r() * 5, 0, 6.283);
        g.fill();
      }
  } else if (kind === 'irr') {
    for (let q = 0; q < 160; q++) {
      const a = r() * 6.283;
      const rr = c * 0.6 * Math.sqrt(r());
      g.fillStyle = 'rgba(190,205,255,0.06)';
      g.beginPath();
      g.arc(c + rr * Math.cos(a) * 1.3, c + rr * Math.sin(a) * 0.8, 3 + r() * 9, 0, 6.283);
      g.fill();
    }
  }
  return new CanvasTexture(cv);
}

export class CosmicModule implements SceneModule {
  readonly id = 'cosmic';
  readonly store: Store<CosmicState>;
  readonly root = new Group();
  readonly ds: PointDataset;
  ready = false;
  /** 0..1: how much of the extragalactic universe is drawn (it fades in beyond the Milky Way) */
  fade = 0;
  views: NamedView[] = [];
  ex!: Extras;
  /** galactic -> display frame basis for the supergalactic frame (columns: SGX, SGZ, -SGY) */
  sgBasis = new Matrix3();
  sgUp = new Vector3(0, 1, 0);
  private autoK = 1;
  private minK = 1;
  private discs: { m: Mesh; o: number; mw?: boolean }[] = [];
  private ringGroup = new Group();
  private rings: { line: Line; R: number; op: number }[] = [];
  private zoa: LineSegments | null = null;
  private iso: Group | null = null;
  private isoFade = { value: 1 };
  private fil: Group | null = null;
  private filU = { uSlabN: { value: new Vector3(0, 0, 1) }, uSlabD: { value: 0 }, uSlabW: { value: 0 }, uOp: { value: 0.6 } };
  private cmb: Mesh | null = null;
  /** normal of the slice (a plane through the Milky Way, fixed in space) */
  readonly slabN = new Vector3(0, 1, 0);
  private landmarkAbs: Vector3[] = [];
  private lmPos: Vector3[] = [];
  private gainsKey = '';
  private liveKey = '';
  private sgM = new Matrix4();

  constructor(
    readonly engine: Engine,
    readonly url: string,
    readonly bright: Store<BrightnessState>,
  ) {
    this.store = new Store<CosmicState>({
      lw: 0,
      survey: false,
      sys: true,
      comp: 0.25,
      exposure: 0,
      sharp: 0.6,
      layers: Object.fromEntries(LAYERS.map((l) => [l.id, !l.off && !l.hidden])),
      iso: false,
      fil: false,
      void: false,
      cmb: true,
      cmbK: 1,
      zoa: false,
      sg: false,
      slab: false,
      slabKind: 'eq',
      slabW: thickW(64),
      rings: true,
      budget: engine.isMobile ? 1_000_000 : 3_500_000,
    });
    const ramp = rampTexture([
      [0, '#7ea6ff'],
      [gr(0.35), '#9dbaff'],
      [gr(0.48), '#d6e0ff'],
      [gr(0.58), '#fff3e2'],
      [gr(0.66), '#ffe2b4'],
      [gr(0.74), '#ffcf8a'],
      [gr(0.82), '#ffbb6e'],
      [1, '#ff9a55'],
    ]);
    this.ds = new PointDataset({
      url,
      flavour: 'galaxies',
      layers: LAYERS,
      ramp,
      color: (id: string) => {
        const L = LAYERS.find((l) => l.id === id)!;
        return rawColor(L.tint || L.sc);
      },
      mref: -21.5,
      hdr: engine.hdr,
      onChange: () => engine.dirty(),
    });
    this.root.add(this.ds.root, this.ringGroup);
    engine.world.add(this.root);
    this.store.subscribe(() => {
      this.gainsKey = '';
      this.liveKey = '';
      this.applyState();
      engine.dirty();
    });
    bright.subscribe(() => {
      this.gainsKey = '';
      engine.dirty();
    });
  }

  async load() {
    const M = await this.ds.load();
    this.ex = M.extras as unknown as Extras;
    for (const P of this.ds.parts) {
      const u = P.mat.uniforms;
      (u.uSunRel.value as Vector3).copy(SUN).sub(P.group.position);
      u.uTint.value = (P.layer.spec as CLayer).tint ? 1 : 0;
    }
    const sg = this.ex.sg;
    const sx = new Vector3(...(sg.x as [number, number, number]));
    const sy = new Vector3(...(sg.y as [number, number, number]));
    const sz = new Vector3(...(sg.z as [number, number, number]));
    this.sgBasis.set(sx.x, sz.x, -sy.x, sx.y, sz.y, -sy.y, sx.z, sz.z, -sy.z);
    this.sgUp.copy(sz);
    this.makeDiscs();
    this.makeZoA();
    this.makeRings();
    this.makeLabels();
    this.defineViews();
    this.ready = true;
    this.applyState();
  }

  dOfZ(z: number): number {
    return this.ex ? interp(z, this.ex.ztab.z, this.ex.ztab.d) : ((z * 299792) / 70) * MPC;
  }
  zOfD(d: number): number {
    return this.ex ? interp(d, this.ex.ztab.d, this.ex.ztab.z) : (d / MPC) * (70 / 299792);
  }
  /** light travel time (Gyr) from a comoving distance (pc) */
  tOfD(d: number): number {
    return this.ex ? interp(d, this.ex.ztab.d, this.ex.ztab.t) : (d / MPC) * 3.26e-3;
  }

  private applyState() {
    if (!this.ready) return;
    const st = this.store.get();
    this.ds.budget = st.budget;
    this.ds.useSys = st.sys;
    for (const L of this.ds.layers.values()) L.on = L.spec.id === 'void' ? st.void : st.layers[L.spec.id] !== false;
    if (st.iso) this.loadIso();
    if (st.fil) this.loadFil();
    if (st.cmb) this.makeCmb();
  }

  // ---------------- sketches and overlays ----------------
  private addDisc(pos: Vector3, dia: number, kind: string, major: number[], normal: number[], opacity: number, mw = false) {
    const m = new Mesh(
      new PlaneGeometry(dia, dia),
      new MeshBasicMaterial({
        map: discTexture(kind, 97 + this.discs.length * 131),
        transparent: true,
        opacity,
        blending: AdditiveBlending,
        depthWrite: false,
        // solid bodies (planets) hide it; points write no depth, so stars never do
        depthTest: true,
        side: DoubleSide,
      }),
    );
    m.position.copy(pos);
    const n = new Vector3(normal[0], normal[1], normal[2]).normalize();
    const x = new Vector3(major[0], major[1], major[2]).normalize();
    x.sub(n.clone().multiplyScalar(x.dot(n))).normalize();
    const y = new Vector3().crossVectors(n, x);
    m.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(x, y, n));
    m.renderOrder = -2;
    this.root.add(m);
    this.discs.push({ m, o: opacity, mw });
  }

  private makeDiscs() {
    // the Milky Way: a face-on sketch, 34 kpc across, standing in for the real stars when seen from afar
    this.addDisc(new Vector3(0, 0, 0), 34000, 'sb', [1, 0, 0], [0, 1, 0], 0.9, true);
    for (const g of this.ex.galaxies) {
      const n = g as number[];
      this.addDisc(new Vector3(n[1], n[2], n[3]), n[4], g[5] as string, [n[6], n[7], n[8]], [n[9], n[10], n[11]], 0.7);
    }
  }

  /** zone of avoidance: |b| < 8 deg, drawn as circles at b = +-8 deg (a filled cone would cover the screen from inside) */
  private makeZoA() {
    const B = 8 * D2R;
    const pos: number[] = [];
    const n = 192;
    for (const sg of [-1, 1])
      for (const R0 of [50, 100, 200, 400, 800]) {
        const R = R0 * MPC;
        for (let i = 0; i < n; i++) {
          const a0 = (i / n) * Math.PI * 2;
          const a1 = ((i + 1) / n) * Math.PI * 2;
          pos.push(R * Math.cos(B) * Math.cos(a0), sg * R * Math.sin(B), R * Math.cos(B) * Math.sin(a0));
          pos.push(R * Math.cos(B) * Math.cos(a1), sg * R * Math.sin(B), R * Math.cos(B) * Math.sin(a1));
        }
      }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(pos, 3));
    this.zoa = new LineSegments(
      g,
      new LineBasicMaterial({
        color: rawColor(0xff6a4a),
        transparent: true,
        opacity: 0,
        depthWrite: false,
        // solid bodies (planets) hide it; points write no depth, so stars never do
        depthTest: true,
        blending: AdditiveBlending,
      }),
    );
    this.zoa.renderOrder = -3;
    this.zoa.quaternion.copy(galacticToFrameQuaternion());
    this.root.add(this.zoa);
  }

  private makeRings() {
    const add = (R: number, text: string, col = 0x3d4a5e) => {
      const pts: Vector3[] = [];
      for (let i = 0; i <= 256; i++) {
        const a = (i / 256) * Math.PI * 2;
        pts.push(new Vector3(R * Math.cos(a), 0, R * Math.sin(a)));
      }
      const line = new Line(
        new BufferGeometry().setFromPoints(pts),
        new LineBasicMaterial({ color: rawColor(col), transparent: true, opacity: 0.5, depthWrite: false }),
      );
      this.ringGroup.add(line);
      const r = { line, R, op: 0 };
      this.rings.push(r);
      const p = new Vector3(-R * Math.cos(0.55), 0, R * Math.sin(0.55));
      const ring = pts.filter((_, i) => i % 4 === 0);
      this.engine.labels.add({
        text,
        kind: 'ring',
        shape: 'line',
        tier: 4,
        pr: 2,
        pos: (out) => this.engine.toLocal(out.copy(p).applyQuaternion(this.ringGroup.quaternion), out),
        path: {
          n: ring.length,
          at: (i, out) => this.engine.toLocal(out.copy(ring[i]).applyQuaternion(this.ringGroup.quaternion), out),
        },
        rule: () => r.op > 0.3 && this.ringGroup.visible,
      });
    };
    for (const [ly, t] of COSMIC_RINGS) add(ly / PC_LY, t);
    for (const z of [0.5, 1, 2, 4]) add(this.dOfZ(z), zRing(z, fmtGyr(this.tOfD(this.dOfZ(z)))), 0x4a3d5e);
  }

  private loadIso() {
    if (this.iso || !this.ex.iso) return;
    this.iso = new Group();
    this.root.add(this.iso);
    const cols = ['#ffb35c', '#fff0c8'];
    const ops = [0.09, 0.12];
    this.ex.iso.meshes.forEach((m, k) => {
      if (m.level < 3) return; // the lower level traces every filament: too busy over the galaxies
      fetch(this.url + m.file)
        .then((r) => r.arrayBuffer())
        .then((buf) => {
          const hd = new Uint32Array(buf, 0, 2);
          const nv = hd[0];
          const nf = hd[1];
          const q = new Int16Array(buf, 8, nv * 3);
          const f = new Uint32Array(buf, 8 + nv * 6 + ((nv * 6) % 4 ? 2 : 0), nf * 3);
          const p = new Float32Array(nv * 3);
          // vertices relative to the box corner (the mesh sits at `lo`): float32 keeps sub-kpc precision
          for (let i = 0; i < nv; i++)
            for (let j = 0; j < 3; j++) p[i * 3 + j] = ((q[i * 3 + j] / 32767) * 0.5 + 0.5) * (m.hi[j] - m.lo[j]);
          const g = new BufferGeometry();
          g.setAttribute('position', new BufferAttribute(p, 3));
          g.setIndex(new BufferAttribute(f, 1));
          g.computeVertexNormals();
          const mesh = new Mesh(
            g,
            new ShaderMaterial({
              uniforms: { uCol: { value: rawColor(cols[k]) }, uOp: { value: ops[k] }, uFade: this.isoFade },
              transparent: true,
              depthWrite: false,
              // solid bodies (planets) hide it; points write no depth, so stars never do
              depthTest: true,
              side: DoubleSide,
              blending: AdditiveBlending,
              vertexShader:
                'varying vec3 vN; varying vec3 vV; void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
              fragmentShader:
                'uniform vec3 uCol; uniform float uOp; uniform float uFade; varying vec3 vN; varying vec3 vV; void main(){ float f = 1.0 - abs(dot(normalize(vN), normalize(vV))); gl_FragColor = vec4(uCol * uOp * uFade * (0.02 + 0.6 * pow(f, 3.0)), 1.0); }',
            }),
          );
          mesh.position.set(m.lo[0], m.lo[1], m.lo[2]);
          mesh.renderOrder = -1;
          mesh.frustumCulled = false;
          this.iso?.add(mesh);
          this.engine.dirty();
        });
    });
  }

  private loadFil() {
    if (this.fil || !this.ex.filaments) return;
    const m = this.ex.filaments;
    this.fil = new Group();
    this.fil.position.set(m.lo[0], m.lo[1], m.lo[2]);
    this.root.add(this.fil);
    fetch(this.url + m.file)
      .then((r) => r.arrayBuffer())
      .then((buf) => {
        const q = new Int16Array(buf);
        const n = q.length / 3;
        const p = new Float32Array(n * 3);
        for (let i = 0; i < n; i++)
          for (let j = 0; j < 3; j++) p[i * 3 + j] = ((q[i * 3 + j] / 32767) * 0.5 + 0.5) * (m.hi[j] - m.lo[j]);
        const g = new BufferGeometry();
        g.setAttribute('position', new BufferAttribute(p, 3));
        const ls = new LineSegments(
          g,
          new ShaderMaterial({
            uniforms: this.filU,
            transparent: true,
            blending: AdditiveBlending,
            depthWrite: false,
            // solid bodies (planets) hide it; points write no depth, so stars never do
            depthTest: true,
            vertexShader:
              'uniform vec3 uSlabN; uniform float uSlabD; uniform float uSlabW; varying float vA; void main(){ vA = uSlabW > 0.0 ? 1.0 - smoothstep(uSlabW * 0.6, uSlabW, abs(dot(position, uSlabN) - uSlabD)) : 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
            fragmentShader:
              'uniform float uOp; varying float vA; void main(){ if (vA < 0.01) discard; gl_FragColor = vec4(vec3(0.4, 0.85, 1.0) * uOp * vA, 1.0); }',
          }),
        );
        ls.frustumCulled = false;
        this.fil?.add(ls);
        this.engine.dirty();
      });
  }

  private makeCmb() {
    if (this.cmb || !this.ex.cmb) return;
    const tex = new TextureLoader().load(this.url + this.ex.cmb.file, () => this.engine.dirty());
    tex.anisotropy = this.engine.renderer.capabilities.getMaxAnisotropy();
    // the map is an sRGB image: decoded, its mid-tones are no longer lifted. Dimmed and a little desaturated, so that
    // a sphere filling the view reads as a backdrop, not a glare (the pattern, the measured part, stays as clear)
    tex.colorSpace = SRGBColorSpace;
    const mat = new MeshBasicMaterial({
      map: tex,
      color: new Color(CMB_GAIN, CMB_GAIN, CMB_GAIN),
      side: BackSide,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      depthTest: false,
    });
    mat.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace(
        '#include <map_fragment>',
        `#include <map_fragment>
         diffuseColor.rgb = mix( vec3( dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) ) ), diffuseColor.rgb, ${CMB_SAT.toFixed(2)} );`,
      );
    };
    this.cmb = new Mesh(new SphereGeometry(this.ex.cmb.r, 160, 80), mat);
    this.cmb.position.copy(SUN);
    // the map is laid out in Galactic coordinates (D65)
    this.cmb.quaternion.copy(galacticToFrameQuaternion());
    this.cmb.renderOrder = -10;
    this.cmb.frustumCulled = false;
    this.root.add(this.cmb);
  }

  // ---------------- labels ----------------
  private inSlab(abs: Vector3): boolean {
    const w = this.filU.uSlabW.value;
    return w <= 0 || Math.abs(abs.dot(this.slabN) - this.slabDAbs) < w * 1.5;
  }
  private slabDAbs = 0;
  /** 0..1: how far the slice has come in (eased in update) */
  private slabK = 0;
  /** 0..1: how far the filaments have come in */
  private filK = 0;

  private makeLabels() {
    const e = this.engine;
    const st = () => this.store.get();
    e.labels.add({
      text: MW_NAME,
      kind: 'mw',
      shape: 'auto',
      tier: 1,
      radius: 15000,
      pr: 10,
      pos: absPos(e, [0, 0, 0]),
      rule: (ctx) => ctx.s >= 2.5e5 && ctx.s <= 6e7,
      go: () => goTo(e, () => e.toLocal(new Vector3()), 1.2e5),
    });
    const PR: Record<string, number> = { huge: 9, big: 8, gal: 6, sc: 6.5, cl: 5.5, grp: 5, void: 5.2 };
    // how each class is named: galaxies, groups and clusters as notes; superclusters and voids inscribed across their
    // extent (typical radii, pc), notes while small on screen
    const FORM: Record<string, Pick<LabelSpec, 'shape' | 'tier' | 'radius'>> = {
      huge: { shape: 'auto', tier: 1, radius: 80 * MPC },
      sc: { shape: 'auto', tier: 2, radius: 25 * MPC },
      void: { shape: 'auto', tier: 2, radius: 20 * MPC },
      grp: { tier: 3 },
      big: { tier: 2 },
      cl: { tier: 3 },
      gal: { tier: 3 },
    };
    for (const l of this.ex.labels) {
      const p = new Vector3(l[1], l[2], l[3]);
      const [go, near, far, cls] = [l[4], l[5], l[6], l[7]];
      e.labels.add({
        text: l[0],
        kind: cls,
        ...FORM[cls],
        pr: PR[cls] || 4,
        pos: absPos(e, p),
        rule: (ctx, d) =>
          // the same rule whether orbiting or flying: the view scale or the distance to the label in range
          this.fade > 0.3 && ((ctx.s >= near && ctx.s <= far) || (d > near * 0.3 && d <= far)) && this.inSlab(p),
        go: go ? () => goTo(e, () => e.toLocal(p), go) : undefined,
      });
      if (/big|cl|sc|gal|grp/.test(cls)) this.landmarkAbs.push(p);
    }
    this.landmarkAbs.push(new Vector3());
    const cmbP = galacticToHelio(300, 35, this.ex.cmb.r * 0.999).add(SUN);
    e.labels.add({
      text: CMB_NAME,
      kind: 'cmb',
      shape: 'sky',
      tier: 1,
      pr: 8,
      pos: absPos(e, cmbP),
      rule: (ctx) => st().cmb && ctx.s > 9e9,
    });
    const zoaP = galacticToHelio(250, 0, 160 * MPC).add(SUN);
    e.labels.add({
      text: ZOA_NAME,
      kind: 'zoa',
      shape: 'sky',
      tier: 2,
      pr: 5,
      pos: absPos(e, zoaP),
      rule: (ctx) => st().zoa && ctx.s > 6e7 && ctx.s < 1.2e9,
    });
  }

  // ---------------- views ----------------
  labPos(name: string): Vector3 {
    const l = this.ex.labels.find((x) => x[0] === name);
    return l ? new Vector3(l[1], l[2], l[3]) : new Vector3();
  }

  private defineViews() {
    const m31 = this.labPos('仙女座星系 M31');
    const virgo = this.labPos('室女座星系团');
    const ga = this.labPos('巨引源');
    const coma = this.labPos('后发座星系团');
    const eq = (ra: number, dec: number, d: number) => radecToHelio(ra, dec, d).add(SUN);
    const npole = radecToHelio(0, 90, 1).normalize();
    const M = MPC;
    const s = (r: number, p: number, a: number) => sph(r * M, p, a);
    const view = (id: string, t: Vector3 | number[], c: number[], fr: 'gal' | 'sg' = 'gal'): NamedView => {
      const cam = new Vector3(c[0], c[1], c[2]);
      if (fr === 'sg') cam.applyMatrix3(this.sgBasis);
      const tt = t instanceof Vector3 ? t : new Vector3(t[0], t[1], t[2]);
      return {
        id,
        name: VIEWS[id].name,
        view: {
          anchor: 'gc',
          target: tt.toArray() as [number, number, number],
          cam: cam.toArray() as [number, number, number],
          up: fr === 'sg' ? (this.sgUp.toArray() as [number, number, number]) : undefined,
        },
      };
    };
    const los = coma.clone().normalize();
    const side = new Vector3().crossVectors(los, new Vector3(0, 1, 0)).normalize();
    const webT = eq(185, 2, 330 * M);
    const webC = npole
      .clone()
      .multiplyScalar(1250 * M)
      .add(radecToHelio(185, 0, 1).multiplyScalar(-250 * M));
    this.views = [
      view('lg', m31.clone().multiplyScalar(0.42), s(1.5, 62, 215)),
      view('lv', [0, 0, 0], s(22, 70, 200), 'sg'),
      view('virgo', virgo.clone().multiplyScalar(0.55), s(95, 64, 240), 'sg'),
      view('lan', ga.clone().multiplyScalar(0.45), s(380, 55, 230), 'sg'),
      view('zoa', [0, 0, 0], s(420, 84, 200)),
      view('sc', [0, 0, 0], s(900, 50, 235), 'sg'),
      view('web', webT, webC.toArray()),
      view(
        'fog',
        coma,
        side
          .multiplyScalar(70 * M)
          .add(new Vector3(0, 22 * M, 0))
          .toArray(),
      ),
      view(
        'voids',
        eq(185, 0, this.dOfZ(0.12)),
        npole
          .clone()
          .multiplyScalar(1300 * M)
          .add(radecToHelio(185, 0, 1).multiplyScalar(-200 * M))
          .toArray(),
      ),
      view('deep', [0, 0, 0], s(26000, 58, 150)),
      view('cmb', [0, 0, 0], s(52000, 62, 150)),
    ];
  }

  /** settings that suit each view (as in the original page); a slice is set by its kind and thickness (Mpc) */
  static LOOK: Record<string, Partial<CosmicState> & { thick?: number }> = {
    lg: { comp: 0.1, sg: false },
    lv: { comp: 0.2, sg: true },
    virgo: { comp: 0.2, sg: true },
    lan: { comp: 0.25, sg: true, iso: true },
    zoa: { comp: 0.25, sg: false, zoa: true, iso: true },
    sc: { comp: 0.3, sg: true, iso: true },
    web: { comp: 0.3, sg: false, slab: true, slabKind: 'eq', thick: 64, fil: true },
    fog: { comp: 0.25, sg: false, slab: true, slabKind: 'view', thick: 20, sys: false },
    voids: { comp: 0.3, sg: false, slab: true, slabKind: 'eq', thick: 24, void: true },
    deep: { comp: 0.3, sg: false, cmb: false },
    cmb: { comp: 0.3, sg: false, cmb: true },
  };

  /** apply a view's settings; overlays not named are switched off */
  look(id: string) {
    const { thick, ...rest } = CosmicModule.LOOK[id] || {};
    const v = this.views.find((x) => x.id === id);
    if (v && rest.slab) {
      const T = new Vector3(...v.view.target);
      const D = T.clone().sub(new Vector3(...v.view.cam).add(T));
      this.setPlane(rest.slabKind || 'eq', T, D);
    }
    this.store.set({
      iso: false,
      fil: false,
      void: false,
      zoa: false,
      cmb: true,
      slab: false,
      exposure: 0,
      ...rest,
      ...(thick ? { slabW: thickW(thick) } : {}),
    });
  }

  /**
   * Orient the slice: through the Milky Way (the apex of every survey cone), either the celestial equator (the classic
   * SDSS / DESI slice) or the plane holding the Milky Way and the centre of the view that faces the screen most
   * squarely. T: the centre of the view (absolute), D: the line of sight; both default to the current camera.
   */
  setPlane(kind: SlabKind, T?: Vector3, D?: Vector3) {
    const n = new Vector3();
    if (kind === 'eq') n.copy(radecToHelio(0, 90, 1)).normalize();
    else {
      const e = this.engine;
      const d = (D ? D.clone() : e.camera.getWorldDirection(new Vector3())).normalize();
      const t = (T ? T.clone() : e.nav.controls.target.clone().sub(e.world.position)).sub(SUN);
      if (t.length() > 0.5 * MPC) {
        const a = t.normalize();
        n.copy(d).addScaledVector(a, -d.dot(a));
      }
      // looking along the line from the Milky Way: just face the screen
      if (n.lengthSq() < 0.02) n.copy(d);
    }
    this.slabN.copy(n.normalize());
    if (this.store.get().slabKind !== kind) this.store.set({ slabKind: kind });
    this.engine.dirty();
  }

  /** Galactic or supergalactic plane horizontal (the up direction of the controls) */
  setFrame(sg: boolean) {
    this.store.set({ sg });
    this.engine.nav.setUp(sg ? this.sgUp : new Vector3(0, 1, 0));
  }

  // ---------------- per frame ----------------
  private autoExposure(s: number): number {
    const sM = s / MPC;
    let k = Math.min(40, Math.max(0.12, (1000 / Math.max(sM, 0.5)) ** 0.75));
    const w = this.filU.uSlabW.value;
    if (w > 0) k *= Math.min(3, Math.max(1, Math.sqrt(s / (2 * w))));
    return k;
  }

  private layerFade(L: CLayer, s: number): number {
    if (L.deep) return smoothstep(1.8e9, 6e9, s);
    if (L.id === 'void') return smoothstep(4e7, 1.6e8, s) * (1 - smoothstep(9e9, 2e10, s));
    if (L.id === 'sdss' || L.id === 'desi') return 1 - 0.75 * smoothstep(5e9, 1.6e10, s);
    return 1;
  }

  update(ctx: FrameContext): boolean {
    if (!this.ready) return false;
    const st = this.store.get();
    const s = ctx.s;
    // the extragalactic universe fades in beyond the Milky Way
    const fade = smoothstep(1e5, 6e5, s);
    this.fade = fade;
    this.root.visible = fade > 0.002;
    // layers fading in or out draw only part of their points (the light is kept: each point stands for more galaxies)
    const q = (x: number) => (x >= 1 ? 1 : x < 0.002 ? 0 : 2 ** (Math.round(Math.log2(x) * 3) / 3));
    let live = '';
    for (const L of this.ds.layers.values()) {
      const f = this.layerFade(L.spec as CLayer, s) * (fade > 0.002 ? 1 : 0);
      L.fade = f;
      L.frac = L.spec.full ? 1 : q(f * fade);
      live += L.live ? `${L.frac.toFixed(3)},` : '0,';
    }
    live += `|${st.budget}|${st.sys}`;
    if (live !== this.liveKey) {
      this.liveKey = live;
      this.ds.allocate();
    }
    // slice: a plane through the Milky Way, fixed in space, of fixed thickness. It comes and goes over 1.5 s: its
    // thickness narrows from everything to the slice, and with it the exposure and the depth cue change (switched
    // at once, the galaxies far away flashed bright as a scene with a slice began its flight)
    const sk0 = this.slabK;
    const step = (ctx.dt || 0.016) / 1.5;
    this.slabK = Math.max(0, Math.min(1, this.slabK + Math.max(-step, Math.min(step, (st.slab ? 1 : 0) - this.slabK))));
    const sk = smoothstep(0, 1, this.slabK);
    let slabbing = this.slabK !== sk0;
    if (sk > 0) {
      this.slabDAbs = SUN.dot(this.slabN);
      this.filU.uSlabN.value.copy(this.slabN);
      this.filU.uSlabD.value = this.slabDAbs - (this.fil ? this.fil.position.dot(this.slabN) : 0);
      this.filU.uSlabW.value = slabThickness(st.slabW) / 2 / Math.max(sk * sk, 1e-4);
      // distance rings lie in the slice, around the Milky Way: the classic wedge diagram
      this.ringGroup.quaternion.setFromUnitVectors(UP, this.slabN);
    } else {
      this.filU.uSlabW.value = 0;
      if (st.sg) this.ringGroup.quaternion.setFromRotationMatrix(this.sgM.setFromMatrix3(this.sgBasis));
      else this.ringGroup.quaternion.identity();
    }
    const ak = this.autoExposure(s);
    if (Math.abs(ak / this.autoK - 1) > 0.02) this.autoK = ak;
    const sM = s / MPC;
    this.minK = 1 + 0.7 * (1 - smoothstep(30, 400, sM));
    const key = `${this.autoK.toFixed(3)}|${this.minK.toFixed(2)}|${fade.toFixed(3)}|${[...this.ds.layers.values()].map((L) => L.fade.toFixed(3)).join()}|${ctx.pxScale.toFixed(0)}|${this.ds.parts.map((P) => P.drawn).join()}`;
    if (key !== this.gainsKey) {
      this.gainsKey = key;
      this.applyGains(ctx);
    }
    // per-frame uniforms (cheap): the blend with the naked eye, the slice and the depth cue
    const w = eyeWeight(this.bright.get().mode, s);
    const ml = limitingMag(s, this.bright.get().mode === 'auto' ? Math.min(0, st.exposure) : st.exposure, EYE_OFFSET);
    // depth cue: around the centre of the view (none in a slice, which already isolates a layer); its floor keeps the
    // distant universe as a faint background, more of it with more compensation
    const f0 = ctx.fly ? Math.max(this.engine.nearestLandmark() * 2, 1e4) : s;
    const focus = sk > 0.999 ? 1e15 : f0 / (1 - sk) ** 2;
    // capped well below 1, so that the distant survey never outshines the region looked at
    const far = Math.min(0.45, (0.15 + 1.5 * st.comp) / this.autoK);
    for (const P of this.ds.parts) {
      const u = P.mat.uniforms;
      (u.uSlabN.value as Vector3).copy(this.slabN);
      u.uSlabD.value = this.slabDAbs - P.group.position.dot(this.slabN);
      u.uSlabW.value = this.filU.uSlabW.value;
      u.uFocus.value = focus;
      u.uFar.value = far;
      u.uEye.value = P.layer.spec.id === 'void' ? 0 : w;
      u.uMlim.value = ml;
    }
    // overlays fade with the scale of the view
    if (this.zoa) {
      const o = st.zoa ? 0.22 * smoothstep(4e7, 1.5e8, s) * (1 - smoothstep(2.5e9, 6e9, s)) : 0;
      (this.zoa.material as LineBasicMaterial).opacity = o;
      this.zoa.visible = o > 0.003;
    }
    if (this.iso) {
      this.isoFade.value = smoothstep(6e7, 2.5e8, s) * (1 - smoothstep(3e9, 8e9, s));
      this.iso.visible = st.iso && this.isoFade.value > 0.01;
    }
    // the filaments ease in and out too; with a slice they come only as it narrows (the whole volume's filaments at
    // once were a glaring cyan mass)
    const fs0 = this.filK;
    this.filK = Math.max(0, Math.min(1, this.filK + Math.max(-step, Math.min(step, (st.fil ? 1 : 0) - this.filK))));
    if (this.filK !== fs0) slabbing = true;
    const fo = smoothstep(0, 1, this.filK) * (st.slab ? sk ** 3 : 1);
    this.filU.uOp.value = 0.6 * fo;
    if (this.fil) this.fil.visible = fo > 0.01 && fade > 0.1;
    if (this.cmb) {
      const o = st.cmb ? 0.9 * smoothstep(2.5e9, 1.2e10, s) : 0;
      const m = this.cmb.material as MeshBasicMaterial;
      m.opacity = o;
      m.color.setScalar(CMB_GAIN * st.cmbK);
      this.cmb.visible = o > 0.003;
    }
    for (const d of this.discs) {
      const o = d.mw
        ? d.o * smoothstep(1.5e5, 8e5, s) * (1 - smoothstep(4e6, 3e7, s))
        : d.o * fade * (1 - smoothstep(4e6, 3e7, s));
      (d.m.material as MeshBasicMaterial).opacity = o;
      d.m.visible = o > 0.003;
    }
    this.ringGroup.visible = st.rings && fade > 0.05;
    for (const r of this.rings) {
      const k = r.R / s;
      const o = smoothstep(0.08, 0.25, k) * (1 - smoothstep(1.6, 4, k)) * fade;
      (r.line.material as LineBasicMaterial).opacity = 0.45 * o;
      r.line.visible = o > 0.01 && this.ringGroup.visible;
      r.op = o;
    }
    return slabbing;
  }

  private applyGains(ctx: FrameContext) {
    const st = this.store.get();
    const dens = this.bright.get().mode === 'dens';
    const ex = 2 ** st.exposure;
    const hdr = this.engine.hdr;
    const dpr = this.engine.dpr;
    for (const P of this.ds.parts) {
      const L = P.layer.spec as CLayer;
      const u = P.mat.uniforms;
      const isVoid = L.id === 'void';
      const fade = P.layer.fade * this.fade * (hdr ? 1 : 0.35);
      // records per drawn point (the budget may draw a subsample)
      const rpd = P.m.count / Math.max(1, P.drawn || P.m.count);
      const d = dens && !isVoid;
      u.uDens.value = d ? 1 : 0;
      u.uK.value = ex * this.autoK * (L.gain || 1) * fade * (d ? KD * rpd : K0 * P.perPoint() * (isVoid ? 1 : 1 - 0.4 * st.lw));
      u.uKe.value = KE * fade;
      u.uWt.value = P.perPoint();
      u.uColMode.value = st.survey ? 1 : 0;
      (u.uColor.value as Color).copy(rawColor(st.survey ? L.sc : L.tint || L.sc));
      u.uComp.value = L.full && L.id !== 'mpp' ? 0 : st.comp;
      u.uLw.value = isVoid ? 0 : st.lw;
      u.uSharp.value = L.sharp !== undefined ? L.sharp : st.sharp;
      u.uPx.value = ctx.pxScale;
      u.uMinPx.value = (L.minPx || 1.35) * dpr * (isVoid ? 1 : this.minK);
      u.uMaxPx.value = Math.max(u.uMinPx.value as number, L.maxPx * dpr);
    }
    this.engine.dirty();
  }

  landmarks(out: Landmark[]) {
    if (!this.ready || this.fade < 0.05) return;
    this.landmarkAbs.forEach((a, i) => {
      const p = (this.lmPos[i] ??= new Vector3());
      out.push({ pos: this.engine.toLocal(a, p) });
    });
  }

  pick(origin: Vector3, dir: Vector3, tan2: number, out: number[]) {
    if (this.fade < 0.3) return;
    this.ds.depthsAlong(origin, dir, tan2, out, (L) => L.spec.id === 'void');
  }

  nearest(p: Vector3, out?: Vector3): number {
    // a galaxy is a dot too: closer than about 20 kpc (its own size) shows nothing more
    return this.fade < 0.3 ? Number.POSITIVE_INFINITY : this.ds.nearest(p, (L) => L.spec.id === 'void', out) + 2e4;
  }

  get busy(): boolean {
    return this.ds.busy;
  }
}
