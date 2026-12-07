// Units and fixed astronomical constants. Every length in the engine is in parsecs unless a name says otherwise.

export const PC = 1;
export const AU = 1 / 206_264.806_247_096_36; // pc
export const KM = AU / 149_597_870.7; // pc
export const LY = 0.306_601_393_8; // pc
export const KPC = 1_000;
export const MPC = 1_000_000;
export const GPC = 1_000_000_000;
export const D2R = Math.PI / 180;

/** Julian date of J2000.0 (2000-01-01 12:00 TT). */
export const J2000 = 2_451_545.0;
/** Mean obliquity of the ecliptic at J2000 (IAU 2006), degrees. */
export const OBLIQUITY_J2000 = 23.439_279_444;

/** The Sun in the common frame (astropy Galactocentric defaults: 8.122 kpc from Sgr A*, z_sun = 20.8 pc), pc. */
export const SUN_POSITION: readonly [number, number, number] = [-8121.973_366_122_299, 20.8, 0];

export function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

export function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}
