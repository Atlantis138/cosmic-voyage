import { useEffect, useRef } from 'react';
import { App, type ViewerConfig } from './app';

declare global {
  interface Window {
    cv?: App;
  }
}

export default function Viewer(props: ViewerConfig) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const labels = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!canvas.current || !labels.current) return;
    const app = new App(canvas.current, labels.current, props);
    window.cv = app;
    app.start();
    app.load().then(() => {
      const start = location.hash.slice(1);
      app.goView(app.view(start) ? start : 'earth', true);
    });
    return () => app.engine.stop();
  }, [props]);
  return (
    <div className="viewer">
      <canvas ref={canvas} className="gl" />
      <div ref={labels} className="labels" />
    </div>
  );
}
