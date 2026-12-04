import { describe, expect, it } from 'vitest';
import { VIEWS as CV } from '../../src/content/strings/zh/cosmic';
import { VIEWS as GV } from '../../src/content/strings/zh/galaxy';
import { VIEWS as SV } from '../../src/content/strings/zh/solar';
import { TOURS } from '../../src/content/tours';
import { AUTO_EYE, eyeWeight, glowBoost, limitingMag } from '../../src/scales/brightness';
import { COSMIC_LAYERS } from '../../src/scales/cosmic/cosmic';
import { GALAXY_LAYER_IDS } from '../../src/scales/galaxy/galaxy';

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

describe('tours', () => {
  const known = new Set([...Object.keys(SV), ...Object.keys(GV), ...Object.keys(CV)]);
  const layers = new Set([...GALAXY_LAYER_IDS, ...COSMIC_LAYERS.map((l) => l.id)]);
  for (const [id, T] of Object.entries(TOURS)) {
    it(`${id}: visits existing views, layers and tours`, () => {
      expect(T.steps.length).toBeGreaterThan(0);
      for (const st of T.steps) {
        expect(known, st.view).toContain(st.view);
        for (const l of st.layers ?? []) expect(layers, l).toContain(l);
        if (st.next) expect(Object.keys(TOURS)).toContain(st.next);
      }
    });
  }
  it('keeps the 19 steps of the main tour', () => {
    expect(TOURS.grand.steps.length).toBe(19);
  });
});
