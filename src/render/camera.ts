import * as THREE from 'three';

/** High third-person follow camera (between MMO third person and Diablo-style quarter view). */
export class CameraRig {
  yaw = 0;                 // radians; 0 = camera south of the target looking toward -Z
  pitch = THREE.MathUtils.degToRad(42);
  distance = 23; minDistance = 14; maxDistance = 38;
  readonly target = new THREE.Vector3();
  private smoothed = new THREE.Vector3();
  private lead = new THREE.Vector3();
  private shake = 0; private shakeT = 0;
  private kick = new THREE.Vector3();
  zoomBoost = 0;           // extra distance (large fights / ultimates)
  /** 전시장 자동 시연의 추가 구도. 기본 추적과 사용자의 휠 배율은 보존한다. */
  readonly showcase = { x: 0, z: 0, distance: 0 };
  private zoomSm = 0;

  constructor(readonly camera: THREE.PerspectiveCamera) {}

  snap(x: number, y: number, z: number): void { this.target.set(x, y, z); this.smoothed.copy(this.target); this.lead.set(0, 0, 0); }
  addShake(amount: number): void { this.shake = Math.min(1.2, this.shake + amount); }
  /** directional impulse in world space (e.g. away from an explosion) */
  addKick(x: number, z: number, amount: number): void { this.kick.x += x * amount; this.kick.z += z * amount; }
  zoom(delta: number): void { this.distance = THREE.MathUtils.clamp(this.distance + delta, this.minDistance, this.maxDistance); }

  /** forward/right vectors on the ground plane for camera-relative movement */
  basis(outFwd: THREE.Vector3, outRight: THREE.Vector3): void {
    outFwd.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    outRight.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
  }

  update(dt: number, tx: number, ty: number, tz: number, vx = 0, vz = 0): void {
    this.target.set(tx + this.showcase.x, ty, tz + this.showcase.z);
    const k = 1 - Math.exp(-dt * 9);
    this.smoothed.lerp(this.target, k);
    this.lead.x += (vx * 0.32 - this.lead.x) * (1 - Math.exp(-dt * 2.2));
    this.lead.z += (vz * 0.32 - this.lead.z) * (1 - Math.exp(-dt * 2.2));
    this.zoomSm += (this.zoomBoost + this.showcase.distance - this.zoomSm) * (1 - Math.exp(-dt * 2.5));
    const d = this.distance + this.zoomSm;
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const fx = this.smoothed.x + this.lead.x, fy = this.smoothed.y + 1.2, fz = this.smoothed.z + this.lead.z - 2.0 * Math.cos(this.yaw);
    const cam = this.camera;
    cam.position.set(fx + Math.sin(this.yaw) * cp * d, fy + sp * d, fz + Math.cos(this.yaw) * cp * d);
    cam.lookAt(fx, fy, fz);
    // trauma shake (rotational, decays quadratically) + positional kick
    this.shake = Math.max(0, this.shake - dt * 1.9); this.shakeT += dt * 38;
    const s = this.shake * this.shake;
    if (s > 0.0001) {
      cam.rotation.x += (Math.sin(this.shakeT * 1.13) + Math.sin(this.shakeT * 2.71 + 1.3) * 0.5) * 0.006 * s;
      cam.rotation.y += (Math.sin(this.shakeT * 1.37 + 2.1) + Math.sin(this.shakeT * 3.13) * 0.5) * 0.006 * s;
      cam.rotation.z += Math.sin(this.shakeT * 0.93 + 0.7) * 0.004 * s;
    }
    cam.position.x += this.kick.x; cam.position.z += this.kick.z;
    this.kick.multiplyScalar(Math.exp(-dt * 14));
  }
}
