import { describe, expect, it } from 'vitest';
import { kepler, orbitPoint } from '../../src/scales/solar/kepler';

describe('kepler', () => {
  it('solves the equation for any eccentricity', () => {
    for (const e of [0, 0.1, 0.5, 0.9, 0.967, 0.99])
      for (const M of [0.01, 0.5, 2, 3.1, 5]) {
        const E = kepler(M, e);
        expect(E - e * Math.sin(E)).toBeCloseTo(M, 10);
      }
  });

  it('puts perihelion and aphelion at a(1 - e) and a(1 + e)', () => {
    const el = [2, 0.3, 20, 40, 60, 0];
    const p = [0, 0, 0];
    orbitPoint(el, 0, p);
    expect(Math.hypot(p[0], p[1], p[2])).toBeCloseTo(1.4, 10);
    orbitPoint(el, Math.PI, p);
    expect(Math.hypot(p[0], p[1], p[2])).toBeCloseTo(2.6, 10);
  });
});
