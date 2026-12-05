// One layer for all labels (docs/ARCHITECTURE.md §4.8, D61). Labels come in two kinds, set on two planes:
//
//   notes        names of single objects (a planet, a star, a cluster, a galaxy): a marker on the object and the name
//                beside it, with a dark halo so it reads over anything. Clickable. They keep clear of each other and of
//                the interface, gently: a note picks its side (right, else left) when it appears and keeps it; a note
//                already shown tolerates a little overlap and only gives way after being covered for a while; a new one
//                needs clear room. Never pushed onto the screen: a note whose object leaves the screen leaves with it.
//   inscriptions names of things with an extent, written into the picture like the lettering of a map: an area (the
//                Local Bubble, a supercluster: spaced out across it, sized with it), a line (the Radcliffe Wave, a
//                spiral arm, a distance ring: each character on the curve) or a region of the sky (a constellation).
//                Coloured like the structure, no outline, fainter as they grow. Not clickable. They lie beneath the
//                notes and do not avoid them; between themselves, a heavily overlapped one gives way.
//
// An 'auto' label (a nebula, the Magellanic Clouds, a supercluster) is a note while its structure is small on screen
// and an inscription once it is large, with a band between where it stays what it is.
//
// Scheduling is meant to be quiet: positions follow the objects every frame (that is motion, not jitter), but which
// labels show changes slowly. Labels fade in and out (animated here, requesting frames while they change); a label
// already shown is favoured by a large margin; a line inscription keeps its place on the curve until that place
// leaves the screen. Labels appear during camera motion as well as at rest. A label's weight is its priority plus
// twice its fame (how well known it is, 0-5, from the content's fame table) plus a bonus when the current scene is
// about it; notes are capped in number (by the density setting), already shown ones never evicted by the cap.
import { Vector3 } from 'three';
import type { Engine, FrameContext } from '../render/engine';
import {
  autoForm,
  type Box,
  bestPlace,
  centredBox,
  type Glyph,
  glyphsAlong,
  inflate,
  inscriptionFit,
  noteBox,
  overlapShare,
  overlaps,
  pathRuns,
  type Run,
  readsFlipped,
  runLength,
  type Side,
} from './layout';

export type LabelShape = 'point' | 'area' | 'line' | 'sky' | 'auto';
export type LabelTier = 1 | 2 | 3 | 4;

export interface LabelSpec {
  text: string;
  /** position in render space, recomputed every frame: the object; an area's centre; a line's anchor */
  pos: (out: Vector3) => Vector3;
  /** may it show at all (scale, settings)? `d` is the camera's distance to the label */
  rule: (ctx: FrameContext, d: number) => boolean;
  /** what it names, which gives its colour (viewer.css) and per-kind caps: body, minor, star, cl, gc, gal, neb ... */
  kind?: string;
  /** point: a note; area, line, sky: an inscription; auto: a note while small on screen, an area inscription when large */
  shape?: LabelShape;
  /** its rank in the type scale: 1 structure or landmark, 2 major object, 3 object, 4 minor note */
  tier?: LabelTier;
  /** priority; by default from the tier */
  pr?: number;
  /** how well known it is, 0-5; by default from the layer's fame table */
  fame?: number;
  /** area, auto: the structure's radius (render units), which sizes the inscription */
  radius?: number;
  /** area, auto: hidden while the structure is smaller than this on screen (px): it is not seen then either */
  minPx?: number;
  /** area: the name on the structure's centre, or above it (when its centre holds another name, e.g. the Sun) */
  at?: 'centre' | 'top';
  /** line: n points along the curve, point i written to `out` in render space */
  path?: { n: number; at: (i: number, out: Vector3) => Vector3 };
  /** clicking flies there (notes only: inscriptions are not clickable) */
  go?: () => void;
  className?: string;
}

/** how a label is set: as a note, or as one of the inscriptions */
type Form = 'note' | 'area' | 'line' | 'sky';

