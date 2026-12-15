// Teaching elemental reactions in combat (HUD side). Facts from reactionInfo.ts (derived from the reaction data).
//   1. slot cue    — a spell slot glows (+ the emblem of the status it would consume) while a living enemy within that
//                    spell's reach carries a status the spell would react with. Scanned every SCAN s over the enemy
//                    columns (bounded), on/off with hysteresis (on at once, off after HOLD s without a match). On cooldown /
//                    not enough mana → the same cue, dimmed (the player still learns the pairing).
//   2. aim preview — while a slot key / button is held: "습윤 → 전도 방전 ×6" beside the cursor when the cast would react
//                    with enemies in its area (area approximated from the slot view's shape / range / aoe; the aim point is
//                    the ground under the cursor, solved from the world→screen projection).
//   3. first time  — the first time each reaction fires in a run: a card [status] + [element] → name + one sentence
//                    (reactionDesc). "새 원소 반응 발견" when the profile's reaction codex has never recorded it.
//   4. crowd label — reaction events of one kind within a short window and a few metres merge into ONE world label
//                    "전도 방전 ×14" at the group's centre; plus a small feed (bottom-right) of the last reactions with counts.
//                    The count is the event's `count` (enemies the reaction affected, §9.6); radius estimate only without it.
//   5. elite wards — a compact marker over each warded elite: [status] + [element] of the ONE reaction that breaks it
//                    (halves the build can supply are bright); a slot that can supply a half glows while the elite is in
//                    reach; `wardBreak` → a short "결계 파괴" burst on the marker.
// Statuses are consumed by reactions and re-arm 0.5 s later (§9.6): the cue checks the per-target ICD columns, and any
// reaction forces a rescan with no hold-over, so a pack that just went off stops glowing at once.
import type { SimApi, SimEvent, SpellSlotView, EnemyStore } from '../sim/api';
import type { WorldToScreen } from './damageNumbers';
import { SPELLS } from '../data/spells/index';
import { REACTIONS } from '../data/reactions';
import { BIND } from '../core/bindings';
import { h, elUi } from './dom';
import { t } from '../i18n/index';
import { saveStore } from './saveStore';
import {
  reactionInfo, reactionName, reactionDesc, statusShortName, statusNeedName, triggerName, triggerList, readyOn,
  scanDetonatable, spellStatuses, leaves, triggers, setReactionReady, type DetonateScan, type ReactionInfo,
} from './reactionInfo';
import { elementEmblem, statusEmblem } from './elementArt';
import './rx.css';

import { MAX_SPELL_SLOTS as SLOTS } from '../data/balance';
const SCAN = 0.15, HOLD = 0.6;
const MERGE_T = 0.6, MERGE_R2 = 10 * 10, LABEL_LIFE = 1.15, LABELS = 8;
const FEED_MAX = 4, FEED_MERGE = 3, FEED_LIFE = 4.5;
const LEARN_T = 6;
const WARDS = 6, WARD_BROKE = 1.1;
const ALIVE = 1;

interface SlotCue { root: HTMLElement; chip: HTMLElement; num: HTMLElement; lit: boolean; hold: number; id: string; dim: boolean; ward: string; score: number; n: number; top: number; numTxt: string }
interface WardMark { el: HTMLElement; st: HTMLElement; elm: HTMLElement; i: number; id: number; w: number; broke: number; on: boolean; x: number; y: number; z: number; sig: string }
interface Label { el: HTMLElement; kind: string; x: number; y: number; z: number; n: number; ev: number; ids: Set<number>; age: number; life: number; on: boolean; text: string }
interface FeedItem { el: HTMLElement; num: HTMLElement; kind: string; n: number; age: number }

// 이름과 원인을 함께 보여 준다. 이미 끝난 반응 흔적은 활성 장판보다 우선순위가 낮다.
const FIELDS: Record<string, [string, string, string]> = {
  puddleElectrify: ['전류 웅덩이', '물 + 번개 · 감전과 연쇄 피해', '#97ceff'],
  puddleFreeze: ['빙판', '물 + 얼음 또는 한파 · 감속과 냉기', '#a9f4ff'],
  puddleToxic: ['부식 웅덩이', '물 + 독 · 물로 확산, 불로 독연 생성', '#beef88'],
  puddleMud: ['진흙탕', '물 + 대지 · 지상의 적 감속', '#edbd88'],
  puddleLift: ['떠오른 물방울', '물 + 중력 · 낙하 시 주변에 물을 뿌림', '#8adfff'],
  puddleSteam: ['수증기', '물 + 불 · 웅덩이 증발', '#c1f5ff'],
  steamCloud: ['증기 구름', '연소 + 물 · 증기 폭발의 흔적', '#c1f5ff'],
  flammableIgnite: ['불길', '가연물 점화 · 주변에 연소', '#ffab72'],
  toxicSmoke: ['독연', '중독 유발 · 불로 폭발, 바람으로 이동', '#bef679'],
  sporeCloud: ['포자 구름', '포자낭 + 바람 · 중독 유발', '#bef679'],
  crystalRefract: ['수정 굴절', '수정 + 빛 · 충전 후 섬광', '#ffe180'],
  crystalCapacitor: ['축전 수정', '수정 + 번개 · 충전 후 방전', '#babaff'],
  deviceCharge: ['장치 충전', '장치 근처에서 재사용 대기 시간 감소', '#8edcff'],
  deviceBeam: ['장치 광선', '빛으로 활성화 · 적을 향해 광선 발사', '#ffe180'],
  puddle: ['웅덩이', '습윤 부여 · 번개로 감전, 얼음으로 빙판', '#8adfff'],
};

