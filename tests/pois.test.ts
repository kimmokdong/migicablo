// Interactable objects (2026-12-11, docs/FX_CONTRACT.md §9.4): a seal starts only on a deliberate interact within
// sealStartRadius (no auto-start by walking onto it); pause / resume keep progress and emit explicit events; poiViews()
// mirrors the internal POI state at every step and never changes the sim.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSim, simHash, type Sim } from '../src/sim/sim';
import { makeArenaWorld } from '../src/world/testWorld';
import type { InputState, PoiView, SimEvent } from '../src/sim/api';
import { OBJECTIVES } from '../src/data/director';
import { ELEMENT_IDS } from '../src/data/elements';
import { PS_CHANNEL, PS_DONE, PS_IDLE, PS_PAUSED } from '../src/sim/pois';

function mk(seed: string): Sim {
  return createSim({ seed, characterId: 'emberPilgrim', difficulty: 0, world: makeArenaWorld(seed), dev: { noSpawn: true, invincible: true } });
}
const input = (interact = false, mx = 0, mz = 0): InputState => ({ moveX: mx, moveZ: mz, dash: false, ultimate: false, interact });
function step(sim: Sim, inp: InputState, n: number, each?: () => void): SimEvent[] {
  const ev: SimEvent[] = [];
  for (let k = 0; k < n; k++) {
    sim.step(inp);
    while (sim.pendingOffer) {
      if (sim.pendingOffer.canSkip) sim.skipOffer();
      else sim.chooseOffer(sim.pendingOffer.cards[0].key);
    }
    ev.push(...sim.drainEvents());
    each?.();
  }
  return ev;
}
/** Puts the player `d` m from the seal's centre, on the side facing the start plaza (open ground). */
function place(sim: Sim, k: number, d: number): void {
  const s = sim.ctx.world.pois[k], p = sim.ctx.player, st = sim.ctx.world.pois.find(q => q.kind === 'start')!;
  const ox = st.x - s.x, oz = st.z - s.z, len = Math.hypot(ox, oz) || 1;
  p.x = s.x + (ox / len) * d; p.z = s.z + (oz / len) * d;
}
const distTo = (sim: Sim, k: number) => Math.hypot(sim.ctx.world.pois[k].x - sim.ctx.player.x, sim.ctx.world.pois[k].z - sim.ctx.player.z);
const sealIdx = (sim: Sim) => sim.ctx.world.pois.findIndex(p => p.kind === 'seal');
const sealEvents = (ev: SimEvent[], id: number) => ev.filter(e => (e.t === 'seal' || e.t === 'poi') && e.poi === id)
  .map(e => e.t === 'seal' ? `seal.${e.stage}` : `poi.${(e as { state: string }).state}`).filter(s => s !== 'seal.progress');

/** The view of POI k must equal the internal runtime state. */
function checkView(sim: Sim, k: number): PoiView {
  const v = sim.poiViews!()[k], s = sim.ctx.pois, st = s.state[k];
  assert.equal(v.id, sim.ctx.world.pois[k].id);
  const want = st === PS_DONE ? 'done' : st === PS_CHANNEL ? 'channel' : st === PS_PAUSED ? 'paused' : 'idle';
  assert.equal(v.state, want);
  const prog = st === PS_DONE ? 1 : Math.min(1, s.progress[k] / OBJECTIVES.sealSeconds);
  assert.ok(Math.abs(v.progress - prog) < 1e-9, `progress ${v.progress} vs ${prog}`);
  assert.ok(Math.abs(v.secondsLeft - (st === PS_DONE ? 0 : OBJECTIVES.sealSeconds - s.progress[k])) < 1e-6);
  assert.equal(v.secondsTotal, OBJECTIVES.sealSeconds);
  assert.equal(v.ringRadius, OBJECTIVES.sealRadius);
  assert.equal(v.interactRadius, OBJECTIVES.sealStartRadius);
  assert.equal(v.autoRadius, 0);
  assert.equal(v.usable, st === PS_IDLE);
  const f = s.fx[k];
  assert.ok(f && f.alive, 'sealField fx alive');
  assert.ok(Math.abs(f.power - v.progress) < 1e-6, `fx power ${f.power} = progress ${v.progress}`);
  assert.equal(f.phase, st === PS_DONE ? 3 : st === PS_CHANNEL ? 1 : st === PS_PAUSED ? 2 : 0);
  return v;
}

