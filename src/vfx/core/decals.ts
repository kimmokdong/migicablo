// Ground decal layer: pooled instanced ground-conforming quads (16×16 subdivided) that sample a height texture built
// from the world's heightAt(x,z) around the camera focus, drawn slightly above the terrain with polygon offset.
// Two pools: additive (sigils, glows, cracks, fire rings, shock rings) and premultiplied alpha (scorch, frost, shadows,
// hostile telegraphs). One draw call each. Fades over life on the GPU.
import * as THREE from 'three';
import { VU } from './textures';
import { VFX_COMMON } from './glsl';

export const enum DecalType {
  Glow = 0, Sigil = 1, Scorch = 2, Frost = 3, Cracks = 4, TeleCircle = 5, TeleRing = 6, TeleRect = 7, TeleCone = 8,
  FireRing = 9, Puddle = 10, Shock = 11, Shadow = 12, GlowRing = 13, Wet = 14,
  Cast = 15, Miasma = 16, Reaction = 17,
}
const ALPHA_TYPES = new Set<number>([DecalType.Scorch, DecalType.Frost, DecalType.TeleCircle, DecalType.TeleRing, DecalType.TeleRect, DecalType.TeleCone, DecalType.Shadow, DecalType.Wet]);
export function decalIsAlpha(t: DecalType): boolean { return ALPHA_TYPES.has(t); }

/** Reserved hostile telegraph colour (#ff2a5a, linear) — no player spell uses it at full saturation. */
export const HOSTILE: readonly [number, number, number] = [1.0, 0.0242, 0.1022];

const STRIDE = 24;
const HM_RES = 256, HM_SIZE = 160;   // height texture: 256² texels over 160 m

const VERT = /* glsl */ `
${VFX_COMMON}
uniform sampler2D tHeight; uniform vec4 uHeightRect;   // minX, minZ, size, enabled
attribute vec4 d0, d1, d2, d3, d4, d5;
varying vec2 vL; varying vec4 vCol; varying vec4 vP; varying vec4 vT; varying vec3 vCol2; varying vec2 vW; varying vec2 vH;
float groundH(vec2 xz) {
  if (uHeightRect.w < 0.5) return 0.0;
  vec2 uv = (xz - uHeightRect.xy) / uHeightRect.z;
  return texture2D(tHeight, clamp(uv, 0.0, 1.0)).r;
}
void main() {
  float age = uVfxTime - d4.x;
  if (d2.a <= 0.0 || d4.y <= 0.0 || age < 0.0 || age > d4.y) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec2 l = position.xy;
  float ang = d1.x + d3.y * age;
  vec2 o = rot2(ang) * (l * d0.zw);
  vec2 xz = d0.xy + o;
  float y = groundH(xz) + 0.05 + d5.w;
  gl_Position = projectionMatrix * viewMatrix * vec4(xz.x, y, xz.y, 1.0);
  float fade = smoothstep(0.0, max(d4.z, 1e-4), age) * (1.0 - smoothstep(d4.y - d4.w, d4.y, age));
  vL = l; vW = xz; vH = d0.zw;
  vCol = vec4(d2.rgb, d2.a * fade);
  vP = d3; vCol2 = d5.rgb;
  vT = vec4(d1.y, d1.z, d1.w, d4.y > 1e8 ? 0.0 : clamp(age / d4.y, 0.0, 1.0));
}
`;

