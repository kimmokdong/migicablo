import { PATTERN_KEYS } from '../data/calamities';
import { hitFeedback, LOW_HP } from '../core/hitFeedback';
// AudioDirector: the only audio entry point the game uses. Maps SimEvents and FxEntities to sounds, aggregates
// same-frame repeats, drives loops per FxEntity id, ambience per environment and the adaptive score.
// Steady-state frames allocate nothing beyond Web Audio nodes (all lookups are cached in typed arrays / maps).

import { ELEMENTS, ELEMENT_IDS, type ElementId } from '../data/elements';
import { ENEMY_TYPES } from '../data/enemies';
import type { FxEntity, SimApi, SimEvent } from '../sim/api';
import type { TimeOfDay, Weather } from '../world/types';
import { Ambience } from './ambience';
import { AudioEngine, type Volumes } from './engine';
import { Music, type MusicState } from './music';
import { SoundLibrary } from './sfx/library';

export type { MusicState } from './music';
export interface AudioSettings { master?: number; music?: number; sfx?: number; ambience?: number; ui?: number; seed?: string }
export interface AudioEnvironment { timeOfDay: TimeOfDay; weather: Weather; windStrength?: number }

// ---- static mapping tables (event/kind → sound id) ----------------------------------------------------------------
/** Spell id / fx kind → signature cast sound. */
export const CAST_MAP: Record<string, string> = {
  infernoTornado: 'sig.infernoTornado.cast', stormDeluge: 'sig.stormDeluge.cast', emSingularity: 'sig.emSingularity.cast',
  hellfire: 'sig.hellfire.fall', hellfireMeteor: 'sig.hellfire.fall', absoluteZero: 'sig.absoluteZero.nova', absoluteZeroRing: 'sig.absoluteZero.nova',
  thunderstorm: 'cast.lightning.big', stormCloud: 'cast.lightning.big',
};
/** burst.kind → sound id (anything else: by elements; hostile → hostile.volatile). */
export const BURST_MAP: Record<string, string> = {
  dashNova: 'player.dashNova', riftSummon: 'hostile.summon', blinkOut: 'hostile.blink', blinkIn: 'hostile.blink', mutationSplit: 'hostile.split',
  gasExplosion: 'env.gasExplosion', rubbleBarrage: 'env.rubble', manaStrike: 'env.manaStrike', volatileBlast: 'hostile.volatile',
  enemyBoltFizzle: 'hostile.fizzle', fragmentImpact: 'hostile.fragment', resCrystalShatter: 'poi.crystalShatter', sealComplete: '',
  hellfireMeteor: 'sig.hellfire.impact', hellfire: 'sig.hellfire.impact', absoluteZeroRing: '', thermalShock: 'sig.thermalShock.impact',
  stormCloud: 'sig.thunderstorm.strike', thunderstorm: 'sig.thunderstorm.strike', emSingularity: 'impact.gravity.big',
  crystalImpact: '',   // presentation-only burst of every rapid shot: the hit sounds already play
};
/** FxEntity.kind → loop sound. '' = never loops. Unknown kinds fall back to element loops (see loopFor). */
export const LOOP_MAP: Record<string, string> = {
  tidalWave: 'loop.water', miasmaCloud: 'loop.poison', prismRay: 'loop.light', umbralField: 'loop.dark', gravityWell: 'loop.gravity',
  stormCloud: 'sig.thunderstorm.loop', infernoTornado: 'sig.infernoTornado.loop', stormDeluge: 'sig.stormDeluge.loop',
  emSingularity: 'sig.emSingularity.loop', thermalShock: 'sig.thermalShock.loop', hellfireMeteor: 'sig.hellfire.loop', absoluteZeroRing: 'loop.ice',
  enemyBeam: 'hostile.beam.loop', sweepBeam: 'hostile.beam.loop', voidPool: 'hostile.zone.loop', crystalBeam: 'env.crystalBeam.loop',
  puddleElectrified: 'env.buzz.loop', steamVent: 'env.steam.loop', puddleSteam: 'env.steam.loop', sporeCloud: 'loop.poison', brushfire: 'loop.fire',
  fireball: '', frostLance: '', galeBlade: '', chainLightning: '', stoneSpire: '', enemyBolt: '', telegraphCircle: '', telegraphLine: '', telegraphRing: '',
  contact: '', special: '', relic: '', puddle: '', puddleFrozen: '', fragmentFall: '', supportLink: '', ringShock: '', gasSpread: '',
};
/** New FxEntity (first seen) → onset one-shot. */
export const ONSET_MAP: Record<string, string> = {
  enemyBolt: 'hostile.bolt', telegraphCircle: 'hostile.telegraph', telegraphLine: 'hostile.telegraph', telegraphRing: 'hostile.telegraph',
  fragmentFall: 'sig.hellfire.fall', ringShock: 'hostile.telegraph',
};
export const ENV_MAP: Record<string, string> = {
  puddleFreeze:'env.freeze', puddleElectrify:'env.electrify', flammableIgnite:'env.ignite',
  puddleFrozen: 'env.freeze', puddleElectrified: 'env.electrify', puddleSteam: 'env.steam', steamVent: 'env.steam', brushfire: 'env.ignite',
  gasSpread: 'env.gasSpread', crystalPrism: 'env.crystalPrism', weatherShift: 'env.weatherShift', gasExplosion: '', crystalArc: '', rubbleBarrage: '',
};
export const ANNOUNCE_MAP: Record<string, string> = {
  'announce.collapseWarning': 'warn.collapse', 'announce.collapseStart': 'warn.collapseStart', 'announce.weatherShiftWarning': 'warn.weather',
  'announce.relic': 'prog.relic', 'announce.curse': 'prog.curse', 'announce.crucibleEmpty': 'ui.deny',
  'announce.wardRemoved': 'seal.progress', 'announce.surge': 'warn.surge',
};
const UI_CUES: Record<string, string> = {
  back: 'close', tick: 'click', toggle: 'cardflip', 'offer-open': 'open',
};
export const SPELL_CHANGE_MAP: Record<string, string> = {
  new: 'prog.newSpell', level: 'prog.spellLevel', master: 'prog.mastery', evolve: 'prog.evolve', fuse: 'prog.fusion', legendary: 'prog.legendary',
};
export const POI_USED_MAP: Record<string, string> = {
  chest: 'poi.chest', guardedChest: 'poi.chest', altar: 'poi.altar', crucible: 'poi.altar', cursedAltar: 'poi.cursed', spring: 'poi.spring', tablet: 'poi.tablet', resCrystal: '',
};
const PICKUP_IDS = ['pickup.xp', 'pickup.xpBig', 'pickup.heal', 'pickup.shard', 'pickup.magnet'];
const PENT = [0, 2, 5, 7, 9, 12, 14, 17, 19, 21, 24];   // pentatonic ladder for the XP combo
const MAXS = 2048;

