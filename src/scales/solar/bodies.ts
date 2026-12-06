// Bodies of the solar system drawn as spheres. Values from the old Solar-System-Explorer catalogue
// (public/data/solar_system.txt, sources listed in its system-sources.json), radii from IAU/NASA fact sheets.
// Positions: planets, Pluto, the Moon and the Galilean moons from astronomy-engine (VSOP87 / analytic theories);
// the other bodies from the solar-ephemeris dataset (JPL Horizons, scales/solar/ephemeris.ts). Until it has loaded, or
// if it cannot be loaded, two-body Kepler motion from the osculating elements below (JPL Horizons at 2027-01-01 TDB,
// written by pipeline/datasets/solar-ephemeris/build.py; a in AU, angles in degrees): good near that date only.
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
  /** fallback Kepler elements: a, e, i, node, peri, M at epoch (J2000 ecliptic for heliocentric bodies; ICRF axes
   * centred on the parent for moons) */
  el?: [number, number, number, number, number, number];
  /** epoch of el (JD, TDB) and period (days) */
  epoch?: number;
  periodDays?: number;
  ring?: { inner: number; outer: number; tex?: string; color: string; opacity: number };
}

const RE = 6371;

export const BODIES: BodyDef[] = [
  { id: 'sun', name: BODY_NAMES.sun, kind: 'star', r: 695700, color: '#FDB813', tex: '2k_sun.jpg', ae: 'Sun' },
  {
    id: 'mercury',
    name: BODY_NAMES.mercury,
    kind: 'planet',
    r: 2439.7,
    color: '#A5A5A5',
    tex: '2k_mercury.jpg',
    ae: 'Mercury',
  },
  {
    id: 'venus',
    name: BODY_NAMES.venus,
    kind: 'planet',
    r: 6051.8,
    color: '#E3BB76',
    tex: '2k_venus_atmosphere.jpg',
    ae: 'Venus',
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
    ring: { inner: 0.000274, outer: 0.000421, color: '#6666FF', opacity: 0.08 },
  },
  { id: 'pluto', name: BODY_NAMES.pluto, kind: 'dwarf', r: 1188.3, color: '#e3d1ac', ae: 'Pluto' },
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
    el: [6.269438976006402e-5, 0.01536509227004781, 36.06869398413498, 47.26112744236892, 358.8013831022796, 40.19375441427801],
    epoch: 2461406.5,
    periodDays: 0.319176907108005,
  },
  {
    id: 'deimos',
    name: BODY_NAMES.deimos,
    kind: 'moon',
    parent: 'mars',
    r: 6.2,
    color: '#C0B0A0',
    el: [0.0001568082972319821, 0.000381946735270035, 35.50581269614205, 44.06717501010548, 76.80436832713848, 348.6843710964279],
    epoch: 2461406.5,
    periodDays: 1.2625308652525773,
  },
  {
    id: 'titan',
    name: BODY_NAMES.titan,
    kind: 'moon',
    parent: 'saturn',
    r: 2574.7,
    color: '#D4AF37',
    el: [0.008168189123281473, 0.02876990827135059, 6.340617074917835, 127.1201658198262, 221.4563863253228, 312.4044612418936],
    epoch: 2461406.5,
    periodDays: 15.947521725705863,
  },
  {
    id: 'enceladus',
    name: BODY_NAMES.enceladus,
    kind: 'moon',
    parent: 'saturn',
    r: 252.1,
    color: '#FFFFFF',
    el: [0.001593685576903218, 0.005403021423441596, 6.454038744404418, 130.5918850206977, 247.2613503231964, 305.2345451276756],
    epoch: 2461406.5,
    periodDays: 1.3745477749185315,
  },
  {
    id: 'titania',
    name: BODY_NAMES.titania,
    kind: 'moon',
    parent: 'uranus',
    r: 788.4,
    color: '#E0D0C0',
    el: [0.002916695993312886, 0.0008228058136526546, 74.86498862383682, 167.3121664101855, 243.624082828773, 304.8623590008508],
    epoch: 2461406.5,
    periodDays: 8.707535367104851,
  },
  {
    id: 'oberon',
    name: BODY_NAMES.oberon,
    kind: 'moon',
    parent: 'uranus',
    r: 761.4,
    color: '#A09080',
    el: [0.003901104676117973, 0.00200925800260313, 75.00301441726843, 167.3901344516024, 218.6984468019732, 305.2708871458358],
    epoch: 2461406.5,
    periodDays: 13.469151161649194,
  },
  {
    id: 'triton',
    name: BODY_NAMES.triton,
    kind: 'moon',
    parent: 'neptune',
    r: 1353.4,
    color: '#B0C0D0',
    el: [0.002371457354636346, 0.000143065124872808, 110.6660480645547, 214.3817643250324, 90.91388980022705, 341.0109140729664],
    epoch: 2461406.5,
    periodDays: 5.877050325905867,
  },
  {
    id: 'charon',
    name: BODY_NAMES.charon,
    kind: 'moon',
    parent: 'pluto',
    r: 606,
    color: '#b8b4ac',
    el: [
      0.0001309895762955222, 0.0001611953995397561, 96.24346772690562, 223.0090351947898, 155.2583072184415, 127.9594451018458,
    ],
    epoch: 2461406.5,
    periodDays: 6.387220444585252,
  },
  {
    id: 'ceres',
    name: BODY_NAMES.ceres,
    kind: 'dwarf',
    r: 469.7,
    color: '#B0A090',
    el: [2.76668487678384, 0.07990783962860262, 10.58607862811855, 80.2470382402085, 73.05950207186895, 318.7972614875703],
    epoch: 2461406.5,
    periodDays: 1680.8848819324135,
  },
  {
    id: 'vesta',
    name: BODY_NAMES.vesta,
    kind: 'small',
    r: 262.7,
    color: '#E0D0A0',
    el: [2.361020555611853, 0.09027491014394427, 7.14390770972205, 103.6989325689436, 151.382307619335, 137.2381401186848],
    epoch: 2461406.5,
    periodDays: 1325.0982460253847,
  },
  {
    id: 'pallas',
    name: BODY_NAMES.pallas,
    kind: 'small',
    r: 256,
    color: '#b6b3aa',
    el: [2.769096215998589, 0.230722405150514, 34.93502451848651, 172.888305771199, 311.0109618703572, 298.2630142087193],
    epoch: 2461406.5,
    periodDays: 1683.0828554103089,
  },
  {
    id: 'haumea',
    name: BODY_NAMES.haumea,
    kind: 'dwarf',
    r: 0.13 * RE,
    color: '#E6E6E6',
    el: [43.11320723946258, 0.1932678498458028, 28.20847972824051, 121.7857071274061, 240.4548816786906, 224.1599155481197],
    epoch: 2461406.5,
    periodDays: 103398.4252243189,
  },
  {
    id: 'makemake',
    name: BODY_NAMES.makemake,
    kind: 'dwarf',
    r: 715,
    color: '#DD9988',
    el: [45.62221415467344, 0.1575592515142777, 29.02235210901772, 79.32612551667243, 297.0431695880844, 170.651153283113],
    epoch: 2461406.5,
    periodDays: 112554.52643901584,
  },
  {
    id: 'eris',
    name: BODY_NAMES.eris,
    kind: 'dwarf',
    r: 1163,
    color: '#EEEEEE',
    el: [67.87577064621792, 0.4393223586792889, 43.97987373981501, 35.98377471777802, 150.8730825684603, 212.0633805936858],
    epoch: 2461406.5,
    periodDays: 204254.0079269768,
  },
  {
    id: 'sedna',
    name: BODY_NAMES.sedna,
    kind: 'dwarf',
    r: 500,
    color: '#AA3322',
    el: [536.9104062764957, 0.8581647224893677, 11.92482955133445, 144.5242556841643, 311.1845172636678, 358.5807461374426],
    epoch: 2461406.5,
    periodDays: 4544134.3078408325,
  },
  {
    id: 'halley',
    name: BODY_NAMES.halley,
    kind: 'small',
    r: 5.5,
    color: '#88EEEE',
    el: [17.85988988980314, 0.968042448564722, 162.2014398838388, 59.18613586844406, 112.0875821821484, 195.0713885251203],
    epoch: 2461406.5,
    periodDays: 27568.71935892265,
  },
  {
    id: 'arrokoth',
    name: BODY_NAMES.arrokoth,
    kind: 'small',
    r: 17.3,
    color: '#ba8d7b',
    el: [44.05790004233958, 0.0351001344246136, 2.451596130269969, 159.0163646435206, 187.9540096748555, 312.5159422032216],
    epoch: 2461406.5,
    periodDays: 106815.4604099254,
  },
];

/** Gaussian gravitational constant squared: GM_sun in AU^3 / day^2 */
export const GM_SUN = 2.959_122_082_855_911e-4;
