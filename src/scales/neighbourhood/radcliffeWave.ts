// The Radcliffe Wave: the best-fit model of Konietzka et al. (2024) to the positions and motions of its molecular clouds
// and young star clusters (dataset `radcliffe-wave`, derived), drawn as a solid faint line (a dashed one would read as
// a sketch) with its name along it.
import { BufferGeometry, Line, LineBasicMaterial, Vector3 } from 'three';
import { STRUCT_NAMES } from '../../content/strings/zh/neighbourhood';
import { smoothstep } from '../../engine/core/units';
import type { Engine, FrameContext } from '../../engine/render/engine';

interface Manifest {
  schema: string;
  columns: string[];
  points: number[][];
}

export class RadcliffeWave {
  private line: Line | null = null;
  private mat = new LineBasicMaterial({ color: 0x9fd8ff, transparent: true, opacity: 0, depthWrite: false });
  private on = true;

  constructor(
    readonly engine: Engine,
    /** the Sun-centred group it is drawn in */
    readonly parent: { add(o: Line): void },
    readonly sunAt: (v: Vector3) => (out: Vector3) => Vector3,
  ) {}

  async load(url: string) {
    const r = await fetch(`${url}manifest.json`);
    if (!r.ok) throw new Error(`radcliffe-wave manifest ${r.status}`);
    const m = (await r.json()) as Manifest;
    if (!m.schema.startsWith('cosmic-voyage/curve@1')) throw new Error(`unknown schema ${m.schema}`);
    const pts = m.points.map((p) => new Vector3(p[0], p[1], p[2]));
    this.line = new Line(new BufferGeometry().setFromPoints(pts), this.mat);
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
      rule: (ctx) => this.on && ctx.s > 400 && ctx.s < 2e4,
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
    this.line.visible = w > 0.01;
  }
}
