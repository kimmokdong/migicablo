// [W1] Sim facade: builds the SimCtx, runs the fixed step order, exposes the read-only SimApi.
// `cfg.dev.timeScale` is a presentation concern (how many steps the host runs per frame) and is ignored here.
import { SIM_DT, EnemyState } from './api';
import type { RunConfig, InputState, SimApi, PlayerState, EnemyStore, PickupStore, FxEntity, Offer, RunStats, SimEvent, SpellSlotView,
  OfferCard, GrowthOption, SpellStats, SpellLevelTable, CardPreview, StatRow, RunRecord, PoiView } from './api';
import type { SimCtx, SimRngs, Progress, Hooks } from './ctx';
import type { CharacterDef } from '../data/defs';
import { RngStreams } from '../core/rng';
import { BALANCE, xpNext } from '../data/balance';
import { CHARACTERS, DEFAULT_CHARACTER } from '../data/characters';
import { ENEMY_INDEX, INNATE } from '../data/enemies';
import { REACTION_COUNT } from '../data/reactions';
import { DIRECTOR } from '../data/director';
import type { ElementId } from '../data/elements';
import type { WorldLawId } from '../data/worldLaws';
import { Walk } from '../world/types';
import { EventQueue } from './events';
import { createEnemyStore, reapEnemies } from './enemyStore';
import { FxPool, updateFx } from './fx';
import { createPickups, updatePickups } from './pickups';
import { createGrid, rebuildGrid } from './spatial';
import { createFlow, updateFlow } from './flowfield';
import { createPlayer, updatePlayer } from './player';
import { integrateEnemies } from './movement';
import * as mods from './mods';
import * as spells from './spells/index';
import * as director from './director';
import * as pois from './pois';
import * as boss from './boss';
import * as environment from './environment';
import * as offers from './offers';
import { starterDraft } from './starters';
import { researchLevels } from '../data/research';
import * as combat from './combat';
import * as deaths from './deaths';
import * as enemyAI from './enemyAI';
import * as statuses from './statuses';
import { reactionReadyOn } from './reactions';
import { spellMakesHeavy } from '../data/spells';
import * as statRows from './statRows';
import { restoreCtx, saveCtx } from './snapshot';
import './hostile';            // registers hostile fx behaviours at module load (W2)


const FALLBACK_CHARACTER: CharacterDef = {
  id: 'emberPilgrim', nameKo: '불의 순례자', i18n: 'character.emberPilgrim', element: 'fire', startSpell: 'fireball',
  baseHp: 100, moveSpeed: 6.5, ultimate: 'overload', patch: {},
};

const EXPLORE_STEP = 8;        // visited grid spacing (m)
const EXPLORE_R = 40;          // cells within this radius of a visited grid point count as explored

export class Sim implements SimApi {
  private starters: string[] = [];
  get starterChoices(): readonly string[] { return this.starters; }
  readonly config: RunConfig;
  readonly ctx: SimCtx;
  private timeOffset = 0;
  private input: InputState = { moveX: 0, moveZ: 0, dash: false, ultimate: false, interact: false };
  private explored: Uint8Array;
  private visited: Uint8Array;
  private exploredCount = 0;
  private walkableCount = 1;
  readonly dev: SimApi['dev'];

