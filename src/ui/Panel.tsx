// The side panel (a bottom sheet on narrow screens), in three tabs: 场景 (tours and scenes), 图层 (brightness and the
// layers of every scale, the current scale unfolded) and 设置 (quality, field of view, labels and the rest). With 说明
// on, every layer shows its explanation; off, only the essentials.

import { type ReactNode, useEffect, useState } from 'react';
import { CHAPTERS, SCENES, TOURS } from '../content/scenes';
import { LAYER_TEXT as CL, OVERLAY_TEXT } from '../content/strings/zh/cosmic';
import { LAYER_TEXT as GL, METHOD } from '../content/strings/zh/galaxy';
import { SITE } from '../content/strings/zh/site';
import { SMALL_GROUPS } from '../content/strings/zh/solar';
import {
  DENSITY_NAMES,
  HR_AXES,
  HR_NAMES,
  MODE_HINT,
  MODE_NAMES,
  MODE_TITLES,
  QUALITY_NAMES,
  UI,
} from '../content/strings/zh/ui';
import { fmtCount, fmtDist } from '../content/strings/zh/units';
import { BRIGHT_MODES } from '../scales/brightness';
import { COSMIC_LAYERS, slabThickness } from '../scales/cosmic/cosmic';
import { GALAXY_GROUPS, GALAXY_LAYER_IDS } from '../scales/galaxy/galaxy';
import { GROUP_COLORS } from '../scales/solar/smallBodies';
import type { App } from './app';
import { scaleOf, useFrame, useNav, useStore } from './Hud';
import { autoQuality, type Density, type Quality } from './settings';

type Kind = 'measured' | 'derived' | 'illustrative';
function Tag({ k }: { k: Kind }) {
  return (
    <span className={`tag ${k}`} title={SITE.kindText[k]}>
      {SITE.kind[k]}
    </span>
  );
}

function Check({
  on,
  set,
  children,
  title,
  desc,
}: {
  on: boolean;
  set: (v: boolean) => void;
  children: ReactNode;
  title?: string;
  desc?: ReactNode;
}) {
  return (
    <label className="row chk" title={title}>
      <input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} />
      <span>
        {children}
        {desc && <span className="ds">{desc}</span>}
      </span>
    </label>
  );
}

function Range({
  label,
  min,
  max,
  step,
  value,
  set,
  out,
  title,
  disabled,
}: {
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  set: (v: number) => void;
  out: string;
  title?: string;
  disabled?: boolean;
}) {
  return (
    <label className={`row rng${disabled ? ' dis' : ''}`} title={title}>
      <span>{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(e) => set(+e.target.value)}
      />
      <output>{out}</output>
    </label>
  );
}

function Sec({
  title,
  hint,
  children,
  open,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
  /** foldable: unfolded when true (follows changes of the value, e.g. the current scale) */
  open?: boolean;
}) {
  const head = (
    <h3>
      {title}
      {hint && <span className="hint">{hint}</span>}
    </h3>
  );
  if (open === undefined)
    return (
      <div className="sec">
        {head}
        {children}
      </div>
    );
  return (
    <details className="sec fold" open={open}>
      <summary>{head}</summary>
      {children}
    </details>
  );
}

/** a row of choices, one of them on */
function Seg<T extends string>({
  label,
  title,
  value,
  opts,
  set,
}: {
  label: string;
  title?: string;
  value: T;
  opts: [T, string][];
  set: (v: T) => void;
}) {
  return (
    <div className="ctl" title={title}>
      <span>{label}</span>
      <div className="seg">
        {opts.map(([v, n]) => (
          <button type="button" key={v} className={value === v ? 'on' : ''} aria-pressed={value === v} onClick={() => set(v)}>
            {n}
          </button>
        ))}
      </div>
    </div>
  );
}

const fmt = (n: number) => fmtCount(n);
const count = (drawn: number, all: number) => (drawn >= all * 0.995 ? fmt(all) : `${fmt(drawn)} / ${fmt(all)}`);
const ex = (v: number) => `×${(2 ** v).toFixed(v < -1.5 ? 2 : 1)}`;

