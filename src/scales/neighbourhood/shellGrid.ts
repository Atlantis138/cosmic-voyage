// The vertex layout of a `cosmic-voyage/shell@1` surface (docs/DATA-FORMAT.md): a longitude/latitude grid around the
// Sun, `lat` rows from south to north of `lon` vertices each (longitude 0, step, 2 step, ...), closed by one vertex at
// each Galactic pole: vertex 0 is the south pole, the last one the north pole. The grid is laid out in heliocentric
// Galactic (l, b); vertex positions are stored in the common frame (D65), so a frame direction is turned back into
// Galactic before looking up its vertex.
import { frameToGalactic } from '../../engine/core/frames';

export interface ShellGrid {
  /** vertices per row (around in longitude) */
  lon: number;
  /** rows (in latitude, poles excluded) */
  lat: number;
  /** grid step (deg) */
  step: number;
}

export const shellCount = (g: ShellGrid) => g.lon * g.lat + 2;

/** triangle indices of the closed surface (longitude wraps around, so there is no seam) */
export function shellIndex(g: ShellGrid): Uint32Array {
  const { lon, lat } = g;
  const north = lon * lat + 1;
  const v = (row: number, col: number) => 1 + row * lon + (col % lon);
  const out = new Uint32Array(3 * (2 * lon + 2 * lon * (lat - 1)));
  let k = 0;
  const tri = (a: number, b: number, c: number) => {
    out[k++] = a;
    out[k++] = b;
    out[k++] = c;
  };
  for (let c = 0; c < lon; c++) tri(0, v(0, c + 1), v(0, c));
  for (let r = 0; r < lat - 1; r++)
    for (let c = 0; c < lon; c++) {
      tri(v(r, c), v(r, c + 1), v(r + 1, c));
      tri(v(r, c + 1), v(r + 1, c + 1), v(r + 1, c));
    }
  for (let c = 0; c < lon; c++) tri(north, v(lat - 1, c), v(lat - 1, c + 1));
  return out;
}

/** the vertex nearest to the common-frame direction (x, y, z) (need not be normalised) */
export function shellVertexAt(g: ShellGrid, x: number, y: number, z: number): number {
  const [gx, gy, gz] = frameToGalactic(x, y, z);
  const r = Math.hypot(gx, gy, gz) || 1;
  const b = (Math.asin(Math.max(-1, Math.min(1, gz / r))) * 180) / Math.PI;
  const row = Math.round((b + 90) / g.step) - 1;
  if (row < 0) return 0;
  if (row >= g.lat) return g.lon * g.lat + 1;
  let l = (Math.atan2(gy, gx) * 180) / Math.PI;
  if (l < 0) l += 360;
  return 1 + row * g.lon + (Math.round(l / g.step) % g.lon);
}
