import { BufferGeometry, Float32BufferAttribute, Group, LineBasicMaterial, LineSegments, Points, ShaderMaterial } from 'three';
import { rawColor } from '../../engine/render/ramps';

type Position = [number, number, number];

interface MaserManifest {
  schema: string;
  points: { position: Position; near: Position; far: Position }[];
}

const COLOR = '#60efbf';

export async function loadMasers(url: string) {
  const response = await fetch(`${url}manifest.json`);
  if (!response.ok) throw new Error(`VLBI catalogue request failed: ${response.status}`);
  const manifest: MaserManifest = await response.json();
  if (manifest.schema !== 'cosmic-voyage/masers@1') throw new Error('Unsupported VLBI catalogue format');

  const positions = manifest.points.flatMap(({ position }) => position);
  const intervals = manifest.points.flatMap(({ near, far }) => [...near, ...far]);
  const geometry = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(positions, 3));
  const bars = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(intervals, 3));
  const dots = new ShaderMaterial({
    uniforms: { color: { value: rawColor(COLOR) }, size: { value: 6 }, opacity: { value: 0 } },
    vertexShader: `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      uniform float size;
      void main() {
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = size;
        #include <logdepthbuf_vertex>
      }
    `,
    fragmentShader: `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      uniform vec3 color;
      uniform float opacity;
      void main() {
        float r = length(gl_PointCoord - vec2(0.5));
        float alpha = 1.0 - smoothstep(0.32, 0.49, r);
        #include <logdepthbuf_fragment>
        gl_FragColor = vec4(color, opacity * alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
  });
  const lines = new LineBasicMaterial({ color: rawColor(COLOR), opacity: 0, transparent: true, depthWrite: false });
  const group = new Group();
  const errorBars = new LineSegments(bars, lines);
  const markers = new Points(geometry, dots);
  errorBars.renderOrder = 2;
  markers.renderOrder = 3;
  group.add(errorBars, markers);
  return { group, dots, lines };
}
