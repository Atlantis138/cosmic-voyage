// A cache of the distant sky as a cube map. Seen from inside the solar system the stars do not move: wherever the
// camera turns, the same 1-2 million points were drawn again every frame for a picture that only depends on the view
// direction. Here they are drawn once into the six faces of an HDR cube map, and each frame paints that map behind
// everything instead (a full-screen pass that costs about as much as the tone mapping).
//
// Light is conserved, not just the look: a dot drawn into the cube keeps the light it would have on the screen. The
// faces have their own resolution (texels per radian), so the point sizes are set for the faces at capture time and
// `gain` corrects the remaining difference; a texel near a face's corner covers a smaller solid angle (by up to
// 3^1.5), which the point shader compensates by drawing dots larger there (uCube) and the sky pass by weighting
// (1 / max|d|³).
import {
  BufferGeometry,
  Color,
  CubeCamera,
  CustomBlending,
  Float32BufferAttribute,
  HalfFloatType,
  LinearFilter,
  Matrix3,
  Mesh,
  type Object3D,
  OneFactor,
  type PerspectiveCamera,
  RGBAFormat,
  ShaderMaterial,
  Vector2,
  WebGLCubeRenderTarget,
  type WebGLRenderer,
} from 'three';

/** render order of the sky pass: before the point clouds (POINTS_RENDER_ORDER) */
export const SKY_RENDER_ORDER = -110;

const VS = /* glsl */ `
uniform vec2 uTan; uniform mat3 uRot;
varying vec3 vDir;
void main(){
  vDir = uRot * vec3(position.x * uTan.x, position.y * uTan.y, -1.0);
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const FS = /* glsl */ `
uniform samplerCube uSky; uniform float uGain;
varying vec3 vDir;
void main(){
  vec3 d = normalize(vDir);
  vec3 a = abs(d);
  float m = max(a.x, max(a.y, a.z));
  gl_FragColor = vec4(textureCube(uSky, d).rgb * uGain / (m * m * m), 1.0);
}`;

export class SkyCache {
  private rt: WebGLCubeRenderTarget | null = null;
  private cubeCam: CubeCamera | null = null;
  readonly mesh: Mesh;
  private mat: ShaderMaterial;
  /** face size (texels) */
  private n = 0;
  /** dot size (texels) the capture drew with, and the one the screen would have asked for */
  private capPx = 1;
  private rot = new Matrix3();

  constructor() {
    const g = new BufferGeometry();
    // one triangle that covers the screen
    g.setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.mat = new ShaderMaterial({
      vertexShader: VS,
      fragmentShader: FS,
      uniforms: {
        uSky: { value: null },
        uGain: { value: 1 },
        uTan: { value: new Vector2(1, 1) },
        uRot: { value: this.rot },
      },
      depthTest: false,
      depthWrite: false,
      transparent: false,
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneFactor,
    });
    this.mesh = new Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = SKY_RENDER_ORDER;
    this.mesh.visible = false;
  }

  /** face size (texels; 0 when there is no map) */
  get size(): number {
    return this.n;
  }

  get ready(): boolean {
    return !!this.rt;
  }

  /**
   * Draw `root` (only what is visible in it) into the cube from `pos` (render space). `screenPx` is the dot size the
   * screen uses (device pixels); `setPx` sets the dot size for the capture (texels) and, called with null, puts the
   * screen's back. `pxScale` is the screen's device pixels per radian at the centre.
   */
  capture(
    r: WebGLRenderer,
    root: Object3D,
    pos: { x: number; y: number; z: number },
    n: number,
    screenPx: number,
    pxScale: number,
    setPx: (px: number | null) => void,
  ) {
    if (n !== this.n) this.dispose();
    if (!this.rt) {
      this.rt = new WebGLCubeRenderTarget(n, {
        type: HalfFloatType,
        format: RGBAFormat,
        generateMipmaps: false,
        minFilter: LinearFilter,
        magFilter: LinearFilter,
        depthBuffer: false,
      });
      this.cubeCam = new CubeCamera(1e-9, 1e9, this.rt);
      this.n = n;
      this.mat.uniforms.uSky.value = this.rt.texture;
    }
    const cc = this.cubeCam!;
    cc.position.set(pos.x, pos.y, pos.z);
    cc.updateMatrixWorld(true);
    // the face's texels per radian at its centre is n / 2; never below about a texel (a smaller dot would still
    // cover a whole one): the gain makes up for it
    this.capPx = Math.max(1.2, (screenPx * n) / (2 * pxScale));
    setPx(this.capPx);
    const clear = r.getClearColor(new Color());
    const alpha = r.getClearAlpha();
    const auto = r.autoClear;
    r.setClearColor(0x000000, 0);
    r.autoClear = true;
    cc.update(r, root);
    r.autoClear = auto;
    r.setClearColor(clear, alpha);
    setPx(null);
  }

  /** before a frame: aim the sky pass with the camera; `screenPx` and `pxScale` as for capture. True if the gain
   * changed (the picture needs drawing again) */
  aim(cam: PerspectiveCamera, screenPx: number, pxScale: number): boolean {
    const t = Math.tan((cam.fov * Math.PI) / 360);
    (this.mat.uniforms.uTan.value as Vector2).set(t * cam.aspect, t);
    this.rot.setFromMatrix4(cam.matrixWorld);
    const want = (screenPx * this.n) / (2 * pxScale);
    const g = (want / this.capPx) ** 2;
    const changed = Math.abs(g / (this.mat.uniforms.uGain.value as number) - 1) > 1e-3;
    this.mat.uniforms.uGain.value = g;
    return changed;
  }

  dispose() {
    this.rt?.dispose();
    this.rt = null;
    this.cubeCam = null;
    this.n = 0;
    this.mesh.visible = false;
  }
}