test('seal: walking through it never starts it; interact outside the start radius does nothing', () => {
  const sim = mk('poi-a'); const k = sealIdx(sim); const id = sim.ctx.world.pois[k].id;
  step(sim, input(), 5);
  // walk from 12 m straight through the device and out the other side, no interact
  place(sim, k, 12);
  const s = sim.ctx.world.pois[k], p = sim.ctx.player;
  let minD = Infinity;
  const ev: SimEvent[] = [];
  for (let n = 0; n < 60 * 6; n++) {
    const dx = s.x - p.x, dz = s.z - p.z, l = Math.hypot(dx, dz) || 1;
    ev.push(...step(sim, n < 60 * 3 ? input(false, dx / l, dz / l) : input(), 1));
    minD = Math.min(minD, distTo(sim, k));
  }
  place(sim, k, 0.5); ev.push(...step(sim, input(), 60)); minD = Math.min(minD, distTo(sim, k));
  assert.ok(minD <= OBJECTIVES.interactRadius, `reached ${minD.toFixed(2)} m (old touch start was ${OBJECTIVES.interactRadius} m)`);
  assert.equal(sim.ctx.pois.state[k], PS_IDLE);
  assert.deepEqual(sealEvents(ev, id), []);
  assert.equal(checkView(sim, k).state, 'idle');
  // interact at 5 m (inside the 9 m ring, outside the 4 m start radius): nothing
  place(sim, k, OBJECTIVES.sealStartRadius + 1);
  const ev2 = step(sim, input(true), 30);
  assert.ok(distTo(sim, k) > OBJECTIVES.sealStartRadius);
  assert.equal(sim.ctx.pois.state[k], PS_IDLE);
  assert.deepEqual(sealEvents(ev2, id), []);
  assert.equal(sim.ctx.pois.progress[k], 0);
});

test('seal: interact inside the start radius starts it; pause / resume keep progress; view matches to done', () => {
  const sim = mk('poi-b'); const k = sealIdx(sim); const id = sim.ctx.world.pois[k].id;
  step(sim, input(), 5);
  place(sim, k, 3);
  assert.equal(checkView(sim, k).usable, true);
  let ev = step(sim, input(true), 1, () => checkView(sim, k));
  assert.deepEqual(sealEvents(ev, id), ['poi.channel', 'seal.start']);
  assert.equal(sim.ctx.pois.state[k], PS_CHANNEL);
  // pressing interact again while channelling changes nothing
  ev = step(sim, input(true), 60 * 8, () => checkView(sim, k));
  assert.deepEqual(sealEvents(ev, id), []);
  const v = checkView(sim, k);
  assert.ok(Math.abs(v.progress - (8 + 1 / 60) / OBJECTIVES.sealSeconds) < 1e-3, `${v.progress}`);
  assert.equal(v.reason, 'poi.sealActive');
  // leave the ring: paused, progress frozen
  place(sim, k, OBJECTIVES.sealRadius + 3);
  ev = step(sim, input(), 1, () => checkView(sim, k));
  assert.deepEqual(sealEvents(ev, id), ['poi.paused', 'seal.pause']);
  const frozen = sim.ctx.pois.progress[k];
  ev = step(sim, input(), 60 * 5, () => checkView(sim, k));
  assert.deepEqual(sealEvents(ev, id), []);
  assert.equal(sim.ctx.pois.progress[k], frozen, 'paused progress is kept, not reset');
  assert.equal(checkView(sim, k).state, 'paused');
  // come back (no interact needed to resume): resumes from the same progress
  place(sim, k, 5);
  ev = step(sim, input(), 1, () => checkView(sim, k));
  assert.deepEqual(sealEvents(ev, id), ['poi.channel', 'seal.resume']);
  const pr = ev.find(e => e.t === 'seal' && e.stage === 'resume') as { count: number };
  assert.equal(pr.count, Math.round((frozen / OBJECTIVES.sealSeconds) * 100));
  ev = step(sim, input(), 60 * 20, () => checkView(sim, k));
  assert.deepEqual(sealEvents(ev, id), ['poi.done', 'seal.done']);
  const done = checkView(sim, k);
  assert.equal(done.state, 'done'); assert.equal(done.progress, 1); assert.equal(done.usable, false); assert.equal(done.reason, 'poi.sealDone');
  assert.equal(sim.sealsActivated, 1);
  assert.equal(sim.worldLaws.length, 1);
  assert.equal(sim.player.relics.length, 0);
  // the done state is held: walking away / interacting again keeps phase 3, no more events
  place(sim, k, 20); ev = step(sim, input(true), 60, () => checkView(sim, k));
  place(sim, k, 2); ev.push(...step(sim, input(true), 60, () => checkView(sim, k)));
  assert.deepEqual(sealEvents(ev, id), []);
  assert.equal(sim.ctx.pois.fx[k]!.phase, 3);
});

