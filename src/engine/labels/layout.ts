// Pure layout helpers of the label layer (docs/ARCHITECTURE.md §4.8): where a label's text goes on screen, given its
// shape. Screen coordinates are CSS pixels, y down.

/** a box [x0, y0, x1, y1] */
export type Box = [number, number, number, number];

export const overlaps = (a: Box, b: Box) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

/** the side of its marker a point label's text goes, in the order they are tried */
export const SIDES = ['r', 'l', 't', 'b'] as const;
export type Side = (typeof SIDES)[number];

/** gap between a point's marker and its text (px) */
export const GAP = 7;

/** the text box of a point label at (x, y) with text w x h on the given side */
export function pointBox(x: number, y: number, w: number, h: number, side: Side): Box {
  switch (side) {
    case 'r':
      return [x + GAP - 2, y - h / 2, x + GAP + w + 2, y + h / 2];
    case 'l':
      return [x - GAP - w - 2, y - h / 2, x - GAP + 2, y + h / 2];
    case 't':
      return [x - w / 2 - 2, y - GAP - h, x + w / 2 + 2, y - GAP + 2];
    default:
      return [x - w / 2 - 2, y + GAP - 2, x + w / 2 + 2, y + GAP + h];
  }
}

/** the box of a text w x h centred at (x, y) and turned by `a` (rad): the axis-aligned box around it */
export function turnedBox(x: number, y: number, w: number, h: number, a: number): Box {
  const c = Math.abs(Math.cos(a));
  const s = Math.abs(Math.sin(a));
  const hw = (w * c + h * s) / 2 + 2;
  const hh = (w * s + h * c) / 2 + 2;
  return [x - hw, y - hh, x + hw, y + hh];
}

/**
 * Font size and fade of an area label from the radius its structure takes on screen (px): the text grows with the
 * structure between `min` and `max` px; below `small` px the structure is a point on screen (returns null: draw it as
 * a point label); as the structure outgrows the screen (`big` px, e.g. the camera inside it) the label fades out.
 */
export function areaSize(rPx: number, screen: number, min: number, max: number): { size: number; fade: number } | null {
  const small = 2.2 * min;
  if (!(rPx >= small)) return null;
  const size = Math.min(max, Math.max(min, rPx * 0.16));
  const big = 0.75 * screen;
  const fade = Math.max(0, Math.min(1, (1.6 * big - rPx) / (0.6 * big)));
  return { size, fade };
}

export interface PathPlace {
  x: number;
  y: number;
  /** angle of the text (rad), within (-pi/2, pi/2]: upright */
  a: number;
  /** distance from (cx, cy) */
  d: number;
}

/**
 * Where a text of width w can go along a path on screen: `xs`, `ys` are the projected points, `ok[i]` whether point i
 * is in front of the camera and on (or near) the screen. Places along the stretches of visible points long enough for
 * the text, nearest to (cx, cy) first (the label layer takes the first one free); the text is turned to the chord over
 * its own length, kept upright.
 */
export function alongPath(
  xs: ArrayLike<number>,
  ys: ArrayLike<number>,
  ok: ArrayLike<boolean>,
  n: number,
  w: number,
  cx: number,
  cy: number,
): PathPlace[] {
  const out: PathPlace[] = [];
  const pad = 6;
  const s: number[] = [];
  let i = 0;
  while (i < n) {
    if (!ok[i]) {
      i++;
      continue;
    }
    // a run of visible points [i, j)
    let j = i + 1;
    while (j < n && ok[j]) j++;
    s.length = 0;
    s.push(0);
    for (let k = i + 1; k < j; k++) s.push(s[s.length - 1] + Math.hypot(xs[k] - xs[k - 1], ys[k] - ys[k - 1]));
    const len = s[s.length - 1];
    if (len >= w + 2 * pad) {
      const at = (d: number): [number, number] => {
        let k = 1;
        while (k < s.length - 1 && s[k] < d) k++;
        const f = (d - s[k - 1]) / (s[k] - s[k - 1] || 1);
        return [xs[i + k - 1] + f * (xs[i + k] - xs[i + k - 1]), ys[i + k - 1] + f * (ys[i + k] - ys[i + k - 1])];
      };
      const steps = 12;
      for (let q = 0; q <= steps; q++) {
        const d = w / 2 + pad + ((len - w - 2 * pad) * q) / steps;
        const [x, y] = at(d);
        const [x0, y0] = at(d - w / 2);
        const [x1, y1] = at(d + w / 2);
        let a = Math.atan2(y1 - y0, x1 - x0);
        if (a > Math.PI / 2) a -= Math.PI;
        else if (a < -Math.PI / 2) a += Math.PI;
        out.push({ x, y, a, d: Math.hypot(x - cx, y - cy) });
      }
    }
    i = j;
  }
  return out.sort((p, q) => p.d - q.d);
}