interface Label extends LabelSpec {
  el: HTMLDivElement;
  tx: HTMLSpanElement;
  n: number;
  p: Vector3;
  form: Form | '';
  /** current opacity, and the one it is heading for */
  op: number;
  target: number;
  /** shown: accepted by the scheduler last frame */
  on: boolean;
  /** its position known this frame */
  seen: boolean;
  /** when it was first found covered (ms), or -1; when it last gave way to another label */
  blocked: number;
  gave: number;
  /** this frame: a candidate, its weight, its screen place (centre or anchor), font size, inscription opacity */
  cand: boolean;
  wt: number;
  sx: number;
  sy: number;
  font: number;
  alpha: number;
  box: Box;
  side: Side;
  /** text size at the measuring size, per form (letter spacing excluded) */
  mw: Partial<Record<Form, [number, number]>>;
  /** line: the characters, their advances at the measuring size, the place on the path, the reading direction */
  glyphs: HTMLSpanElement[];
  adv: number[];
  u: number;
  flip: boolean;
  gl: Glyph[];
  /** line, this frame: the projected path, its visible runs, the characters' advances, a place newly taken */
  lx?: Float32Array;
  ly?: Float32Array;
  runs: Run[];
  ladv: number[];
  fresh: boolean;
  /** line: since when it lies over several notes (ms), or -1; leaving its place to settle elsewhere */
  crowded: number;
  moveOn: boolean;
  moved: number;
  /** DOM state last written */
  wFont: number;
  wTr: string;
  wOp: number;
  wSide: Side | '';
}

const MEASURE = 12;
/** the type scale (px), see docs/ARCHITECTURE.md §4.8 */
const NOTE_PX: Record<LabelTier, number> = { 1: 15, 2: 14, 3: 12, 4: 11 };
const AREA_PX: Record<LabelTier, [number, number]> = { 1: [13, 20], 2: [12, 17], 3: [11.5, 14.5], 4: [11, 12.5] };
const LINE_PX: Record<LabelTier, number> = { 1: 13, 2: 12.5, 3: 12, 4: 11 };
const SKY_PX: Record<LabelTier, number> = { 1: 14, 2: 12.5, 3: 12, 4: 11 };
/** letter spacing (em) of each inscription form: the characters spread as on a map */
const TRACK: Record<Form, number> = { note: 0, area: 0.15, line: 0.12, sky: 0.3 };
/** opacity of line and sky inscriptions (an area's comes from its size) */
const ALPHA: Record<Form, number> = { note: 1, area: 1, line: 0.85, sky: 0.75 };
const TIER_PR: Record<LabelTier, number> = { 1: 9, 2: 7, 3: 5, 4: 2 };

/** the bonus of a label already shown, and of the subject of the current scene */
const KEEP = 5;
const EMPH = 6;
/** how long a shown label may stay covered before it gives way, and how long it then stays out (ms) */
const GRACE = 400;
const COOLDOWN = 1200;
/** how long a line name may lie under notes before it moves, and how long before it may move again (ms) */
const CROWDED = 2000;
const MOVE_AGAIN = 15000;
/** fade in and out (s) */
const FADE_IN = 0.25;
const FADE_OUT = 0.2;
/** how much a shown note may be overlapped, and how much clear room a new one needs (px) */
const TOLERATE = 4;
const CLEAR = 6;
/** how much of an inscription may be covered by a weightier one: shown, new */
const INS_SHOWN = 0.5;
const INS_NEW = 0.2;

export class LabelLayer {
  private labels: Label[] = [];
  private tmp = new Vector3();
  private q = new Vector3();
  // which projected points of the line being located are usable
  private ok: boolean[] = [];
  /** the boxes of the labels placed last frame: a line inscription taking a new place keeps off them if it can */
  private lastBoxes: Box[] = [];
  /** the two planes: inscriptions beneath, notes above */
  private insEl: HTMLDivElement;
  private noteEl: HTMLDivElement;
  enabled = true;
  /** most notes on screen, most inscriptions, most notes per kind */
  max = 0;
  maxIns = 0;
  perKind: Record<string, number> = {};
  /** how well known a name is (0-5): the content's fame table, set by the app */
  fameOf: (text: string) => number = () => 0;
  /** names the current scene is about: favoured and set a little stronger */
  emphasis: Set<string> = new Set();

