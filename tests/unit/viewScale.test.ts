import { describe, expect, it } from 'vitest';
import { viewScale } from '../../src/engine/render/engine';

describe('view scale', () => {
  it('is the distance to the centre of the view in and near the Milky Way', () => {
    expect(viewScale(1, 8000)).toBe(1);
    expect(viewScale(2e4, 5e4)).toBe(2e4);
  });
  it('does not drop to small scales far from the Milky Way (where only galaxies are drawn)', () => {
    // an orbit centre in empty space 10 Mpc out, the camera 1 kpc from it
    expect(viewScale(1e3, 1e7)).toBe(6e5);
    // a large view out there is left as it is
    expect(viewScale(3e7, 1e7)).toBe(3e7);
  });
  it('rises continuously with the distance from the Galaxy', () => {
    expect(viewScale(1, 5e4)).toBe(1);
    expect(viewScale(1, 2.5e5)).toBeCloseTo(2e5);
    expect(viewScale(1, 6.5e5)).toBe(6e5);
  });
});