  constructor(cfg: RunConfig) {
    const research = researchLevels(cfg.research);
    if (cfg.research) cfg = { ...cfg, research };
    this.config = cfg;
    const world = cfg.world;
    const streams = new RngStreams(cfg.seed);
    const rng: SimRngs = {
      spawn: streams.get('spawn'), ai: streams.get('ai'), combat: streams.get('combat'), offers: streams.get('offers'),
      loot: streams.get('loot'), boss: streams.get('boss'), env: streams.get('env'), ecology: streams.get('ecology'), poi: streams.get('poi'),
    };
    const progress: Progress = {
      instability: 0, sealsActivated: 0, sealsRequired: DIRECTOR.difficulties[cfg.difficulty].requiredSeals,
      coreOpen: false, bossActive: false, bossDefeated: false, collapse: false, runOver: false, victory: false,
      wardsRemoved: 0, resonanceBoostT: 0,
    };
    const stats: RunStats = {
      time: 0, kills: 0, killsByFamily: {}, damageBySpell: {}, statusCounts: {}, reactionCounts: {}, timeline: [],
      hitsBySpell: {}, killsBySpell: {}, statusesBySpell: {}, reactionsBySpell: {}, reactionDamageBySpell: {}, reactionDetails: {},
      manaIn: { regen: 0, passive: 0, hit: 0, kill: 0, reaction: 0, other: 0 }, manaSpent: 0, damageReaction: 0, damageDot: 0,
      sealsActivated: 0, chestsOpened: 0, exploredPct: 0, level: 1,
    };
    const hooks: Hooks = { onKill: [], onPlayerHit: [], onDash: [], onLevelUp: [] };
    const fx = new FxPool();
    fx.cap = BALANCE.maxFx;
    // Fields are filled progressively in a fixed order; later create* calls may read earlier fields.
    const ctx = {
      cfg, world, rng, tick: 0, time: 0, dt: SIM_DT, events: new EventQueue(),
      enemies: createEnemyStore(), pickups: createPickups(), fx,
      progress, stats, hooks,
      cast: { hasAim: false, aimX: 0, aimZ: 0, held: 0, prevHeld: 0, failSent: 0, legacy: true },
      dev: { invincible: !!cfg.dev?.invincible, noSpawn: !!cfg.dev?.noSpawn },
      scratch: new Int32Array(2048), scratch2: new Int32Array(2048), scratch3: new Int32Array(2048),
      tmp: { x: 0, z: 0 }, tmp2: { x: 0, z: 0 },
    } as unknown as SimCtx;
    this.ctx = ctx;
    ctx.grid = createGrid(ctx);
    ctx.flow = createFlow(ctx);
    ctx.mods = mods.createMods();
    const ch: CharacterDef = CHARACTERS?.[cfg.characterId] ?? CHARACTERS?.[DEFAULT_CHARACTER] ?? FALLBACK_CHARACTER;
    ctx.player = createPlayer(ctx, ch);
    ctx.spells = spells.createSpells(ctx);
    ctx.director = director.createDirector(ctx);
    ctx.pois = pois.createPois(ctx);
    ctx.boss = boss.createBoss(ctx);
    ctx.env = environment.createEnv(ctx);
    ctx.offers = offers.createOffers(ctx);

    // hook installers (fixed order = deterministic hook call order)
    combat.installCombatHooks(ctx);
    spells.installSpellHooks(ctx);
    offers.installOfferHooks(ctx);
    deaths.installDeathHooks(ctx);
    pois.installPoiHooks(ctx);

    mods.recomputeMods(ctx);
    ctx.player.hp = ctx.player.maxHp;
    ctx.player.mana = ctx.player.maxMana;
    spells.syncAutoSlots(ctx);
    ctx.player.rerolls += research.reroll;
    ctx.player.banishes += research.banish;
    if (cfg.chooseStarter) this.starters = starterDraft(cfg.seed, ctx.offers.pool, world.environment, research.choice > 0);
    else {
      spells.grantSpell(ctx, ch.startSpell, 1 + research.starter);
      for (const id of ch.extraStartSpells ?? []) spells.grantSpell(ctx, id, 1);
      for (const s of cfg.dev?.startSpells ?? []) spells.grantSpell(ctx, s.id, s.level);
    }

    // exploration bitmaps
    const n = world.cells;
    this.explored = new Uint8Array(n * n);
    const side = Math.ceil((n * world.cell) / EXPLORE_STEP);
    this.visited = new Uint8Array(side * side);
    let walkable = 0;
    for (let i = 0; i < n * n; i++) if (world.walk[i] === Walk.Open) walkable++;
    this.walkableCount = Math.max(1, walkable);
    this.updateExplored();

    const env = world.environment;
    ctx.events.push({ t: 'announce', key: 'announce.runStart', params: { timeOfDay: env.timeOfDay, weather: env.weather, resonance: env.resonance, seed: cfg.seed } });
    this.refreshViews();

    const self = this;
    this.dev = {
      grantSpell(id, level) { spells.grantSpell(ctx, id, level ?? 1); self.refreshViews(); },
      removeSpell(id) { spells.removeSpell(ctx, id); self.refreshViews(); },
      setLevel(level) {
        const p = ctx.player;
        p.level = Math.max(1, Math.floor(level)); p.xp = 0; p.xpNext = xpNext(p.level); ctx.stats.level = p.level;
      },
      spawnEnemy(type, x, z, opts) {
        const idx = ENEMY_INDEX[type];
        if (idx === undefined) return;
        const i = director.spawnEnemyOfType(ctx, idx, x, z, opts);
        if (i < 0) return;
        const e = ctx.enemies;
        // 갤러리는 표적 사망으로 레벨업·카드 선택 연출이 끼어들지 않게 한다.
        if (opts?.galleryHp !== undefined) {
          e.xp[i] = 0;
          if (opts.galleryHp > 0) e.hp[i] = e.maxHp[i] = Math.max(e.maxHp[i], opts.galleryHp);
        }
        if (opts?.ward !== undefined) { e.ward[i] = Math.max(0, Math.min(REACTION_COUNT, opts.ward | 0)); e.wardDmg[i] = 0; }
        if (opts?.innate !== undefined) { e.innate[i] = Math.max(0, Math.min(3, opts.innate | 0)); e.innateT[i] = INNATE.reprime; }
      },
      killAll() {
        const e = ctx.enemies;
        for (let i = 0; i < e.count; i++) if (e.state[i] !== EnemyState.Dying) deaths.killEnemy(ctx, i, null, { noDrop: true });
      },
      setTime(seconds) { self.timeOffset = seconds - ctx.tick * SIM_DT; ctx.time = seconds; ctx.stats.time = seconds; },
      triggerBoss(x, z, type, drill) {
        if(ctx.boss.active)return;
        ctx.progress.coreOpen = true;
        boss.startBoss(ctx, Number.isFinite(x) && Number.isFinite(z) ? { x: x as number, z: z as number } : undefined, type);
        if (drill && ctx.boss.active) ctx.boss.drill=true;
      },
      setInvincible(v) { ctx.dev.invincible = v; },
      grantRelic(id) { mods.grantRelic(ctx, id); self.refreshViews(); },
      forceOffer(reason) { offers.queueOffer(ctx, reason); offers.updateOffers(ctx); },
      // ---- playtest panel (src/ui/playtest; FX_CONTRACT § playtest dev hooks)
      setSlot(slot, id, level) { const k = spells.devSetSlot(ctx, slot, id, level ?? 1); self.refreshViews(); return k; },
      clearSlot(slot) { const s = ctx.spells.slots[slot]; if (s) spells.removeSpell(ctx, s.id); self.refreshViews(); },
      setNoSpawn(v) { ctx.dev.noSpawn = v; if (!v && ctx.cfg.dev) ctx.cfg.dev.noSpawn = false; },
      setInfiniteMana(v) { ctx.dev.infiniteMana = v; },
      setNoCooldown(v) { ctx.dev.noCooldown = v; },
      setSpellMul(id, dmg, mana) {
        const d = (ctx.dev.dmgMul ??= {}), m = (ctx.dev.manaMul ??= {});
        if (dmg === 1) delete d[id]; else d[id] = dmg;
        if (mana === 1) delete m[id]; else m[id] = mana;
        self.refreshViews();
      },
      clearSpellMuls() { ctx.dev.dmgMul = undefined; ctx.dev.manaMul = undefined; self.refreshViews(); },
      dismissBoss() { boss.devDismissBoss(ctx); },
      refill() { const p = ctx.player; if (!p.alive) return; p.hp = p.maxHp; p.mana = p.maxMana; },
      grantPassive(id) { const ok = mods.grantPassive(ctx, id); self.refreshViews(); return ok; },
      offerGrowth(resultId) {
        const key = offers.devOpenGrowthOffer(ctx, resultId);
        if (!key) return false;
        self.chooseOffer(key);
        if (ctx.offers.pending?.cards[0]?.key === key) { ctx.offers.pending = null; ctx.offers.active = null; return false; }   // did not apply: never leave it open
        return true;
      },
      // ---- spell gallery (src/ui/gallery)
      setDummies(v) { ctx.dev.dummies = v; },
      setUndying(v) { ctx.dev.undying = v; },
      clearField() {
        // every spell-owned effect (projectiles, zones, summons) and every dynamic world object with its visual
        // (puddles, ice sheets, clouds, burning ground); static world objects and POI effects stay
        for (const f of ctx.fx.active) if (f.alive && f.spellId) ctx.fx.kill(f);
        for (const o of ctx.env?.objs ?? []) {
          if (!o.alive || !o.dynamic) continue;
          if (o.fx && o.fx.id === o.fxId) ctx.fx.kill(o.fx);
          if (o.stateFx && o.stateFx.id === o.stateFxId) ctx.fx.kill(o.stateFx);
          o.alive = false;
        }
      },
    };
  }

