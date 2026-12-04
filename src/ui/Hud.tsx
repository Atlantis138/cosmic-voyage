// Everything drawn over the canvas: the top bar, the caption and tour card, the side panel (views, layers, display),
// the time bar of the solar system and the position readout. The components only read the app's stores and call its
// methods; all state lives in the engine and the scale modules.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Vector3 } from 'three';
import { LAYER_TEXT as CL, OVERLAY_TEXT } from '../content/strings/zh/cosmic';
import { LAYER_TEXT as GL, MODE_HINT } from '../content/strings/zh/galaxy';
import { SMALL_GROUPS, TIME_RATES } from '../content/strings/zh/solar';
import { GRAND_TOUR } from '../content/tours/grand';
import type { Store } from '../engine/core/store';
import { jdToDate } from '../engine/core/time';
import { SUN_POSITION } from '../engine/core/units';
import { fmtDist } from '../scales/common';
import { COSMIC_LAYERS, fmtGyr } from '../scales/cosmic/cosmic';
import { GALAXY_LAYER_IDS } from '../scales/galaxy/galaxy';
import { GROUP_COLORS } from '../scales/solar/smallBodies';
import { type App, SCALE_NAMES, type ScaleId } from './app';

export function useStore<T extends object>(s: Store<T>): T {
  return useSyncExternalStore(s.subscribe.bind(s), s.getSnapshot.bind(s));
}

/** re-render on engine frames, at most every `ms` milliseconds */
function useFrame(app: App, ms = 200): number {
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

function useNav(app: App) {
  const nav = app.engine.nav;
  const [, setN] = useState(0);
  useEffect(() => nav.subscribe(() => setN((x) => x + 1)), [nav]);
  return nav;
}

export function scaleOf(s: number): ScaleId {
  return s < 0.5 ? 'solar' : s < 400 ? 'neighbourhood' : s < 6e5 ? 'galaxy' : 'cosmic';
}

type Tab = 'views' | 'layers' | 'display' | 'help';

export default function Hud({ app, home }: { app: App; home: string }) {
  const status = useStore(app.status);
  const [panel, setPanel] = useState<Tab | null>(null);
  const [card, setCard] = useState(true);
  const cap = useStore(app.caption);
  useEffect(() => {
    // a new caption reopens the card
    if (cap.title) setCard(true);
  }, [cap.title]);
  const toggle = (t: Tab) => setPanel((p) => (p === t ? null : t));
  return (
    <>
      <header className="topbar">
        <a className="brand" href={home} title="返回首页">
          宇宙漫游
        </a>
        <button type="button" className={cap.tour ? 'on' : ''} onClick={() => app.tour(cap.tour ? -1 : 0)}>
          {cap.tour ? '退出导览' : '▶ 距离阶梯导览'}
        </button>
        <span className="sp" />
        <ShareButton />
        <ModeToggle app={app} />
        <button type="button" className={panel === 'views' ? 'on' : ''} onClick={() => toggle('views')}>
          视角
        </button>
        <button type="button" className={panel === 'layers' ? 'on' : ''} onClick={() => toggle('layers')}>
          图层
        </button>
        <button type="button" className={panel === 'display' ? 'on' : ''} onClick={() => toggle('display')}>
          显示
        </button>
        <button type="button" className={panel === 'help' ? 'on' : ''} onClick={() => toggle('help')} title="操作说明">
          ?
        </button>
      </header>
      {status.loading && <div className="loading">正在载入星表…</div>}
      {status.error && <div className="loading err">部分数据载入失败：{status.error}</div>}
      {panel && (
        <aside className="panel">
          <button type="button" className="x" onClick={() => setPanel(null)} aria-label="关闭">
            ×
          </button>
          {panel === 'views' && <ViewsTab app={app} current={status.view} />}
          {panel === 'layers' && <LayersTab app={app} />}
          {panel === 'display' && <DisplayTab app={app} />}
          {panel === 'help' && <HelpTab />}
        </aside>
      )}
      {cap.title && card && <CaptionCard app={app} onClose={() => setCard(false)} />}
      {cap.title && !card && (
        <button type="button" className="cap-reopen" onClick={() => setCard(true)}>
          ⓘ {cap.title}
        </button>
      )}
      <Readout app={app} />
      <TimeBar app={app} />
      <Joystick app={app} />
    </>
  );
}

function ShareButton() {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      title="复制当前视角的网址"
      onClick={() => {
        navigator.clipboard?.writeText(location.href).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        });
      }}
    >
      {done ? '已复制' : '分享'}
    </button>
  );
}

