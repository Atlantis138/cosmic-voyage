// Pure layout helpers of the label layer (docs/ARCHITECTURE.md §4.8, D61): where a label's text goes on screen.
// Screen coordinates are CSS pixels, y down.

/** a box [x0, y0, x1, y1] */
export type Box = [number, number, number, number];

export const overlaps = (a: Box, b: Box) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

/** a box grown by m px on every side (m < 0 shrinks it) */
export const inflate = (b: Box, m: number): Box => [b[0] - m, b[1] - m, b[2] + m, b[3] + m];

/** the share of the smaller box that the two boxes have in common, 0..1 */
export function overlapShare(a: Box, b: Box): number {
  const w = Math.min(a[2], b[2]) - Math.max(a[0], b[0]);
  const h = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
  if (w <= 0 || h <= 0) return 0;
  const s = Math.min((a[2] - a[0]) * (a[3] - a[1]), (b[2] - b[0]) * (b[3] - b[1]));
  return s > 0 ? (w * h) / s : 0;
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// ---------------- notes: a marker and the name beside it ----------------

/** the side of its marker a note's text goes; chosen when it appears, then kept */
export type Side = 'r' | 'l';

/** gap between a note's marker and its text (px) */
export const GAP = 7;

/** the text box of a note at (x, y) with text w x h on the given side */
export function noteBox(x: number, y: number, w: number, h: number, side: Side): Box {
  return side === 'r'
    ? [x + GAP - 2, y - h / 2, x + GAP + w + 2, y + h / 2]
    : [x - GAP - w - 2, y - h / 2, x - GAP + 2, y + h / 2];
}

// ---------------- inscriptions: names written into the picture ----------------

/** the box of a text w x h centred at (x, y), plus a small pad */
export const centredBox = (x: number, y: number, w: number, h: number): Box => [
  x - w / 2 - 2,
  y - h / 2 - 2,
  x + w / 2 + 2,
  y + h / 2 + 2,
];

/**
 * Font size and opacity of an area inscription from the radius its structure takes on screen (rPx), for a name of n
 * characters set with `tracking` (em) between them. The name spans about 0.8 of the structure's diameter, between
 * `min` and `max` px: a structure too small to hold the name even at `min` fades it out (null once gone), one
 * outgrowing the screen (`screen`, its shorter side) fades it too. A large structure's name is set fainter (0.6) than
 * a small one's (0.9): large type is legible at lower contrast and should not dominate.
 */
export function inscriptionFit(
  rPx: number,
  n: number,
  tracking: number,
  min: number,
  max: number,
  screen: number,
): { size: number; alpha: number } | null {
  const fit = (1.6 * rPx) / (Math.max(1, n) * (1 + tracking));
  if (!(fit > 0.6 * min)) return null;
  const size = Math.min(max, Math.max(min, fit));
  const alpha =
    (0.9 - 0.3 * smooth(0.12 * screen, 0.5 * screen, rPx)) *
    smooth(0.6 * min, min, fit) *
    (1 - smooth(0.7 * screen, 1.4 * screen, rPx));
  return alpha > 0.01 ? { size, alpha } : null;
}

/**
 * How an 'auto' label is set from its structure's radius on screen: as a note while small, as an inscription once
 * large, with a band in between where it keeps what it is (no flipping back and forth at one size).
 */
export function autoForm(rPx: number, cur: 'note' | 'ins'): 'note' | 'ins' {
  if (rPx < 40) return 'note';
  if (rPx > 60) return 'ins';
  return cur;
}

// ---------------- line inscriptions: a name along a curve ----------------

/** a run of consecutive usable points [i0, i1) of a projected path, with the screen length up to each */
export interface Run {
  i0: number;
  i1: number;
  /** s[k]: screen length from point i0 to point i0 + k */
  s: number[];
}

/** the runs of usable points of a projected path (xs, ys; ok[i] whether point i is usable) */
export function pathRuns(xs: ArrayLike<number>, ys: ArrayLike<number>, ok: ArrayLike<boolean>, n: number): Run[] {
  const runs: Run[] = [];
  let i = 0;
  while (i < n) {
    if (!ok[i]) {
      i++;
      continue;
    }
    let j = i + 1;
    while (j < n && ok[j]) j++;
    const s = [0];
    for (let k = i + 1; k < j; k++) s.push(s[s.length - 1] + Math.hypot(xs[k] - xs[k - 1], ys[k] - ys[k - 1]));
    if (j - i > 1) runs.push({ i0: i, i1: j, s });
    i = j;
  }
  return runs;
}

/** the screen point at length d along a run */
export function runPoint(xs: ArrayLike<number>, ys: ArrayLike<number>, r: Run, d: number): [number, number] {
  const s = r.s;
  let k = 1;
  while (k < s.length - 1 && s[k] < d) k++;
  const f = (d - s[k - 1]) / (s[k] - s[k - 1] || 1);
  const a = r.i0 + k - 1;
  return [xs[a] + f * (xs[a + 1] - xs[a]), ys[a] + f * (ys[a + 1] - ys[a])];
}

/** the length along a run at path parameter u (a fractional point index), or NaN when u is not on the run */
export function runLength(r: Run, u: number): number {
  if (!(u >= r.i0 && u <= r.i1 - 1)) return Number.NaN;
  const k = Math.min(r.s.length - 2, Math.floor(u - r.i0));
  return r.s[k] + (u - r.i0 - k) * (r.s[k + 1] - r.s[k]);
}

/** the path parameter at length d along a run */
export function runParam(r: Run, d: number): number {
  const s = r.s;
  let k = 1;
  while (k < s.length - 1 && s[k] < d) k++;
  return r.i0 + k - 1 + Math.min(1, Math.max(0, (d - s[k - 1]) / (s[k] - s[k - 1] || 1)));
}

export interface Glyph {
  x: number;
  y: number;
  /** rotation (rad) */
  a: number;
}

/**
 * The characters of a name set along a run, centred at length d: each character at its own place on the curve, turned
 * to the curve there, the whole name upright. `adv[k]` is character k's advance (px). `flip` reverses the reading
 * direction (the run goes right to left on screen). Null when the name does not fit on the run there, or the run
 * folds too tightly under it (seen edge-on) to read.
 */
export function glyphsAlong(
  xs: ArrayLike<number>,
  ys: ArrayLike<number>,
  r: Run,
  d: number,
  adv: number[],
  flip: boolean,
  out: Glyph[],
): Glyph[] | null {
  const total = adv.reduce((a, b) => a + b, 0);
  const len = r.s[r.s.length - 1];
  const d0 = d - total / 2;
  if (d0 < 0 || d0 + total > len) return null;
  // folded: the ends of the name much closer than its length
  const [ax, ay] = runPoint(xs, ys, r, d0);
  const [bx, by] = runPoint(xs, ys, r, d0 + total);
  if (Math.hypot(bx - ax, by - ay) < 0.7 * total) return null;
  out.length = adv.length;
  let c = 0;
  for (let k = 0; k < adv.length; k++) {
    // character k in reading order sits at this length along the run
    const at = flip ? d0 + total - c - adv[k] / 2 : d0 + c + adv[k] / 2;
    c += adv[k];
    const h = Math.max(adv[k], 6) / 2;
    const [x, y] = runPoint(xs, ys, r, at);
    const [x0, y0] = runPoint(xs, ys, r, Math.max(0, at - h));
    const [x1, y1] = runPoint(xs, ys, r, Math.min(len, at + h));
    const a = Math.atan2(y1 - y0, x1 - x0) + (flip ? Math.PI : 0);
    const g = out[k] ?? { x: 0, y: 0, a: 0 };
    g.x = x;
    g.y = y;
    g.a = a;
    out[k] = g;
  }
  return out;
}

/**
 * Whether a name along a run at length d should read in the run's reverse direction: when the chord under the name
 * points leftwards. `cur` is how it reads now; it changes only past a margin, so a name on a nearly vertical stretch
 * does not keep turning over.
 */
export function readsFlipped(
  xs: ArrayLike<number>,
  ys: ArrayLike<number>,
  r: Run,
  d: number,
  total: number,
  cur: boolean,
): boolean {
  const [ax, ay] = runPoint(xs, ys, r, Math.max(0, d - total / 2));
  const [bx, by] = runPoint(xs, ys, r, Math.min(r.s[r.s.length - 1], d + total / 2));
  const c = (bx - ax) / (Math.hypot(bx - ax, by - ay) || 1);
  if (cur) return c < 0.25;
  return c < -0.25;
}

/**
 * Where a name of length `total` can be set along the runs, nearest (cx, cy) first: returns the path parameter of its
 * centre, or NaN when no run holds it with its centre inside the box `view`. A place whose text would cover one of
 * the `avoid` boxes (other labels) counts as much farther away: the name is set there only when nothing better is free.
 */
export function bestPlace(
  xs: ArrayLike<number>,
  ys: ArrayLike<number>,
  runs: Run[],
  total: number,
  cx: number,
  cy: number,
  view: Box,
  avoid: Box[] = [],
): number {
  let best = Number.NaN;
  let bd = Infinity;
  for (const r of runs) {
    const len = r.s[r.s.length - 1];
    if (len < total + 12) continue;
    const steps = 16;
    for (let q = 0; q <= steps; q++) {
      const d = total / 2 + 6 + ((len - total - 12) * q) / steps;
      const [x, y] = runPoint(xs, ys, r, d);
      if (x < view[0] || x > view[2] || y < view[1] || y > view[3]) continue;
      const [ax, ay] = runPoint(xs, ys, r, d - total / 2);
      const [bx, by] = runPoint(xs, ys, r, d + total / 2);
      if (Math.hypot(bx - ax, by - ay) < 0.8 * total) continue;
      let dd = Math.hypot(x - cx, y - cy);
      const pad = 8;
      const b: Box = [Math.min(ax, bx) - pad, Math.min(ay, by) - pad, Math.max(ax, bx) + pad, Math.max(ay, by) + pad];
      for (const q of avoid) if (overlaps(b, q)) dd += 400;
      if (dd < bd) {
        bd = dd;
        best = runParam(r, d);
      }
    }
  }
  return best;
}
