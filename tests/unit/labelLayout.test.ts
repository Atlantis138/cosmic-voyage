import { describe, expect, it } from 'vitest';
import {
  autoForm,
  bestPlace,
  type Glyph,
  glyphsAlong,
  inscriptionFit,
  noteBox,
  overlapShare,
  overlaps,
  pathRuns,
  readsFlipped,
  runLength,
  runParam,
} from '../../src/engine/labels/layout';

describe('label layout', () => {
  it('puts a note on either side of its marker, clear of it', () => {
    const r = noteBox(100, 100, 40, 14, 'r');
    const l = noteBox(100, 100, 40, 14, 'l');
    expect(r[0]).toBeGreaterThan(100);
    expect(l[2]).toBeLessThan(100);
    expect(overlaps(r, l)).toBe(false);
  });

  it('measures how much of the smaller box two boxes share', () => {
    expect(overlapShare([0, 0, 10, 10], [20, 20, 30, 30])).toBe(0);
    expect(overlapShare([0, 0, 10, 10], [5, 0, 15, 10])).toBeCloseTo(0.5);
    expect(overlapShare([0, 0, 100, 100], [10, 10, 20, 20])).toBe(1);
  });

  it('sizes an area inscription with its structure, between its sizes, fading when too small or too large', () => {
    // 3 characters, tracking 0.15, sizes 14..28, screen 800
    expect(inscriptionFit(5, 3, 0.15, 14, 28, 800)).toBeNull();
    const small = inscriptionFit(30, 3, 0.15, 14, 28, 800);
    const mid = inscriptionFit(60, 3, 0.15, 14, 28, 800);
    const big = inscriptionFit(300, 3, 0.15, 14, 28, 800);
    expect(small?.size).toBe(14);
    expect(mid?.size).toBeCloseTo((1.1 * 60) / (3 * 1.15));
    expect(big?.size).toBe(28);
    // a large structure's name is fainter than a mid-sized one's, never brighter than 0.9
    expect(mid?.alpha).toBeCloseTo(0.9);
    expect(big!.alpha).toBeLessThan(mid!.alpha);
    expect(big!.alpha).toBeGreaterThan(0.55);
    // filling the screen many times over: gone
    expect(inscriptionFit(2000, 3, 0.15, 14, 28, 800)).toBeNull();
  });

  it('switches an auto label between note and inscription with a band between', () => {
    expect(autoForm(20, 'ins')).toBe('note');
    expect(autoForm(80, 'note')).toBe('ins');
    expect(autoForm(50, 'note')).toBe('note');
    expect(autoForm(50, 'ins')).toBe('ins');
  });

  it('sets the characters of a name along a curve, upright, in reading order', () => {
    // a straight line from right to left across the screen
    const xs = [900, 700, 500, 300, 100];
    const ys = [400, 400, 400, 400, 400];
    const runs = pathRuns(xs, ys, [true, true, true, true, true], 5);
    expect(runs.length).toBe(1);
    const r = runs[0];
    const adv = [14, 14, 14, 14];
    const flip = readsFlipped(xs, ys, r, 400, 56, false);
    expect(flip).toBe(true);
    const g = glyphsAlong(xs, ys, r, 400, adv, flip, [] as Glyph[]);
    expect(g).not.toBeNull();
    // reads left to right: x increasing, each character upright (angle 0 modulo 2 pi)
    for (let k = 1; k < 4; k++) expect(g![k].x).toBeGreaterThan(g![k - 1].x);
    for (const c of g!) expect(Math.cos(c.a)).toBeCloseTo(1);
    // the reading direction changes only past a margin
    const steep = pathRuns([500, 499], [0, 800], [true, true], 2)[0];
    expect(readsFlipped([500, 499], [0, 800], steep, 400, 56, false)).toBe(false);
    expect(readsFlipped([500, 499], [0, 800], steep, 400, 56, true)).toBe(true);
    // no room at the very end of the run
    expect(glyphsAlong(xs, ys, r, 10, adv, flip, [])).toBeNull();
  });

  it('turns the characters along a bend', () => {
    // a right angle: along x, then down
    const xs = [0, 200, 200];
    const ys = [0, 0, 200];
    const r = pathRuns(xs, ys, [true, true, true], 3)[0];
    const g = glyphsAlong(xs, ys, r, 200, [20, 20, 20, 20, 20, 20], false, [])!;
    expect(g[0].a).toBeCloseTo(0);
    expect(g[5].a).toBeCloseTo(Math.PI / 2);
  });

  it('refuses a stretch folded back on itself (a ring seen edge-on)', () => {
    const xs = [0, 100, 0];
    const ys = [0, 1, 2];
    const r = pathRuns(xs, ys, [true, true, true], 3)[0];
    expect(glyphsAlong(xs, ys, r, 100, [30, 30, 30, 30], false, [])).toBeNull();
  });

  it('keeps a place on the path as a parameter, and finds a new one nearest the centre', () => {
    const xs = [0, 250, 500, 750, 1000];
    const ys = [300, 300, 300, 300, 300];
    const ok = [true, true, true, true, true];
    const runs = pathRuns(xs, ys, ok, 5);
    const u = bestPlace(xs, ys, runs, 100, 500, 300, [0, 0, 1000, 600]);
    expect(u).toBeCloseTo(2, 1);
    expect(runLength(runs[0], runParam(runs[0], 333))).toBeCloseTo(333);
    // a hidden stretch splits the runs; a parameter off the run is not on it
    const split = pathRuns(xs, ys, [true, true, false, true, true], 5);
    expect(split.length).toBe(2);
    expect(Number.isNaN(runLength(split[0], 3.5))).toBe(true);
    // the centre must be inside the given box
    expect(Number.isNaN(bestPlace(xs, ys, runs, 100, 500, 300, [2000, 0, 3000, 600]))).toBe(true);
  });
});