function ModeToggle({ app }: { app: App }) {
  const nav = useNav(app);
  return (
    <button
      type="button"
      className={nav.mode === 'fly' ? 'on' : ''}
      title="环绕：拖动旋转、滚轮缩放；漫游：第一人称飞行（W/S 前后，A/D 平移，拖动转向）"
      onClick={() => nav.setMode(nav.mode === 'fly' ? 'orbit' : 'fly')}
    >
      {nav.mode === 'fly' ? '漫游' : '环绕'}
    </button>
  );
}

function CaptionCard({ app, onClose }: { app: App; onClose: () => void }) {
  const cap = useStore(app.caption);
  const t = cap.tour;
  return (
    <section className="caption">
      <button type="button" className="x" onClick={onClose} aria-label="收起">
        –
      </button>
      {cap.kicker && <div className="kicker">{cap.kicker}</div>}
      <h2>{cap.title}</h2>
      <p>{cap.text}</p>
      {t && (
        <nav className="tournav">
          <button type="button" disabled={t.i === 0} onClick={() => app.tour(t.i - 1)}>
            ← 上一站
          </button>
          <span>
            {t.i + 1} / {t.n}
          </span>
          {t.i + 1 < t.n ? (
            <button type="button" className="primary" onClick={() => app.tour(t.i + 1)}>
              下一站 →
            </button>
          ) : (
            <button type="button" onClick={() => app.tour(-1)}>
              结束
            </button>
          )}
        </nav>
      )}
    </section>
  );
}