export class ReactionHud {
  readonly ground = h('div', 'rx-ground');
  private fieldId = '';
  private fieldW = 0;
  clearGround(): void {
    if (this.fieldId) { this.fieldId = ''; this.ground.classList.remove('on'); }
  }
  groundAt(x: number, z: number, fx: SimApi['fx'],
    marks: readonly { id: string; x: number; z: number; radius: number; until: number }[], now: number): void {
    let id = '', dist = Infinity;
    for (const f of fx) {
      if (f.hostile || !FIELDS[f.kind] || f.age >= f.life) continue;
      const d = (x - f.x) ** 2 + (z - f.z) ** 2;
      if (d > f.radius ** 2) continue;
      const rank = d / (f.radius ** 2 || 1) + (f.kind === 'puddle' ? 4 : 0);
      if (rank < dist) { dist = rank; id = f.kind; }
    }
    for (const m of marks) {
      if (m.until <= now) continue;
      const d = ((x - m.x) ** 2 + (z - m.z) ** 2) / (m.radius ** 2 || 1);
      if (d <= 1 && d + 2 < dist) { dist = d + 2; id = m.id; }
    }
    if (!id || this.mouse.x < 0) return this.clearGround();
    if (id !== this.fieldId) {
      const r = reactionInfo(id);
      const [title, desc, color] = r
        ? [reactionName(id) + ' · 흔적', statusNeedName(r.status) + ' + ' + triggerName(r.element) + ' · 효과 종료',
          r.element === 'heavy' ? '#ffe0aa' : elUi(r.element)] : FIELDS[id] ?? [];
      if (!title) return this.clearGround();
      this.ground.replaceChildren(h('b', null, { text: title }), h('span', null, { text: desc }));
      this.ground.style.setProperty('--field', color);
      this.ground.classList.add('on'); this.fieldId = id;
      this.fieldW = this.ground.offsetWidth;
    }
    const left = this.mouse.x + this.fieldW + 24 < innerWidth ? this.mouse.x + 20 : this.mouse.x - this.fieldW - 16;
    const top = this.mouse.y + 90 < innerHeight ? this.mouse.y + 18 : this.mouse.y - 80;
    this.ground.style.transform = `translate(${Math.max(4, left)}px, ${Math.max(4, top)}px)`;
  }
  readonly layer: HTMLElement;
  readonly feed: HTMLElement;
  readonly learn: HTMLElement;
  readonly aim: HTMLElement;
  /** dev / perf switch: false = no slot cue and no aim preview (events still handled) */
  enabled = true;
  private cues: SlotCue[] = [];
  private scanT = 0;
  private req: Array<{ id: string; x: number; z: number; r: number } | null> = [];
  private res: Array<DetonateScan | null> = [];
  private labels: Label[] = [];
  private items: FeedItem[] = [];
  private queue: string[] = [];
  private learnT = 0;
  private seenRun = new Set<string>();
  private ever = new Set<string>();
  private held: number[] = [];            // slot indices held, most recent last
  private mouse = { x: -1, y: -1 };
  private aimSig = ''; private aimOn = false; private aimHold = 0; private aimT = 0;
  private aimPick: { slot: number; r: ReactionInfo; n: number } | null = null;
  private wards: WardMark[] = [];
  private readySim: SimApi | null = null;
  private aimW = 0;
  private flush = false;                   // a reaction just fired: rescan now, drop cues that no longer match (no HOLD)
  private supCache = new Map<string, number>();   // `${spell}|${level}|${rule}` → bit 1 leaves the status, bit 2 sets it off
  /** key labels of the four slots (the HUD's, follows rebinding) */
  keys: string[] = [];
  private tmp = { x: 0, y: 0, visible: false }; private ta = { x: 0, y: 0, visible: false }; private tb = { x: 0, y: 0, visible: false };
  private aw = { x: 0, z: 0 };

