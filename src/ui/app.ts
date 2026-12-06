// The viewer application: one engine, the scale modules, the camera views and the scenes (the stops of the tours and
// the entries of the views list). The React components (Viewer.tsx) only render panels around it and subscribe to its
// stores.
import { Vector3 } from 'three';
import { CHAPTERS, SCENE_BY_ID, type Scene, TOURS, type TourId } from '../content/scenes';
import { VIEWS as COSMIC_VIEW_NAMES } from '../content/strings/zh/cosmic';
import { fameOf } from '../content/strings/zh/fame';
import { SCALES } from '../content/strings/zh/ui';
import { Store } from '../engine/core/store';
import type { ViewSpec } from '../engine/nav/navigator';
import { Engine, viewScale } from '../engine/render/engine';
import { type BrightMode, type BrightnessState, makeBrightness } from '../scales/brightness';
import { COSMIC_LAYERS, CosmicModule } from '../scales/cosmic/cosmic';
import { GALAXY_LAYER_IDS, GALAXY_LAYERS_ON, GalaxyModule } from '../scales/galaxy/galaxy';
import { NeighbourhoodModule } from '../scales/neighbourhood/neighbourhood';
import { SolarModule } from '../scales/solar/solar';
import { NB_IDS, neighbourhoodViewSpecs, SOLAR_IDS, solarViewSpecs } from '../scales/solar/views';
import { autoQuality, makeSettings, QUALITY, type Quality } from './settings';

export interface ViewerConfig {
  base: string;
  versions: Record<string, string>;
}

export type ScaleId = 'solar' | 'neighbourhood' | 'galaxy' | 'cosmic';

/** a camera view and the base settings of its scale (a scene adds its own on top) */
export interface AppView {
  id: string;
  scale: ScaleId;
  /** fixed, or computed when chosen (the planets move) */
  view: ViewSpec | (() => ViewSpec);
  look?: () => void;
}

export interface Caption {
  kicker: string;
  title: string;
  text: string;
  /** how we know (folded) */
  more?: string;
  /** what the picture shows (layers, focus, brightness mode, illustrative overlays) */
  hint?: string;
  /** a tour stop is shown */
  tour?: { id: TourId; i: number; n: number };
  /** a button under the text (see Scene.fig) */
  fig?: Scene['fig'];
  /** the tour that follows (last stop of a chapter) */
  next?: TourId;
}

export const SCALE_NAMES: Record<ScaleId, string> = SCALES;

const CHAPTER_NAME = Object.fromEntries(CHAPTERS.map((c) => [c.id, c.name]));
/** the views of the galaxies' scale (their data is loaded on demand) */
const COSMIC_VIEWS = new Set(Object.keys(COSMIC_VIEW_NAMES));
/** view scale (pc) from which the galaxies' data is loaded */
const COSMIC_AT = 2e4;

export class App {
  readonly engine: Engine;
  readonly galaxy: GalaxyModule;
  readonly cosmic: CosmicModule;
  readonly solar: SolarModule;
  readonly neighbourhood: NeighbourhoodModule;
  /** the brightness mode shared by stars and galaxies */
  readonly bright: Store<BrightnessState> = makeBrightness();
  readonly views: AppView[] = [];
  /** reader settings (quality, field of view, labels, time bar) */
  readonly settings = makeSettings();
  readonly caption = new Store<Caption>({ kicker: '', title: '', text: '' });
  /** view: the scene shown (empty once the reader has moved on) */
  readonly status = new Store<{ loading: boolean; error: string; view: string }>({ loading: true, error: '', view: '' });

