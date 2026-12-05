// Two ways to move (ported from the Gaia and cosmic-web pages) and camera flights across scales.
//
// 沙盘 (orbit): OrbitControls around a centre; double-click picks a new centre at the depth of what is under the cursor.
//   A vertical drag may carry the camera over the poles (FreeOrbit below).
// 漫游 (fly): first-person flight without roll; the speed follows the scale of the place (a fraction of the distance to
//   the nearest landmark per second), so one can drift among planets and still cross the Galaxy in seconds.
// Flights: the zoom is interpolated in log-distance; when the destination is far compared with both the start and end
// distances, the path first rises (zooms out) and comes down again; the centre moves at a constant screen speed, which
// means most of its travel happens while the view is wide (the idea of van Wijk & Nuij 2003).
import { Quaternion, Spherical, Vector3 } from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { D2R, smoothstep } from '../core/units';
import type { Engine } from '../render/engine';

// Three's declarations omit the internal hooks called by its wheel, mouse and touch handlers.
declare module 'three/examples/jsm/controls/OrbitControls.js' {
  interface OrbitControls {
    _dollyIn(scale: number): void;
    _dollyOut(scale: number): void;
  }
}

export type NavMode = 'orbit' | 'fly';

/** the reader asked the system for less motion: views are reached at once instead of by a flight */
export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

const qP = new Quaternion();
const vR = new Vector3();
const vO = new Vector3();

/**
 * OrbitControls that can pass over the poles. OrbitControls keeps the polar angle between 0 and 180°, so a vertical
 * drag stops at the pole; here it turns the camera, and its up direction with it, about the camera's horizontal axis.
 * The horizontal drag still turns about the (now tilted) up direction; a new view sets the up direction again.
 */
class FreeOrbit extends OrbitControls {
  /** told the new up direction after a vertical turn (the navigator keeps OrbitControls' frame in step) */
  onUp: (up: Vector3) => void = () => {};
  /** adjust the actual radius multiplier before OrbitControls applies it */
  onDolly: (factor: number) => number = (factor) => factor;
  private pitchV = 0;

  override _dollyIn(scale: number) {
    super._dollyIn(this.onDolly(scale));
  }

  override _dollyOut(scale: number) {
    // Three divides by this value. Pinching can call this hook in either direction.
    super._dollyOut(1 / this.onDolly(1 / scale));
  }

  // replaces OrbitControls' own (which changes the clamped polar angle); called by its mouse, touch and keys handlers
  _rotateUp(angle: number) {
    this.pitchV += angle;
  }

  /** turn over the top (angle > 0: the camera rises), at once */
  pitchBy(angle: number) {
    this.turn(angle);
  }

  private turn(a: number) {
    const cam = this.object;
    vR.set(1, 0, 0).applyQuaternion(cam.quaternion);
    qP.setFromAxisAngle(vR, -a);
    vO.copy(cam.position).sub(this.target).applyQuaternion(qP);
    cam.position.copy(this.target).add(vO);
    this.onUp(vO.copy(cam.up).applyQuaternion(qP));
  }

  update(deltaTime?: number | null): boolean {
    let moved = false;
    if (Math.abs(this.pitchV) > 1e-6) {
      const a = this.enableDamping ? this.pitchV * this.dampingFactor : this.pitchV;
      this.pitchV -= a;
      this.turn(a);
      moved = true;
    } else this.pitchV = 0;
    return super.update(deltaTime) || moved;
  }
}

export interface ViewSpec {
  /** anchor the target is given relative to ('gc', 'sun', 'earth', ...) */
  anchor: string;
  /** centre of the view relative to the anchor (pc) */
  target: [number, number, number];
  /** camera offset from the centre (pc) */
  cam: [number, number, number];
  fly?: boolean;
  /** keep riding along with the anchor afterwards (planets) */
  follow?: boolean;
  /** up direction of the orbit controls (defaults to the north Galactic pole) */
  up?: [number, number, number];
}

interface Tween {
  t0: Vector3;
  c0: Vector3;
  t1: () => Vector3;
  dir1: Vector3;
  r1: number;
  s: number;
  d: number;
  L0: number;
  L1: number;
  h: number;
  g: Float64Array;
  /** the up direction turns smoothly from up0 to up1 during the flight (Galactic <-> supergalactic frame) */
  up0: Vector3;
  up1: Vector3;
}