  constructor(slotRoots: HTMLElement[]) {
    for (const root of slotRoots) {
      const chip = h('i', 'rxchip'), num = h('span', 'rxnum num');
      (root.querySelector('.sd-wrap') ?? root).append(chip, num);
      this.cues.push({ root, chip, num, lit: false, hold: 0, id: '', dim: false, ward: '', score: 0, n: 0, top: -1, numTxt: '' });
    }
    this.layer = h('div', 'rx-labels');
    for (let i = 0; i < LABELS; i++) { const el = h('div', 'rxw'); this.layer.append(el); this.labels.push({ el, kind: '', x: 0, y: 0, z: 0, n: 0, ev: 0, ids: new Set(), age: 0, life: 0, on: false, text: '' }); }
    for (let i = 0; i < WARDS; i++) {
      const st = h('span', 'rwd-h'), elm = h('span', 'rwd-h');
      const el = h('div', 'rwd', null, st, h('b', 'rwd-op', { text: '+' }), elm, h('span', 'rwd-brk', { text: t('rx.wardBreak') }));
      this.layer.append(el);
      this.wards.push({ el, st, elm, i: -1, id: -1, w: 0, broke: 0, on: false, x: 0, y: 0, z: 0, sig: '' });
    }
    this.feed = h('div', 'rx-feed');
    this.learn = h('div', 'rx-learn');
    this.aim = h('div', 'rx-aim');
    // input is only OBSERVED (passive listeners, nothing prevented) to know which slot is being held
    const slotOf = (code: string): number => BIND.slots.indexOf(code);
    const press = (code: string): void => { const s = slotOf(code); if (s >= 0) { this.held = this.held.filter((x) => x !== s); this.held.push(s); } };
    const release = (code: string): void => { const s = slotOf(code); if (s >= 0) this.held = this.held.filter((x) => x !== s); };
    addEventListener('mousemove', (e) => { this.mouse.x = e.clientX; this.mouse.y = e.clientY; }, { passive: true });
    addEventListener('mousedown', (e) => press('Mouse' + e.button), { passive: true });
    addEventListener('mouseup', (e) => release('Mouse' + e.button), { passive: true });
    addEventListener('keydown', (e) => { if (!e.repeat) press(e.code); }, { passive: true });
    addEventListener('keyup', (e) => release(e.code), { passive: true });
    addEventListener('blur', () => { this.held.length = 0; });
  }

  reset(): void {
    this.seenRun.clear(); this.queue.length = 0; this.learnT = 0; this.learn.replaceChildren(); this.learn.classList.remove('on');
    this.ever = new Set(Object.entries(saveStore.codex.reactions ?? {}).filter(([, n]) => n > 0).map(([id]) => id));
    for (const c of this.cues) this.setCue(c, false, '', false, '');
    this.rankCues();
    for (const l of this.labels) { l.on = false; l.el.classList.remove('on'); }
    for (const it of this.items) it.el.remove();
    this.items.length = 0; this.held.length = 0; this.showAim(false);
    for (const w of this.wards) this.hideWard(w);
    this.supCache.clear();
  }

