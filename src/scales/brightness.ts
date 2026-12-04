// One brightness system for stars and galaxies (docs/ARCHITECTURE.md D12). The mode is shared; each scale keeps its
// own settings (exposure, emphasis, compensation) in its module's store.
//
// - 肉眼 (eye): apparent magnitudes seen from the camera, against a limiting magnitude that deepens as the view widens
//   (like a longer exposure): near objects bright, far ones faint, as the eye or a photograph sees the sky.
// - 光度 (lum): every object by the light it emits, received as if from about the view's distance: the region looked
//   at reads evenly, which suits a galaxy or a group of galaxies seen from afar.
// - 密度 (dens): every catalogue record the same dot, distance or luminosity aside: how the surveys sampled the sky.
// - 自动 (auto): the eye near the Sun, light further out, blended smoothly in between.
import { Store } from '../engine/core/store';
import { smoothstep } from '../engine/core/units';

export type BrightMode = 'auto' | 'eye' | 'lum' | 'dens';
export const BRIGHT_MODES: BrightMode[] = ['auto', 'eye', 'lum', 'dens'];

export interface BrightnessState {
  mode: BrightMode;
}

export function makeBrightness(): Store<BrightnessState> {
  return new Store<BrightnessState>({ mode: 'auto' });
}

/** where the automatic mode passes from the naked eye to light (view scale, pc) */
export const AUTO_EYE: [number, number] = [90, 450];

/** weight of the naked-eye rendering (0..1) for a view of scale s (pc) */
export function eyeWeight(mode: BrightMode, s: number): number {
  if (mode === 'eye') return 1;
  if (mode !== 'auto') return 0;
  return 1 - smoothstep(AUTO_EYE[0], AUTO_EYE[1], s);
}

/** between these view scales (pc) the diffuse glow of the stars brightens (see limitingMag) */
const GLOW_S: [number, number] = [100, 600];

/**
 * Naked-eye limiting magnitude: 6.5 under a dark sky, plus the exposure.
 * - single objects (`glow` false, e.g. galaxies): it deepens as 5 log10 s as the view widens (like a longer exposure),
 *   so an object at about the view's distance looks the same whatever the scale;
 * - stars (`glow` true): it stays. Wherever the camera is near the Sun, single stars make a naked-eye sky, as from
 *   any other place in the disc, instead of a uniform blanket of faint ones. Points that stand for many fainter stars
 *   add up to the glow of the Milky Way: seen from within the disc (up to GLOW_S[0]) it is as faint as from the Sun;
 *   from further out `glowBoost` lifts it as if the limit deepened by 5 log10 s, up to GLOW_S[1] (the Galaxy seen
 *   from outside then reads as a galaxy), and no further, since its surface brightness does not depend on distance.
 *   The exposure slider goes deeper for both.
 * `offset` shifts it per kind of object (a galaxy is some 26 magnitudes brighter than a star like the Sun).
 */
export function limitingMag(s: number, exposure: number, offset = 0, glow = false): number {
  return 6.5 + 2.5 * exposure + (glow ? 0 : 5 * Math.log10(Math.max(1, s / 2))) + offset;
}

/** the light of the diffuse glow relative to single stars (see limitingMag) */
export function glowBoost(s: number): number {
  // grows gently (a steep rise brightened the view towards the Galactic centre all at once around 100-300 pc)
  return Math.min(Math.max(1, s / GLOW_S[0]), GLOW_S[1] / GLOW_S[0]) ** 1.5;
}
