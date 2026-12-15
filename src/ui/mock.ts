// Mock SimApi + WorldData for the UI sandbox (?scene=ui). Plausible, changing state; scripted events; sample offers
// of every kind. Deterministic (own LCG), no dependency on src/sim runtime code.
import type { SimApi, SimEvent, PlayerState, EnemyStore, PickupStore, FxEntity, Offer, OfferCard, RunStats, RunConfig, InputState, SpellSlotView } from '../sim/api';
import type { WorldData, Poi, PoiKind } from '../world/types';
import type { ElementId } from '../data/elements';
import { lawCard } from '../data/worldLaws';
import { starterDraft } from '../sim/starters';
import { ENEMY_TYPES } from '../data/enemies';
import { SPELLS, CAST_PROFILES, EVOLUTIONS, FUSIONS } from '../data/spells/index';
import type { EndInfo } from './screens/types';

const CELLS = 384;
let seedState = 1234567;
const rnd = () => ((seedState = (Math.imul(seedState, 1664525) + 1013904223) >>> 0) / 4294967296);

// ── World ─────────────────────────────────────────────────────────────────────────────
export function makeMockWorld(seed = 'ASH-4471'): WorldData {
  seedState = 99173;
  const n = CELLS, half = n / 2;
  const walk = new Uint8Array(n * n), surface = new Uint8Array(n * n), region = new Int16Array(n * n).fill(-1);
  const land = new Float32Array((n + 1) * (n + 1)), height = new Float32Array((n + 1) * (n + 1));
  const islands = [
    { x: 0, z: 0, r: 46 }, { x: -78, z: -30, r: 34 }, { x: 70, z: -52, r: 30 }, { x: 58, z: 62, r: 36 }, { x: -60, z: 70, r: 28 },
    { x: 0, z: -105, r: 26 }, { x: -130, z: 40, r: 22 }, { x: 128, z: 10, r: 24 },
  ];
  const bridges: Array<[number, number]> = [[0, 1], [0, 2], [0, 3], [0, 4], [1, 6], [2, 5], [3, 7], [1, 5]];
  const wob = (a: number, i: number) => 1 + 0.16 * Math.sin(a * 3 + i * 1.7) + 0.09 * Math.sin(a * 7 + i * 0.6) + 0.05 * Math.sin(a * 13 + i);
  for (let cz = 0; cz < n; cz++) for (let cx = 0; cx < n; cx++) {
    const x = cx - half + 0.5, z = cz - half + 0.5;
    let inside = false, best = -1;
    islands.forEach((is, i) => {
      const dx = x - is.x, dz = z - is.z, d = Math.hypot(dx, dz), a = Math.atan2(dz, dx);
      if (d < is.r * wob(a, i)) { inside = true; best = i; }
    });
    if (!inside) {
      for (const [a, b] of bridges) {
        const A = islands[a], B = islands[b];
        const vx = B.x - A.x, vz = B.z - A.z, L = Math.hypot(vx, vz);
        const t = ((x - A.x) * vx + (z - A.z) * vz) / (L * L);
        if (t < 0 || t > 1) continue;
        const px = A.x + vx * t, pz = A.z + vz * t;
        if (Math.hypot(x - px, z - pz) < 2.6) { inside = true; break; }
      }
    }
    const i = cz * n + cx;
    if (inside) {
      walk[i] = 1;
      const hsh = Math.sin(x * 0.21 + z * 0.13) + Math.sin(x * 0.05 - z * 0.11);
      surface[i] = best === 3 ? 7 : hsh > 0.9 ? 3 : hsh < -1.1 ? 4 : 1;
      if (best >= 0 && Math.hypot(x - islands[best].x, z - islands[best].z) < 5 && best !== 0) surface[i] = 8;
      region[i] = best;
      // scattered ruin blocks
      if (rnd() < 0.0035) for (let k = 0; k < 9; k++) { const j = i + (k % 3) + Math.floor(k / 3) * n; if (j < n * n) walk[j] = 2; }
    }
  }
  for (let i = 0; i < land.length; i++) land[i] = -1;
  const P = (id: number, kind: PoiKind, x: number, z: number, element?: ElementId): Poi => ({ id, kind, x, y: 0, z, rotY: 0, nodeId: 0, element });
  const pois: Poi[] = [
    P(0, 'start', 0, 8), P(1, 'seal', -84, -34), P(2, 'seal', 72, -56), P(3, 'seal', 60, 66), P(4, 'seal', -62, 74), P(5, 'seal', 128, 8),
    P(6, 'core', 0, -105), P(7, 'chest', 14, -10), P(8, 'guardedChest', -126, 40), P(9, 'altar', -20, 26, 'lightning'), P(10, 'crucible', 52, 78),
    P(11, 'cursedAltar', -70, -20), P(12, 'spring', 30, 22), P(13, 'tablet', 78, -40), P(14, 'resCrystal', -30, -18),
  ];
  return {
    seed, pattern: { centralPlaza: 0.45, splitIsles: 0.35, canyon: 0.1, openRuins: 0.06, crystalDense: 0.04 },
    cells: n, cell: 1, height, land, walk, surface, region, nodes: [], links: [], props: [], colliders: [], pois, envObjects: [],
    environment: { timeOfDay: 'dusk', weather: 'rain', resonance: 'lightning', windDir: 0.8, windStrength: 0.4, shift: { atSeal: 2, weather: 'gale' } },
    ecology: { dominant: ['crystal', 'construct'], minor: ['wisp'], mutations: ['conductiveHull', 'shielded'], affinity: ['lightning', 'earth'] },
    calamity: { type: 'shatteredGuardian', aspect: 'gravity', patterns: ['ringSweep', 'fragmentRain'], wards: ['ward.gravityShell', 'ward.fragmentStorm'], summons: 'crystal' },
    stats: { walkableCells: 0, islands: islands.length, genMs: 0, repairs: 0 },
  };
}

