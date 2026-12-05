// One scheduler for all labels. A label is a candidate when its rule allows it and it is in view; candidates are then
// taken by priority (plus a bonus for those already shown, so labels do not flicker), skipping any that would overlap
// one already placed, up to a maximum number on screen, and a maximum per kind.
import { Vector3 } from 'three';
import type { Engine, FrameContext } from '../render/engine';

export interface LabelSpec {
  text: string;
  /** position in render space, recomputed every frame */
  pos: (out: Vector3) => Vector3;
  /** may it show at all (scale, settings)? `d` is the camera's distance to the label */
  rule: (ctx: FrameContext, d: number) => boolean;
  pr?: number;
  kind?: string;
  /** clicking flies there */
  go?: () => void;
  className?: string;
}

interface Label extends LabelSpec {
  el: HTMLDivElement;
  vis: boolean | null;
  sx: number;
  sy: number;
  sc: number;
  wpx: number;
  p: Vector3;
}

export class LabelLayer {
  private labels: Label[] = [];
  private tmp = new Vector3();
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
      const w = l.wpx || l.el.offsetWidth || 70;
      if (px < l.sx - 6 - slop || px > l.sx + w + slop || py < l.sy - 9 - slop || py > l.sy + 9 + slop) continue;
      if (!best || (l.pr || 0) > (best.pr || 0)) best = l;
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
    const el = document.createElement('div');
    el.className = `lb ${spec.kind || ''} ${spec.className || ''}`;
    el.textContent = spec.text;
    const l: Label = { ...spec, el, vis: null, sx: 0, sy: 0, sc: 0, wpx: 0, p: new Vector3() };
    if (spec.go) {
      el.classList.add('go');
    }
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
    const cand: Label[] = [];
    for (const l of this.labels) {
      l.pos(l.p);
      const d = l.p.distanceTo(cam.position);
      let ok = l.rule(ctx, d);
      if (ok) {
        // in front of the camera (view-space z < 0; the projection's z carries no depth, see engine.ts)
        this.tmp.copy(l.p).applyMatrix4(cam.matrixWorldInverse);
        ok = this.tmp.z < 0;
        this.tmp.applyMatrix4(cam.projectionMatrix);
        ok &&= Math.abs(this.tmp.x) < 1.02 && Math.abs(this.tmp.y) < 1.02;
      }
      if (ok) for (const o of this.occluders) if (o(l.p, d)) ok = false;
      if (!ok) {
        this.hide(l);
        continue;
      }
      l.sx = ((this.tmp.x + 1) / 2) * w;
      l.sy = ((1 - this.tmp.y) / 2) * h;
      l.sc = (l.pr ?? 4) + (l.vis ? 1.5 : 0);
      cand.push(l);
    }
    cand.sort((a, b) => b.sc - a.sc);
    const boxes: number[][] = [...this.reserved];
    const nRes = boxes.length;
    const per: Record<string, number> = {};
    for (const c of cand) {
      const k = c.kind || '';
      if (this.perKind[k] && (per[k] || 0) >= this.perKind[k]) {
        this.hide(c);
        continue;
      }
      if (!c.wpx) c.wpx = c.el.offsetWidth || 70;
      const x0 = c.sx - 6;
      const x1 = c.sx + c.wpx + 6;
      const y0 = c.sy - 11;
      const y1 = c.sy + 11;
      let hit = boxes.length - nRes >= this.max;
      for (let j = 0; !hit && j < boxes.length; j++) {
        const q = boxes[j];
        hit = x0 < q[2] && x1 > q[0] && y0 < q[3] && y1 > q[1];
      }
      if (hit) {
        this.hide(c);
        continue;
      }
      boxes.push([x0, y0, x1, y1]);
      per[k] = (per[k] || 0) + 1;
      c.el.style.transform = `translate(${c.sx.toFixed(1)}px,${c.sy.toFixed(1)}px) translateY(-50%)`;
      if (!c.vis) {
        c.el.style.opacity = '1';
        c.vis = true;
      }
    }
  }
}
