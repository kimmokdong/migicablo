import { storyState } from '../data/echoes';
// Tiny versioned localStorage wrapper. Namespace `arcane-ascension:v1`; one JSON blob per section.
// Bump SAVE_VERSION and add a step to MIGRATIONS when a shape changes. Corrupt data falls back to defaults.
import { DEFAULT_SETTINGS, type CodexSave, type MetaSave, type Settings } from './types';
import { graphicsMode, resolutionScale } from '../core/graphics';
import { DEFAULT_CHARACTER } from '../data/characters';
import { researchLevels } from '../data/research';
import { workshopState } from '../data/ornaments';

import { wardrobeState } from '../data/skins';
import { memoryRecipe } from '../data/inheritance';

const NS = 'arcane-ascension:v1';
export const SAVE_VERSION = 7;

export interface Progress { version: number; meta: MetaSave; codex: CodexSave; }
interface SaveFile extends Progress { settings: Settings; revision?: number; dirty?: boolean; }

const defaultMeta = (): MetaSave => ({
  wardrobe: wardrobeState(), workshop: workshopState(),
  shards: 0, research: {}, unlockedCharacters: [DEFAULT_CHARACTER], unlockedDifficulties: [0], runs: 0, wins: 0, bestWinTime: 0,
  totalKills: 0, history: [], lastSeed: null,
});
const defaultCodex = (): CodexSave => ({ spells: {}, mastered: [], enemies: {}, reactions: {} });
const defaults = (): SaveFile => ({ version: SAVE_VERSION, settings: { ...DEFAULT_SETTINGS }, meta: defaultMeta(), codex: defaultCodex() });

/** version n → n+1 transforms (index = from-version). */
const MIGRATIONS: Array<(d: any) => any> = [
  (d) => d,   // 0 → 1: pre-release blobs had no version field
  (d) => ({ ...d, version: 2, meta: { unlockedDifficulties: [0, 1], ...d.meta, research: {} } }),
  // 2 → 3. 폐지된 촉매 정제 연구 비용을 한 번만 환급한다.
  (d) => {
    const { catalyst, ...research } = d.meta?.research ?? {};
    const refund = catalyst === 1 ? 55 : 0;
    const shards = (Number.isFinite(d.meta?.shards) ? d.meta.shards : 0) + refund;
    return { ...d, version: 3, meta: { ...d.meta, research, shards } };
  },
  (d) => ({ ...d, version: 4, meta: { ...d.meta, workshop: workshopState() } }),
  (d) => ({ ...d, version: 5, meta: { ...d.meta, memoryGoal: undefined } }),
  (d) => ({ ...d, version: 6, meta: { ...d.meta, wardrobe: wardrobeState() } }),
  // 이전 기본값 High는 선택 여부가 기록되지 않아 최초 한 번 자동으로 전환한다.
  (d) => ({ ...d, version: 7, settings: { ...d.settings, graphics: d.settings?.graphics === 'high' ? 'auto' : graphicsMode(d.settings?.graphics) } }),
];

function storage(): Storage | null {
  try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; }
}

export class SaveStore {
  private data: SaveFile = defaults();
  private key = NS;
  private listeners = new Set<() => void>();

  constructor() { this.load(); }

  load(): void {
    const s = storage();
    const raw = s?.getItem(this.key);
    if (!raw) { this.data = defaults(); return; }
    try {
      const local = JSON.parse(raw);
      // 기기 설정만 이전한다. 클라우드 진행도 버전이나 다른 기기의 품질은 건드리지 않는다.
      if (!local.graphicsVersion && local.settings?.graphics === 'low') local.settings.graphics = 'very-low';
      this.restore(local);
    } catch {
      this.data = defaults();
    }
  }

  private restore(d: SaveFile): void {
      let v = typeof d.version === 'number' ? d.version : 0;
      const oldVersion = v;
      while (v < SAVE_VERSION && MIGRATIONS[v]) d = MIGRATIONS[v++](d);
      const base = defaults();
      this.data = {
        version: SAVE_VERSION,
        revision: d.revision, dirty: d.dirty,
        settings: { ...base.settings, ...d.settings, graphics: graphicsMode(d.settings?.graphics), resolutionScale: resolutionScale(d.settings?.resolutionScale) },
        meta: { ...base.meta, ...(d.meta ?? {}), story: d.meta?.story ? storyState(d.meta.story) : undefined, wardrobe: wardrobeState(d.meta?.wardrobe), memoryGoal: memoryRecipe(d.meta?.memoryGoal) ? d.meta.memoryGoal : undefined, research: researchLevels(d.meta?.research), workshop: workshopState(d.meta?.workshop) },
        codex: { ...base.codex, ...(d.codex ?? {}) },
      };
      if (oldVersion < SAVE_VERSION && v === SAVE_VERSION) this.save();
  }

