// The Milky Way as Gaia DR4 sees it (ported from my-pages/gaia-dr4/galaxy3d), plus the complete census of the 100 pc
// around the Sun. Positions are absolute Galactocentric parsecs inside the engine's `world` group.
//
// Brightness: the shared modes of scales/brightness.ts (肉眼, 光度, 密度, and 自动 blending the eye near the Sun into light
// further out); the settings here (exposure, emphasis of the tracers, colours) are the stars' own.
import {
  AdditiveBlending,
  BufferGeometry,
  CanvasTexture,
  DoubleSide,
  Group,
  Line,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Sprite,
  SpriteMaterial,
  Vector3,
} from 'three';
import { ARM_NAMES, DWARF_NAMES, GC_NAMES, METHOD, PLACE_NAMES, VIEWS } from '../../content/strings/zh/galaxy';
import { GALAXY_RINGS } from '../../content/strings/zh/units';
import { Store } from '../../engine/core/store';
import { D2R, SUN_POSITION, smoothstep } from '../../engine/core/units';
import { type LayerSpec, type PartManifest, PointDataset } from '../../engine/data/pointCloud';
import type { LabelSpec } from '../../engine/labels/labels';
import type { Engine, FrameContext, Landmark, SceneModule } from '../../engine/render/engine';
import { rampTexture, rawColor } from '../../engine/render/ramps';
import { SkyCache } from '../../engine/render/skyCache';
import { type BrightnessState, eyeWeight, glowBoost, limitingMag } from '../brightness';
import { absPos, goTo, type NamedView, PC_LY, sph } from '../common';
import { DarkHalo } from './darkHalo';

export interface GalaxyState {
  /** significance 0..1: tracers boosted 1000^sig, ordinary stars dimmed */
  sig: number;
  method: boolean;
  exposure: number;
  /** exposure of the light map set by the view (its calibration for that view; the slider adds to it) */
  lumEx: number;
  sharp: number;
  sys: boolean;
  rings: boolean;
  model: boolean;
  neb: boolean;
  layers: Record<string, boolean>;
  /** layers a scene is about: the other visible layers are dimmed to FOCUS_DIM (empty: none dimmed) */
  focus: string[];
  budget: number;
  /** 突出近邻恒星: faint stars near the camera lifted, the background dimmed (in the solar neighbourhood) */
  near: boolean;
  /** the dark matter halo (derived, off by default) */
  dm: boolean;
}

/** 突出近邻恒星 acts within 50 light years (pc) of the camera, and only while the view scale is about that size */
const NEAR_R = 50 / PC_LY;

/** the light map eases in: about half inside the solar neighbourhood, full from a few kiloparsecs (seen from within
 * the disc, the whole Galaxy's light towards its centre would otherwise flare up during the passage from the eye) */
const lumNear = (s: number) => 0.45 + 0.55 * smoothstep(400, 3000, s);

/** brightness of the layers outside a scene's focus */
const FOCUS_DIM = 0.03;

interface GLayer extends LayerSpec {
  maxPx: number;
  minPx?: number;
  tracer?: number;
  emph?: number;
  /** off unless a scene or the user turns it on */
  off?: boolean;
  /**
   * a marker of objects that give (almost) no light of their own (pulsars, black holes): no naked-eye brightness, and
   * on the map the fixed gain `emph`, whatever the significance setting
   */
  marker?: boolean;
  /** drawn as a soft round dot whatever the sharpness setting (a few marked objects, to stand out from the stars) */
  soft?: boolean;
}

// sizes: world size of a point (pc); share: budget share; tracer: exponent of the significance gain
// Every star is in exactly one layer, by its type (D66): the naked-eye stars and the 100 pc census are parts of the
// type layers (roles 'bright' and 'census'), next to the complete hot stars ('single') and the samples ('sample').
const LAYERS: GLayer[] = [
  { id: 'ob', size: 20, maxPx: 6, share: 4 },
  { id: 'ms', size: 12, maxPx: 6 },
  { id: 'md', size: 12, maxPx: 6 },
  { id: 'gi', size: 16, maxPx: 6, share: 2 },
  { id: 'wd', size: 12, maxPx: 6, share: 2 },
  { id: 'cep', size: 60, maxPx: 6, minPx: 1.8, tracer: 1, full: true },
  { id: 'rr', size: 60, maxPx: 5, minPx: 1.6, share: 3, tracer: 1 },
  { id: 'gc', size: 12, maxPx: 5, minPx: 3, share: 2, tracer: 0.8, emph: 5 },
  { id: 'mc', size: 50, maxPx: 4.5, share: 2 },
  // star clusters (open-clusters dataset): one point per cluster, young and old
  { id: 'ocy', size: 8, maxPx: 7, minPx: 3, full: true, tracer: 0.6, emph: 0.004, off: true },
  { id: 'oco', size: 8, maxPx: 6, minPx: 2.5, full: true, tracer: 0.6, emph: 0.004, off: true },
  // dead stars: pulsars (pulsars dataset) and the dormant black holes of Gaia DR4 (black-holes dataset)
  { id: 'psr', size: 30, maxPx: 3.6, minPx: 2.4, full: true, marker: true, emph: 0.5, off: true },
  { id: 'bh', size: 60, maxPx: 6, minPx: 4.4, full: true, marker: true, soft: true, emph: 4, off: true },
];
const OC = ['ocy', 'oco'];
/** layers switched together in the panel (one row each) */
export const GALAXY_GROUPS: Record<string, string[]> = { cl: ['gc', 'ocy', 'oco'] };
const BY_ID: Record<string, GLayer> = Object.fromEntries(LAYERS.map((l) => [l.id, l]));
/** the star types (HR diagram): their sampled parts are replaced by the 100 pc census inside its sphere */
const POPS = ['ob', 'ms', 'md', 'gi', 'wd'];
const NB_R = 100;
/** layers whose sampled points are thinned near the Sun (each stands for many stars) */
const GLOW_ONLY = ['ms', 'md', 'gi', 'mc'];
/** parts drawn complete whatever the budget: every naked-eye star, every star of the census */
const FULL_ROLES = ['bright', 'census'];
/** points that stand for many stars (the parts without a role are the Magellanic Clouds' sample) */
const sampled = (p: PartManifest) => p.role === 'sample' || (!p.role && p.weight > 1.5);
/** a scene focus that is not a layer: the stars within 100 pc, one point each (all types) */
export const FOCUS_NEAR = 'nb';
/** in the focus FOCUS_NEAR: the stars within 100 pc, one point each (the census and the nearer shells of the bright stars) */
const within100 = (p: PartManifest) =>
  p.role === 'census' || (p.role === 'bright' && !!p.shell && p.shell[1] !== null && p.shell[1] <= NB_R);