test('poiViews: one view per POI with each kind\'s real interact / auto radius and state', () => {
  const sim = mk('poi-c');
  step(sim, input(), 2);
  const views = sim.poiViews!();
  const pois = sim.ctx.world.pois, O = OBJECTIVES, foot = sim.ctx.pois.foot;
  assert.equal(views.length, pois.length);
  assert.equal(sim.poiViews!(), views, 'same array reused');
  const first = views[0];
  sim.poiViews!(); assert.equal(sim.poiViews!()[0], first, 'same objects reused');
  for (let k = 0; k < pois.length; k++) {
    const v = views[k], kind = pois[k].kind;
    assert.equal(v.kind, kind); assert.equal(v.x, pois[k].x); assert.equal(v.z, pois[k].z);
    if (kind === 'seal') continue;
    if (kind === 'start') { assert.equal(v.interactRadius, 0); assert.equal(v.usable, false); continue; }
    assert.equal(v.interactRadius, foot[k] + O.interactRadius, kind);
    if (kind === 'core') {
      assert.equal(v.state, 'locked'); assert.equal(v.usable, false); assert.equal(v.reason, 'poi.coreLocked');
      assert.equal(v.autoRadius, Math.max(O.coreRadius, foot[k] + O.touchRadius));
    } else {
      assert.equal(v.state, 'idle');
      assert.equal(v.autoRadius, ['chest', 'guardedChest', 'spring', 'tablet', 'resCrystal'].includes(kind) ? foot[k] + O.touchRadius : 0, kind);
      if (kind === 'crucible') {
        // nothing to evolve / fuse with the starting spell → not usable
        assert.equal(v.usable, false); assert.equal(v.reason, 'poi.crucibleEmpty');
      } else assert.equal(v.usable, true, kind);
    }
    if (kind === 'altar') assert.ok(v.element);
  }
  // touching a chest consumes it; the view follows
  const c = pois.findIndex(p => p.kind === 'chest');
  sim.ctx.player.x = pois[c].x; sim.ctx.player.z = pois[c].z;
  const ev = step(sim, input(), 2);
  assert.ok(ev.some(e => e.t === 'poi' && e.poi === pois[c].id && e.state === 'used'));
  assert.equal(sim.poiViews!()[c].state, 'used'); assert.equal(sim.poiViews!()[c].usable, false); assert.equal(sim.poiViews!()[c].reason, 'poi.used');
  // the core opens with the required seals
  sim.ctx.progress.sealsActivated = sim.ctx.progress.sealsRequired - 1;
  const k = sealIdx(sim);
  place(sim, k, 2); step(sim, input(true), 1); step(sim, input(), 60 * 26);
  const core = pois.findIndex(p => p.kind === 'core');
  assert.equal(sim.ctx.progress.coreOpen, true);
  const cv = sim.poiViews!()[core];
  assert.equal(cv.state, 'open'); assert.equal(cv.usable, true); assert.equal(cv.reason, '');
});

