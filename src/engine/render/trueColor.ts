// Surfaces with a known colour (planet maps, the Sun) must not go through the asinh stretch of the post pass as they
// are: it is made for starlight, and it darkens the mid-tones of a photograph (there is no return to sRGB after it).
// These helpers compute the display colour such a surface should have and invert the stretch, so that after the post
// pass the screen shows that colour. Keep in step with the post shader in engine.ts.
import type { Material } from 'three';

export const TRUE_COLOR_GLSL = /* glsl */ `
// display colour (sRGB, 0..1) -> the scene-linear value the post pass maps back onto it
vec3 displayToScene(vec3 d) {
  vec3 t = pow(max(d - vec3(0.01, 0.013, 0.026), 0.0), vec3(1.12));
  float m = min(max(max(t.r, t.g), t.b), 0.86);
  if (m < 1e-5) return vec3(0.0);
  float x = sinh(m * asinh(18.0)) / 6.0;
  return t / max(max(t.r, t.g), t.b) * x;
}`;

/** make a lit material (Lambert) show its texture's own colours where fully lit: the light must have intensity pi */
export function trueColor<M extends Material>(m: M, hdr: boolean): M {
  if (!hdr) return m;
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('void main() {', `${TRUE_COLOR_GLSL}\nvoid main() {`).replace(
      '#include <opaque_fragment>',
      `#include <opaque_fragment>
        gl_FragColor.rgb = displayToScene(sRGBTransferOETF(vec4(gl_FragColor.rgb, 1.0)).rgb);`,
    );
  };
  m.customProgramCacheKey = () => 'trueColor';
  return m;
}