  // ---- SimApi read-only facade
  get time(): number { return this.ctx.time; }
  get paused(): boolean { return this.starters.length > 0 || this.ctx.offers.pending !== null; }

  chooseStarter(id: string): boolean {
    if (!this.starters.includes(id) || !spells.grantSpell(this.ctx, id, 1 + (this.config.research?.starter ?? 0))) return false;
    this.starters = [];
    this.refreshViews();
    return true;
  }
  get player(): PlayerState { return this.ctx.player; }
  get enemies(): EnemyStore { return this.ctx.enemies; }
  get pickups(): PickupStore { return this.ctx.pickups; }
  environmentActive(index: number): boolean {
    // 정적 지점은 소모되어도 배열 앞부분의 자리를 유지한다. 동적 지점만 뒤에서 정리된다.
    const o = this.ctx.env.objs[index];
    return !!o && !o.dynamic && o.alive && o.consumed <= 0;
  }
  get fx(): readonly FxEntity[] { return this.ctx.fx.active; }
  get instability(): number { return this.ctx.progress.instability; }
  get sealsActivated(): number { return this.ctx.progress.sealsActivated; }
  get worldLaws(): readonly WorldLawId[] { return this.ctx.offers.laws; }
  get sealsRequired(): number { return this.ctx.progress.sealsRequired; }
  get coreOpen(): boolean { return this.ctx.progress.coreOpen; }
  get bossDefeated() { return this.ctx.progress.bossDefeated; }
  get bossWards() { return this.ctx.boss.wards; }
  get bossArena() { return this.ctx.boss.active ? this.ctx.boss : null; }
  get bossActive(): boolean { return this.ctx.progress.bossActive; }
  get pendingOffer(): Offer | null { return this.ctx.offers.pending; }
  get stats(): RunStats { return this.ctx.stats; }
  get elementPool(): readonly ElementId[] { return offers.elementPool(this.ctx); }
  get collapseIn(): number { return OBJECTIVES_COLLAPSE_AT - this.ctx.time; }
  setAutoCast(slot: number, on: boolean): void { spells.setAutoCast(this.ctx, slot, on); this.refreshViews(); }
  swapSlots(a: number, b: number): void { spells.swapSlots(this.ctx, a, b); this.refreshViews(); }
  // ---- stat preview (read-only; sim/statRows.ts)
  spellStats(id: string, level?: number): SpellStats | null { return statRows.spellStats(this.ctx, id, level); }
  reactionReady(slot: number, reaction: number, enemy: number): boolean {
    const s = this.ctx.spells.slots[slot];
    if (!s) return false;
    return reactionReadyOn(this.ctx, s.id, s.def.elements, spellMakesHeavy(s.id), reaction, enemy);
  }
  growthOptions(): GrowthOption[] { return offers.growthOptions(this.ctx); }
  spellLevelTable(id: string): SpellLevelTable | null { return statRows.spellLevelTable(this.ctx, id); }
  previewCard(card: string | OfferCard): CardPreview | null { return statRows.previewCard(this.ctx, card); }
  playerStats(): StatRow[] { return statRows.playerStats(this.ctx); }
  runRecord(): RunRecord { return statRows.runRecord(this.ctx); }
  /** Interactable objects for HUD / minimap / VFX (read-only, reused objects; sim/pois.ts fillPoiViews, §9.4). */
  poiViews(): readonly PoiView[] { return pois.fillPoiViews(this.ctx); }

