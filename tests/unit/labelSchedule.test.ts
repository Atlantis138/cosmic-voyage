// The label scheduler under a moving camera: labels show while the camera moves, and which labels show changes
// quietly (no label blinking off and on, no note changing sides while shown). A minimal stand-in for the DOM.
import { PerspectiveCamera, Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import type { FrameContext } from '../../src/engine/render/engine';

class FakeEl {
  style: Record<string, string> = {};
  children: FakeEl[] = [];
  textContent = '';
  className = '';
  private cls = new Set<string>();
  classList = {
    add: (c: string) => this.cls.add(c),
    remove: (c: string) => this.cls.delete(c),
    toggle: (c: string, on?: boolean) => ((on ?? !this.cls.has(c)) ? this.cls.add(c) : this.cls.delete(c)),
    contains: (c: string) => this.cls.has(c),
  };
  get offsetWidth() {
    return 12 * Math.max(1, Array.from(this.textContent || 'x').length);
  }
  get offsetHeight() {
    return 16;
  }
  appendChild(c: FakeEl) {
    this.children.push(c);
    return c;
  }
  append(...c: FakeEl[]) {
    this.children.push(...c);
  }
  addEventListener() {}
  getBoundingClientRect() {
    return { left: 0, top: 0 };
  }
}

const W = 1200;
const H = 800;

beforeAll(() => {
  const g = globalThis as unknown as Record<string, unknown>;
  g.document = { createElement: () => new FakeEl() };
  g.innerWidth = W;
  g.innerHeight = H;
});

function setup(n: number, seed = 1) {
  const camera = new PerspectiveCamera(50, W / H, 0.01, 1e6);
  let dirty = 0;
  const engine = { camera, canvas: new FakeEl(), isMobile: false, dirty: () => dirty++ };
  let r = seed;
  const rnd = () => {
    r = (r * 16807) % 2147483647;
    return r / 2147483647;
  };
  const pts = Array.from({ length: n }, () => new Vector3((rnd() - 0.5) * 200, (rnd() - 0.5) * 120, -100 - rnd() * 200));
  return { camera, engine, pts, rnd, dirtyCount: () => dirty };
}

const ctxAt = (now: number): FrameContext => ({ now, dt: 1 / 60, s: 1 }) as unknown as FrameContext;

describe('label scheduling', () => {
  it('shows labels while the camera moves and keeps them steady', async () => {
    const { LabelLayer } = await import('../../src/engine/labels/labels');
    const { camera, engine, pts } = setup(120);
    const layer = new LabelLayer(new FakeEl() as unknown as HTMLElement, engine as never);
    layer.setDensity(2);
    const ls = pts.map((p, i) =>
      layer.add({ text: `星${i}`, kind: 'star', pos: (o) => o.copy(p), rule: () => true, pr: 5 + (i % 4) }),
    );
    const flips = new Array(ls.length).fill(0);
    const sideChanges = new Array(ls.length).fill(0);
    const was = new Array(ls.length).fill(false);
    const side: string[] = new Array(ls.length).fill('');
    let minShown = Infinity;
    // the camera pans slowly sideways for four seconds at 60 frames a second
    for (let f = 0; f < 240; f++) {
      camera.position.set(f * 0.15, 0, 0);
      camera.updateMatrixWorld();
      layer.place(ctxAt(f * (1000 / 60)));
      let shown = 0;
      ls.forEach((l, i) => {
        const on = (l as unknown as { on: boolean }).on;
        const s = (l as unknown as { side: string }).side;
        if (on) shown++;
        if (on && was[i] && s !== side[i]) sideChanges[i]++;
        if (on && !was[i] && f > 0) flips[i]++;
        was[i] = on;
        side[i] = s;
      });
      if (f > 30) minShown = Math.min(minShown, shown);
    }
    // labels are shown during the motion
    expect(minShown).toBeGreaterThan(5);
    // a shown note never changes sides
    expect(sideChanges.every((x) => x === 0)).toBe(true);
    // which labels show changes rarely: no label comes back more than once over the pan
    expect(Math.max(...flips)).toBeLessThanOrEqual(1);
  });

  it('fades labels in over a few frames and asks for frames while fading', async () => {
    const { LabelLayer } = await import('../../src/engine/labels/labels');
    const { camera, engine, dirtyCount } = setup(0);
    const layer = new LabelLayer(new FakeEl() as unknown as HTMLElement, engine as never);
    const l = layer.add({ text: '天狼', pos: (o) => o.set(0, 0, -50), rule: () => true });
    camera.updateMatrixWorld();
    layer.place(ctxAt(0));
    const op = (l as unknown as { op: number }).op;
    expect(op).toBeGreaterThan(0);
    expect(op).toBeLessThan(0.2);
    expect(dirtyCount()).toBeGreaterThan(0);
    for (let f = 1; f < 30; f++) layer.place(ctxAt(f * 16));
    expect((l as unknown as { op: number }).op).toBe(1);
  });

  it('lets the better-known of two overlapping names show, and never the same name twice', async () => {
    const { LabelLayer } = await import('../../src/engine/labels/labels');
    const { camera, engine } = setup(0);
    const layer = new LabelLayer(new FakeEl() as unknown as HTMLElement, engine as never);
    layer.fameOf = (t) => (t === '织女一' ? 5 : 0);
    // the left half of the screen taken by the interface: only the right side is free
    layer.reserved = [[0, 0, W / 2 - 1, H]];
    const a = layer.add({ text: '某星', pos: (o) => o.set(0, 0, -50), rule: () => true, pr: 7 });
    const b = layer.add({ text: '织女一', pos: (o) => o.set(0.05, 0, -50), rule: () => true, pr: 5 });
    const c = layer.add({ text: '织女一', pos: (o) => o.set(10, 5, -50), rule: () => true, pr: 4 });
    camera.updateMatrixWorld();
    layer.place(ctxAt(0));
    const on = (x: unknown) => (x as { on: boolean }).on;
    expect(on(b)).toBe(true);
    expect(on(a)).toBe(false);
    expect(on(c)).toBe(false);
  });
});
