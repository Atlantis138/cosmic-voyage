import { describe, expect, it } from 'vitest';
import { alongPath, areaSize, overlaps, pointBox, turnedBox } from '../../src/engine/labels/layout';

describe('label layout', () => {
  it('puts a point label on each side of its marker', () => {
    const r = pointBox(100, 100, 40, 14, 'r');
    const l = pointBox(100, 100, 40, 14, 'l');
    const t = pointBox(100, 100, 40, 14, 't');
    const b = pointBox(100, 100, 40, 14, 'b');
    expect(r[0]).toBeGreaterThan(100);
    expect(l[2]).toBeLessThan(100);
    expect(t[3]).toBeLessThan(100);
    expect(b[1]).toBeGreaterThan(100);
    for (const x of [r, l, t, b]) expect(x[0] <= 100 && x[2] >= 100 && x[1] <= 100 && x[3] >= 100).toBe(false);
    expect(overlaps(r, l)).toBe(false);
  });

  it('bounds a turned text', () => {
    const flat = turnedBox(0, 0, 100, 10, 0);
    const up = turnedBox(0, 0, 100, 10, Math.PI / 2);
    expect(flat[2] - flat[0]).toBeCloseTo(104);
    expect(up[3] - up[1]).toBeCloseTo(104);
  });

  it('sizes an area label with its structure, as a point when small, fading when it fills the screen', () => {
    expect(areaSize(10, 800, 13, 22)).toBeNull();
    const mid = areaSize(100, 800, 13, 22);
    expect(mid?.size).toBe(16);
    expect(mid?.fade).toBe(1);
    expect(areaSize(400, 800, 13, 22)?.size).toBe(22);
    expect(areaSize(2000, 800, 13, 22)?.fade).toBe(0);
  });

  it('places a text along the visible part of a path, upright, nearest the centre', () => {
    // a straight line from right to left across the screen: the text reads left to right (angle 0, not pi)
    const xs = [900, 700, 500, 300, 100];
    const ys = [400, 400, 400, 400, 400];
    const ps = alongPath(xs, ys, [true, true, true, true, true], 5, 120, 520, 300);
    const p = ps[0];
    expect(ps.length).toBeGreaterThan(1);
    // nearest the centre first
    for (let i = 1; i < ps.length; i++) expect(ps[i].d).toBeGreaterThanOrEqual(ps[i - 1].d);
    expect(Math.abs(p!.a)).toBeLessThan(1e-9);
    expect(p!.x).toBeGreaterThan(450);
    expect(p!.x).toBeLessThan(600);
    // only a short stretch visible: no room
    expect(alongPath(xs, ys, [true, true, false, false, false], 5, 300, 520, 300)).toEqual([]);
    // a diagonal stays within (-90, 90] degrees
    const d = alongPath([0, 100, 200], [200, 100, 0], [true, true, true], 3, 60, 100, 100)[0];
    expect(d.a).toBeCloseTo(-Math.PI / 4);
  });
});
