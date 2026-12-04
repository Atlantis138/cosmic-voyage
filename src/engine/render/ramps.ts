import { Color, DataTexture, LinearFilter, RGBAFormat } from 'three';

/** colour ramp -> 256 x 1 texture; stops are [position 0..1, css colour] */
export function rampTexture(stops: [number, string][]): DataTexture {
  const n = 256;
  const a = new Uint8Array(n * 4);
  const cs = stops.map((s) => [s[0], new Color(s[1])] as const);
  for (let i = 0; i < n; i++) {
    const x = i / (n - 1);
    let j = 0;
    while (j < cs.length - 2 && x > cs[j + 1][0]) j++;
    const t = Math.min(1, Math.max(0, (x - cs[j][0]) / (cs[j + 1][0] - cs[j][0])));
    const c = cs[j][1].clone().lerp(cs[j + 1][1], t);
    a[i * 4] = c.r * 255;
    a[i * 4 + 1] = c.g * 255;
    a[i * 4 + 2] = c.b * 255;
    a[i * 4 + 3] = 255;
  }
  const tx = new DataTexture(a, n, 1, RGBAFormat);
  tx.needsUpdate = true;
  tx.magFilter = tx.minFilter = LinearFilter;
  return tx;
}
