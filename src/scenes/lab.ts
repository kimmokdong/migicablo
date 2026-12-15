// Spell Lab (?scene=lab): author and review VFX without the game sim, over the real dusk terrain.
// URL: ?scene=lab&fx=infernoTornado&level=3[&tier=3&radius=6&t=1.5&roam=1&quality=high&ui=0]
//   t = deterministic seek (seconds) and freeze; omit to run live (loops every scenario period).
// window.__dev: play(kind, opts) · seek(s) · pause(bool) · list() · stats() · stress(tornadoes, fireballs) · cam(...)
import * as THREE from 'three';
import { QUALITY_LEVELS } from '../core/graphics';
import type { Engine } from '../render/engine';
import { Terrain } from '../render/terrain';
import { Assets } from '../render/assets';
import { PropRenderer } from '../render/props';
import { Grass } from '../render/grass';
import { CameraRig } from '../render/camera';
import { texturesPending } from '../render/materials';
import { makeArtWorld } from '../world/artWorld';
import { heightAt } from '../world/types';
import type { FxEntity, SimEvent } from '../sim/api';
import type { ElementId } from '../data/elements';
import { ELEMENT_IDS } from '../data/elements';
import type { SceneController } from '../main';
import { VfxSystem } from '../vfx/system';
import { registerAllVfx } from '../vfx/spells';
import { vfxTexturesPending } from '../vfx/core/textures';

const STEP = 1 / 60;

export interface PlayOpts {
  level?: number; tier?: number; radius?: number; life?: number; roam?: number; count?: number; element?: ElementId;
  x?: number; z?: number; loop?: boolean;
}

type Actor = (t: number, dt: number) => boolean;

class LabWorld {
  ents: FxEntity[] = [];
  events: SimEvent[] = [];
  actors: Actor[] = [];
  t = 0; nextId = 1;
  constructor(readonly h: (x: number, z: number) => number) {}
  ent(kind: string, o: Partial<FxEntity>): FxEntity {
    const e: FxEntity = {
      id: this.nextId++, kind, spellId: kind, elements: ['fire'], level: 1, tier: 0, x: 0, y: 0, z: 0, dx: 0, dz: -1,
      radius: 1, length: 0, age: 0, life: Infinity, power: 1, phase: 0, seed: ((this.nextId * 0.61803) % 1), hostile: false,
      data: new Float32Array(0), ...o,
    };
    this.ents.push(e); return e;
  }
  kill(e: FxEntity): void { const i = this.ents.indexOf(e); if (i >= 0) this.ents.splice(i, 1); }
  reset(): void { this.ents.length = 0; this.events.length = 0; this.actors.length = 0; this.t = 0; this.nextId = 1; }
}

// ---- scenarios ----------------------------------------------------------------------------------------------------
interface Scenario { period: number; defaults: PlayOpts; spawn(w: LabWorld, o: Required<PlayOpts>, P: THREE.Vector3, C: THREE.Vector3): void; }

const TORNADO_R: Record<number, number> = { 1: 3, 2: 4.5, 3: 6 };

function projectile(w: LabWorld, kind: string, from: THREE.Vector3, to: THREE.Vector3, speed: number, o: Partial<FxEntity>, onHit: (e: FxEntity) => void): void {
  const dx = to.x - from.x, dz = to.z - from.z, d = Math.hypot(dx, dz) || 1;
  const e = w.ent(kind, { x: from.x, y: from.y, z: from.z, dx: dx / d, dz: dz / d, ...o });
  let tr = 0; const dur = d / speed;
  w.actors.push((_t, dt) => {
    tr += dt; e.age += dt; const k = Math.min(1, tr / dur);
    e.x = from.x + dx * k; e.z = from.z + dz * k;
    e.y = from.y + (to.y - from.y) * k;
    if (k >= 1) { w.kill(e); onHit(e); return false; }
    return true;
  });
}

