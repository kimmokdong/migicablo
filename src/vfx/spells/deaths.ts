// Element-telling deaths (combat v3): the death burst shows the STATUS the enemy died in, not only the killing element —
// frozen → ice shards, shocked → a snap of light and arcs, burning → ash and embers, poisoned → green dissolve,
// cursed → a dark wisp. The `kill` event carries only the killing element, so the dying enemy is looked up in the
// enemy store (the entry that just entered Dying nearest the event; its status columns still hold the last values).
// Frozen deaths add a bigger shard burst on top (an ice statue breaking). Falls back to the element when no status.
import type { SimEvent, EnemyStore } from '../../sim/api';
import type { ElementId } from '../../data/elements';
import type { VfxSystem } from '../system';
import { kill as elementKill } from './generic';
import { RAMP, SPR, SPRG } from '../core/textures';
import { Emitter, type PSpec } from '../core/particles';

type KillEv = Extract<SimEvent, { t: 'kill' }>;
const STATUE: PSpec = { blend: 'alpha', additive: 0.55, life: [0.6, 1.0], size: [0.3, 0.55], speed: [4, 8], gravity: 14, drag: 1, sprite: SPRG.ice, spin: [3, 9], ramp: RAMP.ice, ramp0: [0.8, 0.95], ramp1: 0.75, intensity: [1.6, 2.2], alpha: 1, fadeOut: 0.75, ground: true, priority: 2 };
const SNAP: PSpec = { life: [0.06, 0.09], size: [2.6, 3.0], sizeEnd: 0.6, sprite: SPR.flare_cross, ramp: RAMP.lightning, ramp0: 1, ramp1: 0.9, intensity: [3, 3.5], fadeIn: 0.01, fadeOut: 0.3, priority: 1 };
const em = new Emitter();
const ev2: KillEv = { t: 'kill', enemyType: 0, x: 0, y: 0, z: 0, element: 'fire', elite: 0, radius: 1 };

/** the store index of the enemy that just died at (x, z), or -1 */
function dyingAt(e: EnemyStore, x: number, z: number): number {
  let best = -1, bd = 1.0;
  for (let i = 0; i < e.count; i++) {
    if (e.state[i] !== 2 || e.stateTime[i] > 0.15) continue;
    const d = Math.abs(e.x[i] - x) + Math.abs(e.z[i] - z);
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}

function onKill(sys: VfxSystem, ev: KillEv): void {
  const e = sys.enemies; let el: ElementId = ev.element; let frozen = false;
  const i = e ? dyingAt(e, ev.x, ev.z) : -1;
  if (e && i >= 0) {
    if (e.frozen[i] > 0.02) { el = 'ice'; frozen = true; }
    else if (e.shock[i] > 0.05) el = 'lightning';
    else if (e.burn[i] > 0.05) el = 'fire';
    else if (e.poison[i] > 0.05) el = 'poison';
    else if (e.curse[i] > 0.05) el = 'dark';
  }
  ev2.enemyType = ev.enemyType; ev2.x = ev.x; ev2.y = ev.y; ev2.z = ev.z; ev2.element = el; ev2.elite = ev.elite; ev2.radius = ev.radius;
  elementKill(sys, ev2);
  const gy = sys.ground(ev.x, ev.z);
  if (frozen) { em.reset().at(ev.x, gy + Math.max(0.6, ev.radius), ev.z); em.groundY = gy; sys.particles.sphere(STATUE, 10 + (ev.elite ? 8 : 0), em, Math.max(0.3, ev.radius * 0.5), 0.5); }
  else if (el === 'lightning' && el !== ev.element) { em.reset().at(ev.x, gy + Math.max(0.6, ev.radius), ev.z); em.groundY = gy; sys.particles.point(SNAP, 1, em); }
}

export function registerDeaths(sys: VfxSystem): void {
  sys.on('kill', '*', onKill);
}