/** the fraction of them drawn near the Sun */
const GLOW_NEAR = 0.5;
/** the sky is drawn from a cube map within this distance of the Sun (pc; about 10 000 AU) */
const SKY_R = 0.05;
/** and recaptured when the camera has moved this far (pc; about 400 AU: the nearest stars in the map shift < 0.1°) */
const SKY_EPS = 0.002;

const bp = (v: number) => (v + 0.6) / 5.1;
/** pulsars: millisecond pulsars (short periods, low codes) whiter, the slow ones teal */
const PSR_RAMP = () =>
  rampTexture([
    [0, '#d8fbff'],
    [0.35, '#9ff3f4'],
    [0.6, '#52e3d6'],
    [1, '#3fd2c4'],
  ]);
/** black holes: one violet (the code is the mass, not shown) */
const BH_RAMP = () =>
  rampTexture([
    [0, '#c98cff'],
    [1, '#c98cff'],
  ]);
const RAMP = () =>
  rampTexture([
    [0, '#8fb0ff'],
    [bp(-0.2), '#a4beff'],
    [bp(0.0), '#c3d4ff'],
    [bp(0.35), '#eef0ff'],
    [bp(0.65), '#fffaf2'],
    [bp(0.85), '#fff1dc'],
    [bp(1.05), '#ffe0b5'],
    [bp(1.45), '#ffc98a'],
    [bp(1.85), '#ffb466'],
    [bp(2.5), '#ff9a4a'],
    [bp(3.2), '#ff7f38'],
    [1, '#ff5a2c'],
  ]);

// Spiral arms: log-spiral fits to maser parallaxes of Reid et al. (2019, ApJ 885, 131, Table 2), in kpc and degrees.
const ARMS = [
  { b0: -6, b1: 54, bk: 18, rk: 4.46, p1: -1.0, p2: 19.5, w: 0.14, ex: [40, 160] },
  { b0: -16, b1: 71, bk: 18, rk: 12.24, p1: 3.0, p2: 9.4, w: 0.65, ex: [40, 120] },
  { b0: 0, b1: 104, bk: 23, rk: 4.91, p1: 14.1, p2: 12.1, w: 0.23, ex: [40, 170] },
  { b0: 2, b1: 97, bk: 24, rk: 6.04, p1: 17.1, p2: 1.0, w: 0.27, ex: [50, 170] },
  { b0: -8, b1: 34, bk: 9, rk: 8.26, p1: 11.4, p2: 11.4, w: 0.31, ex: [15, 15] },
  { b0: -23, b1: 115, bk: 40, rk: 8.87, p1: 10.3, p2: 8.7, w: 0.35, ex: [40, 170] },
];
type Arm = (typeof ARMS)[number];
const armR = (a: Arm, b: number) => a.rk * Math.exp(-(b - a.bk) * D2R * Math.tan((b < a.bk ? a.p1 : a.p2) * D2R));
/** (x, z) in kpc */
const armXZ = (a: Arm, b: number): [number, number] => {
  const R = armR(a, b);
  return [-R * Math.cos(b * D2R), -R * Math.sin(b * D2R)];
};

// gains: light (per star x luminosity), naked eye, density (per catalogue record: ordinary stars, sparse tracers)
const K0 = 9e-4;
const KE = 0.05;
/** the naked-eye glow of points that stand for many stars (pointMaterial uDiff), before glowBoost */
const GLOW_DIFF = 5;
const KD_ORD = 2e-5;
const KD_TR = 1e-3;

interface GalaxyExtras {
  sun: number[];
  places: Record<string, number[]>;
  stars: [string, number, number, number, number][];
  nebulae: [string, number, number, number, number][];
  dwarfs: [string, number, number, number, number][];
  gc_catalogue: [string, number, number, number][];
  /** HR-diagram legend: background image, axes ranges (colour, absolute magnitude), region polygons per layer */
  hrd?: { xr: [number, number]; yr: [number, number]; img: string; regions: Record<string, [number, number][]> };
}

export class GalaxyModule implements SceneModule {
  readonly id = 'galaxy';
  readonly store: Store<GalaxyState>;
  readonly root = new Group();
  readonly ds: PointDataset;
  readonly nb: PointDataset | null;
  readonly oc: PointDataset | null;
  readonly psr: PointDataset | null;
  readonly bh: PointDataset | null;
  private halo: DarkHalo;
  ready = false;
  /** 0..1: how much of the Galaxy is drawn (fades out on intergalactic scales) */
  fade = 1;
  /** 0..1: weight of the naked-eye rendering */
  eyeW = 0;
  views: NamedView[] = [];
  extras!: GalaxyExtras;
  private ringGroup = new Group();
  private modelGroup: Group | null = null;
  private nebGroup = new Group();
  private nebs: { s: Sprite; r: number; o: number; p: Vector3 }[] = [];
  private lref = 1;
  private gainsKey = '';
  private liveKey = '';
  private sun = new Vector3(...SUN_POSITION);
  private tmp = new Vector3();
  private landmarksAbs: Vector3[] = [];

