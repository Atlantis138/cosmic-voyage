// Bodies of the solar system drawn as spheres. Values from the old Solar-System-Explorer catalogue
// (public/data/solar_system.txt, sources listed in its system-sources.json), radii from IAU/NASA fact sheets.
// Positions: planets, Pluto, the Moon and the Galilean moons from astronomy-engine (VSOP87 / analytic theories);
// other bodies by two-body Kepler motion from the osculating elements below (a in AU, angles in degrees).
import { BODY_NAMES } from '../../content/strings/zh/solar';

export type BodyKind = 'star' | 'planet' | 'moon' | 'dwarf' | 'small';

export interface BodyDef {
  id: string;
  name: string;
  kind: BodyKind;
  parent?: string;
  /** mean radius (km) */
  r: number;
  /** flattening (polar radius = r * (1 - f)) */
  f?: number;
  color: string;
  tex?: string;
  /** astronomy-engine body name for positions and rotation */
  ae?: string;
  /** Kepler elements: a, e, i, node, peri, M at epoch (J2000 ecliptic for heliocentric bodies; parent equator for moons) */
  el?: [number, number, number, number, number, number];
  epoch?: number;
  periodDays?: number;
  /** mass / solar mass (for the periods of moons) */
  mass?: number;
  ring?: { inner: number; outer: number; tex?: string; color: string; opacity: number };
}

const RE = 6371;