// swatch colour of each star layer (on the HR legend and in the list)
const HR_COLOR: Record<string, string> = {
  nb: '#e9eef8',
  br: '#fff6e8',
  ob: '#8fb0ff',
  ms: '#fff1dc',
  md: '#ff9a4a',
  gi: '#ffc98a',
  wd: '#c3d4ff',
  cep: '#ffc24a',
  rr: '#7fd4ff',
  gc: '#ff8fb8',
  cl: '#ff8fb8',
  mc: '#c8a2ff',
  psr: '#7febe4',
  bh: '#c98cff',
};
/** the rows of the galaxy layer list: a layer, or a group of layers switched together (GALAXY_GROUPS) in the place
 * of its first member */
const GROUPED = new Set(Object.values(GALAXY_GROUPS).flat());
const GALAXY_ROWS: [string, string[]][] = GALAXY_LAYER_IDS.flatMap((id): [string, string[]][] => {
  const g = Object.entries(GALAXY_GROUPS).find(([, m]) => m[0] === id);
  if (g) return [[g[0], g[1]]];
  return GROUPED.has(id) ? [] : [[id, [id]]];
});
const HR_AT: Record<string, [number, number]> = {
  ob: [-0.3, -4.6],
  ms: [0.62, 3.2],
  md: [2.45, 10.4],
  gi: [2.0, -1.6],
  wd: [0.2, 13.4],
  rr: [0.5, 0.65],
  cep: [0.78, -4.35],
};

export type Tab = 'scenes' | 'layers' | 'settings';
export const TABS: [Tab, string][] = [
  ['scenes', UI.tabScenes],
  ['layers', UI.tabLayers],
  ['settings', UI.tabSettings],
];

export default function Panel({
  app,
  tab,
  setTab,
  onClose,
  home,
}: {
  app: App;
  tab: Tab;
  setTab: (t: Tab) => void;
  onClose: () => void;
  home: string;
}) {
  const [verbose, setVerbose] = useState(() => localStorage.getItem('cv-verbose') === '1');
  useEffect(() => localStorage.setItem('cv-verbose', verbose ? '1' : '0'), [verbose]);
  return (
    <aside className={`panel${verbose ? ' verbose' : ''}`}>
      <div className="ptop">
        <div className="tabs" role="tablist">
          {TABS.map(([t, n]) => (
            <button
              type="button"
              role="tab"
              key={t}
              aria-selected={tab === t}
              className={tab === t ? 'on' : ''}
              onClick={() => setTab(t)}
            >
              {n}
            </button>
          ))}
        </div>
        <span className="pbtns">
          {tab === 'layers' && (
            <button type="button" aria-pressed={verbose} title={UI.verboseTitle} onClick={() => setVerbose(!verbose)}>
              {UI.verbose}
            </button>
          )}
          <button type="button" aria-label={UI.close} title={UI.close} onClick={onClose}>
            ✕
          </button>
        </span>
      </div>
      {tab === 'scenes' && (
        <>
          <ToursSec app={app} />
          <ViewsSec app={app} />
        </>
      )}
      {tab === 'layers' && <LayersTab app={app} />}
      {tab === 'settings' && <SettingsTab app={app} />}
      <div className="sec foot">
        <a className="linkish" href={`${home}datasets/`}>
          {UI.about}
        </a>
        {tab === 'settings' && <p className="hint">{UI.keys}</p>}
        {tab === 'scenes' && <p className="hint">{UI.scaleNote}</p>}
      </div>
    </aside>
  );
}

/** brightness on top, then the layers of each scale; the scale on screen unfolded */
function LayersTab({ app }: { app: App }) {
  useFrame(app, 1000);
  const cur = scaleOf(app.engine.ctx.s);
  return (
    <>
      <BrightSec app={app} />
      <SolarSec app={app} open={cur === 'solar'} />
      <NbSec app={app} open={cur === 'neighbourhood'} />
      <GalaxySec app={app} open={cur === 'galaxy'} />
      <CosmicSec app={app} open={cur === 'cosmic'} />
    </>
  );
}

function ToursSec({ app }: { app: App }) {
  const cap = useStore(app.caption);
  const T = TOURS.grand;
  return (
    <Sec title={UI.secTours}>
      <div className="tours">
        <button type="button" className={`tour${cap.tour?.id === 'grand' ? ' on' : ''}`} onClick={() => app.tour('grand', 0)}>
          ▶ {T.name}
          <small>{T.blurb}</small>
        </button>
      </div>
    </Sec>
  );
}