  constructor(
    canvas: HTMLCanvasElement,
    labels: HTMLElement,
    readonly cfg: ViewerConfig,
  ) {
    const e = new Engine(canvas, labels);
    this.engine = e;
    // the best-known names first where labels compete for room (docs/ARCHITECTURE.md §4.8)
    e.labels.fameOf = fameOf;
    const url = (id: string) => (cfg.versions[id] ? `${cfg.base}data/${id}/${cfg.versions[id]}/` : '');
    this.galaxy = new GalaxyModule(
      e,
      {
        galaxy: url('gaia-dr4-galaxy'),
        neighbourhood: url('solar-neighbourhood') || undefined,
        clusters: url('open-clusters') || undefined,
        pulsars: url('pulsars') || undefined,
        blackHoles: url('black-holes') || undefined,
      },
      this.bright,
    );
    this.cosmic = new CosmicModule(e, url('cosmic-web'), this.bright);
    this.solar = new SolarModule(e, `${cfg.base}textures/`, url('small-bodies'), url('solar-ephemeris'));
    this.neighbourhood = new NeighbourhoodModule(e, url('solar-neighbourhood'), url('local-bubble'), url('radcliffe-wave'));
    e.add(this.solar);
    e.add(this.neighbourhood);
    e.add(this.galaxy);
    e.add(this.cosmic);
    this.galaxy.store.set({ near: this.settings.get().near });
    // the reader settings: quality (point budgets, resolution, asteroids), label density, field of view
    let q: Quality | '' = '';
    const dens = () => {
      const st = this.settings.get();
      const nq = st.quality ?? autoQuality();
      if (nq !== q) {
        q = nq;
        const Q = QUALITY[nq];
        this.galaxy.store.set({ budget: Q.stars });
        this.cosmic.store.set({ budget: Q.galaxies });
        e.setDprCap(Q.dpr);
        this.solar.small.setFraction(Q.small);
      }
      e.labels.setDensity(({ few: 0, mid: 1, many: 2 } as const)[st.labels]);
      e.nav.fovDeg = st.fov;
    };
    dens();
    this.settings.subscribe(() => {
      dens();
      e.dirty();
    });
    // place the planets for the current time now, so the first view can be framed on them
    this.solar.advance(e.clock);
    // the solar system and the neighbourhood need no catalogue to be shown: their views exist from the start
    const near = () => this.galaxy.store.set({ method: false, sig: 0, exposure: 0, lumEx: 0, layers: this.galaxyLayers() });
    const sv = solarViewSpecs(this.solar);
    for (const id of SOLAR_IDS) this.views.push({ id, scale: 'solar', view: sv[id], look: near });
    const nv = neighbourhoodViewSpecs();
    for (const id of NB_IDS) this.views.push({ id, scale: 'neighbourhood', view: nv[id], look: near });
    e.onFrame((ctx) => {
      this.watch(ctx.s);
      // the galaxies' data before the view reaches them (the Galaxy's own scenes span 10-150 kpc)
      if (ctx.s > COSMIC_AT) this.loadCosmic();
    });
  }

  private loading: Promise<void> | null = null;

  load(): Promise<void> {
    this.loading ??= this.loadAll();
    return this.loading;
  }

  private async loadAll() {
    const jobs = [
      this.galaxy.load().then(() => {
        for (const v of this.galaxy.views)
          this.views.push({
            id: v.id,
            view: v.view,
            scale: 'galaxy',
            look: () => {
              this.galaxy.store.set({ method: false, exposure: 0, layers: this.galaxyLayers(), ...GalaxyModule.LOOK[v.id] });
              this.showSys(this.sysPref);
            },
          });
      }),
      this.neighbourhood.load(),
    ];
    const r = await Promise.allSettled(jobs);
    const bad = r.find((x) => x.status === 'rejected') as PromiseRejectedResult | undefined;
    this.status.set({ loading: false, error: bad ? String(bad.reason) : '' });
  }

  private cosmicLoading: Promise<void> | null = null;

  /** the galaxies: loaded once the view grows beyond the Galaxy, or a scene of theirs is asked for */
  loadCosmic(): Promise<void> {
    this.cosmicLoading ??= this.cosmic.load().then(
      () => {
        for (const v of this.cosmic.views)
          this.views.push({
            id: v.id,
            view: v.view,
            scale: 'cosmic',
            look: () => {
              this.cosmic.look(v.id);
              this.cosmic.store.set({ layers: this.cosmicLayers() });
              this.showSys(CosmicModule.LOOK[v.id]?.sys ?? this.sysPref);
            },
          });
      },
      (e) => this.status.set({ error: String(e) }),
    );
    return this.cosmicLoading;
  }

  /** galaxy layer switches: the default set, or only the given ones */
  galaxyLayers(only?: string[]): Record<string, boolean> {
    return Object.fromEntries(GALAXY_LAYER_IDS.map((id) => [id, only ? only.includes(id) : GALAXY_LAYERS_ON.includes(id)]));
  }

