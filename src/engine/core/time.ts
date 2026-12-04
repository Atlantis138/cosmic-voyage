// Simulation clock. Only the solar system moves with it; stars and galaxies stay at their catalogue epochs.
import { J2000 } from './units';

export class SimClock {
  /** Julian date (UTC treated as TT: the ~69 s difference does not matter for display) */
  jd = dateToJd(new Date());
  /** simulated days per real second; 0 = paused */
  rate = 0;
  private listeners = new Set<() => void>();

  /** advance by dt real seconds; returns whether time moved */
  tick(dt: number): boolean {
    if (!this.rate) return false;
    this.jd += this.rate * dt;
    this.emit();
    return true;
  }

  set(jd: number) {
    this.jd = jd;
    this.emit();
  }

  setRate(r: number) {
    this.rate = r;
    this.emit();
  }

  /** days since J2000 */
  get t(): number {
    return this.jd - J2000;
  }

  subscribe(f: () => void): () => void {
    this.listeners.add(f);
    return () => this.listeners.delete(f);
  }

  private emit() {
    for (const f of this.listeners) f();
  }
}

export function dateToJd(d: Date): number {
  return d.getTime() / 86_400_000 + 2_440_587.5;
}

export function jdToDate(jd: number): Date {
  return new Date((jd - 2_440_587.5) * 86_400_000);
}
