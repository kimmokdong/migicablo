import * as T from 'three';
import type { SceneController } from '../main';
import type { Engine } from '../render/engine';
import { Assets } from '../render/assets';
import { CameraRig } from '../render/camera';
import { createPlayerImpact } from '../render/playerImpact';
import { trailProgress } from '../core/hitFeedback';
import { GU } from '../render/globals';
import { texturesPending } from '../render/materials';
import { PLAYER_PACK, PlayerView } from '../render/player';
import { WorldView, WORLD_PACKS } from '../render/worldView';
import { makeArtWorld } from '../world/artWorld';
import { heightAt } from '../world/types';
import { loadUiFonts } from '../ui/fonts';
import { feedbackRecipes } from '../audio/sfx/feedback';
import { renderRecipe } from '../audio/synth/render';
import { hitControls, type Effect } from './hitControls';

// 피격 전후를 같은 조건에서 비교한다. 전투 시뮬레이션과 플레이어 저장 데이터는 변경하지 않는다.
export async function createHitLab(engine: Engine): Promise<SceneController> {
  const ui = hitControls();
  engine.resize();
  const assets = new Assets();
  const sounds = new Map<string, AudioBuffer>();
  const soundLoad = feedbackRecipes().filter(r => ['player.hurt', 'hit.shield', 'player.heartbeat'].includes(r.id))
    .map(async r => sounds.set(r.id, (await renderRecipe({ ...r, variants: 1 }))[0]));
  const [, packs] = await Promise.all([loadUiFonts(), Promise.all([...WORLD_PACKS, PLAYER_PACK].map(id => assets.loadPack(id))),
    Promise.allSettled(soundLoad)]);
  if (!packs.at(-1)) throw new Error('캐릭터 모델을 불러오지 못했습니다.');
  const world = makeArtWorld();
  const view = new WorldView(engine, world, assets);
  engine.setTimeOfDay('dusk');
  const rig = new CameraRig(engine.camera);
  const player = new PlayerView(assets);
  engine.scene.add(player.root);
  const start = world.pois.find(p => p.kind === 'start')!;
  const y = heightAt(world, start.x, start.z);
  const origin = new T.Vector3(start.x, y, start.z);
  GU.uPlayerPos.value.copy(origin);
  engine.focus.copy(origin);

  const impactFx = createPlayerImpact(player, engine.scene);

  // 공격 방향이 보이도록 적색 투사체가 같은 속도로 접근한다.
  const bolt = new T.Group();
  const core = new T.Mesh(new T.OctahedronGeometry(1), new T.MeshBasicMaterial({ color: new T.Color(5, 1.5, .35) }));
  core.scale.set(.42, .115, .115);
  const tail = new T.Mesh(new T.ConeGeometry(.105, 1.45, 8).rotateZ(Math.PI / 2),
    new T.MeshBasicMaterial({ color: 0xff7430, transparent: true, opacity: .8 }));
  tail.position.x = -.75;
  const light = new T.PointLight(0xff5719, 0, 3);
  bolt.add(core, tail);
  engine.scene.add(bolt, light);
  await Promise.all(texturesPending);
  player.update(0, origin.x, y, origin.z, .35, 0);
  rig.snap(origin.x, y, origin.z + 2);
  rig.update(0, origin.x, y, origin.z + 2);
  await engine.prepareScene();

  let audio: AudioContext | undefined;
  const voices = new Set<AudioBufferSourceNode>();
  function sound(id: string, volume: number, rate = 1) {
    const buffer = sounds.get(id);
    if (!audio || !buffer || audio.state !== 'running') {
      ui.status.textContent = '소리를 재생하려면 한 번 맞기를 눌러 주세요';
      return;
    }
    const voice = audio.createBufferSource(), gain = audio.createGain();
    voice.buffer = buffer;
    voice.playbackRate.value = rate;
    gain.gain.value = volume;
    voice.connect(gain).connect(audio.destination);
    voices.add(voice);
    voice.onended = () => voices.delete(voice);
    voice.start();
  }

  let shot = ui.shot(), elapsed = 10, stop = 0, motion = 0, hasHit = false;
  let dx = 1, dz = 0, force = 1, blocked = false;
  const on = (key: Effect) => shot.enabled.has(key);
  const hurt = engine.grade.u('uHurt');
  const reset = (solo?: Effect) => {
    for (const voice of voices) voice.stop();
    voices.clear();
    shot = ui.shot(solo);
    blocked = shot.shield && on('shield');
    force = shot.shield ? .85 : shot.damage === 7 ? .62 : shot.damage === 18 ? 1 : 1.35;
    dx = [1, -1, 0, 0][shot.direction];
    dz = [0, 0, 1, -1][shot.direction];
    elapsed = -.34; hasHit = false; stop = 0; motion = 0;
    impactFx.start(dx, dz, force, blocked);
    player.revive();
    ui.status.textContent = shot.name;
    ui.shield.style.width = shot.shield ? '32%' : '0';
    ui.hp.style.width = ui.trail.style.width = '100%';
    ui.value.textContent = shot.shield ? '100 / 100　+32' : '100 / 100';
    hurt.value = 0;
    bolt.rotation.y = Math.atan2(-dz, dx);
  };
  ui.play = solo => {
    if (window.AudioContext) {
      audio ??= new AudioContext();
      if (audio.state === 'suspended') void audio.resume();
    }
    reset(solo);
  };

  function impact() {
    hasHit = true;
    if (on('pose')) player.play('Hit', .04);
    if (on('stop')) stop = .07 * force;
    if (on('camera')) {
      rig.addShake(shot.baseline ? .3 : .67 * force);
      if (!shot.baseline) rig.addKick(dx, dz, (ui.wide ? .48 : .24) * force);
    }
    if (on('sound')) sound(blocked ? 'hit.shield' : 'player.hurt', .4 * force, shot.baseline || blocked ? 1 : 1.17 - .25 * force);
    if (on('bass')) sound('player.heartbeat', .52 * force, .84);
    ui.hp.style.width = (100 - shot.damage) + '%';
    ui.shield.style.width = '0';
    ui.value.textContent = (100 - shot.damage) + ' / 100';
  }

  ui.root.inert = false;
  ui.status.textContent = 'A와 B를 번갈아 눌러 비교하세요';
  return {
    update(dtReal) {
      if (document.hidden) return;
      const dt = dtReal * (ui.slow ? .25 : 1);
      if (ui.loop && elapsed >= 1.38) reset();
      const paused = Math.min(stop, dt);
      stop -= paused;
      const step = dt - paused;
      elapsed += step;
      motion += step;
      if (!hasHit && elapsed >= 0 && elapsed < 1) impact();
      const t = elapsed, active = t >= 0 && t < 1;
      const x = origin.x + (shot.moving ? 1.7 * Math.sin((motion - .34) * 2) : 0);
      const yaw = shot.moving ? Math.PI / 2 * Math.sign(Math.cos((motion - .34) * 2)) : .35;
      const close = !ui.wide;
      rig.distance = close ? 8.6 : 23;
      rig.pitch = T.MathUtils.degToRad(close ? 27 : 42);
      const center = origin.z + (close ? 2.15 : 0);
      if (rig.target.z !== center) rig.snap(origin.x, y, center);
      rig.update(dt, origin.x, y, center);
      view.update(step);
      player.update(step, x, y, origin.z, yaw, shot.moving ? 1 : 0);
      GU.uPlayerPos.value.set(x, y, origin.z);
      impactFx.sample(t, x, y, origin.z, 1, on('flash'), on('recoil'), on('shards'), on('blink'));
      const fade = (duration: number) => active ? Math.max(0, 1 - t / duration) : 0;
      bolt.visible = t < 0;
      light.intensity = t < 0 ? 5 : 0;
      if (bolt.visible) {
        const distance = -t * (close ? 15 : 34);
        bolt.position.set(origin.x - dx * distance, y + 1.17, origin.z - dz * distance);
        light.position.copy(bolt.position);
        bolt.scale.setScalar(close ? 1 : 1.55);
      }
      const edge = on('edge') && !blocked;
      hurt.value = edge ? shot.baseline ? .6 * fade(.6 / 3.8) : .65 * fade(.34) * force : 0;
      ui.edge.style.opacity = String(edge ? fade(.38) ** 1.6 : 0);
      ui.bar.style.filter = 'brightness(' + (1 + 1.2 * fade(.26) ** 2) + ')';
      const loss = on('trail') ? trailProgress(t) : 1;
      if (hasHit) ui.trail.style.width = (100 - shot.damage * loss) + '%';
    },
    dispose() {
      ui.dispose();
      void audio?.close();
      view.dispose();
      engine.scene.remove(player.root, bolt, light);
      impactFx.dispose();
      for (const mesh of [core, tail]) { mesh.geometry.dispose(); mesh.material.dispose(); }
    },
  };
}