const SCENARIOS: Record<string, Scenario> = {
  infernoTornado: {
    period: Infinity, defaults: { level: 3, tier: 3 },
    spawn(w, o, P) {
      // beside the player (like the concept framing) so the full ~10 m column fits the gameplay camera
      const R = o.radius > 0 ? o.radius : TORNADO_R[Math.min(3, Math.max(1, o.level))] ?? 4;
      const cx = P.x + 2.5 + R * 0.3, cz = P.z - 0.5;
      const e = w.ent('infernoTornado', { elements: ['fire', 'wind'], level: o.level, tier: 3, radius: R, x: cx, z: cz, y: w.h(cx, cz), life: o.life });
      w.actors.push((t, dt) => {
        e.age += dt;
        if (o.roam > 0) { const a = e.age * o.roam * 0.25; e.x = cx + Math.sin(a) * 4; e.z = cz + Math.sin(a * 2) * 2; e.y = w.h(e.x, e.z); }
        if (e.age >= e.life) { w.kill(e); return false; }
        return true;
      });
    },
  },
  fireball: {
    period: 1.6, defaults: { level: 1 },
    spawn(w, o, P, C) {
      const n = o.level >= 2 ? 2 : 1, R = o.level >= 5 ? 3 : o.level >= 4 ? 2.6 : 2.5;
      for (let i = 0; i < n; i++) {
        const from = new THREE.Vector3(P.x + (i - (n - 1) / 2) * 0.6, w.h(P.x, P.z) + 1.4, P.z);
        const tx = C.x + (i - (n - 1) / 2) * 4.5, tz = C.z + (i % 2) * 1.5;
        const to = new THREE.Vector3(tx, w.h(tx, tz) + 0.6, tz);
        projectile(w, 'fireball', from, to, 15, { elements: ['fire'], level: o.level, radius: R }, (e) => {
          w.events.push({ t: 'burst', kind: 'fireball', x: e.x, y: e.y, z: e.z, radius: R, elements: ['fire'], power: o.level / 5, dx: e.dx, dz: e.dz });
        });
      }
    },
  },
  chainLightning: {
    period: 1.4, defaults: { level: 3 },
    spawn(w, o, P, C) {
      const chains = o.level >= 2 ? 5 : 3;
      const pts = [P.x + 0.4, w.h(P.x, P.z) + 1.8, P.z - 0.3];
      const ring = [[-4, 1], [-1, -2.5], [3, -1], [5.5, 2.5], [2, 4.5], [-3.5, 5]];
      for (let i = 0; i < chains; i++) { const x = C.x + ring[i][0], z = C.z + ring[i][1]; pts.push(x, w.h(x, z) + 0.9, z); }
      w.events.push({ t: 'chain', kind: 'chainLightning', points: pts, elements: ['lightning'], power: o.level / 5 });
    },
  },
  frostLances: {
    period: 1.5, defaults: { level: 2 },
    spawn(w, o, P) {
      const lv = [{ c: 3, f: 0.3, r: 13 }, { c: 5, f: 0.48, r: 13 }, { c: 5, f: 0.48, r: 14 }, { c: 5, f: 0.48, r: 14 }, { c: 5, f: 0.5, r: 15 }][Math.min(4, o.level - 1)];
      for (let i = 0; i < lv.c; i++) {
        const a = (i / Math.max(1, lv.c - 1) - 0.5) * 2 * lv.f;
        const dx = Math.sin(a), dz = -Math.cos(a);
        const from = new THREE.Vector3(P.x, w.h(P.x, P.z) + 1.2, P.z);
        const to = new THREE.Vector3(P.x + dx * lv.r, 0, P.z + dz * lv.r); to.y = w.h(to.x, to.z) + 1.0;
        projectile(w, 'frostLances', from, to, 22, { elements: ['ice'], level: o.level, radius: 0.42 + o.level * 0.012 }, () => {});
      }
    },
  },
  gravityWell: {
    period: 3.4, defaults: { level: 3 },
    spawn(w, o, P, C) {
      const R = [4.1, 5.3, 5.3, 5.55, 5.8][Math.min(4, o.level - 1)];
      const e = w.ent('gravityWell', { elements: ['gravity'], level: o.level, radius: R, x: P.x, z: P.z, y: w.h(P.x, P.z) + 1.4, phase: 0 });
      const tx = C.x, tz = C.z, fx = P.x, fz = P.z, fy = e.y, ty = w.h(tx, tz) + 1.6;
      w.actors.push((_t, dt) => {
        e.age += dt;
        if (e.age < 0.5) { const k = e.age / 0.5; e.x = fx + (tx - fx) * k; e.z = fz + (tz - fz) * k; e.y = fy + (ty - fy) * k + Math.sin(Math.PI * k) * 2.5; e.phase = 0; }
        else { e.x = tx; e.z = tz; e.y = ty; e.phase = 1; e.power = Math.min(1, (e.age - 0.5) / 0.3); }
        if (e.age >= 2.5) { w.kill(e); return false; }
        return true;
      });
    },
  },
  hit: {
    period: 1.0, defaults: { level: 1 },
    spawn(w, _o, _P, C) {
      ELEMENT_IDS.forEach((el, i) => {
        const x = C.x - 9 + i * 2, z = C.z + 2;
        w.events.push({ t: 'hit', enemy: i, x, y: w.h(x, z) + 1, z, amount: 20, element: el, flags: i % 3 === 0 ? 1 : 0 });
      });
    },
  },
  kill: {
    period: 2.0, defaults: { level: 1 },
    spawn(w, _o, _P, C) {
      ELEMENT_IDS.forEach((el, i) => {
        const x = C.x - 9 + i * 2, z = C.z + 2;
        w.events.push({ t: 'kill', enemyType: 0, x, y: w.h(x, z), z, element: el, elite: 0, radius: 0.6 });
      });
    },
  },
  telegraph: {
    period: 2.2, defaults: { level: 1 },
    spawn(w, _o, _P, C) {
      const mk = (kind: string, x: number, z: number, radius: number, length: number, dx: number, dz: number) => {
        const e = w.ent(kind, { hostile: true, radius, length, x, z, y: w.h(x, z), dx, dz, power: 0, life: 1.6 });
        w.actors.push((_t, dt) => { e.age += dt; e.power = Math.min(1, e.age / 1.5); if (e.age >= e.life) { w.kill(e); return false; } return true; });
      };
      mk('telegraphCircle', C.x - 7, C.z, 3, 0, 0, 1);
      mk('telegraphLine', C.x, C.z - 4, 1.2, 10, 0, 1);
      mk('telegraphCone', C.x + 6, C.z - 3, 7, 0, 0.3, 0.95);
    },
  },
  levelUp: {
    period: 3.0, defaults: { level: 1 },
    spawn(w) { w.events.push({ t: 'levelUp', level: 2 }); },
  },
  xp: {
    period: 0.35, defaults: { level: 1 },
    spawn(w) { w.events.push({ t: 'pickup', kind: 0, value: 1 }); },
  },
};