// ── Helpers ───────────────────────────────────────────────────────────────────────────
const FUSION_IDS = new Set(Object.values(FUSIONS).map(r => r.result));
const slot = (id: string, level: number, cd = 1.6): SpellSlotView => {
  const d = SPELLS[id];
  const tier = d?.tier ?? (EVOLUTIONS.some(r => r.to === id) ? 1 : FUSION_IDS.has(id) ? 3 : 0);
  const maxLevel = d?.maxLevel ?? (tier === 0 ? 5 : 3);
  const pr = CAST_PROFILES[id];
  const mana = pr ? pr.mana[Math.min(level, pr.mana.length) - 1] ?? 0 : 0;
  const channel = pr?.input === 'channel';
  return {
    id, elements: d?.elements ?? ['fire'], level, maxLevel, tier, mastered: tier === 0 && level >= maxLevel,
    cooldown: channel ? 0 : cd * 0.5, cooldownMax: channel ? 0 : cd, damageDealt: 0,
    input: pr?.input ?? 'tap', aim: pr?.aim ?? 'direction', shape: pr?.shape ?? 'line', range: pr?.range ?? 12, aoe: pr?.aoe ?? 0,
    manaCost: channel ? 10 : mana, manaPerSec: channel ? mana : 0, active: 0, activeMax: 0, auto: false, autoCapable: false,
  };
};

function enemyStore(cap: number): EnemyStore {
  const f = () => new Float32Array(cap);
  return {
    count: 0, capacity: cap, id: new Uint32Array(cap), type: new Uint16Array(cap), mutation: new Uint32Array(cap), state: new Uint8Array(cap), stateTime: f(),
    x: f(), y: f(), z: f(), vx: f(), vz: f(), yaw: f(), radius: f(), scale: f(), hp: f(), maxHp: f(), shield: f(), anim: f(), attack: f(), hitFlash: f(),
    burn: f(), wet: f(), chill: f(), frozen: f(), shock: f(), poison: f(), curse: f(), airborne: f(), elite: new Uint8Array(cap), deathElement: new Uint8Array(cap),
  };
}
const ENEMY_IDX = (id: string) => Math.max(0, ENEMY_TYPES.findIndex(e => e.id === id));