export const BODIES: BodyDef[] = [
  { id: 'sun', name: BODY_NAMES.sun, kind: 'star', r: 695700, color: '#FDB813', tex: '2k_sun.jpg', ae: 'Sun', mass: 1 },
  {
    id: 'mercury',
    name: BODY_NAMES.mercury,
    kind: 'planet',
    r: 2439.7,
    color: '#A5A5A5',
    tex: '2k_mercury.jpg',
    ae: 'Mercury',
    mass: 1.66e-7,
  },
  {
    id: 'venus',
    name: BODY_NAMES.venus,
    kind: 'planet',
    r: 6051.8,
    color: '#E3BB76',
    tex: '2k_venus_atmosphere.jpg',
    ae: 'Venus',
    mass: 2.448e-6,
  },
  {
    id: 'earth',
    name: BODY_NAMES.earth,
    kind: 'planet',
    r: 6371.0,
    f: 0.00335,
    color: '#22A6B3',
    tex: '2k_earth_daymap.jpg',
    ae: 'Earth',
    mass: 3.003e-6,
  },
  {
    id: 'mars',
    name: BODY_NAMES.mars,
    kind: 'planet',
    r: 3389.5,
    f: 0.00589,
    color: '#EB4D4B',
    tex: '2k_mars.jpg',
    ae: 'Mars',
    mass: 3.227e-7,
  },
  {
    id: 'jupiter',
    name: BODY_NAMES.jupiter,
    kind: 'planet',
    r: 69911,
    f: 0.06487,
    color: '#F9CA24',
    tex: '2k_jupiter.jpg',
    ae: 'Jupiter',
    mass: 9.5479e-4,
    ring: { inner: 0.000819, outer: 0.000862, color: '#C0A080', opacity: 0.08 },
  },
  {
    id: 'saturn',
    name: BODY_NAMES.saturn,
    kind: 'planet',
    r: 58232,
    f: 0.09796,
    color: '#F0932B',
    tex: '2k_saturn.jpg',
    ae: 'Saturn',
    mass: 2.8589e-4,
    ring: { inner: 0.000498, outer: 0.000914, tex: '2k_saturn_ring_alpha.png', color: '#CDBA96', opacity: 0.9 },
  },
  {
    id: 'uranus',
    name: BODY_NAMES.uranus,
    kind: 'planet',
    r: 25362,
    f: 0.02293,
    color: '#7ED6DF',
    tex: '2k_uranus.jpg',
    ae: 'Uranus',
    mass: 4.366e-5,
    ring: { inner: 0.000254, outer: 0.000342, color: '#555555', opacity: 0.25 },
  },
  {
    id: 'neptune',
    name: BODY_NAMES.neptune,
    kind: 'planet',
    r: 24622,
    f: 0.01708,
    color: '#4834D4',
    tex: '2k_neptune.jpg',
    ae: 'Neptune',
    mass: 5.151e-5,
    ring: { inner: 0.000274, outer: 0.000421, color: '#6666FF', opacity: 0.08 },
  },
  { id: 'pluto', name: BODY_NAMES.pluto, kind: 'dwarf', r: 1188.3, color: '#e3d1ac', ae: 'Pluto', mass: 6.5526e-9 },
  {
    id: 'moon',
    name: BODY_NAMES.moon,
    kind: 'moon',
    parent: 'earth',
    r: 1737.4,
    color: '#cccccc',
    tex: '2k_moon.jpg',
    ae: 'Moon',
  },
  { id: 'io', name: BODY_NAMES.io, kind: 'moon', parent: 'jupiter', r: 1821.6, color: '#F8E559', ae: 'io' },
  { id: 'europa', name: BODY_NAMES.europa, kind: 'moon', parent: 'jupiter', r: 1560.8, color: '#C9C2BD', ae: 'europa' },
  { id: 'ganymede', name: BODY_NAMES.ganymede, kind: 'moon', parent: 'jupiter', r: 2634.1, color: '#A09588', ae: 'ganymede' },
  { id: 'callisto', name: BODY_NAMES.callisto, kind: 'moon', parent: 'jupiter', r: 2410.3, color: '#6D6053', ae: 'callisto' },
  {
    id: 'phobos',
    name: BODY_NAMES.phobos,
    kind: 'moon',
    parent: 'mars',
    r: 11.1,
    color: '#B0A090',
    el: [0.0000626, 0.0151, 1.075, 164.93, 150.25, 105.88],
  },
  {
    id: 'deimos',
    name: BODY_NAMES.deimos,
    kind: 'moon',
    parent: 'mars',
    r: 6.2,
    color: '#C0B0A0',
    el: [0.0001568, 0.0002, 1.793, 356.29, 260.73, 286.6],
  },
  {
    id: 'titan',
    name: BODY_NAMES.titan,
    kind: 'moon',
    parent: 'saturn',
    r: 2574.7,
    color: '#D4AF37',
    el: [0.008168, 0.0288, 0.348, 168.98, 175.48, 201.09],
  },
  {
    id: 'enceladus',
    name: BODY_NAMES.enceladus,
    kind: 'moon',
    parent: 'saturn',
    r: 252.1,
    color: '#FFFFFF',
    el: [0.001591, 0.0047, 0.019, 93.06, 203.22, 322.33],
  },
  {
    id: 'titania',
    name: BODY_NAMES.titania,
    kind: 'moon',
    parent: 'uranus',
    r: 788.4,
    color: '#E0D0C0',
    el: [0.002916, 0.0011, 0.34, 99.77, 284.4, 23.78],
  },
  {
    id: 'oberon',
    name: BODY_NAMES.oberon,
    kind: 'moon',
    parent: 'uranus',
    r: 761.4,
    color: '#A09080',
    el: [0.0039, 0.0014, 0.058, 279.7, 104.4, 276.32],
  },
  {
    id: 'triton',
    name: BODY_NAMES.triton,
    kind: 'moon',
    parent: 'neptune',
    r: 1353.4,
    color: '#B0C0D0',
    el: [0.002372, 0.0, 156.865, 172.43, 349.2, 276.37],
  },
  {
    id: 'charon',
    name: BODY_NAMES.charon,
    kind: 'moon',
    parent: 'pluto',
    r: 606,
    color: '#b8b4ac',
    el: [0.000130991169, 0, 112.81555403, 227.3508549, 0, 319.80890649],
    periodDays: 6.3872273,
  },
  {
    id: 'ceres',
    name: BODY_NAMES.ceres,
    kind: 'dwarf',
    r: 469.7,
    color: '#B0A090',
    el: [2.769, 0.076, 10.59, 80.33, 73.51, 6.77],
  },
  {
    id: 'vesta',
    name: BODY_NAMES.vesta,
    kind: 'small',
    r: 262.7,
    color: '#E0D0A0',
    el: [2.361, 0.088, 7.14, 103.85, 151.2, 96.16],
  },
  {
    id: 'pallas',
    name: BODY_NAMES.pallas,
    kind: 'small',
    r: 256,
    color: '#b6b3aa',
    el: [2.7699258, 0.230643, 34.92833, 172.88859, 310.9334, 211.52977],
    epoch: 2461000.5,
    periodDays: 1683.83925453069,
  },
  {
    id: 'haumea',
    name: BODY_NAMES.haumea,
    kind: 'dwarf',
    r: 0.13 * RE,
    color: '#E6E6E6',
    el: [43.005, 0.195, 28.21, 121.87, 240.99, 191.2],
  },
  {
    id: 'makemake',
    name: BODY_NAMES.makemake,
    kind: 'dwarf',
    r: 715,
    color: '#DD9988',
    el: [45.715, 0.155, 29.0, 79.4, 298.41, 140.05],
  },
  {
    id: 'eris',
    name: BODY_NAMES.eris,
    kind: 'dwarf',
    r: 1163,
    color: '#EEEEEE',
    el: [67.781, 0.44, 44.04, 35.87, 151.4, 194.83],
  },
  {
    id: 'sedna',
    name: BODY_NAMES.sedna,
    kind: 'dwarf',
    r: 500,
    color: '#AA3322',
    el: [506.6, 0.849, 11.93, 144.25, 311.29, 357.84],
  },
  {
    id: 'halley',
    name: BODY_NAMES.halley,
    kind: 'small',
    r: 5.5,
    color: '#88EEEE',
    // JPL osculating elements at 1994-02-17 (perihelion 1986-02-09)
    el: [17.834, 0.96714, 162.26, 58.42, 111.33, 38.38],
    epoch: 2449400.5,
  },
  {
    id: 'arrokoth',
    name: BODY_NAMES.arrokoth,
    kind: 'small',
    r: 17.3,
    color: '#ba8d7b',
    el: [44.5512463422597, 0.0409651575613421, 2.45183112951153, 158.976765215529, 174.656449323195, 315.900591109417],
    epoch: 2458484.73230324,
    periodDays: 108614.60173409,
  },
];

/** Gaussian gravitational constant squared: GM_sun in AU^3 / day^2 */
export const GM_SUN = 2.959_122_082_855_911e-4;
