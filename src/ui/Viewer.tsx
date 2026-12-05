import { useEffect, useRef, useState } from 'react';
import { SCENE_BY_ID, TOURS, type TourId } from '../content/scenes';
import { UI } from '../content/strings/zh/ui';
import { App, type ViewerConfig } from './app';
import Hud from './Hud';

declare global {
  interface Window {
    cv?: App;
  }
}

export default function Viewer(props: ViewerConfig) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const labels = useRef<HTMLDivElement>(null);
  const [app, setApp] = useState<App | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!canvas.current || !labels.current) return;
    let a: App;
    try {
      if (!document.createElement('canvas').getContext('webgl2')) throw new Error('no WebGL 2');
      a = new App(canvas.current, labels.current, props);
    } catch (e) {
      console.error(e);
      setFailed(true);
      return;
    }
    window.cv = a;
    a.start();
    setApp(a);
    // the published data and scripts never change: kept on the device for the next visit (public/sw.js)
    if (import.meta.env.PROD && 'serviceWorker' in navigator)
      navigator.serviceWorker.register(`${props.base}sw.js`, { scope: props.base }).catch(() => {});
    // deep links: #<scene id>, #tour-<n> (the main tour) or #tour-<chapter>-<n>. The solar-system and neighbourhood
    // scenes can be shown at once; the others once their catalogue is in: start at the Earth and fly there when it is.
    const route = (first: boolean) => {
      const h = decodeURIComponent(location.hash.slice(1));
      const m = /^tour-(?:([a-z]+)-)?(\d+)$/.exec(h);
      const tid = (m?.[1] && m[1] in TOURS ? m[1] : 'grand') as TourId;
      const ti = m ? Math.min(Math.max(1, +m[2]), TOURS[tid].scenes.length) - 1 : -1;
      const want = m ? TOURS[tid].scenes[ti] : SCENE_BY_ID[h] ? h : '';
      const ready = () => !!want && !!a.view(SCENE_BY_ID[want].view ?? want);
      if (!first) {
        // a link pasted or edited while the page is open (the app's own updates use replaceState: no event)
        if (m) a.tour(tid, ti);
        else if (want) a.goScene(want);
        return;
      }
      a.load();
      if (!ready()) a.goScene('earth', true);
      if (m) a.tour(tid, ti);
      else if (want) a.goScene(want, ready());
    };
    route(true);
    const onHash = () => route(false);
    addEventListener('hashchange', onHash);
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.metaKey || e.ctrlKey || e.altKey || t.closest('input,textarea,select')) return;
      const nav = a.engine.nav;
      const tour = a.caption.get().tour;
      if (e.code === 'KeyF') nav.setMode(nav.mode === 'fly' ? 'orbit' : 'fly');
      else if (e.code === 'Space' && nav.mode === 'orbit' && !t.closest('button')) {
        e.preventDefault();
        nav.setSpin(!nav.spin);
      } else if (tour && (e.code === 'BracketLeft' || e.code === 'BracketRight')) {
        const i = tour.i + (e.code === 'BracketLeft' ? -1 : 1);
        if (i >= 0 && i < tour.n) a.tour(tour.id, i);
      } else if (e.code === 'Escape' && tour) a.endTour();
    };
    addEventListener('keydown', key);
    return () => {
      removeEventListener('keydown', key);
      removeEventListener('hashchange', onHash);
      a.engine.stop();
    };
  }, [props]);
  if (failed)
    return (
      <div className="viewer nogl">
        <div className="nogl-box">
          <h1>{UI.noGlTitle}</h1>
          <p>{UI.noGlText}</p>
          <p>
            <a href={props.base}>{UI.noGlHome}</a> · <a href={`${props.base}learn/`}>{UI.noGlLearn}</a>
          </p>
        </div>
      </div>
    );
  return (
    <div className="viewer">
      <canvas ref={canvas} className="gl" />
      <div ref={labels} className="labels" />
      {app && <Hud app={app} home={props.base} />}
    </div>
  );
}
