import * as T from 'three';
import type { PlayerView } from './player';

// 실험실과 전투에서 같은 시간 곡선과 3D 파편을 사용한다. 이동 좌표와 충돌 판정에는 관여하지 않는다.
export function createPlayerImpact(player: PlayerView, scene: T.Scene) {
  const original = new Map<T.Mesh, T.Material>();
  const tint = new T.Uniform(new T.Color()), white = new T.Uniform(0), rim = new T.Uniform(0);
  const materials = new Map<T.Material, T.Material>();
  // 월드와 공유하는 원본 재질은 그대로 두고, 복장 교체 전후로 복사본만 교체한다.
  function release() {
    original.forEach((m, mesh) => { mesh.material = m; });
    original.clear();
    materials.forEach(m => m.dispose());
    materials.clear();
  }
  function bind() {
    player.root.traverse(o => {
      if (!(o instanceof T.Mesh) || Array.isArray(o.material)) return;
      const source: T.Material = o.material;
      if (!materials.has(source)) {
        const m = source.clone();
        m.customProgramCacheKey = () => source.customProgramCacheKey() + '|playerImpact';
        m.onBeforeCompile = (shader, renderer) => {
          source.onBeforeCompile(shader, renderer);
          Object.assign(shader.uniforms, { hlTint: tint, hlWhite: white, hlRim: rim });
          shader.fragmentShader = 'uniform vec3 hlTint; uniform float hlWhite, hlRim;\n' +
            shader.fragmentShader.replace('#include <opaque_fragment>', `
              float edgeLight = pow(max(0.0, 1.0 - abs(dot(normalize(vViewPosition), normal))), 2.0);
              outgoingLight += hlTint * (hlWhite + hlRim * edgeLight);
              #include <opaque_fragment>`);
        };
        materials.set(source, m);
      }
      original.set(o, source);
      o.material = materials.get(source)!;
    });
  }
  bind();
  // 월드 축 반동을 캐릭터가 바라보는 방향과 독립적으로 적용한다.
  player.root.rotation.order = 'ZXY';
  const shardGeo = new T.OctahedronGeometry(1);
  const shardMat = new T.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: T.AdditiveBlending });
  const shards = new T.InstancedMesh(shardGeo, shardMat, 32);
  shards.frustumCulled = false;
  const shard = new T.Object3D();
  const wave = new T.Mesh(new T.TorusGeometry(1, .024, 6, 72),
    new T.MeshBasicMaterial({ color: new T.Color(.2, 2.5, 5), transparent: true, depthWrite: false }));
  wave.rotation.x = Math.PI * .5;
  const bubble = new T.Mesh(new T.IcosahedronGeometry(1.4, 1),
    new T.MeshBasicMaterial({ color: 0x71eaff, wireframe: true, transparent: true, depthWrite: false }));
  scene.add(shards, wave, bubble);
  let dx = 0, dz = 0, force = 1, blocked = false;
  let age = Infinity;

  function start(x: number, z: number, strength: number, shield: boolean) {
    const length = Math.hypot(x, z);
    dx = length > .001 ? x / length : 0;
    dz = length > .001 ? z / length : 0;
    force = strength;
    blocked = shield;
    age = 0;
    return { dx, dz };
  }
  function fragments(t: number, x: number, y: number, z: number, scale: number) {
    const u = t / .46;
    if (blocked) shardMat.color.setRGB(.32, 2.6, 5);
    else shardMat.color.setRGB(6, .29, .13);
    shardMat.opacity = (1 - u * u) * scale;
    shards.count = Math.round(22 * force);
    for (let i = 0; i < shards.count; i++) {
      const a = i * 2.4, r = (.4 + 1.8 * (i % 7) / 7) * (1 - (1 - u) ** 3) * force + .28;
      const vx = Math.cos(a) + dx * .45, vz = Math.sin(a) + dz * .45;
      const vy = (i % 5 - 1) * .62;
      shard.position.set(x + vx * r, y + 1.2 + vy * r - u * u * 1.65, z + vz * r);
      shard.lookAt(x, y + 1.2, z);
      const size = (.028 + .025 * (i % 3)) * (1 - u);
      shard.scale.set(size, size, size * (3 + i % 4));
      shard.updateMatrix();
      shards.setMatrixAt(i, shard.matrix);
    }
    shards.instanceMatrix.needsUpdate = true;
  }

  function sample(t: number, x: number, y: number, z: number, scale: number,
    flash = true, recoil = true, particles = true, blink = false) {
    const active = t >= 0 && t < .5;
    if (active && recoil) {
      const kick = Math.sin(Math.min(t / .33, 1) * Math.PI) * Math.exp(-t * 7) * force;
      player.root.rotation.z = -dx * kick * .72;
      player.root.rotation.x = dz * kick * .72;
    } else player.root.rotation.x = player.root.rotation.z = 0;
    const fade = (duration: number) => active ? Math.max(0, 1 - t / duration) : 0;
    if (blocked) tint.value.setRGB(.18, 1.25, 2.5);
    else tint.value.setRGB(1, .025, .035);
    if (t < .08 && !blocked) tint.value.setRGB(1, .86, .74);
    white.value = flash ? 3.6 * fade(.19) * force * scale : 0;
    rim.value = blink && active && t < .5 ? 3.7 * (.5 + .5 * Math.cos(t * 12 * Math.PI)) : 0;
    shards.visible = particles && active && t < .46;
    if (shards.visible) fragments(t, x, y, z, scale);
    wave.visible = bubble.visible = blocked && active && t < .44;
    if (wave.visible) {
      wave.position.set(x, y + .26, z);
      wave.scale.setScalar(.68 + 2.1 * (1 - fade(.44) ** 2));
      wave.material.opacity = fade(.44) * scale;
      bubble.position.set(x, y + 1.18, z);
      bubble.material.opacity = .78 * fade(.44) * scale;
    }
  }

  function reset() {
    age = Infinity;
    sample(-1, 0, 0, 0, 1);
  }
  reset();
  return {
    start, sample, reset,
    get reacting() { return age < .14; },
    update(dt: number, x: number, y: number, z: number, scale: number) {
      if (age === Infinity) return;
      sample(age, x, y, z, scale);
      age = age >= .5 ? Infinity : age + dt;
    },
    redress(apply: () => void) {
      release();
      apply();
      bind();
    },
    dispose() {
      reset();
      release();
      scene.remove(shards, wave, bubble);
      for (const mesh of [shards, wave, bubble]) { mesh.geometry.dispose(); mesh.material.dispose(); }
      shards.dispose();
    },
  };
}
