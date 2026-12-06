import { describe, expect, it } from 'vitest';
import { BODIES } from '../../src/scales/solar/bodies';
import { Ephemeris, type EphemerisManifest, fromPlane, type MeanOrbit } from '../../src/scales/solar/ephemeris';
import { kepler, orbitPoint } from '../../src/scales/solar/kepler';

const D2R = Math.PI / 180;
const angleDeg = (p: number[], q: number[]) =>
  Math.acos(Math.min(1, (p[0] * q[0] + p[1] * q[1] + p[2] * q[2]) / (Math.hypot(...p) * Math.hypot(...q)))) / D2R;

/** two-body position for elements [a e i node peri M] advanced by dt days at n deg / day */
function twoBody(el: number[], n: number, dt: number): number[] {
  const M = ((((el[5] + n * dt) * D2R) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  const p = [0, 0, 0];
  orbitPoint(el, kepler(M, el[1]), p);
  return p;
}

const manifest = (helio: EphemerisManifest['helio'], moons: Record<string, MeanOrbit> = {}): EphemerisManifest => ({
  schema: 'cosmic-voyage/ephemeris@1',
  range: [2415020.5, 2488069.5],
  file: 'nodes.bin',
  helio,
  moons,
});

// Reference positions from JPL Horizons (heliocentric geometric positions, J2000 ecliptic, AU, at a TDB time)
const HZ_2025_12_06 = 2461015.5;
const HORIZONS: Record<string, number[]> = {
  vesta: [0.8152977366739034, -2.026278824284298, -0.03911973907138412],
  ceres: [2.66381630245291, 1.06088748941449, -0.457159472819965],
  eris: [85.22652288768688, 39.44120390264643, -17.52407291935796],
  sedna: [39.46287934434709, 71.054219821, -17.05678097735364],
  halley: [-19.5134224948145, 27.42381472336701, -9.890304109758315],
};

describe('solar ephemeris (JPL Horizons tables)', () => {
  it('reproduces two-body motion exactly when the nodes lie on one ellipse, inside and outside the tables', () => {
    const el = [2.7, 0.2, 12, 80, 70, 10];
    const n = 0.2;
    const step = 40;
    const t0 = 2451545;
    const count = 30;
    const nodes = new Float32Array(count * 7);
    for (let k = 0; k < count; k++) nodes.set([...el.slice(0, 5), el[5] + n * k * step, n], k * 7);
    const eph = new Ephemeris(manifest({ x: { t0, step, count, offset: 0 } }), nodes);
    const p = [0, 0, 0];
    for (const t of [t0 - 500, t0, t0 + 13.7, t0 + 555.5, t0 + (count - 1) * step, t0 + 2000]) {
      expect(eph.helio('x', t, p)).toBe(true);
      const q = twoBody(el, n, t - t0);
      for (let c = 0; c < 3; c++) expect(p[c]).toBeCloseTo(q[c], 4);
    }
    expect(eph.helio('nobody', t0, p)).toBe(false);
  });

  it('puts Vesta and Sedna within 2 arcsec of Horizons between two real nodes', () => {
    // two consecutive nodes of each body from the published dataset (a e i node peri M n)
    const tables: Record<string, [number, number, number[]]> = {
      vesta: [
        2460980.5,
        40,
        [
          2.3615357875823975, 0.09016194939613342, 7.144060134887695, 103.70230102539062, 151.5418701171875, 21.37417221069336,
          0.271589070558548, 2.3615458011627197, 0.0901736244559288, 7.144057273864746, 103.7022933959961, 151.53277587890625,
          32.24482345581055, 0.2715873122215271,
        ],
      ],
      sedna: [
        2460780.5,
        320,
        [
          552.156494140625, 0.8618772029876709, 11.926826477050781, 144.43789672851562, 310.9319152832031, 358.6047058105469,
          7.596451905556023e-5, 547.1473388671875, 0.8607252240180969, 11.925579071044922, 144.49337768554688, 311.0513610839844,
          358.6036071777344, 7.701008871663362e-5,
        ],
      ],
    };
    for (const [id, [t0, step, f]] of Object.entries(tables)) {
      const eph = new Ephemeris(manifest({ [id]: { t0, step, count: 2, offset: 0 } }), new Float32Array(f));
      const p = [0, 0, 0];
      eph.helio(id, HZ_2025_12_06, p);
      expect(angleDeg(p, HORIZONS[id]) * 3600).toBeLessThan(2);
    }
  });

  it('puts Phobos and Triton on their Horizons positions with the fitted mean orbits', () => {
    const phobos: MeanOrbit = {
      parent: 'mars',
      pole: [0.4460162991894113, -0.4062620734405152, 0.797508989630333],
      a: 6.269169091887894e-5,
      e: 0.015119074786043518,
      i: 1.075662476988108,
      node: [-16030.835575887008, -15917.204379469944],
      peri: [15865.62684997155, 15895.071812560065],
      lam: [41230295.189670935, 41231054.71947263, 12.596892159661005],
    };
    const triton: MeanOrbit = {
      parent: 'neptune',
      pole: [-0.35699293635264345, 0.6332864141669697, -0.686661751538455],
      a: 0.00237146671115544,
      e: 0.0001273538585743968,
      i: 23.07795579773127,
      node: [-177.7371709610931, -52.58387292992803],
      peri: [79.28488715779132, 40.73261476334271],
      lam: [2237460.755370271, 2237421.451161144, 0.0031317007562530587],
    };
    const eph = new Ephemeris(manifest({}, { phobos, triton }), new Float32Array(0));
    const p = [0, 0, 0];
    // Horizons, parent-centred ICRF (AU)
    eph.moon('phobos', 2461011.078333333, p);
    expect(angleDeg(p, [-1.752980284536035e-5, 4.877276491437881e-5, 3.599979825691516e-5])).toBeLessThan(0.15);
    eph.moon('triton', 2415021.87, p);
    expect(angleDeg(p, [1.73326825388562e-3, 9.490354577655903e-4, 1.311236022725827e-3])).toBeLessThan(0.01);
    expect(eph.moon('io', 2451545, p)).toBe(false);
  });

  it('turns a plane into ICRF with its node on the equator', () => {
    const z = [0.3, -0.2, Math.sqrt(1 - 0.13)];
    const x = [0, 0, 0];
    const y = [0, 0, 0];
    const w = [0, 0, 0];
    fromPlane(z, [1, 0, 0], x);
    fromPlane(z, [0, 1, 0], y);
    fromPlane(z, [0, 0, 1], w);
    expect(x[2]).toBeCloseTo(0, 12);
    for (const v of [x, y, w]) expect(Math.hypot(...v)).toBeCloseTo(1, 12);
    expect(x[0] * y[0] + x[1] * y[1] + x[2] * y[2]).toBeCloseTo(0, 12);
    for (let c = 0; c < 3; c++) expect(w[c]).toBeCloseTo(z[c], 12);
  });

  it('keeps the fallback elements (used until the dataset loads) close to Horizons near their epoch', () => {
    for (const [id, ref] of Object.entries(HORIZONS)) {
      const d = BODIES.find((b) => b.id === id)!;
      const p = twoBody(d.el!, 360 / d.periodDays!, HZ_2025_12_06 - d.epoch!);
      expect(angleDeg(p, ref)).toBeLessThan(0.1);
    }
  });
});
