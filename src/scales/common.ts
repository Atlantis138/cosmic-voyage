// Helpers shared by the scale modules.
import { Vector3 } from 'three';
import type { ViewSpec } from '../engine/nav/navigator';
import type { Engine } from '../engine/render/engine';

export { smoothstep as sstep } from '../engine/core/units';

/** offset of a camera at distance r, polar angle `polar` from +y (deg) and azimuth `az` (deg) */
export function sph(r: number, polar: number, az: number): [number, number, number] {
  const p = (polar * Math.PI) / 180;
  const a = (az * Math.PI) / 180;
  return [r * Math.sin(p) * Math.cos(a), r * Math.cos(p), r * Math.sin(p) * Math.sin(a)];
}

/** fly to a point (render-space function), ending `R` from it (or closer, if already closer) on the side we come from */
export function goTo(engine: Engine, pos: () => Vector3, R: number) {
  const cam = engine.camera.position;
  const p = pos();
  const d = cam.distanceTo(p);
  const dir = cam.clone().sub(p);
  if (d < 1e-12) dir.set(0, 0, 1);
  engine.follow = null;
  if (engine.nav.mode === 'fly') engine.nav.setMode('orbit');
  engine.nav.flyTo(pos, Math.min(d, R), dir.normalize());
}

/** an absolute (Galactocentric, pc) position as a render-space function */
export function absPos(engine: Engine, abs: Vector3 | [number, number, number]): (out: Vector3) => Vector3 {
  const a = abs instanceof Vector3 ? abs.clone() : new Vector3(...abs);
  return (out) => engine.toLocal(a, out);
}

export interface NamedView {
  id: string;
  name: string;
  view: ViewSpec;
}

/** human-readable distance in Chinese units (km, AU, light years) */
export function fmtDist(pc: number): string {
  const ly = pc * 3.26156;
  const au = pc * 206264.806;
  const f = (v: number) => (v >= 100 ? Math.round(v).toString() : v >= 10 ? v.toFixed(0) : v.toFixed(1).replace(/\.0$/, ''));
  const km = au * 1.495978707e8;
  if (km < 1e4) return `${f(km)} 千米`;
  if (au < 0.1) return `${f(km / 1e4)} 万千米`;
  if (au < 3000) return `${f(au)} 天文单位`;
  if (ly < 1e4) return `${f(ly)} 光年`;
  if (ly < 1e8) return `${f(ly / 1e4)} 万光年`;
  return `${f(ly / 1e8)} 亿光年`;
}

/** ly per pc */
export const PC_LY = 3.26156;

export const tmpV = new Vector3();
