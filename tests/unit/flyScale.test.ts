import { describe, expect, it } from 'vitest';
import { relaxFlyScale } from '../../src/engine/nav/flyScale';

// a flight straight at a landmark at the navigator's pace: speed 0.4 x the distance, the goal twice the distance
function approach(d0: number, s0: number, dEnd: number) {
  let d = d0;
  let s = s0;
  const dt = 1 / 30;
  let worst = 0;
  while (d > dEnd) {
    const step = 0.4 * d * dt;
    d -= step;
    s = relaxFlyScale(s, 2 * d, step);
    worst = Math.max(worst, s / (2 * d));
  }
  return { s, d, worst };
}

describe('flying view scale', () => {
  it('keeps up with a flight back in from far away (the solar system appears next to the Sun)', () => {
    // from 10^4 light years out (about 3 kpc) to 10 AU from the Sun
    const { s, d, worst } = approach(3470, 3100, 5e-5);
    expect(s / (2 * d)).toBeLessThan(3);
    expect(worst).toBeLessThan(3);
  });

  it('follows outward flights and comes to rest at the goal', () => {
    expect(relaxFlyScale(1, 1000, 1e6)).toBeCloseTo(1000, 6);
    expect(relaxFlyScale(10, 10, 5)).toBeCloseTo(10, 9);
    const s = relaxFlyScale(10, 100, 1);
    expect(s).toBeGreaterThan(10);
    expect(s).toBeLessThan(100);
  });
});
