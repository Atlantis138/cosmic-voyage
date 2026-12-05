// Everything drawn over the canvas: the title, the navigation switch, the scale rail, the scale bar and position, the
// caption and tour card, the loading progress, the time bar of the solar system and the touch joystick. The side panel
// is in Panel.tsx. The components only read the app's stores and call its methods; all state lives in the engine and
// the scale modules.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Vector3 } from 'three';
import { RAIL, SCENE_BY_ID, TOURS } from '../content/scenes';
import { TIME_RATES, TIME_UI } from '../content/strings/zh/solar';
import { UI } from '../content/strings/zh/ui';
import { fmtCount, fmtDist, fmtGyr } from '../content/strings/zh/units';
import type { Store } from '../engine/core/store';
import { jdToDate } from '../engine/core/time';
import { SUN_POSITION } from '../engine/core/units';
import { PC_LY } from '../scales/common';
import { GALAXY_MARKERS } from '../scales/galaxy/galaxy';
import { type App, SCALE_NAMES, type ScaleId } from './app';
import Panel, { TABS, type Tab } from './Panel';

export function useStore<T extends object>(s: Store<T>): T {
  return useSyncExternalStore(s.subscribe.bind(s), s.getSnapshot.bind(s));
}

/** re-render on engine frames, at most every `ms` milliseconds */
export function useFrame(app: App, ms = 200): number {
  const [n, setN] = useState(0);
  useEffect(() => {
    let last = 0;
    return app.engine.onFrame(() => {
      const t = performance.now();
      if (t - last > ms) {
        last = t;
        setN((x) => x + 1);
      }
    });
  }, [app, ms]);
  return n;
}

export function useNav(app: App) {
  const nav = app.engine.nav;
  const [, setN] = useState(0);
  useEffect(() => nav.subscribe(() => setN((x) => x + 1)), [nav]);
  return nav;
}

export function scaleOf(s: number): ScaleId {
  return s < 0.5 ? 'solar' : s < 400 ? 'neighbourhood' : s < 6e5 ? 'galaxy' : 'cosmic';
}

const wide = () => innerWidth >= 900 && !matchMedia('(pointer:coarse)').matches;
const narrow = () => innerWidth <= 760;

/** localStorage, which may be missing or refuse (private browsing) */
function stored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function store(key: string, v: string) {
  try {
    localStorage.setItem(key, v);
  } catch {
    // not kept
  }
}

/** the panel opens by itself on wide screens at the first visit only; afterwards it stays as the reader leaves it */
function firstPanel(): Tab | null {
  if (!wide() || stored('cv-panel-seen')) return null;
  store('cv-panel-seen', '1');
  return 'scenes';
}

/** The parts of the interface the scene labels must keep clear of (their screen boxes, refreshed a few times a
 * second: they move when the panel opens or the caption grows). */
function useReserved(app: App) {
  useEffect(() => {
    let last = '';
    const sel = '.head h1, .head .sub, .head .back, .navbar, .rail, .scalebar, .caption, .panel, .timebar, .toast, .joy';
    const t = window.setInterval(() => {
      const out: number[][] = [];
      for (const el of document.querySelectorAll<HTMLElement>(sel)) {
        const r = el.getBoundingClientRect();
        if (r.width && r.height) out.push([r.left - 4, r.top - 4, r.right + 4, r.bottom + 4]);
      }
      const key = out.map((r) => r.map(Math.round).join()).join('|');
      if (key !== last) {
        last = key;
        app.engine.labels.reserved = out;
        app.engine.dirty();
      }
    }, 300);
    return () => clearInterval(t);
  }, [app]);
}