// ── Sample offers ─────────────────────────────────────────────────────────────────────
export type MockOfferKind = 'levelUp' | 'fuse' | 'evolve' | 'legendary' | 'chest' | 'altar' | 'crucible' | 'seal' | 'cursedAltar' | 'four' | 'replace';
let offerId = 1;
export function sampleOffer(kind: MockOfferKind): Offer {
  const C = (c: Partial<OfferCard> & Pick<OfferCard, 'kind' | 'id'>): OfferCard => ({
    key: `${c.kind}:${c.id}`, elements: [], fromLevel: 0, toLevel: 1, rarity: 0, lines: [], ...c,
  });
  const fav = { favoured: ['shardling', 'ringOrb'], unfavoured: ['geode'] };
  const cards: Record<string, OfferCard> = {
    newGale: C({ kind: 'newSpell', id: 'galeBlades', elements: ['wind'], lines: ['spell.galeBlades.lv1', 'stat.cooldown|to=1.8', 'stat.damage|to=18'], synergy: { env: 'env.gale.boostsWind', partners: ['fireball'], favoured: ['wisp'], unfavoured: [] } }),
    fireLv: C({ kind: 'spellLevel', id: 'fireball', elements: ['fire'], fromLevel: 3, toLevel: 4, lines: ['spell.fireball.lv4', 'stat.cooldown|from=1.6;to=1.55', 'stat.damage|from=23;to=25'], synergy: { env: 'env.rain.dampensBurn', partners: ['galeBlades'], ...fav } }),
    chainMaster: C({ kind: 'spellLevel', id: 'chainLightning', elements: ['lightning'], fromLevel: 4, toLevel: 5, rarity: 1, lines: ['spell.chainLightning.lv5', 'stat.cooldown|from=1.55;to=1.5', 'stat.damage|from=30;to=34', 'card.mastery'], synergy: { env: 'env.resonance|element=lightning', partners: ['tidalWave'], favoured: ['shardling', 'ringOrb', 'prismCore'], unfavoured: ['geode'] } }),
    haste: C({ kind: 'newPassive', id: 'arcaneHaste', lines: ['passive.arcaneHaste.lv1', 'bonus.cooldown|to=0.08'] }),
    expansion: C({ kind: 'passiveLevel', id: 'expansion', fromLevel: 2, toLevel: 3, rarity: 1, lines: ['passive.expansion.lv3', 'bonus.area|from=0.24;to=0.38'] }),
    fuse: C({ kind: 'fuse', id: 'infernoTornado', elements: ['fire', 'wind'], rarity: 2, consumes: ['fireball', 'galeBlades'], lines: ['spell.infernoTornado.lv1', 'stat.cooldown|to=4.2', 'stat.damage|to=15', 'card.fuse.consumes|a=fireball;b=galeBlades'], synergy: { env: 'env.gale.spreadsFire', partners: ['fireball', 'galeBlades'], favoured: ['shardling', 'wisp'], unfavoured: [] } }),
    evolve: C({ kind: 'evolve', id: 'arcLash', elements: ['lightning'], rarity: 2, fromLevel: 5, toLevel: 1, consumes: ['chainLightning'], lines: ['spell.arcLash.lv1', 'stat.cooldown|from=0.45;to=0.5', 'stat.damage|from=10;to=10', 'card.evolve.from|id=chainLightning'], synergy: { env: 'env.rain.conducts', partners: ['chainLightning'], favoured: ['shardling', 'ringOrb'], unfavoured: ['geode'] } }),
    legendary: C({ kind: 'legendary', id: 'kalpaFirestorm', elements: ['fire', 'wind'], rarity: 3, consumes: ['infernoTornado', 'stoneSpires'], lines: ['spell.kalpaFirestorm.lv1', 'stat.cooldown|to=5.5', 'stat.damage|to=40', 'card.fuse.consumes|a=infernoTornado;b=stoneSpires'], synergy: { env: 'env.gale.spreadsFire', favoured: ['shardling', 'wisp', 'sentinel'], unfavoured: [] } }),
    newGravity: C({ kind: 'newSpell', id: 'gravityWell', elements: ['gravity'], lines: ['spell.gravityWell.lv1', 'stat.cooldown|to=3.2', 'stat.damage|to=39'], synergy: { partners: ['chainLightning'], favoured: [], unfavoured: ['ringOrb'] } }),
    newTidal: C({ kind: 'newSpell', id: 'tidalWave', elements: ['water'], lines: ['spell.tidalWave.lv1', 'stat.cooldown|to=2.1', 'stat.damage|to=27'], synergy: { env: 'env.rain.boostsWet', partners: ['chainLightning'], favoured: ['geode'], unfavoured: ['wisp'] } }),
    relicA: C({ kind: 'relic', id: 'stormEye', rarity: 1, lines: ['relic.stormEye.effect', 'bonus.chains|to=2'] }),
    relicB: C({ kind: 'relic', id: 'fourthCard', rarity: 2, lines: ['relic.fourthCard.effect', 'bonus.offerCards|to=1'] }),
    relicC: C({ kind: 'relic', id: 'wayfarerCompass', rarity: 0, lines: ['relic.wayfarerCompass.effect', 'bonus.luck|to=0.15', 'card.grant.rerolls|amount=1', 'card.grant.banishes|amount=1'] }),
    relicD: C({ kind: 'relic', id: 'glassCannon', rarity: 2, lines: ['relic.glassCannon.effect', 'bonus.damage|to=0.4', 'bonus.maxHpMul|to=0.7'] }),
    curseA: C({ kind: 'relic', id: 'cursedCrown', rarity: 3, lines: ['relic.cursedCrown.effect', 'bonus.damage|to=0.45', 'bonus.area|to=0.22', 'card.curse.maxHp|percent=20'] }),
    curseB: C({ kind: 'relic', id: 'hollowScepter', rarity: 3, lines: ['relic.hollowScepter.effect', 'bonus.cooldown|to=0.2', 'bonus.projectiles|to=1', 'card.curse.maxHp|percent=20'] }),
    curseC: C({ kind: 'relic', id: 'riftHourglass', rarity: 3, lines: ['relic.riftHourglass.effect', 'bonus.duration|to=0.3', 'bonus.reactionPotency|to=0.4', 'card.curse.maxHp|percent=20'] }),
    fuse2: C({ kind: 'fuse', id: 'stormDeluge', elements: ['water', 'lightning'], rarity: 2, consumes: ['tidalWave', 'chainLightning'], lines: ['spell.stormDeluge.lv1', 'stat.cooldown|to=4.3', 'stat.damage|to=22', 'card.fuse.consumes|a=tidalWave;b=chainLightning'], synergy: { env: 'env.rain.conducts', partners: ['tidalWave', 'chainLightning'], favoured: ['shardling', 'ringOrb'], unfavoured: [] } }),
    evolve2: C({ kind: 'evolve', id: 'hellfire', elements: ['fire'], rarity: 2, fromLevel: 5, toLevel: 1, consumes: ['fireball'], lines: ['spell.hellfire.lv1', 'stat.cooldown|from=1.5;to=2.65', 'stat.damage|from=28;to=44', 'card.evolve.from|id=fireball'], synergy: { env: 'env.rain.dampensBurn', partners: ['fireball'], favoured: ['wisp'], unfavoured: ['geode'] } }),
    altar1: C({ kind: 'spellLevel', id: 'chainLightning', elements: ['lightning'], fromLevel: 3, toLevel: 4, lines: ['spell.chainLightning.lv4', 'stat.cooldown|from=1.6;to=1.55', 'stat.damage|from=26;to=30'], synergy: { env: 'env.resonance|element=lightning', favoured: ['shardling'], unfavoured: ['geode'] } }),
    heal: C({ kind: 'special', id: 'heal', lines: ['card.special.heal|percent=30'] }),
    replace: C({ kind: 'replaceSpell', id: 'umbralField', elements: ['dark'], fromLevel: 0, toLevel: 2, consumes: ['gravityWell'], lines: ['spell.umbralField.lv1', 'stat.damage|to=7.5', 'card.replace.from|old=gravityWell;n=2'] }),
  };
  const pick = (...k: string[]) => k.map(x => cards[x]);
  const O = (reason: Offer['reason'], cs: OfferCard[], canReroll = true): Offer => ({ id: offerId++, reason, cards: cs, canReroll, canBanish: canReroll, canSkip: true });
  switch (kind) {
    case 'levelUp': return O('levelUp', pick('newGale', 'fireLv', 'haste'));
    case 'four': return O('levelUp', pick('newGale', 'fireLv', 'chainMaster', 'expansion'));
    case 'fuse': return O('levelUp', pick('fuse', 'evolve', 'chainMaster'));
    case 'evolve': return O('levelUp', pick('evolve2', 'newTidal', 'expansion'));
    case 'legendary': return O('levelUp', pick('fuse2', 'legendary', 'expansion'));
    case 'chest': return O('chest', pick('relicA', 'relicB', 'relicC'));
    case 'seal': return { ...O('seal', [lawCard('conductive', 0), lawCard('updraft', 0), lawCard('feather', 0)], false), canSkip: false };
    case 'altar': return O('altar', pick('altar1', 'newGravity', 'newTidal'));
    case 'replace': return O('altar', pick('replace', 'altar1', 'newTidal'));
    case 'crucible': return O('crucible', pick('fuse', 'evolve', 'fuse2'), false);
    case 'cursedAltar': return O('cursedAltar', pick('curseA', 'curseB', 'curseC'));
  }
}

