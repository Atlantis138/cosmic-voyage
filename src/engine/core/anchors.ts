// Coordinate-frame hierarchy and the floating origin (docs/ARCHITECTURE.md §4.2).
//
// The GPU has single precision only, and even double precision at the Sun's distance from the Galactic centre
// (8 kpc) resolves only ~55 km. So positions are never formed as absolute numbers when it matters: every anchor (the
// Galactic centre, the Sun, each planet) stores its offset from its parent, and the offset between two anchors is
// summed along the tree from their common ancestor. The scene is drawn relative to the current origin anchor, which
// is the anchor the camera is in; the camera's position is stored relative to it.
import { Vector3 } from 'three';

export interface Anchor {
  id: string;
  parent: Anchor | null;
  /** offset from the parent anchor (pc, common-frame axes), updated by the anchor's owner (e.g. the ephemeris) */
  offset: Vector3;
  /** radius (pc) of the region in which the camera is anchored here */
  soi: number;
  /** physical radius (pc), 0 for points such as the Galactic centre */
  radius: number;
  depth: number;
}

export class AnchorTree {
  readonly root: Anchor;
  private byId = new Map<string, Anchor>();

  constructor() {
    this.root = { id: 'gc', parent: null, offset: new Vector3(), soi: Number.POSITIVE_INFINITY, radius: 0, depth: 0 };
    this.byId.set('gc', this.root);
  }

  add(id: string, parentId: string, offset: Vector3, soi: number, radius = 0): Anchor {
    const parent = this.get(parentId);
    const a: Anchor = { id, parent, offset: offset.clone(), soi, radius, depth: parent.depth + 1 };
    this.byId.set(id, a);
    return a;
  }

  get(id: string): Anchor {
    const a = this.byId.get(id);
    if (!a) throw new Error(`unknown anchor ${id}`);
    return a;
  }

  has(id: string): boolean {
    return this.byId.has(id);
  }

  all(): Anchor[] {
    return [...this.byId.values()];
  }

  /** position of anchor `a` relative to anchor `b`, summed along the tree (exact to double precision locally) */
  relative(a: Anchor, b: Anchor, out = new Vector3()): Vector3 {
    out.set(0, 0, 0);
    let x: Anchor | null = a;
    let y: Anchor | null = b;
    // walk the deeper one up until both meet
    while (x !== y) {
      if (x && (!y || x.depth >= y.depth)) {
        out.add(x.offset);
        x = x.parent;
      } else if (y) {
        out.sub(y.offset);
        y = y.parent;
      }
    }
    return out;
  }

  /** absolute (Galactocentric) position of an anchor: only for data that does not need sub-km precision */
  absolute(a: Anchor, out = new Vector3()): Vector3 {
    return this.relative(a, this.root, out);
  }
}
