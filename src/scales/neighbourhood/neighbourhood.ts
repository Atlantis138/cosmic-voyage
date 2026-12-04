// The solar neighbourhood: constellation figures drawn between the true 3D positions of their stars (illustrative:
// the figures are a human convention), and the names of the bright stars. The stars themselves are drawn by the
// galaxy module (the complete 100 pc census and the naked-eye stars).
import { BufferGeometry, Float32BufferAttribute, Group, LineBasicMaterial, LineSegments, Vector3 } from 'three';
import { CONSTELLATIONS } from '../../content/strings/zh/constellations';
import { Store } from '../../engine/core/store';
import { smoothstep } from '../../engine/core/units';
import type { Engine, FrameContext, SceneModule } from '../../engine/render/engine';
import { goTo } from '../common';
import { Structures } from './structures';

interface Sky {
  constellations: { id: string; name: string; lines: number[][]; label: number[] }[];
  stars: [string, number, number, number, number][];
}

export interface NeighbourhoodState {
  lines: boolean;
  names: boolean;
  /** the illustrative structures (heliosphere, Oort cloud, Local Bubble, Radcliffe Wave) */
  illus: boolean;
}

export class NeighbourhoodModule implements SceneModule {
  readonly id = 'neighbourhood';
  readonly store = new Store<NeighbourhoodState>({ lines: true, names: true, illus: true });
  readonly root = new Group();
  private mat = new LineBasicMaterial({ color: 0x4f78b8, transparent: true, opacity: 0, depthWrite: false });
  private lines: LineSegments | null = null;
  private dSun = 0;
  /** 0..1: is the sky the subject (flying, or looking around among the stars), rather than the solar system? */
  private sky = 0;
  private tmp = new Vector3();
  readonly structures: Structures;
  ready = false;

  constructor(
    readonly engine: Engine,
    readonly url: string,
  ) {
    engine.scene.add(this.root);
    const at = new Vector3();
    this.structures = new Structures(
      engine,
      (v) => (out) => engine.anchorLocal('sun', out).add(at.copy(v)),
      () => true,
    );
    this.root.add(this.structures.root);
    this.store.subscribe(() => {
      this.structures.setOn(this.store.get().illus);
      engine.dirty();
    });
  }

  async load() {
    if (!this.url) return;
    const r = await fetch(`${this.url}sky.json`);
    if (!r.ok) throw new Error(`sky.json ${r.status}`);
    const sky = (await r.json()) as Sky;
    const pos: number[] = [];
    for (const c of sky.constellations) for (const l of c.lines) pos.push(...l);
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(pos, 3));
    this.lines = new LineSegments(g, this.mat);
    this.lines.frustumCulled = false;
    this.root.add(this.lines);
    const e = this.engine;
    const sunAt = (v: number[]) => (out: Vector3) => this.engine.anchorLocal('sun', out).add(this.tmp.set(v[0], v[1], v[2]));
    for (const c of sky.constellations)
      e.labels.add({
        text: CONSTELLATIONS[c.id] || c.name,
        kind: 'cons',
        pr: 3.5,
        pos: sunAt(c.label),
        rule: () => this.store.get().lines && this.store.get().names && this.sky > 0.3 && this.dSun < 6,
      });
    // the brightest stars: named when seen from near the Sun, or close to the star itself
    for (const s of sky.stars) {
      if (s[4] > 4) continue;
      const v = [s[1], s[2], s[3]];
      e.labels.add({
        text: s[0],
        kind: 'star',
        pr: 8.2 - 0.5 * s[4],
        pos: sunAt(v),
        // seen from (near) the Sun as a sky; out among the stars, those within a few view distances (the label layer
        // keeps the brightest where they would overlap); close to the star itself
        rule: (ctx, d) =>
          this.store.get().names &&
          ((this.sky > 0.3 && this.dSun < 80) ||
            (ctx.s > 0.3 && ctx.s < 900 && d < 2.5 * ctx.s + 2) ||
            (d < 30 && d > 1e-3 && this.dSun > 0.05)),
        go: () =>
          goTo(
            e,
            (() => {
              const o = new Vector3();
              return () => sunAt(v)(o);
            })(),
            0.5,
          ),
      });
    }
    this.ready = true;
    e.dirty();
  }

  update(ctx: FrameContext): boolean {
    const e = this.engine;
    const sun = e.anchorLocal('sun', this.tmp);
    this.dSun = sun.distanceTo(e.camera.position);
    this.root.position.copy(sun);
    // the figures only make sense seen from (near) the Sun
    // in the solar system they are shown only when flying (looking at the sky), not around the orbit sandbox
    this.sky = Math.max(ctx.fly ? 1 : 0, smoothstep(0.02, 0.3, ctx.s)) * (1 - smoothstep(4, 24, this.dSun));
    const o = this.store.get().lines ? 0.42 * this.sky : 0;
    this.mat.opacity = o;
    if (this.lines) this.lines.visible = o > 0.005;
    this.structures.update(ctx);
    return false;
  }
}