const FRAG = /* glsl */ `
${VFX_COMMON}
varying vec2 vL; varying vec4 vCol; varying vec4 vP; varying vec4 vT; varying vec3 vCol2; varying vec2 vW; varying vec2 vH;
const float TAU = 6.2831853;
float aaLine(float d, float w) { float fw = max(0.0001, fwidth(d)); return 1.0 - smoothstep(w, w + fw, abs(d)); }
float falloff(float d) { return exp(-d*d); }

// 발밑의 별자리. 바깥 눈금과 안쪽 별이 반대로 돌면서 원소 문양이 잠깐 드러난다.
vec3 castSeal(float r, float ang, float age, float element, vec3 light, vec3 accent) {
  float open = 1.0 - pow(1.0 - smoothstep(0.0, 0.24, age), 2.0);
  float d = r / (0.56 + 0.39*open + 0.05*age);
  float n = 4.0 + mod(element, 5.0);
  float turn = ang + 0.72*age;
  float sector = TAU / n;
  float a = mod(turn + sector*0.5,sector) - sector*0.5;
  vec2 p = d*vec2(cos(a),abs(sin(a)));
  float star = aaLine(p.x + p.y*1.36 - 0.745, 0.004) * smoothstep(0.36,0.46,d);
  float cut = abs(p.x-0.835) + p.y*1.55;
  float gem = aaLine(cut-0.107,0.007) + 0.74*(1.0-smoothstep(0.012,0.049,cut));
  float ticks = 1.0 - smoothstep(0.02,0.16,abs(fract((ang-1.4*age)*n*6.0/TAU)-0.5));
  float ring = aaLine(d-0.801,0.007) + 0.65*aaLine(d-0.9,0.004)
             + ticks*(1.0-smoothstep(0.016,0.036,abs(d-0.851)));
  float arc = smoothstep(-0.32,0.22,cos(turn*n+age*2.5));
  float sweep = 0.63 + 0.37*cos(ang*2.0-age*7.0);
  float dissolve = 1.0 - smoothstep(0.63,1.0,age + 0.08*sin(3.0*ang));
  float shade = (0.52*star+0.7*ring+0.52*aaLine(d-0.5,0.008)*arc)*sweep;
  float halo = falloff((d-0.8)*7.0);
  return (light*(shade+0.103*halo) + accent*(gem + 0.55*ring*arc)) * dissolve
       * (1.0-smoothstep(0.94,0.99,d)) * smoothstep(0.29,0.41,d);
}
void main() {
  float type = vT.x, cell = vT.y, seed = vT.z, t01 = vT.w;
  float r = length(vL);
  float ang = atan(vL.y, vL.x);
  float t = uVfxTime;
  vec3 rgb = vec3(0.0); float a = 0.0;
  if (type < 0.5) {                                   // Glow (fake light)
    a = exp(-r * r * 3.5) * (1.0 - smoothstep(0.8, 1.0, r));
    rgb = vCol.rgb * a;
  } else if (type < 1.5) {                            // Sigil
    if (r > 1.0) discard;
    vec2 s = vL * 0.5 + 0.5;
    float col = mod(cell, 2.0), row = floor(cell / 2.0);
    float m = texture2D(tSigils, vec2((col + s.x) * 0.5, 1.0 - (row + 1.0 - s.y) * 0.5)).a;
    float sweep = fract(ang / TAU + 0.25);
    float reveal = smoothstep(vP.x - 0.04, vP.x, 1.0 - sweep) * step(0.001, vP.x);
    reveal = max(reveal, step(0.999, vP.x));
    float pulse = 0.85 + 0.15 * sin(t * vP.w + seed * 6.0);
    float under = exp(-r * r * 2.5) * 0.12 + smoothstep(0.75, 0.98, r) * (1.0 - smoothstep(0.98, 1.0, r)) * 0.25;
    a = (m * pulse + under) * reveal;
    rgb = mix(vCol2, vCol.rgb, m) * a;
  } else if (type < 2.5) {                            // Scorch (alpha, with ember glints)
    float n = texture2D(tNoise, vW * 0.12 + seed).r;
    float e = r + (n - 0.5) * 0.55;
    a = (1.0 - smoothstep(0.45, 0.95, e)) * 0.88;
    float cr = texture2D(tNoise2, vW * 0.09 + seed * 0.7).b;
    float heat = vP.x * (1.0 - smoothstep(0.1, 0.75, e));
    vec3 ember = vCol2 * cr * heat * (0.6 + 0.4 * sin(t * 3.0 + n * 12.0));
    float fissure = texture2D(tNoise2, vW * 0.205 + vec2(seed)).b;
    float charcoal = smoothstep(0.37,0.71,texture2D(tNoise,vW*0.52+seed).g);
    a *= 0.79+0.21*charcoal;
    rgb = vCol.rgb * a * (0.8+0.38*charcoal) + ember
        + vCol2*fissure*heat*0.58 + vec3(0.41,0.058,0.008)*cr*falloff((e-0.6)*7.0)*vP.x;
  } else if (type < 3.5) {                            // Frost creep (alpha + additive sparkle)
    float n = texture2D(tNoise, vW * 0.15 + seed).r;
    float e = r + (n - 0.5) * 0.4;
    float grow = max(vP.x, 0.001);
    float m = 1.0 - smoothstep(grow - 0.2, grow, e);
    float cr = texture2D(tNoise2, vW * 0.22 + seed).b;
    float wo = texture2D(tNoise, vW * 0.35 + seed * 1.3).g;
    a = m * (0.12 + 0.6 * cr + 0.18 * wo) * 0.8;
    float sp = pow(texture2D(tNoise, vW*1.7).g, 7.0) * (1.5+1.5*sin(t*4.0+wo*31.0));
    float split = abs(sin(3.0*ang + seed + 0.19*(wo-0.5)));
    float vein = falloff(split*r*42.0) * smoothstep(0.05,0.32,r);
    float tip = falloff((grow-e-0.105)*19.0);
    a *= 0.72 + 0.28*wo;
    rgb = vCol.rgb*a + vCol2*(cr*0.5 + sp + vein*(0.16+0.35*cr) + tip*wo*0.27)*m;
  } else if (type < 4.5) {                            // Glowing cracks
    float cr = texture2D(tNoise2, vW * 0.08 + seed).b;
    float m = (1.0 - smoothstep(vP.x - 0.25, vP.x, r)) * (1.0 - smoothstep(0.85, 1.0, r));
    a = cr * m;
    rgb = ramp(cell, 0.55 + 0.45 * cr) * vCol.rgb * a;
  } else if (type < 8.5) {                            // Hostile telegraphs (5 circle, 6 ring, 7 rect, 8 cone)
    float fill = 0.0, line = 0.0, inside = 0.0;
    if (type < 5.5) {
      inside = 1.0 - smoothstep(1.0 - fwidth(r), 1.0, r);
      fill = (1.0 - smoothstep(vP.x - 0.03, vP.x, r));
      line = aaLine(r - 0.985, 0.012);
    } else if (type < 6.5) {
      float inner = vP.z;
      inside = step(inner, r) * (1.0 - smoothstep(1.0 - fwidth(r), 1.0, r));
      fill = 1.0 - smoothstep(vP.x - 0.03, vP.x, (1.0 - r) / max(1.0 - inner, 0.01));
      line = max(aaLine(r - 0.985, 0.012), aaLine(r - inner, 0.012));
    } else if (type < 7.5) {
      vec2 q = abs(vL);
      inside = 1.0;
      fill = 1.0 - smoothstep(vP.x - 0.02, vP.x, vL.y * 0.5 + 0.5);
      vec2 edge = (1.0 - q) * vH;                       // world-space distance to the nearest edge → constant line width
      line = 1.0 - smoothstep(0.05, 0.1, min(edge.x, edge.y));
    } else {
      float hang = vP.z;
      float aa = abs(atan(vL.x, vL.y));
      inside = step(aa, hang) * (1.0 - smoothstep(1.0 - fwidth(r), 1.0, r));
      fill = 1.0 - smoothstep(vP.x - 0.03, vP.x, r);
      line = max(aaLine(r - 0.985, 0.012) * step(aa, hang), aaLine((aa - hang) * r, 0.015) * step(r, 1.0));
    }
    // 위험 범위는 유지하고 실제 예고 진행률에 맞춘 가느다란 앞선을 더한다.
    float progress = type < 5.5 || type > 7.5 ? r :
      (type < 6.5 ? (1.0-r)/max(1.0-vP.z,0.01) : vL.y*0.5+0.5);
    float edge = aaLine(progress-vP.x,0.007)*inside*smoothstep(0.02,0.14,vP.x);
    float beat = smoothstep(0.7,1.0,vP.x);
    float fa = inside*(0.041 + fill*(0.126+0.048*beat));
    a = max(fa+edge*0.14, line*0.90);
    rgb = vCol.rgb*(fa*0.93 + line*(1.6+0.49*beat) + edge*0.52)
        + vec3(0.16,0.038,0.009)*edge*beat;
  } else if (type < 9.5) {                            // Fire ring (additive, flames run around the circle)
    float w = max(vP.z, 0.02), rc = 1.0 - w;
    float band = falloff((r - rc) / w * 1.414);
    float au = ang / TAU;
    float n1 = texture2D(tNoise2, vec2(au * 6.0 + t * vP.w * 0.2 + seed, r * 1.2 - t * 0.9)).r;
    float n2 = texture2D(tNoise, vec2(au * 4.0 - t * 0.05 + seed, r * 0.8 - t * 0.5)).r;
    float v = band * (0.35 + 1.1 * n1 * n2 + 0.3 * n2);
    a = smoothstep(0.15, 0.9, v);
    rgb = ramp(cell, clamp(v * 0.9 + 0.1, 0.0, 1.0)) * vCol.rgb * a;
  } else if (type < 10.5) {                           // Puddle shimmer
    float c = texture2D(tNoise2, vW * 0.25 + vec2(t * 0.03, t * 0.02)).a;
    float c2 = texture2D(tNoise2, vW * 0.18 - vec2(t * 0.02, -t * 0.035)).a;
    float flow = texture2D(tNoise, vW*0.24+seed).r;
    float d = r + 0.19*(flow-0.5);
    float ripple = falloff((d-0.78)*31.0)*(0.3+0.7*c2) + falloff((d-fract(t*0.61+seed)*0.8)*42.0)*0.28;
    a = (1.0 - smoothstep(0.65,1.0,r)) * (c*c2*1.31 + ripple*0.47);
    rgb = vCol.rgb * a;
  } else if (type < 11.5) {                           // Shock ring (expands over life)
    float e = 1.0 - pow(1.0 - t01, 3.0);
    float rr = mix(vP.z, 1.0, e);
    float th = max(vP.w * (1.0 - t01*0.6), 0.005);
    float n = texture2D(tNoise, vW*0.59+seed).g;
    float d = (r-rr)/th;
    float crest = aaLine(r-rr,th*0.12);
    float wake = falloff((d+1.67+0.65*n)*1.45)*smoothstep(0.24,0.68,n);
    a = (0.69*falloff(d)+0.63*crest+0.39*wake)*(1.0-t01)*(1.0-smoothstep(0.99,1.0,r));
    rgb = vCol.rgb*a;
  } else if (type < 12.5) {                           // Soft shadow / darkening
    a = (1.0 - smoothstep(0.15, 1.0, r));
    a *= a;
    rgb = vCol.rgb * a;
  } else if (type < 13.5) {                          // Glow ring
    float w = max(vP.z, 0.02);
    float d = (r - (1.0 - w))/w;
    float breaks = 0.5 + 0.5*cos(ang*8.0 - t*1.53 + seed);
    a = 0.53*falloff(d*1.26) + aaLine(r-1.0+w,w*0.093)*(0.46+0.38*breaks)
      + 0.31*aaLine(r-1.0+w*1.91,w*0.042)*smoothstep(0.27,0.58,breaks);
    rgb = vCol.rgb * a;
  } else if (type < 14.5) {                           // Wet patch
    float n = texture2D(tNoise, vW * 0.3 + seed * 3.7).r;
    float n2 = texture2D(tNoise, vW * 0.9 - seed * 1.3).g;
    float e = r + (n - 0.5) * 0.32 + (n2 - 0.5) * 0.06;
    float m = 1.0 - smoothstep(0.8, 0.95, e);
    float rim = falloff((e - 0.875) / 0.03);
    float c = texture2D(tNoise2, vW * 0.22 + vec2(t * 0.025, t * 0.017)).a;
    float c2 = texture2D(tNoise2, vW * 0.17 - vec2(t * 0.018, -t * 0.03)).a;
    float gl = pow(c * c2, 1.5) * 2.5 * m * (1.0 - smoothstep(0.3, 1.0, e));
    a = m * 0.4 * vP.x;
    rgb = vCol.rgb * a + vCol2 * (gl + rim * 0.35 * m);
  } else if (type < 15.5) {
    rgb = castSeal(r,ang,t01,cell,vCol.rgb,vCol2);
  } else if (type < 16.5) {
    // 지면을 타고 흐르는 독기. 독안개 아래쪽에서 증기가 끓어오르는 모양.
    vec2 flow = vL*1.72 + vec2(seed,0.13*t);
    float n = texture2D(tNoise,flow).r;
    float fog = texture2D(tNoise,flow*1.46+0.22*n-vec2(0.093,0.25)*t).g;
    float rim = r + 0.13*(n-0.5);
    float streak = falloff((rim-0.82-0.11*fog)*28.0);
    float vein = falloff((fog+0.18*n-0.63)*22.0);
    float m = (1.0-smoothstep(0.81,1.0,r))*smoothstep(0.11,0.52,r);
    rgb = vCol.rgb*m*(0.31*fog+0.64*vein*n+0.87*streak) + vCol2*streak*fog*m;
  } else {
    // 반응마다 진행 방향과 윤곽이 다르다. 중심을 비워 적의 공격 예고를 보존한다.
    vec2 uv = vL*1.35 + vec2(seed,0.13*t01);
    vec2 n = texture2D(tNoise,uv).rg;
    float front = 0.12 + 0.81*(1.0-pow(1.0-t01,3.0));
    float edge = (1.0-smoothstep(0.91,1.0,r))*smoothstep(0.08,0.32,r);
    if (cell < 0.5) {
      // 전도와 증기. 앞 물결이 벌어지며 뒤에 얇은 두 번째 물결과 반사광이 남는다.
      float d = r-front+0.07*(n.r-0.5);
      float crest = aaLine(d,0.009)+0.53*aaLine(d+0.21*t01+0.06,0.006);
      float wake = falloff((d+0.07)*10.0);
      float glint = falloff((n.g+0.32*n.r-0.67)*25.0)*wake;
      rgb = vCol.rgb*(0.4*wake+0.45*falloff(d*29.0))+vCol2*(0.7*glint+crest*n.g);
    } else if (cell < 1.5) {
      // 빙결. 육각으로 접은 면에 주축과 양쪽으로 갈라진 서리 가지가 자란다.
      float theta = mod(ang+0.523599,1.047198)-0.523599;
      vec2 q = vec2(cos(theta),abs(sin(theta)))*r;
      float rib = abs(fract((q.x-q.y*0.58)*6.0)-0.5)/6.0;
      float ice = aaLine(q.y,0.01)+0.7*aaLine(rib,0.005)*(1.0-smoothstep(0.04,0.19,q.y));
      float d = q.x+0.58*q.y-front;
      rgb = vCol.rgb*(0.35*falloff(d*13.0)+0.18*n.g)+vCol2*(0.45*aaLine(d,0.008)+ice*(0.85-0.5*t01));
      rgb *= 1.0-smoothstep(-0.01,0.038,d);
    } else if (cell < 2.5) {
      // 중력. 휘어진 세 줄의 빛이 안으로 당겨진다.
      float phase = ang*3.0+r*11.0+t01*8.0;
      float orbit = 0.5+0.5*cos(phase);
      float trail = falloff((r-0.84+0.62*t01)*4.5);
      float arm = falloff((1.0-orbit)*7.0);
      rgb = vCol.rgb*(0.6*trail*orbit+0.08*orbit)+vCol2*(trail*arm+0.34*aaLine(r+0.57*t01-0.88,0.008));
    } else if (cell < 3.5) {
      // 열기와 흙. 파열한 가장자리만 밝게 남긴다.
      float d = r-front+0.19*(n.r-0.4)+0.08*n.g;
      rgb = vCol.rgb*falloff(d*11.0)*(0.26+0.73*n.g)+vCol2*aaLine(d,0.01)*smoothstep(0.28,0.72,n.r);
    } else if (cell < 4.5) {
      // 빛. 네 방향의 긴 광선과 사이에 끼는 짧은 빛살.
      float ray = falloff(sin(ang*2.0)*r*22.0);
      float facet = falloff((r*(1.0+0.28*abs(sin(ang*4.0)))-front)*38.0);
      rgb = vCol.rgb*facet*0.7+vCol2*ray*(1.0-smoothstep(0.3,1.0,r));
    } else {
      // 냉풍. 넓이가 다른 두 바람결을 회전시킨다.
      float a0 = ang-t01*5.0;
      float w = r-0.61-0.18*sin(a0);
      float sweep = smoothstep(-0.55,0.85,cos(a0*2.0+1.3*r));
      rgb = vCol.rgb*sweep*(0.7*aaLine(w,0.02)+0.34*falloff(w*11.0)+0.43*aaLine(w-0.13,0.008));
    }
    rgb *= edge;
  }
  a *= vCol.a; rgb *= vCol.a;
  if (a < 0.002 && dot(rgb, rgb) < 1e-6) discard;
#ifdef ADDITIVE
  gl_FragColor = vec4(rgb, 0.0);
#else
  gl_FragColor = vec4(rgb, a);
#endif
}
`;

