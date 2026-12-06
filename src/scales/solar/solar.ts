// The solar system, rewritten as a lite version of the old Solar-System-Explorer: the Sun, planets, major moons, dwarf
// planets and a few famous small bodies as textured spheres at their real positions for the simulation time, their
// orbits, rings, ~137 000 asteroids and trans-Neptunian objects, and the schematic (enlarged) scale mode.
//
// Every body has an anchor below the Sun's (core/anchors.ts), so the camera can follow it. Heliocentric positions are
// kept in double precision; meshes sit at their anchor's render-space position, so only small offsets reach the GPU.
import * as AE from 'astronomy-engine';
import {
  AdditiveBlending,
  AmbientLight,
  CanvasTexture,
  Color,
  DoubleSide,
  Group,
  Matrix4,
  Mesh,
  MeshLambertMaterial,
  PointLight,
  RingGeometry,
  type ShaderMaterial,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  type Texture,
  TextureLoader,
  Vector3,
} from 'three';
import { eclipticToFrame, equatorialToFrame } from '../../engine/core/frames';
import { Store } from '../../engine/core/store';
import type { SimClock } from '../../engine/core/time';
import { AU, D2R, J2000, KM, smoothstep } from '../../engine/core/units';
import type { BodyHit, Engine, FrameContext, Landmark, SceneModule } from '../../engine/render/engine';
import { type OrbitLine, orbitLine, setOrbitPoints } from '../../engine/render/orbitLine';
import { trueColor } from '../../engine/render/trueColor';
import { BODIES, type BodyDef, GM_SUN } from './bodies';
import { type Ephemeris, fromPlane, loadEphemeris } from './ephemeris';
import { kepler, orbitPoint } from './kepler';
import { Markers } from './markers';
import { SmallBodies } from './smallBodies';
import { setSunMap, sunMaterial } from './sunMaterial';

export interface SolarState {
  /** schematic scale: bodies enlarged, moon systems spread out (heliocentric distances unchanged) */
  schematic: boolean;
  orbits: boolean;
  small: boolean;
  smallGroups: boolean[];
}

/** enlargement of the Sun and of every other body in the schematic mode, and the spreading of moon systems */
const K_SUN = 10;
const K_BODY = 100;
const K_MOON_DIST = 30;
/** orbit tracks by kind (after Solar-System-Explorer's categories): brightness and width relative to a planet's */
const ORBIT_OP: Record<string, number> = { planet: 0.62, moon: 0.53, dwarf: 0.37, small: 0.25, star: 0 };
const ORBIT_W: Record<string, number> = { planet: 1.6, moon: 1.5, dwarf: 1.3, small: 1.1, star: 1 };
/** typical semi-major axes (AU) of the small-body groups (near-Earth, inner belt, main belt, Trojans, centaurs, TNOs) */
const GROUP_A = [1.5, 2.2, 2.8, 5.2, 15, 44];

/** sidereal periods (days) used to draw the orbits of the bodies placed by astronomy-engine */
const PERIOD: Record<string, number> = {
  mercury: 87.969,
  venus: 224.701,
  earth: 365.256,
  mars: 686.98,
  jupiter: 4332.59,
  saturn: 10759.22,
  uranus: 30688.5,
  neptune: 60182,
  pluto: 90560,
  moon: 27.3217,
  io: 1.769138,
  europa: 3.551181,
  ganymede: 7.154553,
  callisto: 16.689018,
};

/** Terrestrial Time (JD) for a clock time in UT (JD): the ephemeris tables run on TDB, which differs from TT by < 2 ms */
const ttOf = (jd: number) => AE.MakeTime(jd - J2000).tt + J2000;

