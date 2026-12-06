// Two-body Kepler motion: the ephemeris interpolation (scales/solar/ephemeris.ts) and the fallback elements of
// scales/solar/bodies.ts.
import { D2R } from '../../engine/core/units';

/** eccentric anomaly E for mean anomaly M (rad) and eccentricity e < 1 (Newton's method) */
export function kepler(M: number, e: number): number {
  let E = e < 0.8 ? M : Math.PI;
  for (let k = 0; k < 30; k++) {
    const d = (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
    E -= d;
    if (Math.abs(d) < 1e-12) break;
  }
  return E;
}

/** position in the orbital frame -> reference frame (x, y, z), for elements a e i node peri at eccentric anomaly E */
export function orbitPoint(el: ArrayLike<number>, E: number, out: number[]) {
  const a = el[0];
  const e = el[1];
  const i = el[2];
  const node = el[3];
  const peri = el[4];
  const qx = a * (Math.cos(E) - e);
  const qy = a * Math.sqrt(1 - e * e) * Math.sin(E);
  const cw = Math.cos(peri * D2R);
  const sw = Math.sin(peri * D2R);
  const cn = Math.cos(node * D2R);
  const sn = Math.sin(node * D2R);
  const ci = Math.cos(i * D2R);
  const si = Math.sin(i * D2R);
  const x1 = cw * qx - sw * qy;
  const y1 = sw * qx + cw * qy;
  out[0] = cn * x1 - sn * ci * y1;
  out[1] = sn * x1 + cn * ci * y1;
  out[2] = si * y1;
}
