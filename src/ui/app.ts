// The viewer application: one engine, the scale modules, the list of views and the grand tour. The React components
// (Viewer.tsx) only render panels around it and subscribe to its stores.
import { Vector3 } from 'three';
import { VIEWS as CV } from '../content/strings/zh/cosmic';
import { VIEWS as GV } from '../content/strings/zh/galaxy';
import { VIEWS as SV } from '../content/strings/zh/solar';
import { TOURS, type TourId, type TourStep } from '../content/tours';
import { Store } from '../engine/core/store';
import type { ViewSpec } from '../engine/nav/navigator';
import { Engine } from '../engine/render/engine';
import { type BrightMode, type BrightnessState, makeBrightness } from '../scales/brightness';
import { COSMIC_LAYERS, CosmicModule } from '../scales/cosmic/cosmic';
import { GALAXY_LAYER_IDS, GalaxyModule } from '../scales/galaxy/galaxy';
import { NeighbourhoodModule } from '../scales/neighbourhood/neighbourhood';
import { SolarModule } from '../scales/solar/solar';
import { NB_IDS, neighbourhoodViewSpecs, SOLAR_IDS, solarViewSpecs } from '../scales/solar/views';

export interface ViewerConfig {
  base: string;
  versions: Record<string, string>;
}

export type ScaleId = 'solar' | 'neighbourhood' | 'galaxy' | 'cosmic';

export interface AppView {
  id: string;
  name: string;
  scale: ScaleId;
  text: string;
  /** fixed, or computed when chosen (the planets move) */
  view: ViewSpec | (() => ViewSpec);
  /** settings the view needs (brightness, overlays) */
  look?: () => void;
}

export interface Caption {
  kicker: string;
  title: string;
  text: string;
  /** a tour step is shown */
  tour?: { id: TourId; i: number; n: number };
  /** a button under the text (see TourStep.fig) */
  fig?: TourStep['fig'];
  /** the tour that follows (last step) */
  next?: TourId;
}

export const SCALE_NAMES: Record<ScaleId, string> = {
  solar: '太阳系',
  neighbourhood: '太阳邻域',
  galaxy: '银河系',
  cosmic: '宇宙',
};

export class App {
  readonly engine: Engine;
  readonly galaxy: GalaxyModule;
  readonly cosmic: CosmicModule;
  readonly solar: SolarModule;
  readonly neighbourhood: NeighbourhoodModule;
  /** the brightness mode shared by stars and galaxies */
  readonly bright: Store<BrightnessState> = makeBrightness();
  readonly views: AppView[] = [];
  readonly caption = new Store<Caption>({ kicker: '', title: '', text: '' });
  readonly status = new Store<{ loading: boolean; error: string; view: string }>({ loading: true, error: '', view: '' });