/** every scene, by chapter; each chapter is also a tour of its own */
function ViewsSec({ app }: { app: App }) {
  const status = useStore(app.status);
  const cap = useStore(app.caption);
  return (
    <Sec title={UI.secViews}>
      {CHAPTERS.map((c) => (
        <div key={c.id} className="vgroup">
          <h4>
            <button
              type="button"
              className={`chap${cap.tour?.id === c.id ? ' on' : ''}`}
              title={UI.playChapter(c.name)}
              onClick={() => app.tour(c.id, 0)}
            >
              ▶ {c.name}
            </button>
            <small>{c.blurb}</small>
          </h4>
          <div className="views">
            {SCENES.filter((sc) => sc.chapter === c.id).map((sc) => (
              <button
                type="button"
                key={sc.id}
                className={status.view === sc.id ? 'on' : ''}
                onClick={() => {
                  app.endTour();
                  app.goScene(sc.id);
                }}
              >
                {sc.title}
              </button>
            ))}
          </div>
        </div>
      ))}
    </Sec>
  );
}

function BrightSec({ app }: { app: App }) {
  const b = useStore(app.bright);
  const g = useStore(app.galaxy.store);
  const c = useStore(app.cosmic.store);
  const dens = b.mode === 'dens';
  return (
    <Sec title={UI.secBright}>
      <div className="seg four">
        {BRIGHT_MODES.map((m) => (
          <button
            type="button"
            key={m}
            className={b.mode === m ? 'on' : ''}
            aria-pressed={b.mode === m}
            title={MODE_TITLES[m]}
            onClick={() => app.setMode(m)}
          >
            {MODE_NAMES[m]}
          </button>
        ))}
      </div>
      <p className="hint">{MODE_HINT[b.mode]}</p>
      <details className="fine">
        <summary>{UI.fineBright}</summary>
        <h4>{UI.secStars}</h4>
        <Range
          label={UI.exposure}
          min={-4}
          max={4}
          step={0.1}
          value={g.exposure}
          set={(v) => app.galaxy.store.set({ exposure: v })}
          out={ex(g.exposure)}
        />
        <Range
          label={UI.sig}
          title={UI.sigTitle}
          min={0}
          max={1}
          step={0.05}
          value={g.sig}
          set={(v) => app.galaxy.store.set({ sig: v })}
          out={`×${Math.round(1000 ** g.sig)}`}
        />
        <Check on={g.method} set={(v) => app.galaxy.store.set({ method: v })} title={UI.methodTitle}>
          {UI.method}
        </Check>
        {g.method && (
          <div className="mleg">
            {Object.values(METHOD).map((m) => (
              <span key={m.name}>
                <i style={{ background: m.color }} />
                {m.name}
              </span>
            ))}
          </div>
        )}
        <h4>{UI.secGalaxies}</h4>
        <Range
          label={UI.exposure}
          min={-4}
          max={4}
          step={0.1}
          value={c.exposure}
          set={(v) => app.cosmic.store.set({ exposure: v })}
          out={ex(c.exposure)}
        />
        <Range
          label={UI.lw}
          title={UI.lwTitle}
          min={0}
          max={1}
          step={0.05}
          value={c.lw}
          disabled={b.mode !== 'lum' && b.mode !== 'auto'}
          set={(v) => app.cosmic.store.set({ lw: v })}
          out={`${Math.round(c.lw * 100)}%`}
        />
        <Range
          label={UI.comp}
          title={dens ? UI.compDens : UI.compTitle}
          min={0}
          max={1}
          step={0.05}
          value={c.comp}
          disabled={dens}
          set={(v) => app.cosmic.store.set({ comp: v })}
          out={`${Math.round(c.comp * 100)}%`}
        />
        <Check on={c.survey} set={(v) => app.cosmic.store.set({ survey: v })} title={UI.surveyTitle}>
          {UI.survey}
        </Check>
      </details>
    </Sec>
  );
}

function SolarSec({ app, open }: { app: App; open: boolean }) {
  const so = useStore(app.solar.store);
  return (
    <Sec title={UI.secSolar} open={open}>
      <Check on={so.orbits} set={(v) => app.solar.store.set({ orbits: v })}>
        <Tag k="measured" /> {UI.orbits}
      </Check>
      <Check on={so.small} set={(v) => app.solar.store.set({ small: v })}>
        <Tag k="measured" /> {UI.small}
      </Check>
      {so.small && (
        <div className="sub">
          {SMALL_GROUPS.map((n, i) => (
            <Check
              key={n}
              on={so.smallGroups[i]}
              set={(v) => app.solar.store.set({ smallGroups: so.smallGroups.map((x, j) => (j === i ? v : x)) })}
            >
              <i className="sw" style={{ background: GROUP_COLORS[i], color: GROUP_COLORS[i] }} />
              {n}
            </Check>
          ))}
          {!so.smallGroups[2] && (
            <p className="hint">
              <Tag k="illustrative" /> {UI.beltSketch}
            </p>
          )}
        </div>
      )}
    </Sec>
  );
}

