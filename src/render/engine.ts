import * as THREE from 'three';
import {
  EffectComposer, RenderPass, EffectPass, BloomEffect, ToneMappingEffect, ToneMappingMode, SMAAEffect, SMAAPreset, FXAAEffect, Effect, BlendFunction,
} from 'postprocessing';
import { N8AOPostPass } from 'n8ao';
import { GU, QUALITY, type Quality, type QualitySettings } from './globals';
import { AutoQuality, graphicsDevice, resolutionScale, type GraphicsMode } from '../core/graphics';
import { touchDevice } from '../ui/touch';
import { setTextureAnisotropy } from './materials';
import { Sky, type TodPreset } from './sky';
import type { TimeOfDay } from '../world/types';

/** Pre-tonemap exposure. */
class ExposureEffect extends Effect {
  constructor() {
    super('ExposureEffect', /* glsl */ `uniform float uExposure; void mainImage(const in vec4 i, const in vec2 uv, out vec4 o) { o = vec4(i.rgb * uExposure, i.a); }`,
      { blendFunction: BlendFunction.SET, uniforms: new Map([['uExposure', new THREE.Uniform(1)]]) });
  }
  set exposure(v: number) { this.uniforms.get('uExposure')!.value = v; }
}

/** Post-tonemap grade: contrast, saturation, tint, vignette, damage/flash overlays. */
class GradeEffect extends Effect {
  constructor() {
    super('GradeEffect', /* glsl */ `
      uniform float uSaturation, uContrast, uVignette, uFlash, uHurt, uDesat; uniform vec3 uTint, uFlashColor;
      void mainImage(const in vec4 i, const in vec2 uv, out vec4 o) {
        vec3 c = i.rgb * uTint;
        float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
        c = mix(vec3(l), c, uSaturation * (1.0 - uDesat));
        // 선형 색공간에서 0.5를 기준으로 대비를 올리면 밤의 돌과 옷 주름이 검게 잘린다.
        // 검정과 흰색을 고정한 곡선으로 중간톤을 눌러 발광부와 구분한다.
        c *= 1.0 + (c - 1.0) * (4.5 * (uContrast - 1.0));
        vec2 q = uv - 0.5; float v = dot(q, q);
        c *= 1.0 - uVignette * smoothstep(0.055, 0.58, v);
        c = mix(c, vec3(0.75, 0.04, 0.06), uHurt * smoothstep(0.1, 0.6, v));
        c += uFlashColor * uFlash;
        o = vec4(max(c, 0.0), i.a);
      }`, {
      blendFunction: BlendFunction.SET,
      uniforms: new Map<string, THREE.Uniform>([
        ['uSaturation', new THREE.Uniform(1)], ['uContrast', new THREE.Uniform(1)], ['uVignette', new THREE.Uniform(0.42)],
        ['uTint', new THREE.Uniform(new THREE.Color(1, 1, 1))], ['uFlash', new THREE.Uniform(0)], ['uFlashColor', new THREE.Uniform(new THREE.Color(1, 1, 1))],
        ['uHurt', new THREE.Uniform(0)], ['uDesat', new THREE.Uniform(0)],
      ]),
    });
  }
  u(name: string): THREE.Uniform { return this.uniforms.get(name)!; }
}

/** Screen-space UV distortion driven by a low-res buffer that VFX draw into (RG = signed offset). */
class DistortionEffect extends Effect {
  constructor(tex: THREE.Texture) {
    super('DistortionEffect', /* glsl */ `
      uniform sampler2D tDistort; uniform float uStrength;
      void mainUv(inout vec2 uv) { vec2 d = texture2D(tDistort, uv).rg; uv = clamp(uv + d * uStrength, 0.001, 0.999); }
      void mainImage(const in vec4 i, const in vec2 uv, out vec4 o) { o = i; }`,
      { blendFunction: BlendFunction.SET, uniforms: new Map<string, THREE.Uniform>([['tDistort', new THREE.Uniform(tex)], ['uStrength', new THREE.Uniform(1)]]) });
  }
}