// ── Mock sim ──────────────────────────────────────────────────────────────────────────
export class MockSim implements SimApi {
  readonly config: RunConfig;
  time = 8 * 60 + 24;
  get paused(): boolean { return !!this.pendingOffer; }
  player: PlayerState;
  enemies = enemyStore(320);
  pickups: PickupStore = { count: 0, capacity: 0, kind: new Uint8Array(0), x: new Float32Array(0), y: new Float32Array(0), z: new Float32Array(0), value: new Float32Array(0), age: new Float32Array(0), attract: new Float32Array(0) };
  fx: FxEntity[] = [];
  instability = 1;
  sealsActivated = 1;
  sealsRequired = 3;
  coreOpen = false;
  bossActive = false;
  pendingOffer: Offer | null = null;
  stats: RunStats;
  elementPool: ElementId[] = ['fire', 'water', 'ice', 'lightning', 'wind', 'earth', 'gravity'];
  starterChoices: string[];
  chooseStarter(id: string): boolean {
    if (!this.starterChoices.includes(id)) return false;
    this.player.spells = [slot(id, 1)];
    this.starterChoices = [];
    return true;
  }
  get collapseIn(): number { return 20 * 60 - this.time; }
  /** When false the mock stops generating ambient hits/events (clean screenshots). */
  ambient = true;
  private events: SimEvent[] = [];
  private nextId = 1;
  private hitAcc = 0;
  private scriptT = 0;
  private script: Array<{ at: number; ev: () => void; done?: boolean }> = [];
  readonly dev: SimApi['dev'];

