// Fixed rotations between the astronomical frames and the common frame.
//
// Common frame: astropy Galactocentric (defaults: R0 = 8.122 kpc, z_sun = 20.8 pc, Sgr A* at the origin) with three.js
// axes (X, Z, -Y): +x towards the Galactic centre, +y towards the Galactocentric north pole (0.147° from the north
// Galactic pole: the Sun lies 20.8 pc above the plane), +z = -(direction of Galactic rotation). Heliocentric directions
// use the same axes. pipeline/cvlib uses the same two matrices, so data and code agree (D65).
import { Matrix3, Matrix4, Quaternion, Vector3 } from 'three';
import { D2R, OBLIQUITY_J2000, SUN_POSITION } from './units';

/** ICRS / J2000 equatorial unit vector -> heliocentric Galactic unit vector (x to l = 0, y to l = 90, z to b = 90). */
export const R_EQ2GAL = [
  [-0.054_875_560_416_215_4, -0.873_437_090_234_885, -0.483_835_015_548_713_2],
  [0.494_109_427_875_583_7, -0.444_829_629_960_011_2, 0.746_982_244_497_218_9],
  [-0.867_666_149_019_004_7, -0.198_076_373_431_201_5, 0.455_983_776_175_066_9],
] as const;

/**
 * Heliocentric Galactic unit vector -> Galactocentric axes (astropy, unit vector): the tilt of the Galactocentric plane
 * (z_sun) and the direction of Sgr A*. Computed with astropy 8 (`Galactocentric()` defaults); see cvlib.R_GAL2GC.
 */
export const R_GAL2GC = [
  [0.999_996_724_437_583_4, 9.339_629_006_826_232e-7, 0.002_559_514_257_145_019_4],
  [-9.302_064_200_995_175e-7, 0.999_999_999_998_488_9, -1.468_844_150_579_628_5e-6],
  [-0.002_559_514_258_513_011, 1.466_458_463_217_120_2e-6, 0.999_996_724_436_940_8],
] as const;

type M3 = readonly (readonly number[])[];

function mul(R: M3, x: number, y: number, z: number): [number, number, number] {
  return [
    R[0][0] * x + R[0][1] * y + R[0][2] * z,
    R[1][0] * x + R[1][1] * y + R[1][2] * z,
    R[2][0] * x + R[2][1] * y + R[2][2] * z,
  ];
}

/** Galactocentric (x, y, z) -> three.js axes (x, z, -y). */
function toThree(g: [number, number, number], out = new Vector3()): Vector3 {
  return out.set(g[0], g[2], -g[1]);
}

/** heliocentric Galactic vector (any unit) -> common-frame axes (same unit) */
export function galacticToFrame(x: number, y: number, z: number, out = new Vector3()): Vector3 {
  return toThree(mul(R_GAL2GC, x, y, z), out);
}

/** common-frame axes -> heliocentric Galactic vector (the inverse of galacticToFrame) */
export function frameToGalactic(x: number, y: number, z: number): [number, number, number] {
  // undo the axis map (x, z, -y), then apply the transpose of R_GAL2GC
  const g = [x, -z, y];
  const R = R_GAL2GC;
  return [
    R[0][0] * g[0] + R[1][0] * g[1] + R[2][0] * g[2],
    R[0][1] * g[0] + R[1][1] * g[1] + R[2][1] * g[2],
    R[0][2] * g[0] + R[1][2] * g[1] + R[2][2] * g[2],
  ];
}

/** J2000 equatorial vector (any unit) -> common-frame axes (same unit). */
export function equatorialToFrame(x: number, y: number, z: number, out = new Vector3()): Vector3 {
  const g = mul(R_EQ2GAL, x, y, z);
  return galacticToFrame(g[0], g[1], g[2], out);
}

/** J2000 ecliptic vector -> J2000 equatorial vector. */
export function eclipticToEquatorial(x: number, y: number, z: number): [number, number, number] {
  const e = OBLIQUITY_J2000 * D2R;
  const c = Math.cos(e);
  const s = Math.sin(e);
  return [x, c * y - s * z, s * y + c * z];
}

export function eclipticToFrame(x: number, y: number, z: number, out = new Vector3()): Vector3 {
  const q = eclipticToEquatorial(x, y, z);
  return equatorialToFrame(q[0], q[1], q[2], out);
}

/** Matrix taking J2000 equatorial vectors to common-frame axes. */
export function equatorialToFrameMatrix(): Matrix3 {
  const cols = [equatorialToFrame(1, 0, 0), equatorialToFrame(0, 1, 0), equatorialToFrame(0, 0, 1)];
  return new Matrix3().set(cols[0].x, cols[1].x, cols[2].x, cols[0].y, cols[1].y, cols[2].y, cols[0].z, cols[1].z, cols[2].z);
}

/** Rotation (as a quaternion) taking J2000 ecliptic vectors to common-frame axes: used by the solar-system group. */
export function eclipticToFrameQuaternion(): Quaternion {
  const ex = eclipticToFrame(1, 0, 0);
  const ey = eclipticToFrame(0, 1, 0);
  const ez = eclipticToFrame(0, 0, 1);
  const m = new Matrix3().set(ex.x, ey.x, ez.x, ex.y, ey.y, ez.y, ex.z, ey.z, ez.z);
  const e = m.elements;
  // Matrix3 -> Quaternion via a Matrix4 basis
  return new Quaternion().setFromRotationMatrix({
    elements: [e[0], e[1], e[2], 0, e[3], e[4], e[5], 0, e[6], e[7], e[8], 0, 0, 0, 0, 1],
  } as unknown as import('three').Matrix4);
}

/**
 * Rotation taking heliocentric Galactic directions written in three.js axes (x to l = 0, y to b = 90, -z to l = 90) to
 * the common frame: for objects drawn in Galactic axes around the Sun (the CMB map, the zone of avoidance).
 */
export function galacticToFrameQuaternion(): Quaternion {
  const ex = galacticToFrame(1, 0, 0);
  const ey = galacticToFrame(0, 0, 1);
  const ez = galacticToFrame(0, -1, 0);
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(ex, ey, ez));
}

/** Direction (RA, Dec in degrees) and distance -> position in the common frame, measured from the Sun. */
export function radecToHelio(raDeg: number, decDeg: number, dist: number, out = new Vector3()): Vector3 {
  const ra = raDeg * D2R;
  const dec = decDeg * D2R;
  return equatorialToFrame(dist * Math.cos(dec) * Math.cos(ra), dist * Math.cos(dec) * Math.sin(ra), dist * Math.sin(dec), out);
}

/** Galactic longitude / latitude (degrees) and distance -> position in the common frame, measured from the Sun. */
export function galacticToHelio(lDeg: number, bDeg: number, dist: number, out = new Vector3()): Vector3 {
  const l = lDeg * D2R;
  const b = bDeg * D2R;
  return galacticToFrame(dist * Math.cos(b) * Math.cos(l), dist * Math.cos(b) * Math.sin(l), dist * Math.sin(b), out);
}

export const SUN = new Vector3(...SUN_POSITION);