  constructor(
    readonly el: HTMLElement,
    readonly engine: Engine,
  ) {
    this.insEl = document.createElement('div');
    this.insEl.className = 'lab-ins';
    this.noteEl = document.createElement('div');
    this.noteEl.className = 'lab-notes';
    el.append(this.insEl, this.noteEl);
    this.setDensity(1);
    // Labels never take pointer events: every gesture (drag, pinch, wheel, double click) belongs to the view, also
    // where it starts on or passes over a label. A tap that did not move is matched to a note here instead.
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

  /** the clickable note shown at (x, y) (CSS pixels of the view), within `slop` pixels; the weightiest wins */
  hit(x: number, y: number, slop: number): Label | null {
    const r = this.el.getBoundingClientRect();
    const px = x - r.left;
    const py = y - r.top;
    let best: Label | null = null;
    for (const l of this.labels) {
      if (!l.on || l.op < 0.3 || !l.go || l.form !== 'note') continue;
      const b = l.box;
      // the marker counts too
      const onMark = Math.hypot(px - l.sx, py - l.sy) < 6 + slop;
      if (!onMark && (px < b[0] - slop || px > b[2] + slop || py < b[1] - slop || py > b[3] + slop)) continue;
      if (!best || l.wt > best.wt) best = l;
    }
    return best;
  }

  /** how many labels at most: 0 few, 1 medium, 2 many; scaled by the screen (phone, tablet, desktop) */
  setDensity(k: 0 | 1 | 2) {
    const phone = Math.min(innerWidth, innerHeight) < 500;
    const caps = phone ? [7, 14, 22] : this.engine.isMobile ? [12, 22, 34] : [16, 30, 46];
    const m = caps[k];
    this.max = m;
    this.maxIns = Math.round(m * 0.6);
    // stars may take most of the screen's notes, nebulae a third, solar-system bodies most
    this.perKind = { star: Math.round(m * 0.65), neb: Math.round(m * 0.35), body: Math.round(m * 0.8) };
  }

  add(spec: LabelSpec): Label {
    const shape = spec.shape ?? 'point';
    const tier = spec.tier ?? 3;
    const el = document.createElement('div');
    el.className = `lb t${tier} ${spec.kind || ''} ${spec.className || ''}`;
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
      n: Array.from(spec.text).length,
      p: new Vector3(),
      form: '',
      op: 0,
      target: 0,
      on: false,
      seen: false,
      blocked: -1,
      gave: -Infinity,
      cand: false,
      wt: 0,
      sx: 0,
      sy: 0,
      font: 0,
      alpha: 1,
      box: [0, 0, 0, 0],
      side: 'r',
      mw: {},
      glyphs: [],
      adv: [],
      u: Number.NaN,
      flip: false,
      gl: [],
      runs: [],
      ladv: [],
      fresh: false,
      crowded: -1,
      moveOn: false,
      moved: -Infinity,
      wFont: 0,
      wTr: '',
      wOp: -1,
      wSide: '',
    };
    el.style.opacity = '0';
    this.labels.push(l);
    return l;
  }

  /** screen boxes [x0, y0, x1, y1] (CSS pixels) taken by the interface: notes are not placed over them */
  reserved: number[][] = [];

  /** solid bodies that hide the labels behind them: (label position, its distance) -> hidden */
  readonly occluders: ((p: Vector3, d: number) => boolean)[] = [];

  /** screen position of a render-space point into (x, y) of `out`; false when behind the camera */
  private project(p: Vector3, out: Vector3, w: number, h: number): boolean {
    const cam = this.engine.camera;
    out.copy(p).applyMatrix4(cam.matrixWorldInverse);
    // in front of the camera (view-space z < 0; the projection's z carries no depth, see engine.ts)
    const front = out.z < 0;
    out.applyMatrix4(cam.projectionMatrix);
    out.set(((out.x + 1) / 2) * w, ((1 - out.y) / 2) * h, 0);
    return front;
  }

