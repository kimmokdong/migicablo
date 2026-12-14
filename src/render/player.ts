import * as THREE from 'three';
import { SkinView } from './skins';
import type { Outfit } from '../data/skins';
import type { Assets } from './assets';
import { namedMaterial, prepGeometry } from './materials';
import { GU } from './globals';

// 기본 외형은 모든 부위를 함께 착용한다. 분리된 메시를 그대로 두어 이후 스킨 제작에 활용한다.
export const PLAYER_PACK = 'char_pilgrim';

interface Chain { bones: THREE.Bone[]; rest: THREE.Quaternion[]; ox: number; oz: number; vx: number; vz: number; gain: number; phase: number; }
type Clip = 'Idle' | 'Move' | 'Cast' | 'CastBig' | 'Dash' | 'Hit' | 'Death' | 'Victory';

/** Skinned hero: authored body clips (AnimationMixer) + procedural spring chains for robe tails and cape. */
export class PlayerView {
  readonly root = new THREE.Group();
  private skin?:SkinView;
  dress(outfit:Outfit){ this.skin?.apply(outfit); }
  private model: THREE.Object3D | null = null;
  private mixer: THREE.AnimationMixer | null = null;
  private actions = new Map<string, THREE.AnimationAction>();
  private chains: Chain[] = [];
  private sockets = new Map<string, THREE.Object3D>();
  private moveW = 0; private yaw = 0; private hoverT = 0;
  private lastX = 0; private lastZ = 0; private first = true;
  private oneShot: THREE.AnimationAction | null = null;
  private dead = false;
  private tmpQ = new THREE.Quaternion(); private tmpQ2 = new THREE.Quaternion(); private tmpQ3 = new THREE.Quaternion(); private tmpV = new THREE.Vector3(); private axis = new THREE.Vector3();
  readonly staffTip = new THREE.Vector3(); readonly corePos = new THREE.Vector3();
  /** soft staff glow: grounds the hero on the floor and keeps the silhouette readable in shadow */
  readonly light = new THREE.PointLight(0xc4ccff, 7, 11, 1.7);