  // ── per frame ───────────────────────────────────────────────────────────────────────────────────────────────────
  update(dt: number, sim: SimApi, w2s: WorldToScreen | null, hudHidden: boolean): void {
    if (sim !== this.readySim) { this.readySim = sim; setReactionReady(sim.reactionReady ? sim.reactionReady.bind(sim) : null); }
    if (this.enabled && !sim.pendingOffer) {
      this.scanT -= dt;
      if (this.scanT <= 0 || this.flush) { this.scanT = SCAN; this.scanSlots(sim); this.flush = false; }
      this.updateAim(dt, sim, w2s, hudHidden);
    } else { if (!this.enabled) for (const c of this.cues) if (c.lit) this.setCue(c, false, '', false, ''); if (!this.enabled) this.rankCues(); this.showAim(false); }
    this.placeWards(dt, sim.enemies, w2s, hudHidden);
    // 설명 카드 위치를 확정한 뒤 같은 프레임의 반응 횟수를 배치한다.
    if (this.learnT > 0 && sim.pendingOffer) { this.learnT = 0; this.learn.classList.remove('on'); }
    if (this.learnT > 0) { this.learnT -= dt; if (this.learnT <= 0) this.learn.classList.remove('on'); }
    if (this.learnT <= 0 && this.queue.length && !sim.pendingOffer) this.showLearn(this.queue.shift()!);
    // labels
    for (const l of this.labels) {
      if (!l.on) continue;
      l.age += dt;
      if (l.age >= l.life || !w2s) { l.on = false; l.el.classList.remove('on'); continue; }
      w2s(l.x, l.y + 3.4, l.z, this.tmp);
      if (!this.tmp.visible) { l.el.style.opacity = '0'; continue; }
      const k = l.age / l.life;
      l.el.style.opacity = (k < 0.75 ? 1 : 1 - (k - 0.75) / 0.25).toFixed(2);
      let x = this.tmp.x, y = this.tmp.y - l.age * 22;
      if (this.learnT > 0) {
        // 횟수의 기준점은 하단 중앙이다. 카드는 오른쪽에서 들어오므로 최종 위치를 기준으로 피한다.
        const left = this.learn.offsetLeft, top = this.learn.offsetTop;
        const half = l.el.offsetWidth / 2;
        if (x + half > left - 8 && y > top - 8 && y - l.el.offsetHeight < top + this.learn.offsetHeight + 8) {
          if (left >= 2 * half + 16) x = left - half - 8;
          else y = top - 8;
        }
      }
      l.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    }
    // feed
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.age += dt;
      if (it.age >= FEED_LIFE) { it.el.remove(); this.items.splice(i, 1); continue; }
      it.el.style.opacity = (it.age < FEED_LIFE - 1 ? 1 : FEED_LIFE - it.age).toFixed(2);
    }
  }

  private scanSlots(sim: SimApi): void {
    const p = sim.player, spells = p.spells, e = sim.enemies;
    const req = this.req; req.length = SLOTS;
    for (let k = 0; k < SLOTS; k++) {
      const sv = spells[k];
      if (!sv) { req[k] = null; continue; }
      const def = SPELLS[sv.id];
      const r = Math.max(2, (sv.range ?? def?.range ?? 10) + (sv.aoe ?? 0));
      const q = req[k] ?? { id: '', x: 0, z: 0, r: 0 };
      q.id = sv.id; q.x = p.x; q.z = p.z; q.r = r; req[k] = q;
    }
    scanDetonatable(req, e, this.res);
    this.lastSpells = spells;
    this.scanWards(e);
    const flush = this.flush;
    for (let k = 0; k < SLOTS && k < this.cues.length; k++) {
      const c = this.cues[k], hit = this.res[k], sv = spells[k];
      // a warded elite in reach that this slot can break with ONE hit now (it carries the status) beats a pack cue
      const ward = sv ? this.wardFor(sv, k, e, p.x, p.z, req[k]!.r) : null;
      if (ward && ward.ready && sv) { c.hold = HOLD; c.score = 1e6; c.n = 1; this.setCue(c, true, ward.r.id, !castable(sv, p.mana), ward.half); continue; }
      if (hit && sv) {
        c.hold = HOLD; c.n = affected(reactionInfo(hit.id)!, hit.count); c.score = rank(reactionInfo(hit.id)!, hit.count);
        // keep the shown reaction while it still qualifies (no flicker between two possible reactions)
        const id = c.lit && c.id && !c.ward && c.id !== hit.id && this.stillQualifies(sv.id, c.id, e, p.x, p.z, req[k]!.r, k) ? c.id : hit.id;
        this.setCue(c, true, id, !castable(sv, p.mana), '');
        continue;
      }
      // no detonation in reach: can this slot supply a half of a warded elite's breaking reaction?
      if (ward && sv) { c.hold = HOLD; c.score = 1; c.n = 0; this.setCue(c, true, ward.r.id, !castable(sv, p.mana), ward.half); continue; }
      if (c.lit) {
        c.hold -= SCAN;
        if (c.hold <= 0 || flush) this.setCue(c, false, '', false, '');
        else if (sv) this.setCue(c, true, c.id, !castable(sv, p.mana), c.ward);
      }
    }
    this.rankCues();
  }
  /** "Which slot do I press now": among the lit, castable slots the best one (a ward it can break now, else a reaction
   *  with its own effect on the most enemies) is the bright one with "×n"; the others stay lit but quieter. */
  private rankCues(): void {
    let top = -1, lit = 0;
    for (let k = 0; k < this.cues.length; k++) {
      const c = this.cues[k]; if (!c.lit) continue; lit++;
      if (!c.dim && (top < 0 || c.score > this.cues[top].score)) top = k;
    }
    // the aim preview looks at the actual area under the cursor: when it names a slot, that slot is the bright one
    // (the slot cue and the label never disagree about which button to press)
    const ap = this.aimPick;
    if (ap && this.cues[ap.slot]?.lit && !this.cues[ap.slot].dim) { top = ap.slot; this.cues[top].n = affected(ap.r, ap.n); }
    for (let k = 0; k < this.cues.length; k++) {
      const c = this.cues[k];
      // 2 top among several · 1 the only lit one · 0 secondary · -1 not lit
      const st = !c.lit ? -1 : k === top ? (lit > 1 ? 2 : 1) : lit > 1 ? 0 : -1;
      if (st !== c.top) { c.top = st; c.root.classList.toggle('rx-top', st === 2); c.root.classList.toggle('rx-sub', st === 0); }
      const txt = st >= 1 && c.n > 1 ? t('rx.count', { n: c.n }) : '';
      if (txt !== c.numTxt) { c.numTxt = txt; c.num.textContent = txt; }
    }
  }
  /** bit 1: spell (at its level) leaves the reaction's status · bit 2: its hits set the reaction off. */
  private supplies(sv: SpellSlotView, r: ReactionInfo): number {
    const key = `${sv.id}|${sv.level}|${r.id}`;
    let v = this.supCache.get(key);
    if (v === undefined) {
      v = (leaves(spellStatuses(sv.id, sv.level), r.status) ? 1 : 0) | (triggers(sv.id, r) ? 2 : 0);
      this.supCache.set(key, v);
    }
    return v;
  }
  /** The warded elite in reach whose ward this slot helps break: the element half when the elite already carries the
   *  status (one hit breaks it), else the status half, else the element half. */
  private wardFor(sv: SpellSlotView, slot: number, e: EnemyStore, x: number, z: number, r: number): { r: ReactionInfo; half: 'status' | 'element'; ready: boolean } | null {
    if (!e.ward) return null;
    let best: { r: ReactionInfo; half: 'status' | 'element'; ready: boolean } | null = null;
    for (const w of this.wards) {
      if (!w.on || w.broke > 0 || w.i < 0) continue;
      const dx = e.x[w.i] - x, dz = e.z[w.i] - z;
      if (dx * dx + dz * dz > r * r) continue;
      const info = wardInfo(w.w); if (!info) continue;
      const sup = this.supplies(sv, info);
      if (!sup) continue;
      if (sup & 2 && readyOn(e, w.i, info, slot)) return { r: info, half: 'element', ready: true };
      if (!best) best = { r: info, half: sup & 1 ? 'status' : 'element', ready: false };
    }
    return best;
  }

  private stillQualifies(spell: string, rid: string, e: EnemyStore, x: number, z: number, r: number, slot: number): boolean {
    const info = reactionInfo(rid); if (!info) return false;
    const l = triggerList(spell); if (!l.includes(info)) return false;
    const N = Math.min(e.count, 600), r2 = r * r;
    for (let i = 0; i < N; i++) {
      if (e.state[i] !== ALIVE || e.ally?.[i]) continue;
      const dx = e.x[i] - x, dz = e.z[i] - z;
      if (dx * dx + dz * dz <= r2 && readyOn(e, i, info, slot)) return true;
    }
    return false;
  }
  private setCue(c: SlotCue, on: boolean, id: string, dim: boolean, ward: '' | 'status' | 'element' | string): void {
    if (on !== c.lit) { c.lit = on; c.root.classList.toggle('rx', on); }
    if (dim !== c.dim) { c.dim = dim; c.root.classList.toggle('rx-dim', dim); }
    if (id !== c.id || ward !== c.ward) {
      c.id = id; c.ward = ward;
      c.root.classList.toggle('rx-ward', !!ward);
      const info = id ? reactionInfo(id) : undefined;
      if (info) {
        // ward cue: the chip shows the half THIS spell supplies; detonation cue: the status it would consume
        const st = statusEmblem(info.status);
        const elHalf = ward === 'element';
        c.chip.innerHTML = elHalf ? elementEmblem(info.element) : st.icon;
        c.root.style.setProperty('--rxc', elHalf ? elUi(info.element === 'heavy' ? 'earth' : info.element) : st.color);
        c.root.dataset.rx = id;
      } else { c.chip.innerHTML = ''; c.root.style.removeProperty('--rxc'); delete c.root.dataset.rx; }
    }
  }

  // ── elite wards ─────────────────────────────────────────────────────────────────────────────────────────────────
  /** Which elites are warded (few): bind markers to them; markers in their break moment are left alone. */
  private scanWards(e: EnemyStore): void {
    const ward = e.ward;
    for (const w of this.wards) {
      if (!w.on || w.broke > 0) continue;
      if (!ward || w.i >= e.count || e.id[w.i] !== w.id || ward[w.i] !== w.w || e.state[w.i] !== ALIVE) this.hideWard(w);
    }
    if (!ward) return;
    const N = Math.min(e.count, 600);
    for (let i = 0; i < N; i++) {
      if (!ward[i] || e.state[i] !== ALIVE) continue;
      if (this.wards.some((w) => w.on && w.i === i && w.id === e.id[i])) continue;
      const w = this.wards.find((m) => !m.on); if (!w) break;
      w.i = i; w.id = e.id[i]; w.w = ward[i]; w.on = true; w.broke = 0;
      w.el.classList.add('on'); w.el.classList.remove('broke');
    }
    // halves the build can supply are bright, the rest faded (the player sees what to bring)
    const spells = this.lastSpells;
    for (const w of this.wards) {
      if (!w.on || w.broke > 0) continue;
      const info = wardInfo(w.w); if (!info) { this.hideWard(w); continue; }
      let sup = 0;
      for (const sv of spells) if (sv) sup |= this.supplies(sv, info);
      const sig = `${info.id}|${sup}`;
      if (sig === w.sig) continue;
      w.sig = sig;
      const st = statusEmblem(info.status);
      w.st.innerHTML = st.icon; w.st.style.color = st.color; w.st.classList.toggle('own', !!(sup & 1));
      w.elm.innerHTML = elementEmblem(info.element); w.elm.classList.toggle('own', !!(sup & 2));
      w.el.style.setProperty('--rxc', elUi(info.element === 'heavy' ? 'earth' : info.element));
      w.el.style.setProperty('--rxs', st.color);
    }
  }
  private lastSpells: Array<SpellSlotView | null> = [];
  private hideWard(w: WardMark): void { w.on = false; w.broke = 0; w.i = -1; w.id = -1; w.sig = ''; w.el.classList.remove('on', 'broke'); }
  private placeWards(dt: number, e: EnemyStore, w2s: WorldToScreen | null, hidden: boolean): void {
    for (const w of this.wards) {
      if (!w.on) continue;
      if (w.broke > 0) { w.broke -= dt; if (w.broke <= 0) { this.hideWard(w); continue; } }
      // follow the elite while its slot still holds it (a break can coincide with its death)
      if (w.i >= 0 && w.i < e.count && e.id[w.i] === w.id) {
        w.x = e.x[w.i]; w.z = e.z[w.i];
        w.y = e.y[w.i] + Math.max(2.3, e.radius[w.i] * 2.4) * Math.max(1, e.scale[w.i] * 0.8) + 0.5;
      } else if (w.broke <= 0) { this.hideWard(w); continue; }
      if (!w2s || hidden) { w.el.style.opacity = '0'; continue; }
      w2s(w.x, w.y, w.z, this.tmp);
      if (!this.tmp.visible) { w.el.style.opacity = '0'; continue; }
      w.el.style.opacity = '';
      // yield to the aim label: a badge whose box would sit under it moves up above the label (both stay readable)
      let ty = this.tmp.y;
      if (this.aimOn) {
        const ax = this.mouse.x + 22, ay = this.mouse.y - 34, aw = this.aimW || 160, ah = 30, bw = 76, bh = 34;
        if (this.tmp.x + bw / 2 > ax && this.tmp.x - bw / 2 < ax + aw && ty > ay && ty - bh < ay + ah) ty = ay - 4;
      }
      w.el.style.transform = `translate(${this.tmp.x.toFixed(1)}px, ${ty.toFixed(1)}px)`;
    }
  }
  /** `wardBreak` at an elite → its marker plays the break moment (or one appears there if it was not shown). */
  private wardBroke(ev: Extract<SimEvent, { t: 'reaction' }>, e: EnemyStore | null): void {
    let best: WardMark | null = null, bd = 9;
    for (const w of this.wards) {
      if (!w.on || w.broke > 0) continue;
      const dx = w.x - ev.x, dz = w.z - ev.z, d2 = dx * dx + dz * dz;
      if (d2 < bd) { bd = d2; best = w; }
    }
    if (!best) {
      best = this.wards.find((w) => !w.on) ?? null; if (!best) return;
      best.on = true; best.i = -1; best.id = -1; best.x = ev.x; best.y = ev.y + 2.8; best.z = ev.z;
      best.st.innerHTML = ''; best.elm.innerHTML = '';
      if (e) for (let i = 0; i < e.count; i++) { const dx = e.x[i] - ev.x, dz = e.z[i] - ev.z; if (dx * dx + dz * dz < 0.25) { best.i = i; best.id = e.id[i]; break; } }
    }
    best.broke = WARD_BROKE; best.w = 0; best.sig = '';
    best.el.classList.add('on'); best.el.classList.remove('broke'); void best.el.offsetWidth; best.el.classList.add('broke');
    this.flush = true;
  }

  // ── aim preview ─────────────────────────────────────────────────────────────────────────────────────────────────
  /** Held slot → its preview. Nothing held → the ready, lit slot whose area at the cursor reacts with the most enemies,
   *  with its key ("[Q] 습윤 → 전도 방전 ×6"): tap spells fire on press, so the useful moment is BEFORE the press. */
  private updateAim(dt: number, sim: SimApi, w2s: WorldToScreen | null, hidden: boolean): void {
    this.aimT -= dt;
    if (this.aimT <= 0) {
      this.aimT = 0.08;
      this.aimPick = null;
      const spells = sim.player.spells;
      if (w2s && !hidden && this.mouse.x >= 0 && this.cursorGround(sim.player.x, sim.player.y, sim.player.z, w2s)) {
        const held = this.held.length ? this.held[this.held.length - 1] : -1;
        const cand = held >= 0 ? [held] : this.cues.map((c, k) => (c.lit && !c.dim ? k : -1)).filter((k) => k >= 0);
        for (const k of cand) {
          const sv = spells[k];
          if (!sv || sv.auto || sv.cooldown > 0) continue;
          const res = this.aimHits(sv, k, sim);
          // a reaction with its own effect (has an event: 전도 방전, 과부하 …) beats a quiet hit modifier (증발); then more enemies
          if (res && (!this.aimPick || rank(res.r, res.n) > rank(this.aimPick.r, this.aimPick.n))) this.aimPick = { slot: k, r: res.r, n: res.n };
        }
      }
      this.rankCues();
    }
    if (this.aimPick && (sim.player.spells[this.aimPick.slot]?.cooldown ?? 0) > 0) {
      this.aimPick = null; this.showAim(false);
    }
    const pick = this.aimPick;
    if (pick) {
      this.aimHold = 0.25;
      const text = `${pick.slot}|${pick.r.id}|${pick.n}`;
      if (text !== this.aimSig) {
        this.aimSig = text;
        const em = statusEmblem(pick.r.status);
        this.aim.replaceChildren(
          h('span', 'rxa-key key', { text: this.keys[pick.slot] ?? '' }),
          h('span', 'rxa-ico', { html: em.icon, style: `color:${em.color}` }),
          h('span', 'rxa-t', { text: t('rx.aim', { status: statusShortName(pick.r.status), name: reactionName(pick.r.id) }) }),
          h('span', 'rxa-n num', { text: affected(pick.r, pick.n) > 1 ? t('rx.count', { n: affected(pick.r, pick.n) }) : '' }),
        );
        this.aim.style.setProperty('--rxc', em.color);
        this.aimW = 0;
      }
      this.showAim(true);
      if (!this.aimW) this.aimW = this.aim.offsetWidth;
    } else if (this.aimOn) {
      this.aimHold -= dt;
      if (this.aimHold <= 0) this.showAim(false);
    }
    if (this.aimOn) this.aim.style.transform = `translate(${(this.mouse.x + 22).toFixed(0)}px, ${(this.mouse.y - 34).toFixed(0)}px)`;
  }
  private showAim(on: boolean): void { if (on !== this.aimOn) { this.aimOn = on; this.aim.classList.toggle('on', on); if (!on) this.aimSig = ''; } }

  /** Enemies the held spell would hit (approximate area) that it would react with: best reaction + how many. */
  private aimHits(sv: SpellSlotView, slot: number, sim: SimApi): { r: ReactionInfo; n: number } | null {
    const p = sim.player, e = sim.enemies;
    const l = triggerList(sv.id); if (!l.length) return null;
    const range = sv.range ?? SPELLS[sv.id]?.range ?? 10;
    const shape = sv.shape ?? (sv.aim === 'point' ? 'circle' : sv.aim === 'none' ? 'self' : 'line');
    const ax = this.aw.x - p.x, az = this.aw.z - p.z;
    const len = Math.hypot(ax, az) || 1;
    const dx = ax / len, dz = az / len;
    let cx = p.x, cz = p.z, rad = 0;
    if (shape === 'circle') {
      const d = Math.min(len, range); cx = p.x + dx * d; cz = p.z + dz * d; rad = Math.max(1.5, sv.aoe || 2);
    } else if (shape === 'self') rad = sv.aoe || range;
    const halfW = shape === 'beam' ? 1.2 : 1.6, cosCone = Math.cos((35 * Math.PI) / 180);
    let best = 1e9, n = 0;
    const N = Math.min(e.count, 600);
    for (let i = 0; i < N; i++) {
      if (e.state[i] !== ALIVE || e.ally?.[i]) continue;
      const ex = e.x[i], ez = e.z[i];
      if (shape === 'circle' || shape === 'self') {
        const ux = ex - cx, uz = ez - cz; if (ux * ux + uz * uz > rad * rad) continue;
      } else {
        const ux = ex - p.x, uz = ez - p.z, along = ux * dx + uz * dz;
        if (along < 0 || along > range) continue;
        if (shape === 'cone') { const d = Math.hypot(ux, uz); if (d > 0.5 && along / d < cosCone) continue; }
        else if (Math.abs(ux * dz - uz * dx) > halfW + e.radius[i]) continue;
      }
      for (let j = 0; j < l.length && j <= best; j++) {
        if (!readyOn(e, i, l[j], slot)) continue;
        if (j < best) { best = j; n = 0; }
        n++; break;
      }
    }
    return best < 1e9 ? { r: l[best], n } : null;
  }
  /** Ground point under the cursor (y = the player's height): Newton steps on the world→screen projection. */
  private cursorGround(px: number, py: number, pz: number, w2s: WorldToScreen): boolean {
    let x = px, z = pz;
    for (let it = 0; it < 3; it++) {
      w2s(x, py, z, this.tmp); w2s(x + 1, py, z, this.ta); w2s(x, py, z + 1, this.tb);
      const j00 = this.ta.x - this.tmp.x, j01 = this.tb.x - this.tmp.x, j10 = this.ta.y - this.tmp.y, j11 = this.tb.y - this.tmp.y;
      const det = j00 * j11 - j01 * j10;
      if (Math.abs(det) < 1e-6) return false;
      const ex = this.mouse.x - this.tmp.x, ey = this.mouse.y - this.tmp.y;
      let ddx = (j11 * ex - j01 * ey) / det, ddz = (-j10 * ex + j00 * ey) / det;
      const m = Math.hypot(ddx, ddz); if (m > 60) { ddx *= 60 / m; ddz *= 60 / m; }
      x += ddx; z += ddz;
      if (m < 0.05) break;
    }
    this.aw.x = x; this.aw.z = z;
    return true;
  }

  // ── reaction events ─────────────────────────────────────────────────────────────────────────────────────────────
  /** A `reaction` event. The event has no target list, so "how many enemies it reached" = living enemies within the
   *  event's radius (capped by the rule's maxTargets + the struck one; radius 0 → 1), distinct per label. */
  onReaction(e: Extract<SimEvent, { t: 'reaction' }>, store: EnemyStore | null, showRecipe = true): void {
    const kind = e.kind;
    if (kind === 'wardBreak') { this.wardBroke(e, store); return; }
    this.flush = true; this.aimT = 0;          // statuses were consumed: the cue / aim must not keep showing them
    // minor (§9.9: evaporate, up to 4 a second): no crowd label, no feed line; only its first discovery teaches
    if (e.minor) {
      if (!this.seenRun.has(kind)) { this.seenRun.add(kind); if (showRecipe && reactionInfo(kind) && !this.ever.has(kind)) this.queue.push(kind); }
      return;
    }
    // enemies affected: the sim's count (struck + crowd + spread); without it, a radius estimate
    const cnt = typeof e.count === 'number' && e.count > 0 ? e.count : 0;
    const reached = cnt ? NO_IDS : this.reached(e, store);
    const n1 = cnt || Math.max(1, reached.length);
    const first = !this.seenRun.has(kind);
    if (first) { this.seenRun.add(kind); if (showRecipe && reactionInfo(kind)) this.queue.push(kind); }
    // crowd label: merge into a live one of the same kind nearby
    let lab: Label | null = null;
    for (const l of this.labels) {
      if (!l.on || l.kind !== kind || l.age > MERGE_T) continue;
      const dx = l.x - e.x, dz = l.z - e.z;
      if (dx * dx + dz * dz <= MERGE_R2) { lab = l; break; }
    }
    if (lab) {
      lab.x = (lab.x * lab.ev + e.x) / (lab.ev + 1); lab.z = (lab.z * lab.ev + e.z) / (lab.ev + 1); lab.ev++;
      if (cnt) lab.n += cnt;                  // each burst consumed its statuses: counts add up
      else { for (const id of reached) lab.ids.add(id); lab.n = Math.max(lab.ids.size, lab.ev); }
      lab.life = Math.max(lab.life, lab.age + 0.8);
    } else {
      lab = this.labels.find((l) => !l.on) ?? this.labels.reduce((a, b) => (a.age > b.age ? a : b));
      lab.kind = kind; lab.x = e.x; lab.y = e.y; lab.z = e.z; lab.ev = 1; lab.ids.clear(); for (const id of reached) lab.ids.add(id);
      lab.n = n1; lab.age = 0; lab.life = LABEL_LIFE; lab.on = true; lab.text = '';
      lab.el.classList.add('on'); lab.el.classList.toggle('first', first);
      const info = reactionInfo(kind);
      lab.el.style.setProperty('--rxc', info ? elUi(info.element === 'heavy' ? 'earth' : info.element) : '#ffd36a');
    }
    const txt = lab.n > 1 ? `${reactionName(kind)} ${t('rx.count', { n: lab.n })}` : reactionName(kind);
    if (txt !== lab.text) { lab.text = txt; lab.el.textContent = txt; }
    // feed
    let it = this.items.find((x) => x.kind === kind && x.age < FEED_MERGE);
    // feed: enemies affected when the sim says (same number as the label); else reactions (times)
    const add = cnt || 1;
    if (it) { it.n += add; it.age = 0; it.num.textContent = t('rx.count', { n: it.n }); this.feed.prepend(it.el); this.items.splice(this.items.indexOf(it), 1); this.items.unshift(it); }
    else {
      const info = reactionInfo(kind);
      const num = h('span', 'rxf-n num');
      const el = h('div', 'rxf', null, h('span', 'rxf-ico', { html: info ? elementEmblem(info.element) : '' }), h('span', 'rxf-t', { text: reactionName(kind) }), num);
      it = { el, num, kind, n: add, age: 0 };
      if (add > 1) num.textContent = t('rx.count', { n: add });
      this.items.unshift(it); this.feed.prepend(el);
      while (this.items.length > FEED_MAX) this.items.pop()!.el.remove();
    }
  }

  private reachedIds: number[] = [];
  private reached(e: Extract<SimEvent, { t: 'reaction' }>, store: EnemyStore | null): number[] {
    const out = this.reachedIds; out.length = 0;
    if (!store) return out;
    const info = reactionInfo(e.kind);
    const cap = info && info.rule >= 0 ? REACTIONS[info.rule].maxTargets + 1 : 1;
    const r = Math.max(1.2, e.radius), r2 = r * r;
    let bi = -1, bd = 1e9;
    for (let i = 0; i < store.count; i++) {
      if (store.ally?.[i]) continue;          // Dying enemies count too (the reaction may have just killed them)
      const dx = store.x[i] - e.x, dz = store.z[i] - e.z, d2 = dx * dx + dz * dz;
      if (d2 < bd) { bd = d2; bi = i; }
      if (e.radius > 0.5 && d2 <= r2 && out.length < cap) out.push(store.id[i]);
    }
    if (!out.length && bi >= 0) out.push(store.id[bi]);
    return out;
  }

  private showLearn(kind: string): void {
    const info = reactionInfo(kind); if (!info) return;
    const fresh = !this.ever.has(kind);
    this.ever.add(kind);
    const st = statusEmblem(info.status);
    const trig = info.element === 'heavy' ? 'earth' : info.element;
    const card = h('div', 'rxl', { style: `--rxc:${elUi(trig)}` },
      h('div', 'rxl-k', { text: t(fresh ? 'rx.learnNew' : 'rx.learn') }),
      h('div', 'rxl-r', null,
        h('span', 'rxl-em', { html: st.icon, style: `color:${st.color}` }), h('span', 'rxl-w', { text: statusNeedName(info.status) }),
        h('b', 'rxl-op', { text: '+' }),
        h('span', 'rxl-em', { html: elementEmblem(info.element) }), h('span', 'rxl-w', { text: triggerName(info.element) }),
        h('b', 'rxl-op', { text: '→' }),
        h('span', 'rxl-n', { text: reactionName(kind) })),
      h('div', 'rxl-d', { text: reactionDesc(kind) }));
    this.learn.replaceChildren(card);
    this.learn.classList.remove('on'); void this.learn.offsetWidth; this.learn.classList.add('on');
    this.learnT = LEARN_T;
  }
}