function ViewsTab({ app, current }: { app: App; current: string }) {
  const order: ScaleId[] = ['solar', 'neighbourhood', 'galaxy', 'cosmic'];
  useStore(app.status);
  return (
    <div>
      <h3>距离阶梯导览</h3>
      <ol className="tourlist">
        {GRAND_TOUR.map((st, i) => (
          <li key={st.view}>
            <button type="button" onClick={() => app.tour(i)}>
              {st.title}
            </button>
          </li>
        ))}
      </ol>
      {order.map((sc) => {
        const vs = app.views.filter((v) => v.scale === sc);
        if (!vs.length) return null;
        return (
          <div key={sc}>
            <h3>{SCALE_NAMES[sc]}</h3>
            <div className="chips">
              {vs.map((v) => (
                <button type="button" key={v.id} className={current === v.id ? 'on' : ''} onClick={() => app.goView(v.id)}>
                  {v.name}
                </button>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

const KIND = { m: ['measured', '实测'], d: ['derived', '推算'], i: ['illustrative', '示意'] } as const;
function Tag({ k }: { k: keyof typeof KIND }) {
  return <span className={`tag ${KIND[k][0]}`}>{KIND[k][1]}</span>;
}
const OVERLAY_KIND: Record<string, keyof typeof KIND> = {
  iso: 'd',
  fil: 'd',
  void: 'd',
  bao: 'i',
  cmb: 'm',
  zoa: 'd',
  sg: 'i',
  slab: 'i',
  rings: 'i',
};

function Check({
  on,
  set,
  children,
  title,
}: {
  on: boolean;
  set: (v: boolean) => void;
  children: React.ReactNode;
  title?: string;
}) {
  return (
    <label className="check" title={title}>
      <input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} />
      {children}
    </label>
  );
}

function LayersTab({ app }: { app: App }) {
  const g = useStore(app.galaxy.store);
  const c = useStore(app.cosmic.store);
  const so = useStore(app.solar.store);
  const nb = useStore(app.neighbourhood.store);
  const [labels, setLabels] = useState(app.engine.labels.enabled);
  return (
    <div>
      <Check
        on={labels}
        set={(v) => {
          app.engine.labels.enabled = v;
          setLabels(v);
          app.engine.dirty();
        }}
      >
        显示名称标签
      </Check>
      <h3>太阳系</h3>
      <p className="hint">
        <Tag k="m" />
        位置来自星历与轨道根数；
        <Tag k="i" />
        天体大小按示意比例放大。
      </p>
      <Check on={so.orbits} set={(v) => app.solar.store.set({ orbits: v })}>
        轨道
      </Check>
      <Check on={so.small} set={(v) => app.solar.store.set({ small: v })}>
        小行星与海外天体（约 13.7 万颗）
      </Check>
      {so.small && (
        <div className="sub">
          {SMALL_GROUPS.map((n, i) => (
            <Check
              key={n}
              on={so.smallGroups[i]}
              set={(v) => app.solar.store.set({ smallGroups: so.smallGroups.map((x, j) => (j === i ? v : x)) })}
            >
              <i className="dot" style={{ background: GROUP_COLORS[i] }} />
              {n}
            </Check>
          ))}
        </div>
      )}
      <h3>太阳邻域</h3>
      <Check on={nb.lines} set={(v) => app.neighbourhood.store.set({ lines: v })}>
        <Tag k="i" />
        星座连线（只在太阳附近看星空时显示）
      </Check>
      <Check on={nb.names} set={(v) => app.neighbourhood.store.set({ names: v })}>
        亮星名
      </Check>
      <h3>
        银河系（Gaia DR4） <Tag k="m" />
      </h3>
      {GALAXY_LAYER_IDS.filter((id) => GL[id]).map((id) => (
        <Check
          key={id}
          on={g.layers[id] !== false}
          title={GL[id].desc}
          set={(v) => app.galaxy.store.set({ layers: { ...g.layers, [id]: v } })}
        >
          {GL[id].name}
        </Check>
      ))}
      <Check on={g.neb} set={(v) => app.galaxy.store.set({ neb: v })}>
        <Tag k="i" />
        星云
      </Check>
      <Check on={g.model} set={(v) => app.galaxy.store.set({ model: v })}>
        <Tag k="i" />
        旋臂模型
      </Check>
      <Check on={g.rings} set={(v) => app.galaxy.store.set({ rings: v })}>
        <Tag k="i" />
        距离环
      </Check>
      <h3>
        宇宙 <Tag k="m" />
      </h3>
      {COSMIC_LAYERS.filter((l) => !l.hidden && CL[l.id]).map((l) => (
        <Check
          key={l.id}
          on={c.layers[l.id] !== false}
          title={`${CL[l.id].desc}（${CL[l.id].src}）`}
          set={(v) => app.cosmic.store.set({ layers: { ...c.layers, [l.id]: v } })}
        >
          <i className="dot" style={{ background: l.sc }} />
          {CL[l.id].name}
          <small> · {CL[l.id].dist}</small>
        </Check>
      ))}
      <div className="sub2">
        {(['iso', 'fil', 'void', 'bao', 'cmb', 'zoa', 'sg', 'slab', 'rings'] as const).map((k) => (
          <Check key={k} on={c[k]} set={(v) => (k === 'sg' ? app.cosmic.setFrame(v) : app.cosmic.store.set({ [k]: v }))}>
            <Tag k={OVERLAY_KIND[k]} />
            {k === 'rings' ? '距离环' : OVERLAY_TEXT[k]}
          </Check>
        ))}
      </div>
    </div>
  );
}

function Slider({
  label,
  min,
  max,
  step,
  value,
  set,
  fmt,
}: {
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  set: (v: number) => void;
  fmt?: (v: number) => string;
}) {
  return (
    <label className="slider">
      <span>
        {label} <b>{fmt ? fmt(value) : value}</b>
      </span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => set(+e.target.value)} />
    </label>
  );
}

function DisplayTab({ app }: { app: App }) {
  const g = useStore(app.galaxy.store);
  const c = useStore(app.cosmic.store);
  const modes: [typeof g.bright, string][] = [
    ['auto', '自动'],
    ['eye', '肉眼'],
    ['lum', '光度'],
    ['count', '星数'],
  ];
  const hint = g.bright === 'auto' ? '自动：靠近太阳时按肉眼所见显示，离远后按光度显示。' : MODE_HINT[g.bright];
  const ev = (v: number) => (v > 0 ? `+${v}` : `${v}`);
  return (
    <div>
      <h3>恒星的亮度</h3>
      <div className="seg">
        {modes.map(([m, n]) => (
          <button
            type="button"
            key={m}
            className={g.bright === m ? 'on' : ''}
            onClick={() => app.galaxy.store.set({ bright: m })}
          >
            {n}
          </button>
        ))}
      </div>
      <p className="hint">{hint}</p>
      <Slider
        label="曝光"
        min={-4}
        max={4}
        step={0.1}
        value={g.exposure}
        set={(v) => app.galaxy.store.set({ exposure: v })}
        fmt={ev}
      />
      <Slider
        label="突出示踪天体"
        min={0}
        max={1}
        step={0.05}
        value={g.sig}
        set={(v) => app.galaxy.store.set({ sig: v })}
        fmt={(v) => `${Math.round(v * 100)}%`}
      />
      <Check
        on={g.method}
        set={(v) => app.galaxy.store.set({ method: v })}
        title="按测距方法给恒星着色：视差、光谱测光距离、周光关系…"
      >
        按测距方法着色
      </Check>
      <h3>星系的亮度</h3>
      <Slider
        label="曝光"
        min={-4}
        max={4}
        step={0.1}
        value={c.exposure}
        set={(v) => app.cosmic.store.set({ exposure: v })}
        fmt={ev}
      />
      <Check on={c.lum} set={(v) => app.cosmic.store.set({ lum: v })} title="按星系的光度加权，否则每个星系一样亮">
        按光度加权
      </Check>
      <Check on={c.survey} set={(v) => app.cosmic.store.set({ survey: v })}>
        按巡天着色
      </Check>
      <Slider
        label="补偿远处缺失的暗星系"
        min={0}
        max={1}
        step={0.05}
        value={c.comp}
        set={(v) => app.cosmic.store.set({ comp: v })}
        fmt={(v) => `${Math.round(v * 100)}%`}
      />
      {c.slab && (
        <Slider
          label="切片厚度"
          min={0.02}
          max={0.5}
          step={0.01}
          value={c.slabW}
          set={(v) => app.cosmic.store.set({ slabW: v })}
          fmt={(v) => `${Math.round(v * 100)}%`}
        />
      )}
    </div>
  );
}

function HelpTab() {
  return (
    <div className="help">
      <h3>操作</h3>
      <ul>
        <li>
          <b>环绕</b>：拖动旋转，滚轮或双指缩放，右键或双指拖动平移；双击某处飞过去。
        </li>
        <li>
          <b>漫游</b>：W/S 前进后退，A/D 平移，Q/E 升降，拖动或方向键转向，+/−
          改变速度档。速度随所在尺度自动变化；触屏上用左下角的摇杆。
        </li>
        <li>点击名称标签可以飞到该天体。按 F 在环绕与漫游之间切换。</li>
      </ul>
      <h3>关于比例</h3>
      <p>
        太阳系里的天体按示意比例放大（太阳 10 倍、行星与卫星 100
        倍，卫星轨道相应拉开），离开太阳系后自动回到真实比例。日心距离始终是真实的。
      </p>
      <p>恒星、星系的位置来自真实星表。数据来源与许可见“数据集”页面。</p>
    </div>
  );
}

const tmp = new Vector3();
const SUN = new Vector3(...SUN_POSITION);

function Readout({ app }: { app: App }) {
  useFrame(app, 250);
  const ctx = app.engine.ctx;
  const cam = app.camAbs(tmp);
  const dSun = cam.distanceTo(SUN);
  const dGc = cam.length();
  const sc = scaleOf(ctx.s);
  const nav = app.engine.nav;
  let extra = '';
  // nearer than ~10 Mpc, redshifts are dominated by peculiar motions: no Hubble-flow readout there
  if (dSun > 1e7) {
    const z = app.cosmic.zOfD(dSun);
    extra = `红移 z ≈ ${z < 0.1 ? z.toFixed(3) : z.toFixed(2)} · 光行 ${fmtGyr(app.cosmic.tOfD(dSun))}`;
  }
  const width = 2 * ctx.s * Math.tan((app.engine.camera.fov * Math.PI) / 360);
  return (
    <div className="readout">
      <div className="scale">{SCALE_NAMES[sc]}</div>
      <div>
        距太阳 <b>{fmtDist(dSun)}</b>
        {dSun > 3000 && (
          <>
            {' '}
            · 距银心 <b>{fmtDist(dGc)}</b>
          </>
        )}
      </div>
      {extra && <div>{extra}</div>}
      <div className="dim">
        视野宽约 {fmtDist(width)}
        {nav.mode === 'fly' && ` · 速度档 ${nav.lvl >= 0 ? '+' : ''}${nav.lvl}`}
      </div>
    </div>
  );
}

function TimeBar({ app }: { app: App }) {
  useFrame(app, 500);
  const clock = app.engine.clock;
  const [, setN] = useState(0);
  useEffect(() => clock.subscribe(() => setN((x) => x + 1)), [clock]);
  if (scaleOf(app.engine.ctx.s) !== 'solar') return null;
  const d = jdToDate(clock.jd);
  const pad = (x: number) => String(x).padStart(2, '0');
  const ds = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return (
    <div className="timebar">
      <span className="date">{ds}</span>
      {TIME_RATES.map(([r, n]) => (
        <button type="button" key={n} className={clock.rate === r ? 'on' : ''} onClick={() => clock.setRate(r)}>
          {n}
        </button>
      ))}
      <button type="button" onClick={() => clock.set(Date.now() / 86_400_000 + 2_440_587.5)} title="回到此刻">
        此刻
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