const MOVE = new Set([
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'KeyA',
  'KeyD',
  'KeyW',
  'KeyS',
  'KeyQ',
  'KeyE',
  'Equal',
  'Minus',
  'NumpadAdd',
  'NumpadSubtract',
]);
const SPEEDKEY: Record<string, number> = { Equal: 1, NumpadAdd: 1, Minus: -1, NumpadSubtract: -1 };
const Y = new Vector3(0, 1, 0);
const X = new Vector3(1, 0, 0);
// scratch quaternions for the per-frame flight maths
const qA = new Quaternion();
const qB = new Quaternion();

function typing(e: KeyboardEvent): boolean {
  const t = e.target as HTMLElement | null;
  if (!t?.closest) return false;
  return !!(
    t.closest('select,textarea,dialog,input[type=range]') ||
    (t.matches('input') && !/checkbox|radio/.test((t as HTMLInputElement).type))
  );
}

export class Navigator {
  readonly controls: FreeOrbit;
  mode: NavMode = 'orbit';
  lvl = 0;
  joy: [number, number] = [0, 0];
  spin = false;
  touch = matchMedia('(pointer:coarse)').matches;
  readonly vel = new Vector3();
  private held: Record<string, boolean> = {};
  private tween: Tween | null = null;
  private lookTween: { s: number; q0: Quaternion; q1: Quaternion } | null = null;
  /** the camera's orientation while flying: turned about its own axes, so there is no pole to get stuck at */
  private look = new Quaternion();
  /** the view scale while flying: carried over from orbiting, so switching changes nothing on screen; while moving it
   * eases (by the distance flown) towards twice the distance to the nearest landmark */
  private flyS = 1;
  private drag: {
    p: Record<number, { x: number; y: number }>;
    n: number;
    d0: number;
    t0?: { x: number; y: number; s: number } | null;
    tap?: { x: number; y: number; s: number } | null;
    lastDbl?: number;
  } = {
    p: {},
    n: 0,
    d0: 0,
  };
  /** vertical field of view (degrees): one for both modes, so switching never zooms */
  fovDeg = 60;
  private listeners = new Set<() => void>();
  private vF = new Vector3();
  private vR = new Vector3();
  private vD = new Vector3();
  private vSun = new Vector3();
  private up = new Vector3(0, 1, 0);
  private kbSph = new Spherical();
  private kbOff = new Vector3();
  private kbV = new Vector3();
  private onTweenEnd: (() => void) | null = null;

  constructor(readonly engine: Engine) {
    const cam = engine.camera;
    const c = new FreeOrbit(cam, engine.canvas);
    c.onUp = (u) => this.setUp(u);
    c.onDolly = (factor) => (factor > 0 && Number.isFinite(factor) ? Math.exp(this.orbitZoomDelta(Math.log(factor))) : 1);
    c.enableDamping = true;
    c.dampingFactor = 0.08;
    c.rotateSpeed = 0.6;
    c.zoomSpeed = 1.15;
    c.minDistance = 1e-13;
    c.maxDistance = 6e10;
    c.screenSpacePanning = true;
    c.addEventListener('change', engine.dirty);
    c.addEventListener('start', () => {
      this.tween = null;
    });
    this.controls = c;
    const cv = engine.canvas;
    addEventListener('keydown', this.keydown);
    addEventListener('keyup', this.keyup);
    addEventListener('blur', this.blur);
    cv.addEventListener('pointerdown', this.pdown);
    cv.addEventListener('pointermove', this.pmove);
    cv.addEventListener('pointerup', this.pup);
    cv.addEventListener('pointercancel', this.pup);
    cv.addEventListener('dblclick', this.dbl);
    cv.addEventListener('wheel', this.wheel, { passive: false });
  }

  dispose() {
    removeEventListener('keydown', this.keydown);
    removeEventListener('keyup', this.keyup);
    removeEventListener('blur', this.blur);
    this.controls.dispose();
  }

  subscribe(f: () => void): () => void {
    this.listeners.add(f);
    return () => this.listeners.delete(f);
  }

  private emit() {
    for (const f of this.listeners) f();
  }

  get flying(): boolean {
    return !!this.tween;
  }

