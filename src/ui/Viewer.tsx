import { useEffect, useRef, useState } from 'react';
import { GRAND_TOUR } from '../content/tours/grand';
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
  useEffect(() => {
    if (!canvas.current || !labels.current) return;
    const a = new App(canvas.current, labels.current, props);
    window.cv = a;
    a.start();
    setApp(a);
    // deep links: #<view id> or #tour-<n>. The solar views exist at once; the others once their catalogue is in:
    // start at the Earth and fly there when it is.
    const h = decodeURIComponent(location.hash.slice(1));
    const m = /^tour-(\d+)$/.exec(h);
    const step = m ? GRAND_TOUR[+m[1] - 1] : undefined;
    const want = step ? step.view : h;
    const go = (instant: boolean) => (step ? a.tour(+m![1] - 1) : a.goView(want, instant));
    if (want && a.view(want)) go(true);
    else a.goView('earth', true);
    a.load().then(() => {
      if (want && !a.view(want)) return;
      if (want && a.status.get().view !== want) go(false);
    });
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.code !== 'KeyF' || e.metaKey || e.ctrlKey || e.altKey || t.closest('input,textarea,select')) return;
      a.engine.nav.setMode(a.engine.nav.mode === 'fly' ? 'orbit' : 'fly');
    };
    addEventListener('keydown', key);
    return () => {
      removeEventListener('keydown', key);
      a.engine.stop();
    };
  }, [props]);
  return (
    <div className="viewer">
      <canvas ref={canvas} className="gl" />
      <div ref={labels} className="labels" />
      {app && <Hud app={app} home={props.base} />}
    </div>
  );
}
