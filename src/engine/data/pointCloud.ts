// Point catalogues in the cosmic-voyage/points@2 format (docs/DATA-FORMAT.md): loading, streaming and point budgets.
//
// Each part is shuffled, so any prefix of its records is a uniform subsample: the point budget is simply how many
// records of each part are drawn. Every part starts with a small chunk, so the first round of requests paints every
// layer quickly; later chunks are requested only up to each part's share of the budget.
import {
  BufferAttribute,
  BufferGeometry,
  type Color,
  Group,
  Points,
  type ShaderMaterial,
  Sphere,
  type Texture,
  Vector3,
} from 'three';
import { makePointMaterial, POINTS_RENDER_ORDER, type PointFlavour } from '../render/pointMaterial';
import { PartIndex } from './pointIndex';

export interface PartManifest {
  weight: number;
  count: number;
  lo: [number, number, number];
  hi: [number, number, number];
  files: [string, number][];
  method?: string;
  kind?: string;
  lmean?: number;
  alt?: 'raw' | 'sys';
  sel?: number[];
  rmax?: number;
  /**
   * what the part's points are (star catalogues, D66): 'bright' every star brighter than G = 7, 'census' every star of
   * the 100 pc census, 'single' other complete sets of single stars, 'sample' points that each stand for many stars
   */
  role?: 'bright' | 'census' | 'single' | 'sample';
  /** distance range from the Sun of the part's points (pc; max null = no limit), for parts split into shells */
  shell?: [number, number | null];
}

export interface PointsManifest {
  schema: string;
  id: string;
  record: { stride: number; color: { min: number; max: number }; mag: { at0: number; at1: number } };
  layers: Record<string, { parts: PartManifest[]; meta: Record<string, unknown> }>;
  extras: Record<string, unknown>;
}

export interface LayerSpec {
  id: string;
  /** world size of a point (pc) */
  size: number;
  /** always drawn complete (small layers) */
  full?: boolean;
  /** share of the budget relative to other layers */
  share?: number;
  on?: boolean;
}

export class PointPart {
  readonly group = new Group();
  readonly chunks: (Points | undefined)[] = [];
  readonly req: boolean[] = [];
  target = 0;
  drawn = 0;
  /** share of the part's points drawn, on top of its layer's `frac` (set by the module) */
  frac = 1;
  /** spatial index of the loaded chunks, for nearest-point and pick queries (built when first asked for) */
  private index: PartIndex | null = null;
  constructor(
    readonly m: PartManifest,
    readonly layer: PointLayer,
    readonly mat: ShaderMaterial,
  ) {
    this.group.position.set(m.lo[0], m.lo[1], m.lo[2]);
  }
  /** real objects represented by one drawn point */
  perPoint(): number {
    return this.m.weight * (this.m.count / Math.max(1, this.drawn || this.m.count));
  }

  /** whether chunks have arrived since the index was built */
  get stale(): boolean {
    return !this.index || this.index.built !== this.chunks.filter(Boolean).length;
  }

  /** the index, rebuilt when chunks have arrived since */
  ready(): PartIndex {
    const idx = (this.index ??= new PartIndex());
    if (idx.built !== this.chunks.filter(Boolean).length)
      idx.build(this.chunks.map((c) => (c ? { pos: c.geometry.attributes.position.array as Int16Array } : undefined)));
    return idx;
  }

  /** how many points of each chunk are drawn */
  private limits(): number[] {
    return this.m.files.map((_, i) => {
      const c = this.chunks[i];
      return c?.visible ? c.geometry.drawRange.count : 0;
    });
  }

  private span(): [number, number, number] {
    const m = this.m;
    return [m.hi[0] - m.lo[0], m.hi[1] - m.lo[1], m.hi[2] - m.lo[2]];
  }

