import { Color, type Texture } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type PartManifest, PointDataset, type PointsManifest } from '../../src/engine/data/pointCloud';

const part = (count: number, extra: Partial<PartManifest> = {}): PartManifest => ({
  weight: 1,
  count,
  lo: [0, 0, 0],
  hi: [1, 1, 1],
  // a small first chunk, then the rest
  files: [
    ['a.bin', Math.min(count, 50)],
    ['b.bin', Math.max(0, count - 50)],
  ],
  ...extra,
});

const manifest: PointsManifest = {
  schema: 'cosmic-voyage/points@2',
  id: 'test',
  record: { stride: 8, color: { min: 0, max: 1 }, mag: { at0: 0, at1: 1 } },
  layers: {
    full: { parts: [part(100)], meta: {} },
    one: { parts: [part(1000)], meta: {} },
    two: { parts: [part(1000)], meta: {} },
    alt: { parts: [part(400, { alt: 'sys' }), part(400, { alt: 'raw' })], meta: {} },
    mixed: { parts: [part(200, { role: 'bright' }), part(2000, { role: 'sample', weight: 67 })], meta: {} },
  },
  extras: {},
};

async function dataset(partFull?: (l: { full?: boolean }, p: PartManifest) => boolean) {
  const requested: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      if (url.endsWith('manifest.json')) return Promise.resolve({ ok: true, json: () => Promise.resolve(manifest) });
      requested.push(url);
      return new Promise(() => {}); // chunks never arrive: only the allocation is under test
    }),
  );
  const ds = new PointDataset({
    url: 'x/',
    flavour: 'stars',
    layers: [
      { id: 'full', size: 1, full: true },
      { id: 'one', size: 1 },
      { id: 'two', size: 1, share: 2 },
      { id: 'alt', size: 1, on: false },
      { id: 'mixed', size: 1, on: !!partFull },
    ],
    partFull,
    ramp: null as unknown as Texture,
    color: () => new Color(),
    mref: 0,
    hdr: true,
    onChange: () => {},
  });
  await ds.load();
  return { ds, requested };
}
const target = (ds: PointDataset, id: string) => ds.layers.get(id)!.parts.map((P) => P.target);

describe('PointDataset.allocate', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('draws small layers complete and splits the rest by share', async () => {
    const { ds } = await dataset();
    ds.budget = 1000;
    ds.allocate();
    expect(target(ds, 'full')).toEqual([100]);
    // 900 left: one gets f x 1000, two f x 2000 (its share), f = 0.3
    expect(target(ds, 'one')).toEqual([300]);
    expect(target(ds, 'two')).toEqual([600]);
  });

  it('keeps what a thinned layer leaves unused (frac saves work, it is not given away)', async () => {
    const { ds } = await dataset();
    ds.budget = 1000;
    ds.layers.get('two')!.frac = 0.5;
    ds.allocate();
    expect(target(ds, 'one')).toEqual([300]);
    expect(target(ds, 'two')).toEqual([300]);
  });

  it('draws only the active alternative of duplicated parts, and nothing of layers that are off', async () => {
    const { ds } = await dataset();
    ds.budget = 1e6;
    ds.allocate();
    expect(target(ds, 'alt')).toEqual([0, 0]);
    ds.layers.get('alt')!.on = true;
    ds.useSys = false;
    ds.allocate();
    expect(target(ds, 'alt')).toEqual([0, 400]);
  });

  it('requests only the chunks the budget reaches', async () => {
    const { ds, requested } = await dataset();
    ds.budget = 150; // full takes 100; one and two share 50: only their first chunks
    ds.allocate();
    expect(requested.filter((u) => u.endsWith('b.bin')).length).toBe(1); // full's second chunk
    expect(requested.filter((u) => u.endsWith('a.bin')).length).toBe(3);
  });

  it('draws parts of a role complete inside a budgeted layer, and thins each part by its own frac', async () => {
    const { ds } = await dataset((l, p) => !!l.full || p.role === 'bright');
    ds.budget = 1000;
    ds.allocate();
    const bright = target(ds, 'mixed')[0];
    expect(bright).toBe(200);
    // the rest (1000 - 100 full - 200 bright = 700) is shared by one, two and the sampled part
    const [P0, P1] = ds.layers.get('mixed')!.parts;
    expect(target(ds, 'one')[0] + target(ds, 'two')[0] + target(ds, 'mixed')[1]).toBeLessThanOrEqual(700);
    P0.frac = 0.5;
    P1.frac = 0.5;
    const before = target(ds, 'mixed')[1];
    ds.allocate();
    // the bright part halves exactly; the sampled one about halves (the budget freed by the bright part is shared out)
    expect(target(ds, 'mixed')[0]).toBe(100);
    expect(target(ds, 'mixed')[1]).toBeLessThan(0.6 * before);
  });
});