  constructor(readonly world: WorldData) {
    this.starterChoices = starterDraft(world.seed, this.elementPool, world.environment);
    this.config = { seed: world.seed, characterId: 'emberPilgrim', difficulty: 1, world };
    this.player = {
      x: 0, y: 0, z: 6, vx: 0, vz: 0, yaw: 0, hp: 84, maxHp: 120, shield: 12, level: 12, xp: 46, xpNext: 120,
      dashCooldown: 1.2, dashCooldownMax: 3.5, dashing: 0, ultCharge: 0, ultActive: 0, invuln: 0, alive: true, castPulse: 0, aimX: 0, aimZ: -1,
      // casting model v2 slot states: rapid · tap · channel (channelling) · sustained (running) · auto slot (on)
      spells: [slot('chainLightning', 5, 0.45), slot('hellfire', 2, 2.6), slot('gravityWell', 3, 7.5), slot('infernoTornado', 1, 4.2)]
        .map((s, i) => ({ ...s, damageDealt: [141200, 182400, 52100, 38200, 96400][i] })),
      mana: 62, maxMana: 100, manaRegen: 6, autoSlots: 1,
      passives: [{ id: 'arcaneHaste', level: 2 }, { id: 'expansion', level: 3 }, { id: 'lodestone', level: 1 }],
      relics: [{ id: 'stormEye' }, { id: 'wayfarerCompass' }, { id: 'emberHeart' }],
      rerolls: 2, banishes: 1, shards: 482, chilled: 0,
    };
    this.stats = {
      time: this.time, kills: 1764, level: 12, sealsActivated: 1, chestsOpened: 3, exploredPct: 0.42,
      killsByFamily: { crystal: 912, construct: 488, wisp: 301, guardian: 63 },
      reactionDamageBySpell: { hellfire: 42130, infernoTornado: 23320, chainLightning: 50200, gravityWell: 6100, fireball: 14320 },
      reactionsBySpell: { hellfire:{evaporate:31,overload:16}, chainLightning:{conductiveSurge:68}, fireball:{overload:12}, infernoTornado:{wildfire:8} },
      reactionDetails: { hellfire:{evaporate:{damage:29480,targets:31},overload:{damage:12650,targets:71}}, chainLightning:{conductiveSurge:{damage:50200,targets:138}}, fireball:{overload:{damage:14320,targets:53}}, infernoTornado:{wildfire:{damage:23320,targets:28}} },
      damageBySpell: { hellfire: 182400, infernoTornado: 96400, chainLightning: 141200, gravityWell: 38200, fireball: 52100, galeBlades: 31800 },
      statusCounts: { burn: 2140, shock: 1622, pull: 388, airborne: 512, wet: 240 },
      reactionCounts: { conductiveSurge: 68, wildfire: 8, overload: 28, evaporate: 31, steamBurst: 22 },
      timeline: [
        { time: 0, type: 'new', id: 'fireball' }, { time: 52, type: 'new', id: 'chainLightning' }, { time: 118, type: 'new', id: 'galeBlades' },
        { time: 205, type: 'new', id: 'gravityWell' }, { time: 300, type: 'master', id: 'fireball' }, { time: 362, type: 'relic', id: 'stormEye' },
        { time: 410, type: 'master', id: 'galeBlades' }, { time: 431, type: 'seal', id: 'seal1' }, { time: 470, type: 'fuse', id: 'infernoTornado' },
        { time: 520, type: 'evolve', id: 'hellfire' }, { time: 690, type: 'master', id: 'chainLightning' }, { time: 744, type: 'seal', id: 'seal2' },
        { time: 820, type: 'relic', id: 'emberHeart' }, { time: 905, type: 'seal', id: 'seal3' }, { time: 1012, type: 'legendary', id: 'kalpaFirestorm' },
      ],
    };
    { const sp = this.player.spells, last = sp[sp.length - 1]; if (sp[3]) { sp[3].active = 2.2; sp[3].activeMax = 3; } if (last) { last.autoCapable = true; last.auto = true; } }
    this.spawnEnemies(90);
    const self = this;
    this.dev = {
      grantSpell(id, level = 1) { self.player.spells.push(slot(id, level)); },
      removeSpell(id) { self.player.spells = self.player.spells.filter(s => s.id !== id); },
      setLevel(l) { self.player.level = l; },
      spawnEnemy() { self.spawnEnemies(1); },
      killAll() { self.enemies.count = 0; },
      setTime(s) { self.time = s; },
      triggerBoss() { self.startBoss(); },
      setInvincible() { /* no-op */ },
      grantRelic(id) { self.player.relics.push({ id }); self.events.push({ t: 'announce', key: 'announce.relic', params: { id } }); },
      forceOffer(reason) { self.pendingOffer = sampleOffer(reason as MockOfferKind); },
    };
    this.scriptDefault();
  }