  /** the form a label takes: its plane, classes and letter spacing (only while it is invisible) */
  private setForm(l: Label, form: Form) {
    if (l.form) l.el.classList.remove(`f-${l.form}`);
    l.el.classList.add(`f-${form}`);
    l.el.classList.toggle('note', form === 'note');
    l.el.classList.toggle('ins', form !== 'note');
    l.form = form;
    (form === 'note' ? this.noteEl : this.insEl).appendChild(l.el);
    l.el.classList.toggle('fam', this.fame(l) >= 4);
    // a line's characters are placed one by one: no letter spacing in the text itself
    const tr = form === 'line' ? 0 : TRACK[form];
    l.tx.style.letterSpacing = tr ? `${tr}em` : '';
    // the padding balances the space after the last character
    l.tx.style.paddingLeft = tr ? `${tr}em` : '';
    l.wTr = '';
    l.wFont = 0;
    if (form === 'line' && !l.glyphs.length) this.splitGlyphs(l);
    l.tx.classList.toggle('gl', form === 'line');
  }

  /** a line inscription's characters as separate spans, each measured once */
  private splitGlyphs(l: Label) {
    l.tx.textContent = '';
    l.el.style.fontSize = `${MEASURE}px`;
    for (const c of Array.from(l.text)) {
      const s = document.createElement('span');
      s.textContent = c;
      l.tx.appendChild(s);
      l.glyphs.push(s);
    }
    l.adv = l.glyphs.map((s) => s.offsetWidth || MEASURE);
  }

  /** the text's size at the measuring size in its current form, letter spacing excluded */
  private size(l: Label): [number, number] {
    const f = l.form as Form;
    let m = l.mw[f];
    if (!m) {
      l.el.style.fontSize = `${MEASURE}px`;
      l.tx.style.letterSpacing = '';
      l.tx.style.paddingLeft = '';
      m = [l.tx.offsetWidth || MEASURE * l.n, l.tx.offsetHeight || MEASURE * 1.3];
      const tr = TRACK[f];
      l.tx.style.letterSpacing = tr ? `${tr}em` : '';
      l.tx.style.paddingLeft = tr ? `${tr}em` : '';
      l.wFont = 0;
      l.mw[f] = m;
    }
    return m;
  }

  private fame(l: Label): number {
    return l.fame ?? this.fameOf(l.text);
  }