  constructor(
    canvas: HTMLCanvasElement,
    labels: HTMLElement,
    readonly cfg: ViewerConfig,
  ) {
    const e = new Engine(canvas, labels);
    this.engine = e;
    const url = (id: string) => (cfg.versions[id] ? `${cfg.base}data/${id}/${cfg.versions[id]}/` : '');
    this.galaxy = new GalaxyModule(
      e,
      { galaxy: url('gaia-dr4-galaxy'), neighbourhood: url('solar-neighbourhood') || undefined },
      this.bright,
    );
    this.cosmic = new CosmicModule(e, url('cosmic-web'), this.bright);
    this.solar = new SolarModule(e, `${cfg.base}textures/`, url('small-bodies'));
    this.neighbourhood = new NeighbourhoodModule(e, url('solar-neighbourhood'));
    e.add(this.solar);
    e.add(this.neighbourhood);
    e.add(this.galaxy);
    e.add(this.cosmic);
    // place the planets for the current time now, so the first view can be framed on them
    this.solar.advance(e.clock);
    // the solar system and the neighbourhood need no catalogue to be shown: their views exist from the start
    const sv = solarViewSpecs(this.solar);
    const solarLook = () => {
      this.galaxy.store.set({ method: false, sig: 0, exposure: 0, lumEx: 0, layers: this.galaxyLayers() });
      this.viewMode();
    };
    for (const id of SOLAR_IDS)
      this.views.push({ id, name: SV[id].name, scale: 'solar', text: SV[id].text, view: sv[id], look: solarLook });
    const nv = neighbourhoodViewSpecs();
    for (const id of NB_IDS)
      this.views.push({
        id,
        name: SV[id].name,
        scale: 'neighbourhood',
        text: SV[id].text,
        view: nv[id],
        look: () => {
          if (id === 'nearby') {
            this.galaxy.store.set({ method: false, sig: 0, exposure: 0, lumEx: 0, layers: this.galaxyLayers() });
            this.viewMode();
          } else {
            // the 100 pc census alone, in light: the sphere and its contents, without the stars beyond
            this.galaxy.store.set({ method: false, sig: 0, exposure: 0, lumEx: 2, layers: this.galaxyLayers(['nb']) });
            this.viewMode('lum');
          }
        },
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
            ...v,
            scale: 'galaxy',
            text: this.scaleText('galaxy', v.id) || GV[v.id].text,
            look: () => {
              this.galaxy.store.set({ method: false, exposure: 0, layers: this.galaxyLayers(), ...GalaxyModule.LOOK[v.id] });
              this.viewMode();
            },
          });
      }),
      this.neighbourhood.load(),
      this.cosmic.load().then(() => {
        for (const v of this.cosmic.views)
          this.views.push({
            ...v,
            scale: 'cosmic',
            text: this.scaleText('cosmic', v.id) || CV[v.id].text,
            look: () => {
              this.cosmic.look(v.id);
              this.cosmic.store.set({ layers: this.cosmicLayers() });
              this.viewMode();
            },
          });
      }),
    ];
    const r = await Promise.allSettled(jobs);
    const bad = r.find((x) => x.status === 'rejected') as PromiseRejectedResult | undefined;
    this.status.set({ loading: false, error: bad ? String(bad.reason) : '' });
  }

  /** the caption of a view: the text of the step that shows it in its scale's own tour (as on the original pages) */
  private scaleText(tour: TourId, view: string): string {
    return TOURS[tour].steps.find((st) => st.view === view)?.text || '';
  }

  /** galaxy layer switches: all on, or only the given ones */
  galaxyLayers(only?: string[]): Record<string, boolean> {
    return Object.fromEntries(GALAXY_LAYER_IDS.map((id) => [id, !only || only.includes(id)]));
  }

  /** cosmic layer switches: the default set (CF4 off), or only the given ones */
  cosmicLayers(only?: string[]): Record<string, boolean> {
    return Object.fromEntries(COSMIC_LAYERS.filter((l) => !l.hidden).map((l) => [l.id, only ? only.includes(l.id) : !l.off]));
  }

  /** a brightness mode chosen by a view or a tour step: undone (back to the user's own) by the next view that asks for none */
  private userMode: BrightMode = 'auto';
  private viewMode(mode?: BrightMode) {
    const want = mode ?? this.userMode;
    if (this.bright.get().mode !== want) this.bright.set({ mode: want });
  }

  /** the user chose a brightness mode: it stays until a view or a tour step asks for another */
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

  goView(id: string, instant = false) {
    const v = this.view(id);
    if (!v) {
      // not loaded yet: go when it is
      this.loading?.then(() => this.view(id) && this.goView(id, instant));
      return;
    }
    this.show(v, instant);
    this.caption.set({
      kicker: SCALE_NAMES[v.scale],
      title: v.name,
      text: v.text,
      tour: undefined,
      fig: v.id === 'fog' ? 'fog' : undefined,
      next: undefined,
    });
  }

  private show(v: AppView, instant: boolean, step?: TourStep) {
    v.look?.();
    if (step) {
      if (step.layers) {
        if (v.scale === 'cosmic') this.cosmic.store.set({ layers: this.cosmicLayers(step.layers) });
        else this.galaxy.store.set({ layers: this.galaxyLayers(step.layers) });
      }
      if (step.mode) this.viewMode(step.mode);
    }
    this.engine.nav.goView(typeof v.view === 'function' ? v.view() : v.view, instant);
    this.status.set({ view: v.id });
    if (!instant) history.replaceState(null, '', `#${v.id}`);
  }

  /** a tour: step i (out of range leaves the tour) */
  tour(id: TourId, i: number) {
    const T = TOURS[id];
    if (i < 0 || i >= T.steps.length) {
      this.endTour();
      return;
    }
    const st = T.steps[i];
    const go = () => {
      const v = this.view(st.view);
      if (v) this.show(v, false, st);
      return !!v;
    };
    if (!go()) this.loading?.then(() => this.caption.get().tour?.i === i && this.caption.get().tour?.id === id && go());
    history.replaceState(null, '', id === 'grand' ? `#tour-${i + 1}` : `#tour-${id}-${i + 1}`);
    this.caption.set({
      kicker: `${T.name} ${i + 1} / ${T.steps.length}${st.rung ? ` · ${st.rung}` : ''}`,
      title: st.title,
      text: st.text,
      tour: { id, i, n: T.steps.length },
      fig: st.fig,
      next: st.next,
    });
  }

  /** leave a tour: every layer back on, the brightness mode back to the user's */
  endTour() {
    if (!this.caption.get().tour) return;
    this.caption.set({ tour: undefined, next: undefined });
    this.galaxy.store.set({ layers: this.galaxyLayers() });
    this.cosmic.store.set({ layers: this.cosmicLayers() });
    this.viewMode();
  }

  /** the centre of the current scale (the Sun, the Galactic centre) back to the middle, keeping distance and direction */
  home() {
    const e = this.engine;
    const s = e.ctx.s;
    const anchor = s < 1500 ? 'sun' : 'gc';
    const off = e.camera.position.clone().sub(e.nav.controls.target);
    if (e.nav.mode === 'fly') e.nav.setMode('orbit');
    e.follow = null;
    e.nav.goView({ anchor, target: [0, 0, 0], cam: off.toArray() as [number, number, number] });
  }

  /** the camera's absolute position (Galactocentric pc) */
  camAbs(out = new Vector3()): Vector3 {
    return out.copy(this.engine.camera.position).sub(this.engine.world.position);
  }
}