  /** characteristic scale of the view (pc) */
  scale(): number {
    const cam = this.engine.camera.position;
    if (this.mode === 'fly' && !this.tween) return Math.max(1e-14, this.flyS);
    return Math.max(1e-14, cam.distanceTo(this.controls.target));
  }

  /** when the origin moves by `delta` (pc), everything held in render space moves with it */
  shift(delta: Vector3) {
    this.engine.camera.position.add(delta);
    this.controls.target.add(delta);
    if (this.tween) {
      this.tween.t0.add(delta);
      this.tween.c0.add(delta);
    }
    if (this.slide) {
      this.slide.from.add(delta);
      this.slide.to.add(delta);
    }
    this.engine.camera.updateMatrixWorld();
  }

  setUp(u: Vector3) {
    this.up.copy(u).normalize();
    this.engine.camera.up.copy(this.up);
    const c = this.controls as unknown as { _quat: Quaternion; _quatInverse: Quaternion };
    c._quat.setFromUnitVectors(this.up, Y);
    c._quatInverse.copy(c._quat).invert();
    this.engine.dirty();
  }

  private solarSpeedFactor(): number {
    // About a third of the response within 2 AU, blending to full response at 1 pc.
    const dSun = this.engine.anchorLocal('sun', this.vSun).distanceTo(this.engine.camera.position);
    return 0.35 + 0.65 * smoothstep(-5, 0, Math.log10(Math.max(dSun, 1e-12)));
  }

  flySpeed(): number {
    return Math.min(3e10, Math.max(1e-13, 0.4 * this.solarSpeedFactor() * this.engine.nearestLandmark())) * 2 ** this.lvl;
  }

  private focusR(): number {
    return Math.min(2e10, Math.max(1e-13, 0.8 * this.engine.nearestLandmark()));
  }

  private fwd(v: Vector3): Vector3 {
    return v.set(0, 0, -1).applyQuaternion(this.look);
  }

  /** turn the view about the camera's own up (yaw) and right (pitch) axes */
  private turn(yaw: number, pitch: number) {
    this.look.multiply(qA.setFromAxisAngle(Y, yaw)).multiply(qB.setFromAxisAngle(X, pitch)).normalize();
  }

  private syncYawPitch() {
    this.look.copy(this.engine.camera.quaternion);
  }

  private applyYawPitch() {
    this.engine.camera.quaternion.copy(this.look);
  }

  setMode(m: NavMode) {
    if (m === this.mode) return;
    const s0 = this.scale();
    this.mode = m;
    if (m === 'fly') {
      this.flyS = s0;
      this.syncYawPitch();
      this.vel.set(0, 0, 0);
      this.controls.enabled = false;
    } else {
      this.lookTween = null;
      // keep the roll the flight ended with: the orbit controls take the camera's current up
      this.engine.camera.up.set(0, 1, 0).applyQuaternion(this.look);
      this.controls.target.copy(this.engine.camera.position).add(this.fwd(this.vF).multiplyScalar(this.flyS));
      this.controls.enabled = true;
    }
    this.engine.dirty();
    this.emit();
  }

  speedStep(d: number) {
    this.lvl = Math.max(-6, Math.min(6, this.lvl + d));
    this.emit();
  }

  setSpin(on: boolean) {
    this.spin = on;
    this.controls.autoRotate = on;
    this.controls.autoRotateSpeed = 0.35;
    this.engine.dirty();
    this.emit();
  }