  constructor(
    readonly engine: Engine,
    urls: { galaxy: string; neighbourhood?: string; clusters?: string; pulsars?: string; blackHoles?: string },
    readonly bright: Store<BrightnessState>,
  ) {
    const mobile = engine.isMobile;
    this.store = new Store<GalaxyState>({
      sig: 0,
      method: false,
      exposure: 0,
      lumEx: 0,
      sharp: 0.8,
      sys: true,
      rings: true,
      model: false,
      neb: true,
      layers: Object.fromEntries(LAYERS.map((l) => [l.id, !l.off])),
      focus: [],
      budget: mobile ? 800_000 : 1_600_000,
      near: false,
      dm: false,
    });
    const ramp = RAMP();
    const common = {
      flavour: 'stars' as const,
      ramp,
      color: (_id: string, p: PartManifest) => rawColor((METHOD[p.method || 'parallax'] || METHOD.parallax).color),
      mref: 4.67,
      hdr: engine.hdr,
      partSize: (_l: LayerSpec, p: PartManifest) => (p.weight > 100 ? 2.2 : 1),
      partFull: (l: LayerSpec, p: PartManifest) => !!l.full || FULL_ROLES.includes(p.role || ''),
      onChange: () => engine.dirty(),
    };
    this.ds = new PointDataset({
      ...common,
      url: urls.galaxy,
      layers: LAYERS.filter((l) => !OC.includes(l.id)),
    });
    // the 100 pc census: the same type layers (switched together with the galaxy's, by id)
    this.nb = urls.neighbourhood
      ? new PointDataset({ ...common, url: urls.neighbourhood, layers: POPS.map((id) => BY_ID[id]) })
      : null;
    this.oc = urls.clusters ? new PointDataset({ ...common, url: urls.clusters, layers: OC.map((id) => BY_ID[id]) }) : null;
    this.psr = urls.pulsars ? new PointDataset({ ...common, ramp: PSR_RAMP(), url: urls.pulsars, layers: [BY_ID.psr] }) : null;
    this.bh = urls.blackHoles ? new PointDataset({ ...common, ramp: BH_RAMP(), url: urls.blackHoles, layers: [BY_ID.bh] }) : null;
    for (const d of this.datasets) this.root.add(d.root);
    this.halo = new DarkHalo(engine);
    this.root.add(this.ringGroup, this.nebGroup, this.halo.mesh);
    this.nebGroup.renderOrder = -1;
    engine.world.add(this.root);
    engine.scene.add(this.sky.mesh);
    // a lost context takes the cube map's contents with it
    engine.onContextChange(() => {
      this.sky.dispose();
      this.skyKey = '';
    });
    this.store.subscribe(() => {
      this.gainsKey = '';
      this.applyLayers();
      engine.dirty();
    });
    bright.subscribe(() => {
      this.gainsKey = '';
      engine.dirty();
    });
  }

  get datasets(): PointDataset[] {
    return [this.ds, this.nb, this.oc, this.psr, this.bh].filter((d): d is PointDataset => !!d);
  }

  async load() {
    const [M] = await Promise.all([
      this.ds.load(),
      this.nb?.load().catch((e) => console.error('neighbourhood', e)),
      this.oc?.load().catch((e) => console.error('clusters', e)),
      this.psr?.load().catch((e) => console.error('pulsars', e)),
      this.bh?.load().catch((e) => console.error('black-holes', e)),
    ]);
    this.extras = M.extras as unknown as GalaxyExtras;
    // reference luminosity: mean light per star of the ordinary-star layers, so both weightings start at a similar exposure
    let sw = 0;
    let sl = 0;
    for (const P of this.ds.parts)
      if (POPS.includes(P.layer.spec.id) && P.m.role !== 'bright') {
        sw += P.m.weight * P.m.count;
        sl += P.m.weight * P.m.count * (P.m.lmean || 1);
      }
    this.lref = sw ? sl / sw : 1;
    // the 100 pc census replaces the sampled ordinary stars inside its sphere (single stars are never cut out: the
    // build puts each star in one part only)
    for (const P of this.ds.parts) {
      if (!POPS.includes(P.layer.spec.id) || !sampled(P.m)) continue;
      const u = P.mat.uniforms;
      (u.uHoleC.value as Vector3).copy(this.sun).sub(P.group.position);
      u.uHoleR.value = NB_R;
    }
    this.makeRings();
    this.makeNebulae();
    this.makeLabels();
    this.defineViews();
    const E = this.extras;
    const sgr = E.gc_catalogue.find((g) => g[0] === 'NGC_6715');
    this.landmarksAbs = [[0, 0, 0], E.places.lmc, E.places.smc, ...(sgr ? [sgr.slice(1) as number[]] : [])].map(
      (a) => new Vector3(a[0], a[1], a[2]),
    );
    this.ready = true;
    this.applyLayers();
  }

  private applyLayers() {
    const st = this.store.get();
    for (const d of this.datasets) {
      d.budget = st.budget;
      d.useSys = st.sys;
      for (const L of d.layers.values()) L.on = st.layers[L.spec.id] !== false;
    }
    this.ringGroup.visible = st.rings;
    if (st.model && !this.modelGroup) this.makeModel();
    if (this.modelGroup) this.modelGroup.visible = st.model;
    this.liveKey = '';
  }

  // ---------------- overlays ----------------
  private makeRings() {
    for (const R of [4, 8.122, 12, 16, 20, 30]) {
      const pts: Vector3[] = [];
      for (let i = 0; i <= 256; i++) {
        const a = (i / 256) * Math.PI * 2;
        pts.push(new Vector3(R * 1000 * Math.cos(a), 0, R * 1000 * Math.sin(a)));
      }
      const solar = Math.abs(R - 8.122) < 0.01;
      const m = new LineBasicMaterial({
        color: rawColor(solar ? 0x8a7a55 : 0x3d4a5e),
        transparent: true,
        opacity: 0.4,
        depthWrite: false,
        // solid bodies (planets) hide it; points write no depth, so stars never do
        depthTest: true,
      });
      this.ringGroup.add(new Line(new BufferGeometry().setFromPoints(pts), m));
    }
    const g = new BufferGeometry().setFromPoints([
      new Vector3(-600, 0, 0),
      new Vector3(600, 0, 0),
      new Vector3(0, 0, -600),
      new Vector3(0, 0, 600),
    ]);
    this.ringGroup.add(
      new LineSegments(g, new LineBasicMaterial({ color: rawColor(0x6d7c93), transparent: true, opacity: 0.6 })),
    );
  }