  step(raw: InputState): void {
    const ctx = this.ctx;
    if (this.paused || ctx.progress.runOver) return;
    // sanitise input (NaN -> 0, length <= 1)
    const inp = this.input;
    let mx = Number.isFinite(raw.moveX) ? raw.moveX : 0, mz = Number.isFinite(raw.moveZ) ? raw.moveZ : 0;
    const l = Math.hypot(mx, mz);
    if (l > 1) { mx /= l; mz /= l; }
    inp.moveX = mx; inp.moveZ = mz; inp.dash = !!raw.dash; inp.ultimate = false; inp.interact = !!raw.interact;   // no ultimate (v2)
    // manual casting input (control redesign): aim point + held slot bits; `cast` absent = legacy auto-cast
    const ci = ctx.cast;
    ci.prevHeld = ci.held;
    ci.hasAim = Number.isFinite(raw.targetX) && Number.isFinite(raw.targetZ);
    if (ci.hasAim) { ci.aimX = raw.targetX as number; ci.aimZ = raw.targetZ as number; }
    ci.legacy = raw.cast === undefined;
    ci.held = ci.legacy ? 0 : ((raw.cast as number) | 0) & ((1 << spells.MAX_SPELL_SLOTS) - 1);

    ctx.events.beginStep();
    ctx.tick++;
    ctx.time = ctx.tick * SIM_DT + this.timeOffset;

    updatePlayer(ctx, inp);
    updateFlow(ctx);
    director.updateDirector(ctx);
    enemyAI.updateEnemyAI(ctx);
    integrateEnemies(ctx);
    rebuildGrid(ctx);
    spells.updateSpells(ctx);
    updateFx(ctx);
    statuses.updateStatuses(ctx);
    environment.updateEnv(ctx);
    reapEnemies(ctx.enemies);
    rebuildGrid(ctx);          // indices changed by swap-remove: keep queries in later systems (and next step's AI) valid
    updatePickups(ctx);
    pois.updatePois(ctx, inp);
    boss.updateBoss(ctx);
    offers.updateOffers(ctx);

    this.refreshViews();
    if ((ctx.tick & 15) === 0) this.updateExplored();
  }