  get progress(): Progress { return { version: SAVE_VERSION, meta: this.meta, codex: this.codex }; }
  get dirty(): boolean { return !!this.data.dirty; }
  get revision(): number { return this.data.revision ?? 0; }

  /** 게스트 원본은 그대로 남긴다. 그래픽, 키 설정은 기기별로 유지한다. */
  useAccount(uid: string): void {
    const from = this.key + ':run', guestRun = this.readRun();
    this.key = NS + ':' + uid;
    if (storage()?.getItem(this.key)) this.load();
    else {
      // 이 기기의 진행을 계정으로 옮길 때 진행 중인 모험도 함께 옮긴다.
      if (guestRun && this.writeRun(guestRun)) storage()?.removeItem(from);
      this.data.dirty = this.meta.runs > 0 || !!this.meta.lastSeed || this.meta.shards > 0 ||
        !!this.meta.memoryGoal || Object.keys(this.codex.spells).length > 0;
      this.save();
    }
  }
  setRevision(revision: number, dirty: boolean): void {
    this.data.revision = revision;
    this.data.dirty = dirty;
    this.save();
  }
  restoreRemote(progress: Progress, revision: number): void {
    if (this.dirty) storage()?.setItem(this.key + ':backup', JSON.stringify(this.data));
    this.restore({ ...progress, settings: this.settings, revision, dirty: false });
    this.save();
  }
  /** 진행 중인 모험(runSave.ts). 진행 저장과 따로 두어 클라우드에 올리지 않는다. */
  readRun(): string | null { return storage()?.getItem(this.key + ':run') ?? null; }
  writeRun(text: string): boolean {
    if (this.readOnly) return true;
    try { const s = storage(); s?.setItem(this.key + ':run', text); return !!s; } catch { return false; }
  }
  clearRun(): void { if (!this.readOnly) storage()?.removeItem(this.key + ':run'); }
  /** Dev (spell gallery): keep every change in memory only, so a test run never touches the player's save. */
  readOnly = false;
  private save(): void {
    if (!this.readOnly) try { storage()?.setItem(this.key, JSON.stringify({ ...this.data, graphicsVersion: 2 })); } catch { /* quota / private mode: keep in memory */ }
    for (const l of this.listeners) l();
  }
  onChange(fn: () => void): () => void { this.listeners.add(fn); return () => this.listeners.delete(fn); }

  get settings(): Settings { return this.data.settings; }
  get meta(): MetaSave { return this.data.meta; }
  get codex(): CodexSave { return this.data.codex; }

  setSettings(patch: Partial<Settings>): Settings { this.data.settings = { ...this.data.settings, ...patch }; this.save(); return this.data.settings; }
  updateMeta(fn: (m: MetaSave) => void): void { fn(this.data.meta); this.changed(); }
  updateCodex(fn: (c: CodexSave) => void): void { fn(this.data.codex); this.changed(); }
  private changed(): void {
    if (this.key !== NS) this.data.dirty = true;
    this.save();
  }
  /** 발견 처리와 지급을 한 번에 저장한다. 같은 도감에서 이미 해금한 항목은 제외한다. */
  discoverReward(kind: 'spell' | 'reaction', id: string): boolean {
    const { codex, meta } = this.data;
    if (kind === 'spell') {
      if (codex.spells[id] === 2) return false;
      codex.spells[id] = 2;
    } else {
      codex.reactions ??= {};
      if (codex.reactions[id]) return false;
      codex.reactions[id] = 1;
    }
    meta.shards++;
    this.changed();
    return true;
  }
  /** Mark a spell seen (1) or discovered (2); never downgrades. */
  discoverSpell(id: string, level: 1 | 2 = 2): void {
    if ((this.data.codex.spells[id] ?? 0) >= level) return;
    this.data.codex.spells[id] = level; this.save();
  }
  reset(): void { this.data = { ...defaults(), revision: this.revision }; this.clearRun(); this.changed(); }
  /** Replace all data (sandbox / tests). Not persisted unless `persist`. */
  inject(d: Partial<Pick<SaveFile, 'meta' | 'codex' | 'settings'>>, persist = false): void {
    if (d.meta) this.data.meta = { ...this.data.meta, ...d.meta };
    if (d.codex) this.data.codex = { ...this.data.codex, ...d.codex };
    if (d.settings) this.data.settings = { ...this.data.settings, ...d.settings };
    if (persist) this.save(); else for (const l of this.listeners) l();
  }
}

export const saveStore = new SaveStore();