export class AudioDirector {
  readonly lib = new SoundLibrary();
  engine: AudioEngine | null = null;
  music: Music | null = null;
  ambience: Ambience | null = null;
  private ctx: AudioContext | null = null;
  private settings: AudioSettings;
  private available = typeof window !== 'undefined' && typeof (window as unknown as { AudioContext?: unknown }).AudioContext === 'function';
  private pendingEnv: AudioEnvironment | null = null;
  private pendingMusic: { s: MusicState; i?: number } | null = null;
  private listener = { x: 0, z: 0, yaw: 0 };
  private timeScale = 1;
  // cached indices
  private castI = new Int32Array(10); private castBigI = new Int32Array(10); private impactI = new Int32Array(10); private impactBigI = new Int32Array(10);
  private hitI = new Int32Array(10); private loopI = new Int32Array(10);
  private pairI = new Int32Array(10 * 10 * 3).fill(-1);
  private idCache = new Map<string, number>();
  private warnTime = -10;
  private finishTime = -10;
  private killI = new Int32Array(256).fill(-2);
  // per-frame aggregation
  private aggN = new Float32Array(MAXS); private aggX = new Float32Array(MAXS); private aggZ = new Float32Array(MAXS);
  private aggG = new Float32Array(MAXS); private aggR = new Float32Array(MAXS); private aggP = new Uint8Array(MAXS);
  private touched = new Int32Array(256); private touchedN = 0;
  // loop selection scratch
  private cKey = new Int32Array(8); private cIdx = new Int32Array(8); private cScore = new Float32Array(8); private cFx = new Int32Array(8); private cN = 0;
  private lastFxId = 0;
  // state
  private sim: SimApi | null = null;
  private xpCombo = 0; private xpLast = -10; private clock = 0;
  private heartT = 0; private intensityT = 0; autoMusic = true;
  private sealChannel = false; private musicState: MusicState = 'silent';
  readonly meterOut = { peak: 0, rms: 0 };
  readonly loading: Promise<void>;