// ---------------------------------------------------------------------------------------------------------------
export async function createLabScene(engine: Engine, params: URLSearchParams): Promise<SceneController> {
  const world = makeArtWorld();
  const terrain = new Terrain(world);
  terrain.setLightTerrain(engine.q.lightTerrain);
  engine.scene.add(terrain.group);
  const assets = new Assets();
  const props = new PropRenderer(assets, world.props, { objectModules: /^(SealDevice|CoreEngine|Chest|RingGate)/ });
  if (params.get('props') !== '0') {
    await Promise.all(['env_arch', 'env_nature', 'env_landmarks'].map((p) => assets.loadPack(p).catch(() => undefined)));
    engine.scene.add(props.group);
  }
  const grass = new Grass(world, engine.q.grass);
  engine.scene.add(grass.group);
  await Promise.all([...texturesPending, ...vfxTexturesPending]);

  const h = (x: number, z: number) => heightAt(world, x, z);
  const rig = new CameraRig(engine.camera);
  rig.maxDistance = 120;
  const P = new THREE.Vector3(0, 0, 9);               // "player" (camera focus)
  const C = new THREE.Vector3(2.5, 0, 2.5);           // effect centre (~7 m ahead, slightly right of the player)
  P.y = h(P.x, P.z); C.y = h(C.x, C.z);
  rig.snap(P.x, P.y, P.z);
  if (params.get('dist')) rig.distance = +params.get('dist')!;
  if (params.get('pitch')) rig.pitch = THREE.MathUtils.degToRad(+params.get('pitch')!);
  if (params.get('yaw')) rig.yaw = THREE.MathUtils.degToRad(+params.get('yaw')!);

  const vfx = new VfxSystem(engine, { heightAt: h, rig });
  registerAllVfx(vfx);
  // debug: ?hide=ribbons,meshes,decals,particles,lights  (layer isolation for look-dev)
  const hideLayers = (list: string) => { for (const c of vfx.root.children) c.visible = !list.split(',').some((k) => k && c.name.includes(k)); };
  if (params.get('hide')) hideLayers(params.get('hide')!);
  vfx.setFocus(P.x, P.y, P.z);

  // stand-ins: player + a few dummy enemies so impacts have something to land on
  const dummyMat = new THREE.MeshStandardMaterial({ color: 0x2a2236, roughness: 0.6, metalness: 0.1 });
  const playerMat = new THREE.MeshStandardMaterial({ color: 0x8a90b0, roughness: 0.5 });
  const pm = new THREE.Mesh(new THREE.CapsuleGeometry(0.35, 1.1, 4, 12), playerMat); pm.position.set(P.x, P.y + 0.9, P.z); pm.castShadow = true;
  engine.scene.add(pm);
  const dummies = new THREE.Group();
  for (const [dx, dz] of [[-4, 1], [-1, -2.5], [3, -1], [5.5, 2.5], [2, 4.5], [-3.5, 5]]) {
    const m = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1.2, 6), dummyMat); m.position.set(C.x + dx, h(C.x + dx, C.z + dz) + 0.6, C.z + dz); m.castShadow = true; dummies.add(m);
  }
  engine.scene.add(dummies);
  dummies.visible = params.get('dummies') !== '0';

  // ---- lab state ----
  const lw = new LabWorld(h);
  let current = params.get('fx') || 'infernoTornado';
  const baseOpts = (): Required<PlayOpts> => ({
    level: +(params.get('level') ?? NaN) || SCENARIOS[current]?.defaults.level || 1,
    tier: +(params.get('tier') ?? 0), radius: +(params.get('radius') ?? 0), life: +(params.get('life') ?? Infinity) || Infinity,
    roam: +(params.get('roam') ?? 0), count: 1, element: 'fire', x: C.x, z: C.z, loop: params.get('loop') !== '0',
  });
  let opts = baseOpts();
  let nextSpawn = 0;
  let paused = false;
  let extraSpawns: Array<() => void> = [];

  function startScenario(): void {
    vfx.reset(0); lw.reset(); nextSpawn = 0;
    for (const f of extraSpawns) f();
  }
  function step(dt: number): void {
    const sc = SCENARIOS[current];
    if (sc && lw.t >= nextSpawn) {
      sc.spawn(lw, opts, P, C);
      nextSpawn = opts.loop && isFinite(sc.period) ? nextSpawn + sc.period : Infinity;
    }
    for (let i = lw.actors.length - 1; i >= 0; i--) if (!lw.actors[i](lw.t, dt)) lw.actors.splice(i, 1);
    vfx.setFocus(P.x, P.y, P.z);
    vfx.sync(lw.ents, lw.events);
    lw.events.length = 0;
    vfx.update(dt);
    lw.t += dt;
  }
  function seek(sec: number): void {
    startScenario();
    const n = Math.round(sec / STEP);
    for (let i = 0; i < n; i++) step(STEP);
  }
  function play(kind: string, o: PlayOpts = {}): string {
    if (!SCENARIOS[kind]) return `unknown fx '${kind}' — try ${Object.keys(SCENARIOS).join(', ')}`;
    current = kind; extraSpawns = [];
    opts = { ...baseOpts(), level: SCENARIOS[kind].defaults.level ?? 1, ...o } as Required<PlayOpts>;
    if (o.level === undefined && params.get('fx') === kind && params.get('level')) opts.level = +params.get('level')!;
    startScenario(); syncUi();
    return `playing ${kind} level ${opts.level}`;
  }

  // ---- stress: N roaming tornadoes + M fireballs looping in a grid ----
  function stress(nT = 12, nF = 40): string {
    current = '__stress'; extraSpawns = [];
    extraSpawns.push(() => {
      for (let i = 0; i < nT; i++) {
        const gx = C.x + ((i % 4) - 1.5) * 10, gz = C.z - 4 + (Math.floor(i / 4) - 1) * 10;
        const e = lw.ent('infernoTornado', { elements: ['fire', 'wind'], level: 1 + (i % 3), tier: 3, radius: 3 + (i % 3), x: gx, z: gz, y: h(gx, gz), seed: (i * 0.37) % 1 });
        lw.actors.push((_t, dt) => { e.age += dt; const a = e.age * 0.3 + i; e.x = gx + Math.sin(a) * 2; e.z = gz + Math.cos(a * 1.3) * 2; e.y = h(e.x, e.z); return true; });
      }
      let acc = 0;
      lw.actors.push((_t, dt) => {
        acc += dt;
        const period = 1.0, interval = period / nF;
        while (acc >= interval) {
          acc -= interval;
          const k = lw.nextId;
          const fx = P.x + ((k * 7) % 11) - 5, fz = P.z;
          const tx = C.x + ((k * 13) % 30) - 15, tz = C.z - 10 + ((k * 5) % 20);
          projectile(lw, 'fireball', new THREE.Vector3(fx, h(fx, fz) + 1.4, fz), new THREE.Vector3(tx, h(tx, tz) + 0.6, tz), 15,
            { elements: ['fire'], level: 1 + (k % 5), radius: 2.5 }, (e) => lw.events.push({ t: 'burst', kind: 'fireball', x: e.x, y: e.y, z: e.z, radius: 2.5, elements: ['fire'], power: (1 + (k % 5)) / 5 }));
        }
        return true;
      });
    });
    rig.distance = 44;
    startScenario(); syncUi();
    return `stress: ${nT} tornadoes + ${nF} fireballs/s`;
  }

  // ---- DOM UI ----
  const ui = document.createElement('div');
  ui.style.cssText = 'position:fixed;top:10px;left:10px;z-index:10;font:12px/1.5 system-ui,sans-serif;color:#e8e0f0;background:rgba(14,10,22,.72);border:1px solid rgba(214,180,110,.45);padding:8px 10px;border-radius:4px;pointer-events:auto;min-width:220px';
  ui.innerHTML = `<div style="color:#d6b46e;letter-spacing:.08em;margin-bottom:4px">SPELL LAB</div>
    <select id="lab-fx" style="width:100%"></select>
    <div style="margin-top:4px">Level <input id="lab-lv" type="range" min="1" max="5" step="1" style="width:110px;vertical-align:middle"> <span id="lab-lvv"></span></div>
    <div style="margin-top:4px"><button id="lab-replay">Replay</button> <button id="lab-pause">Pause</button>
    <select id="lab-q">${QUALITY_LEVELS.map(q => `<option>${q}</option>`).join('')}</select></div>
    <pre id="lab-stats" style="margin:6px 0 0;font:11px/1.35 ui-monospace,monospace;white-space:pre"></pre>`;
  if (params.get('ui') !== '0') document.body.appendChild(ui);
  const $ = <T extends HTMLElement>(id: string) => ui.querySelector('#' + id) as T;
  const sel = $<HTMLSelectElement>('lab-fx');
  for (const k of [...Object.keys(SCENARIOS), '__stress']) { const op = document.createElement('option'); op.value = op.textContent = k; sel.appendChild(op); }
  const lvIn = $<HTMLInputElement>('lab-lv'), lvOut = $<HTMLSpanElement>('lab-lvv');
  const qSel = $<HTMLSelectElement>('lab-q'); qSel.value = engine.quality;
  function syncUi(): void { sel.value = current; lvIn.value = String(opts.level); lvOut.textContent = String(opts.level); }
  sel.onchange = () => { sel.value === '__stress' ? stress() : play(sel.value, { level: opts.level }); };
  lvIn.oninput = () => play(current === '__stress' ? 'infernoTornado' : current, { level: +lvIn.value });
  $<HTMLButtonElement>('lab-replay').onclick = () => startScenario();
  $<HTMLButtonElement>('lab-pause').onclick = () => { paused = !paused; };
  qSel.onchange = () => { const u = new URL(location.href); u.searchParams.set('quality', qSel.value); location.href = u.toString(); };
  const statsEl = $<HTMLPreElement>('lab-stats');

  // ---- input: orbit (right-drag / Q,E), zoom (wheel) ----
  let drag = false, lx = 0, ly = 0;
  const md = (e: MouseEvent) => { if (e.button === 2 || e.button === 1) { drag = true; lx = e.clientX; ly = e.clientY; } };
  const mu = () => { drag = false; };
  const mm = (e: MouseEvent) => { if (!drag) return; rig.yaw -= (e.clientX - lx) * 0.005; rig.pitch = THREE.MathUtils.clamp(rig.pitch + (e.clientY - ly) * 0.004, 0.15, 1.45); lx = e.clientX; ly = e.clientY; };
  const wheel = (e: WheelEvent) => rig.zoom(Math.sign(e.deltaY) * 2);
  const ctx = (e: Event) => e.preventDefault();
  const keys = new Set<string>();
  const kd = (e: KeyboardEvent) => { keys.add(e.code); if (e.code === 'Space') startScenario(); };
  const ku = (e: KeyboardEvent) => keys.delete(e.code);
  addEventListener('mousedown', md); addEventListener('mouseup', mu); addEventListener('mousemove', mm);
  addEventListener('wheel', wheel, { passive: true }); addEventListener('contextmenu', ctx);
  addEventListener('keydown', kd); addEventListener('keyup', ku);

  // ---- dev API ----
  let frameMs = 16.7;
  (window as any).__dev = {
    vfx, engine, rig, world,
    play, seek(s: number) { seek(s); paused = true; return `t=${s}`; }, pause(v = true) { paused = v; return paused; },
    list: () => Object.keys(SCENARIOS), stress,
    stats: () => ({ fx: current, t: +lw.t.toFixed(2), frameMs: +frameMs.toFixed(2), ...vfx.stats(), draw: engine.perf() }),
    cam(yawDeg = 0, pitchDeg = 42, dist = 26) { rig.yaw = THREE.MathUtils.degToRad(yawDeg); rig.pitch = THREE.MathUtils.degToRad(pitchDeg); rig.distance = dist; },
    focus(x: number, z: number) { P.set(x, h(x, z), z); rig.snap(P.x, P.y, P.z); },
    dummies(v: boolean) { dummies.visible = v; pm.visible = v; },
    hide: hideLayers,
  };

  // initial state from URL
  if (current === '__stress') stress(+(params.get('nt') ?? 12), +(params.get('nf') ?? 40));
  else play(current, {});
  const tParam = params.get('t');
  if (tParam !== null) { seek(+tParam); paused = true; }

  let acc = 0, statT = 0;
  (window as any).__ready = true;
  return {
    update(dt: number) {
      frameMs += (dt * 1000 - frameMs) * 0.05;
      if (keys.has('KeyQ')) rig.yaw += dt * 1.2; if (keys.has('KeyE')) rig.yaw -= dt * 1.2;
      if (!paused) {
        acc += dt; let n = 0;
        while (acc >= STEP && n < 4) { step(STEP); acc -= STEP; n++; }
        if (n === 4) acc = 0;
      }
      vfx.budget.reportFrame(dt);
      rig.update(dt, P.x, P.y, P.z);
      engine.focus.set(P.x, P.y, P.z);
      statT -= dt;
      if (statT <= 0 && ui.isConnected) {
        statT = 0.25;
        const s = vfx.stats(), p = engine.perf();
        statsEl.textContent = `t ${lw.t.toFixed(2)}s  ${paused ? '[paused]' : ''}\nframe ${frameMs.toFixed(2)} ms\nparticles ${s.particles} + ${s.particlesAlpha}\nribbons ${s.ribbons}  meshes ${s.meshes}\ndecals ${s.decals}  distort ${s.distort}\nlights ${s.lights}\ndraw calls ${p.calls}  tris ${(p.tris / 1000).toFixed(0)}k\nbudget stress ${s.stress}`;
      }
    },
    dispose() {
      removeEventListener('mousedown', md); removeEventListener('mouseup', mu); removeEventListener('mousemove', mm);
      removeEventListener('wheel', wheel); removeEventListener('contextmenu', ctx); removeEventListener('keydown', kd); removeEventListener('keyup', ku);
      ui.remove();
    },
  };
}
