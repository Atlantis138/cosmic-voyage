import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { AnchorTree } from '../../src/engine/core/anchors';
import { eclipticToFrame, galacticToHelio, radecToHelio } from '../../src/engine/core/frames';
import { Store } from '../../src/engine/core/store';
import { dateToJd, jdToDate } from '../../src/engine/core/time';
import { AU, J2000, KM, LY, SUN_POSITION } from '../../src/engine/core/units';

describe('units', () => {
  it('relate the astronomical unit, the kilometre and the light year to the parsec', () => {
    expect(1 / AU).toBeCloseTo(206_264.806, 3);
    expect(AU / KM).toBeCloseTo(149_597_870.7, 1);
    expect(1 / LY).toBeCloseTo(3.26156, 4);
  });
});

describe('frames', () => {
  const dir = (v: Vector3) => v.clone().normalize();
  it('puts Sgr A* at the origin (astropy Galactocentric: 8.122 kpc from the Sun)', () => {
    const p = radecToHelio(266.4051, -28.936175, 8122).add(new Vector3(...SUN_POSITION));
    expect(p.length()).toBeLessThan(0.01);
  });
  it('tilts the north Galactic pole by about asin(z_sun / R0) = 0.147° from +Y, towards the Galactic centre', () => {
    const p = dir(galacticToHelio(0, 90, 1));
    expect(Math.acos(p.y) / (Math.PI / 180)).toBeCloseTo(0.1467, 3);
    expect(p.x).toBeGreaterThan(0);
    const q = dir(radecToHelio(192.85948, 27.12825, 1));
    expect(q.dot(p)).toBeGreaterThan(1 - 1e-12);
  });
  it('agrees with astropy for a heliocentric position (Betelgeuse at 152.67 pc)', () => {
    // astropy 8: SkyCoord(ra=88.79293899, dec=7.407064, distance=152.67 pc).transform_to(Galactocentric())
    const p = radecToHelio(88.79293899, 7.407064, 152.67).add(new Vector3(...SUN_POSITION));
    const astropy = new Vector3(-8263.937141, -2.61069, 51.052474);
    expect(p.distanceTo(astropy)).toBeLessThan(0.01);
  });
  it('agrees on the ecliptic north pole (RA 18h, Dec 66.56°)', () => {
    const a = dir(eclipticToFrame(0, 0, 1));
    const b = dir(radecToHelio(270, 66.560709, 1));
    expect(a.dot(b)).toBeGreaterThan(1 - 1e-9);
  });
  it('is a rotation (lengths and right-handedness preserved)', () => {
    const x = eclipticToFrame(1, 0, 0);
    const y = eclipticToFrame(0, 1, 0);
    const z = eclipticToFrame(0, 0, 1);
    expect(x.length()).toBeCloseTo(1, 12);
    expect(new Vector3().crossVectors(x, y).dot(z)).toBeCloseTo(1, 12);
  });
});

describe('anchors', () => {
  const t = new AnchorTree();
  t.add('sun', 'gc', new Vector3(-8122, 20.8, 0), 1.5);
  t.add('earth', 'sun', new Vector3(AU, 0, 0), 0);
  t.add('moon', 'earth', new Vector3(384_400 * KM, 0, 0), 0);
  it('keeps local offsets exact, whatever the distance from the Galactic centre', () => {
    const v = t.relative(t.get('moon'), t.get('earth'));
    expect(v.x).toBe(384_400 * KM);
    // moon relative to sun: summed locally, so the Earth–Moon distance survives to well below a kilometre
    const m = t.relative(t.get('moon'), t.get('sun'));
    expect(Math.abs(m.x - AU - 384_400 * KM) / KM).toBeLessThan(1e-3);
  });
  it('is antisymmetric', () => {
    const a = t.relative(t.get('earth'), t.get('sun'));
    const b = t.relative(t.get('sun'), t.get('earth'));
    expect(a.clone().add(b).length()).toBe(0);
  });
  it('gives absolute positions', () => {
    expect(t.absolute(t.get('sun')).toArray()).toEqual([-8122, 20.8, 0]);
  });
});

describe('store', () => {
  it('notifies only on a change and keeps a stable snapshot otherwise', () => {
    const s = new Store({ a: 1, b: 'x' });
    let n = 0;
    s.subscribe(() => n++);
    const snap = s.getSnapshot();
    s.set({ a: 1 });
    expect(n).toBe(0);
    expect(s.getSnapshot()).toBe(snap);
    s.set({ a: 2 });
    expect(n).toBe(1);
    expect(s.get().a).toBe(2);
    expect(s.getSnapshot()).not.toBe(snap);
  });
});

describe('time', () => {
  it('converts dates to Julian dates', () => {
    expect(dateToJd(new Date(Date.UTC(2000, 0, 1, 12)))).toBe(J2000);
    expect(jdToDate(J2000).toISOString()).toBe('2000-01-01T12:00:00.000Z');
  });
});
