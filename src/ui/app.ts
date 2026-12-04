// The viewer application: one engine, the scale modules, the list of views and the grand tour. The React components
// (Viewer.tsx) only render panels around it and subscribe to its stores.
import { Vector3 } from 'three';
import { VIEWS as CV } from '../content/strings/zh/cosmic';
import { VIEWS as GV } from '../content/strings/zh/galaxy';
import { VIEWS as SV } from '../content/strings/zh/solar';
import { GRAND_TOUR } from '../content/tours/grand';
import { Store } from '../engine/core/store';
import type { ViewSpec } from '../engine/nav/navigator';
import { Engine } from '../engine/render/engine';
import { CosmicModule } from '../scales/cosmic/cosmic';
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
  tour?: { i: number; n: number };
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
    this.galaxy = new GalaxyModule(e, { galaxy: url('gaia-dr4-galaxy'), neighbourhood: url('solar-neighbourhood') || undefined });
    this.cosmic = new CosmicModule(e, url('cosmic-web'));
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
    const solarLook = () =>
      this.galaxy.store.set({ bright: 'auto', method: false, sig: 0, exposure: 0, layers: this.galaxyLayers() });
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
        look: () =>
          this.galaxy.store.set(
            id === 'nearby'
              ? { bright: 'auto', method: false, sig: 0, exposure: -1.5, layers: this.galaxyLayers() }
              : // the 100 pc census alone: the sphere and its contents, without the stars beyond
                { bright: 'lum', method: false, sig: 0, exposure: 2, layers: this.galaxyLayers(['nb']) },
          ),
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
            text: GV[v.id].text,
            look: () =>
              this.galaxy.store.set({ bright: 'auto', method: false, layers: this.galaxyLayers(), ...GalaxyModule.LOOK[v.id] }),
          });
      }),
      this.neighbourhood.load(),
      this.cosmic.load().then(() => {
        for (const v of this.cosmic.views)
          this.views.push({ ...v, scale: 'cosmic', text: CV[v.id].text, look: () => this.cosmic.look(v.id) });
      }),
    ];
    const r = await Promise.allSettled(jobs);
    const bad = r.find((x) => x.status === 'rejected') as PromiseRejectedResult | undefined;
    this.status.set({ loading: false, error: bad ? String(bad.reason) : '' });
  }

  /** galaxy layer switches: all on, or only the given ones */
  galaxyLayers(only?: string[]): Record<string, boolean> {
    return Object.fromEntries(GALAXY_LAYER_IDS.map((id) => [id, !only || only.includes(id)]));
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
    this.caption.set({ kicker: SCALE_NAMES[v.scale], title: v.name, text: v.text, tour: undefined });
  }

  private show(v: AppView, instant: boolean) {
    v.look?.();
    this.engine.nav.goView(typeof v.view === 'function' ? v.view() : v.view, instant);
    this.status.set({ view: v.id });
    if (!instant) history.replaceState(null, '', `#${v.id}`);
  }

  /** the grand tour: step i (clamped); -1 leaves the tour */
  tour(i: number) {
    if (i < 0 || i >= GRAND_TOUR.length) {
      this.caption.set({ tour: undefined });
      return;
    }
    const st = GRAND_TOUR[i];
    const v = this.view(st.view);
    if (v) this.show(v, false);
    else
      this.loading?.then(() => this.caption.get().tour?.i === i && this.view(st.view) && this.show(this.view(st.view)!, false));
    history.replaceState(null, '', `#tour-${i + 1}`);
    this.caption.set({ kicker: st.rung || '', title: st.title, text: st.text, tour: { i, n: GRAND_TOUR.length } });
  }

  /** the camera's absolute position (Galactocentric pc) */
  camAbs(out = new Vector3()): Vector3 {
    return out.copy(this.engine.camera.position).sub(this.engine.world.position);
  }
}