  /** inferred structure of the disc: a sketch (illustrative), not Gaia data */
  private makeModel() {
    const N = 1024;
    const S = 44;
    const k = N / S;
    const c = N / 2;
    const cv = document.createElement('canvas');
    cv.width = cv.height = N;
    const g = cv.getContext('2d')!;
    const rg = g.createRadialGradient(c, c, 0, c, c, 21 * k);
    for (let i = 0; i <= 14; i++) {
      const R = i * 1.5;
      rg.addColorStop(R / 21, `rgba(255,224,182,${(0.24 * Math.exp(-R / 2.6)).toFixed(4)})`);
    }
    g.fillStyle = rg;
    g.fillRect(0, 0, N, N);
    const M = 256;
    const km = M / S;
    const cm = M / 2;
    const sc = document.createElement('canvas');
    sc.width = sc.height = M;
    const h = sc.getContext('2d')!;
    const Q = (xz: [number, number]) => [cm + xz[0] * km, cm + xz[1] * km];
    h.save();
    h.translate(cm, cm);
    h.rotate(27 * D2R);
    h.scale(1, 0.32);
    const bg = h.createRadialGradient(0, 0, 0, 0, 0, 5 * km);
    bg.addColorStop(0, 'rgba(255,214,160,0.45)');
    bg.addColorStop(0.55, 'rgba(255,214,160,0.16)');
    bg.addColorStop(1, 'rgba(255,214,160,0)');
    h.fillStyle = bg;
    h.beginPath();
    h.arc(0, 0, 5 * km, 0, 2 * Math.PI);
    h.fill();
    h.restore();
    h.lineCap = 'round';
    h.lineJoin = 'round';
    for (const a of ARMS) {
      let lo = a.b0;
      let hi = a.b1;
      if (a.ex[0] < 20) {
        lo -= a.ex[0];
        hi += a.ex[1];
      } else {
        while (lo > a.b0 - 150 && armR(a, lo - 2) < 16) lo -= 2;
        while (hi < a.b1 + 220 && armR(a, hi + 2) > 3) hi += 2;
      }
      const path = (b0: number, b1: number) => {
        h.beginPath();
        let p = Q(armXZ(a, b0));
        h.moveTo(p[0], p[1]);
        for (let b = b0 + 1; b <= b1; b += 1) {
          p = Q(armXZ(a, b));
          h.lineTo(p[0], p[1]);
        }
      };
      for (const seg of [
        [lo, hi, 0.55],
        [a.b0, a.b1, 0.45],
      ]) {
        for (let pass = 0; pass < 4; pass++) {
          h.lineWidth = Math.max(0.35, a.w) * km * (1 + pass * 1.1);
          h.strokeStyle = `rgba(160,195,255,${(0.05 * seg[2]).toFixed(4)})`;
          path(seg[0], seg[1]);
          h.stroke();
        }
      }
    }
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    g.drawImage(sc, 0, 0, N, N);
    const mesh = new Mesh(
      new PlaneGeometry(S * 1000, S * 1000),
      new MeshBasicMaterial({
        map: new CanvasTexture(cv),
        transparent: true,
        opacity: this.engine.hdr ? 0.32 : 0.6,
        blending: AdditiveBlending,
        depthWrite: false,
        // solid bodies (planets) hide it; points write no depth, so stars never do
        depthTest: true,
        // seen from below the disc too
        side: DoubleSide,
      }),
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.renderOrder = -1;
    this.modelGroup = new Group();
    this.modelGroup.add(mesh);
    this.root.add(this.modelGroup);
    const L = this.engine.labels;
    const modelOn = () => this.store.get().model && this.fade > 0.3;
    // arm names follow the arms, along the stretch fitted to the maser parallaxes
    ARMS.forEach((a, i) => {
      const n = 40;
      const pts = Array.from({ length: n }, (_, k) => {
        const xz = armXZ(a, a.b0 + ((a.b1 - a.b0) * k) / (n - 1));
        return new Vector3(xz[0] * 1000, 0, xz[1] * 1000);
      });
      L.add({
        text: ARM_NAMES[i],
        kind: 'model',
        shape: 'line',
        tier: 3,
        pr: 3,
        pos: absPos(this.engine, pts[n >> 1]),
        path: { n, at: (k, out) => this.engine.toLocal(pts[k], out) },
        rule: (ctx) => modelOn() && ctx.s < 6e4,
      });
    });
    L.add({
      text: PLACE_NAMES.bar,
      kind: 'model',
      shape: 'area',
      radius: 2500,
      tier: 3,
      pr: 3,
      pos: absPos(this.engine, [-3600 * Math.cos(27 * D2R), 0, -3600 * Math.sin(27 * D2R)]),
      rule: (ctx) => modelOn() && ctx.s < 6e4,
    });
  }

  private nebTexture(seed: number) {
    const N = 128;
    const cv = document.createElement('canvas');
    cv.width = cv.height = N;
    const g = cv.getContext('2d')!;
    const r = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    for (let i = 0; i < 9; i++) {
      const x = N / 2 + (r() - 0.5) * N * 0.36;
      const y = N / 2 + (r() - 0.5) * N * 0.36;
      const R = N * (0.16 + r() * 0.2);
      const gr = g.createRadialGradient(x, y, 0, x, y, R);
      gr.addColorStop(0, `rgba(255,255,255,${(0.25 + r() * 0.25).toFixed(2)})`);
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr;
      g.fillRect(0, 0, N, N);
    }
    return new CanvasTexture(cv);
  }

  /** soft pink sketches of a few well-known H II regions (illustrative, not Gaia data) */
  private makeNebulae() {
    this.extras.nebulae.forEach((n, i) => {
      const m = new SpriteMaterial({
        map: this.nebTexture(1000 + i * 7919),
        color: rawColor(0xff8fb4),
        transparent: true,
        opacity: 0,
        blending: AdditiveBlending,
        // solid bodies (planets) hide it; points write no depth, so stars never do
        depthTest: true,
        depthWrite: false,
        rotation: i * 1.7,
      });
      const sp = new Sprite(m);
      const p = new Vector3(n[1], n[2], n[3]);
      sp.position.copy(p);
      sp.scale.setScalar(n[4] * 1.6);
      this.nebGroup.add(sp);
      this.nebs.push({ s: sp, r: n[4] / 2, o: this.engine.hdr ? 0.22 : 0.3, p });
      // named while its glow is seen: a note while small on screen, an inscription across it when large; out once
      // it shrinks to a few pixels, or the camera is inside it (its sprite fades there)
      const r = n[4] / 2;
      this.engine.labels.add({
        text: n[0],
        kind: 'neb',
        shape: 'auto',
        radius: r,
        minPx: 1.5,
        tier: 3,
        pr: 5.5,
        pos: absPos(this.engine, p),
        rule: (_ctx, d) => this.nebOn() && d > 1.6 * r,
        go: () => goTo(this.engine, () => this.engine.toLocal(p), Math.max(30, n[4] * 2.5)),
      });
    });
  }

  private nebOn(): boolean {
    const st = this.store.get();
    return !st.method && st.neb && this.fade > 0.3;
  }

  /** distance from the camera to the Sun (pc) */
  dSun(): number {
    return this.engine.toLocal(this.sun, this.tmp).distanceTo(this.engine.camera.position);
  }

  // ---------------- labels ----------------
  private makeLabels() {
    const E = this.extras;
    const e = this.engine;
    const L = e.labels;
    const on = () => this.fade > 0.3 && this.ready;
    // ordinary rule, the same in both modes: the view scale or the distance to the label between near and far
    const scaleRule = (near: number, far: number) => (ctx: FrameContext, d: number) =>
      on() && ((ctx.s >= near && ctx.s <= far) || (d > 20 && d <= far));
    const add = (
      text: string,
      abs: number[],
      kind: string,
      near: number,
      far: number,
      go: number,
      pr?: number,
      form: Pick<LabelSpec, 'shape' | 'tier' | 'radius'> = {},
    ) => {
      const p = new Vector3(abs[0], abs[1], abs[2]);
      L.add({
        text,
        kind,
        pr,
        ...form,
        pos: absPos(e, p),
        rule: scaleRule(near, far),
        go: go ? () => goTo(e, () => e.toLocal(p), go) : undefined,
      });
    };
    add(PLACE_NAMES.gc, [0, 0, 0], 'big', 2000, 4e5, 6000, 9, { tier: 2 });
    // the Magellanic Clouds: notes while small on screen, inscribed across them when large; the stream only inscribed
    add(PLACE_NAMES.lmc, E.places.lmc, 'big', 8000, 1e6, 22000, 9, { shape: 'auto', tier: 2, radius: 4500 });
    add(PLACE_NAMES.smc, E.places.smc, 'big', 8000, 1e6, 14000, 9, { shape: 'auto', tier: 2, radius: 2500 });
    add(PLACE_NAMES.sgrStream, [36000, 38000, 6000], 'place', 40000, 1e6, 0, 4, { shape: 'area', tier: 2, radius: 15000 });
    for (const d of E.dwarfs)
      if (DWARF_NAMES[d[0]] && d[4] >= 50) add(DWARF_NAMES[d[0]], [d[1], d[2], d[3]], 'gal', 30000, 1e6, 6000);
    // OB associations, a few hundred light years across (Orion and Carina are named by their nebulae and, near the
    // Sun, the Orion molecular cloud: one name each)
    const assoc = { shape: 'auto', tier: 3, radius: 100 } as const;
    add(PLACE_NAMES.cygnus, E.places.cygnus, 'place', 0, 14000, 800, undefined, { ...assoc, radius: 150 });
    add(PLACE_NAMES.scocen, E.places.scocen, 'place', 0, 4000, 300, undefined, assoc);
    for (const g of E.gc_catalogue)
      if (GC_NAMES[g[0]]) {
        const p = new Vector3(g[1], g[2], g[3]);
        // only with the cluster members shown
        L.add({
          text: GC_NAMES[g[0]],
          kind: 'gc',
          pos: absPos(e, p),
          rule: (ctx, d) => this.store.get().layers.gc !== false && scaleRule(3000, 75000)(ctx, d),
          go: () => goTo(e, () => e.toLocal(p), 250),
        });
      }
    if (E.places.pleiades) {
      const p = new Vector3(...(E.places.pleiades as [number, number, number]));
      L.add({
        text: PLACE_NAMES.pleiades,
        kind: 'cl',
        pr: 6.5,
        pos: absPos(e, p),
        rule: (_c, d) => on() && (this.dSun() < 600 || d < 120),
        go: () => goTo(e, () => e.toLocal(p), 20),
      });
    }
    for (const [R, t] of GALAXY_RINGS) {
      // the name runs along the ring (closed: the first point again at the end)
      const n = 97;
      const pts = Array.from({ length: n }, (_, k) => {
        const a = (k / (n - 1)) * 2 * Math.PI;
        return new Vector3(-R * Math.cos(a), 0, R * Math.sin(a));
      });
      L.add({
        text: t,
        kind: 'ring',
        shape: 'line',
        tier: 4,
        pr: 2,
        pos: absPos(e, [-R * Math.cos(0.5), 0, R * Math.sin(0.5)]),
        path: { n, at: (k, out) => e.toLocal(pts[k], out) },
        rule: (ctx) => on() && this.store.get().rings && this.ringOpacity(ctx.s) > 0.3,
      });
    }
  }

  private ringOpacity(s: number): number {
    return smoothstep(1500, 5000, s) * (1 - smoothstep(4e5, 2e6, s));
  }

  // ---------------- views ----------------
  private defineViews() {
    const E = this.extras;
    const sun = E.sun;
    const lmc = new Vector3(...(E.places.lmc as [number, number, number]));
    const smc = new Vector3(...(E.places.smc as [number, number, number]));
    const mid = lmc.clone().add(smc).multiplyScalar(0.5);
    const d = new Vector3(...(sun as [number, number, number])).sub(mid).normalize();
    const side = new Vector3().crossVectors(d, new Vector3(0, 1, 0)).normalize();
    const mcCam = d.multiplyScalar(36000).add(side.multiplyScalar(14000));
    const k = 1000;
    const v = (id: string, target: number[], cam: number[], extra: Partial<NamedView['view']> = {}): NamedView => ({
      id,
      name: VIEWS[id].name,
      view: { anchor: 'gc', target: target as [number, number, number], cam: cam as [number, number, number], ...extra },
    });
    this.views = [
      v('overview', [0, -12 * k, 18 * k], sph(88 * k, 62, 200)),
      v('sunhood', [...sun], sph(3.4 * k, 38, 200)),
      v('face', [-3 * k, 0, 0], sph(46 * k, 0.5, 180)),
      v('arms', [sun[0] + 400, 0, 0], sph(10.5 * k, 0.5, 180)),
      v('edge', [0, 0, 0], sph(42 * k, 88, 90)),
      v('bulge', [0, 0, 0], sph(16 * k, 66, 170)),
      v('halo', [18 * k, 8 * k, 2 * k], sph(150 * k, 88, 90)),
      v('mc', mid.toArray(), mcCam.toArray()),
    ];
  }

  /** settings that suit each view (see the captions) */
  static LOOK: Record<string, Partial<GalaxyState>> = {
    overview: { sig: 0.6, lumEx: 2.6 },
    sunhood: { sig: 0, lumEx: -1.6 },
    face: { sig: 0.4, lumEx: 1.0 },
    arms: { sig: 0, lumEx: 0.3 },
    edge: { sig: 0.7, lumEx: 0 },
    bulge: { sig: 0.6, lumEx: 0 },
    halo: { sig: 1, lumEx: 1 },
    mc: { sig: 0.6, lumEx: 0.8 },
  };

  // ---------------- per frame ----------------
  /** in the automatic mode the naked-eye sky near the Sun ignores the settings meant for the wide views */
  private get autoMode(): boolean {
    return this.bright.get().mode === 'auto';
  }

  private sigGain(L: GLayer, eye: boolean): number {
    if (L.marker) return eye ? 0 : L.emph || 1;
    const t = eye && this.autoMode ? 0 : this.store.get().sig;
    return (eye ? 1 : L.emph || 1) * (L.tracer ? 1000 ** (t * L.tracer) : 10 ** -t);
  }

  /** naked-eye limiting magnitude at the view scale s */
  mlim(s: number): number {
    const ex = this.store.get().exposure;
    return limitingMag(s, this.autoMode ? Math.min(0, ex) : ex, 0, true);
  }

  /** gains that change only with the settings, the fade and the number of points drawn */
  private applyGains(ctx: FrameContext) {
    const st = this.store.get();
    const dens = this.bright.get().mode === 'dens';
    const ex = 2 ** st.exposure;
    const hdr = this.engine.hdr;
    const f = Math.min(1, Math.max(0, (this.engine.camera.fov - 50) / 16));
    const mx = 1 - 0.55 * f;
    const dpr = this.engine.dpr;
    const holeK = this.nb?.manifest ? 1 : 0;
    // density: the number of dots behind a pixel grows with the size of the view (like the galaxies' auto exposure)
    const densK = Math.min(3e4, Math.max(0.3, (9e4 / ctx.s) ** 1.8));
    const ln = lumNear(ctx.s);
    for (const d of this.datasets)
      for (const P of d.parts) {
        const L = P.layer.spec as GLayer;
        const u = P.mat.uniforms;
        const pp = P.perPoint();
        const dim =
          st.focus.length && !st.focus.includes(L.id) && !(st.focus.includes(FOCUS_NEAR) && within100(P.m)) ? FOCUS_DIM : 1;
        const fade = this.fade * P.layer.fade * (hdr ? 1 : 0.3) * dim;
        // records per drawn point (the budget may draw a subsample)
        const rpd = P.m.count / Math.max(1, P.drawn || P.m.count);
        if (L.marker) {
          // a marker reads the same at every view scale: its light is set so that a dot about one view distance s
          // from the camera (where the view is centred) comes out at the brightness `emph`; nearer ones are brighter
          // down to the shader's floor uS = s / 2, further ones fade as 1/d^2
          // (lifted up to 4x within a few kiloparsecs, where they sit among the densest field of stars)
          const px = (L.minPx || 1.35) * dpr;
          const dd = ctx.s;
          const lift = 1 + 3 * (1 - smoothstep(4000, 30000, ctx.s));
          u.uK.value = dens
            ? ex * (L.emph || 1) * fade
            : (ex * (L.emph || 1) * lift * fade * px * px * dd * dd) / ((P.m.lmean || 1) * 100 * ctx.pxScale * ctx.pxScale);
        } else
          u.uK.value = dens
            ? ex * Math.min(0.6, (L.tracer || L.marker ? KD_TR : KD_ORD) * densK) * rpd * this.sigGain(L, false) * fade
            : (ex * 2 ** st.lumEx * K0 * pp * this.sigGain(L, false) * fade * ln) / this.lref;
        u.uDens.value = dens ? 1 : 0;
        u.uKe.value = KE * this.sigGain(L, true) * fade * (hdr ? 1 : 1.6);
        u.uWt.value = pp;
        u.uSharp.value = L.soft ? 0 : st.sharp;
        u.uColMode.value = st.method ? 1 : 0;
        u.uPx.value = ctx.pxScale;
        u.uMinPx.value = (L.minPx || 1.35) * dpr;
        u.uMaxPx.value = Math.max(u.uMinPx.value as number, L.maxPx * dpr * mx);
        if (POPS.includes(L.id) && sampled(P.m)) u.uHoleK.value = holeK;
      }
  }

  update(ctx: FrameContext): boolean {
    if (!this.ready) return false;
    const st = this.store.get();
    const s = ctx.s;
    // the Galaxy fades out on intergalactic scales, where the cosmic module's sketch of the Milky Way takes over; also
    // when the camera itself is that far away, whatever the view is centred on
    const fade = 1 - smoothstep(4e5, 2.5e6, Math.max(s, ctx.dMW));
    const changed = Math.abs(fade - this.fade) > 0.003;
    this.fade = fade;
    this.root.visible = fade > 0.002;
    // fewer points where they would only pile up: the whole Galaxy seen from far away, the 100 pc census seen from
    // kiloparsecs (the light is kept: each drawn point then stands for more stars)
    const on = fade > 0.002 ? 1 : 0;
    const q = (x: number) => (x >= 1 ? 1 : 2 ** (Math.round(Math.log2(Math.max(x, 1e-3)) * 3) / 3));
    const fAll = q(on * Math.min(1, (4e5 / s) ** 1.5));
    // the ordinary stars of the disc: from about 30 kpc the whole disc is in view and they pile up into light, so
    // fewer of them cost nothing seen and save much of the work (not the sparse tracers: the halo streams need all)
    const fPop = q(on * Math.min(1, (3e4 / s) ** 0.75, (4e5 / s) ** 1.5));
    const fNb = q(on * Math.min(1, (1500 / s) ** 2));
    // near the Sun the layers that are only glow (each point stands for many stars) are thinned: seen from the solar
    // system they make the faint band of the Milky Way, which half of the points draws as well (and the first
    // screen loads that much less); they fill in on the way out
    const fGlow = q(Math.min(1, Math.max(GLOW_NEAR, (s / 30) ** 0.26)));
    const fracKey = `${fAll}|${fPop}|${fNb}|${fGlow}`;
    const liveKey = `${on}|${Object.values(st.layers).join()}|${st.budget}|${st.sys}|${fracKey}`;
    if (liveKey !== this.liveKey) {
      this.liveKey = liveKey;
      for (const d of this.datasets) {
        for (const L of d.layers.values()) {
          L.fade = on;
          L.frac = fAll;
          const id = L.spec.id;
          for (const P of L.parts) {
            const r = P.m.role;
            P.frac =
              r === 'census'
                ? Math.min(1, fNb / fAll)
                : r === 'bright'
                  ? 1
                  : (POPS.includes(id) ? fPop / fAll : 1) * (GLOW_ONLY.includes(id) && sampled(P.m) ? fGlow : 1);
          }
        }
        d.allocate();
      }
    }
    // the naked eye and the light / density map, blended in the automatic mode
    const w = eyeWeight(this.bright.get().mode, s);
    this.eyeW = w;
    const dk = this.bright.get().mode === 'dens' ? Math.round(Math.log2(s) * 4) : 0;
    // markers are rescaled with the view scale (applyGains)
    const mk = Math.round(Math.log2(s) * 8);
    const key = `${changed}|${dk}|${mk}|${Math.round(lumNear(s) * 40)}|${fade.toFixed(3)}|${this.engine.camera.fov.toFixed(1)}|${ctx.pxScale.toFixed(0)}|${this.datasets.map((d) => d.parts.map((P) => P.drawn).join()).join('|')}`;
    if (key !== this.gainsKey) {
      this.gainsKey = key;
      this.applyGains(ctx);
      this.engine.dirty();
    }
    // per frame (cheap): the blend, the limiting magnitude, the view distance of the light map
    const ml = this.mlim(s);
    const diff = GLOW_DIFF * glowBoost(s);
    const dpr = this.engine.dpr;
    // the near-star emphasis eases in and out, and only acts while the view is about the stars around the camera
    // (within NEAR_R): seen from further out, the stars lifted around the camera only veiled the view
    const nt = st.near ? 1 - smoothstep(NEAR_R, 2 * NEAR_R, s) : 0;
    this.nearK += Math.sign(nt - this.nearK) * Math.min(Math.abs(nt - this.nearK), (ctx.dt || 0.02) * 1.5);
    if (Math.abs(nt - this.nearK) > 1e-3) this.engine.dirty();
    const nearK = this.nearK;
    for (const d of this.datasets)
      for (const P of d.parts) {
        const u = P.mat.uniforms;
        const L = P.layer.spec as GLayer;
        u.uEye.value = w;
        u.uMlim.value = ml;
        u.uDiff.value = diff;
        u.uS.value = 0.5 * s;
        u.uNear.value = nearK;
        // at most 50 light years: further out the lifted stars only crowd the view
        u.uNearR.value = Math.min(NEAR_R, Math.max(10, 1.2 * s));
        const m0 = L.minPx || 1.35;
        u.uMinPx.value = (m0 + (1.5 - m0) * w) * dpr;
      }
    this.updateSky(ctx, w);
    // overlays
    const ro = this.ringOpacity(s) * (st.rings ? 1 : 0);
    // inside the disc (in either mode) the rings and the arm model would only cut across the view
    const edgeOn = Math.abs(ctx.camAbs.y) < 600 && Math.hypot(ctx.camAbs.x, ctx.camAbs.z) < 2e4;
    this.ringGroup.visible = ro > 0.01 && !edgeOn;
    this.ringGroup.children.forEach((c) => {
      const m = (c as Line).material as LineBasicMaterial;
      m.opacity = 0.42 * ro;
    });
    if (this.modelGroup) {
      this.modelGroup.visible = st.model && !edgeOn && fade > 0.01;
      ((this.modelGroup.children[0] as Mesh).material as MeshBasicMaterial).opacity =
        (this.engine.hdr ? 0.32 : 0.6) * fade * smoothstep(800, 4000, s);
    }
    this.halo.update(ctx, st.dm, fade);
    this.nebGroup.visible = this.nebOn();
    if (this.nebGroup.visible) {
      const cam = this.engine.camera.position;
      for (const n of this.nebs) {
        const dd = this.engine.toLocal(n.p, this.tmp).distanceTo(cam);
        const t = Math.min(1, Math.max(0, (dd - n.r) / (2 * n.r)));
        n.s.material.opacity = n.o * t * t * (3 - 2 * t) * fade;
      }
    }
    return false;
  }

  private nearK = 0;
  private lmPos: Vector3[] = [];

  // ---------------- the sky seen from the solar system (render/skyCache.ts) ----------------
  private sky = new SkyCache();
  /** off: every point drawn every frame (for comparison) */
  skyEnabled = true;
  skyN = 0;
  /** where the sky was captured (absolute pc), and the settings it was captured with */
  private skyAt = new Vector3();
  private skyKey = '';
  private prevKey = '';
  /** where the camera came to rest, and since when */
  private restAt = new Vector3();
  private restT = 0;

  /** what the naked-eye picture depends on, besides the view direction */
  private eyeKey(w: number): string {
    let a = 0;
    let b = 0;
    let c = 0;
    let i = 0;
    for (const d of this.datasets)
      for (const P of d.parts) {
        const u = P.mat.uniforms;
        const k = (i++ % 97) + 1;
        const v = (x: unknown) => x as number;
        a += (v(u.uKe.value) * 1e4 + v(u.uWt.value)) * k;
        b +=
          (v(u.uMlim.value) +
            v(u.uDiff.value) +
            v(u.uNear.value) * 7 +
            v(u.uNearR.value) +
            v(u.uSharp.value) * 3 +
            v(u.uColMode.value) * 5 +
            v(u.uHoleK.value) * 11) *
          k;
        c += (P.layer.live ? P.drawn + 1 : 0) * k;
      }
    return `${w}|${this.fade}|${a.toPrecision(9)}|${b.toPrecision(9)}|${c}`;
  }

  /**
   * Near the Sun, in the naked-eye rendering, the stars are drawn from a cube map captured once (the bright stars stay
   * points, so the nearest of them still shift as the camera moves). Captured when the camera has come to rest within
   * SKY_R of the Sun with everything loaded; valid while it stays within SKY_EPS of that place and nothing changed.
   */
  private updateSky(ctx: FrameContext, w: number) {
    const e = this.engine;
    const cam = ctx.camAbs;
    const near = this.skyEnabled && e.hdr && w === 1 && this.fade === 1 && cam.distanceTo(this.sun) < SKY_R;
    if (!near) {
      this.showSky(false);
      if (this.sky.ready && cam.distanceTo(this.sun) > 50 * SKY_R) this.sky.dispose();
      return;
    }
    if (cam.distanceTo(this.restAt) > SKY_EPS / 20) {
      this.restAt.copy(cam);
      this.restT = ctx.now;
    }
    const key = this.eyeKey(w);
    const stable = key === this.prevKey;
    this.prevKey = key;
    const valid = this.sky.ready && key === this.skyKey && cam.distanceTo(this.skyAt) < SKY_EPS;
    if (!valid && stable && !this.busy && ctx.now - this.restT > 250) {
      this.captureSky(ctx);
      this.skyKey = key;
      this.skyAt.copy(cam);
    }
    const on = this.sky.ready && key === this.skyKey && cam.distanceTo(this.skyAt) < SKY_EPS;
    if (on && !this.skyOn) e.dirty();
    this.showSky(on);
    if (on) {
      e.camera.updateMatrixWorld();
      if (this.sky.aim(e.camera, 1.5 * e.dpr, ctx.pxScale)) e.dirty();
    }
  }

  private skyOn = false;
  /** face size of the sky map in use (0: none), for the ?stats overlay */
  skyInfo(): number {
    return this.skyOn ? this.sky.size : 0;
  }
  /** the sky from the cube map plus the stars seen one by one as points, or every point */
  private showSky(on: boolean) {
    if (on === this.skyOn && !on) return;
    this.skyOn = on;
    this.sky.mesh.visible = on;
    for (const d of this.datasets)
      for (const P of d.parts) {
        const single = P.m.weight < 1.5;
        P.group.visible = !on || single;
        P.mat.uniforms.uLive.value = on && single ? 1 : 0;
      }
  }

  private captureSky(ctx: FrameContext) {
    const e = this.engine;
    const parts = this.datasets.flatMap((d) => d.parts);
    const saved = parts.map((P) => P.mat.uniforms.uMinPx.value as number);
    const keep = [this.ringGroup.visible, this.nebGroup.visible, !!this.modelGroup?.visible, this.halo.mesh.visible];
    this.ringGroup.visible = this.nebGroup.visible = this.halo.mesh.visible = false;
    if (this.modelGroup) this.modelGroup.visible = false;
    for (const P of parts) {
      P.group.visible = true;
      P.mat.uniforms.uLive.value = 0;
    }
    // face size: about two texels per CSS pixel of the screen (the dots are sized in CSS pixels; coarser texels turn
    // the faint glow into visible grain), within 6 x 8 bytes a texel (1536: 113 MB, freed away from the Sun)
    const css = ctx.pxScale / e.dpr;
    const cap = this.skyN || (e.isMobile ? 1024 : 1536);
    const n = Math.min(cap, this.skyN || ([768, 1024, 1536].find((x) => x >= 2 * css) ?? 1536));
    const pos = e.camera.position;
    this.sky.capture(e.renderer, this.root, pos, n, 1.5 * e.dpr, ctx.pxScale, (px) => {
      parts.forEach((P, i) => {
        const u = P.mat.uniforms;
        u.uMinPx.value = px ?? saved[i];
        u.uCube.value = px ? 1 : 0;
      });
    });
    this.ringGroup.visible = keep[0];
    this.nebGroup.visible = keep[1];
    if (this.modelGroup) this.modelGroup.visible = keep[2];
    this.halo.mesh.visible = keep[3];
    this.skyOn = false;
  }

  landmarks(out: Landmark[]) {
    if (!this.ready || this.fade < 0.05) return;
    this.landmarksAbs.forEach((a, i) => {
      const p = (this.lmPos[i] ??= new Vector3());
      out.push({ pos: this.engine.toLocal(a, p) });
    });
  }

  pick(origin: Vector3, dir: Vector3, tan2: number, out: number[]) {
    if (this.fade < 0.3) return;
    for (const d of this.datasets) d.depthsAlong(origin, dir, tan2, out);
  }

  nearest(p: Vector3, out?: Vector3): number {
    if (this.fade < 0.3) return Number.POSITIVE_INFINITY;
    let d = Number.POSITIVE_INFINITY;
    for (const ds of this.datasets) {
      const x = ds.nearest(p, undefined, this.nTmp);
      if (x < d) {
        d = x;
        out?.copy(this.nTmp);
      }
    }
    // a star is a dot: coming closer than about 0.2 pc (40 000 AU) shows nothing more
    return d + 0.2;
  }
  private nTmp = new Vector3();

  get busy(): boolean {
    return this.datasets.some((d) => d.busy);
  }

  /** stars drawn / in all (visible layers) */
  counts(): { id: string; drawn: number; count: number }[] {
    // a type layer has parts in two datasets (the galaxy and the 100 pc census): one row per layer id
    const out = new Map<string, { id: string; drawn: number; count: number }>();
    for (const d of this.datasets)
      for (const L of d.layers.values()) {
        if (!L.parts.length) continue;
        const c = out.get(L.spec.id) ?? { id: L.spec.id, drawn: 0, count: 0 };
        c.drawn += L.drawn;
        c.count += L.count;
        out.set(L.spec.id, c);
      }
    return [...out.values()];
  }

  methods(id: string): string[] {
    const ms: string[] = [];
    for (const d of this.datasets)
      for (const P of d.layers.get(id)?.parts || []) if (P.m.method && !ms.includes(P.m.method)) ms.push(P.m.method);
    return ms;
  }
}

export const GALAXY_LAYER_IDS = LAYERS.map((l) => l.id);
/** layers of objects that are not stars (pulsars, black holes): not counted among the stars */
export const GALAXY_MARKERS = LAYERS.filter((l) => l.marker).map((l) => l.id);
/** layers shown by default (the rest only when a scene or the user turns them on) */
export const GALAXY_LAYERS_ON = LAYERS.filter((l) => !l.off).map((l) => l.id);
