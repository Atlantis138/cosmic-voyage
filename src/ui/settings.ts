// Reader settings that belong to no single scale (render quality, field of view, label density, the time bar). Kept in
// localStorage, so a returning reader finds them as left.
import { Store } from '../engine/core/store';

export type Quality = 'low' | 'mid' | 'high';
export type Density = 'few' | 'mid' | 'many';

export interface Settings {
  /** null: chosen from the device */
  quality: Quality | null;
  /** vertical field of view (degrees), the same for orbiting and flying */
  fov: number;
  labels: Density;
  /** the time controls in the solar system */
  timebar: boolean;
  /** 突出近邻恒星 outside the scenes that switch it on themselves */
  near: boolean;
}

const KEY = 'cv-settings';
const DEFAULTS: Settings = { quality: null, fov: 60, labels: 'mid', timebar: false, near: false };

function read(): Settings {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || '{}') as Partial<Settings>;
    return { ...DEFAULTS, ...s };
  } catch {
    return { ...DEFAULTS };
  }
}

export function makeSettings(): Store<Settings> {
  const st = new Store<Settings>(read());
  st.subscribe(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(st.get()));
    } catch {
      // private browsing: settings simply are not kept
    }
  });
  return st;
}

/** what each quality level draws: star and galaxy points, the render resolution cap, the share of the asteroids */
export const QUALITY: Record<Quality, { stars: number; galaxies: number; dpr: number; small: number }> = {
  low: { stars: 400_000, galaxies: 700_000, dpr: 1.25, small: 0.35 },
  mid: { stars: 800_000, galaxies: 1_500_000, dpr: 1.5, small: 0.7 },
  high: { stars: 1_600_000, galaxies: 3_500_000, dpr: 2, small: 1 },
};

/** the level for this device when the reader has not chosen: phones low, tablets medium, computers high */
export function autoQuality(): Quality {
  const coarse = matchMedia('(pointer:coarse)').matches;
  if (Math.min(innerWidth, innerHeight) < 500) return 'low';
  return coarse || innerWidth < 760 ? 'mid' : 'high';
}
