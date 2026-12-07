// The solar neighbourhood: constellation figures drawn between the true 3D positions of their stars (illustrative:
// the figures are a human convention), and the names of the bright stars. The stars themselves are drawn by the
// galaxy module (the complete 100 pc census and the naked-eye stars).
import { Color, Group, Vector3 } from 'three';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { CONSTELLATIONS } from '../../content/strings/zh/constellations';
import { NEAR_STARS } from '../../content/strings/zh/neighbourhood';
import { STAR_NAMES } from '../../content/strings/zh/stars';
import { Store } from '../../engine/core/store';
import { smoothstep } from '../../engine/core/units';
import type { Engine, FrameContext, SceneModule } from '../../engine/render/engine';
import { goTo } from '../common';
import { LocalBubble } from './localBubble';
import { RadcliffeWave } from './radcliffeWave';
import { Structures } from './structures';

/**
 * sky.json (solar-neighbourhood, D66): positions relative to the Sun, taken from the stars' own points, so that names and
 * figure lines sit exactly on them. stars: [HIP, x, y, z, V]; near: [Gaia DR4 source_id (or "hip:<HIP>"), x, y, z, G].
 */
interface Sky {
  /** open clusters within 500 pc: [Hunt & Reffert name, x, y, z] */
  clusters: [string, number, number, number][];
  constellations: { id: string; lines: number[][]; hips: [number | string, number | string][]; label: number[] }[];
  stars: [number, number, number, number, number][];
  near: [string, number, number, number, number][];
}

export interface NeighbourhoodState {
  lines: boolean;
  names: boolean;
  /** the illustrative structures (heliosphere, Oort cloud) */
  illus: boolean;
  /** the structures derived from data: the Local Bubble's wall, the Radcliffe Wave */
  derived: boolean;
}

export class NeighbourhoodModule implements SceneModule {
  readonly id = 'neighbourhood';
  readonly store = new Store<NeighbourhoodState>({ lines: true, names: true, illus: true, derived: true });
  readonly root = new Group();
  // faint grey-blue figures, thinner and dimmer than the orbits (after Solar-System-Explorer)
  private mat = new LineMaterial({
    color: new Color('#91a3c0'),
    linewidth: 0.9,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  private lines: LineSegments2 | null = null;
  private dSun = 0;
  /** 0..1: is the sky the subject (flying, or looking around among the stars), rather than the solar system? */
  private sky = 0;
  private tmp = new Vector3();
  readonly structures: Structures;
  readonly bubble: LocalBubble;
  readonly wave: RadcliffeWave;
  ready = false;

  constructor(
    readonly engine: Engine,
    readonly url: string,
    /** the `local-bubble` and `radcliffe-wave` datasets ('' when not published) */
    readonly bubbleUrl = '',
    readonly waveUrl = '',
  ) {
    engine.scene.add(this.root);
    const at = new Vector3();
    this.structures = new Structures(
      engine,
      (v) => (out) => engine.anchorLocal('sun', out).add(at.copy(v)),
      () => true,
    );
    this.root.add(this.structures.root);
    const sunAt = (v: Vector3) => (out: Vector3) => engine.anchorLocal('sun', out).add(v);
    this.bubble = new LocalBubble(engine, this.root, sunAt);
    this.wave = new RadcliffeWave(engine, this.root, sunAt);
    this.store.subscribe(() => {
      this.structures.setOn(this.store.get().illus);
      this.bubble.setOn(this.store.get().derived);
      this.wave.setOn(this.store.get().derived);
      engine.dirty();
    });
  }

  async load() {
    // the structures are independent of the sky: a failure of one leaves the others
    if (this.bubbleUrl) this.bubble.load(this.bubbleUrl).catch((err) => console.warn(err));
    if (this.waveUrl) this.wave.load(this.waveUrl).catch((err) => console.warn(err));
    if (!this.url) return;
    const r = await fetch(`${this.url}sky.json`);
    if (!r.ok) throw new Error(`sky.json ${r.status}`);
    const sky = (await r.json()) as Sky;
    const pos: number[] = [];
    for (const c of sky.constellations) for (const l of c.lines) pos.push(...l);
    const g = new LineSegmentsGeometry();
    g.setPositions(pos);
    this.lines = new LineSegments2(g, this.mat);
    this.lines.frustumCulled = false;
    this.root.add(this.lines);
    const e = this.engine;
    const sunAt = (v: number[]) => (out: Vector3) => this.engine.anchorLocal('sun', out).add(this.tmp.set(v[0], v[1], v[2]));
    for (const c of sky.constellations)
      e.labels.add({
        text: CONSTELLATIONS[c.id] || c.id,
        kind: 'cons',
        // a region of the sky: an inscription, spaced out, no marker
        shape: 'sky',
        tier: 3,
        pr: 3.5,
        pos: sunAt(c.label),
        rule: () => this.store.get().lines && this.store.get().names && this.sky > 0.3 && this.dSun < 6,
      });
    // famous nearby stars too faint for the naked eye: named once out among the stars, near them
    this.structures.addGroups(new Map(sky.clusters.map((c) => [c[0], c.slice(1, 4) as number[]])));
    const near = new Map(sky.near.map((r) => [r[0], r.slice(1, 4) as number[]]));
    for (const [name, id] of NEAR_STARS) {
      const v = near.get(id);
      if (!v) {
        console.warn('near star not in sky.json', name, id);
        continue;
      }
      const o = new Vector3();
      e.labels.add({
        text: name,
        kind: 'star',
        // the subject of the neighbourhood views: ahead of all but the brightest stars' names
        pr: 8,
        pos: sunAt(v),
        rule: (ctx, d) => this.store.get().names && ctx.s > 0.3 && ctx.s < 60 && d < 2.5 * ctx.s + 4,
        go: () => goTo(e, () => sunAt(v)(o), 0.3),
      });
    }
    // the brightest stars: named when seen from near the Sun, or close to the star itself
    for (const s of sky.stars) {
      const name = STAR_NAMES[s[0]];
      if (s[4] > 4 || !name) continue;
      const v = [s[1], s[2], s[3]];
      e.labels.add({
        text: name,
        kind: 'star',
        tier: s[4] < 1 ? 2 : 3,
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
    // (the same in both modes: orbiting and flying differ only in how one moves)
    this.sky = 1 - smoothstep(4, 24, this.dSun);
    const o = this.store.get().lines ? 0.24 * this.sky : 0;
    this.mat.opacity = o;
    this.mat.resolution.set(innerWidth, innerHeight);
    if (this.lines) this.lines.visible = o > 0.005;
    this.structures.update(ctx);
    this.bubble.update(ctx);
    this.wave.update(ctx);
    return false;
  }
}
