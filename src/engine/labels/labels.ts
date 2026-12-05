// One scheduler for all labels (docs/ARCHITECTURE.md §4.8, D56). Every label has a shape that says what kind of thing
// it names, and the shape decides how the name is set:
//   point  a single object (a planet, a star, a cluster, a galaxy): a marker and the name beside it, on whichever side
//          is free (right, left, above, below)
//   area   a structure with an extent (the Local Bubble, a nebula, a supercluster, a void): no marker, the name spaced
//          out and sized with the structure on screen; small on screen it is set as a point, filling the screen it fades
//   line   a structure along a curve (the Radcliffe Wave, a spiral arm, a distance ring): the name follows the curve
//   sky    a region of the sky with only a direction (a constellation): spaced out, fixed size, no marker
// and a tier sets its type size and default priority: 1 structure, 2 major object, 3 object, 4 note.
// A label is a candidate when its rule allows it and it is in view; candidates are taken by priority (plus a bonus for
// those already shown, so labels do not flicker), skipping any that would overlap one already placed, up to a maximum
// number on screen, and a maximum per kind.
import { Vector3 } from 'three';
import type { Engine, FrameContext } from '../render/engine';
import { alongPath, areaSize, type Box, overlaps, type PathPlace, pointBox, SIDES, type Side, turnedBox } from './layout';

export type LabelShape = 'point' | 'area' | 'line' | 'sky';
export type LabelTier = 1 | 2 | 3 | 4;

export interface LabelSpec {
  text: string;
  /** position in render space, recomputed every frame: the object; an area's centre; a line's anchor */
  pos: (out: Vector3) => Vector3;
  /** may it show at all (scale, settings)? `d` is the camera's distance to the label */
  rule: (ctx: FrameContext, d: number) => boolean;
  /** what it names (colour, per-kind caps): body, minor, star, cl, gc, gal, neb, place, struct, illus, model, ring, cons ... */
  kind?: string;
  shape?: LabelShape;
  tier?: LabelTier;
  /** priority; by default from the tier */
  pr?: number;
  /** area: the structure's radius (render units), which sizes the label */
  radius?: number;
  /** area: the name on the structure's centre, or above it (when its centre holds another name, e.g. the Sun) */
  at?: 'centre' | 'top';
  /** line: n points along the curve, point i written to `out` in render space */
  path?: { n: number; at: (i: number, out: Vector3) => Vector3 };
  /** clicking flies there */
  go?: () => void;
  className?: string;
}

interface Label extends LabelSpec {
  el: HTMLDivElement;
  tx: HTMLSpanElement;
  vis: boolean | null;
  sx: number;
  sy: number;
  sc: number;
  /** text size at its tier's font size (px), set solid (no letter spacing), measured once */
  w: number;
  h: number;
  /** characters, for the width letter spacing adds */
  n: number;
  p: Vector3;
  /** how it was last set: the shape used this frame (an area may be set as a point), side, font size, opacity */
  form: LabelShape | '';
  side: Side | '';
  font: number;
  op: number;
  /** this frame: the area's font size and fade, or the line's places to try */
  size: number;
  fade: number;
  ang: number;
  places: PathPlace[];
  box: Box;
}

/** type size (px) of each tier; an area's text grows from its tier size up to AREA_MAX */
const TIER_PX: Record<LabelTier, number> = { 1: 15, 2: 13, 3: 12, 4: 11 };
const AREA_MAX: Record<LabelTier, number> = { 1: 24, 2: 19, 3: 16, 4: 13 };
const TIER_PR: Record<LabelTier, number> = { 1: 9, 2: 7, 3: 5, 4: 2 };
/** letter spacing (em) of each form, as in viewer.css (.lb.f-area .tx ...): the characters spread as on a map */
const SPACING: Record<LabelShape, number> = { point: 0, area: 0.22, line: 0.15, sky: 0.4 };

export class LabelLayer {
  private labels: Label[] = [];
  private tmp = new Vector3();
  private q = new Vector3();
  // projected path points of the line being placed
  private xs = new Float32Array(256);
  private ys = new Float32Array(256);
  private ok: boolean[] = [];
  enabled = true;
  max: number;
  perKind: Record<string, number>;

