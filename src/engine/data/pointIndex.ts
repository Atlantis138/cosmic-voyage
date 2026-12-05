// A coarse spatial index of the points of one part (docs/DATA-FORMAT.md): the navigator asks "what is the nearest star
// to this point" and "what lies along this ray" at the start of every zoom gesture, and scanning millions of points on
// the main thread for it took tens of milliseconds. The part's box is cut into N³ cells; a query visits cells nearest
// first (or only those a cone can touch) and skips the rest.
//
// Positions are the records' int16 coordinates, normalised over the part's box: x = (a / 32767 · 0.5 + 0.5) · span.x.

export interface IndexedChunk {
  /** interleaved int16 positions (x, y, z per point) */
  pos: Int16Array;
}

const K_BITS = 65536;

export class PartIndex {
  readonly n: number;
  /** offsets into `entries` per cell (length n³ + 1) */
  private start = new Uint32Array(0);
  /** chunk · 65536 + index of the point within the chunk */
  private entries = new Uint32Array(0);
  /** the cells that hold points */
  private cells = new Uint32Array(0);
  private chunks: (IndexedChunk | undefined)[] = [];

  constructor(n = 16) {
    this.n = n;
  }

  /** number of chunks the index was built from (rebuild when more have arrived) */
  built = -1;

  private cellOf(a: number): number {
    const c = Math.floor((a / 32767) * 0.5 * this.n + 0.5 * this.n);
    return c < 0 ? 0 : c >= this.n ? this.n - 1 : c;
  }

  build(chunks: (IndexedChunk | undefined)[]) {
    const n = this.n;
    const nc = n * n * n;
    const count = new Uint32Array(nc + 1);
    let total = 0;
    chunks.forEach((c) => {
      if (!c) return;
      const m = c.pos.length / 3;
      if (m > K_BITS) throw new Error('chunk too large for the index');
      for (let k = 0; k < m; k++) {
        const p = c.pos;
        count[this.cellOf(p[k * 3]) + n * (this.cellOf(p[k * 3 + 1]) + n * this.cellOf(p[k * 3 + 2]))]++;
      }
      total += m;
    });
    const start = new Uint32Array(nc + 1);
    for (let i = 0; i < nc; i++) start[i + 1] = start[i] + count[i];
    const fill = start.slice(0, nc);
    const entries = new Uint32Array(total);
    chunks.forEach((c, ci) => {
      if (!c) return;
      const p = c.pos;
      const m = p.length / 3;
      for (let k = 0; k < m; k++) {
        const cell = this.cellOf(p[k * 3]) + n * (this.cellOf(p[k * 3 + 1]) + n * this.cellOf(p[k * 3 + 2]));
        entries[fill[cell]++] = ci * K_BITS + k;
      }
    });
    const cells: number[] = [];
    for (let i = 0; i < nc; i++) if (count[i]) cells.push(i);
    this.start = start;
    this.entries = entries;
    this.cells = Uint32Array.from(cells);
    this.chunks = chunks.slice();
    this.built = chunks.filter(Boolean).length;
  }