/** two-body position (AU) from a body's fallback elements, used until the ephemeris dataset has loaded */
function fallbackPoint(d: BodyDef, tt: number, out: number[]) {
  const el = d.el!;
  const n = d.periodDays ? (2 * Math.PI) / d.periodDays : Math.sqrt(GM_SUN / el[0] ** 3);
  const M = el[5] * D2R + n * (tt - (d.epoch ?? J2000));
  orbitPoint(el, kepler(((M % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI), el[1]), out);
}

interface Body {
  def: BodyDef;
  /** pole orientation (no spin) */
  orient: Group;
  mesh: Mesh;
  ring?: Mesh;
  parent?: Body;
  /** true position: heliocentric (pc) for heliocentric bodies, relative to the parent for moons */
  pos: Vector3;
  /** displayed offset from the parent anchor (schematic mode spreads moon systems) */
  disp: Vector3;
  /** real and displayed radius (pc) */
  R: number;
  Rd: number;
  /** semi-major axis (pc) of the orbit around the Sun or the parent */
  a: number;
  orbit?: OrbitLine;
  orbitJd: number;
  orbitK: number;
  /** whether the drawn orbit came from the ephemeris dataset */
  orbitEph: boolean;
  texState: 0 | 1 | 2;
  /** rotation pole (frame axes, and J2000 equatorial) */
  pole: Vector3;
}

export class SolarModule implements SceneModule {
  readonly id = 'solar';
  readonly store = new Store<SolarState>({
    schematic: false,
    orbits: true,
    small: true,
    smallGroups: [false, false, false, false, false, false],
  });
  readonly bodies = new Map<string, Body>();
  readonly root = new Group();
  readonly small: SmallBodies;
  /** 0..1 animated schematic factor */
  k = 0;
  private orbitGroup = new Group();
  // intensity pi: Lambert shading divides by pi, so a fully lit surface shows its map's own colour (trueColor)
  private light = new PointLight(0xffffff, Math.PI, 0, 0);
  private ambient = new AmbientLight(0xffffff, 0.05);
  private glow: Sprite;
  private lastJd = Number.NaN;
  private lastK = -1;
  private loader = new TextureLoader();
  private tmp = new Vector3();
  private tmp2 = new Vector3();
  private tmp3 = new Vector3();
  private tmp4 = new Vector3();
  private fwd = new Vector3();
  private markers: Markers;
  private bodyList: Body[] = [];
  private sunR = 695700 * KM;
  /** the solar-ephemeris dataset, once loaded */
  private eph: Ephemeris | null = null;
  private p3 = [0, 0, 0];

  constructor(
    readonly engine: Engine,
    readonly texBase: string,
    smallUrl: string,
    ephUrl = '',
  ) {
    engine.scene.add(this.root, this.light, this.ambient);
    this.root.add(this.orbitGroup);
    const sphere = new SphereGeometry(1, 72, 36);
    for (const def of BODIES) {
      const R = def.r * KM;
      const orient = new Group();
      const mat =
        def.kind === 'star'
          ? sunMaterial(engine.hdr)
          : trueColor(new MeshLambertMaterial({ color: new Color(def.color) }), engine.hdr);
      const mesh = new Mesh(sphere, mat);
      mesh.scale.set(1, 1 - (def.f || 0), 1);
      orient.add(mesh);
      this.root.add(orient);
      const b: Body = {
        def,
        orient,
        mesh,
        pos: new Vector3(),
        disp: new Vector3(),
        R,
        Rd: R,
        a: (def.el ? def.el[0] : 0) * AU,
        orbitJd: Number.NaN,
        orbitK: -1,
        orbitEph: false,
        texState: def.tex ? 0 : 2,
        pole: new Vector3(0, 1, 0),
      };
      if (def.ring) {
        const g = new RingGeometry((def.ring.inner / def.r / KM) * AU, (def.ring.outer / def.r / KM) * AU, 128, 1);
        // radial texture coordinates (the ring texture runs from the inner to the outer edge)
        const uv = g.attributes.uv;
        const p = g.attributes.position;
        const r0 = (def.ring.inner / def.r / KM) * AU;
        const r1 = (def.ring.outer / def.r / KM) * AU;
        for (let i = 0; i < uv.count; i++) {
          const r = Math.hypot(p.getX(i), p.getY(i));
          uv.setXY(i, (r - r0) / (r1 - r0), 0.5);
        }
        const rm = new MeshLambertMaterial({
          color: new Color(def.ring.color),
          transparent: true,
          opacity: def.ring.opacity,
          side: DoubleSide,
          depthWrite: false,
        });
        trueColor(rm, engine.hdr);
        if (def.ring.tex) {
          this.loader.load(texBase + def.ring.tex, (t) => {
            t.colorSpace = SRGBColorSpace;
            rm.map = t;
            rm.color.set(0xffffff);
            // self-illumination keeps the rings visible when the Sun grazes their plane (as around 2025-2026)
            rm.emissive.set(0xffffff);
            rm.emissiveMap = t;
            rm.emissiveIntensity = 1.3;
            rm.needsUpdate = true;
            engine.dirty();
          });
        }
        const ring = new Mesh(g, rm);
        ring.rotation.x = -Math.PI / 2;
        orient.add(ring);
        b.ring = ring;
      }
      this.bodies.set(def.id, b);
    }
    for (const b of this.bodies.values()) if (b.def.parent) b.parent = this.bodies.get(b.def.parent);
    this.bodyList = [...this.bodies.values()];
    this.markers = new Markers(this.bodyList.map((b) => b.def.color));
    this.orbitGroup.add(this.markers.points);
    // anchors: the Sun's exists (engine); every other body hangs below the Sun or its parent. Their regions (soi) are
    // empty: double precision around the Sun is enough everywhere in the solar system, anchors are only followed.
    const sun = engine.anchors.get('sun');
    sun.radius = this.sunR;
    for (const b of this.bodies.values()) {
      if (b.def.id === 'sun') continue;
      engine.anchors.add(b.def.id, b.parent ? b.parent.def.id : 'sun', new Vector3(), 0, b.R);
    }
    // the Sun seen from afar: a glow whose brightness follows its apparent magnitude
    const cv = document.createElement('canvas');
    cv.width = cv.height = 64;
    const g = cv.getContext('2d')!;
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,250,235,1)');
    gr.addColorStop(0.12, 'rgba(255,236,200,0.8)');
    gr.addColorStop(0.35, 'rgba(255,214,160,0.18)');
    gr.addColorStop(1, 'rgba(255,200,140,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
    this.glow = new Sprite(
      new SpriteMaterial({
        map: new CanvasTexture(cv),
        sizeAttenuation: false,
        depthWrite: false,
        // solid bodies (planets) hide it; points write no depth, so stars never do
        depthTest: true,
        transparent: true,
        blending: AdditiveBlending,
      }),
    );
    this.glow.renderOrder = 5;
    this.root.add(this.glow);
    this.small = new SmallBodies(smallUrl, () => engine.dirty());
    if (ephUrl)
      loadEphemeris(ephUrl)
        .then((eph) => {
          this.eph = eph;
          this.lastJd = Number.NaN;
          engine.dirty();
        })
        .catch((e) => console.error('solar ephemeris', e));
    this.makeLabels();
    engine.labels.occluders.push((p, d) => this.occludes(p, d));
    this.root.add(this.small.group);
    this.store.subscribe(() => engine.dirty());
  }

  private makeLabels() {
    const e = this.engine;
    const vis = (ctx: FrameContext) => ctx.s < 0.5;
    for (const b of this.bodies.values()) {
      const d = b.def;
      const kind = d.kind;
      const pr = kind === 'star' ? 10 : kind === 'planet' ? 9 : kind === 'moon' ? 7 : kind === 'dwarf' ? 6 : 5;
      const reach = kind === 'planet' ? 300 : kind === 'dwarf' ? 40 : 15;
      e.labels.add({
        text: d.name,
        kind: kind === 'star' || kind === 'planet' ? 'body' : 'minor',
        tier: kind === 'star' || kind === 'planet' ? 2 : kind === 'small' ? 4 : 3,
        pr,
        pos: (out) => this.posOf(d.id, out),
        rule: (ctx, dist) => {
          if (dist < b.Rd * 4) return false;
          if (kind === 'star') return ctx.s < 4e5;
          if (!vis(ctx)) return false;
          if (b.parent) return this.posOf(b.parent.def.id, this.tmp).distanceTo(e.camera.position) < 60 * b.disp.length();
          if (kind === 'dwarf' || kind === 'small') return (ctx.s < b.a * reach && ctx.s > b.a * 0.05) || dist < b.Rd * 300;
          return ctx.s < b.a * reach;
        },
        go: () => this.focus(d.id),
      });
    }
  }

  /** does a visible body stand between the camera and p (at distance d)? */
  private occludes(p: Vector3, d: number): boolean {
    const o = this.engine.camera.position;
    for (const b of this.bodies.values()) {
      if (!b.orient.visible) continue;
      const c = b.orient.position;
      const r = b.Rd;
      if (c.distanceToSquared(p) <= r * r * 1.0001) continue;
      const dx = c.x - o.x;
      const dy = c.y - o.y;
      const dz = c.z - o.z;
      const t = (dx * (p.x - o.x) + dy * (p.y - o.y) + dz * (p.z - o.z)) / Math.max(d, 1e-30);
      if (t < 0 || t > d) continue;
      if (dx * dx + dy * dy + dz * dz - t * t < r * r) return true;
    }
    return false;
  }

  /** a body's radius once the schematic factor has settled (for framing views before the animation ends) */
  viewRadius(id: string): number {
    const b = this.bodies.get(id)!;
    const K = b.def.kind === 'star' ? K_SUN : K_BODY;
    return b.R * (this.store.get().schematic ? K : 1);
  }

  /** a moon's displayed distance from its parent once the schematic factor has settled */
  viewMoonDist(id: string): number {
    const b = this.bodies.get(id)!;
    const par = b.parent!;
    const r = b.pos.length() || b.a;
    return this.store.get().schematic ? this.viewRadius(par.def.id) + Math.max(0, r - par.R) * K_MOON_DIST : r;
  }

  /** fly to a body and ride along with it */
  focus(id: string) {
    const e = this.engine;
    const b = this.bodies.get(id);
    if (!b) return;
    const p = this.posOf(id, new Vector3());
    const dir = e.camera.position.clone().sub(p);
    if (dir.lengthSq() < 1e-40) dir.set(0, 0, 1);
    e.nav.goView({
      anchor: id,
      target: [0, 0, 0],
      cam: dir.setLength(this.viewRadius(id) * (b.ring ? 7 : 4)).toArray(),
      follow: id !== 'sun',
      up: e.camera.up.toArray(),
      fit: false,
    });
  }

  // ---------------- ephemeris ----------------
  private helio(b: Body, jd: number, out: Vector3): Vector3 {
    const d = b.def;
    if (d.ae && d.kind !== 'moon') {
      if (d.id === 'sun') return out.set(0, 0, 0);
      const v = AE.HelioVector(d.ae as AE.Body, AE.MakeTime(jd - J2000));
      return equatorialToFrame(v.x * AU, v.y * AU, v.z * AU, out);
    }
    const p = this.p3;
    const tt = ttOf(jd);
    if (!this.eph?.helio(d.id, tt, p)) fallbackPoint(d, tt, p);
    return eclipticToFrame(p[0] * AU, p[1] * AU, p[2] * AU, out);
  }

  /** a moon relative to its parent (pc) */
  private moonRel(b: Body, jd: number, out: Vector3, jm?: AE.JupiterMoonsInfo): Vector3 {
    const d = b.def;
    const t = AE.MakeTime(jd - J2000);
    if (d.id === 'moon') {
      const v = AE.GeoMoon(t);
      return equatorialToFrame(v.x * AU, v.y * AU, v.z * AU, out);
    }
    if (d.parent === 'jupiter' && d.ae) {
      const m = (jm || AE.JupiterMoons(t))[d.ae as 'io' | 'europa' | 'ganymede' | 'callisto'];
      return equatorialToFrame(m.x * AU, m.y * AU, m.z * AU, out);
    }
    const p = this.p3;
    const tt = t.tt + J2000;
    if (!this.eph?.moon(d.id, tt, p)) fallbackPoint(d, tt, p);
    return equatorialToFrame(p[0] * AU, p[1] * AU, p[2] * AU, out);
  }

  /** the orbit to draw for a body not placed by astronomy-engine: elements [a, e, i, node, peri] for now, and for a
   * moon the pole of the plane they refer to (ICRF) */
  private drawnElements(b: Body): { el: number[]; pole?: number[] } {
    const d = b.def;
    const tt = ttOf(this.lastJd);
    if (this.eph) {
      if (b.parent) {
        const m = this.eph.moonElements(d.id, tt);
        if (m) return m;
      } else {
        const el = this.eph.helioElements(d.id, tt);
        if (el) return { el };
      }
    }
    return { el: d.el!, pole: b.parent ? [0, 0, 1] : undefined };
  }

  /** displayed radius and moon offsets for the schematic factor k */
  private dispRadius(b: Body): number {
    const K = b.def.kind === 'star' ? K_SUN : K_BODY;
    return b.R * (1 + (K - 1) * this.k);
  }
  private spread(b: Body, rel: Vector3, out: Vector3): Vector3 {
    const par = b.parent!;
    const r = rel.length();
    const m = 1 + (K_MOON_DIST - 1) * this.k;
    const rd = this.dispRadius(par) + Math.max(0, r - par.R) * m;
    return out.copy(rel).multiplyScalar(r > 0 ? rd / r : 0);
  }

  advance(clock: SimClock) {
    // the schematic factor eases towards its target; leaving the solar system returns to the true scale
    const target = this.store.get().schematic && this.engine.ctx.s < 5e-3 ? 1 : 0;
    const dk = target - this.k;
    if (Math.abs(dk) > 1e-4) {
      this.k += Math.sign(dk) * Math.min(Math.abs(dk), this.engine.ctx.dt * 1.2 || 0.02);
      this.engine.dirty();
    } else this.k = target;
    const jd = clock.jd;
    if (jd === this.lastJd && this.k === this.lastK) return;
    const timeMoved = jd !== this.lastJd;
    this.lastJd = jd;
    this.lastK = this.k;
    const A = this.engine.anchors;
    const t = AE.MakeTime(jd - J2000);
    // orientation first: moons use their parent's equator
    if (timeMoved)
      for (const b of this.bodies.values()) {
        const ae = b.def.ae;
        if (!ae || (b.def.kind === 'moon' && b.def.id !== 'moon')) continue;
        const ax = AE.RotationAxis(ae as AE.Body, t);
        const n = ax.north;
        // prime meridian: from the node of the body's equator on the ICRF equator, by the spin angle W
        const q = [-n.y, n.x, 0];
        const lq = Math.hypot(q[0], q[1]) || 1;
        const Q = [q[0] / lq, q[1] / lq, 0];
        const P = [n.y * Q[2] - n.z * Q[1], n.z * Q[0] - n.x * Q[2], n.x * Q[1] - n.y * Q[0]];
        const W = ax.spin * D2R;
        const pm = [
          Q[0] * Math.cos(W) + P[0] * Math.sin(W),
          Q[1] * Math.cos(W) + P[1] * Math.sin(W),
          Q[2] * Math.cos(W) + P[2] * Math.sin(W),
        ];
        const X = equatorialToFrame(pm[0], pm[1], pm[2]);
        const Y = equatorialToFrame(n.x, n.y, n.z);
        b.pole.copy(Y);
        const Z = new Vector3().crossVectors(X, Y);
        b.orient.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(X, Y, Z));
      }
    const jm = AE.JupiterMoons(t);
    for (const b of this.bodies.values()) {
      if (b.def.id === 'sun') continue;
      if (b.parent) {
        if (timeMoved || !b.pos.lengthSq()) this.moonRel(b, jd, b.pos, jm);
        this.spread(b, b.pos, b.disp);
        if (!b.a) b.a = b.pos.length();
      } else {
        if (timeMoved || !b.pos.lengthSq()) this.helio(b, jd, b.pos);
        b.disp.copy(b.pos);
        if (!b.a) b.a = b.pos.length();
      }
      b.Rd = this.dispRadius(b);
      const an = A.get(b.def.id);
      an.offset.copy(b.disp);
      an.radius = b.Rd;
    }
    const sb = this.bodies.get('sun')!;
    sb.Rd = this.dispRadius(sb);
    A.get('sun').radius = sb.Rd;
    this.small.mat.uniforms.uT.value = jd - J2000;
    this.small.sketchMat.uniforms.uT.value = jd - J2000;
  }

  // ---------------- orbits ----------------
  // Sampled densely around the body and sparsely on the far side (x = x0 + u|u|/2, u in [-1, 1]): a close-up of a
  // planet then shows a smooth track through it, not a chord passing beside it, for the same number of points.
  private orbitPoints(b: Body): number[] {
    const N = 512;
    const pts: number[] = [];
    const d = b.def;
    const ae = d.ae && (d.kind !== 'moon' || d.id === 'moon' || d.parent === 'jupiter');
    const v = new Vector3();
    // the track as a function of x in [0, 1]: one period, centred on now for the integrated orbits
    let at: (x: number) => Vector3;
    let x0 = 0.5;
    if (ae) {
      const P = PERIOD[d.id];
      const jm0 = this.lastJd;
      at = (x) => {
        const jd = jm0 - P / 2 + P * x;
        if (b.parent) this.spread(b, this.moonRel(b, jd, v), v);
        else this.helio(b, jd, v);
        return v;
      };
    } else {
      const { el, pole } = this.drawnElements(b);
      const p = [0, 0, 0];
      const q = [0, 0, 0];
      at = (x) => {
        orbitPoint(el, x * 2 * Math.PI, p);
        if (pole) {
          fromPlane(pole, p, q);
          this.spread(b, equatorialToFrame(q[0] * AU, q[1] * AU, q[2] * AU, v), v);
        } else eclipticToFrame(p[0] * AU, p[1] * AU, p[2] * AU, v);
        return v;
      };
      // where the body is now along this closed ellipse
      let best = Number.POSITIVE_INFINITY;
      for (let i = 0; i < 128; i++) {
        const dd = at(i / 128).distanceToSquared(b.disp);
        if (dd < best) {
          best = dd;
          x0 = i / 128;
        }
      }
      const c = x0;
      for (let i = -32; i <= 32; i++) {
        const x = c + i / (128 * 32);
        const dd = at(x).distanceToSquared(b.disp);
        if (dd < best) {
          best = dd;
          x0 = x;
        }
      }
    }
    for (let i = 0; i <= N; i++) {
      const u = (2 * i) / N - 1;
      at(x0 + 0.5 * u * Math.abs(u));
      pts.push(v.x, v.y, v.z);
    }
    return pts;
  }

  private updateOrbit(b: Body) {
    const d = b.def;
    if (d.id === 'sun') return;
    const P = PERIOD[d.id] || (d.periodDays ?? 0);
    const stale =
      !b.orbit ||
      b.orbitEph !== (this.eph !== null) ||
      (b.parent && Math.abs(this.k - b.orbitK) > 1e-3) ||
      (d.ae && Math.abs(this.lastJd - b.orbitJd) > (P || 365) / 256) ||
      // the dense stretch follows the body; only for tracks on screen (fast moons with the clock running)
      (!d.ae && b.orbit?.line.visible && Math.abs(this.lastJd - b.orbitJd) > (P || 365) / 256);
    if (!stale) return;
    b.orbitJd = this.lastJd;
    b.orbitK = this.k;
    b.orbitEph = this.eph !== null;
    const pts = this.orbitPoints(b);
    if (!b.orbit) {
      // slate-grey tracks; planets a little wider than moons and small bodies
      b.orbit = orbitLine('#8995a7', ORBIT_W[d.kind]);
      this.orbitGroup.add(b.orbit.line);
    }
    setOrbitPoints(b.orbit, pts);
  }

  // ---------------- per frame ----------------
  /** render-space position of a body (its anchor) */
  posOf(id: string, out = new Vector3()): Vector3 {
    return this.engine.anchorLocal(id, out);
  }

  private loadTex(b: Body) {
    if (b.texState !== 0 || !b.def.tex) return;
    b.texState = 1;
    this.loader.load(this.texBase + b.def.tex, (t: Texture) => {
      t.colorSpace = SRGBColorSpace;
      t.anisotropy = 4;
      if (b.def.kind === 'star') setSunMap(b.mesh.material as ShaderMaterial, t);
      else {
        const m = b.mesh.material as MeshLambertMaterial;
        m.map = t;
        m.color.set(0xffffff);
        m.needsUpdate = true;
      }
      b.texState = 2;
      this.engine.dirty();
    });
  }

  update(ctx: FrameContext): boolean {
    const st = this.store.get();
    const e = this.engine;
    const cam = e.camera.position;
    const s = ctx.s;
    // everything of the solar system disappears beyond a few light years (the Sun stays as a star in the glow below)
    const vis = s < 0.5;
    this.root.visible = true;
    const sunPos = this.posOf('sun', this.tmp2);
    const fwd = e.camera.getWorldDirection(this.fwd);
    this.light.position.copy(sunPos);
    this.orbitGroup.position.copy(sunPos);
    this.small.group.position.copy(sunPos);
    this.bodyList.forEach((b, bi) => {
      const p = b.def.id === 'sun' ? sunPos : this.posOf(b.def.id, this.tmp);
      b.orient.position.copy(p);
      b.orient.scale.setScalar(b.Rd);
      const d = p.distanceTo(cam);
      // apparent size in pixels: load the texture once the body is a few pixels wide
      const px = (b.Rd / Math.max(d, 1e-20)) * ctx.pxScale;
      b.orient.visible = vis && px > 0.15;
      if (px > 6) this.loadTex(b);
      if (b.def.id === 'sun') {
        this.markers.set(bi, 0, 0, 0, 0);
        return;
      }
      const c = b.parent ? this.posOf(b.parent.def.id, this.tmp3) : sunPos;
      const a = b.parent ? this.spread(b, new Vector3(b.a, 0, 0), new Vector3()).x : b.a;
      const ref = b.parent ? c.distanceTo(cam) : s;
      // shown while the orbit is a sensible size on screen: not from far beyond it, not from deep inside it
      const near = vis ? smoothstep(a * 0.04, a * 0.3, ref) * (1 - smoothstep(a * 60, a * 600, ref)) : 0;
      // the dot fades as the disc grows; moons need their parent's system to be close
      this.markers.set(bi, p.x - sunPos.x, p.y - sunPos.y, p.z - sunPos.z, near * (1 - smoothstep(1.5, 4, px)) * 0.9);
      // orbits: around the Sun in the orbit group, moons around their parent
      if (st.orbits && vis) {
        this.updateOrbit(b);
        const o = b.orbit!;
        o.line.position.copy(c).sub(sunPos);
        // the followed body's track a little brighter
        const hi = e.follow === b.def.id ? 1.35 : 1;
        const op = near * ORBIT_OP[b.def.kind] * hi;
        const m = o.mat;
        m.opacity = Math.min(1, op);
        m.resolution.set(innerWidth, innerHeight);
        // depth cue: the centre's view-space depth and the orbit's size
        m.cue.uCz.value = -this.tmp4.copy(c).sub(cam).dot(fwd);
        m.cue.uA.value = Math.max(a, 1e-20);
        o.line.visible = op > 0.01;
      } else if (b.orbit) b.orbit.line.visible = false;
    });
    this.markers.commit(4.5 * e.dpr);
    // small bodies: between the inner solar system and the Kuiper belt
    const so = st.small ? smoothstep(0.05 * AU, 0.4 * AU, s) * (1 - smoothstep(300 * AU, 3000 * AU, s)) : 0;
    this.small.group.visible = so > 0.01;
    if (so > 0.01) {
      // the catalogue is fetched only once a group is switched on
      if (st.smallGroups.some(Boolean)) this.small.load();
      const u = this.small.mat.uniforms;
      u.uK.value = 0.55 * so;
      u.uSize.value = 1.6 * e.dpr;
      // each group fades once zoomed out far beyond its orbits (dense inner belts would merge into a glowing blob)
      const sa = s / AU;
      const fade = (i: number) => 1 - smoothstep(GROUP_A[i] * 6, GROUP_A[i] * 30, sa);
      u.uOn.value = st.smallGroups.map((x, i) => (x ? fade(i) : 0));
      // with the main belt off, a sparse sketch of it stays (illustrative)
      const k = st.smallGroups[2] ? 0 : fade(2);
      const v = this.small.sketchMat.uniforms;
      v.uK.value = 0.5 * so;
      v.uSize.value = 1.8 * e.dpr;
      v.uOn.value = [0, 0, k, 0, 0, 0];
      this.small.sketch.visible = k > 0.01;
    }
    // the Sun as a star: brightness from its apparent magnitude (as the naked-eye stars), size fixed on screen
    const ds = sunPos.distanceTo(cam);
    const m = 4.83 + 5 * Math.log10(Math.max(ds, 1e-12) / 10);
    const I = 10 ** (-0.4 * (m - 6.5));
    const discPx = (this.dispRadius(this.bodies.get('sun')!) / Math.max(ds, 1e-20)) * ctx.pxScale;
    const gp = Math.min(60, 3 * Math.min(7, Math.max(1, I ** 0.25))) * e.dpr + discPx * 4;
    this.glow.position.copy(sunPos);
    // a sprite without size attenuation: scale 1 spans 1 / tan(fov / 2) of the half-height of the screen
    this.glow.scale.setScalar((gp * 2 * Math.tan((e.camera.fov * D2R) / 2)) / (innerHeight * e.dpr));
    (this.glow.material as SpriteMaterial).opacity = Math.min(1, 0.06 * I) * (1 - smoothstep(150, 400, s));
    this.glow.visible = (this.glow.material as SpriteMaterial).opacity > 0.003;
    // Free flight can leave a body behind. In orbit it remains the explicit centre at every distance.
    if (ctx.fly && e.follow && this.bodies.has(e.follow)) {
      const b = this.bodies.get(e.follow)!;
      if (this.posOf(b.def.id, this.tmp).distanceTo(cam) > Math.max(5 * AU, b.Rd * 1e4)) e.follow = null;
    }
    return this.k > 0 && this.k < 1;
  }

  surfaceDistance(): number {
    const cam = this.engine.camera.position;
    let d = Number.POSITIVE_INFINITY;
    for (const b of this.bodies.values()) if (b.orient.visible) d = Math.min(d, b.orient.position.distanceTo(cam) - b.Rd);
    return Math.max(d, 1e-16);
  }

  landmarks(out: Landmark[]) {
    for (const b of this.bodies.values()) {
      if (b.def.kind === 'small' || (b.def.kind === 'moon' && b.Rd < 300 * KM)) continue;
      out.push({ pos: b.def.id === 'sun' ? this.posOf('sun', new Vector3()) : this.posOf(b.def.id, new Vector3()), r: b.Rd });
    }
  }

  pickBody(origin: Vector3, dir: Vector3): BodyHit | null {
    let hit: BodyHit | null = null;
    for (const b of this.bodies.values()) {
      if (!b.orient.visible) continue;
      const c = b.orient.position;
      const L = this.tmp.copy(c).sub(origin);
      const tca = L.dot(dir);
      if (tca < 0) continue;
      const halfSq = b.Rd ** 2 - Math.max(0, L.lengthSq() - tca * tca);
      if (halfSq < 0) continue;
      const depth = Math.max(0, tca - Math.sqrt(halfSq));
      if (!hit || depth < hit.depth) hit = { anchor: b.def.id, depth, radius: b.Rd };
    }
    return hit;
  }

  get busy(): boolean {
    return false;
  }
}