  constructor(
    readonly el: HTMLElement,
    readonly engine: Engine,
  ) {
    this.max = 0;
    this.perKind = {};
    this.setDensity(1);
    // Labels never take pointer events: every gesture (drag, pinch, wheel, double click) belongs to the view, also
    // where it starts on or passes over a label. A tap that did not move is matched to a label here instead.
    const cv = engine.canvas;
    cv.addEventListener('pointerdown', (e) => {
      if (e.isPrimary) this.down = { x: e.clientX, y: e.clientY, t: performance.now(), n: 1 };
      else if (this.down) this.down.n++;
    });
    cv.addEventListener('pointerup', (e) => {
      const d = this.down;
      if (!e.isPrimary || !d) return;
      this.down = null;
      const tap = d.n === 1 && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 8 && performance.now() - d.t < 600;
      const l = tap ? this.hit(e.clientX, e.clientY, e.pointerType === 'touch' ? 10 : 3) : null;
      if (l) {
        this.lastGo = performance.now();
        l.go?.();
      }
    });
    cv.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse' || e.buttons) return;
      const l = this.hit(e.clientX, e.clientY, 3);
      if (l !== this.hover) {
        this.hover?.el.classList.remove('hover');
        l?.el.classList.add('hover');
        this.hover = l;
        cv.style.cursor = l ? 'pointer' : '';
      }
    });
  }

  private down: { x: number; y: number; t: number; n: number } | null = null;
  /** when a label was last tapped (a double tap there is not also a double tap on the view) */
  lastGo = 0;
  private hover: Label | null = null;

  /** the clickable label shown at (x, y) (CSS pixels of the view), within `slop` pixels; the most prominent wins */
  hit(x: number, y: number, slop: number): Label | null {
    const r = this.el.getBoundingClientRect();
    const px = x - r.left;
    const py = y - r.top;
    let best: Label | null = null;
    for (const l of this.labels) {
      if (!l.vis || !l.go) continue;
      const b = l.box;
      // the marker counts too
      const onMark = l.form === 'point' && Math.hypot(px - l.sx, py - l.sy) < 6 + slop;
      if (!onMark && (px < b[0] - slop || px > b[2] + slop || py < b[1] - slop || py > b[3] + slop)) continue;
      if (!best || (l.pr ?? 0) > (best.pr ?? 0)) best = l;
    }
    return best;
  }

  /** how many labels at most: 0 few, 1 medium, 2 many; scaled by the screen (phone, tablet, desktop) */
  setDensity(k: 0 | 1 | 2) {
    const phone = Math.min(innerWidth, innerHeight) < 500;
    const caps = phone ? [7, 14, 22] : this.engine.isMobile ? [12, 22, 34] : [16, 30, 46];
    const m = caps[k];
    this.max = m;
    // stars may take most of the screen's labels, nebulae a quarter, solar-system bodies most
    this.perKind = { star: Math.round(m * 0.65), neb: Math.round(m * 0.25), body: Math.round(m * 0.8) };
  }

  add(spec: LabelSpec): Label {
    const shape = spec.shape ?? 'point';
    const tier = spec.tier ?? 3;
    const el = document.createElement('div');
    el.className = `lb ${shape} t${tier} ${spec.kind || ''} ${spec.className || ''}`;
    if (spec.go) el.classList.add('go');
    const tx = document.createElement('span');
    tx.className = 'tx';
    tx.textContent = spec.text;
    el.appendChild(tx);
    const l: Label = {
      ...spec,
      shape,
      tier,
      pr: spec.pr ?? TIER_PR[tier],
      el,
      tx,
      vis: null,
      sx: 0,
      sy: 0,
      sc: 0,
      w: 0,
      h: 0,
      n: Array.from(spec.text).length,
      p: new Vector3(),
      form: '',
      side: '',
      font: 0,
      op: 0,
      size: 0,
      fade: 1,
      ang: 0,
      places: [],
      box: [0, 0, 0, 0],
    };
    this.el.appendChild(el);
    this.labels.push(l);
    return l;
  }

  /** screen boxes [x0, y0, x1, y1] (CSS pixels) taken by the interface: labels are not placed over them */
  reserved: number[][] = [];

  /** solid bodies that hide the labels behind them: (label position, its distance) -> hidden */
  readonly occluders: ((p: Vector3, d: number) => boolean)[] = [];

  private hide(l: Label) {
    if (l.vis !== false) {
      l.el.style.opacity = '0';
      l.vis = false;
      l.op = 0;
    }
  }

  /** screen position of a render-space point into (x, y) of `out`, z < 0 when behind the camera or off screen */
  private project(p: Vector3, out: Vector3, w: number, h: number, margin: number): boolean {
    const cam = this.engine.camera;
    out.copy(p).applyMatrix4(cam.matrixWorldInverse);
    // in front of the camera (view-space z < 0; the projection's z carries no depth, see engine.ts)
    const front = out.z < 0;
    out.applyMatrix4(cam.projectionMatrix);
    out.set(((out.x + 1) / 2) * w, ((1 - out.y) / 2) * h, 0);
    return front && out.x > -margin && out.x < w + margin && out.y > -margin && out.y < h + margin;
  }

  /** set a label's look for the shape it takes this frame (DOM writes only on change) */
  private setForm(l: Label, form: LabelShape, side: Side | '', font: number) {
    if (form !== l.form) {
      l.el.classList.remove(`f-${l.form}`);
      l.el.classList.add(`f-${form}`);
      l.form = form;
    }
    if (side !== l.side) {
      if (l.side) l.el.classList.remove(`s-${l.side}`);
      if (side) l.el.classList.add(`s-${side}`);
      l.side = side;
    }
    const f = Math.round(font * 2) / 2;
    if (f !== l.font) {
      l.el.style.fontSize = `${f}px`;
      l.font = f;
    }
  }

  place(ctx: FrameContext) {
    if (!this.enabled) {
      for (const l of this.labels) this.hide(l);
      return;
    }
    const w = innerWidth;
    const h = innerHeight;
    const cam = this.engine.camera;
    const fov = (cam.fov * Math.PI) / 180;
    const pxPerRad = h / (2 * Math.tan(fov / 2));
    const cand: Label[] = [];
    for (const l of this.labels) {
      l.pos(l.p);
      const d = l.p.distanceTo(cam.position);
      let ok = l.rule(ctx, d);
      if (ok && l.shape === 'line') {
        ok = this.placeLine(l, w, h);
      } else if (ok) {
        ok = this.project(l.p, this.tmp, w, h, 0.01 * w);
        l.sx = this.tmp.x;
        l.sy = this.tmp.y;
        if (ok && l.shape === 'area' && l.radius) {
          const rPx = d > l.radius ? (l.radius / Math.sqrt(d * d - l.radius * l.radius)) * pxPerRad : Infinity;
          const t = l.tier ?? 3;
          const a = areaSize(rPx, Math.min(w, h), TIER_PX[t], AREA_MAX[t]);
          l.size = a ? a.size : 0;
          l.fade = a ? a.fade : 1;
          if (a && l.at === 'top') l.sy = Math.max(l.size, l.sy - 0.8 * rPx);
          if (a && a.fade <= 0.05) ok = false;
        }
      }
      if (ok) for (const o of this.occluders) if (o(l.p, d)) ok = false;
      if (!ok) {
        this.hide(l);
        continue;
      }
      l.sc = (l.pr ?? 4) + (l.vis ? 1.5 : 0);
      cand.push(l);
    }
    cand.sort((a, b) => b.sc - a.sc);
    const boxes: Box[] = this.reserved as Box[];
    const placed: Box[] = [];
    const per: Record<string, number> = {};
    // a text must lie on the screen, clear of the interface and of the labels already placed
    const free = (b: Box) => {
      if (b[0] < 2 || b[1] < 2 || b[2] > w - 2 || b[3] > h - 2) return false;
      for (const q of boxes) if (overlaps(b, q)) return false;
      for (const q of placed) if (overlaps(b, q)) return false;
      return true;
    };
    for (const c of cand) {
      const k = c.kind || '';
      if (placed.length >= this.max || (this.perKind[k] && (per[k] || 0) >= this.perKind[k])) {
        this.hide(c);
        continue;
      }
      if (!c.w) this.measure(c);
      const base = TIER_PX[c.tier ?? 3];
      let box: Box | null = null;
      let form: LabelShape = c.shape ?? 'point';
      let side: Side | '' = '';
      let font = base;
      let tr = '';
      if (form === 'area' && c.size === 0) form = 'point';
      if (form === 'point') {
        // keep the side it had if still free, so a label does not jump between sides
        const sides = c.vis && c.side ? [c.side, ...SIDES.filter((s) => s !== c.side)] : SIDES;
        for (const s of sides) {
          const b = pointBox(c.sx, c.sy, c.w, c.h, s);
          if (free(b)) {
            box = b;
            side = s;
            break;
          }
        }
        tr = `translate(${c.sx.toFixed(1)}px,${c.sy.toFixed(1)}px)`;
      } else if (form === 'line') {
        // the first free place along the line, nearest the screen's centre first
        const tw = this.width(c, 'line', font);
        for (const p of c.places) {
          const b = turnedBox(p.x, p.y, tw, c.h, p.a);
          if (free(b)) {
            box = b;
            c.sx = p.x;
            c.sy = p.y;
            c.ang = p.a;
            break;
          }
        }
        tr = `translate(${c.sx.toFixed(1)}px,${c.sy.toFixed(1)}px) rotate(${c.ang.toFixed(3)}rad)`;
      } else {
        if (form === 'area') font = c.size;
        const tw = this.width(c, form, font);
        const th = (c.h * font) / base;
        // an area or a sky region names a whole region: near the screen's edge, its name moves in rather than off
        c.sx = Math.min(w - tw / 2 - 4, Math.max(tw / 2 + 4, c.sx));
        c.sy = Math.min(h - th / 2 - 4, Math.max(th / 2 + 4, c.sy));
        const b = turnedBox(c.sx, c.sy, tw, th, 0);
        if (free(b)) box = b;
        tr = `translate(${c.sx.toFixed(1)}px,${c.sy.toFixed(1)}px)`;
      }
      if (!box) {
        this.hide(c);
        continue;
      }
      placed.push(box);
      per[k] = (per[k] || 0) + 1;
      c.box = box;
      this.setForm(c, form, side, font);
      c.el.style.transform = tr;
      const op = form === 'area' ? Math.round(c.fade * 20) / 20 : 1;
      if (!c.vis || op !== c.op) {
        c.el.style.opacity = String(op);
        c.op = op;
        c.vis = true;
      }
    }
  }

  /** a line label's place this frame: along the visible part of its path nearest the screen's centre */
  private placeLine(l: Label, w: number, h: number): boolean {
    const path = l.path;
    if (!path) return false;
    const n = Math.min(path.n, this.xs.length);
    for (let i = 0; i < n; i++) {
      path.at(i, this.q);
      this.ok[i] = this.project(this.q, this.tmp, w, h, 40);
      this.xs[i] = this.tmp.x;
      this.ys[i] = this.tmp.y;
    }
    if (!l.w) this.measure(l);
    l.places = alongPath(this.xs, this.ys, this.ok, n, this.width(l, 'line', TIER_PX[l.tier ?? 3]), w / 2, h / 2);
    return l.places.length > 0;
  }

  /** the text's size at its tier's font size, set solid (the text is in the DOM, transparent; no form class yet) */
  private measure(l: Label) {
    const f = TIER_PX[l.tier ?? 3];
    l.el.style.fontSize = `${f}px`;
    l.font = f;
    l.w = l.tx.offsetWidth || 14 * l.n;
    l.h = l.tx.offsetHeight || 16;
  }

  /** the text's width set in a form at a font size: the solid width scaled, plus the letter spacing (and its pad) */
  private width(l: Label, form: LabelShape, font: number): number {
    return (l.w * font) / TIER_PX[l.tier ?? 3] + (l.n + 1) * SPACING[form] * font;
  }
}