/** Mutable decal handle. Set fields, then commit(). Finite `life` → automatically freed after expiry. */
export class Decal {
  x = 0; z = 0; hx = 1; hz = 1; rot = 0; spin = 0;
  type: DecalType = DecalType.Glow; cell = 0; seed = 0;
  color: [number, number, number] = [1, 1, 1]; alpha = 1;
  color2: [number, number, number] = [0, 0, 0]; yOffset = 0;
  p0 = 1; p2 = 0.1; p3 = 1;            // type parameters (see DecalType docs in VFX_GUIDE.md)
  spawn = 0; life = 1e9; fadeIn = 0; fadeOut = 0;
  active = false; gen = 0;
  // own colour arrays (callers may assign shared constant arrays to color / color2: never reset those in place)
  readonly ownColor: [number, number, number] = [1, 1, 1];
  readonly ownColor2: [number, number, number] = [0, 0, 0];
  constructor(readonly pool: DecalPool, readonly slot: number) {}
  /** Size helper: square half-extent */
  size(h: number): this { this.hx = this.hz = h; return this; }
  commit(): void { this.pool.write(this); }
  fadeAway(now: number, t: number): void { this.life = now - this.spawn + t; this.fadeOut = t; this.commit(); this.pool.autoFree(this); }
  release(): void { this.pool.free(this); }
}
class NullDecal extends Decal { override commit(): void {} override release(): void {} override fadeAway(): void {} }

