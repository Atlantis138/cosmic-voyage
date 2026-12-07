// The view scale while flying (漫游) follows the nearest landmark as the camera moves (navigator.ts).

/**
 * Relax the flying view scale `s` toward `goal` (both pc) after moving `step` pc, in log space. The pace is the step
 * measured against the smaller of the two scales: measured against `s` alone, a flight back in from far away
 * (s >> goal) lagged further and further behind, and the view scale stayed at hundreds of parsecs next to the Sun, so
 * the solar system never appeared.
 */
export function relaxFlyScale(s: number, goal: number, step: number): number {
  const k = 1 - Math.exp(-step / Math.max(Math.min(s, goal) * 0.3, 1e-14));
  return Math.exp(Math.log(s) + (Math.log(goal) - Math.log(s)) * k);
}