  private refreshViews(): void {
    const ctx = this.ctx, p = ctx.player, slots = ctx.spells.slots, views = p.spellViews;
    if (views.length !== slots.length) {
      while (views.length < slots.length) {
        views.push({ id: '', elements: [], level: 0, maxLevel: 0, tier: 0, mastered: false, cooldown: 0, cooldownMax: 0, damageDealt: 0 } as SpellSlotView);
      }
      views.length = slots.length;
    }
    spells.syncAutoSlots(ctx);
    for (let i = 0; i < slots.length; i++) spells.fillSlotView(ctx, slots[i], views[i], i);
    p.spells = views;
    p.passives = p.passiveViews;
    p.relics = p.relicViews;
    const st = ctx.stats;
    st.time = ctx.time;
    st.level = p.level;
    st.sealsActivated = ctx.progress.sealsActivated;
  }

  private updateExplored(): void {
    const ctx = this.ctx, w = ctx.world, n = w.cells, half = (n * w.cell) / 2;
    const side = Math.ceil((n * w.cell) / EXPLORE_STEP);
    const gx = Math.round((ctx.player.x + half) / EXPLORE_STEP), gz = Math.round((ctx.player.z + half) / EXPLORE_STEP);
    if (gx < 0 || gz < 0 || gx >= side || gz >= side) return;
    const gi = gz * side + gx;
    if (this.visited[gi]) return;
    this.reveal(gx, gz);
  }
  private reveal(gx: number, gz: number): void {
    const ctx = this.ctx, w = ctx.world, n = w.cells, half = (n * w.cell) / 2;
    this.visited[gz * Math.ceil((n * w.cell) / EXPLORE_STEP) + gx] = 1;
    const px = gx * EXPLORE_STEP - half, pz = gz * EXPLORE_STEP - half;
    const r = EXPLORE_R, r2 = r * r;
    const x0 = Math.max(0, Math.floor((px - r + half) / w.cell)), x1 = Math.min(n - 1, Math.floor((px + r + half) / w.cell));
    const z0 = Math.max(0, Math.floor((pz - r + half) / w.cell)), z1 = Math.min(n - 1, Math.floor((pz + r + half) / w.cell));
    for (let cz = z0; cz <= z1; cz++) {
      const dz = (cz + 0.5) * w.cell - half - pz;
      for (let cx = x0; cx <= x1; cx++) {
        const i = cz * n + cx;
        if (this.explored[i] || w.walk[i] !== Walk.Open) continue;
        const dx = (cx + 0.5) * w.cell - half - px;
        if (dx * dx + dz * dz > r2) continue;
        this.explored[i] = 1; this.exploredCount++;
      }
    }
    ctx.stats.exploredPct = this.exploredCount / this.walkableCount;   // fraction 0..1
  }

