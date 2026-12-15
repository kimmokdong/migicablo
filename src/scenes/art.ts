// Phase-1 art-proof scene: hand-directed dusk ruins, free camera. ?scene=art
import * as THREE from 'three';
import type { Engine } from '../render/engine';
import { Terrain } from '../render/terrain';
import { Assets } from '../render/assets';
import { PropRenderer } from '../render/props';
import { FieldDetails } from '../render/fieldDetails';
import { Grass } from '../render/grass';
import { EnemyRenderer, ENEMY_PACKS } from '../render/enemies';
import { ENEMY_TYPES } from '../data/enemies';
import type { EnemyStore } from '../sim/api';
import { PLAYER_PACK, PlayerView } from '../render/player';
import { GU } from '../render/globals';
import { CloudSea } from '../render/cloudsea';
import { WeatherFx } from '../render/weather';
import type { Weather } from '../world/types';
import { CameraRig } from '../render/camera';
import { texturesPending } from '../render/materials';
import { makeArtWorld } from '../world/artWorld';
import { heightAt, type TimeOfDay } from '../world/types';
import type { SceneController } from '../main';

export async function createArtScene(engine: Engine, params: URLSearchParams): Promise<SceneController> {
  const world = makeArtWorld();
  const terrain = new Terrain(world);
  terrain.setLightTerrain(engine.q.lightTerrain);
  engine.scene.add(terrain.group);
  const assets = new Assets();
  await Promise.all(['env_arch', 'env_nature', 'env_landmarks', ...ENEMY_PACKS, PLAYER_PACK].map((p) => assets.loadPack(p)));
  const props = new PropRenderer(assets, world.props, { objectModules: /^(SealDevice|CoreEngine|Chest|RingGate)/ });
  engine.scene.add(props.group);
  const details = new FieldDetails(world);
  props.group.add(details.group);
  const cloudSea = new CloudSea(engine.sky);
  engine.scene.add(cloudSea.group);
  const grass = new Grass(world, engine.q.grass);
  engine.scene.add(grass.group);
  // --- demo enemies (static fake store until the sim drives this scene) ---
  const typeIds: string[] = ENEMY_TYPES.map((e) => e.id);
  const enemyR = new EnemyRenderer(assets, ENEMY_TYPES.map((e) => ({ model: e.id, radius: e.radius })));
  engine.scene.add(enemyR.group);
  const N = params.get('enemies') ? +params.get('enemies')! : 46;
  const F = () => new Float32Array(N);
  const store: EnemyStore = { count: N, capacity: N, id: new Uint32Array(N), type: new Uint16Array(N), mutation: new Uint32Array(N), state: new Uint8Array(N).fill(1), stateTime: F(),
    x: F(), y: F(), z: F(), vx: F(), vz: F(), yaw: F(), radius: F(), scale: F().fill(1), hp: F(), maxHp: F(), shield: F(), anim: F(), attack: F(), hitFlash: F(),
    burn: F(), wet: F(), chill: F(), frozen: F(), shock: F(), poison: F(), curse: F(), airborne: F(), elite: new Uint8Array(N), deathElement: new Uint8Array(N) };
  {
    const crowd = (params.get('crowd') ?? 'shardling,shardling,shardling,dartling,shardling,geode,ringOrb,hexwisp,wisp,splitter,bulwark,blinker,bloomwisp,devourer,prismCore,broodrift').split(',');
    const hero = params.get('hero') ?? 'sentinel';
    let seedv = 7; const rnd = () => { seedv = (Math.imul(seedv, 1103515245) + 12345) & 0x7fffffff; return seedv / 0x7fffffff; };
    for (let i = 0; i < N; i++) {
      let id = crowd[i % crowd.length]; let x: number, z: number;
      if (i === 0) { id = hero; x = -9; z = -9; } else { const a = rnd() * Math.PI * 2, r = 5 + rnd() * 15; x = Math.sin(a) * r; z = Math.cos(a) * r * 0.8; }
      const def = ENEMY_TYPES[Math.max(0, typeIds.indexOf(id))];
      store.id[i] = i + 1; store.type[i] = def.index; store.x[i] = x; store.z[i] = z; store.y[i] = heightAt(world, x, z) + def.hoverHeight;
      store.radius[i] = def.radius;
      store.yaw[i] = Math.atan2(0 - x, 8 - z); store.vx[i] = Math.sin(store.yaw[i]) * 2; store.vz[i] = Math.cos(store.yaw[i]) * 2; store.anim[i] = rnd() * 5;
    }
  }
  const weather = new WeatherFx(engine); weather.syncBase();
  weather.set((params.get('weather') as Weather) || 'clear', 0.9, 0.4, true);
  const player = new PlayerView(assets);
  engine.scene.add(player.root);
  let pyaw = Math.PI, pspeed = 0;
  await Promise.all(texturesPending);

  const rig = new CameraRig(engine.camera);
  const start = world.pois.find((p) => p.kind === 'start')!;
  const pos = new THREE.Vector3(+(params.get('x') ?? start.x), 0, +(params.get('z') ?? start.z));
  rig.yaw = THREE.MathUtils.degToRad(+(params.get('yaw') ?? 0));
  if (params.get('pitch')) rig.pitch = THREE.MathUtils.degToRad(+params.get('pitch')!);
  if (params.get('dist')) rig.distance = +params.get('dist')!;
  rig.maxDistance = 400;
  rig.snap(pos.x, heightAt(world, pos.x, pos.z), pos.z);

  const keys = new Set<string>();
  const kd = (e: KeyboardEvent) => keys.add(e.code), ku = (e: KeyboardEvent) => keys.delete(e.code);
  const wheel = (e: WheelEvent) => rig.zoom(Math.sign(e.deltaY) * 2);
  addEventListener('keydown', kd); addEventListener('keyup', ku); addEventListener('wheel', wheel, { passive: true });
  const fwd = new THREE.Vector3(), right = new THREE.Vector3();

  (window as any).__dev = {
    world, rig, engine, assets, props, store, enemyR, player,
    anim(name: string) { player.play(name as any); },
    cam(x: number, z: number, yawDeg = 0, pitchDeg = 42, dist = 26) { pos.set(x, 0, z); rig.yaw = THREE.MathUtils.degToRad(yawDeg); rig.pitch = THREE.MathUtils.degToRad(pitchDeg); rig.distance = dist; rig.snap(x, heightAt(world, x, z), z); },
    tod(t: TimeOfDay) { engine.setTimeOfDay(t); weather.syncBase(); },
    weather(w: Weather) { weather.set(w, 0.9, 0.5); },
    missing() { return [...props.missing]; },
  };

  return {
    update(dt: number) {
      rig.basis(fwd, right);
      const px0 = pos.x, pz0 = pos.z;
      const sp = (keys.has('ShiftLeft') ? 30 : 6.5) * dt;
      if (keys.has('KeyW')) pos.addScaledVector(fwd, sp); if (keys.has('KeyS')) pos.addScaledVector(fwd, -sp);
      if (keys.has('KeyD')) pos.addScaledVector(right, sp); if (keys.has('KeyA')) pos.addScaledVector(right, -sp);
      if (keys.has('KeyQ')) rig.yaw += dt * 1.2; if (keys.has('KeyE')) rig.yaw -= dt * 1.2;
      const y = heightAt(world, pos.x, pos.z);
      const mvx = pos.x - px0, mvz = pos.z - pz0; const moving = Math.hypot(mvx, mvz) > 1e-5;
      if (moving) pyaw = Math.atan2(mvx, mvz);
      pspeed = moving ? 1 : 0;
      player.update(dt, pos.x, y, pos.z, pyaw, pspeed);
      GU.uPlayerPos.value.set(pos.x, y, pos.z);
      rig.update(dt, pos.x, y, pos.z);
      cloudSea.update(engine.camera); weather.update(dt);
      engine.focus.set(pos.x, y, pos.z);
      for (let i = 0; i < store.count; i++) store.anim[i] += dt;
      enemyR.sync(store);
      for (const o of props.objects) {
        o.object.traverse((c) => {
          if (c.name.startsWith('SealRing_') || c.name.startsWith('CoreRing_')) { const k = +c.name.slice(-1); c.rotation.y += dt * (0.5 + k * 0.3) * (k % 2 ? -1 : 1); }
        });
      }
    },
    dispose() { removeEventListener('keydown', kd); removeEventListener('keyup', ku); removeEventListener('wheel', wheel); },
  };
}
