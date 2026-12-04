import { describe, expect, it } from 'vitest';
import { KM } from '../../src/engine/core/units';
import { fmtDist } from '../../src/scales/common';

describe('fmtDist', () => {
  it('chooses a readable unit', () => {
    expect(fmtDist(6371 * KM)).toBe('6371 千米');
    expect(fmtDist(384_400 * KM)).toBe('38 万千米');
    expect(fmtDist(1)).toBe('3.3 光年');
    expect(fmtDist(1e6)).toBe('326 万光年');
    expect(fmtDist(4.3e9)).toBe('140 亿光年');
  });
});
