// The Radcliffe Wave: the best-fit model of Konietzka et al. (2024) to the positions and motions of its molecular clouds
// and young star clusters (dataset `radcliffe-wave`, derived). Drawn as a faint dashed line, a few pixels wide and
// antialiased (three's Line2): a fitted model of the wave's crest, not an object one could see (D56, D61). The
// dashes have a fixed length in space (36 pc, gaps 24 pc), so they never crawl along the line while zooming. Its name
// is inscribed along it.
import { Color, Vector3 } from 'three';
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { STRUCT_NAMES } from '../../content/strings/zh/neighbourhood';
import { smoothstep } from '../../engine/core/units';
import type { Engine, FrameContext } from '../../engine/render/engine';

interface Manifest {
  schema: string;
  columns: string[];
  points: number[][];
}

export class RadcliffeWave {
  private line: Line2 | null = null;
  private mat = new LineMaterial({
    color: new Color(0x9fd8ff),
    linewidth: 1.6,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    dashed: true,
    dashSize: 36,
    gapSize: 24,
  });
  private on = true;

  constructor(
    readonly engine: Engine,
    /** the Sun-centred group it is drawn in */
    readonly parent: { add(o: Line2): void },
    readonly sunAt: (v: Vector3) => (out: Vector3) => Vector3,
  ) {}

  async load(url: string) {
    const r = await fetch(`${url}manifest.json`);
    if (!r.ok) throw new Error(`radcliffe-wave manifest ${r.status}`);
    const m = (await r.json()) as Manifest;
    if (!m.schema.startsWith('cosmic-voyage/curve@1')) throw new Error(`unknown schema ${m.schema}`);
    const pts = m.points.map((p) => new Vector3(p[0], p[1], p[2]));
    const g = new LineGeometry();
    g.setPositions(pts.flatMap((p) => [p.x, p.y, p.z]));
    this.line = new Line2(g, this.mat);
    this.line.computeLineDistances();
    this.line.frustumCulled = false;
    this.line.visible = false;
    this.parent.add(this.line);
    // the name runs along the wave
    const step = Math.max(1, Math.round(pts.length / 60));
    const lab = pts.filter((_, i) => i % step === 0);
    const sun = new Vector3();
    this.engine.labels.add({
      text: STRUCT_NAMES.wave,
      kind: 'struct',
      shape: 'line',
      tier: 1,
      pr: 7.5,
      pos: this.sunAt(lab[lab.length >> 1]),
      path: { n: lab.length, at: (i, out) => out.copy(this.engine.anchorLocal('sun', sun)).add(lab[i]) },
      // named while the line is clearly drawn
      rule: () => this.on && this.mat.opacity > 0.3,
    });
    this.engine.dirty();
  }

  setOn(on: boolean) {
    this.on = on;
  }

  update(ctx: FrameContext) {
    if (!this.line) return;
    const s = ctx.s;
    const w = this.on ? 0.7 * smoothstep(200, 600, s) * (1 - smoothstep(1.5e4, 4e4, s)) : 0;
    this.mat.opacity = w;
    this.mat.resolution.set(innerWidth, innerHeight);
    this.line.visible = w > 0.01;
  }
}