  private spawnEnemies(n: number): void {
    const e = this.enemies;
    const types = ['shardling', 'shardling', 'shardling', 'dartling', 'geode', 'ringOrb', 'wisp', 'prismCore'];
    for (let k = 0; k < n && e.count < e.capacity; k++) {
      const i = e.count++;
      const a = rnd() * Math.PI * 2, r = 5 + rnd() * 13;
      const t = types[Math.floor(rnd() * types.length)];
      const ti = ENEMY_IDX(t);
      e.id[i] = this.nextId++; e.type[i] = ti; e.state[i] = 1;
      e.x[i] = this.player.x + Math.cos(a) * r; e.z[i] = this.player.z + Math.sin(a) * r; e.y[i] = 0;
      e.maxHp[i] = ENEMY_TYPES[ti]?.hp ?? 20; e.hp[i] = e.maxHp[i];
      e.elite[i] = rnd() < 0.05 ? 1 : 0; e.radius[i] = 0.5;
    }
  }
  startBoss(): void {
    const e = this.enemies; const i = e.count++;
    e.id[i] = this.nextId++; e.type[i] = ENEMY_IDX('shatteredGuardian'); e.state[i] = 1; e.elite[i] = 3;
    e.x[i] = this.player.x; e.z[i] = this.player.z - 18; e.maxHp[i] = 7200; e.hp[i] = 7200 * 0.64;
    this.bossActive = true; this.coreOpen = true; this.sealsActivated = 3;
    this.events.push({ t: 'boss', stage: 'intro', phase: 1 });
  }