  /** squared distance from `c` (part-local) to the nearest drawn point; its local position goes to `out` */
  nearest(c: [number, number, number], out: number[], within = Number.POSITIVE_INFINITY): number {
    return this.ready().nearest(c, this.span(), this.limits(), out, within);
  }

  /** squared distance from `c` (part-local) to the part's box */
  boxDist2(c: [number, number, number]): number {
    const s = this.span();
    let d = 0;
    for (let i = 0; i < 3; i++) {
      const x = Math.max(-c[i], 0, c[i] - s[i]);
      d += x * x;
    }
    return d;
  }

  /** depths along a ray from `o` (part-local) of the drawn points within the cone */
  cone(o: [number, number, number], dir: [number, number, number], tan2: number, out: number[]) {
    this.ready().cone(o, dir, tan2, this.span(), this.limits(), out);
  }
}

export class PointLayer {
  readonly group = new Group();
  readonly parts: PointPart[] = [];
  on: boolean;
  fade = 1;
  /**
   * share of the layer's points drawn (0..1), set by the module: a layer that is fading out, or seen from so far that
   * its points overlap, needs fewer of them. Its brightness is kept by perPoint(), which rescales automatically.
   */
  frac = 1;
  count = 0;
  drawn = 0;
  constructor(readonly spec: LayerSpec) {
    this.on = spec.on !== false;
  }
  get live(): boolean {
    return this.on && this.fade > 0.002;
  }
}

export interface DatasetOptions {
  url: string; // folder of the dataset version, ending with '/'
  flavour: PointFlavour;
  layers: LayerSpec[];
  ramp: Texture;
  color: (layerId: string, part: PartManifest) => Color;
  mref: number;
  hdr: boolean;
  /** size multiplier for a part (e.g. sparse samples drawn larger) */
  partSize?: (layer: LayerSpec, part: PartManifest) => number;
  /** whether a part is always drawn complete (default: its layer's `full`) */
  partFull?: (layer: LayerSpec, part: PartManifest) => boolean;
  onChange: () => void;
}

export class PointDataset {
  readonly root = new Group();
  readonly layers = new Map<string, PointLayer>();
  readonly parts: PointPart[] = [];
  manifest!: PointsManifest;
  budget = 1_000_000;
  /** which alternative of duplicated parts is drawn ('sys' = settled at the system's distance) */
  useSys = true;
  bytesTotal = 0;
  bytesDone = 0;
  private queue: { P: PointPart; i: number; k: number }[] = [];
  private inflight = 0;
  private drawPending = false;

  constructor(readonly o: DatasetOptions) {
    for (const s of o.layers) {
      const L = new PointLayer(s);
      this.layers.set(s.id, L);
      this.root.add(L.group);
    }
  }

  async load(): Promise<PointsManifest> {
    const r = await fetch(`${this.o.url}manifest.json`);
    if (!r.ok) throw new Error(`${this.o.url}manifest.json: ${r.status}`);
    const m = (await r.json()) as PointsManifest;
    this.manifest = m;
    const span = (p: PartManifest) => new Vector3(p.hi[0] - p.lo[0], p.hi[1] - p.lo[1], p.hi[2] - p.lo[2]);
    const magA = m.record.mag.at0;
    const magB = m.record.mag.at1 - m.record.mag.at0;
    for (const [id, L] of this.layers) {
      const lm = m.layers[id];
      if (!lm) continue;
      for (const pm of lm.parts) {
        const size = L.spec.size * (this.o.partSize ? this.o.partSize(L.spec, pm) : 1);
        const mat = makePointMaterial({
          flavour: this.o.flavour,
          span: span(pm),
          size,
          ramp: this.o.ramp,
          color: this.o.color(id, pm),
          magA,
          magB,
          mref: this.o.mref,
          hdr: this.o.hdr,
          sel: pm.sel,
          rmax: pm.rmax,
        });
        const P = new PointPart(pm, L, mat);
        L.parts.push(P);
        L.group.add(P.group);
        this.parts.push(P);
        if (pm.alt !== 'raw') L.count += pm.count;
      }
    }
    return m;
  }

