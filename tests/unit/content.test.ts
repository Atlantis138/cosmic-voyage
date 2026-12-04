import { describe, expect, it } from 'vitest';
import { VIEWS as CV } from '../../src/content/strings/zh/cosmic';
import { VIEWS as GV } from '../../src/content/strings/zh/galaxy';
import { VIEWS as SV } from '../../src/content/strings/zh/solar';
import { GRAND_TOUR } from '../../src/content/tours/grand';
import { KM } from '../../src/engine/core/units';
import { fmtDist } from '../../src/scales/common';

describe('grand tour', () => {
  const known = new Set([...Object.keys(SV), ...Object.keys(GV), ...Object.keys(CV)]);
  it('only visits views that exist', () => {
    for (const st of GRAND_TOUR) expect(known, st.view).toContain(st.view);
  });
  it('has no repeated stop', () => {
    expect(new Set(GRAND_TOUR.map((s) => s.view)).size).toBe(GRAND_TOUR.length);
  });
});

describe('fmtDist', () => {
  it('chooses a readable unit', () => {
    expect(fmtDist(6371 * KM)).toBe('6371 千米');
    expect(fmtDist(384_400 * KM)).toBe('38 万千米');
    expect(fmtDist(1)).toBe('3.3 光年');
    expect(fmtDist(1e6)).toBe('326 万光年');
    expect(fmtDist(4.3e9)).toBe('140 亿光年');
  });
});