export default function Hud({ app, home }: { app: App; home: string }) {
  const status = useStore(app.status);
  // the panel's tab, or null when closed
  const [tab, setTab] = useState<Tab | null>(firstPanel);
  const panel = tab !== null;
  useReserved(app);
  // (keyboard order: the controls and the panel first, then the caption, the scale rail last)
  return (
    <div className={`hud${panel ? ' with-panel' : ''}`}>
      <Head app={app} home={home} />
      <NavBar app={app} tab={tab} setTab={(t) => setTab(t === tab ? null : t)} />
      {tab && <Panel app={app} tab={tab} setTab={setTab} onClose={() => setTab(null)} home={home} />}
      <Caption app={app} />
      <Rail app={app} />
      <ScaleBar app={app} />
      <Progress app={app} />
      {status.error && <div className="toast err">{UI.loadError(status.error)}</div>}
      <GlLost app={app} />
      {SHOW_STATS && <Stats app={app} />}
      <TimeBar app={app} />
      <Joystick app={app} />
    </div>
  );
}

const SHOW_STATS = typeof location !== 'undefined' && new URLSearchParams(location.search).has('stats');

/** ?stats: what the rendering costs, for checking performance on a device */
function Stats({ app }: { app: App }) {
  const [, tick] = useState(0);
  const last = useRef({ t: performance.now(), f: app.engine.stats.frames, fps: 0 });
  useEffect(() => {
    const id = window.setInterval(() => {
      const now = performance.now();
      const l = last.current;
      l.fps = ((app.engine.stats.frames - l.f) * 1000) / (now - l.t);
      l.t = now;
      l.f = app.engine.stats.frames;
      tick((x) => x + 1);
    }, 1000);
    return () => clearInterval(id);
  }, [app]);
  const e = app.engine;
  const S = UI.stats;
  const mb = [...app.galaxy.datasets, app.cosmic.ds].reduce((a, d) => a + d.bytesDone, 0) / 1e6;
  const sky = app.galaxy.skyInfo();
  const rows: [string, string][] = [
    [S.fps, last.current.fps.toFixed(0)],
    [S.ms, e.stats.ms.toFixed(1)],
    [S.points, fmtCount(e.stats.points, 1e6)],
    [S.calls, String(e.stats.calls)],
    [S.dpr, e.dpr.toFixed(2)],
    [S.sky, sky ? String(sky) : S.skyOff],
    [S.mb, mb.toFixed(1)],
  ];
  return (
    <dl className="stats">
      {rows.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** a notice while the GPU context is lost */
function GlLost({ app }: { app: App }) {
  const [lost, setLost] = useState(app.engine.contextLost);
  useEffect(() => app.engine.onContextChange(setLost), [app]);
  return lost ? <div className="toast err">{UI.glLost}</div> : null;
}

const fmtN = (n: number) => (n ? fmtCount(n, 1e6) : '');

function Head({ app, home }: { app: App; home: string }) {
  useFrame(app, 500);
  const status = useStore(app.status);
  const g = app.galaxy;
  const c = app.cosmic;
  const sum = (ls: { drawn: number }[]) => ls.reduce((a, l) => a + l.drawn, 0);
  const stars = g.ready && g.fade > 0.05 ? sum(g.counts().filter((l) => !GALAXY_MARKERS.includes(l.id))) : 0;
  const gals = c.ready && c.fade > 0.05 ? sum([...c.ds.layers.values()].filter((L) => L.live && L.spec.id !== 'void')) : 0;
  return (
    <header className="head">
      <a className="back" href={home} title={UI.homeTitle}>
        {UI.home}
      </a>
      <h1>{UI.title}</h1>
      <p className="sub">
        {SCALE_NAMES[scaleOf(app.engine.ctx.s)]} · {UI.shown(fmtN(stars), fmtN(gals))}
      </p>
      {status.loading && <p className="sub load">{UI.loading}</p>}
    </header>
  );
}

function NavBar({ app, tab, setTab }: { app: App; tab: Tab | null; setTab: (t: Tab) => void }) {
  const nav = useNav(app);
  const [done, setDone] = useState('');
  const flash = (msg: string) => {
    setDone(msg);
    setTimeout(() => setDone(''), 2000);
  };
  // the system's share sheet where there is one (phones), else copy the address
  const share = async () => {
    const url = location.href;
    if (navigator.share && matchMedia('(pointer:coarse)').matches) {
      try {
        await navigator.share({ title: document.title, url });
        return;
      } catch (e) {
        if ((e as Error).name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      flash(UI.copied);
    } catch {
      flash(UI.copyFailed);
    }
  };
  return (
    <div className="navbar">
      <div className="seg pill">
        <button
          type="button"
          className={nav.mode === 'orbit' ? 'on' : ''}
          aria-pressed={nav.mode === 'orbit'}
          title={UI.orbitTitle}
          onClick={() => nav.setMode('orbit')}
        >
          {UI.orbit}
        </button>
        <button
          type="button"
          className={nav.mode === 'fly' ? 'on' : ''}
          aria-pressed={nav.mode === 'fly'}
          title={UI.flyTitle}
          onClick={() => nav.setMode('fly')}
        >
          {UI.fly}
        </button>
      </div>
      {nav.mode === 'fly' && (
        <div className="flyhud">
          <button type="button" aria-label={UI.slower} title={UI.slower} onClick={() => nav.speedStep(-1)}>
            −
          </button>
          <span>{UI.speed(nav.lvl)}</span>
          <button type="button" aria-label={UI.faster} title={UI.faster} onClick={() => nav.speedStep(1)}>
            +
          </button>
        </div>
      )}
      <button type="button" className="pillbtn" title={UI.shareTitle} onClick={share}>
        {done || UI.share}
      </button>
      {/* the panel's three entries, while it is closed (open, its own tabs take over) */}
      {!tab && (
        <div className="seg pill entries">
          {TABS.map(([t, n]) => (
            <button
              type="button"
              key={t}
              className={tab === t ? 'on' : ''}
              aria-expanded={tab === t}
              title={t === 'settings' ? UI.tabSettingsTitle : undefined}
              onClick={() => setTab(t)}
            >
              {t === 'settings' ? '⚙' : n}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** the ladder of scales: one button per power of ten in light years, the current one lit */
function Rail({ app }: { app: App }) {
  useFrame(app, 300);
  const status = useStore(app.status);
  const ly = app.engine.ctx.s * PC_LY * 2;
  const e = Math.log10(Math.max(ly, 1e-9));
  let cur = RAIL[0].scene;
  let best = 1e9;
  for (const r of RAIL)
    if (Math.abs(r.exp - e) < best) {
      best = Math.abs(r.exp - e);
      cur = r.scene;
    }
  return (
    <div className="rail">
      <button type="button" className="homebtn" title={UI.homeBtn} aria-label={UI.homeBtn} onClick={() => app.home()}>
        ⊙
      </button>
      {RAIL.map((r) => (
        <button
          type="button"
          key={r.scene}
          title={UI.railTitle(SCENE_BY_ID[r.scene].title, r.exp)}
          className={`${cur === r.scene && best < 0.8 ? 'near' : ''} ${status.view === r.scene ? 'on' : ''} ${r.exp % 2 ? 'odd' : ''}`}
          onClick={() => {
            app.endTour();
            app.goScene(r.scene);
          }}
        >
          10<sup>{r.exp}</sup>
        </button>
      ))}
      <span>{UI.railUnit}</span>
    </div>
  );
}

const tmp = new Vector3();
const SUN = new Vector3(...SUN_POSITION);

/** a bar of a round length at the centre of the view, and where the camera is */
function ScaleBar({ app }: { app: App }) {
  useFrame(app, 150);
  const e = app.engine;
  const ctx = e.ctx;
  // css pixels per parsec at the distance of the centre of the view
  const pxPerPc = ctx.pxScale / e.dpr / Math.max(ctx.sGeo, 1e-15);
  const maxPc = 130 / pxPerPc;
  let len = 10 ** Math.floor(Math.log10(maxPc * PC_LY));
  for (const k of [5, 2])
    if (len * k <= maxPc * PC_LY) {
      len *= k;
      break;
    }
  const pc = len / PC_LY;
  const cam = app.camAbs(tmp);
  const dSun = cam.distanceTo(SUN);
  const dGc = cam.length();
  const parts: string[] = [`${UI.dSun} ${fmtDist(dSun)}`];
  if (dSun > 3000) parts.push(`${dSun > 2e5 ? UI.dMw : UI.dGc} ${fmtDist(dGc)}`);
  // nearer than ~10 Mpc, redshifts are dominated by peculiar motions: no Hubble-flow readout there
  if (dSun > 1e7) {
    const z = app.cosmic.zOfD(dSun);
    parts.push(UI.redshift(z < 0.1 ? z.toFixed(3) : z.toFixed(2), fmtGyr(app.cosmic.tOfD(dSun))));
  }
  return (
    <div className="scalebar" aria-hidden="true">
      <div className="bar">
        <i style={{ width: `${(pc * pxPerPc).toFixed(1)}px` }} />
        <span>{fmtDist(pc)}</span>
      </div>
      <div className="where">{parts.join(' · ')}</div>
    </div>
  );
}

function Caption({ app }: { app: App }) {
  const cap = useStore(app.caption);
  const cs = useStore(app.cosmic.store);
  // Wide screens: a new caption reopens the card. Phones: the card is one line (title and tour buttons) unless the
  // reader opened it, and stays as the reader left it, so the picture is not covered at every stop.
  const [min, setMin] = useState(() => narrow() && stored('cv-caption-open') !== '1');
  useEffect(() => {
    if (cap.title && !narrow()) setMin(false);
  }, [cap.title]);
  const toggle = () => {
    if (narrow()) store('cv-caption-open', min ? '1' : '0');
    setMin(!min);
  };
  if (!cap.title) return null;
  const t = cap.tour;
  return (
    <section className={`caption${min ? ' min' : ''}`} aria-live="polite">
      <button type="button" className="capmin" aria-label={min ? UI.expand : UI.minimize} aria-expanded={!min} onClick={toggle}>
        {min ? '+' : '–'}
      </button>
      {cap.kicker && <div className="kicker">{cap.kicker}</div>}
      {min ? (
        <h2>
          <button type="button" className="captitle" onClick={toggle} aria-label={`${cap.title}：${UI.expand}`}>
            {cap.title}
          </button>
        </h2>
      ) : (
        <h2>{cap.title}</h2>
      )}
      {cap.hint && <p className="capHint">{cap.hint}</p>}
      <p>{cap.text}</p>
      {cap.more && (
        <details key={cap.title}>
          <summary>{UI.more}</summary>
          <p>{cap.more}</p>
        </details>
      )}
      {cap.fig === 'fog' && (
        <button type="button" className="capbtn" onClick={() => app.showSys(!cs.sys)}>
          {cs.sys ? UI.fogRelease : UI.fogBack}
        </button>
      )}
      {cap.next && t && t.i + 1 === t.n && (
        <button type="button" className="capbtn link" onClick={() => app.tour(cap.next!, 0)}>
          {UI.nextTour(TOURS[cap.next].name)}
        </button>
      )}
      {t && (
        <nav className="capnav">
          <button type="button" aria-label={UI.prev} title={UI.prev} disabled={t.i === 0} onClick={() => app.tour(t.id, t.i - 1)}>
            ‹
          </button>
          <span>
            {t.i + 1} / {t.n}
          </span>
          <button
            type="button"
            aria-label={UI.next}
            title={UI.next}
            disabled={t.i + 1 >= t.n}
            onClick={() => app.tour(t.id, t.i + 1)}
          >
            ›
          </button>
          <button type="button" className="exit" onClick={() => app.endTour()}>
            {UI.endTour}
          </button>
        </nav>
      )}
    </section>
  );
}

/** a thin line along the top while catalogue chunks stream in */
function Progress({ app }: { app: App }) {
  useFrame(app, 300);
  const ds = [...app.galaxy.datasets, app.cosmic.ds];
  let tot = 0;
  let done = 0;
  for (const d of ds) {
    tot += d.bytesTotal;
    done += d.bytesDone;
  }
  const busy = ds.some((d) => d.busy) && tot > 0;
  const pct = tot ? Math.min(100, (100 * done) / tot) : 100;
  return (
    <div className={`progress${busy ? ' on' : ''}`} title={busy ? UI.streaming(Math.round(pct)) : undefined}>
      <i style={{ width: `${pct.toFixed(1)}%` }} />
    </div>
  );
}

/** the signed ladder of time rates: reverse from fastest to slowest, then forward from slowest to fastest */
const LADDER = [...TIME_RATES.map(([r]) => -r).reverse(), ...TIME_RATES.map(([r]) => r)];
const rateName = (r: number) => {
  const n = TIME_RATES.find(([x]) => x === Math.abs(r))?.[1] ?? '';
  return r < 0 ? TIME_UI.back(n) : n;
};

function TimeBar({ app }: { app: App }) {
  useFrame(app, 500);
  const set = useStore(app.settings);
  const clock = app.engine.clock;
  const [, setN] = useState(0);
  // the rate to resume with after a pause
  const [last, setLast] = useState(1);
  useEffect(() => clock.subscribe(() => setN((x) => x + 1)), [clock]);
  if (!set.timebar || scaleOf(app.engine.ctx.s) !== 'solar') return null;
  const d = jdToDate(clock.jd);
  const pad = (x: number) => String(x).padStart(2, '0');
  const ds = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const r = clock.rate;
  const step = (k: number) => {
    const i = LADDER.indexOf(r || last);
    const n = LADDER[Math.max(0, Math.min(LADDER.length - 1, i + k))];
    clock.setRate(n);
    setLast(n);
  };
  const toggle = () => clock.setRate(r ? 0 : last);
  return (
    <div className="timebar">
      <button type="button" aria-label={TIME_UI.slower} title={TIME_UI.slower} onClick={() => step(-1)}>
        ◀◀
      </button>
      <button type="button" className="play" aria-label={r ? TIME_UI.pause : TIME_UI.play} onClick={toggle}>
        {r ? '❚❚' : '▶'}
      </button>
      <button type="button" aria-label={TIME_UI.faster} title={TIME_UI.faster} onClick={() => step(1)}>
        ▶▶
      </button>
      <span className="rate">{r ? rateName(r) : TIME_UI.paused}</span>
      <span className="date">{ds}</span>
      <button type="button" className="now" onClick={() => clock.set(Date.now() / 86_400_000 + 2_440_587.5)} title={UI.nowTitle}>
        {UI.now}
      </button>
    </div>
  );
}

/** on touch screens in fly mode: a thumb stick for moving */
function Joystick({ app }: { app: App }) {
  const nav = useNav(app);
  const [p, setP] = useState<[number, number] | null>(null);
  if (!nav.touch || nav.mode !== 'fly') return null;
  const R = 44;
  const move = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    let x = (e.clientX - r.left - r.width / 2) / R;
    let y = (e.clientY - r.top - r.height / 2) / R;
    const l = Math.hypot(x, y);
    if (l > 1) {
      x /= l;
      y /= l;
    }
    nav.joy = [x, y];
    setP([x, y]);
    app.engine.dirty();
  };
  const end = () => {
    nav.joy = [0, 0];
    setP(null);
  };
  return (
    <div
      className="joy"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        move(e);
      }}
      onPointerMove={(e) => p && move(e)}
      onPointerUp={end}
      onPointerCancel={end}
    >
      <i style={{ transform: `translate(${(p?.[0] || 0) * R}px, ${(p?.[1] || 0) * R}px)` }} />
    </div>
  );
}
