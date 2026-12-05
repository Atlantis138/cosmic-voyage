import { describe, expect, it } from 'vitest';
import { shellCount, shellIndex, shellVertexAt } from '../../src/scales/neighbourhood/shellGrid';

const g = { lon: 180, lat: 89, step: 2 };

describe('shell grid', () => {
  it('closes the surface: every edge is shared by exactly two triangles', () => {
    const idx = shellIndex(g);
    const n = shellCount(g);
    const edges = new Map<number, number>();
    for (let i = 0; i < idx.length; i += 3)
      for (let j = 0; j < 3; j++) {
        const a = idx[i + j];
        const b = idx[i + ((j + 1) % 3)];
        expect(a).toBeLessThan(n);
        const key = Math.min(a, b) * n + Math.max(a, b);
        edges.set(key, (edges.get(key) ?? 0) + 1);
      }
    for (const c of edges.values()) expect(c).toBe(2);
    // a closed triangulated sphere: V - E + F = 2
    expect(n - edges.size + idx.length / 3).toBe(2);
  });

  it('finds the vertex of a direction', () => {
    expect(shellVertexAt(g, 0, -1, 0)).toBe(0);
    expect(shellVertexAt(g, 0, 1, 0)).toBe(shellCount(g) - 1);
    // l = 0, b = 0: row 44 (b = -88 + 2 * 44), column 0
    expect(shellVertexAt(g, 1, 0, 0)).toBe(1 + 44 * 180);
    // l = 90 lies along -z; l = 359.5 rounds back to column 0
    expect(shellVertexAt(g, 0, 0, -1)).toBe(1 + 44 * 180 + 45);
    const a = (359.5 * Math.PI) / 180;
    expect(shellVertexAt(g, Math.cos(a), 0, -Math.sin(a))).toBe(1 + 44 * 180);
  });
});
