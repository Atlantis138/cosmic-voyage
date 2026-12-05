import { describe, expect, it } from 'vitest';
import { PartIndex } from '../../src/engine/data/pointIndex';

// a seeded random generator, so the test is the same on every run
function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

const span: [number, number, number] = [1000, 200, 600];

function chunk(r: () => number, n: number, clump = false): Int16Array {
  const a = new Int16Array(n * 3);
  for (let i = 0; i < n * 3; i++) {
    const u = clump ? 0.5 + (r() - 0.5) * 0.1 : r();
    a[i] = Math.round((u * 2 - 1) * 32767);
  }
  return a;
}

const local = (p: Int16Array, k: number, i: number) => ((p[k * 3 + i] / 32767) * 0.5 + 0.5) * span[i];

function bruteNearest(chunks: Int16Array[], limit: number[], c: number[]): number {
  let best = Number.POSITIVE_INFINITY;
  chunks.forEach((p, ci) => {
    for (let k = 0; k < limit[ci]; k++) {
      const d2 = (local(p, k, 0) - c[0]) ** 2 + (local(p, k, 1) - c[1]) ** 2 + (local(p, k, 2) - c[2]) ** 2;
      best = Math.min(best, d2);
    }
  });
  return best;
}

describe('PartIndex', () => {
  const r = rng(7);
  const chunks = [chunk(r, 3000), chunk(r, 2000, true), chunk(r, 500)];
  const idx = new PartIndex(16);
  idx.build(chunks.map((pos) => ({ pos })));

  it('finds the same nearest point as a full scan, inside and outside the box', () => {
    const limit = [3000, 1500, 0];
    for (const c of [
      [500, 100, 300],
      [10, 190, 5],
      [-400, 50, 900],
      [2000, 1000, -500],
    ]) {
      const out = [0, 0, 0];
      const d2 = idx.nearest(c as [number, number, number], span, limit, out);
      expect(d2).toBeCloseTo(bruteNearest(chunks, limit, c), 6);
      expect((out[0] - c[0]) ** 2 + (out[1] - c[1]) ** 2 + (out[2] - c[2]) ** 2).toBeCloseTo(d2, 6);
    }
  });

  it('respects the drawn counts (nothing drawn: nothing found)', () => {
    expect(idx.nearest([500, 100, 300], span, [0, 0, 0])).toBe(Number.POSITIVE_INFINITY);
  });

  it('returns the same depths along a ray as a full scan', () => {
    const o: [number, number, number] = [-300, 80, 250];
    const len = Math.hypot(1, 0.05, 0.1);
    const dir: [number, number, number] = [1 / len, 0.05 / len, 0.1 / len];
    const tan2 = 0.02 ** 2;
    const limit = [3000, 2000, 500];
    const got: number[] = [];
    idx.cone(o, dir, tan2, span, limit, got);
    const want: number[] = [];
    chunks.forEach((p, ci) => {
      for (let k = 0; k < limit[ci]; k++) {
        const x = local(p, k, 0) - o[0];
        const y = local(p, k, 1) - o[1];
        const z = local(p, k, 2) - o[2];
        const a = x * dir[0] + y * dir[1] + z * dir[2];
        if (a > 0 && x * x + y * y + z * z - a * a < tan2 * a * a) want.push(a);
      }
    });
    expect(want.length).toBeGreaterThan(0);
    expect(got.sort((a, b) => a - b)).toEqual(want.sort((a, b) => a - b));
  });
});