  place(ctx: FrameContext) {
    const w = innerWidth;
    const h = innerHeight;
    const now = ctx.now;
    const cam = this.engine.camera;
    const fov = (cam.fov * Math.PI) / 180;
    const pxPerRad = h / (2 * Math.tan(fov / 2));
    const screen = Math.min(w, h);
    const notes: Label[] = [];
    const ins: Label[] = [];
    // the weightiest candidate of each name: the same name never shows twice (e.g. a galaxy named at two scales)
    const best = new Map<string, number>();
    for (const l of this.labels) {
      l.cand = false;
      l.seen = false;
      if (!this.enabled) continue;
      l.pos(l.p);
      const d = l.p.distanceTo(cam.position);
      // a label not allowed any more still follows its object while it fades out
      const allowed = l.rule(ctx, d);
      if (!allowed && l.op <= 0) continue;
      const rPx = l.radius ? (d > l.radius ? (l.radius / Math.sqrt(d * d - l.radius * l.radius)) * pxPerRad : Infinity) : 0;
      const want: Form =
        l.shape === 'point'
          ? 'note'
          : l.shape === 'auto'
            ? autoForm(rPx, l.form === 'note' || !l.form ? 'note' : 'ins') === 'note'
              ? 'note'
              : 'area'
            : (l.shape as Form);
      // changing form: fade out in the old one first
      const form = l.form && want !== l.form && l.op > 0.02 ? l.form : want;
      if (form !== l.form) this.setForm(l, form);
      if (!this.locate(l, form, rPx, w, h, screen) || !allowed || form !== want) continue;
      if (l.minPx && rPx < l.minPx) continue;
      let hidden = false;
      for (const o of this.occluders) if (o(l.p, d)) hidden = true;
      if (hidden) continue;
      const emph = this.emphasis.has(l.text);
      l.wt = (l.pr ?? 4) + 2 * this.fame(l) + (emph ? EMPH : 0) + (l.on ? KEEP : 0);
      if (emph && form !== 'note') l.alpha = Math.min(1, l.alpha * 1.2 + 0.1);
      l.cand = true;
      if ((best.get(l.text) ?? -Infinity) < l.wt) best.set(l.text, l.wt);
      (form === 'note' ? notes : ins).push(l);
    }
    const byWeight = (a: Label, b: Label) => b.wt - a.wt;
    notes.sort(byWeight);
    ins.sort(byWeight);
    const taken = new Set<string>();

    // notes: clear of each other and of the interface
    const reserved = this.reserved as Box[];
    const placed: Box[] = [];
    const per: Record<string, number> = {};
    let count = 0;
    // a new note starts with its text on screen: on the left of its marker where the right runs off the edge
    const onScreen = (b: Box) => b[0] >= 2 && b[1] >= 2 && b[2] <= w - 2 && b[3] <= h - 2;
    const covered = (b: Box) => {
      for (const q of reserved) if (overlaps(b, q)) return true;
      for (const q of placed) if (overlaps(b, q)) return true;
      return false;
    };
    for (const c of notes) {
      let box: Box | null = null;
      const k = c.kind || '';
      if (taken.has(c.text) || (best.get(c.text) ?? 0) > c.wt) {
        // another label of the same name is weightier
      } else if (c.on) {
        const b = this.noteBoxOf(c, c.side);
        if (!covered(inflate(b, -TOLERATE))) {
          c.blocked = -1;
          box = b;
        } else {
          if (c.blocked < 0) c.blocked = now;
          if (now - c.blocked < GRACE) box = b;
        }
      } else if (now - c.gave > COOLDOWN && count < this.max && !(this.perKind[k] && (per[k] || 0) >= this.perKind[k])) {
        for (const s of ['r', 'l'] as const) {
          const b = this.noteBoxOf(c, s);
          if (onScreen(b) && !covered(inflate(b, CLEAR))) {
            box = b;
            c.side = s;
            c.blocked = -1;
            break;
          }
        }
      }
      if (box) {
        placed.push(box);
        c.box = box;
        per[k] = (per[k] || 0) + 1;
        count++;
        taken.add(c.text);
      }
      this.accept(c, !!box, now);
    }

    // inscriptions: only a heavily overlapped one gives way to a weightier one
    const placedIns: Box[] = [];
    let countIns = 0;
    for (const c of ins) {
      if (c.fresh) this.placeLineAgain(c, placed.concat(placedIns));
      // a line name lying over several notes for a while fades out and settles again in a clearer place
      if (c.form === 'line' && c.on && now - c.moved > MOVE_AGAIN) {
        if (this.coveredGlyphs(c, placed) < 2) c.crowded = -1;
        else if (c.crowded < 0) c.crowded = now;
        else if (now - c.crowded > CROWDED) {
          c.crowded = -1;
          c.moveOn = true;
          c.moved = now;
        }
      }
      let ok = false;
      if (!(taken.has(c.text) || (best.get(c.text) ?? 0) > c.wt)) {
        let share = 0;
        for (const q of placedIns) share = Math.max(share, overlapShare(c.box, q));
        if (c.moveOn) {
          // fading out to move
        } else if (c.on) {
          if (share <= INS_SHOWN) {
            c.blocked = -1;
            ok = true;
          } else {
            if (c.blocked < 0) c.blocked = now;
            ok = now - c.blocked < GRACE;
          }
        } else ok = now - c.gave > COOLDOWN && share <= INS_NEW && countIns < this.maxIns && onScreen(c.box);
      }
      if (ok) {
        placedIns.push(c.box);
        countIns++;
        taken.add(c.text);
      }
      this.accept(c, ok, now);
    }

    this.lastBoxes = placed.concat(placedIns);
    // fade everything towards its target and write the DOM
    const dt = Math.min(0.05, ctx.dt || 0.016);
    let moving = false;
    for (const l of this.labels) {
      if (!l.cand) {
        l.on = false;
        l.target = 0;
        l.blocked = -1;
      }
      if (l.op !== l.target) {
        l.op = l.target > l.op ? Math.min(l.target, l.op + dt / FADE_IN) : Math.max(l.target, l.op - dt / FADE_OUT);
        moving = true;
      }
      // no position this frame (behind the camera, switched off): out at once
      if (!l.seen) l.op = 0;
      this.write(l);
    }
    if (moving) this.engine.dirty();
  }