function NbSec({ app, open }: { app: App; open: boolean }) {
  const nb = useStore(app.neighbourhood.store);
  return (
    <Sec title={UI.secNb} open={open}>
      <Check on={nb.lines} set={(v) => app.neighbourhood.store.set({ lines: v })}>
        <Tag k="illustrative" /> {UI.consLines}
      </Check>
      <Check on={nb.derived} set={(v) => app.neighbourhood.store.set({ derived: v })} title={UI.derivedTitle}>
        <Tag k="derived" /> {UI.derived}
      </Check>
      <Check on={nb.illus} set={(v) => app.neighbourhood.store.set({ illus: v })} title={UI.illusTitle}>
        <Tag k="illustrative" /> {UI.illus}
      </Check>
    </Sec>
  );
}

function Hrd({ app }: { app: App }) {
  const g = useStore(app.galaxy.store);
  const h = app.galaxy.extras?.hrd;
  if (!h) return null;
  const W = 420;
  const H = 460;
  const px = (c: number) => (((c - h.xr[0]) / (h.xr[1] - h.xr[0])) * W).toFixed(1);
  const py = (m: number) => (((m - h.yr[0]) / (h.yr[1] - h.yr[0])) * H).toFixed(1);
  const tog = (id: string) => app.galaxy.store.set({ layers: { ...g.layers, [id]: g.layers[id] === false } });
  return (
    <div className="hrd">
      <img src={app.galaxy.ds.o.url + h.img} alt="" />
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
        <title>{HR_AXES.title}</title>
        {Object.entries(h.regions).map(([id, poly]) =>
          GL[id] ? (
            // biome-ignore lint/a11y/useSemanticElements: an SVG region cannot be a <button>
            <g
              key={id}
              className={`reg${g.layers[id] === false ? ' off' : ''}`}
              style={{ ['--c' as string]: HR_COLOR[id] }}
              tabIndex={0}
              role="button"
              aria-label={GL[id].name}
              onClick={() => tog(id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  tog(id);
                }
              }}
            >
              <title>{GL[id].name}</title>
              <polygon points={poly.map((p) => `${px(p[0])},${py(p[1])}`).join(' ')} />
              {HR_AT[id] && (
                <text x={px(HR_AT[id][0])} y={py(HR_AT[id][1])}>
                  {HR_NAMES[id]}
                </text>
              )}
            </g>
          ) : null,
        )}
      </svg>
      <span className="ax ax-x">{HR_AXES.x}</span>
      <span className="ax ax-y">{HR_AXES.y}</span>
    </div>
  );
}

