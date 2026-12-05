import { describe, expect, it } from 'vitest';
import { BODIES, GM_SUN } from '../../src/scales/solar/bodies';
import { kepler, orbitPoint } from '../../src/scales/solar/kepler';

const J2000 = 2451545;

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

  it('brings Halley to perihelion on 1986-02-09', () => {
    const d = BODIES.find((b) => b.id === 'halley')!;
    const el = d.el!;
    const n = d.periodDays ? (2 * Math.PI) / d.periodDays : Math.sqrt(GM_SUN / el[0] ** 3);
    const at = (jd: number) => {
      const M = (((el[5] * Math.PI) / 180 + n * (jd - (d.epoch ?? J2000))) % (2 * Math.PI)) + 2 * Math.PI;
      const E = kepler(M % (2 * Math.PI), el[1]);
      return el[0] * (1 - el[1] * Math.cos(E));
    };
    // 0.586 AU on the day; some 25 AU out at J2000
    expect(at(2446470.5)).toBeCloseTo(0.586, 2);
    expect(at(J2000)).toBeGreaterThan(20);
  });
});