  private scriptDefault(): void {
    const at = (t: number, ev: () => void) => this.script.push({ at: t, ev });
    at(1.2, () => this.events.push({ t: 'reaction', kind: 'electrocute', x: 0, y: 0, z: 0, radius: 4, elements: ['lightning', 'water'] }));
    at(2.4, () => this.events.push({ t: 'reaction', kind: 'wildfire', x: 0, y: 0, z: 0, radius: 4, elements: ['fire', 'wind'] }));
    at(3.6, () => this.events.push({ t: 'reaction', kind: 'slam', x: 0, y: 0, z: 0, radius: 4, elements: ['gravity'] }));
    at(5, () => this.events.push({ t: 'announce', key: 'announce.weatherShiftWarning', params: { weather: 'gale' } }));
  }

  step(_input: InputState): void { /* the sandbox drives tick(dt) */ }

  /** Advance the mock by real frame time. */
  tick(dt: number): void {
    if (this.pendingOffer) return;
    this.time += dt;
    this.stats.time = this.time;
    this.scriptT += dt;
    for (const s of this.script) if (!s.done && this.scriptT >= s.at) { s.done = true; s.ev(); }
    const p = this.player;
    // walk a slow loop
    const ang = this.time * 0.25;
    const nx = Math.cos(ang) * 14, nz = Math.sin(ang) * 14 + 4;
    p.vx = (nx - p.x) / Math.max(dt, 1e-3); p.vz = (nz - p.z) / Math.max(dt, 1e-3);
    p.x = nx; p.z = nz;
    p.aimX = Math.cos(ang + 1.2); p.aimZ = Math.sin(ang + 1.2);
    // cooldowns
    for (const s of p.spells) {
      if (s.input === 'channel') { s.active = Math.max(0.01, (p.mana ?? 0) / Math.max(1, s.manaPerSec ?? 1)); s.activeMax = (p.maxMana ?? 100) / Math.max(1, s.manaPerSec ?? 1); continue; }
      if (s.input === 'sustained' && (s.active ?? 0) > 0) { s.active = Math.max(0, (s.active ?? 0) - dt); if (s.active <= 0) s.activeMax = 0; continue; }
      if (s.cooldownMax > 0) { s.cooldown -= dt; if (s.cooldown <= 0) { s.cooldown += s.cooldownMax; if (s.input === 'sustained') { s.active = 3; s.activeMax = 3; } } }
    }
    p.mana = 40 + 30 * (0.5 + 0.5 * Math.sin(this.time * 0.4));
    p.dashCooldown = Math.max(0, p.dashCooldown - dt);
    if (p.dashCooldown <= 0 && rnd() < dt * 0.4) p.dashCooldown = p.dashCooldownMax;
    if (!this.ambient) return;
    p.xp += dt * 4;
    if (p.xp >= p.xpNext) { p.xp -= p.xpNext; p.level++; this.events.push({ t: 'levelUp', level: p.level }); }
    // enemies drift toward the player
    const e = this.enemies;
    for (let i = 0; i < e.count; i++) {
      if (e.elite[i] === 3) continue;
      const dx = p.x - e.x[i], dz = p.z - e.z[i], d = Math.hypot(dx, dz) || 1;
      if (d > 5) { e.x[i] += (dx / d) * dt * 4; e.z[i] += (dz / d) * dt * 4; }
      else { e.x[i] -= (dx / d) * dt * 8; e.z[i] -= (dz / d) * dt * 8; }
    }
    // hits
    this.hitAcc += dt * 34;
    const els: ElementId[] = ['fire', 'fire', 'lightning', 'lightning', 'wind', 'gravity'];
    while (this.hitAcc >= 1 && e.count) {
      this.hitAcc -= 1;
      const i = Math.floor(rnd() * e.count);
      const el = els[Math.floor(rnd() * els.length)];
      const r = rnd();
      let flags = 0, amount = 8 + rnd() * 40;
      if (r < 0.08) { flags |= 1; amount *= 2.2; }
      else if (r < 0.2) { flags |= 2; amount *= 1.25; }
      else if (r < 0.27) { flags |= 4; amount *= 0.75; }
      else if (r < 0.45) { flags |= 8; amount = 3 + rnd() * 4; }
      if (e.elite[i] === 3) { e.hp[i] = Math.max(1, e.hp[i] - amount * 2); amount *= 2; }
      this.events.push({ t: 'hit', enemy: e.id[i], x: e.x[i], y: 0.6, z: e.z[i], amount, element: el, flags });
    }
    if (rnd() < dt * 0.6) {
      const amt = 4 + rnd() * 8;
      const absorbed = Math.min(p.shield, amt);
      p.shield -= absorbed;
      p.hp = Math.max(18, p.hp - (amt - absorbed));
      this.events.push({ t: 'playerHit', amount: amt, absorbed, x: p.x, z: p.z });
    }
    p.hp = Math.min(p.maxHp, p.hp + dt * 1.2);
  }