function GalaxySec({ app, open }: { app: App; open: boolean }) {
  useFrame(app, 1000);
  const g = useStore(app.galaxy.store);
  const counts = Object.fromEntries(app.galaxy.ready ? app.galaxy.counts().map((c) => [c.id, c]) : []);
  return (
    <Sec title={UI.secGalaxy} hint={UI.galaxyHint} open={open}>
      <Hrd app={app} />
      <ul className="layers">
        {GALAXY_ROWS.filter(([id]) => GL[id]).map(([id, ids]) => {
          const cs = ids.map((m) => counts[m]).filter(Boolean);
          const ct = cs.length
            ? { drawn: cs.reduce((a, c) => a + c.drawn, 0), count: cs.reduce((a, c) => a + c.count, 0) }
            : undefined;
          const ms = app.galaxy.ready ? [...new Set(ids.flatMap((m) => app.galaxy.methods(m)))] : [];
          const n = ids.filter((m) => g.layers[m] !== false).length;
          return (
            <li key={id}>
              <label>
                <input
                  type="checkbox"
                  checked={n > 0}
                  ref={(el) => {
                    // a group with only some of its layers on (a scene may show only the young clusters)
                    if (el) el.indeterminate = n > 0 && n < ids.length;
                  }}
                  onChange={(e) =>
                    app.galaxy.store.set({
                      layers: { ...g.layers, ...Object.fromEntries(ids.map((m) => [m, n < ids.length || e.target.checked])) },
                    })
                  }
                />
                <span className="nm">
                  <i className="sw" style={{ background: HR_COLOR[id], color: HR_COLOR[id] }} />
                  {GL[id].name}
                </span>
                <span className="ct">{ct ? count(ct.drawn, ct.count) : ''}</span>
                <span className="mt">
                  {ms.map((m, i) => (
                    <i key={m} style={{ color: (METHOD[m] || METHOD.parallax).color }}>
                      {i ? ' · ' : ''}
                      {(METHOD[m] || METHOD.parallax).name}
                    </i>
                  ))}
                </span>
                <span className="ds">{GL[id].desc}</span>
              </label>
            </li>
          );
        })}
      </ul>
      <Check on={g.neb} set={(v) => app.galaxy.store.set({ neb: v })}>
        <Tag k="illustrative" /> {UI.neb}
      </Check>
      <Check on={g.model} set={(v) => app.galaxy.store.set({ model: v })}>
        <Tag k="illustrative" /> {UI.model}
      </Check>
      <Check on={g.rings} set={(v) => app.galaxy.store.set({ rings: v })}>
        <Tag k="illustrative" /> {UI.galaxyRings}
      </Check>
      <Check on={g.dm} set={(v) => app.galaxy.store.set({ dm: v })} title={UI.dmTitle}>
        <Tag k="derived" /> {UI.dm}
      </Check>
    </Sec>
  );
}

const STRUCT: [keyof typeof OVERLAY_TEXT & ('fil' | 'void' | 'iso' | 'zoa' | 'cmb'), Kind][] = [
  ['fil', 'derived'],
  ['void', 'derived'],
  ['iso', 'derived'],
  ['zoa', 'derived'],
  ['cmb', 'measured'],
];

function CosmicSec({ app, open }: { app: App; open: boolean }) {
  useFrame(app, 1000);
  const c = useStore(app.cosmic.store);
  const layers = app.cosmic.ds.layers;
  const slab = (k: 'eq' | 'view') => {
    if (c.slab && c.slabKind === k) app.cosmic.store.set({ slab: false });
    else {
      app.cosmic.setPlane(k);
      app.cosmic.store.set({ slab: true });
    }
  };
  return (
    <Sec title={UI.secCosmic} hint={UI.cosmicHint} open={open}>
      <ul className="layers">
        {COSMIC_LAYERS.filter((l) => !l.hidden && CL[l.id]).map((l) => {
          const L = layers.get(l.id);
          return (
            <li key={l.id}>
              <label>
                <input
                  type="checkbox"
                  checked={c.layers[l.id] !== false}
                  onChange={(e) => app.cosmic.store.set({ layers: { ...c.layers, [l.id]: e.target.checked } })}
                />
                <span className="nm">
                  <i className="sw" style={{ background: l.sc, color: l.sc }} />
                  {CL[l.id].name}
                </span>
                <span className="ct">{L?.count ? count(L.live ? L.drawn : 0, L.count) : ''}</span>
                <span className="mt">
                  {CL[l.id].src} · {CL[l.id].dist}
                </span>
                <span className="ds">{CL[l.id].desc}</span>
              </label>
            </li>
          );
        })}
      </ul>
      <h4>
        {UI.secStructure}
        <span className="hint">{UI.structureHint}</span>
      </h4>
      {STRUCT.map(([k, kind]) => (
        <Check key={k} on={c[k]} set={(v) => app.cosmic.store.set({ [k]: v })}>
          <Tag k={kind} /> {OVERLAY_TEXT[k]}
        </Check>
      ))}
      {c.cmb && (
        <Range
          label={UI.cmbK}
          min={0}
          max={5}
          step={0.1}
          value={c.cmbK}
          set={(v) => app.cosmic.store.set({ cmbK: v })}
          out={`${Math.round(c.cmbK * 100)}%`}
        />
      )}
      <Check on={c.rings} set={(v) => app.cosmic.store.set({ rings: v })}>
        <Tag k="illustrative" /> {UI.cosmicRings}
      </Check>
      <div className="ctl" title={UI.slabTitle}>
        <span>{UI.slab}</span>
        <div className="seg">
          <button
            type="button"
            className={c.slab && c.slabKind === 'eq' ? 'on' : ''}
            title={UI.slabEqTitle}
            onClick={() => slab('eq')}
          >
            {UI.slabEq}
          </button>
          <button
            type="button"
            className={c.slab && c.slabKind === 'view' ? 'on' : ''}
            title={UI.slabViewTitle}
            onClick={() => slab('view')}
          >
            {UI.slabView}
          </button>
        </div>
      </div>
      {c.slab && (
        <>
          <Range
            label={UI.slabW}
            min={0}
            max={1}
            step={0.01}
            value={c.slabW}
            set={(v) => app.cosmic.store.set({ slabW: v })}
            out={fmtDist(slabThickness(c.slabW))}
          />
          <p className="hint">{UI.slabHint}</p>
        </>
      )}
      <Check on={c.sg} set={(v) => app.cosmic.setFrame(v)} title={UI.sgTitle}>
        {UI.sg}
      </Check>
    </Sec>
  );
}