export class DecalPool {
  readonly mesh: THREE.Mesh;
  private data: Float32Array;
  private buf: THREE.InstancedInterleavedBuffer;
  private decals: Decal[] = [];
  private freeList: number[] = [];
  private timed: Decal[] = [];
  private dMin = Infinity; private dMax = -1; private maxUsed = -1;
  used = 0; now = 0;
  readonly nullDecal: Decal;

  constructor(readonly capacity: number, readonly additive: boolean, uniforms: Record<string, THREE.IUniform>) {
    this.data = new Float32Array(capacity * STRIDE);
    const base = new THREE.PlaneGeometry(2, 2, 16, 16);
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', base.getAttribute('position'));
    g.setIndex(base.getIndex());
    this.buf = new THREE.InstancedInterleavedBuffer(this.data, STRIDE, 1).setUsage(THREE.DynamicDrawUsage);
    for (let k = 0; k < 6; k++) g.setAttribute('d' + k, new THREE.InterleavedBufferAttribute(this.buf, 4, k * 4));
    g.instanceCount = 0;
    const mat = new THREE.ShaderMaterial({
      uniforms, vertexShader: VERT, fragmentShader: FRAG, defines: additive ? { ADDITIVE: '' } : {},
      transparent: true, depthWrite: false, depthTest: true, toneMapped: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor,
      blendDst: additive ? THREE.OneFactor : THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = additive ? 12 : 10;
    this.mesh.name = additive ? 'vfx.decals.add' : 'vfx.decals.alpha';
    for (let s = capacity - 1; s >= 0; s--) { this.decals[s] = new Decal(this, s); this.freeList.push(s); }
    this.nullDecal = new NullDecal(this, -1);
  }
  // 같은 17×17 정점 중 일부만 연결한다. 적의 예고 범위가 있는 알파 레이어는 항상 원본을 쓴다.
  setDetail(detail?: 'very-low' | 'low'): void {
    if (!this.additive) return;
    const step = detail === 'very-low' ? 4 : detail === 'low' ? 2 : 1;
    const geo = this.mesh.geometry, index = geo.getIndex()!;
    let i = 0;
    for (let y = 0; y < 16; y += step) for (let x = 0; x < 16; x += step) {
      const a = y * 17 + x, b = a + step * 17;
      index.array.set([a, b, a + step, b, b + step, a + step], i);
      i += 6;
    }
    index.needsUpdate = true;
    geo.setDrawRange(0, i);
  }
  alloc(): Decal | null {
    const s = this.freeList.pop(); if (s === undefined) return null;
    const d = this.decals[s];
    d.active = true; d.gen++; d.x = d.z = 0; d.hx = d.hz = 1; d.rot = 0; d.spin = 0; d.type = DecalType.Glow; d.cell = 0; d.seed = 0;
    d.color = d.ownColor; d.color[0] = d.color[1] = d.color[2] = 1; d.alpha = 1; d.color2 = d.ownColor2; d.color2[0] = d.color2[1] = d.color2[2] = 0; d.yOffset = 0;
    d.p0 = 1; d.p2 = 0.1; d.p3 = 1; d.spawn = this.now; d.life = 1e9; d.fadeIn = 0; d.fadeOut = 0;
    this.used++;
    if (s > this.maxUsed) { this.maxUsed = s; (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = s + 1; }
    return d;
  }
  free(d: Decal): void {
    if (!d.active || d.slot < 0) return;
    d.active = false; this.data[d.slot * STRIDE + 17] = 0; this.mark(d.slot);
    this.freeList.push(d.slot); this.used--;
    if (d.slot === this.maxUsed) {
      while (this.maxUsed >= 0 && !this.decals[this.maxUsed].active) this.maxUsed--;
      (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = this.maxUsed + 1;
    }
    const i = this.timed.indexOf(d); if (i >= 0) { this.timed[i] = this.timed[this.timed.length - 1]; this.timed.pop(); }
  }
  autoFree(d: Decal): void { if (d.slot >= 0 && this.timed.indexOf(d) < 0) this.timed.push(d); }
  private mark(s: number): void { if (s < this.dMin) this.dMin = s; if (s > this.dMax) this.dMax = s; }
  write(d: Decal): void {
    if (d.slot < 0 || !d.active) return;
    const o = d.slot * STRIDE, a = this.data;
    a[o] = d.x; a[o + 1] = d.z; a[o + 2] = d.hx; a[o + 3] = d.hz;
    a[o + 4] = d.rot; a[o + 5] = d.type; a[o + 6] = d.cell; a[o + 7] = d.seed;
    a[o + 8] = d.color[0]; a[o + 9] = d.color[1]; a[o + 10] = d.color[2]; a[o + 11] = d.alpha;
    a[o + 12] = d.p0; a[o + 13] = d.spin; a[o + 14] = d.p2; a[o + 15] = d.p3;
    a[o + 16] = d.spawn; a[o + 17] = d.life; a[o + 18] = d.fadeIn; a[o + 19] = d.fadeOut;
    a[o + 20] = d.color2[0]; a[o + 21] = d.color2[1]; a[o + 22] = d.color2[2]; a[o + 23] = d.yOffset;
    this.mark(d.slot);
    if (d.life < 1e8) this.autoFree(d);
  }
  update(now: number): void {
    this.now = now;
    for (let i = this.timed.length - 1; i >= 0; i--) { const d = this.timed[i]; if (now - d.spawn > d.life) this.free(d); }
  }
  flush(): void {
    if (this.dMax < 0) return;
    // GPU 업로드 전 재갱신 시 기존 삭제 구간과 새 변경 구간을 합친다.
    const pending = this.buf.updateRanges[0];
    const start = this.dMin * STRIDE, end = (this.dMax + 1) * STRIDE;
    if (pending) {
      const first = Math.min(pending.start, start);
      pending.count = Math.max(pending.start + pending.count, end) - first;
      pending.start = first;
    } else this.buf.addUpdateRange(start, end - start);
    this.buf.needsUpdate = true; this.dMin = Infinity; this.dMax = -1;
  }
  clear(): void { for (const d of this.decals) if (d.active) this.free(d); this.timed.length = 0; }
}

export class Decals {
  readonly add: DecalPool;
  readonly alpha: DecalPool;
  private heightFn: ((x: number, z: number) => number) | null = null;
  private hData = new Uint16Array(HM_RES * HM_RES);
  private hTex: THREE.DataTexture;
  private uRect = { value: new THREE.Vector4(0, 0, HM_SIZE, 0) };
  private cx = 1e9; private cz = 1e9;

  constructor(addCap: number, alphaCap: number) {
    this.hTex = new THREE.DataTexture(this.hData, HM_RES, HM_RES, THREE.RedFormat, THREE.HalfFloatType);
    this.hTex.minFilter = this.hTex.magFilter = THREE.LinearFilter; this.hTex.needsUpdate = true;
    const uniforms = { ...VU, tHeight: { value: this.hTex }, uHeightRect: this.uRect };
    this.add = new DecalPool(addCap, true, uniforms);
    this.alpha = new DecalPool(alphaCap, false, uniforms);
  }
  /** Provide the terrain height function; the height texture re-centres on the focus when it moves > 40 m. */
  setHeightSource(fn: ((x: number, z: number) => number) | null): void { this.heightFn = fn; this.cx = 1e9; this.uRect.value.w = fn ? 1 : 0; }
  heightAt(x: number, z: number): number { return this.heightFn ? this.heightFn(x, z) : 0; }
  updateFocus(x: number, z: number): void {
    if (!this.heightFn || Math.hypot(x - this.cx, z - this.cz) < 40) return;
    this.cx = Math.round(x / 8) * 8; this.cz = Math.round(z / 8) * 8;
    const minX = this.cx - HM_SIZE / 2, minZ = this.cz - HM_SIZE / 2, step = HM_SIZE / (HM_RES - 1);
    for (let j = 0; j < HM_RES; j++) for (let i = 0; i < HM_RES; i++)
      this.hData[j * HM_RES + i] = THREE.DataUtils.toHalfFloat(this.heightFn(minX + i * step, minZ + j * step));
    // texel centres: map so that texel i sits at minX + i·step
    const size = step * HM_RES;
    this.uRect.value.set(minX - step * 0.5, minZ - step * 0.5, size, 1);
    this.hTex.needsUpdate = true;
  }
  /** Allocate a decal of `type` (pool chosen by type). Returns an inert decal when the pool is full. */
  alloc(type: DecalType): Decal {
    const pool = decalIsAlpha(type) ? this.alpha : this.add;
    const d = pool.alloc() ?? pool.nullDecal;
    d.type = type; return d;
  }
  update(now: number): void { this.add.update(now); this.alpha.update(now); }
  flush(): void { this.add.flush(); this.alpha.flush(); }
  clear(): void { this.add.clear(); this.alpha.clear(); }
  get used(): number { return this.add.used + this.alpha.used; }
}