  /** a candidate accepted or not; one that was shown and is not any more has given way (to another label) */
  private accept(l: Label, ok: boolean, now: number) {
    if (l.on && !ok && !l.moveOn) l.gave = now;
    l.on = ok;
    l.target = ok ? (l.form === 'note' ? 1 : l.alpha) : 0;
    if (!ok) l.blocked = -1;
  }

  private noteBoxOf(l: Label, side: Side): Box {
    const [mw, mh] = this.size(l);
    const k = l.font / MEASURE;
    return noteBox(l.sx, l.sy, mw * k, mh * k, side);
  }

  /**
   * Where a label goes this frame in its form: screen place, font size, box, opacity of an inscription. False when it
   * cannot show (behind the camera, its anchor off screen, too small or too large); its position is still updated
   * where known, so that a label fading out follows its object.
   */
  private locate(l: Label, form: Form, rPx: number, w: number, h: number, screen: number): boolean {
    const tier = l.tier ?? 3;
    if (form === 'line') return this.locateLine(l, w, h);
    const front = this.project(l.p, this.tmp, w, h);
    if (!front) return false;
    l.seen = true;
    l.sx = this.tmp.x;
    l.sy = this.tmp.y;
    if (form === 'note') {
      l.font = NOTE_PX[tier] + (this.fame(l) >= 4 ? 1 : 0);
      // the anchor on screen; the text may run off the edge
      return l.sx >= 0 && l.sx <= w && l.sy >= 0 && l.sy <= h;
    }
    const [mw, mh] = this.size(l);
    const tr = TRACK[form];
    if (form === 'area') {
      // on a small screen the largest sizes are not reached: 4.5% of its shorter side at most
      const [min, max] = AREA_PX[tier];
      const fit = inscriptionFit(rPx, l.n, tr, min, Math.max(min, Math.min(max, 0.045 * screen)), screen);
      if (!fit) return false;
      l.font = fit.size;
      l.alpha = fit.alpha;
      if (l.at === 'top') l.sy -= 0.8 * rPx;
    } else {
      l.font = SKY_PX[tier];
      l.alpha = ALPHA.sky;
    }
    const k = l.font / MEASURE;
    const tw = mw * k + (l.n + 1) * tr * l.font;
    l.box = centredBox(l.sx, l.sy, tw, mh * k);
    // the name's centre on screen
    return l.sx >= 0 && l.sx <= w && l.sy >= 0 && l.sy <= h;
  }

  /** a line inscription: its characters along the visible part of the curve, where it was set before if still there */
  private locateLine(l: Label, w: number, h: number): boolean {
    const path = l.path;
    if (!path) return false;
    const n = path.n;
    if (!l.lx || l.lx.length < n) {
      l.lx = new Float32Array(n);
      l.ly = new Float32Array(n);
    }
    const xs = l.lx;
    const ys = l.ly as Float32Array;
    for (let i = 0; i < n; i++) {
      path.at(i, this.q);
      const f = this.project(this.q, this.tmp, w, h);
      const x = this.tmp.x;
      const y = this.tmp.y;
      this.ok[i] = f && x > -0.5 * w && x < 1.5 * w && y > -0.5 * h && y < 1.5 * h;
      xs[i] = x;
      ys[i] = y;
    }
    const tier = l.tier ?? 3;
    l.font = LINE_PX[tier];
    l.alpha = ALPHA.line;
    const k = l.font / MEASURE;
    const tr = TRACK.line * l.font;
    l.ladv = l.adv.map((a) => a * k + tr);
    l.runs = pathRuns(xs, ys, this.ok, n);
    l.fresh = false;
    // moving on: once faded out, its old place is given up
    if (l.moveOn && l.op <= 0.01) {
      l.moveOn = false;
      l.u = Number.NaN;
    }
    let ok = false;
    let laid = false;
    if (!Number.isNaN(l.u)) {
      laid = this.layLine(l, l.u);
      if (laid) {
        const g = l.gl[l.gl.length >> 1];
        ok = g.x >= 0 && g.x <= w && g.y >= 0 && g.y <= h;
      }
    }
    // its place gone: once faded out, a new place, nearest the screen's centre (taken again once the notes of this
    // frame are placed, see placeLineAgain)
    if (!ok && l.op <= 0.01) {
      const u = this.bestLinePlace(l, w, h, this.lastBoxes);
      laid = false;
      l.flip = false;
      if (!Number.isNaN(u) && this.layLine(l, u)) {
        l.u = u;
        laid = ok = l.fresh = true;
      }
    }
    if (!laid) return false;
    l.seen = true;
    this.lineBox(l);
    return ok;
  }