  /** 진행 중인 전투를 저장한다. 같은 설정으로 만든 새 전투의 restore에 넘기면 그대로 이어진다. */
  snapshot(): string { return saveCtx(this.ctx, { balance: 2, timeOffset: this.timeOffset, starters: this.starters, visited: this.visited }); }
  restore(text: string): void {
    const saved = restoreCtx(this.ctx, text);
    if (saved.balance === undefined) {
      offers.restorePassiveBalance(this.ctx);
      // 기존 시전의 반경·지속 시간은 보존하고 새로 쓰는 효과 슬롯만 초기화한다.
      for (const f of this.ctx.fx.active) {
        if (f.beh === 'stormDeluge') f.n[8] = 1;
        if (f.beh === 'galeStorm') f.n[6] = f.life / (f.params?.dur ?? 6);
        if (f.beh === 'rainbowLens') {
          f.data[19] = f.data[0];
          // 적마다 광선 번호 16칸을 쓰던 타격 기록을 32칸으로 옮긴다.
          const memo = f.memo as { last: Map<number,number> } | undefined;
          if (memo) memo.last = new Map([...memo.last].map(([key,time]) => {
            const ray = key % 16;
            return [Math.floor(key / 16) * 32 + (ray === 15 ? 31 : ray), time];
          }));
        }
      }
    }
    this.timeOffset = saved.timeOffset;
    this.starters = saved.starters;
    // 밝혀진 지도는 방문한 지점에서 다시 계산한다.
    this.explored.fill(0); this.visited.fill(0); this.exploredCount = 0;
    const side = Math.sqrt(this.visited.length);
    for (let i = 0; i < saved.visited.length; i++) if (saved.visited[i]) this.reveal(i % side, Math.floor(i / side));
    this.refreshViews();
  }

  drainEvents(): SimEvent[] { return this.ctx.events.drain(); }
  chooseOffer(cardKey: string): void { offers.chooseOffer(this.ctx, cardKey); this.refreshViews(); }
  rerollOffer(): void { offers.rerollOffer(this.ctx); }
  banishOffer(cardKey: string): void { offers.banishOffer(this.ctx, cardKey); }
  skipOffer(): void { offers.skipOffer(this.ctx); this.refreshViews(); }
}

const OBJECTIVES_COLLAPSE_AT = DIRECTOR.collapseAt;

export function createSim(cfg: RunConfig): Sim { return new Sim(cfg); }

// ---- determinism hash -------------------------------------------------------------------------------------------
const f32 = new Float32Array(1);
const u32 = new Uint32Array(f32.buffer);
let hState = 0;
function hByte(b: number): void { hState ^= b & 255; hState = Math.imul(hState, 16777619) >>> 0; }
function hU32(v: number): void { hByte(v); hByte(v >>> 8); hByte(v >>> 16); hByte(v >>> 24); }
function hF(v: number): void { f32[0] = v; hU32(u32[0]); }

/** FNV-1a over the run's observable state (player, enemies, pickup/fx counts, time, kills). */
export function simHash(sim: SimApi): string {
  hState = 2166136261;
  const p = sim.player;
  hF(p.x); hF(p.z); hF(p.hp); hU32(p.level);
  const e = sim.enemies;
  hU32(e.count);
  for (let i = 0; i < e.count; i++) { hF(e.x[i]); hF(e.z[i]); hF(e.hp[i]); }
  hU32(sim.pickups.count);
  hU32(sim.fx.length);
  hF(sim.time);
  hU32(sim.stats.kills);
  return hState.toString(16).padStart(8, '0');
}
