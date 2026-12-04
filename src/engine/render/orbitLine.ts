// Orbit tracks: screen-space-width lines (three's Line2) with a mild front/back depth cue computed on the GPU. The near
// half of an orbit is brighter and a little wider than the far half, which reads as perspective without sorting.
import { Color } from 'three';
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';

export interface OrbitLine {
  line: Line2;
  mat: OrbitLineMaterial;
}

export class OrbitLineMaterial extends LineMaterial {
  /** view-space depth of the orbit's centre and its radius (render units), set every frame */
  readonly cue = { uCz: { value: 0 }, uA: { value: 1 } };

  constructor(color: string, width: number) {
    super({ color: new Color(color), linewidth: width, transparent: true, depthWrite: false });
    this.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.cue);
      sh.vertexShader = sh.vertexShader
        .replace('void main() {', 'uniform float uCz; uniform float uA; varying float vCue;\nvoid main() {')
        .replace(
          'vec4 end = modelViewMatrix * vec4( instanceEnd, 1.0 );',
          `vec4 end = modelViewMatrix * vec4( instanceEnd, 1.0 );
           float zz = ( position.y < 0.5 ) ? start.z : end.z;
           vCue = smoothstep( 0.0, 1.0, clamp( ( ( zz - uCz ) / uA + 1.0 ) * 0.5, 0.0, 1.0 ) );`,
        )
        .replace('offset *= linewidth;', 'offset *= linewidth * mix( 0.7, 1.15, vCue );');
      sh.fragmentShader = sh.fragmentShader
        .replace('void main() {', 'varying float vCue;\nvoid main() {')
        .replace(
          'gl_FragColor = vec4( diffuseColor.rgb, alpha );',
          'gl_FragColor = vec4( diffuseColor.rgb, alpha * mix( 0.38, 1.0, vCue ) );',
        );
    };
  }
}

export function orbitLine(color: string, width: number): OrbitLine {
  const mat = new OrbitLineMaterial(color, width);
  const line = new Line2(new LineGeometry(), mat);
  line.frustumCulled = false;
  return { line, mat };
}

/** replace a line's points (flat xyz array); a fresh geometry, since Line2's buffers cannot change length */
export function setOrbitPoints(o: OrbitLine, pts: number[]) {
  const g = new LineGeometry();
  g.setPositions(pts);
  o.line.geometry.dispose();
  o.line.geometry = g;
}