  /** fly so that `targetFn()` (render space, re-evaluated during the flight) ends up at distance R in direction dir */
  flyTo(targetFn: () => Vector3, R: number, dir?: Vector3, onEnd?: () => void) {
    const cam = this.engine.camera;
    const t0 = this.controls.target.clone();
    const c0 = cam.position.clone();
    if (this.mode === 'fly') t0.copy(c0).add(this.fwd(this.vF).multiplyScalar(this.focusR()));
    const T1 = targetFn();
    const d1 = (dir ? dir.clone() : c0.clone().sub(T1)).normalize();
    if (!Number.isFinite(d1.x) || d1.lengthSq() < 0.5) d1.copy(Y);
    const r0 = Math.max(1e-14, c0.distanceTo(t0));
    const r1 = Math.max(1e-14, R);
    const L0 = Math.log(r0);
    const L1 = Math.log(r1);
    const dist = T1.distanceTo(t0);
    const Lp = Math.log(Math.max(dist * 1.2, 1e-14));
    const h = Lp > Math.max(L0, L1) + Math.log(1.5) ? Lp - (L0 + L1) / 2 : 0;
    const tw: Tween = {
      t0,
      c0,
      t1: targetFn,
      dir1: d1,
      r1,
      s: performance.now(),
      d: 0,
      L0,
      L1,
      h,
      g: new Float64Array(65),
      up0: this.up.clone(),
      up1: this.up.clone(),
    };
    // target progress: proportional to the distance flown so far at the current zoom (constant screen speed)
    let acc = 0;
    tw.g[0] = 0;
    for (let i = 1; i <= 64; i++) {
      const e0 = (i - 1) / 64;
      const e1 = i / 64;
      acc += (Math.exp(this.logR(tw, e0)) + Math.exp(this.logR(tw, e1))) / 2;
      tw.g[i] = acc;
    }
    for (let i = 0; i <= 64; i++) tw.g[i] /= acc || 1;
    const decades = Math.abs(L1 - L0) / Math.LN10 + (2 * h) / Math.LN10;
    tw.d = Math.min(8000, Math.max(1800, 1500 + 380 * decades));
    this.tween = tw;
    this.onTweenEnd = onEnd ?? null;
    this.lookTween = null;
    this.vel.set(0, 0, 0);
    this.engine.dirty();
  }

  private logR(t: Tween, e: number): number {
    return t.L0 + (t.L1 - t.L0) * e + t.h * 4 * e * (1 - e);
  }

  /** go to a view: the anchor-relative target and camera offset are converted to render space */
  goView(v: ViewSpec, instant = false, onEnd?: () => void) {
    const e = this.engine;
    instant ||= reducedMotion();
    e.follow = v.follow ? v.anchor : null;
    const up1 = v.up ? new Vector3(...v.up).normalize() : Y.clone();
    const off = new Vector3(...v.cam);
    const fit = this.fitK();
    const tFn = () => e.anchorLocal(v.anchor, new Vector3()).add(new Vector3(...v.target));
    if (v.fly) this.setMode('fly');
    else this.setMode('orbit');
    const R = off.length() * (v.fly ? 1 : fit);
    if (instant) {
      this.setUp(up1);
      const t = tFn();
      this.controls.target.copy(t);
      e.camera.position.copy(t).add(off.clone().normalize().multiplyScalar(R));
      e.camera.lookAt(t);
      if (this.mode === 'fly') {
        this.syncYawPitch();
        this.applyYawPitch();
      }
      this.tween = null;
      e.dirty();
      onEnd?.();
      return;
    }
    if (v.fly) {
      // fly views: the camera ends at target + cam, looking at the target
      this.flyTo(tFn, off.length(), off, onEnd);
    } else this.flyTo(tFn, R, off, onEnd);
    if (this.tween) this.tween.up1 = up1;
  }

  /** pull back on portrait screens */
  fitK(): number {
    const a = innerWidth / innerHeight;
    return a < 1.2 ? (1.2 / a) ** 0.75 : 1;
  }

  private stepTween(now: number): boolean {
    const tw = this.tween;
    if (!tw) return false;
    const u = Math.min(1, (now - tw.s) / tw.d);
    const e = u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2;
    const k = e * 64;
    const i = Math.min(63, Math.floor(k));
    const g = tw.g[i] + (tw.g[i + 1] - tw.g[i]) * (k - i);
    const T1 = tw.t1();
    const tg = tw.t0.clone().lerp(T1, g);
    const d0 = tw.c0.clone().sub(tw.t0).normalize();
    const dir = d0.lerp(tw.dir1, e);
    if (dir.lengthSq() < 1e-8) dir.copy(this.up);
    dir.normalize();
    const r = Math.exp(this.logR(tw, e));
    this.controls.target.copy(tg);
    const cam = this.engine.camera;
    cam.position.copy(tg).add(dir.multiplyScalar(r));
    cam.up.copy(tw.up0).lerp(tw.up1, e).normalize();
    cam.lookAt(tg);
    if (this.mode === 'fly') this.syncYawPitch();
    if (u >= 1) {
      this.tween = null;
      if (!tw.up1.equals(this.up)) {
        this.setUp(tw.up1);
        if (this.mode === 'fly') this.syncYawPitch();
      }
      const f = this.onTweenEnd;
      this.onTweenEnd = null;
      f?.();
      this.emit();
    }
    return true;
  }