test('poiViews never changes the sim: same hash and RNG with and without calling it every step', () => {
  const play = (query: boolean): string => {
    const sim = createSim({ seed: 'poi-det', characterId: 'emberPilgrim', difficulty: 0, world: makeArenaWorld('poi-det') });
    const k = sealIdx(sim);
    for (let n = 0; n < 60 * 40; n++) {
      if (n === 60 * 2) place(sim, k, 3);
      if (n === 60 * 20) place(sim, k, 14);
      if (n === 60 * 25) place(sim, k, 4);
      if (query) sim.poiViews!();
      sim.step(input(n === 60 * 2 + 1, n > 60 * 30 ? Math.sin(n / 50) : 0, n > 60 * 30 ? Math.cos(n / 70) : 0));
      while (sim.pendingOffer) { if (query) sim.poiViews!(); sim.chooseOffer(sim.pendingOffer.cards[0].key); }
      sim.drainEvents();
    }
    const r = sim.ctx.rng;
    return `${simHash(sim)}|${r.poi.next()}|${r.combat.next()}|${r.offers.next()}|${r.spawn.next()}|${sim.ctx.pois.progress[k]}|${sim.ctx.pois.state[k]}`;
  };
  const a = play(true);
  assert.equal(a, play(false));
  assert.ok(!a.endsWith('|0'), 'the seal was actually started in this run');
});

test('crucible: an empty press does not consume it (rate-limited notice); after mastering a valid pair it gives the offer', () => {
  const sim = mk('poi-cru');
  sim.ctx.offers.pool = [...ELEMENT_IDS];   // the run's pool may lack ice: allow every recipe here
  step(sim, input(), 2);
  const pois = sim.ctx.world.pois, k = pois.findIndex(p => p.kind === 'crucible'), id = pois[k].id;
  sim.ctx.player.x = pois[k].x; sim.ctx.player.z = pois[k].z;
  // hold interact for 5 s with nothing to evolve / fuse
  const ev = step(sim, input(true), 60 * 5);
  assert.equal(sim.ctx.pois.state[k], PS_IDLE, 'not consumed');
  assert.ok(!ev.some(e => e.t === 'poi' && e.poi === id), 'no poi event');
  assert.equal(sim.pendingOffer, null);
  const notices = ev.filter(e => e.t === 'announce' && e.key === 'announce.crucibleEmpty').length;
  assert.equal(notices, Math.ceil(5 / OBJECTIVES.crucibleEmptyNoticeEvery), `rate-limited notices (${notices})`);
  let v = sim.poiViews!()[k];
  assert.equal(v.state, 'idle'); assert.equal(v.usable, false); assert.equal(v.reason, 'poi.crucibleEmpty');
  // master a valid fusion pair: the same crucible becomes usable and opens the evolve / fuse offer
  sim.dev.grantSpell('fireball', 5); sim.dev.grantSpell('frostLances', 5);
  v = sim.poiViews!()[k];
  assert.equal(v.usable, true); assert.equal(v.reason, '');
  sim.step(input(true));
  const ev2 = sim.drainEvents();
  assert.ok(ev2.some(e => e.t === 'poi' && e.poi === id && e.state === 'used'));
  assert.equal(sim.pendingOffer?.reason, 'crucible');
  assert.ok(sim.pendingOffer!.cards.some(c => c.kind === 'fuse'));
  assert.equal(sim.poiViews!()[k].state, 'used');
});