  private cosmicOn(): string[] {
    return COSMIC_LAYERS.filter((l) => !l.hidden && !l.off).map((l) => l.id);
  }

  /** cosmic layer switches: the default set (CF4 off), or only the given ones */
  cosmicLayers(only?: string[]): Record<string, boolean> {
    return Object.fromEntries(COSMIC_LAYERS.filter((l) => !l.hidden).map((l) => [l.id, only ? only.includes(l.id) : !l.off]));
  }

  /** the brightness mode the reader chose; a scene may ask for another while it is shown */
  private userMode: BrightMode = 'auto';

  /** change the brightness mode; a change of the whole rendering dips the picture to black and back */
  private applyMode(mode: BrightMode) {
    if (this.bright.get().mode !== mode) this.engine.dip(() => this.bright.set({ mode }));
  }

  /**
   * Members of a bound system (a cluster of stars or of galaxies, a dwarf galaxy, the Magellanic Clouds) put back at
   * the system's distance, instead of smeared along the line of sight by their own distance errors or velocities
   * (the "fingers of God"). One switch for stars and galaxies; a scene may show the raw state for a while.
   */
  private sysPref = true;
  setSys(on: boolean) {
    this.sysPref = on;
    this.showSys(on);
  }
  /** for the current scene only (the fog scene's comparison button) */
  showSys(on: boolean) {
    this.galaxy.store.set({ sys: on });
    this.cosmic.store.set({ sys: on });
  }

  /** the user chose a brightness mode: it stays until a scene asks for another */
  setMode(mode: BrightMode) {
    this.userMode = mode;
    this.bright.set({ mode });
  }

  start() {
    this.engine.start();
  }

  view(id: string): AppView | undefined {
    return this.views.find((v) => v.id === id);
  }

  /** the scene shown and the view scale it was framed at (once the camera arrived) */
  private cur: { scene: Scene; s0: number } | null = null;

  /** show a scene on its own (not as a tour stop) */
  goScene(id: string, instant = false) {
    const sc = SCENE_BY_ID[id];
    if (!sc) return;
    this.caption.set({
      kicker: CHAPTER_NAME[sc.chapter],
      title: sc.title,
      text: sc.text,
      more: sc.more,
      hint: this.hint(sc),
      tour: undefined,
      fig: sc.fig,
      next: undefined,
    });
    this.show(sc, instant);
    if (!instant) history.replaceState(null, '', `#${sc.id}`);
  }

  /** apply a scene's settings and fly to its view (when its catalogue is in) */
  private show(sc: Scene, instant: boolean) {
    const go = () => {
      const v = this.view(sc.view ?? sc.id);
      if (!v) return false;
      v.look?.();
      const g = sc.galaxy ?? {};
      this.galaxy.store.set({
        focus: sc.focus ?? [],
        model: false,
        neb: true,
        near: sc.near ?? this.settings.get().near,
        ...g,
      });
      const only = sc.layers ?? (sc.extra && [...(v.scale === 'cosmic' ? this.cosmicOn() : GALAXY_LAYERS_ON), ...sc.extra]);
      if (only) {
        if (v.scale === 'cosmic') this.cosmic.store.set({ layers: this.cosmicLayers(only) });
        else this.galaxy.store.set({ layers: this.galaxyLayers(only) });
      }
      this.engine.labels.emphasis = new Set(sc.labels ?? []);
      if (sc.illus) this.neighbourhood.store.set({ illus: true });
      if (sc.derived) this.neighbourhood.store.set({ derived: true });
      // small-body groups a scene is about: on for it, the reader's own choice back afterwards
      const sg = sc.solar?.groups;
      if (sg) {
        const base = this.groups0 ?? this.solar.store.get().smallGroups;
        this.groups0 = base;
        this.solar.store.set({ small: true, smallGroups: base.map((x, i) => x || sg.includes(i)) });
      } else this.restoreGroups();
      this.applyMode(sc.mode ?? this.userMode);
      this.cur = { scene: sc, s0: 0 };
      this.status.set({ view: sc.id });
      const cur = this.cur;
      this.engine.nav.goView(typeof v.view === 'function' ? v.view() : v.view, instant, () => {
        if (this.cur === cur) cur.s0 = viewScale(this.engine.nav.scale(), this.engine.ctx.dMW);
      });
      if (instant) cur.s0 = viewScale(this.engine.nav.scale(), this.engine.ctx.dMW);
      return true;
    };
    this.pending = sc.id;
    if (go()) return;
    const wait = COSMIC_VIEWS.has(sc.view ?? sc.id) ? this.loadCosmic() : this.load();
    wait.then(() => this.pending === sc.id && go());
  }
  private pending = '';
  /** the reader's small-body groups before a scene switched some on (restored once away from it) */
  private groups0: boolean[] | null = null;
  private restoreGroups() {
    if (!this.groups0) return;
    this.solar.store.set({ smallGroups: this.groups0 });
    this.groups0 = null;
  }