  update(dt: number, now: number): boolean {
    const cam = this.engine.camera;
    let moving = this.stepTween(now);
    let changed = false;
    if (this.mode === 'fly') changed = this.flyUpdate(dt, now);
    else {
      moving = this.keyMove(dt) || moving;
      if (this.tween) this.cancelZoomSlide();
      if (this.slide) {
        const k = Math.min(1, (now - this.slide.s) / 350);
        this.controls.target.lerpVectors(this.slide.from, this.slide.to, k * k * (3 - 2 * k));
        if (k >= 1) this.slide = null;
        moving = true;
      }
      this.updateOrbitLimit();
      if (!this.tween) changed = this.controls.update() || this.controls.autoRotate;
    }
    const fov = this.fovDeg;
    if (Math.abs(cam.fov - fov) > 0.02) {
      cam.fov += (fov - cam.fov) * (1 - Math.exp(-dt * 5));
      cam.updateProjectionMatrix();
      moving = true;
    }
    return moving || changed;
  }

  private keyMove(dt: number): boolean {
    const h = this.held;
    const x = (h.ArrowLeft || h.KeyA ? 1 : 0) - (h.ArrowRight || h.KeyD ? 1 : 0);
    const v = (h.ArrowUp || h.KeyW ? 1 : 0) - (h.ArrowDown || h.KeyS ? 1 : 0);
    const z = (h.Equal || h.NumpadAdd || h.KeyE ? 1 : 0) - (h.Minus || h.NumpadSubtract || h.KeyQ ? 1 : 0);
    if (!x && !v && !z) return false;
    const cam = this.engine.camera;
    const c = this.controls;
    this.kbOff.copy(cam.position).sub(c.target);
    if (h.shift && (x || v)) {
      const r = this.kbOff.length() * 0.7 * dt;
      this.kbV.setFromMatrixColumn(cam.matrix, 0).multiplyScalar(-x * r);
      c.target.add(this.kbV);
      cam.position.add(this.kbV);
      this.kbV.setFromMatrixColumn(cam.matrix, 1).multiplyScalar(v * r);
      c.target.add(this.kbV);
      cam.position.add(this.kbV);
    } else if (x || v) {
      const q = new Quaternion().setFromUnitVectors(this.up, Y);
      this.kbOff.applyQuaternion(q);
      this.kbSph.setFromVector3(this.kbOff);
      this.kbSph.theta += x * 1.3 * dt;
      this.kbOff.setFromSpherical(this.kbSph).applyQuaternion(q.invert());
      cam.position.copy(c.target).add(this.kbOff);
      if (v) {
        cam.lookAt(c.target);
        c.pitchBy(v * 1.1 * dt);
      }
    }
    if (z) {
      const delta = this.orbitZoomDelta(-z * 1.4 * dt);
      this.kbOff.copy(cam.position).sub(c.target);
      const len = Math.min(c.maxDistance, Math.max(c.minDistance, this.kbOff.length() * Math.exp(delta)));
      cam.position.copy(c.target).add(this.kbOff.setLength(len));
    }
    cam.lookAt(c.target);
    return true;
  }

