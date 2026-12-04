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
    this.max = engine.isMobile ? 9 : 15;
    this.perKind = { star: engine.isMobile ? 5 : 7, neb: engine.isMobile ? 3 : 4, body: engine.isMobile ? 7 : 12 };
  }

  add(spec: LabelSpec): Label {
    const el = document.createElement('div');
    el.className = `lb ${spec.kind || ''} ${spec.className || ''}`;
    el.textContent = spec.text;
    const l: Label = { ...spec, el, vis: null, sx: 0, sy: 0, sc: 0, wpx: 0, p: new Vector3() };
    if (spec.go) {
      el.classList.add('go');
      el.title = `飞到${spec.text}`;
      el.setAttribute('role', 'button');
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        spec.go?.();
      });
    }
    this.el.appendChild(el);
    this.labels.push(l);
    return l;
  }

  /** solid bodies that hide the labels behind them: (label position, its distance) -> hidden */
  readonly occluders: ((p: Vector3, d: number) => boolean)[] = [];

  private hide(l: Label) {
    if (l.vis !== false) {
      l.el.style.opacity = '0';
      l.el.style.pointerEvents = 'none';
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
    const boxes: number[][] = [];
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
      let hit = boxes.length >= this.max;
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
        c.el.style.pointerEvents = c.go ? 'auto' : 'none';
        c.vis = true;
      }
    }
  }
}
