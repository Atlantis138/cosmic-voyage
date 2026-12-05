// The names the labels show: each named once, without "sketch" or "conjectured" in the name itself (that is told by
// the inscription's style, the layer switch and the legend, D58), and the fame table naming only known labels.
import { describe, expect, it } from 'vitest';
import { CONSTELLATIONS } from '../../src/content/strings/zh/constellations';
import { CMB_NAME, MW_NAME, ZOA_NAME } from '../../src/content/strings/zh/cosmic';
import { FAME } from '../../src/content/strings/zh/fame';
import { ARM_NAMES, DWARF_NAMES, GC_NAMES, PLACE_NAMES } from '../../src/content/strings/zh/galaxy';
import { CRADLES, GROUPS, NEAR_STARS, STRUCT_NAMES } from '../../src/content/strings/zh/neighbourhood';
import { BODY_NAMES } from '../../src/content/strings/zh/solar';

const { sun: _sun, ...places } = PLACE_NAMES;
const tables: Record<string, string[]> = {
  bodies: Object.values(BODY_NAMES),
  structures: Object.values(STRUCT_NAMES),
  cradles: CRADLES.map((c) => c[0]),
  groups: GROUPS.map((c) => c[0]),
  near: NEAR_STARS.map((c) => c[0]),
  constellations: Object.values(CONSTELLATIONS),
  places: Object.values(places),
  gc: Object.values(GC_NAMES),
  dwarfs: Object.values(DWARF_NAMES),
  arms: ARM_NAMES,
  cosmic: [MW_NAME, CMB_NAME, ZOA_NAME],
};

describe('label names', () => {
  it('names each thing once across the name tables', () => {
    const seen = new Map<string, string>();
    for (const [t, names] of Object.entries(tables))
      for (const n of names) {
        expect(seen.get(n), `${n} in ${t} and ${seen.get(n)}`).toBeUndefined();
        seen.set(n, t);
      }
  });

  it('keeps "sketch" and "conjectured" out of the names', () => {
    for (const names of Object.values(tables)) for (const n of names) expect(n).not.toMatch(/示意|推测/);
  });

  it('rates fame from 0 to 5', () => {
    for (const v of Object.values(FAME)) expect(v >= 0 && v <= 5 && Number.isInteger(v)).toBe(true);
    const all = new Set(Object.values(tables).flat());
    // the names from the content tables are spelled as there (the rest come from the datasets)
    for (const k of ['太阳', '本地泡', '奥尔特云', '比邻星', '毕星团', '猎户座', '银河系', '大麦哲伦云'])
      expect(all.has(k), k).toBe(true);
  });
});