  private flyUpdate(dt: number, now: number): boolean {
    const h = this.held;
    let act = false;
    if (this.tween) {
      // a flight to somewhere: the scale is that of the flight, and stays so afterwards
      this.flyS = Math.max(1e-14, this.engine.camera.position.distanceTo(this.controls.target));
      return true;
    }
    if (this.lookTween) {
      const lt = this.lookTween;
      const u = Math.min(1, (now - lt.s) / 700);
      const e = 1 - (1 - u) ** 3;
      this.look.slerpQuaternions(lt.q0, lt.q1, e);
      if (u >= 1) this.lookTween = null;
      act = true;
    }
    const mx = (h.KeyD ? 1 : 0) - (h.KeyA ? 1 : 0) + this.joy[0];
    const my = (h.KeyE ? 1 : 0) - (h.KeyQ ? 1 : 0);
    const mz = (h.KeyW ? 1 : 0) - (h.KeyS ? 1 : 0) - this.joy[1];
    const ty = (h.ArrowLeft ? 1 : 0) - (h.ArrowRight ? 1 : 0);
    const tp = (h.ArrowUp ? 1 : 0) - (h.ArrowDown ? 1 : 0);
    const input = mx || my || mz || ty || tp || this.drag.n;
    if (ty || tp) {
      this.turn(ty * 1.1 * dt, tp * 0.9 * dt);
      act = true;
    }
    if (this.spin && !input && !this.lookTween) {
      // slow turn about the scene's up direction
      this.look.premultiply(qA.setFromAxisAngle(this.up, -0.035 * dt)).normalize();
      act = true;
    }
    const sp = this.flySpeed() * (h.shift ? 4 : 1);
    this.fwd(this.vF);
    this.vR.set(1, 0, 0).applyQuaternion(this.look);
    // up and down along the camera's own up
    this.vD.set(0, 1, 0).applyQuaternion(this.look).multiplyScalar(my).addScaledVector(this.vF, mz).addScaledVector(this.vR, mx);
    if (this.vD.lengthSq() > 1) this.vD.normalize();
    this.vel.lerp(this.vD.multiplyScalar(sp), 1 - Math.exp(-dt * 5));
    const cam = this.engine.camera;
    if (this.vel.lengthSq() < sp * sp * 1e-6) this.vel.set(0, 0, 0);
    else {
      cam.position.addScaledVector(this.vel, dt);
      const goal = Math.max(1e-14, this.engine.nearestLandmark() * 2);
      const k = 1 - Math.exp((-this.vel.length() * dt) / Math.max(this.flyS * 0.3, 1e-14));
      this.flyS = Math.exp(Math.log(this.flyS) + (Math.log(goal) - Math.log(this.flyS)) * k);
      act = true;
    }
    this.applyYawPitch();
    this.controls.target.copy(cam.position).addScaledVector(this.vF, this.flyS);
    if (act && now % 150 < 20) this.emit();
    return act || !!input;
  }

  private glide(k: number) {
    this.vel.addScaledVector(this.fwd(this.vF), this.flySpeed() * k);
    this.tween = null;
    this.engine.dirty();
  }

