// Generated-world preview: ?scene=world&seed=<s>[&view=game|overview|seal0..4|core][&dev=1]
// Renders generateWorld(seed) with the shared renderer (terrain / props / grass / cloud sea / weather) and a free camera.
import * as THREE from 'three';
import type { Engine } from '../render/engine';
import { Terrain } from '../render/terrain';
import { Assets } from '../render/assets';
import { PropRenderer } from '../render/props';
import { FieldDetails } from '../render/fieldDetails';
import { Grass } from '../render/grass';
import { PLAYER_PACK, PlayerView } from '../render/player';
import { GU } from '../render/globals';
import { CloudSea } from '../render/cloudsea';
import { WeatherFx } from '../render/weather';
import { CameraRig } from '../render/camera';
import { texturesPending } from '../render/materials';
import { generateWorld } from '../world/index';
import { heightAt, type TimeOfDay, type Weather } from '../world/types';
import type { SceneController } from '../main';

export async function createWorldPreview(engine: Engine, params: URLSearchParams): Promise<SceneController> {
  const seed = params.get('seed') || 'preview';
  const t0 = performance.now();
  const world = generateWorld(seed);
  const genMs = performance.now() - t0;
  const env = world.environment;
  if (!params.get('tod')) engine.setTimeOfDay(env.timeOfDay);

  const terrain = new Terrain(world);
  terrain.setLightTerrain(engine.q.lightTerrain);
  engine.scene.add(terrain.group);
  const assets = new Assets();
  await Promise.all(['env_arch', 'env_nature', 'env_landmarks', PLAYER_PACK].map((p) => assets.loadPack(p).catch(() => undefined)));
  const props = new PropRenderer(assets, world.props, { objectModules: /^(SealDevice|CoreEngine|Chest|RingGate)/ });
  engine.scene.add(props.group);
  const details = new FieldDetails(world);
  props.group.add(details.group);
  const cloudSea = new CloudSea(engine.sky);
  engine.scene.add(cloudSea.group);
  const grass = new Grass(world, engine.q.grass);
  engine.scene.add(grass.group);
  const weather = new WeatherFx(engine); weather.syncBase();
  weather.set((params.get('weather') as Weather) || env.weather, 0.9, 0.4, true);
  const player = new PlayerView(assets);
  engine.scene.add(player.root);
  await Promise.all(texturesPending);

  // camera presets
  const rig = new CameraRig(engine.camera);
  rig.maxDistance = 600;
  const start = world.pois.find((p) => p.kind === 'start')!;
  const seals = world.pois.filter((p) => p.kind === 'seal');
  const core = world.pois.find((p) => p.kind === 'core');
  const pos = new THREE.Vector3(start.x, 0, start.z);
  const view = params.get('view') || 'game';
  const setView = (v: string) => {
    let x = start.x, z = start.z;
    if (v.startsWith('seal')) { const s = seals[+v.slice(4)] ?? seals[0]; x = s.x; z = s.z; }
    else if (v === 'core' && core) { x = core.x; z = core.z; }
    if (v === 'overview') {
      // frame the whole land mass: centroid of walkable cells, steep pitch, far distance
      let sx = 0, sz = 0, c = 0; const n = world.cells, h = n / 2;
      for (let i = 0; i < n * n; i += 7) if (world.walk[i] === 1) { sx += (i % n) - h; sz += Math.floor(i / n) - h; c++; }
      x = c ? sx / c : 0; z = c ? sz / c : 0;
      rig.pitch = THREE.MathUtils.degToRad(+(params.get('pitch') ?? 66)); rig.distance = +(params.get('dist') ?? 230);
    } else {
      if (params.get('pitch')) rig.pitch = THREE.MathUtils.degToRad(+params.get('pitch')!);
      if (params.get('dist')) rig.distance = +params.get('dist')!;
    }
    rig.yaw = THREE.MathUtils.degToRad(+(params.get('yaw') ?? 0));
    pos.set(+(params.get('x') ?? x), 0, +(params.get('z') ?? z));
    rig.snap(pos.x, heightAt(world, pos.x, pos.z), pos.z);
  };
  setView(view);

  const keys = new Set<string>();
  const kd = (e: KeyboardEvent) => keys.add(e.code), ku = (e: KeyboardEvent) => keys.delete(e.code);
  const wheel = (e: WheelEvent) => rig.zoom(Math.sign(e.deltaY) * 4);
  addEventListener('keydown', kd); addEventListener('keyup', ku); addEventListener('wheel', wheel, { passive: true });
  const fwd = new THREE.Vector3(), right = new THREE.Vector3();
  let pyaw = Math.PI;

  if (params.get('dev')) {
    const m = world.meta;
    const info = document.createElement('pre');
    info.style.cssText = 'position:fixed;left:8px;top:8px;margin:0;padding:6px 8px;background:#0009;color:#dfe;font:11px/1.35 monospace;pointer-events:none;z-index:9';
    info.textContent = [
      `seed ${seed}  ${m?.dominant}/${m?.secondary} ${m?.outline}  attempt ${m?.attempt}${m?.fallback ? ' FALLBACK' : ''}  gen ${genMs.toFixed(0)} ms`,
      `${env.timeOfDay} ${env.weather}  resonance ${env.resonance}${env.shift ? `  shift→${env.shift.weather ?? ''}${env.shift.timeOfDay ? ' ' + env.shift.timeOfDay : ''}` : ''}`,
      `ecology ${world.ecology?.dominant ?? '-'} + ${(world.ecology?.minor ?? []).join(',')}  calamity ${world.calamity?.type ?? '-'}`,
      `props ${world.props.length}  colliders ${world.colliders.length}  pois ${world.pois.length}  view ${view}`,
    ].join('\n');
    document.body.appendChild(info);
  }

  (window as any).__dev = {
    world, rig, engine, assets, props, player,
    view: setView,
    cam(x: number, z: number, yawDeg = 0, pitchDeg = 42, dist = 26) { pos.set(x, 0, z); rig.yaw = THREE.MathUtils.degToRad(yawDeg); rig.pitch = THREE.MathUtils.degToRad(pitchDeg); rig.distance = dist; rig.snap(x, heightAt(world, x, z), z); },
    tod(t: TimeOfDay) { engine.setTimeOfDay(t); weather.syncBase(); },
    weather(w: Weather) { weather.set(w, 0.9, 0.5); },
    missing() { return [...props.missing]; },
  };

  return {
    update(dt: number) {
      rig.basis(fwd, right);
      const px0 = pos.x, pz0 = pos.z;
      const sp = (keys.has('ShiftLeft') ? 40 : 8) * dt;
      if (keys.has('KeyW')) pos.addScaledVector(fwd, sp); if (keys.has('KeyS')) pos.addScaledVector(fwd, -sp);
      if (keys.has('KeyD')) pos.addScaledVector(right, sp); if (keys.has('KeyA')) pos.addScaledVector(right, -sp);
      if (keys.has('KeyQ')) rig.yaw += dt * 1.2; if (keys.has('KeyE')) rig.yaw -= dt * 1.2;
      const y = heightAt(world, pos.x, pos.z);
      const mvx = pos.x - px0, mvz = pos.z - pz0, moving = Math.hypot(mvx, mvz) > 1e-5;
      if (moving) pyaw = Math.atan2(mvx, mvz);
      player.update(dt, pos.x, y, pos.z, pyaw, moving ? 1 : 0);
      GU.uPlayerPos.value.set(pos.x, y, pos.z);
      rig.update(dt, pos.x, y, pos.z);
      cloudSea.update(engine.camera); weather.update(dt);
      engine.focus.set(pos.x, y, pos.z);
      for (const o of props.objects) {
        o.object.traverse((c) => {
          if (c.name.startsWith('SealRing_') || c.name.startsWith('CoreRing_')) { const k = +c.name.slice(-1); c.rotation.y += dt * (0.5 + k * 0.3) * (k % 2 ? -1 : 1); }
        });
      }
    },
    dispose() { removeEventListener('keydown', kd); removeEventListener('keyup', ku); removeEventListener('wheel', wheel); },
  };
}