/** fill light intensity as a fraction of the sun's */
const FILL_RATIO = 0.14;

export class Engine {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  /** VFX add meshes here that write signed RG screen-space offsets (additive). Rendered with the main camera. */
  readonly distortScene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.5, 2400);
  readonly sky: Sky;
  readonly sun = new THREE.DirectionalLight(0xffffff, 3);
  readonly hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1);
  /** Sky-coloured fill from the side opposite the sun (no shadows): keeps faces turned away from the sun — cliff sides,
   *  the backs of enemies — from going black at low sun angles. */
  readonly fill = new THREE.DirectionalLight(0xffffff, 0.4);
  /** Point the shadow frustum follows (usually the player). */
  readonly focus = new THREE.Vector3();
  quality: Quality = 'high';
  q: QualitySettings = QUALITY.high;
  tod: TodPreset;
  readonly grade = new GradeEffect();
  private composer!: EffectComposer;
  readonly exposure = new ExposureEffect();
  private bloom!: BloomEffect;
  private distortRT: THREE.WebGLRenderTarget;
  private distortPass!: EffectPass;
  private colorPass!: EffectPass;
  private plainColorPass: EffectPass | null = null;
  private antialias: EffectPass | null = null;
  private fxaa: EffectPass | null = null;
  private auto: AutoQuality | null = null;
  private scale = 1;
  private shadowAge = 0;
  private shadowFocus = new THREE.Vector3();
  private shadowDir = new THREE.Vector3();
  private ao: N8AOPostPass | null = null;
  private tone!: ToneMappingEffect;
  private toneMode: ToneMappingMode = ToneMappingMode.ACES_FILMIC;
  width = 1; height = 1;
  private clearCol = new THREE.Color(0, 0, 0);
  time = 0;

  constructor(readonly canvas: HTMLCanvasElement, mode: GraphicsMode = 'auto', scale = 1) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: true, stencil: false, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.info.autoReset = false;
    this.sky = new Sky(this.renderer);
    this.scene.add(this.sky.mesh);
    this.sun.castShadow = true;
    this.sun.shadow.autoUpdate = false;
    this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.035;
    // Shadows let ~20% of the sun through: at dusk / in rain a fully black shadow hid enemies and telegraphs standing in it
    // (readability first; the look stays contrasty because the hemisphere fill is low).
    this.sun.shadow.intensity = 0.8;
    this.scene.add(this.sun, this.sun.target, this.hemi, this.fill, this.fill.target);
    this.distortRT = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    this.tod = this.sky.preset;
    this.configureGraphics(mode, scale);
    this.setTimeOfDay('dusk');
    addEventListener('resize', () => { this.resize(); this.auto?.pause(); });
    document.addEventListener('visibilitychange', () => this.auto?.pause());
  }

  configureGraphics(mode: GraphicsMode, scale: number): void {
    const next = resolutionScale(scale);
    const previous = this.auto;
    let quality: Quality;
    if (mode === 'auto') {
      if (!this.auto) {
        const gl = this.renderer.getContext();
        const info = gl.getExtension('WEBGL_debug_renderer_info');
        const device = graphicsDevice(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : '');
        // 자동 모드에서 휴대폰의 상한은 내장 GPU와 같은 중간 품질이다.
        this.auto = new AutoQuality(touchDevice && device === 'standard' ? 'integrated' : device);
      }
      quality = previous ? this.quality : this.auto.initial(navigator.hardwareConcurrency,
        innerWidth * innerHeight * Math.min(devicePixelRatio || 1, 1.25) ** 2);
      if (touchDevice && !previous && quality !== 'very-low') quality = 'low';
    } else {
      this.auto = null;
      quality = mode;
    }
    const resized = next !== this.scale || previous !== this.auto;
    this.scale = next;
    if (!this.composer || quality !== this.quality) this.setQuality(quality);
    else if (resized) this.resize();
  }

  sampleFrame(elapsed: number, playing: boolean): void {
    if (!this.auto) return;
    if (!playing) { this.auto.pause(); return; }
    const oldScale = this.auto.scale;
    const next = this.auto.sample(elapsed, this.quality);
    if (next !== this.quality) this.setQuality(next);
    else if (oldScale !== this.auto.scale) this.resize();
  }

  private setQuality(quality: Quality): void {
    this.quality = quality; this.q = QUALITY[quality];
    this.canvas.dataset.quality = quality;
    const q = this.q;
    setTextureAnisotropy(q.anisotropy);
    const shadow = this.sun.shadow;
    this.sun.castShadow = this.renderer.shadowMap.enabled = q.shadowSize > 0;
    shadow.needsUpdate = this.sun.castShadow;
    if (q.shadowSize && shadow.mapSize.width !== q.shadowSize) {
      shadow.mapSize.set(q.shadowSize, q.shadowSize);
      shadow.map?.dispose(); shadow.map = null;
    }
    const r = q.shadowRange, cam = this.sun.shadow.camera;
    cam.left = -r; cam.right = r; cam.top = r; cam.bottom = -r; cam.near = 1; cam.far = 260; cam.updateProjectionMatrix();
    if (!this.composer) this.buildComposer();
    this.resize();
    // 품질 전환 중에도 기존 버퍼와 색 보정 상태는 재사용한다.
    // 밝기만 0으로 두면 블러 연산이 남는다. Very Low와 Low는 색 보정만 따로 실행한다.
    if (!q.bloomLevels && !this.plainColorPass) {
      this.plainColorPass = new EffectPass(this.camera, this.exposure, this.tone, this.grade);
      this.composer.addPass(this.plainColorPass);
    }
    if (q.bloomLevels) {
      this.bloom.mipmapBlurPass.levels = q.bloomLevels;
      this.resizeBloom();
    }
    if (q.ao && !this.ao) {
      const ao = new N8AOPostPass(this.scene, this.camera, 1, 1);
      ao.configuration.aoRadius = 2.2; ao.configuration.distanceFalloff = 1.2; ao.configuration.intensity = 2.3;
      ao.configuration.color = new THREE.Color(0.11, 0.07, 0.19);   // never pure black: crevices beside paths were unreadable
      ao.configuration.depthAwareUpsampling = true;
      ao.configuration.gammaCorrection = false;
      this.composer.addPass(ao, 1);
      this.ao = ao;
    }
    if (this.ao) {
      this.ao.enabled = q.ao;
      if (q.ao) {
        this.ao.configuration.halfRes = q.aoHalfRes;
        this.ao.setQualityMode(quality === 'ultra' ? 'High' : 'Medium');
      }
    }
    if (q.smaa && !this.antialias) {
      this.antialias = new EffectPass(this.camera, new SMAAEffect({ preset: SMAAPreset.HIGH }));
      this.composer.addPass(this.antialias);
    }
    if (q.fxaa && !this.fxaa) {
      this.fxaa = new EffectPass(this.camera, new FXAAEffect());
      this.composer.addPass(this.fxaa);
    }
    if (this.antialias) this.antialias.renderToScreen = this.antialias.enabled = q.smaa;
    if (this.fxaa) this.fxaa.renderToScreen = this.fxaa.enabled = !!q.fxaa;
    if (this.plainColorPass) this.plainColorPass.renderToScreen = this.plainColorPass.enabled = !q.bloomLevels;
    this.colorPass.enabled = !!q.bloomLevels;
    this.colorPass.renderToScreen = this.colorPass.enabled && !q.smaa && !q.fxaa;
  }

  private buildComposer(): void {
    const composer = this.composer = new EffectComposer(this.renderer, { frameBufferType: THREE.HalfFloatType, multisampling: 0 });
    composer.addPass(new RenderPass(this.scene, this.camera));
    this.distortPass = new EffectPass(this.camera, new DistortionEffect(this.distortRT.texture));
    composer.addPass(this.distortPass);
    this.bloom = new BloomEffect({ mipmapBlur: true, luminanceThreshold: 1.0, luminanceSmoothing: 0.25, intensity: 0.85, radius: 0.72, levels: this.q.bloomLevels || 3 });
    this.tone = new ToneMappingEffect({ mode: this.toneMode });
    this.colorPass = new EffectPass(this.camera, this.bloom, this.exposure, this.tone, this.grade);
    composer.addPass(this.colorPass);
  }

  prepareScene(): Promise<THREE.Object3D> {
    // 전투의 선형 HDR 버퍼와 같은 셰이더를 준비한다. 기본 화면은 sRGB라 프로그램 키가 달라진다.
    const previous = this.renderer.getRenderTarget();
    try {
      this.renderer.setRenderTarget(this.composer.inputBuffer);
      return this.renderer.compileAsync(this.scene, this.camera);
    } finally {
      // 비동기 완료를 기다리는 동안에도 로딩 화면을 그릴 수 있게 즉시 복구한다.
      this.renderer.setRenderTarget(previous);
    }
  }

  setToneMapping(mode: 'aces' | 'agx' | 'neutral'): void {
    this.toneMode = mode === 'agx' ? ToneMappingMode.AGX : mode === 'neutral' ? ToneMappingMode.NEUTRAL : ToneMappingMode.ACES_FILMIC;
    if (this.tone) this.tone.mode = this.toneMode;
  }

  setTimeOfDay(tod: TimeOfDay): void {
    this.sun.shadow.needsUpdate = true;
    const p = (this.tod = this.sky.apply(tod, this.scene));
    this.sun.color.set(p.sunColor); this.sun.intensity = p.sunIntensity;
    this.hemi.color.set(p.hemiSky); this.hemi.groundColor.set(p.hemiGround); this.hemi.intensity = p.hemiIntensity;
    this.fill.color.set(p.hemiSky); this.fill.intensity = p.sunIntensity * FILL_RATIO;
    this.applyGrade();
  }
  private applyGrade(): void {
    const p = this.tod; if (!p) return;
    this.exposure.exposure = p.exposure;
    this.grade.u('uSaturation').value = p.saturation; this.grade.u('uContrast').value = p.contrast;
    (this.grade.u('uTint').value as THREE.Color).set(p.tint);
  }

  private resizeBloom(): void {
    // Medium은 빛 번짐만 가로와 세로 절반 크기로 처리한다.
    const scale = this.quality === 'medium' ? .5 : 1;
    this.bloom.setSize(Math.max(1, Math.floor(this.canvas.width * scale)), Math.max(1, Math.floor(this.canvas.height * scale)));
  }

  resize(): void {
    const w = Math.max(1, this.canvas.clientWidth || innerWidth), h = Math.max(1, this.canvas.clientHeight || innerHeight);
    // 글자와 조작부는 선명하게 유지하고, 자동 품질의 3D 버퍼만 제한한다.
    const cap = this.auto && touchDevice ? Math.min(1.5, Math.sqrt(1_300_000 / (w * h))) : this.quality === 'high' ? 1.25 : 2;
    const dpr = Math.min(devicePixelRatio || 1, cap);
    const scale = this.scale * this.q.resScale * dpr * (this.auto?.scale ?? 1);
    if (w === this.width && h === this.height && this.renderer.getPixelRatio() === scale) return;
    this.width = w; this.height = h;
    this.renderer.setDrawingBufferSize(w, h, scale);
    this.composer.setSize(w, h);
    if (this.quality === 'medium') this.resizeBloom();
    this.distortRT.setSize(Math.max(2, Math.floor(w * scale * 0.5)), Math.max(2, Math.floor(h * scale * 0.5)));
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }

  private _l = new THREE.Vector3(); private _m = new THREE.Matrix4(); private _mi = new THREE.Matrix4();
  private updateSun(): void {
    // keep the shadow frustum centred on the focus point, snapped to shadow texels to avoid shimmering
    const dir = this.sky.sunDir, range = this.q.shadowRange, texel = (range * 2) / (this.q.shadowSize || 1024);
    this._m.lookAt(dir, this._l.set(0, 0, 0), this.sun.up);
    // lookAt은 회전만 포함하므로 전치가 역행렬이다.
    this._mi.copy(this._m).transpose();
    this._l.copy(this.focus).applyMatrix4(this._mi);
    this._l.x = Math.round(this._l.x / texel) * texel; this._l.y = Math.round(this._l.y / texel) * texel;
    this._l.applyMatrix4(this._m);
    this.sun.target.position.copy(this._l);
    this.sun.position.copy(this._l).addScaledVector(dir, 120);
    this.sun.target.updateMatrixWorld();
    // fill: mirrored azimuth, fixed 35° elevation
    const fh = Math.hypot(dir.x, dir.z) || 1;
    this.fill.target.position.copy(this._l); this.fill.position.copy(this._l); this.fill.position.x -= (dir.x / fh) * 98; this.fill.position.z -= (dir.z / fh) * 98; this.fill.position.y += 69;
    this.fill.target.updateMatrixWorld();
  }

  render(dt: number): void {
    this.time += dt;
    GU.uTime.value = this.time;
    GU.uWind.value.w = this.time;
    this.updateSun();
    // 그림자 영역은 카메라보다 넓다. 작은 이동은 기존 맵을 재사용하고 대시와 광원 변화는 즉시 반영한다.
    this.shadowAge += dt;
    const hz = this.quality === 'medium' ? 15 : 24;
    if (this.quality === 'ultra' || this.sun.shadow.needsUpdate || this.shadowAge >= 1 / hz - .001 ||
        this.shadowFocus.distanceToSquared(this.focus) > (this.quality === 'high' ? .0025 : .64) || !this.shadowDir.equals(this.sky.sunDir)) {
      this.sun.shadow.needsUpdate = true;
      this.shadowFocus.copy(this.focus); this.shadowDir.copy(this.sky.sunDir);
      this.shadowAge = 0;
    }
    this.sky.update(this.camera);
    this.renderer.info.reset();
    const distort = this.distortScene.children;
    this.distortPass.enabled = this.q.distortion && distort.some(o => o.visible);
    if (this.distortPass.enabled) {
      this.renderer.setRenderTarget(this.distortRT);
      this.renderer.setClearColor(this.clearCol, 0);
      this.renderer.clear(true, false, false);
      this.renderer.render(this.distortScene, this.camera);
      for (const o of distort) if (o.name === 'vfx.warmDistort') o.visible = false;
      this.renderer.setRenderTarget(null);
    }
    this.composer.render(dt);
  }

  /** Brief additive screen flash (HDR-safe, after tone mapping). */
  flash(color: THREE.ColorRepresentation, amount: number): void {
    (this.grade.u('uFlashColor').value as THREE.Color).set(color);
    this.grade.u('uFlash').value = Math.max(this.grade.u('uFlash').value, amount);
  }
  decayFlash(dt: number): void {
    const f = this.grade.u('uFlash'); f.value = Math.max(0, f.value - dt * 3.5);
    const h = this.grade.u('uHurt'); h.value = Math.max(0, h.value - dt * 1.6);
  }

  perf() {
    const i = this.renderer.info;
    return { quality: this.quality, automatic: !!this.auto, device: this.auto?.device, autoScale: this.auto?.scale, scale: this.scale, calls: i.render.calls, tris: i.render.triangles, geometries: i.memory.geometries, textures: i.memory.textures, programs: i.programs?.length ?? 0 };
  }
}