  drainEvents(): SimEvent[] { const ev = this.events; this.events = []; return ev; }
  chooseOffer(key: string): void {
    const o = this.pendingOffer; if (!o) return;
    const c = o.cards.find(x => x.key === key);
    this.pendingOffer = null;
    if (!c) return;
    if (c.kind === 'relic') this.dev.grantRelic(c.id);
    else if (c.kind === 'newPassive') this.player.passives.push({ id: c.id, level: 1 });
    else if (c.kind === 'passiveLevel') { const ps = this.player.passives.find(p => p.id === c.id); if (ps) ps.level = c.toLevel; }
    else if (c.kind === 'newSpell' && this.player.spells.length < 4) { this.player.spells.push(slot(c.id, 1)); this.events.push({ t: 'spellChange', spellId: c.id, change: 'new' }); }
    else if (c.kind === 'spellLevel') {
      const s = this.player.spells.find(x => x.id === c.id);
      if (s) { s.level = c.toLevel; s.mastered = s.tier === 0 && s.level >= s.maxLevel; this.events.push({ t: 'spellChange', spellId: c.id, change: s.mastered ? 'master' : 'level' }); }
    } else if (c.kind === 'evolve' || c.kind === 'fuse' || c.kind === 'legendary') {
      const consumes = c.consumes ?? [];
      const idx = this.player.spells.findIndex(x => consumes.includes(x.id));
      this.player.spells = this.player.spells.filter((x, i) => i === idx || !consumes.includes(x.id));
      const ns = slot(c.id, 1); ns.tier = c.kind === 'evolve' ? 1 : c.kind === 'fuse' ? 3 : 4; ns.elements = c.elements; ns.maxLevel = 3;
      if (idx >= 0) this.player.spells[idx] = ns; else this.player.spells.push(ns);
      this.events.push({ t: 'spellChange', spellId: c.id, change: c.kind === 'evolve' ? 'evolve' : c.kind === 'fuse' ? 'fuse' : 'legendary' });
    }
  }
  rerollOffer(): void {
    const o = this.pendingOffer; if (!o || this.player.rerolls <= 0) return;
    this.player.rerolls--;
    const pool = ['levelUp', 'evolve', 'altar', 'four'] as MockOfferKind[];
    const next = sampleOffer(o.reason === 'levelUp' ? pool[Math.floor(rnd() * pool.length)] : (o.reason as MockOfferKind));
    this.pendingOffer = { ...o, cards: next.cards.slice(0, o.cards.length) };
  }
  banishOffer(key: string): void {
    const o = this.pendingOffer; if (!o || this.player.banishes <= 0) return;
    this.player.banishes--;
    const repl = sampleOffer('altar').cards[2];
    this.pendingOffer = { ...o, cards: o.cards.map(c => (c.key === key ? { ...repl, key: repl.key + ':' + o.id } : c)) };
  }
  skipOffer(): void { this.pendingOffer = null; this.player.hp = Math.min(this.player.maxHp, this.player.hp + this.player.maxHp * 0.05); }
}

/** End-of-run summary for the results / gameover / victory screens. */
export function mockEndInfo(sim: MockSim, victory: boolean): EndInfo {
  return {
    victory, seed: sim.world.seed, stats: { ...sim.stats, time: victory ? 1286 : 1043, sealsActivated: victory ? 4 : 2, level: victory ? 31 : 24 },
    player: sim.player, world: sim.world, elementPool: ['fire', 'water', 'ice', 'lightning', 'wind', 'earth', 'gravity'],
    shardsEarned: victory ? 148 : 41, characterId: 'emberPilgrim', difficulty: 1,
  };
}
