import { describe, expect, it } from 'vitest';
import { fmtCount, fmtDist, fmtGyr } from '../../src/content/strings/zh/units';
import { KM } from '../../src/engine/core/units';

describe('fmtDist', () => {
  it('chooses a readable unit', () => {
    expect(fmtDist(6371 * KM)).toBe('6371 千米');
    expect(fmtDist(384_400 * KM)).toBe('38 万千米');
    expect(fmtDist(1)).toBe('3.3 光年');
    expect(fmtDist(1e6)).toBe('326 万光年');
    expect(fmtDist(4.3e9)).toBe('140 亿光年');
  });
});

describe('fmtCount and fmtGyr', () => {
  it('group by 万 and 亿', () => {
    expect(fmtCount(9999)).toBe('9999');
    expect(fmtCount(12345)).toBe('1.2 万');
    expect(fmtCount(1_870_000)).toBe('187 万');
    expect(fmtCount(1_870_000, 1e7)).toBe('187.0 万');
    expect(fmtGyr(0.05)).toBe('5000 万年');
    expect(fmtGyr(13.8)).toBe('138 亿年');
  });
});