  constructor(settings: AudioSettings = {}) {
    this.settings = settings;
    const I = (id: string): number => this.lib.index(id);
    ELEMENT_IDS.forEach((el, i) => {
      this.castI[i] = I(`cast.${el}`); this.castBigI[i] = I(`cast.${el}.big`); this.impactI[i] = I(`impact.${el}`);
      this.impactBigI[i] = I(`impact.${el}.big`); this.hitI[i] = I(`hit.${el}`); this.loopI[i] = I(`loop.${el}`);
    });
    this.loading = this.available ? this.lib.renderAll() : Promise.resolve();
    if (typeof document !== 'undefined' && this.available) {
      const unlock = (): void => { void this.unlock(); };
      for (const ev of ['pointerdown', 'keydown', 'touchstart']) window.addEventListener(ev, unlock, { capture: true, passive: true });
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) this.engine?.suspend(); else this.engine?.resume();
      });
    }
  }

  get unlocked(): boolean { return !!this.ctx && this.ctx.state === 'running'; }

  /** Create/resume the AudioContext. Call from a user gesture (also auto-armed on the first pointer/key event). */
  async unlock(): Promise<void> {
    if (!this.available) return;
    if (!this.ctx) {
      try { this.ctx = new AudioContext({ latencyHint: 'interactive' }); } catch { this.available = false; return; }
      const vol: Partial<Volumes> = {};
      for (const k of ['master', 'music', 'sfx', 'ambience', 'ui'] as const) if (this.settings[k] !== undefined) vol[k] = this.settings[k];
      this.engine = new AudioEngine(this.ctx, this.lib, { volumes: vol });
      this.engine.setListener(this.listener.x, this.listener.z, this.listener.yaw);
      this.music = new Music(this.engine, this.settings.seed ?? 'arcane');
      this.ambience = new Ambience(this.engine);
      this.ambience.setPois(this.sim?.config.world.pois ?? []);
      if (this.pendingEnv) this.setEnvironment(this.pendingEnv);
      if (this.pendingMusic) this.setMusicState(this.pendingMusic.s, this.pendingMusic.i);
      this.engine.setTimeScale(this.timeScale);
    }
    if (this.ctx.state !== 'running') { try { await this.ctx.resume(); } catch { /* gesture required */ } }
  }

  setListener(x: number, _y: number, z: number, yaw: number): void {
    this.listener.x = x; this.listener.z = z; this.listener.yaw = yaw;
    this.engine?.setListener(x, z, yaw);
  }

  setEnvironment(env: AudioEnvironment): void {
    this.pendingEnv = env;
    if (!this.ambience) return;
    this.ambience.setEnvironment(env);
    this.music?.setTimeOfDay(env.timeOfDay);
  }

  setMusicState(state: MusicState, intensity?: number): void {
    this.pendingMusic = { s: state, i: intensity };
    this.musicState = state;
    if (!this.music) return;
    if (state === 'silent') this.music.stop(); else this.music.setState(state, intensity);
  }

  setVolumes(v: Partial<Volumes>): void { Object.assign(this.settings, v); this.engine?.setVolumes(v); }
  setTimeScale(s: number): void { this.timeScale = s; this.engine?.setTimeScale(s); }

  /** 한 장면에서 여러 판을 플레이한다. 전투에 속하는 상태만 교체한다. */
  setRun(sim: SimApi | null): void {
    this.engine?.resetRun();
    this.sim = sim;
    this.autoMusic = true;
    this.sealChannel = false;
    this.finishTime=this.warnTime=-10;
    this.heartT = this.intensityT = this.xpCombo = 0;
    // 이어하기로 되살린 효과의 시작 소리를 한꺼번에 다시 내지 않는다.
    this.lastFxId = Math.max(0, ...(sim?.fx ?? []).map(f => f.id));
    this.xpLast = -10;
    const phase = sim?.bossArena?.phase ?? 1;
    if (this.music) this.music.bossPhase = phase > 1 ? phase : 0;
    this.ambience?.setPois(sim?.config.world.pois ?? []);
    this.setTimeScale(1);
    if (sim) this.setListener(sim.player.x, sim.player.y, sim.player.z, 0);
    else this.setListener(0, 0, 0, 0);
  }

  ui(name: string): void { const i = this.idxP('ui.', UI_CUES[name] ?? name); if (i >= 0) this.engine?.play(i); }

  /** Dev/lab: play any sound id now (optionally positional). */
  play(id: string, x = NaN, z = NaN, gain = 1, rate = 1): number {
    const i = this.lib.index(id);
    if (i < 0 || !this.engine) return -1;
    return this.engine.play(i, gain, rate, x, z);
  }

  private idx(id: string): number {
    let i = this.idCache.get(id);
    if (i === undefined) { i = this.lib.index(id); this.idCache.set(id, i); }
    return i;
  }
  private pre = new Map<string, Map<string, number>>();
  /** prefix + key lookup without building a string on the hot path (only on the first miss). */
  private idxP(prefix: string, key: string): number {
    let m = this.pre.get(prefix);
    if (!m) { m = new Map(); this.pre.set(prefix, m); }
    let i = m.get(key);
    if (i === undefined) { i = this.lib.index(prefix + key); m.set(key, i); }
    return i;
  }
  private pairIdx(a: ElementId, b: ElementId, action: 0 | 1 | 2): number {
    const ia = ELEMENTS[a].index, ib = ELEMENTS[b].index;
    const k = (Math.min(ia, ib) * 10 + Math.max(ia, ib)) * 3 + action;
    let v = this.pairI[k];
    if (v < 0) { v = this.lib.pair(a, b, action === 0 ? 'cast' : action === 1 ? 'impact' : 'loop'); this.pairI[k] = v; }
    return v;
  }

  // ---- aggregation ----
  private queue(i: number, gain: number, rate: number, x: number, z: number): void {
    if (i < 0 || i >= MAXS) return;
    if (this.aggN[i] === 0) {
      if (this.touchedN >= this.touched.length) return;
      this.touched[this.touchedN++] = i;
      this.aggG[i] = gain; this.aggR[i] = rate; this.aggX[i] = 0; this.aggZ[i] = 0; this.aggP[i] = 0;
    } else if (gain > this.aggG[i]) this.aggG[i] = gain;
    this.aggN[i]++;
    if (x === x) { this.aggX[i] += x; this.aggZ[i] += z; this.aggP[i]++; }
  }

  private flush(): void {
    const e = this.engine;
    for (let k = 0; k < this.touchedN; k++) {
      const i = this.touched[k]; const n = this.aggN[i];
      this.aggN[i] = 0;
      if (!e) continue;
      const l2 = Math.log2(n);
      const g = this.aggG[i] * Math.min(1.6, 1 + 0.15 * l2);
      const r = this.aggR[i] * (1 + 0.015 * Math.min(3, l2));
      const p = this.aggP[i];
      const x = p ? this.aggX[i] / p : NaN, z = p ? this.aggZ[i] / p : NaN;
      e.play(i, g, r, x, z);
      if (n >= 4) e.play(i, g * 0.45, r * 0.985, x, z, e.now + 0.012);   // "thicker" doubled hit
    }
    this.touchedN = 0;
  }

  // ---- events ----
  handleEvents(events: readonly SimEvent[], sim: SimApi | null): void {
    this.sim = sim;
    const e = this.engine;
    for (let k = 0; k < events.length; k++) {
      const ev = events[k];
      switch (ev.t) {
        case 'cast': {
          const sig = CAST_MAP[ev.spellId] ?? CAST_MAP[ev.kind];
          const els = ev.elements;
          let i: number;
          if (sig) i = this.idx(sig);
          else if (els.length >= 2) {
            i = this.pairIdx(els[0], els[1], 0);
            if (!this.lib.defs[i]?.buffers) {   // pair sound still rendering: layer both element casts meanwhile
              this.queue(this.castI[ELEMENTS[els[0]].index], 0.7, 1, ev.x, ev.z); i = this.castI[ELEMENTS[els[1]].index];
            }
          }
          else { const ei = ELEMENTS[els[0] ?? 'light'].index; i = ev.tier >= 1 || ev.level >= 4 ? this.castBigI[ei] : this.castI[ei]; }
          const rate = Math.max(0.7, 1.04 - 0.03 * (ev.level - 1) - 0.06 * ev.tier);
          this.queue(i, 0.8 + 0.05 * ev.level, rate, ev.x, ev.z);
          break;
        }
        case 'castFail':
          this.queue(this.idx('player.castFail'), 1, ev.reason === 'mana' ? 0.86 : 1, NaN, NaN);
          break;
        case 'burst': {
          const m = BURST_MAP[ev.kind];
          let i = -1;
          if (m !== undefined) i = m ? this.idx(m) : -1;
          else if (ev.hostile) i = this.idx('hostile.volatile');
          else if (ev.elements.length >= 2) {
            i = this.pairIdx(ev.elements[0], ev.elements[1], 1);
            if (!this.lib.defs[i]?.buffers) { this.queue(this.impactI[ELEMENTS[ev.elements[0]].index], 0.8, 1, ev.x, ev.z); i = this.impactI[ELEMENTS[ev.elements[1]].index]; }
          }
          else if (ev.elements.length === 1) { const ei = ELEMENTS[ev.elements[0]].index; i = ev.radius >= 4.5 ? this.impactBigI[ei] : this.impactI[ei]; }
          else i = this.idx('rx.generic');
          const rate = Math.max(0.75, Math.min(1.1, 1.12 - ev.radius * 0.03));
          this.queue(i, Math.min(1.25, 0.6 + ev.radius * 0.07) * Math.max(0.4, Math.min(1.3, ev.power)), rate, ev.x, ev.z);
          if (ev.radius >= 6 && !ev.hostile) e?.duck(0.25, 0.2);
          break;
        }
        case 'chain': {
          if (ev.kind === 'manaStrike') break;
          const n = ev.points.length;
          const x = n >= 3 ? ev.points[n - 3] : NaN, z = n >= 3 ? ev.points[n - 1] : NaN;
          if (ev.kind === 'crystalArc') { this.queue(this.idx('env.crystalArc'), 1, 1, x, z); break; }
          const el = ev.elements[0] ?? 'lightning';
          this.queue(el === 'lightning' ? this.castI[3] : this.hitI[ELEMENTS[el].index], 0.6 + 0.3 * ev.power, 1.05, x, z);
          break;
        }
        case 'hit': {
          if (ev.flags & 16) break;   // reaction damage: the reaction event carries the sound
          const ei = ELEMENTS[ev.element].index;
          let g = 0.55 + Math.min(0.6, ev.amount / 60);
          if (ev.flags & 8) g *= 0.35;
          let r = 1;
          if (ev.flags & 4) { g *= 0.6; r = 0.88; this.queue(this.idx('hit.resist'), 0.8, 1, ev.x, ev.z); }
          if (ev.flags & 2) this.queue(this.idx('hit.weak'), 0.8, 1, ev.x, ev.z);
          if (ev.flags & 1) this.queue(this.idx('hit.crit'), 0.9, 1, ev.x, ev.z);
          if (ev.flags & 32) this.queue(this.idx('hit.shield'), 0.8, 1, ev.x, ev.z);
          this.queue(this.hitI[ei], g, r, ev.x, ev.z);
          break;
        }
        case 'kill': {
          let i = this.killI[ev.enemyType & 255];
          if (i === -2) {
            const mat = ENEMY_TYPES[ev.enemyType]?.materials?.[0] ?? 'stone';
            i = this.lib.index('kill.' + mat); if (i < 0) i = this.lib.index('kill.stone');
            this.killI[ev.enemyType & 255] = i;
          }
          if (ev.deathElement && ev.elite<3 && this.clock-this.finishTime>.13) {
            this.finishTime=this.clock;
            if(ev.frozen)i=this.idx('kill.crystal');
            else if(ev.deathElement==='dark')i=this.idx('kill.void');
            else if(ev.deathElement==='lightning')this.queue(this.idx('env.crystalArc'),.33,1.16,ev.x,ev.z);
          }
          this.queue(i, 0.8 + Math.min(0.4, ev.radius * 0.2), 1.08 - Math.min(0.25, ev.radius * 0.08), ev.x, ev.z);
          if (ev.elite >= 1) { this.queue(this.idx('death.elite'), ev.elite >= 2 ? 1.2 : 1, ev.elite >= 2 ? 0.85 : 1, ev.x, ev.z); e?.duck(0.3, 0.4); }
          break;
        }
        case 'reaction': {
          let i = this.idxP('rx.', ev.kind);
          if (i < 0) i = this.idx('rx.generic');
          const pack = Math.min(1, ((ev.count??1)-1)/6);
          this.queue(i, ev.minor ? .37 : Math.min(1.08, .64 + ev.radius*.055 + pack*.15),
            Math.max(.80,1.08-ev.radius*.03-pack*.09), ev.x, ev.z);
          break;
        }
        case 'status': this.queue(this.idxP('status.', ev.status), 0.7, 1, ev.x, ev.z); break;
        case 'playerHit': {
          const { blocked, force, rate } = hitFeedback(ev, sim?.player.maxHp ?? 100);
          this.queue(this.idx(blocked ? 'hit.shield' : 'player.hurt'), Math.min(1.3, .45 + .65 * force), rate, NaN, NaN);
          e?.duck(0.3, 0.15);
          break;
        }
        case 'playerHeal': if (ev.amount >= 5) this.queue(this.idx('player.heal'), 0.8, 1, NaN, NaN); break;
        case 'dash': this.queue(this.idx('player.dash'), 1, 1, NaN, NaN); break;
        case 'pickup': {
          if (ev.kind <= 1) {
            if (this.clock - this.xpLast > 0.6) this.xpCombo = 0;
            this.xpLast = this.clock;
            const semi = PENT[Math.min(PENT.length - 1, this.xpCombo >> 1)];
            this.xpCombo++;
            this.queue(this.idx('pickup.xp'), 0.9, Math.pow(2, semi / 12), NaN, NaN);
            if (ev.kind === 1) this.queue(this.idx('pickup.xpBig'), 1, 1, NaN, NaN);
          } else this.queue(this.idx(PICKUP_IDS[ev.kind] ?? 'pickup.shard'), 1, 1, NaN, NaN);
          break;
        }
        case 'levelUp': this.queue(this.idx('prog.levelup'), 1, 1, NaN, NaN); e?.duck(0.5, 1.2); break;
        case 'spellChange': {
          const s = SPELL_CHANGE_MAP[ev.change];
          if (s) { this.queue(this.idx(s), 1, 1, NaN, NaN); e?.duck(ev.change === 'fuse' || ev.change === 'legendary' ? 0.6 : 0.4, 1.5); }
          break;
        }
        // (no 'ultimate' case: casting model v2 removed the ultimate; the sfx 'player.ultimate' stays defined, unused)
        case 'poi': {
          const kind = sim?.config.world.pois[ev.poi]?.kind ?? '';
          if (ev.state === 'used') { const s = POI_USED_MAP[kind]; if (s) this.queue(this.idx(s), 1, 1, ev.x, ev.z); }
          else if (ev.state === 'open') { this.queue(this.idx('core.open'), 1, 1, NaN, NaN); e?.duck(0.6, 2.5); }
          break;
        }
        case 'seal':
          // poi와 함께 오는 seal만 처리한다. progress의 count는 0~100%다.
          if (ev.stage === 'progress') {
            this.queue(this.idx('seal.progress'), 1, 2 ** (Math.max(0, Math.min(100, ev.count)) / 100), NaN, NaN);
          } else if (ev.stage === 'done') {
            this.sealChannel = false;
            this.queue(this.idx('seal.complete'), 1, 1, NaN, NaN); e?.duck(0.55, 2);
          } else {
            this.sealChannel = ev.stage === 'start' || ev.stage === 'resume';
            this.queue(this.idxP('seal.', ev.stage), 1, 1, NaN, NaN);
          }
          break;
        case 'env': {
          const s = ENV_MAP[ev.kind];
          if (s) this.queue(this.idx(s), 1, 1, ev.radius > 0 ? ev.x : NaN, ev.radius > 0 ? ev.z : NaN);
          if (ev.kind === 'weatherShift' && sim) {
            const w = sim.config.world.environment; const cur = this.pendingEnv ?? { timeOfDay: w.timeOfDay, weather: w.weather };
            this.setEnvironment({ timeOfDay: w.shift?.timeOfDay ?? cur.timeOfDay, weather: w.shift?.weather ?? cur.weather, windStrength: w.windStrength });
          }
          break;
        }
        case 'announce': { const s = ANNOUNCE_MAP[ev.key]; if (s) this.queue(this.idx(s), 1, 1, NaN, NaN); break; }
        case 'boss':
          if (ev.stage === 'intro') { this.queue(this.idx('boss.intro'), 1, 1, NaN, NaN); e?.duck(0.6, 3); if (this.autoMusic) this.setMusicState('boss'); }
          else if (ev.stage === 'phase') { this.queue(this.idx('boss.phase'), 1, 1, NaN, NaN); e?.duck(0.5, 1.5); if (this.music) this.music.bossPhase = ev.phase; }
          else { this.queue(this.idx('boss.defeat'), 1, 1, NaN, NaN); this.queue(this.idx('death.boss'), 1, 1, NaN, NaN); e?.duck(0.7, 3); }
          break;
        case 'runEnd':
          this.sim = null;
          this.ambience?.setPois([]);
          if (e) for (let i = 0; i < e.loops.length; i++) e.loopStop(i, 0.25);
          if (ev.victory) { this.queue(this.idx('run.victory'), 1, 1, NaN, NaN); this.setMusicState('victory'); }
          else { this.queue(this.idx('player.death'), 1, 1, NaN, NaN); this.queue(this.idx('run.defeat'), 1, 1, NaN, NaN); this.setMusicState('defeat'); }
          this.autoMusic = false;
          break;
      }
    }
    this.flush();
  }

  // ---- FxEntity loops + onsets ----
  private loopFor(f: FxEntity): number {
    const m = LOOP_MAP[f.kind];
    if (m !== undefined) return m ? this.idx(m) : -1;
    // unknown kind: only persistent, area-like player/world effects loop
    if (f.hostile || f.radius < 2.5 || !(f.life > 1.5) || f.elements.length === 0) return -1;
    if (f.elements.length >= 2) return this.pairIdx(f.elements[0], f.elements[1], 2);
    return this.loopI[ELEMENTS[f.elements[0]].index];
  }

  syncFx(fx: readonly FxEntity[]): void {
    const e = this.engine;
    let maxId = this.lastFxId;
    this.cN = 0;
    const lx = this.listener.x, lz = this.listener.z;
    for (let k = 0; k < fx.length; k++) {
      const f = fx[k];
      if (f.id > this.lastFxId) {   // onset
        if (f.id > maxId) maxId = f.id;
        const o = ONSET_MAP[f.kind];
        if(f.ownerId==='shatteredGuardian' && f.kind.startsWith('telegraph')){
          // 다중 타격도 경고음은 한 번만 내고 방향은 위험 영역의 첫 위치에 맞춘다.
          if(this.clock-this.warnTime>.24){
            this.warnTime=this.clock;
            const signature=PATTERN_KEYS[f.data[13]-1] ?? '';
            const sound=/solar|sunspot|heat|corona|prominence/.test(signature)?'env.ignite':
              /rift|Spiral|Horizon|Blink|Rift/.test(signature)?'kill.void':
              /piston|Cycle|conduit|Vent|gear/.test(signature)?'kill.metal':'kill.crystal';
            this.queue(this.idx('hostile.telegraph'),.85,1,NaN,NaN);
            this.queue(this.idx(sound),.53,.78,f.x,f.z);
          }
        }else if (o) this.queue(this.idx(o), f.kind === 'fragmentFall' ? 0.5 : 0.8, 1, f.x, f.z);
      }
      const li = this.loopFor(f);
      if (li < 0) continue;
      const dx = f.x - lx, dz = f.z - lz;
      const score = (0.5 + 0.1 * f.level + 0.2 * f.tier) * Math.max(0.2, Math.min(1, f.power)) / (1 + Math.sqrt(dx * dx + dz * dz) / 15);
      this.offerLoop(f.id, li, score, k);
    }
    this.lastFxId = maxId;
    if (!e) { this.flush(); return; }
    // stop loops no longer selected
    for (let s = 0; s < e.loops.length; s++) {
      const key = e.loops[s].key;
      if (key < 0) continue;
      let keep = false;
      for (let c = 0; c < this.cN; c++) if (this.cKey[c] === key) { keep = true; break; }
      if (!keep) e.loopStop(s, 0.45);
    }
    for (let c = 0; c < this.cN; c++) {
      const f = fx[this.cFx[c]];
      const g = (0.6 + 0.08 * f.level + 0.15 * f.tier) * Math.max(0.15, Math.min(1, f.power));
      const s = e.loopFind(f.id);
      if (s < 0) e.loopStart(f.id, this.cIdx[c], g, f.x, f.z);
      else e.loopSet(s, g, f.x, f.z, 1 - 0.04 * f.tier);
    }
    this.flush();
  }

  private offerLoop(key: number, idx: number, score: number, fxIndex: number): void {
    const max = this.lib.defs[idx]?.recipe.max ?? 2;
    let same = 0, weakestSame = -1, weakest = -1;
    for (let c = 0; c < this.cN; c++) {
      if (this.cIdx[c] === idx) { same++; if (weakestSame < 0 || this.cScore[c] < this.cScore[weakestSame]) weakestSame = c; }
      if (weakest < 0 || this.cScore[c] < this.cScore[weakest]) weakest = c;
    }
    let slot = -1;
    if (same >= max) { if (score > this.cScore[weakestSame]) slot = weakestSame; }
    else if (this.cN < this.cKey.length) slot = this.cN++;
    else if (score > this.cScore[weakest]) slot = weakest;
    if (slot < 0) return;
    this.cKey[slot] = key; this.cIdx[slot] = idx; this.cScore[slot] = score; this.cFx[slot] = fxIndex;
  }

  // ---- per frame ----
  update(dt: number): void {
    this.clock += dt;
    const e = this.engine;
    if (!e) return;
    const sim = this.sim;
    if (sim) {
      const p = sim.player;
      // low-HP heartbeat layer
      const hr = p.maxHp > 0 ? p.hp / p.maxHp : 1;
      if (p.alive && hr <= LOW_HP) {
        this.heartT -= dt;
        if (this.heartT <= 0) {
          const k = hr / LOW_HP;
          this.heartT = 0.55 + 0.55 * k;
          e.play(this.idx('player.heartbeat'), 0.55 + 0.45 * (1 - k), 1);
        }
      } else this.heartT = 0;
      // music intensity from enemy pressure (4 Hz)
      this.intensityT -= dt;
      if (this.intensityT <= 0 && this.music && this.autoMusic) {
        this.intensityT = 0.25;
        const en = sim.enemies; let near = 0, elites = 0;
        for (let i = 0; i < en.count; i++) {
          if (en.state[i] !== 1) continue;
          const dx = en.x[i] - p.x, dz = en.z[i] - p.z;
          if (dx * dx + dz * dz < 16 * 16) { near++; if (en.elite[i] > 0) elites++; }
        }
        let I = Math.min(1, near / 28 + elites * 0.15 + (1 - hr) * 0.25 + sim.instability * 0.002);
        if (sim.bossActive) I = Math.max(0.8, I);
        this.music.setIntensity(I);
        const want: MusicState = sim.bossActive ? 'boss' : this.sealChannel ? 'seal'
          : this.musicState === 'combat' ? (I < 0.15 ? 'exploration' : 'combat') : (I > 0.38 ? 'combat' : 'exploration');
        if (want !== this.musicState) this.setMusicState(want);
      }
    }
    this.music?.update(dt);
    this.ambience?.update(dt);
    e.meter(this.meterOut);
    // 메뉴나 카드 선택 중에는 시뮬레이션 이벤트가 없어도 매 프레임 한도를 갱신한다.
    e.beginFrame();
  }
}