const NO_IDS: number[] = [];
/** REACTIONS index + 1 → the reaction that breaks the ward. */
const wardInfo = (w: number): ReactionInfo | undefined => (w > 0 && REACTIONS[w - 1] ? reactionInfo(REACTIONS[w - 1].id) : undefined);
/** Enemies a reaction is expected to affect when `n` enemies in reach qualify: crowd reactions (§9.6) detonate the
 *  whole statused crowd; the others reach at most their maxTargets (evaporate / crystalConduct … = 1). */
const affected = (r: ReactionInfo, n: number): number => {
  const rule = r.rule >= 0 ? REACTIONS[r.rule] : undefined;
  return !rule || (rule as { crowd?: boolean }).crowd ? n : Math.min(n, Math.max(1, rule.maxTargets));
};
/** "Which press is best": more enemies affected first; a reaction with its own effect beats a quiet modifier. */
const rank = (r: ReactionInfo, n: number): number => affected(r, n) * 10 + (r.rule >= 0 && !REACTIONS[r.rule].event ? 0 : 5);

/** Could this slot be cast right now (not on cooldown, enough mana for its start cost)? */
function castable(sv: SpellSlotView, mana: number | undefined): boolean {
  if (sv.cooldown > 0.05) return false;
  const cost = sv.manaCost ?? 0;
  return !(cost > 0 && mana !== undefined && mana < cost);
}