function SettingsTab({ app }: { app: App }) {
  const set = useStore(app.settings);
  const c = useStore(app.cosmic.store);
  const g = useStore(app.galaxy.store);
  const so = useStore(app.solar.store);
  const nb = useStore(app.neighbourhood.store);
  const nav = useNav(app);
  const [labels, setLabels] = useState(app.engine.labels.enabled);
  const auto = autoQuality();
  return (
    <>
      <Sec title={UI.secView}>
        <Seg<Quality | 'auto'>
          label={UI.quality}
          title={UI.qualityTitle}
          value={set.quality ?? 'auto'}
          opts={[
            ['auto', UI.qualityAuto(QUALITY_NAMES[auto])],
            ['low', QUALITY_NAMES.low],
            ['mid', QUALITY_NAMES.mid],
            ['high', QUALITY_NAMES.high],
          ]}
          set={(v) => app.settings.set({ quality: v === 'auto' ? null : v })}
        />
        <Range
          label={UI.fov}
          title={UI.fovTitle}
          min={40}
          max={90}
          step={1}
          value={set.fov}
          set={(v) => app.settings.set({ fov: v })}
          out={`${set.fov}°`}
        />
        <Range
          label={UI.sharpStars}
          title={UI.sharpTitle}
          min={0}
          max={1}
          step={0.05}
          value={g.sharp}
          set={(v) => app.galaxy.store.set({ sharp: v })}
          out={UI.sharpVal(g.sharp)}
        />
        <Range
          label={UI.sharpGalaxies}
          title={UI.sharpTitle}
          min={0}
          max={1}
          step={0.05}
          value={c.sharp}
          set={(v) => app.cosmic.store.set({ sharp: v })}
          out={UI.sharpVal(c.sharp)}
        />
        <Check on={c.sys} set={(v) => app.setSys(v)} title={UI.sysTitle}>
          {UI.sys}
        </Check>
      </Sec>
      <Sec title={UI.secLabels}>
        <Check
          on={labels}
          set={(v) => {
            app.engine.labels.enabled = v;
            setLabels(v);
            app.engine.dirty();
          }}
        >
          {UI.labels}
        </Check>
        <Seg<Density>
          label={UI.labelCount}
          value={set.labels}
          opts={(['few', 'mid', 'many'] as const).map((k) => [k, DENSITY_NAMES[k]])}
          set={(v) => app.settings.set({ labels: v })}
        />
        <Check on={nb.names} set={(v) => app.neighbourhood.store.set({ names: v })}>
          {UI.starNames}
        </Check>
      </Sec>
      <Sec title={UI.secSolarSet}>
        <Check on={so.schematic} set={(v) => app.solar.store.set({ schematic: v })} title={UI.schematicTitle}>
          <Tag k="illustrative" /> {UI.schematic}
        </Check>
        <Check on={set.timebar} set={(v) => app.settings.set({ timebar: v })} title={UI.timebarTitle}>
          {UI.timebar}
        </Check>
      </Sec>
      <Sec title={UI.secStarsSet}>
        <Check on={set.near} set={(v) => app.setNear(v)} title={UI.nearTitle}>
          {UI.near}
        </Check>
      </Sec>
      <Sec title={UI.secMove}>
        <Check on={nav.spin} set={(v) => nav.setSpin(v)}>
          {UI.spin}
        </Check>
      </Sec>
    </>
  );
}