  private ray(x: number, y: number): Vector3 {
    const cam = this.engine.camera;
    return new Vector3((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1, 0.5).unproject(cam).sub(cam.position).normalize();
  }

  /** median distance of what is drawn within `rpx` pixels of the ray (0 if nothing) */
  pickDepth(dir: Vector3, rpx: number): number {
    const cam = this.engine.camera;
    const tan = (rpx * 2 * Math.tan((cam.fov * D2R) / 2)) / innerHeight;
    const ds: number[] = [];
    for (const m of this.engine.modules) m.pick?.(cam.position, dir, tan * tan, ds);
    if (ds.length < 3) return ds.length ? ds[0] : 0;
    ds.sort((a, b) => a - b);
    return ds[ds.length >> 1];
  }

  private zoomT = Number.NEGATIVE_INFINITY;
  /** the closest the orbit may come to its centre when following nothing (set by startZoomIn) */
  private minR = 1e-13;
  /** the orbit centre gliding onto what is looked at (see startZoomIn) */
  private slide: { s: number; from: Vector3; to: Vector3 } | null = null;
  private vT = new Vector3();

  private cancelZoomSlide() {
    if (!this.slide) return;
    this.slide = null;
    this.minR = 1e-13;
  }

  private updateOrbitLimit() {
    const e = this.engine;
    const f = e.follow;
    const radius = f && e.anchors.has(f) ? e.anchors.get(f).radius : 0;
    // A flight or a pan may have placed the camera closer than the last zoom limit.
    const dT = e.camera.position.distanceTo(this.controls.target);
    if (Number.isFinite(dT) && this.minR > dT) this.minR = Math.max(1e-13, dT);
    this.controls.minDistance = Math.max(radius * 1.15, this.minR);
  }

  private orbitZoomDelta(delta: number): number {
    if (delta === 0) return 0;
    if (delta < 0) this.startZoomIn();
    else this.cancelZoomSlide();
    this.updateOrbitLimit();
    return delta * this.solarSpeedFactor();
  }

  /** Orbit mode takes its centre for what is being looked at: the zoom heads for it, and the scale of the view (which
   * decides what is drawn) is the distance to it. Panning can leave it anywhere, also in empty space (an off-centre
   * pinch moves it too): then zooming in only closes in on nothing, past which the view could go on for tens of
   * powers of ten without anything changing on the screen, and all of them had to be zoomed back out. So at the start
   * of an inward zoom the centre is checked against what is drawn:
   * 1. something drawn near it (within a quarter of the viewing distance): it is what is looked at, nothing changes;
   * 2. else, what lies in the middle of the view becomes the centre, which glides onto it: a landmark (the Sun, a
   *    planet, the Galactic centre, a galaxy group) within about 60 px of the middle; or else the nearest star or
   *    galaxy within about 20 px, at most a hundred times farther than the centre was;
   * 3. the zoom stops at a tenth of how far the centre is from what is drawn (Engine.contentDistance: a body's
   *    surface, or a star or galaxy plus the closest approach that still shows something), never further out than the
   *    camera already is, so it does not jump. No zoom can sink into scales where nothing is drawn. */
  private startZoomIn() {
    const now = performance.now();
    const fresh = now - this.zoomT > 400;
    this.zoomT = now;
    // (following a body only carries the frame along with it: the centre is still checked)
    if (!fresh || this.mode === 'fly' || this.tween) return;
    const e = this.engine;
    const cam = e.camera.position;
    const t = this.controls.target;
    const dT = cam.distanceTo(t);
    if (!(dT > 0) || !Number.isFinite(dT)) return;
    let dc = e.contentDistance(t);
    if (dc > 0.25 * dT) {
      const dir = this.vD.copy(t).sub(cam).divideScalar(dT);
      let to = this.landmarkAt(dir, 60)?.pos ?? null;
      if (!to) {
        const D = this.nearestAlong(dir, 20);
        if (D > 0 && D < 100 * dT) {
          to = new Vector3();
          e.contentDistance(this.vT.copy(cam).addScaledVector(dir, D), to);
        }
      }
      if (to) {
        this.slide = { s: now, from: t.clone(), to };
        dc = e.contentDistance(to);
      }
      e.dirty();
    }
    this.minR = Math.max(1e-13, Math.min(dT, Number.isFinite(dc) ? 0.1 * dc : 1e-13));
    // a centre inside a body (the Sun's centre, say: its surface is then "0 away"): stop outside its surface
    const c = this.slide?.to ?? t;
    for (const l of e.landmarks()) if (l.r) this.minR = Math.max(this.minR, 1.15 * l.r - l.pos.distanceTo(c));
  }

  /** the landmark nearest to a direction from the camera, within `px` pixels of it */
  private landmarkAt(dir: Vector3, px: number): { pos: Vector3 } | null {
    const e = this.engine;
    const cam = e.camera.position;
    let bestTan = (px * 2 * Math.tan((e.camera.fov * D2R) / 2)) / innerHeight;
    let best: { pos: Vector3 } | null = null;
    for (const l of e.landmarks()) {
      const v = this.vT.copy(l.pos).sub(cam);
      const along = v.dot(dir);
      if (along <= 0) continue;
      const tn = Math.sqrt(Math.max(0, v.lengthSq() - along * along)) / along;
      if (tn < bestTan) {
        bestTan = tn;
        // landmarks are refilled on every call: keep a copy
        best = { pos: l.pos.clone() };
      }
    }
    return best;
  }

  /** the depth of the nearest thing drawn within `px` pixels of a direction from the camera (0 if none) */
  private nearestAlong(dir: Vector3, px: number): number {
    const cam = this.engine.camera;
    const tan = (px * 2 * Math.tan((cam.fov * D2R) / 2)) / innerHeight;
    const ds: number[] = [];
    for (const m of this.engine.modules) m.pick?.(cam.position, dir, tan * tan, ds);
    let d = Number.POSITIVE_INFINITY;
    for (const x of ds) if (x > 0 && x < d) d = x;
    return Number.isFinite(d) ? d : 0;
  }

  /** double click / tap: orbit -> that point becomes the centre and the camera moves in; fly -> turn to it */
  focusAt(x: number, y: number) {
    const r = this.ray(x, y);
    const cam = this.engine.camera;
    if (this.mode === 'fly') {
      // turn towards the clicked direction by the shortest rotation
      const q1 = new Quaternion().setFromUnitVectors(this.fwd(new Vector3()), r).multiply(this.look);
      this.lookTween = { s: performance.now(), q0: this.look.clone(), q1 };
    } else {
      const D = this.pickDepth(r, 9) || cam.position.distanceTo(this.controls.target);
      const t1 = cam.position.clone().addScaledVector(r, D);
      this.engine.follow = null;
      this.flyTo(() => t1.clone(), Math.max(1e-13, D * 0.55), r.clone().negate());
    }
    this.engine.dirty();
  }

  private keydown = (e: KeyboardEvent) => {
    if (typing(e) || e.metaKey || e.ctrlKey || e.altKey) return;
    if (this.mode === 'fly' && SPEEDKEY[e.code]) {
      e.preventDefault();
      this.speedStep(SPEEDKEY[e.code]);
      return;
    }
    if (MOVE.has(e.code)) {
      this.held[e.code] = true;
      this.held.shift = e.shiftKey;
      this.tween = null;
      this.lookTween = null;
      e.preventDefault();
      this.engine.dirty();
      return;
    }
    if (e.key === 'Shift') this.held.shift = true;
  };

  private keyup = (e: KeyboardEvent) => {
    delete this.held[e.code];
    this.held.shift = e.shiftKey;
  };

  private blur = () => {
    this.held = {};
  };

  private pinchD(): number {
    const k = Object.keys(this.drag.p).map(Number);
    const a = this.drag.p[k[0]];
    const b = this.drag.p[k[1]];
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  private pdown = (e: PointerEvent) => {
    if (e.pointerType === 'touch' && !this.touch) {
      this.touch = true;
      this.emit();
    }
    if (e.pointerType !== 'mouse') this.drag.t0 = { x: e.clientX, y: e.clientY, s: performance.now() };
    if (this.mode !== 'fly') {
      this.cancelZoomSlide();
      return;
    }
    try {
      this.engine.canvas.setPointerCapture(e.pointerId);
    } catch {}
    this.drag.p[e.pointerId] = { x: e.clientX, y: e.clientY };
    this.drag.n = Object.keys(this.drag.p).length;
    if (this.drag.n === 2) this.drag.d0 = this.pinchD();
    this.tween = null;
    this.lookTween = null;
    this.engine.dirty();
  };

  private pmove = (e: PointerEvent) => {
    const q = this.drag.p[e.pointerId];
    if (!q || this.mode !== 'fly') return;
    if (this.drag.n === 1) {
      const k = (this.engine.camera.fov * D2R) / innerHeight; // grab the sky: the point under the finger stays under it
      this.turn((e.clientX - q.x) * k, (e.clientY - q.y) * k);
    }
    q.x = e.clientX;
    q.y = e.clientY;
    if (this.drag.n === 2) {
      const d = this.pinchD();
      if (this.drag.d0 > 0 && d > 0) this.glide(Math.log(d / this.drag.d0) * 10);
      this.drag.d0 = d;
    }
    this.engine.dirty();
  };

  private pup = (e: PointerEvent) => {
    const dr = this.drag;
    if (dr.t0 && e.pointerType !== 'mouse') {
      const t = dr.t0;
      const now = performance.now();
      if (now - t.s < 300 && Math.hypot(e.clientX - t.x, e.clientY - t.y) < 12) {
        if (
          dr.tap &&
          now - dr.tap.s < 350 &&
          Math.hypot(e.clientX - dr.tap.x, e.clientY - dr.tap.y) < 40 &&
          now - this.engine.labels.lastGo > 800
        ) {
          dr.tap = null;
          dr.lastDbl = now;
          this.focusAt(e.clientX, e.clientY);
        } else dr.tap = { x: e.clientX, y: e.clientY, s: now };
      }
      dr.t0 = null;
    }
    if (dr.p[e.pointerId]) {
      delete dr.p[e.pointerId];
      dr.n = Object.keys(dr.p).length;
      if (dr.n === 2) dr.d0 = this.pinchD();
    }
  };

  private dbl = (e: MouseEvent) => {
    const now = performance.now();
    if (now - (this.drag.lastDbl || 0) > 800 && now - this.engine.labels.lastGo > 800) this.focusAt(e.clientX, e.clientY);
  };

  private wheel = (e: WheelEvent) => {
    if (this.mode !== 'fly') return;
    e.preventDefault();
    const dy = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1);
    this.glide((-Math.max(-300, Math.min(300, dy)) / 100) * 1.6);
  };
}
