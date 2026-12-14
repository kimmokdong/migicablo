// Aim reticle for manual casting (casting model v2): a small cursor ring at the aim point, plus the shape of the focused
// slot's spell — point aim: area circle at the (range-clamped) aim point · direction aim: line / beam / cone of the spell's
// reach toward the cursor · no aim: ring of the spell's radius around the player. Drawn on top of the world (no depth
// test) in the player's spell colour — never the hostile red.
import * as THREE from 'three';

const VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
// Additive layers must leave the HDR buffer's alpha alone (premultiplied ONE/ONE, alpha 0).
const FRAG = /* glsl */ `
uniform vec3 uColor; uniform float uAlpha; uniform float uMode; uniform float uTime; uniform float uInner;
varying vec2 vUv;
void main() {
  float a;
  if (uMode < 0.5) {                       // ring: thin bright edge + faint fill, slow rotating dashes
    vec2 p = vUv * 2.0 - 1.0; float r = length(p);
    float edge = smoothstep(0.90, 0.955, r) * (1.0 - smoothstep(0.975, 1.0, r));
    float ang = atan(p.y, p.x) + uTime * 0.6;
    float dash = 0.65 + 0.35 * step(0.0, sin(ang * 12.0));
    float inner = smoothstep(uInner - 0.06, uInner, r) * (1.0 - smoothstep(uInner, uInner + 0.06, r)) * 0.5;
    a = edge * dash + (1.0 - smoothstep(0.0, 1.0, r)) * 0.05 * step(r, 0.95) + inner * step(0.01, uInner);
  } else {                                 // line: soft strip fading toward the far end
    float across = 1.0 - abs(vUv.x * 2.0 - 1.0);
    a = smoothstep(0.0, 0.7, across) * mix(0.55, 0.0, smoothstep(0.55, 1.0, vUv.y)) * (0.75 + 0.25 * sin(vUv.y * 40.0 - uTime * 6.0));
  }
  gl_FragColor = vec4(uColor * a * uAlpha, 0.0);
}
`;

function mat(mode: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(1, 1, 1) }, uAlpha: { value: 1 }, uMode: { value: mode }, uTime: { value: 0 }, uInner: { value: 0 } },
    vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, depthTest: false, toneMapped: false,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, side: THREE.DoubleSide,
  });
}

export interface ReticleState {
  /** aim point (already clamped to the spell's range) and the caster position */
  x: number; y: number; z: number; px: number; py: number; pz: number;
  /** point aim: area radius drawn at the aim point (0 = none) */
  aoe: number;
  /** direction aim: aim line / beam / cone of this length toward the aim point (0 = none) */
  line: number;
  /** direction aim: strip width in metres (thin line ≈ 0.5, beam ≈ 1.2, cone ≈ 3 at the far end) */
  lineWidth?: number;
  /** no aim: ring of this radius around the player (0 = none) */
  around?: number;
  /** 0..1 — 1 right after a button press, fades out */
  focus: number;
  color: THREE.ColorRepresentation;
  visible: boolean;
}

export class AimReticle {
  readonly group = new THREE.Group();
  private cursor: THREE.Mesh; private area: THREE.Mesh; private line: THREE.Mesh; private self: THREE.Mesh; private around: THREE.Mesh;
  private time = 0; private col = new THREE.Color();

  constructor() {
    const quad = new THREE.PlaneGeometry(2, 2); quad.rotateX(-Math.PI / 2);
    this.cursor = new THREE.Mesh(quad, mat(0));
    this.area = new THREE.Mesh(quad, mat(0));
    const strip = new THREE.PlaneGeometry(1, 1); strip.translate(0, 0.5, 0); strip.rotateX(-Math.PI / 2);   // origin at the near end, +v along −Z
    this.line = new THREE.Mesh(strip, mat(1));
    // faint ring at the player's feet, drawn over every effect: with the eyes on the cursor the player must still be findable
    this.self = new THREE.Mesh(quad, mat(0));
    this.around = new THREE.Mesh(quad, mat(0));
    for (const m of [this.cursor, this.area, this.line, this.self, this.around]) { m.frustumCulled = false; m.renderOrder = 60; this.group.add(m); }
    this.group.name = 'aimReticle'; this.group.visible = false;
  }

  update(dt: number, s: ReticleState): void {
    this.time += dt;
    this.group.visible = s.visible; if (!s.visible) return;
    this.col.set(s.color);
    const u = (m: THREE.Mesh) => (m.material as THREE.ShaderMaterial).uniforms;
    // cursor: always there, small, slightly brighter right after a press
    this.cursor.position.set(s.x, s.y + 0.1, s.z); this.cursor.scale.setScalar(0.55 + s.focus * 0.15);
    u(this.cursor).uColor.value.copy(this.col).lerp(WHITE, 0.45); u(this.cursor).uAlpha.value = 0.9; u(this.cursor).uTime.value = this.time; u(this.cursor).uInner.value = 0.35;
    this.self.position.set(s.px, s.py + 0.06, s.pz); this.self.scale.setScalar(0.62);
    u(this.self).uColor.value.set(1.0, 0.86, 0.55); u(this.self).uAlpha.value = 0.55; u(this.self).uTime.value = this.time * 0.5; u(this.self).uInner.value = 0;
    // ring around the player for spells without aim (centred on the player)
    const ar = s.around ?? 0;
    this.around.visible = ar > 0.01;
    if (this.around.visible) {
      this.around.position.set(s.px, s.py + 0.07, s.pz); this.around.scale.setScalar(ar);
      u(this.around).uColor.value.copy(this.col); u(this.around).uAlpha.value = 0.3 + s.focus * 0.6; u(this.around).uTime.value = this.time * 0.7; u(this.around).uInner.value = 0;
    }
    // area ring for point-aimed spells
    this.area.visible = s.aoe > 0.01 && s.focus > 0.02;
    if (this.area.visible) {
      this.area.position.set(s.x, s.y + 0.08, s.z); this.area.scale.setScalar(s.aoe);
      u(this.area).uColor.value.copy(this.col); u(this.area).uAlpha.value = s.focus; u(this.area).uTime.value = this.time; u(this.area).uInner.value = 0;
    }
    // aim line / beam for direction-aimed spells
    this.line.visible = s.line > 0.01 && s.focus > 0.02;
    if (this.line.visible) {
      const dx = s.x - s.px, dz = s.z - s.pz;
      this.line.position.set(s.px, s.py + 0.12, s.pz); this.line.rotation.y = Math.atan2(-dx, -dz); this.line.scale.set(s.lineWidth ?? 0.5, 1, s.line);
      u(this.line).uColor.value.copy(this.col); u(this.line).uAlpha.value = 0.5 * s.focus; u(this.line).uTime.value = this.time;
    }
  }
  dispose(): void { this.group.removeFromParent(); }
}
const WHITE = new THREE.Color(1, 1, 1);