  active(P: PointPart): boolean {
    return !P.m.alt || (P.m.alt === 'sys') === this.useSys;
  }

  /** split the budget between the live layers, then fetch what is missing */
  allocate() {
    for (const P of this.parts) P.target = 0;
    let nc = 0;
    const full = (P: PointPart) => (this.o.partFull ? this.o.partFull(P.layer.spec, P.m) : !!P.layer.spec.full);
    const frac = (P: PointPart) => Math.min(1, P.layer.frac * P.frac);
    for (const P of this.parts) {
      if (P.layer.live && full(P) && this.active(P)) {
        P.target = Math.max(1, Math.round(P.m.count * frac(P)));
        nc += P.target;
      }
    }
    const ps = this.parts.filter((P) => P.layer.live && !full(P) && this.active(P));
    // each layer gets its share of the budget as if none were thinned, then keeps the fraction `frac` of it: a thinned
    // layer draws fewer points and the others do not take up what it leaves (the point is to save the work)
    const rest = Math.max(0, this.budget - nc);
    const want = (P: PointPart, f: number) => Math.round(P.m.count * Math.min(1, f * (P.layer.spec.share || 1)));
    const sum = (f: number) => ps.reduce((s, P) => s + want(P, f), 0);
    let lo = 0;
    let hi = 1;
    if (sum(1) <= rest) lo = 1;
    else
      for (let k = 0; k < 40; k++) {
        const mid = (lo + hi) / 2;
        if (sum(mid) > rest) hi = mid;
        else lo = mid;
      }
    for (const P of ps) P.target = Math.round(want(P, lo) * frac(P));
    if (this.manifest) {
      this.pump();
      this.updateDraw();
    }
  }

  private pump() {
    const need: { P: PointPart; i: number; k: number }[] = [];
    for (const P of this.parts) {
      let acc = 0;
      P.m.files.forEach((f, i) => {
        if (acc < P.target && !P.req[i]) need.push({ P, i, k: acc / Math.max(1, P.target) });
        acc += f[1];
      });
    }
    for (const n of need) {
      n.P.req[n.i] = true;
      this.queue.push(n);
      this.bytesTotal += n.P.m.files[n.i][1] * 8;
    }
    // breadth first: every part's next slice before anyone's later ones
    this.queue.sort((a, b) => a.k - b.k);
    while (this.inflight < 6 && this.queue.length) this.fetchChunk(this.queue.shift()!);
  }

