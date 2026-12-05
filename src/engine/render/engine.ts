// The engine: one canvas, one scene from planets to the cosmic microwave background.
//
// Render space is centred on the current origin anchor (core/anchors.ts): `world` holds everything given in absolute
// Galactocentric parsecs and is shifted so the origin anchor sits at (0, 0, 0); modules with their own frames (the
// solar system) place their groups with AnchorTree.relative(). Light is accumulated in a half-float buffer and
// tone-mapped once (an asinh stretch, as for astronomical images), so every scale shares one brightness pipeline.
import {
  Color,
  Group,
  HalfFloatType,
  LinearFilter,
  Mesh,
  OrthographicCamera,
  PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  Scene,
  ShaderChunk,
  ShaderMaterial,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { type Anchor, AnchorTree } from '../core/anchors';
import { SimClock } from '../core/time';
import { SUN_POSITION } from '../core/units';
import { LabelLayer } from '../labels/labels';
import { Navigator, reducedMotion } from '../nav/navigator';

/**
 * A perspective camera whose projection is multiplied by k = min(1 / near, K_MAX). Clip-space w is then the depth in
 * units of 1 / k, so three's logarithmic depth (log2(1 + w)) keeps its precision when the scene is measured in parsecs
 * and the camera is 1e-7 pc from a planet (about 80 km of depth resolution there). K_MAX keeps w of the distant
 * content below ~1e10: beyond that, texture interpolation across triangles breaks down (seen on nebula sprites).
 * The projected (x/w, y/w) and the frustum are unchanged.
 */
const K_MAX = 1e6;

class DepthCamera extends PerspectiveCamera {
  /** the factor the projection is multiplied by */
  k = 1;

  override updateProjectionMatrix() {
    super.updateProjectionMatrix();
    this.k = Math.min(1 / this.near, K_MAX);
    this.projectionMatrix.multiplyScalar(this.k);
    this.projectionMatrixInverse.copy(this.projectionMatrix).invert();
    // Depth comes from the logarithmic gl_FragDepth, so clip-space z is only used for clipping. With near/far ratios
    // of 1e20 it sits within float32 rounding of the far plane and random triangles get clipped: set it to 0, so
    // only geometry behind the camera (w < 0) is clipped. The inverse above (for unprojecting rays) is kept.
    const m = this.projectionMatrix.elements;
    m[10] = 0;
    m[14] = 0;
  }
}

const FAR = 1e13;

// The scaled projection has -1/near where three's shaders look for -1 to tell a perspective projection from an
// orthographic one (and then fall back to linear depth): test the sign instead.
ShaderChunk.common = ShaderChunk.common.replace('return m[ 2 ][ 3 ] == - 1.0;', 'return m[ 2 ][ 3 ] < 0.0;');
if (!ShaderChunk.common.includes('m[ 2 ][ 3 ] < 0.0')) console.warn('three: isPerspectiveMatrix patch not applied');

/** Beyond the Milky Way and its satellites there is nothing but the galaxies of the cosmic web, which are drawn from
 * 600 kpc up. A view centred on empty space out there (an orbit centre dragged off a galaxy) would otherwise count as a
 * small scale, fade the galaxies out and show nothing at all, however far the camera is from the Galaxy. */
export function viewScale(s: number, dMW: number): number {
  return Math.max(s, Math.min(6e5, Math.max(0, dMW - 5e4)));
}

export interface FrameContext {
  now: number;
  dt: number;
  /** characteristic scale of the view (pc), which decides what is shown: the distance to the orbit centre (or, when
   * flying, a distance set by the nearest landmark), but never much below the camera's distance from the Milky Way once
   * outside it (see `viewScale`) */
  s: number;
  /** the distance to the centre of the view itself (pc), for measures drawn on the screen (the scale bar) */
  sGeo: number;
  /** the camera's distance from the Galactic centre (pc) */
  dMW: number;
  fly: boolean;
  /** pixels per (world size / depth) */
  pxScale: number;
  /** the camera's (approximate) absolute position, pc */
  camAbs: Vector3;
  origin: Anchor;
  timeMoved: boolean;
}

export interface Landmark {
  /** position in render space (relative to the origin) */
  pos: Vector3;
  /** the object's radius: flying slows down near its surface */
  r?: number;
}

export interface BodyHit {
  anchor: string;
  depth: number;
  radius: number;
}

export interface SceneModule {
  readonly id: string;
  /** move the anchors this module owns to the current simulation time (called before the origin is chosen) */
  advance?(clock: SimClock): void;
  /** per frame, before drawing; return true while the module animates by itself */
  update(ctx: FrameContext): boolean;
  /** places the camera slows down near and can orbit (render space) */
  landmarks?(out: Landmark[]): void;
  /** distance from the camera to the nearest solid surface (pc), for the near clipping plane */
  surfaceDistance?(): number;
  /** nearest visible solid body intersecting the ray */
  pickBody?(origin: Vector3, dir: Vector3): BodyHit | null;
  /** distances along a pick ray of what the module draws there */
  pick?(origin: Vector3, dir: Vector3, tan2: number, out: number[]): void;
  /** how far a point (render space) is from the nearest thing the module draws (Infinity if none): the distance to
   * it plus the closest approach that still shows something (a star is a dot however close one comes); the thing's
   * position goes to `out` */
  nearest?(p: Vector3, out?: Vector3): number;
  onResize?(ctx: FrameContext): void;
}

export class Engine {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  /** absolute Galactocentric content (pc): shifted so the origin anchor is at (0, 0, 0) */
  readonly world = new Group();
  readonly camera: PerspectiveCamera;
  readonly anchors = new AnchorTree();
  readonly clock = new SimClock();
  readonly labels: LabelLayer;
  readonly nav: Navigator;
  readonly hdr: boolean;
  dpr: number;
  readonly isMobile: boolean;
  readonly modules: SceneModule[] = [];
  origin: Anchor;
  /** an anchor the camera rides along with (e.g. after flying to a planet); null = by region */
  follow: string | null = null;
  ctx: FrameContext;
  private rt: WebGLRenderTarget | null = null;
  private post: Scene | null = null;
  private postCam = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private needs = true;
  private lastT = 0;
  // adaptive resolution while moving: the resolution the quality setting allows, the learned share of it used while
  // the view moves on a device that cannot keep up, and the frame-time statistics it is learned from
  private dprFull = 1;
  private dynK = 1;
  private dynEma = 16;
  private dynSlow = 0;
  private dynFast = 0;
  private lastRenderT = 0;
  /** what the last drawn frame cost (the ?stats overlay): frames drawn so far, CPU time, points, draw calls */
  readonly stats = { frames: 0, ms: 0, points: 0, calls: 0 };
  private prevQ = new Quaternion();
  private prevP = new Vector3();
  private raf = 0;
  private listeners = new Set<(ctx: FrameContext) => void>();
  private tmp = new Vector3();
  private tmp2 = new Vector3();
  private lmBuf: Landmark[] = [];

  constructor(
    readonly canvas: HTMLCanvasElement,
    labelsEl: HTMLElement,
  ) {
    this.isMobile = matchMedia('(pointer:coarse)').matches || innerWidth < 760;
    this.renderer = new WebGLRenderer({
      canvas,
      antialias: false,
      powerPreference: 'high-performance',
      logarithmicDepthBuffer: true,
    });
    // counted over the whole frame (scene and post pass), see stats
    this.renderer.info.autoReset = false;
    this.dpr = Math.min(window.devicePixelRatio || 1, this.isMobile ? 1.75 : 2);
    this.dprFull = this.dpr;
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setClearColor(0x000000, 1);
    this.renderer.outputColorSpace = 'srgb-linear';
    this.scene.add(this.world);
    this.camera = new DepthCamera(50, 1, 1e-12, FAR);
    this.camera.rotation.order = 'YXZ';
    const gl2 = this.renderer.capabilities.isWebGL2;
    const ext = this.renderer.extensions;
    this.hdr = gl2 && (ext.has('EXT_color_buffer_float') || ext.has('EXT_color_buffer_half_float'));
    if (this.hdr) this.makePost();
    // the Sun is the first anchor below the Galactic centre: its region reaches the edge of the Oort cloud
    this.anchors.add('sun', 'gc', new Vector3(...SUN_POSITION), 1.5);
    this.origin = this.anchors.root;
    this.labels = new LabelLayer(labelsEl, this);
    this.nav = new Navigator(this);
    this.ctx = {
      now: 0,
      dt: 0,
      s: 1,
      sGeo: 1,
      dMW: 0,
      fly: false,
      pxScale: 1,
      camAbs: new Vector3(),
      origin: this.origin,
      timeMoved: false,
    };
    addEventListener('resize', this.resize);
    // The browser may take the GPU context away (a phone putting the tab in the background, memory pressure). three
    // keeps every buffer's data and re-uploads it once the context is back: draw again then.
    canvas.addEventListener('webglcontextlost', this.onLost);
    canvas.addEventListener('webglcontextrestored', this.onRestored);
    this.resize();
  }

  /** the GPU context is lost (until it is restored) */
  contextLost = false;
  private lostListeners = new Set<(lost: boolean) => void>();
  onContextChange(f: (lost: boolean) => void): () => void {
    this.lostListeners.add(f);
    return () => this.lostListeners.delete(f);
  }
  private onLost = (ev: Event) => {
    ev.preventDefault();
    this.contextLost = true;
    for (const f of this.lostListeners) f(true);
  };
  private onRestored = () => {
    this.contextLost = false;
    this.resize();
    for (const f of this.lostListeners) f(false);
  };

  private makePost() {
    this.rt = new WebGLRenderTarget(4, 4, {
      type: HalfFloatType,
      depthBuffer: true,
      minFilter: LinearFilter,
      magFilter: LinearFilter,
    });
    this.post = new Scene();
    this.post.add(
      new Mesh(
        new PlaneGeometry(2, 2),
        new ShaderMaterial({
          uniforms: { tSrc: { value: this.rt.texture }, uGain: { value: 1 } },
          depthTest: false,
          depthWrite: false,
          vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
          fragmentShader: /* glsl */ `
            uniform sampler2D tSrc; uniform float uGain; varying vec2 vUv;
            void main(){
              // additive light can overflow half floats (inf): clamp, and treat anything not a number as black
              vec3 c = min(texture2D(tSrc, vUv).rgb, vec3(6e4)) * uGain;
              if (c.r != c.r || c.g != c.g || c.b != c.b) c = vec3(0.0);
              float l = max(max(c.r, c.g), c.b);
              // asinh stretch: linear for faint light, logarithmic for bright, hue preserved, saturated cores whiten
              float q = 6.0, x = q * l;
              float m = clamp(log(x + sqrt(x * x + 1.0)) / log(q * 3.0 + sqrt(q * q * 9.0 + 1.0)), 0.0, 1.0);
              vec3 h = l > 1e-6 ? c / l : vec3(0.0);
              vec3 o = h * m + vec3(0.5) * max(m - 0.86, 0.0);
              o = pow(o, vec3(1.0 / 1.12)) + vec3(0.01, 0.013, 0.026);
              gl_FragColor = vec4(o, 1.0);
            }`,
        }),
      ),
    );
  }

  private dipT = -1;
  private dipFn: (() => void) | null = null;
  private static DIP_MS = 420;

  /**
   * Dip the picture to near black and back, calling `apply` at the bottom: a change of the whole rendering (another
   * brightness mode) then reads as a cut, not as a jump. Without the post pass, `apply` runs at once.
   */
  dip(apply: () => void) {
    if (!this.post || reducedMotion()) {
      apply();
      return;
    }
    this.dipFn?.();
    this.dipFn = apply;
    this.dipT = performance.now();
    this.dirty();
  }

  private dipGain(now: number): number {
    if (this.dipT < 0) return 1;
    const t = (now - this.dipT) / Engine.DIP_MS;
    if (t >= 0.5 && this.dipFn) {
      const f = this.dipFn;
      this.dipFn = null;
      f();
    }
    if (t >= 1) {
      this.dipT = -1;
      return 1;
    }
    this.needs = true;
    return 0.08 + 0.92 * Math.abs(1 - 2 * t) ** 1.5;
  }

  add(m: SceneModule) {
    this.modules.push(m);
    this.dirty();
  }

  dirty = () => {
    this.needs = true;
  };

  onFrame(f: (ctx: FrameContext) => void): () => void {
    this.listeners.add(f);
    return () => this.listeners.delete(f);
  }

  /** absolute Galactocentric position (pc) -> render space */
  toLocal(abs: Vector3, out = new Vector3()): Vector3 {
    return out.copy(abs).add(this.world.position);
  }

  /** an anchor's position in render space */
  anchorLocal(id: string, out = new Vector3()): Vector3 {
    return this.anchors.relative(this.anchors.get(id), this.origin, out);
  }

  pxScale(): number {
    return (innerHeight * this.dpr) / (2 * Math.tan((this.camera.fov * Math.PI) / 360));
  }

  /** the render resolution: device pixels per CSS pixel, at most `cap` (the quality setting) */
  setDprCap(cap: number) {
    this.dprFull = Math.min(window.devicePixelRatio || 1, cap);
    this.applyDpr(this.dprFull);
  }

  private applyDpr(d: number) {
    if (d === this.dpr) return;
    this.dpr = d;
    this.renderer.setPixelRatio(d);
    this.resize();
  }

  /** While the view moves and frames take too long (fill-bound: millions of additive dots), render at a lower
   * resolution, learned in steps and kept for the next movement; at rest, one sharp frame at the full resolution. */
  private adaptResolution(now: number, moving: boolean) {
    const dt = now - this.lastRenderT;
    // how far the view moved since the last frame (radians, roughly): the long tail of the orbit damping and other
    // sub-pixel drifts do not count as movement
    const cam = this.camera;
    const step = this.prevQ.angleTo(cam.quaternion) + this.prevP.distanceTo(cam.position) / Math.max(this.ctx.s, 1e-30);
    this.prevQ.copy(cam.quaternion);
    this.prevP.copy(cam.position);
    if (!moving) {
      // at rest after moving at a reduced resolution: one sharp frame (this frame: the resize marks it dirty)
      if (this.dpr !== this.dprFull && dt > 200) this.applyDpr(this.dprFull);
      return;
    }
    if (step < 4e-4) {
      this.applyDpr(this.dprFull);
      return;
    }
    // consecutive frames of one movement (a slow device may take a few hundred ms per frame)
    if (dt < 500) {
      this.dynEma += (Math.min(dt, 100) - this.dynEma) * 0.1;
      this.dynSlow = this.dynEma > 24 ? this.dynSlow + 1 : 0;
      this.dynFast = this.dynEma < 14 ? this.dynFast + 1 : 0;
      if (this.dynSlow > 15 && this.dynK > 0.56) {
        this.dynK = Math.max(0.55, this.dynK * 0.85);
        this.dynSlow = 0;
        this.dynEma = 18;
      } else if (this.dynFast > 90 && this.dynK < 1) {
        this.dynK = Math.min(1, this.dynK / 0.85);
        this.dynFast = 0;
      }
    }
    const d = Math.min(this.dprFull, Math.max(0.8, Math.round(this.dprFull * this.dynK * 20) / 20));
    this.applyDpr(d);
  }

  resize = () => {
    const w = innerWidth;
    const h = innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.rt) this.rt.setSize(Math.round(w * this.dpr), Math.round(h * this.dpr));
    this.ctx.pxScale = this.pxScale();
    for (const m of this.modules) m.onResize?.(this.ctx);
    this.dirty();
  };

  start() {
    const frame = (now: number) => {
      this.raf = requestAnimationFrame(frame);
      this.frame(now);
    };
    this.raf = requestAnimationFrame(frame);
  }

  stop() {
    cancelAnimationFrame(this.raf);
    removeEventListener('resize', this.resize);
    this.canvas.removeEventListener('webglcontextlost', this.onLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onRestored);
    this.nav.dispose();
    this.renderer.dispose();
  }

  /** move the origin to `a`, keeping the camera (and everything tied to render space) where it is */
  rebase(a: Anchor) {
    if (a === this.origin) return;
    const delta = this.anchors.relative(this.origin, a, this.tmp.clone());
    this.origin = a;
    this.nav.shift(delta);
    this.updateWorld();
  }

  private updateWorld() {
    this.anchors.relative(this.anchors.root, this.origin, this.world.position);
    this.world.updateMatrixWorld(true);
  }

  /** the deepest anchor whose region contains the camera (or the followed one) */
  private chooseAnchor(): Anchor {
    if (this.follow && this.anchors.has(this.follow)) return this.anchors.get(this.follow);
    const cam = this.camera.position;
    let best = this.anchors.root;
    const rel = this.tmp2;
    for (const a of this.anchors.all()) {
      if (a === this.anchors.root || a.depth <= best.depth) continue;
      this.anchors.relative(a, this.origin, rel);
      if (rel.distanceTo(cam) < a.soi) {
        // its parent's region must contain the camera too
        let ok = true;
        for (let p = a.parent; p && p !== this.anchors.root; p = p.parent) {
          if (this.anchors.relative(p, this.origin, rel).distanceTo(cam) > p.soi) ok = false;
        }
        if (ok) best = a;
      }
    }
    return best;
  }

  /** the landmarks of every module (a shared array, refilled on each call) */
  landmarks(): Landmark[] {
    const out = this.lmBuf;
    out.length = 0;
    for (const m of this.modules) m.landmarks?.(out);
    return out;
  }

  /** distance from the camera to the nearest landmark (pc) */
  nearestLandmark(): number {
    let d = 1e12;
    const c = this.camera.position;
    for (const l of this.landmarks()) d = Math.min(d, Math.max(l.pos.distanceTo(c) - (l.r || 0), (l.r || 0) * 0.02, 1e-14));
    return d;
  }

  /** how far a point (render space) is from the nearest thing drawn (pc): a landmark's surface, or a star or galaxy
   * (see SceneModule.nearest); the thing's position goes to `out` */
  contentDistance(p: Vector3, out?: Vector3): number {
    let d = Number.POSITIVE_INFINITY;
    for (const l of this.landmarks()) {
      const x = Math.max(l.pos.distanceTo(p) - (l.r || 0), 0);
      if (x < d) {
        d = x;
        out?.copy(l.pos);
      }
    }
    for (const m of this.modules) {
      if (!m.nearest) continue;
      const x = m.nearest(p, this.cdTmp);
      if (x < d) {
        d = x;
        out?.copy(this.cdTmp);
      }
    }
    return d;
  }
  private cdTmp = new Vector3();

  private frame(now: number) {
    const dt = Math.min(0.05, (now - (this.lastT || now)) / 1000);
    this.lastT = now;
    const timeMoved = this.clock.tick(dt);
    // the solar system may have moved: refresh anchor offsets first (modules own them), then the origin
    for (const m of this.modules) m.advance?.(this.clock);
    const a = this.chooseAnchor();
    if (a !== this.origin) this.rebase(a);
    else this.updateWorld();
    let moving = this.nav.update(dt, now) || timeMoved;
    // the resolution of this frame, decided before the modules work out their dot sizes and gains from it (deciding
    // it after them drew one frame with the sizes of the previous resolution: a flicker when the view came to rest)
    this.adaptResolution(now, moving);
    const ctx = this.ctx;
    ctx.now = now;
    ctx.dt = dt;
    ctx.fly = this.nav.mode === 'fly';
    ctx.origin = this.origin;
    ctx.timeMoved = timeMoved;
    ctx.pxScale = this.pxScale();
    this.anchors.absolute(this.origin, ctx.camAbs).add(this.camera.position);
    ctx.sGeo = this.nav.scale();
    ctx.dMW = ctx.camAbs.length();
    ctx.s = viewScale(ctx.sGeo, ctx.dMW);
    for (const m of this.modules) moving = m.update(ctx) || moving;
    if (!(this.needs || moving) || this.contextLost) return;
    this.lastRenderT = now;
    this.needs = false;
    const t0 = performance.now();
    this.renderer.info.reset();
    // near plane: a fraction of the distance to the nearest surface, so planets close by are depth-sorted correctly
    let ns = Number.POSITIVE_INFINITY;
    for (const m of this.modules) ns = Math.min(ns, m.surfaceDistance?.() ?? Number.POSITIVE_INFINITY);
    const near = Math.min(Math.max(1e-16, ctx.s * 1e-3), Math.max(1e-16, ns * 0.3));
    if (Math.abs(this.camera.near / near - 1) > 0.2) {
      this.camera.near = near;
      this.camera.far = FAR;
      this.camera.updateProjectionMatrix();
    }
    const r = this.renderer;
    // the renderer derives the log-depth constant from camera.far: give it the far distance in the scaled units
    const cam = this.camera as DepthCamera;
    cam.far = FAR * cam.k;
    if (this.rt && this.post) {
      ((this.post.children[0] as Mesh).material as ShaderMaterial).uniforms.uGain.value = this.dipGain(now);
      r.setRenderTarget(this.rt);
      r.setClearColor(new Color(0, 0, 0), 1);
      r.clear();
      r.render(this.scene, cam);
      r.setRenderTarget(null);
      r.render(this.post, this.postCam);
    } else {
      r.setClearColor(new Color(0.01, 0.013, 0.026), 1);
      r.render(this.scene, cam);
    }
    cam.far = FAR;
    const st = this.stats;
    st.frames++;
    st.ms = performance.now() - t0;
    st.points = r.info.render.points;
    st.calls = r.info.render.calls;
    this.labels.place(ctx);
    for (const f of this.listeners) f(ctx);
  }
}
