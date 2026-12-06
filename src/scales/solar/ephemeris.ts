// Positions of the bodies astronomy-engine does not cover, from the solar-ephemeris dataset (JPL Horizons;
// docs/DATA-FORMAT.md, cosmic-voyage/ephemeris@1). pipeline/datasets/solar-ephemeris/build.py audits the same
// arithmetic against Horizons, so a change here must be made there too.
//
// - heliocentric bodies: osculating elements (J2000 ecliptic) at evenly spaced nodes. Two-body motion is propagated
//   from the nodes on either side and the two positions are blended linearly; the drift of each cancels to first order.
//   Outside the tables' span, two-body motion from the first or last node.
// - moons: a mean orbit (fixed plane, linearly precessing node and pericentre, quadratic mean longitude), parent-centred
//   ICRF.
import { D2R, J2000 } from '../../engine/core/units';
import { kepler, orbitPoint } from './kepler';

export interface HelioTable {
  /** time of the first node (JD, TDB) and node spacing (days) */
  t0: number;
  step: number;
  count: number;
  /** index of the first float of the table in the node file */
  offset: number;
}

export interface MeanOrbit {
  parent: string;
  /** pole of the reference plane (ICRF unit vector); the plane's x axis is its ascending node on the ICRF equator */
  pole: number[];
  a: number;
  e: number;
  i: number;
  /** node and longitude of pericentre: [deg at J2000, deg per Julian century] */
  node: [number, number];
  peri: [number, number];
  /** mean longitude: [deg, deg / century, deg / century²] */
  lam: [number, number, number];
}

export interface EphemerisManifest {
  schema: string;
  range: [number, number];
  file: string;
  helio: Record<string, HelioTable>;
  moons: Record<string, MeanOrbit>;
}

/** floats per node: a (AU), e, i, node, peri, M (deg), n (deg / day) */
const NODE = 7;
const TAU = 2 * Math.PI;

/** a position given in the plane with pole z (x: its ascending node on the ICRF equator) -> ICRF */
export function fromPlane(z: number[], p: number[], out: number[]) {
  let x0 = -z[1];
  let x1 = z[0];
  const l = Math.hypot(x0, x1) || 1;
  x0 /= l;
  x1 /= l;
  // y = z × x (x has no z component)
  const y0 = -z[2] * x1;
  const y1 = z[2] * x0;
  const y2 = z[0] * x1 - z[1] * x0;
  out[0] = x0 * p[0] + y0 * p[1] + z[0] * p[2];
  out[1] = x1 * p[0] + y1 * p[1] + z[1] * p[2];
  out[2] = y2 * p[1] + z[2] * p[2];
}

/** two-body position for elements [a, e, i, node, peri, M (deg)] advanced by dt days at n deg / day */
function propagate(el: ArrayLike<number>, n: number, dt: number, out: number[]) {
  const M = (((el[5] + n * dt) * D2R) % TAU) + TAU;
  orbitPoint(el, kepler(M % TAU, el[1]), out);
}

export class Ephemeris {
  private a = [0, 0, 0];
  private b = [0, 0, 0];

  constructor(
    readonly manifest: EphemerisManifest,
    readonly nodes: Float32Array,
  ) {
    if (!manifest.schema.startsWith('cosmic-voyage/ephemeris@1')) throw new Error(`unknown schema ${manifest.schema}`);
  }

  private node(t: HelioTable, k: number): Float32Array {
    return this.nodes.subarray(t.offset + k * NODE, t.offset + (k + 1) * NODE);
  }

  /** heliocentric J2000 ecliptic position (AU) at tt (JD, TT ≈ TDB); false if the body is not in the dataset */
  helio(id: string, tt: number, out: number[]): boolean {
    const t = this.manifest.helio[id];
    if (!t) return false;
    const u = (tt - t.t0) / t.step;
    const last = t.count - 1;
    if (u <= 0 || u >= last) {
      const k = u <= 0 ? 0 : last;
      const el = this.node(t, k);
      propagate(el, el[6], tt - (t.t0 + k * t.step), out);
      return true;
    }
    const j = Math.floor(u);
    const w = u - j;
    const e0 = this.node(t, j);
    const e1 = this.node(t, j + 1);
    propagate(e0, e0[6], tt - (t.t0 + j * t.step), this.a);
    propagate(e1, e1[6], tt - (t.t0 + (j + 1) * t.step), this.b);
    for (let c = 0; c < 3; c++) out[c] = (1 - w) * this.a[c] + w * this.b[c];
    return true;
  }

  /** elements [a, e, i, node, peri] of the node nearest to tt (for drawing the orbit), or null */
  helioElements(id: string, tt: number): number[] | null {
    const t = this.manifest.helio[id];
    if (!t) return null;
    const k = Math.max(0, Math.min(t.count - 1, Math.round((tt - t.t0) / t.step)));
    return Array.from(this.node(t, k).subarray(0, 5));
  }

  /** mean elements [a, e, i, node, peri, M] at tt in the plane of the orbit's pole, or null */
  moonElements(id: string, tt: number): { el: number[]; pole: number[] } | null {
    const m = this.manifest.moons[id];
    if (!m) return null;
    const T = (tt - J2000) / 36525;
    const node = m.node[0] + m.node[1] * T;
    const peri = m.peri[0] + m.peri[1] * T;
    const lam = m.lam[0] + m.lam[1] * T + m.lam[2] * T * T;
    return { el: [m.a, m.e, m.i, node, peri - node, lam - peri], pole: m.pole };
  }

  /** position (AU) relative to the parent, ICRF axes, at tt; false if the moon is not in the dataset */
  moon(id: string, tt: number, out: number[]): boolean {
    const m = this.moonElements(id, tt);
    if (!m) return false;
    propagate(m.el, 0, 0, this.a);
    fromPlane(m.pole, this.a, out);
    return true;
  }
}

/** fetch the dataset (manifest and node file) */
export async function loadEphemeris(url: string): Promise<Ephemeris> {
  const m: EphemerisManifest = await (await fetch(`${url}manifest.json`)).json();
  const buf = await (await fetch(url + m.file)).arrayBuffer();
  return new Ephemeris(m, new Float32Array(buf));
}
