import * as THREE from 'three';
import { GU, NOISE_GLSL } from './globals';
import type { TimeOfDay } from '../world/types';

/** Everything that defines the look of one time of day. Colours are linear-ish HDR multipliers. */
export interface TodPreset {
  sunElevation: number; sunAzimuth: number;          // degrees
  sunColor: number; sunIntensity: number;            // directional light
  skyZenith: number; skyMid: number; skyHorizon: number; skyBelow: number;
  sunGlow: number; sunDisk: number;                  // glow colour, disk brightness
  cloudLit: number; cloudShade: number; cloudCover: number;
  stars: number; moon: number;
  hemiSky: number; hemiGround: number; hemiIntensity: number; envIntensity: number;
  fogColor: number; fogSun: number; fogDensity: number;
  exposure: number; saturation: number; contrast: number; tint: number;   // grade
  emissiveBoost: number;
}

export const TOD: Record<TimeOfDay, TodPreset> = {
  dusk: {
    sunElevation: 27, sunAzimuth: 222, sunColor: 0xffcf96, sunIntensity: 4.0,
    skyZenith: 0x3d3a78, skyMid: 0x8a5f9e, skyHorizon: 0xffb07a, skyBelow: 0x6b5a8c,
    sunGlow: 0xff9a5a, sunDisk: 14, cloudLit: 0xffc9a0, cloudShade: 0x6a4f86, cloudCover: 0.5,
    stars: 0.15, moon: 0.5, hemiSky: 0x91adff, hemiGround: 0x887994, hemiIntensity: 1.18, envIntensity: 0.38,
    fogColor: 0x958cac, fogSun: 0xffb489, fogDensity: 0.0017, exposure: 1.0, saturation: 1.04, contrast: 1.06, tint: 0xfff7f6, emissiveBoost: 1.0,
  },
  dawn: {
    sunElevation: 9, sunAzimuth: 70, sunColor: 0xffc7a3, sunIntensity: 3.0,
    skyZenith: 0x4a6fa8, skyMid: 0x9fb4d8, skyHorizon: 0xffd9c0, skyBelow: 0x8fa2c4,
    sunGlow: 0xffd0b0, sunDisk: 10, cloudLit: 0xfff0e6, cloudShade: 0x7c8fb4, cloudCover: 0.42,
    stars: 0.05, moon: 0.3, hemiSky: 0x9fb8e8, hemiGround: 0x4a4648, hemiIntensity: 0.85, envIntensity: 0.6,
    fogColor: 0xb4bcd6, fogSun: 0xffdcc4, fogDensity: 0.0021, exposure: 1.0, saturation: 1.0, contrast: 1.02, tint: 0xf4f6ff, emissiveBoost: 0.9,
  },
  noon: {
    sunElevation: 58, sunAzimuth: 160, sunColor: 0xfff4e0, sunIntensity: 4.2,
    skyZenith: 0x2f6fd0, skyMid: 0x74a8ea, skyHorizon: 0xcfe4f7, skyBelow: 0xa9c4e4,
    sunGlow: 0xfff6e0, sunDisk: 16, cloudLit: 0xffffff, cloudShade: 0x9ab0cf, cloudCover: 0.38,
    stars: 0, moon: 0, hemiSky: 0xa9c8ff, hemiGround: 0x5a544c, hemiIntensity: 0.95, envIntensity: 0.7,
    fogColor: 0xb9d0ea, fogSun: 0xfff2dc, fogDensity: 0.0012, exposure: 0.86, saturation: 1.04, contrast: 1.06, tint: 0xfffdf9, emissiveBoost: 0.8,
  },
  blueNight: {
    sunElevation: 38, sunAzimuth: 300, sunColor: 0xc0d2ff, sunIntensity: 2.3,
    skyZenith: 0x0b1436, skyMid: 0x1c2f66, skyHorizon: 0x3b5a9a, skyBelow: 0x1a2a55,
    sunGlow: 0x9fc0ff, sunDisk: 0, cloudLit: 0x6f8fd0, cloudShade: 0x141d3f, cloudCover: 0.4,
    stars: 0.7, moon: 1.0, hemiSky: 0x7088c6, hemiGround: 0x3c3e4a, hemiIntensity: 1.0, envIntensity: 0.3,
    fogColor: 0x25386e, fogSun: 0x6f90d8, fogDensity: 0.0019, exposure: 1.2, saturation: 0.92, contrast: 1.06, tint: 0xeaf0ff, emissiveBoost: 1.5,
  },
  starNight: {
    sunElevation: 46, sunAzimuth: 20, sunColor: 0xd6ceff, sunIntensity: 2.0,
    skyZenith: 0x070616, skyMid: 0x191338, skyHorizon: 0x40306a, skyBelow: 0x150f2c,
    sunGlow: 0xc0b0ff, sunDisk: 0, cloudLit: 0x6a5aa8, cloudShade: 0x0f0b22, cloudCover: 0.22,
    stars: 1.6, moon: 0.8, hemiSky: 0x7c7aba, hemiGround: 0x3c3846, hemiIntensity: 1.0, envIntensity: 0.28,
    fogColor: 0x241c48, fogSun: 0x7868c0, fogDensity: 0.0016, exposure: 1.22, saturation: 0.94, contrast: 1.07, tint: 0xf2ecff, emissiveBoost: 1.7,
  },
  eclipse: {
    sunElevation: 52, sunAzimuth: 185, sunColor: 0xffbea6, sunIntensity: 2.0,
    skyZenith: 0x0d0714, skyMid: 0x2a0f24, skyHorizon: 0x8a2f2a, skyBelow: 0x1f0d1a,
    sunGlow: 0xff5a3a, sunDisk: -1 /* eclipse disk */, cloudLit: 0xb04a3a, cloudShade: 0x1a0c16, cloudCover: 0.35,
    stars: 0.6, moon: 0, hemiSky: 0x7c6a78, hemiGround: 0x3e3236, hemiIntensity: 0.9, envIntensity: 0.2,
    fogColor: 0x3a1622, fogSun: 0xc04830, fogDensity: 0.002, exposure: 1.2, saturation: 0.95, contrast: 1.1, tint: 0xffece6, emissiveBoost: 1.8,
  },
  manaStorm: {
    sunElevation: 24, sunAzimuth: 250, sunColor: 0xe4caff, sunIntensity: 2.7,
    skyZenith: 0x1a0f3a, skyMid: 0x4a2a8a, skyHorizon: 0xb060d8, skyBelow: 0x2a1a55,
    sunGlow: 0xe090ff, sunDisk: 6, cloudLit: 0xd0a0ff, cloudShade: 0x24123f, cloudCover: 0.72,
    stars: 0.2, moon: 0.2, hemiSky: 0x9088c8, hemiGround: 0x463c4e, hemiIntensity: 0.85, envIntensity: 0.3,
    fogColor: 0x4a2c80, fogSun: 0xd88aff, fogDensity: 0.0021, exposure: 1.08, saturation: 1.0, contrast: 1.07, tint: 0xf6eeff, emissiveBoost: 1.6,
  },
};

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() { vDir = normalize(position); vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.0); gl_Position = p.xyww; }
`;
const SKY_FRAG = /* glsl */ `
precision highp float;
varying vec3 vDir;
uniform vec3 uZenith, uMid, uHorizon, uBelow, uSunGlow, uCloudLit, uCloudShade, uSunDir, uMoonDir;
uniform float uSunDisk, uCover, uStars, uMoon, uTime, uCloudOctaves;
${NOISE_GLSL}
float cloudLayer(vec2 p, float cover, float t) {
  vec2 q = p + vec2(t * 0.012, t * 0.004);
  float w = aaFbm(q * 0.55 + 3.1);
  float n = aaFbm(q + (w - 0.5) * 1.3);
  float d = aaFbm(q * 3.7 - t * 0.01) * 0.35;
  return smoothstep(1.0 - cover - 0.12, 1.0 - cover + 0.32, n + d * 0.6);
}
void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  // vertical gradient
  vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.28, h));
  col = mix(col, uZenith, smoothstep(0.2, 0.85, h));
  col = mix(col, uBelow, smoothstep(0.02, -0.35, h));
  // sun glow (broad + tight)
  float sd = max(dot(d, uSunDir), 0.0);
  col += uSunGlow * (pow(sd, 6.0) * 0.38 + pow(sd, 48.0) * 0.9) * smoothstep(-0.25, 0.1, h + 0.2);
  if (uSunDisk > 0.0) col += uSunGlow * uSunDisk * smoothstep(0.99955, 0.9998, sd);
  if (uSunDisk < 0.0) { // eclipse: dark disk with a burning corona
    float ang = acos(clamp(sd, 0.0, 1.0));
    float corona = exp(-max(ang - 0.035, 0.0) * 34.0) * (0.75 + 0.5 * aaNoise(vec2(atan(d.x - uSunDir.x, d.z - uSunDir.z) * 6.0, uTime * 0.2)));
    col += uSunGlow * corona * 5.0;
    col *= smoothstep(0.030, 0.036, ang);
  }
  // stars
  if (uStars > 0.0 && h > -0.05) {
    vec3 sp = d * 220.0; vec3 ip = floor(sp); float r = aaHash3(ip);
    float star = step(0.9925, r) * smoothstep(0.5, 0.0, length(fract(sp) - 0.5));
    float tw = 0.6 + 0.4 * sin(uTime * (1.0 + r * 3.0) + r * 60.0);
    col += vec3(0.85, 0.9, 1.0) * star * tw * uStars * 2.2 * smoothstep(-0.05, 0.25, h);
  }
  // moon / giant ringed celestial body
  if (uMoon > 0.0) {
    float md = dot(d, uMoonDir);
    float ang = acos(clamp(md, -1.0, 1.0));
    float R = 0.11;
    if (ang < R * 2.6) {
      vec3 up = vec3(0.0, 1.0, 0.0); vec3 rx = normalize(cross(up, uMoonDir)); vec3 ry = cross(uMoonDir, rx);
      vec2 mp = vec2(dot(d, rx), dot(d, ry)) / R;
      float rr = length(mp);
      float disk = smoothstep(1.0, 0.97, rr);
      vec3 nrm = vec3(mp, sqrt(max(0.0, 1.0 - rr * rr)));
      float lit = clamp(dot(nrm, normalize(vec3(-0.55, 0.45, 0.7))), 0.0, 1.0);
      float crater = aaFbm(mp * 3.5 + 11.0);
      vec3 moonCol = mix(vec3(0.55, 0.5, 0.75), vec3(0.95, 0.9, 1.0), crater) * (0.12 + lit * 0.95);
      col = mix(col, col * 0.4 + moonCol * uMoon, disk * 0.9);
      // thin tilted ring
      vec2 rp = vec2(mp.x * 0.94 + mp.y * 0.34, (mp.y * 0.94 - mp.x * 0.34) * 3.6);
      float ringR = length(rp);
      float ring = smoothstep(1.45, 1.55, ringR) * smoothstep(2.25, 2.1, ringR) * (0.6 + 0.4 * sin(ringR * 40.0));
      float behind = step(0.0, mp.y * 0.94 - mp.x * 0.34) * disk;   // upper half hidden behind the body
      col += vec3(0.8, 0.75, 1.0) * ring * (1.0 - behind) * 0.35 * uMoon;
    }
  }
  // clouds: two projected layers above the horizon, a soft cloud sea below
  if (h > 0.015) {
    vec2 p = d.xz / (h + 0.12);
    float c1 = cloudLayer(p * 0.55, uCover, uTime);
    float c2 = cloudLayer(p * 1.3 + 17.0, uCover * 0.8, uTime * 1.6) * 0.55;
    float c = clamp(c1 + c2 * (1.0 - c1), 0.0, 1.0) * smoothstep(0.015, 0.16, h);
    float sunSide = pow(sd, 3.0);
    float shade = aaFbm(p * 0.55 + uSunDir.xz * 0.35 + vec2(uTime * 0.012, uTime * 0.004));
    vec3 cc = mix(uCloudShade, uCloudLit, clamp(0.25 + 0.75 * (1.0 - shade) + sunSide * 0.6, 0.0, 1.0));
    cc += uSunGlow * pow(sd, 10.0) * 0.6;
    col = mix(col, cc, c * 0.92);
  } else {
    vec2 p = d.xz / (0.18 - h) * 0.6;
    float c = aaFbm(p * 1.4 + vec2(uTime * 0.008, 0.0));
    col = mix(col, mix(uCloudShade, uCloudLit, c * 0.7 + pow(sd, 4.0) * 0.5) * 0.9, smoothstep(0.02, -0.2, h) * (0.35 + 0.45 * c));
  }
  gl_FragColor = vec4(col, 1.0);
}
`;

export class Sky {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  readonly sunDir = new THREE.Vector3();
  preset: TodPreset = TOD.dusk;
  private pmrem: THREE.PMREMGenerator;
  private envScene = new THREE.Scene();
  private envTarget: THREE.WebGLRenderTarget | null = null;

  constructor(private renderer: THREE.WebGLRenderer) {
    this.material = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false,
      uniforms: {
        uZenith: { value: new THREE.Color() }, uMid: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uBelow: { value: new THREE.Color() },
        uSunGlow: { value: new THREE.Color() }, uCloudLit: { value: new THREE.Color() }, uCloudShade: { value: new THREE.Color() },
        uSunDir: { value: this.sunDir }, uMoonDir: { value: new THREE.Vector3(-0.55, 0.42, -0.72).normalize() },
        uSunDisk: { value: 1 }, uCover: { value: 0.5 }, uStars: { value: 0 }, uMoon: { value: 0 }, uTime: GU.uTime, uCloudOctaves: { value: 5 },
      },
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), this.material);
    this.mesh.frustumCulled = false;
    // 원경 깊이(p.xyww)에 그리는 하늘은 불투명 지형 뒤, 투명 구름 앞에 둔다.
    // 지형에 가려진 픽셀은 깊이 검사에서 제외되어 구름 노이즈 계산을 건너뛴다.
    this.mesh.renderOrder = 1000;
    this.pmrem = new THREE.PMREMGenerator(renderer);
    const envSky = new THREE.Mesh(this.mesh.geometry, this.material);
    envSky.scale.setScalar(100);
    this.envScene.add(envSky);
  }

  apply(tod: TimeOfDay, scene: THREE.Scene): TodPreset {
    const p = (this.preset = TOD[tod]);
    const u = this.material.uniforms;
    (u.uZenith.value as THREE.Color).set(p.skyZenith); (u.uMid.value as THREE.Color).set(p.skyMid);
    (u.uHorizon.value as THREE.Color).set(p.skyHorizon); (u.uBelow.value as THREE.Color).set(p.skyBelow);
    (u.uSunGlow.value as THREE.Color).set(p.sunGlow); (u.uCloudLit.value as THREE.Color).set(p.cloudLit); (u.uCloudShade.value as THREE.Color).set(p.cloudShade);
    u.uSunDisk.value = p.sunDisk; u.uCover.value = p.cloudCover; u.uStars.value = p.stars; u.uMoon.value = p.moon;
    const el = THREE.MathUtils.degToRad(p.sunElevation), az = THREE.MathUtils.degToRad(p.sunAzimuth);
    this.sunDir.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).normalize();
    GU.uSunDir.value.copy(this.sunDir);
    GU.uSunColor.value.set(p.sunColor);
    GU.uFogColor.value.set(p.fogColor); GU.uFogSun.value.set(p.fogSun);
    GU.uFogParams.value.x = p.fogDensity;
    GU.uEmissiveBoost.value = p.emissiveBoost;
    // image-based ambient from the sky itself
    if (this.envTarget) this.envTarget.dispose();
    this.envTarget = this.pmrem.fromScene(this.envScene, 0.02, 1, 400);
    scene.environment = this.envTarget.texture;
    scene.environmentIntensity = p.envIntensity;
    return p;
  }

  update(camera: THREE.Camera): void {
    this.mesh.position.copy(camera.position);
    this.mesh.scale.setScalar(900);
  }
}
