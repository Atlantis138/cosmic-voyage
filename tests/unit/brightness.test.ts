import { describe, expect, it } from 'vitest';
import { AUTO_EYE, eyeWeight, glowBoost, limitingMag } from '../../src/scales/brightness';

describe('brightness modes', () => {
  it('auto passes smoothly from the naked eye to light', () => {
    expect(eyeWeight('auto', 1)).toBe(1);
    expect(eyeWeight('auto', AUTO_EYE[1] * 2)).toBe(0);
    const mid = eyeWeight('auto', Math.sqrt(AUTO_EYE[0] * AUTO_EYE[1]));
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);
    expect(eyeWeight('eye', 1e9)).toBe(1);
    expect(eyeWeight('lum', 1)).toBe(0);
    expect(eyeWeight('dens', 1)).toBe(0);
  });

  it('keeps a naked-eye sky of single stars near the Sun', () => {
    // the limit for stars does not deepen with the view: no blanket of faint stars a few parsecs out
    for (const s of [1e-3, 1, 10, 100, 1e4]) expect(limitingMag(s, 0, 0, true)).toBe(6.5);
    expect(limitingMag(1, 1, 0, true)).toBe(9);
  });

  it('deepens for galaxies so that an object at the view distance looks the same', () => {
    // apparent magnitude of an object at distance s minus the limit: constant
    const m = (s: number) => 5 * Math.log10(s / 10) - limitingMag(s, 0, -26);
    expect(m(1e6)).toBeCloseTo(m(1e9), 6);
  });

  it('lifts the glow of the Milky Way only when it is seen from outside', () => {
    expect(glowBoost(1)).toBe(1);
    expect(glowBoost(50)).toBe(1);
    expect(glowBoost(300)).toBeGreaterThan(1);
    expect(glowBoost(1e4)).toBe(glowBoost(1e5));
  });
});