  /** the reader's 突出近邻恒星 setting (a scene may switch it on for itself) */
  setNear(on: boolean) {
    this.settings.set({ near: on });
    this.galaxy.store.set({ near: on });
  }

  /** the scene's legend: what the colours and marks of the picture are */
  private hint(sc: Scene): string {
    return sc.legend ?? '';
  }

  /**
   * Once the reader has zoomed well away from a scene (outside a tour), its special settings (only some layers, a
   * focus, a brightness mode, the arm model) no longer describe the picture: back to the defaults.
   */
  private watch(s: number) {
    const c = this.cur;
    if (!c?.s0 || this.caption.get().tour || this.engine.nav.flying) return;
    if (Math.abs(Math.log10(s / c.s0)) < 1.3) return;
    this.cur = null;
    this.engine.labels.emphasis = new Set();
    this.status.set({ view: '' });
    this.caption.set({ hint: '' });
    const sc = c.scene;
    this.restoreGroups();
    if (!(sc.layers || sc.extra || sc.focus || sc.mode || sc.galaxy || sc.near)) return;
    this.galaxy.store.set({
      layers: this.galaxyLayers(),
      focus: [],
      model: false,
      sig: 0,
      lumEx: 0,
      near: this.settings.get().near,
    });
    this.cosmic.store.set({ layers: this.cosmicLayers() });
    this.applyMode(this.userMode);
  }

  /** a tour: stop i (out of range leaves the tour) */
  tour(id: TourId, i: number) {
    const T = TOURS[id];
    if (i < 0 || i >= T.scenes.length) {
      this.endTour();
      return;
    }
    const sc = SCENE_BY_ID[T.scenes[i]];
    const last = i + 1 === T.scenes.length;
    const ch = CHAPTERS.findIndex((c) => c.id === id);
    this.caption.set({
      kicker: `${T.name} ${i + 1} / ${T.scenes.length}${id === 'grand' ? ` · ${CHAPTER_NAME[sc.chapter]}` : ''}`,
      title: sc.title,
      text: sc.text,
      more: sc.more,
      hint: this.hint(sc),
      tour: { id, i, n: T.scenes.length },
      fig: sc.fig,
      next: last && ch >= 0 && ch + 1 < CHAPTERS.length ? CHAPTERS[ch + 1].id : undefined,
    });
    this.show(sc, false);
    history.replaceState(null, '', id === 'grand' ? `#tour-${i + 1}` : `#tour-${id}-${i + 1}`);
  }

  /** leave a tour: the scene stays, as if chosen on its own */
  endTour() {
    if (!this.caption.get().tour) return;
    const c = this.caption.get();
    this.caption.set({ tour: undefined, next: undefined, kicker: this.cur ? CHAPTER_NAME[this.cur.scene.chapter] : c.kicker });
  }

  /** Put the Sun at the centre of the view, keeping the current zoom and approach direction. */
  home() {
    const e = this.engine;
    const distance = e.nav.scale();
    const radius = this.solar.viewRadius('sun');
    const off = e.camera.getWorldDirection(new Vector3()).multiplyScalar(-(distance < 1.15 * radius ? 4.2 * radius : distance));
    e.nav.goView({ anchor: 'sun', target: [0, 0, 0], cam: off.toArray(), fit: false });
  }

  /** the camera's absolute position (Galactocentric pc) */
  camAbs(out = new Vector3()): Vector3 {
    return out.copy(this.engine.camera.position).sub(this.engine.world.position);
  }
}