  /**
   * The point nearest to `c` (part-local pc) among the first `limit[chunk]` points of each chunk, closer than
   * sqrt(`within`). Returns the squared distance (Infinity if none) and writes the point's local position to `out`.
   * Cells are visited in rings around the cell nearest to `c`; a ring r is at least (r - 1) cells away (also from a
   * point outside the box: projecting onto the box brings it no farther from any cell), so the search stops as soon as
   * the next ring cannot hold anything closer.
   */
  nearest(
    c: [number, number, number],
    span: [number, number, number],
    limit: ArrayLike<number>,
    out?: number[],
    within = Number.POSITIVE_INFINITY,
  ): number {
    const n = this.n;
    const cs = [span[0] / n, span[1] / n, span[2] / n];
    const minc = Math.min(cs[0], cs[1], cs[2]);
    const q = [0, 1, 2].map((i) => Math.min(n - 1, Math.max(0, Math.floor(c[i] / cs[i]))));
    let best = within;
    for (let r = 0; r < n; r++) {
      const lb = Math.max(0, r - 1) * minc;
      if (lb * lb >= best) break;
      const x0 = Math.max(0, q[0] - r);
      const x1 = Math.min(n - 1, q[0] + r);
      const y0 = Math.max(0, q[1] - r);
      const y1 = Math.min(n - 1, q[1] + r);
      const z0 = Math.max(0, q[2] - r);
      const z1 = Math.min(n - 1, q[2] + r);
      for (let iz = z0; iz <= z1; iz++)
        for (let iy = y0; iy <= y1; iy++)
          for (let ix = x0; ix <= x1; ix++) {
            // only the shell of the ring
            if (Math.max(Math.abs(ix - q[0]), Math.abs(iy - q[1]), Math.abs(iz - q[2])) !== r) continue;
            const cell = ix + n * (iy + n * iz);
            const e0 = this.start[cell];
            const e1 = this.start[cell + 1];
            if (e0 === e1) continue;
            const dx = Math.max(ix * cs[0] - c[0], 0, c[0] - (ix + 1) * cs[0]);
            const dy = Math.max(iy * cs[1] - c[1], 0, c[1] - (iy + 1) * cs[1]);
            const dz = Math.max(iz * cs[2] - c[2], 0, c[2] - (iz + 1) * cs[2]);
            if (dx * dx + dy * dy + dz * dz >= best) continue;
            for (let e = e0; e < e1; e++) {
              const ent = this.entries[e];
              const ci = Math.floor(ent / K_BITS);
              const k = ent - ci * K_BITS;
              if (k >= limit[ci]) continue;
              const p = this.chunks[ci]!.pos;
              const x = ((p[k * 3] / 32767) * 0.5 + 0.5) * span[0] - c[0];
              const y = ((p[k * 3 + 1] / 32767) * 0.5 + 0.5) * span[1] - c[1];
              const z = ((p[k * 3 + 2] / 32767) * 0.5 + 0.5) * span[2] - c[2];
              const d2 = x * x + y * y + z * z;
              if (d2 < best) {
                best = d2;
                if (out) {
                  out[0] = x + c[0];
                  out[1] = y + c[1];
                  out[2] = z + c[2];
                }
              }
            }
          }
    }
    return best < within ? best : Number.POSITIVE_INFINITY;
  }

  /**
   * Depths along a ray from `o` (part-local pc) in direction `dir` of the points within the cone tan² = `tan2`, among
   * the first `limit[chunk]` points of each chunk.
   */
  cone(
    o: [number, number, number],
    dir: [number, number, number],
    tan2: number,
    span: [number, number, number],
    limit: ArrayLike<number>,
    out: number[],
  ) {
    const n = this.n;
    const cx = span[0] / n;
    const cy = span[1] / n;
    const cz = span[2] / n;
    const r = 0.5 * Math.sqrt(cx * cx + cy * cy + cz * cz);
    const tan = Math.sqrt(tan2);
    for (let j = 0; j < this.cells.length; j++) {
      const cell = this.cells[j];
      const vx = ((cell % n) + 0.5) * cx - o[0];
      const vy = ((Math.floor(cell / n) % n) + 0.5) * cy - o[1];
      const vz = (Math.floor(cell / (n * n)) + 0.5) * cz - o[2];
      const al = vx * dir[0] + vy * dir[1] + vz * dir[2];
      if (al + r <= 0) continue;
      const perp = Math.sqrt(Math.max(0, vx * vx + vy * vy + vz * vz - al * al));
      if (perp - r > tan * (al + r)) continue;
      for (let e = this.start[cell]; e < this.start[cell + 1]; e++) {
        const ent = this.entries[e];
        const ci = Math.floor(ent / K_BITS);
        const k = ent - ci * K_BITS;
        if (k >= limit[ci]) continue;
        const p = this.chunks[ci]!.pos;
        const x = ((p[k * 3] / 32767) * 0.5 + 0.5) * span[0] - o[0];
        const y = ((p[k * 3 + 1] / 32767) * 0.5 + 0.5) * span[1] - o[1];
        const z = ((p[k * 3 + 2] / 32767) * 0.5 + 0.5) * span[2] - o[2];
        const a = x * dir[0] + y * dir[1] + z * dir[2];
        if (a > 0 && x * x + y * y + z * z - a * a < tan2 * a * a) out.push(a);
      }
    }
  }
}