  constructor(assets: Assets) {
    const gltf = assets.gltf.get(PLAYER_PACK);
    if (!gltf) { console.warn('[player] 기본 캐릭터 모델을 불러오지 못했습니다.', PLAYER_PACK); return; }
    const model = (this.model = gltf.scene);
    model.traverse((o) => {
      const mesh = o as THREE.SkinnedMesh;
      if (mesh.isMesh) {
        prepGeometry(mesh.geometry);
        const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
        mesh.material = namedMaterial(mat?.name || 'M_ClothBlue', 'moving');
        mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false;
      }
      if (o.name.startsWith('SOCKET_')) this.sockets.set(o.name, o);
    });
    this.skin=new SkinView(model);
    this.root.add(model);
    this.light.position.set(0.3, 2.3, 0.35); this.root.add(this.light);
    this.mixer = new THREE.AnimationMixer(model);
    for (const clip of gltf.animations) {
      const a = this.mixer.clipAction(clip);
      const loop = clip.name === 'Idle' || clip.name === 'Move';
      a.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1); a.clampWhenFinished = !loop;
      this.actions.set(clip.name, a);
    }
    this.actions.get('Idle')?.play(); const mv = this.actions.get('Move'); if (mv) { mv.play(); mv.setEffectiveWeight(0); }
    this.mixer.addEventListener('finished', (e: any) => { if (e.action === this.oneShot && !this.dead) { e.action.fadeOut(0.18); this.oneShot = null; } });
    const bone = (n: string) => model.getObjectByName(n) as THREE.Bone | undefined;
    const mkChain = (prefix: string, count: number, gain: number, phase: number) => {
      const bones: THREE.Bone[] = [];
      for (let i = 1; i <= count; i++) { const b = bone(`${prefix}_${i}`); if (b) bones.push(b); }
      if (bones.length) this.chains.push({ bones, rest: bones.map((b) => b.quaternion.clone()), ox: 0, oz: 0, vx: 0, vz: 0, gain, phase });
    };
    mkChain('robe_front', 3, 0.85, 0.0); mkChain('robe_back', 3, 1.0, 1.7); mkChain('robe_left', 3, 0.9, 3.1); mkChain('robe_right', 3, 0.9, 4.4); mkChain('cape', 4, 1.25, 2.3);
  }

  play(name: Clip, fade = 0.08): void {
    const a = this.actions.get(name); if (!a || this.dead) return;
    if (this.oneShot && this.oneShot !== a) this.oneShot.fadeOut(fade);
    a.reset().setEffectiveWeight(1).fadeIn(fade).play();
    this.oneShot = a;
    if (name === 'Death') this.dead = true;
  }
  revive(): void { this.dead = false; this.oneShot?.stop(); this.oneShot = null; }

  /** @param speed01 0 idle … 1 full run */
  update(dt: number, x: number, y: number, z: number, yaw: number, speed01: number): void {
    if (!this.model || !this.mixer) return;
    if (this.first) { this.lastX = x; this.lastZ = z; this.yaw = yaw; this.first = false; }
    // smooth facing
    let d = yaw - this.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); this.yaw += d * (1 - Math.exp(-dt * 14));
    this.hoverT += dt;
    const hover = this.dead ? 0 : 0.14 + Math.sin(this.hoverT * 2.1) * 0.035;
    this.root.position.set(x, y + hover, z); this.root.rotation.y = this.yaw;
    this.moveW += (Math.min(1, speed01) - this.moveW) * (1 - Math.exp(-dt * 9));
    this.actions.get('Move')?.setEffectiveWeight(this.moveW); this.actions.get('Idle')?.setEffectiveWeight(1 - this.moveW);
    this.mixer.update(dt);
    this.skin?.update(dt);
    // ---- spring chains: tails lag behind motion and flutter in the wind ---------------------------------
    const vx = (x - this.lastX) / Math.max(dt, 1e-4), vz = (z - this.lastZ) / Math.max(dt, 1e-4); this.lastX = x; this.lastZ = z;
    const wind = GU.uWind.value; const t = GU.uTime.value;
    this.root.updateMatrixWorld(true);
    for (const c of this.chains) {
      const gust = Math.sin(t * 2.3 + c.phase) * 0.5 + Math.sin(t * 5.1 + c.phase * 2.0) * 0.25;
      const tx = -vx * 0.055 + wind.x * (0.10 + 0.12 * wind.y) * (1 + gust), tz = -vz * 0.055 + wind.z * (0.10 + 0.12 * wind.y) * (1 + gust);
      const k = 46, damp = 7.5;
      c.vx += ((tx - c.ox) * k - c.vx * damp) * dt; c.vz += ((tz - c.oz) * k - c.vz * damp) * dt; c.ox += c.vx * dt; c.oz += c.vz * dt;
      const mag = Math.hypot(c.ox, c.oz);
      const ang = Math.min(1.15, mag * 1.9 * c.gain);
      if (mag > 1e-5) this.axis.set(-c.oz / mag, 0, c.ox / mag); else this.axis.set(1, 0, 0);   // cross(down, dir)
      const parent = c.bones[0].parent!;
      parent.getWorldQuaternion(this.tmpQ);                               // running parent world rotation
      for (let j = 0; j < c.bones.length; j++) {
        const b = c.bones[j];
        const a = (ang * (0.45 + 0.55 * (j / Math.max(1, c.bones.length - 1)))) / Math.max(1, c.bones.length * 0.6);
        this.tmpQ2.setFromAxisAngle(this.axis, a);                         // world-space tilt
        // local = parentWorld⁻¹ · tilt · parentWorld · rest
        this.tmpQ3.copy(this.tmpQ).invert().multiply(this.tmpQ2).multiply(this.tmpQ).multiply(c.rest[j]);
        b.quaternion.copy(this.tmpQ3);
        this.tmpQ.multiply(b.quaternion);                                  // becomes this bone's world rotation for the next link
      }
    }
    this.model.updateMatrixWorld(true);
    const tip = this.sockets.get('SOCKET_staff_tip'); if (tip) tip.getWorldPosition(this.staffTip); else this.staffTip.set(x, y + 2, z);
    const core = this.sockets.get('SOCKET_core'); if (core) core.getWorldPosition(this.corePos); else this.corePos.set(x, y + 1.2, z);
  }
}
