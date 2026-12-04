// The Sun's disc: a warm photosphere with limb darkening. The texture only modulates brightness (granulation and
// faculae), never hue: multiplying its colours by a strong tint used to split into rainbow bands after tone mapping.
import { ShaderMaterial, type Texture } from 'three';
import { TRUE_COLOR_GLSL } from '../../engine/render/trueColor';

const VS = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
varying vec2 vUv; varying vec3 vN; varying vec3 vV;
void main(){
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal);
  vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}`;

const FS = /* glsl */ `
#include <logdepthbuf_pars_fragment>
${TRUE_COLOR_GLSL}
uniform float uHdr;
uniform sampler2D tMap; uniform float uHas;
varying vec2 vUv; varying vec3 vN; varying vec3 vV;
void main(){
  float mu = clamp(dot(normalize(vN), normalize(vV)), 0.0, 1.0);
  // limb darkening (quadratic law, visible light) and a redder limb
  float ld = 1.0 - 0.6 * (1.0 - mu) - 0.2 * (1.0 - mu) * (1.0 - mu);
  // display colours: a near-white disc (the Sun is white to the eye), warmer and darker towards the limb
  vec3 core = vec3(1.0, 0.94, 0.82);
  vec3 limb = vec3(1.0, 0.7, 0.4);
  vec3 c = mix(limb, core, smoothstep(0.0, 0.8, mu)) * mix(0.55, 1.0, ld);
  if (uHas > 0.5) {
    vec3 t = texture2D(tMap, vUv).rgb;
    float g = dot(t, vec3(0.3, 0.59, 0.11));
    // the map's mean brightness is ~0.55: a gentle modulation (bright plage must not whiten the disc)
    c *= clamp(0.97 + 0.08 * (g - 0.55) / 0.3, 0.9, 1.0);
  }
  // through the post pass (HDR) the stretch is inverted; without it the display colour is written as it is
  // (the disc is pushed past the knee of the stretch: brilliant, its centre whitening as a real photosphere does)
  gl_FragColor = vec4(uHdr > 0.5 ? displayToScene(c) * 2.4 : pow(c, vec3(2.2)), 1.0);
  #include <logdepthbuf_fragment>
}`;

export function sunMaterial(hdr: boolean): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { tMap: { value: null }, uHas: { value: 0 }, uHdr: { value: hdr ? 1 : 0 } },
    vertexShader: VS,
    fragmentShader: FS,
  });
}

export function setSunMap(m: ShaderMaterial, t: Texture) {
  m.uniforms.tMap.value = t;
  m.uniforms.uHas.value = 1;
}