  private fetchChunk(n: { P: PointPart; i: number }) {
    this.inflight++;
    const name = n.P.m.files[n.i][0];
    fetch(this.o.url + name)
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status));
        return r.arrayBuffer();
      })
      .then((buf) => {
        this.addChunk(n.P, n.i, buf);
        this.bytesDone += buf.byteLength;
      })
      .catch((e) => {
        console.error('chunk', name, e);
        n.P.req[n.i] = false;
        this.bytesTotal -= n.P.m.files[n.i][1] * 8;
      })
      .finally(() => {
        this.inflight--;
        const next = this.queue.shift();
        if (next) this.fetchChunk(next);
        this.o.onChange();
      });
  }

  private addChunk(P: PointPart, i: number, buf: ArrayBuffer) {
    const n = buf.byteLength / 8;
    const s16 = new Int16Array(buf);
    const s8 = new Uint8Array(buf);
    const qp = new Int16Array(n * 3);
    const cm = new Uint8Array(n * 2);
    for (let k = 0, s = 0; k < n; k++, s += 4) {
      qp[k * 3] = s16[s];
      qp[k * 3 + 1] = s16[s + 1];
      qp[k * 3 + 2] = s16[s + 2];
      cm[k * 2] = s8[s * 2 + 6];
      cm[k * 2 + 1] = s8[s * 2 + 7];
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(qp, 3, true));
    g.setAttribute('cm', new BufferAttribute(cm, 2, true));
    g.boundingSphere = new Sphere(new Vector3(), 1e12);
    const pts = new Points(g, P.mat);
    pts.frustumCulled = false;
    pts.renderOrder = POINTS_RENDER_ORDER;
    P.chunks[i] = pts;
    P.group.add(pts);
    this.indexSoon();
    if (!this.drawPending) {
      this.drawPending = true;
      requestAnimationFrame(() => {
        this.drawPending = false;
        this.updateDraw();
      });
    }
  }

  private indexTimer = 0;

  /** build the spatial indices of the parts that got new chunks, one part per idle moment, once loading pauses */
  private indexSoon() {
    clearTimeout(this.indexTimer);
    this.indexTimer = window.setTimeout(() => {
      const idle = (f: () => void) =>
        'requestIdleCallback' in window ? requestIdleCallback(f, { timeout: 500 }) : setTimeout(f, 16);
      const next = () => {
        const P = this.parts.find((x) => x.stale && x.chunks.some(Boolean));
        if (!P) return;
        P.ready();
        idle(next);
      };
      idle(next);
    }, 400);
  }

  updateDraw() {
    for (const P of this.parts) {
      let acc = 0;
      let drawn = 0;
      P.m.files.forEach((f, i) => {
        const c = P.chunks[i];
        const want = Math.max(0, Math.min(f[1], P.target - acc));
        if (c) {
          c.geometry.setDrawRange(0, want);
          c.visible = want > 0;
          drawn += want;
        }
        acc += f[1];
      });
      P.drawn = drawn;
    }
    for (const L of this.layers.values()) {
      let d = 0;
      for (const P of L.parts) if (this.active(P)) d += P.drawn;
      L.drawn = d;
      L.group.visible = L.live;
    }
    this.o.onChange();
  }

  get busy(): boolean {
    return this.inflight > 0 || this.queue.length > 0;
  }

  /** distance from `p` to the nearest point drawn (Infinity if none); its position goes to `out` */
  nearest(p: Vector3, skip?: (L: PointLayer) => boolean, out?: Vector3): number {
    const hit = [0, 0, 0];
    let best = Number.POSITIVE_INFINITY;
    // the parts nearest first: one whose box is farther than the best point so far is skipped
    const cand = this.parts
      .filter((P) => P.layer.live && this.active(P) && P.drawn && !skip?.(P.layer))
      .map((P) => {
        // the point relative to the part's box corner (both in the same, origin-relative frame)
        const c = P.group.getWorldPosition(new Vector3());
        const q: [number, number, number] = [p.x - c.x, p.y - c.y, p.z - c.z];
        return { P, c, q, d: P.boxDist2(q) };
      })
      .sort((a, b) => a.d - b.d);
    for (const { P, c, q, d } of cand) {
      if (d >= best) break;
      const d2 = P.nearest(q, hit, best);
      if (d2 < best) {
        best = d2;
        out?.set(hit[0] + c.x, hit[1] + c.y, hit[2] + c.z);
      }
    }
    return Math.sqrt(best);
  }

  /** depths along a ray of the drawn points within the cone tan² = `tan2` around it */
  depthsAlong(origin: Vector3, dir: Vector3, tan2: number, out: number[], skip?: (L: PointLayer) => boolean) {
    const c = new Vector3();
    const o: [number, number, number] = [0, 0, 0];
    const d: [number, number, number] = [dir.x, dir.y, dir.z];
    for (const P of this.parts) {
      if (!P.layer.live || !this.active(P) || !P.drawn || skip?.(P.layer)) continue;
      P.group.getWorldPosition(c);
      o[0] = origin.x - c.x;
      o[1] = origin.y - c.y;
      o[2] = origin.z - c.z;
      P.cone(o, d, tan2, out);
    }
  }
}