  private bestLinePlace(l: Label, w: number, h: number, avoid: Box[]): number {
    const total = l.ladv.reduce((a, b) => a + b, 0);
    const view: Box = [0.08 * w, 0.08 * h, 0.92 * w, 0.92 * h];
    return bestPlace(l.lx as Float32Array, l.ly as Float32Array, l.runs, total, w / 2, h / 2, view, avoid);
  }

  /** set a line's characters at path parameter u; false when it does not fit there */
  private layLine(l: Label, u: number): boolean {
    const xs = l.lx as Float32Array;
    const ys = l.ly as Float32Array;
    const r = l.runs.find((q) => !Number.isNaN(runLength(q, u)));
    if (!r) return false;
    const d = runLength(r, u);
    const total = l.ladv.reduce((a, b) => a + b, 0);
    l.flip = readsFlipped(xs, ys, r, d, total, l.flip);
    return glyphsAlong(xs, ys, r, d, l.ladv, l.flip, l.gl) !== null;
  }

  /** a line taking a new place this frame: choose again, now keeping off the notes and inscriptions already placed */
  private placeLineAgain(l: Label, avoid: Box[]) {
    const u = this.bestLinePlace(l, innerWidth, innerHeight, avoid);
    if (Number.isNaN(u) || u === l.u) return;
    const flip = l.flip;
    l.flip = false;
    if (this.layLine(l, u)) {
      l.u = u;
      this.lineBox(l);
    } else {
      l.flip = flip;
      this.layLine(l, l.u);
    }
  }

  /** how many of a line name's characters lie under one of the boxes */
  private coveredGlyphs(l: Label, boxes: Box[]): number {
    const hh = l.font * 0.5;
    let n = 0;
    for (const g of l.gl) {
      const b: Box = [g.x - hh, g.y - hh, g.x + hh, g.y + hh];
      for (const q of boxes)
        if (overlaps(b, q)) {
          n++;
          break;
        }
    }
    return n;
  }

  private lineBox(l: Label) {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    const hh = l.font * 0.7;
    for (const g of l.gl) {
      x0 = Math.min(x0, g.x - hh);
      y0 = Math.min(y0, g.y - hh);
      x1 = Math.max(x1, g.x + hh);
      y1 = Math.max(y1, g.y + hh);
    }
    l.box = [x0, y0, x1, y1];
    const m = l.gl[l.gl.length >> 1];
    l.sx = m.x;
    l.sy = m.y;
  }

  /** write a label's place, size and opacity (DOM writes only on change) */
  private write(l: Label) {
    const op = Math.round(l.op * 100) / 100;
    if (op !== l.wOp) {
      l.el.style.opacity = String(op);
      l.wOp = op;
    }
    if (op <= 0) return;
    const f = Math.round(l.font * 2) / 2;
    if (f !== l.wFont) {
      l.el.style.fontSize = `${f}px`;
      l.wFont = f;
    }
    if (l.form === 'line') {
      if (l.wTr !== 'line') {
        l.el.style.transform = '';
        l.wTr = 'line';
      }
      for (let k = 0; k < l.glyphs.length; k++) {
        const g = l.gl[k];
        if (g)
          l.glyphs[k].style.transform =
            `translate(${g.x.toFixed(1)}px,${g.y.toFixed(1)}px) rotate(${g.a.toFixed(3)}rad) translate(-50%,-50%)`;
      }
      return;
    }
    const tr = `translate(${l.sx.toFixed(1)}px,${l.sy.toFixed(1)}px)`;
    if (tr !== l.wTr) {
      l.el.style.transform = tr;
      l.wTr = tr;
    }
    if (l.form === 'note' && l.side !== l.wSide) {
      l.el.classList.toggle('s-l', l.side === 'l');
      l.wSide = l.side;
    }
  }
}
