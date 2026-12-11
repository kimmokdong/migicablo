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
import type { SimApi, SimEvent, SpellSlotView, EnemyStore } from '../sim/api';
import type { WorldToScreen } from './damageNumbers';
import { SPELLS } from '../data/spells/index';
import { REACTIONS } from '../data/reactions';
import { BIND } from '../core/bindings';
import { h, elUi } from './dom';
import { t } from '../i18n/index';
import { saveStore } from './saveStore';
import {
  reactionInfo, reactionName, reactionDesc, statusShortName, statusNeedName, triggerName, triggerList, enemyHas,
  scanDetonatable, type DetonateScan, type ReactionInfo,
} from './reactionInfo';
import { elementEmblem, statusEmblem } from './elementArt';
import './rx.css';

const SCAN = 0.15, HOLD = 0.6, SLOTS = 5;
const MERGE_T = 0.6, MERGE_R2 = 10 * 10, LABEL_LIFE = 1.15, LABELS = 8;
const FEED_MAX = 4, FEED_MERGE = 3, FEED_LIFE = 4.5;
const LEARN_T = 6;
const ALIVE = 1;

interface SlotCue { root: HTMLElement; chip: HTMLElement; lit: boolean; hold: number; id: string; dim: boolean }
interface Label { el: HTMLElement; kind: string; x: number; y: number; z: number; n: number; ev: number; ids: Set<number>; age: number; life: number; on: boolean; text: string }
interface FeedItem { el: HTMLElement; num: HTMLElement; kind: string; n: number; age: number }

export class ReactionHud {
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
  /** key labels of the five slots (the HUD's, follows rebinding) */
  keys: string[] = [];
  private tmp = { x: 0, y: 0, visible: false }; private ta = { x: 0, y: 0, visible: false }; private tb = { x: 0, y: 0, visible: false };
  private aw = { x: 0, z: 0 };

  constructor(slotRoots: HTMLElement[]) {
    for (const root of slotRoots) {
      const chip = h('i', 'rxchip');
      (root.querySelector('.sd-wrap') ?? root).append(chip);
      this.cues.push({ root, chip, lit: false, hold: 0, id: '', dim: false });
    }
    this.layer = h('div', 'rx-labels');
    for (let i = 0; i < LABELS; i++) { const el = h('div', 'rxw'); this.layer.append(el); this.labels.push({ el, kind: '', x: 0, y: 0, z: 0, n: 0, ev: 0, ids: new Set(), age: 0, life: 0, on: false, text: '' }); }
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
    for (const c of this.cues) this.setCue(c, false, '', false);
    for (const l of this.labels) { l.on = false; l.el.classList.remove('on'); }
    for (const it of this.items) it.el.remove();
    this.items.length = 0; this.held.length = 0; this.showAim(false);
  }

  // ── per frame ───────────────────────────────────────────────────────────────────────────────────────────────────
  update(dt: number, sim: SimApi, w2s: WorldToScreen | null, hudHidden: boolean): void {
    if (this.enabled && !sim.pendingOffer) {
      this.scanT -= dt;
      if (this.scanT <= 0) { this.scanT = SCAN; this.scanSlots(sim); }
      this.updateAim(dt, sim, w2s, hudHidden);
    } else { if (!this.enabled) for (const c of this.cues) if (c.lit) this.setCue(c, false, '', false); this.showAim(false); }
    // labels
    for (const l of this.labels) {
      if (!l.on) continue;
      l.age += dt;
      if (l.age >= l.life || !w2s) { l.on = false; l.el.classList.remove('on'); continue; }
      w2s(l.x, l.y + 3.4, l.z, this.tmp);
      if (!this.tmp.visible) { l.el.style.opacity = '0'; continue; }
      const k = l.age / l.life;
      l.el.style.opacity = (k < 0.75 ? 1 : 1 - (k - 0.75) / 0.25).toFixed(2);
      l.el.style.transform = `translate(${this.tmp.x.toFixed(1)}px, ${(this.tmp.y - l.age * 22).toFixed(1)}px)`;
    }
    // feed
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.age += dt;
      if (it.age >= FEED_LIFE) { it.el.remove(); this.items.splice(i, 1); continue; }
      it.el.style.opacity = (it.age < FEED_LIFE - 1 ? 1 : FEED_LIFE - it.age).toFixed(2);
    }
    // first-time card
    if (this.learnT > 0) { this.learnT -= sim.pendingOffer ? 0 : dt; if (this.learnT <= 0) this.learn.classList.remove('on'); }
    if (this.learnT <= 0 && this.queue.length && !sim.pendingOffer) this.showLearn(this.queue.shift()!);
  }

  private scanSlots(sim: SimApi): void {
    const p = sim.player, spells = p.spells;
    const req = this.req; req.length = SLOTS;
    for (let k = 0; k < SLOTS; k++) {
      const sv = spells[k];
      if (!sv) { req[k] = null; continue; }
      const def = SPELLS[sv.id];
      const r = Math.max(2, (sv.range ?? def?.range ?? 10) + (sv.aoe ?? 0));
      const q = req[k] ?? { id: '', x: 0, z: 0, r: 0 };
      q.id = sv.id; q.x = p.x; q.z = p.z; q.r = r; req[k] = q;
    }
    scanDetonatable(req, sim.enemies, this.res);
    for (let k = 0; k < SLOTS && k < this.cues.length; k++) {
      const c = this.cues[k], hit = this.res[k], sv = spells[k];
      if (hit && sv) {
        c.hold = HOLD;
        // keep the shown reaction while it still qualifies (no flicker between two possible reactions)
        const id = c.lit && c.id && c.id !== hit.id && this.stillQualifies(sv.id, c.id, sim.enemies, p.x, p.z, req[k]!.r) ? c.id : hit.id;
        this.setCue(c, true, id, !castable(sv, p.mana));
      } else if (c.lit) {
        c.hold -= SCAN;
        if (c.hold <= 0) this.setCue(c, false, '', false);
        else if (sv) this.setCue(c, true, c.id, !castable(sv, p.mana));
      }
    }
  }
  private stillQualifies(spell: string, rid: string, e: EnemyStore, x: number, z: number, r: number): boolean {
    const info = reactionInfo(rid); if (!info) return false;
    const l = triggerList(spell); if (!l.includes(info)) return false;
    const N = Math.min(e.count, 600), r2 = r * r;
    for (let i = 0; i < N; i++) {
      if (e.state[i] !== ALIVE || e.ally?.[i]) continue;
      const dx = e.x[i] - x, dz = e.z[i] - z;
      if (dx * dx + dz * dz <= r2 && enemyHas(e, i, info.status)) return true;
    }
    return false;
  }
  private setCue(c: SlotCue, on: boolean, id: string, dim: boolean): void {
    if (on !== c.lit) { c.lit = on; c.root.classList.toggle('rx', on); }
    if (dim !== c.dim) { c.dim = dim; c.root.classList.toggle('rx-dim', dim); }
    if (id !== c.id) {
      c.id = id;
      const info = id ? reactionInfo(id) : undefined;
      if (info) {
        const st = statusEmblem(info.status);
        c.chip.innerHTML = st.icon;
        c.root.style.setProperty('--rxc', st.color);
        c.root.dataset.rx = id;
      } else { c.chip.innerHTML = ''; c.root.style.removeProperty('--rxc'); delete c.root.dataset.rx; }
    }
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
          if (!sv || sv.auto) continue;
          const res = this.aimHits(sv, sim);
          // a reaction with its own effect (has an event: 전도 방전, 과부하 …) beats a quiet hit modifier (증발); then more enemies
          if (res && (!this.aimPick || rank(res.r, res.n) > rank(this.aimPick.r, this.aimPick.n))) this.aimPick = { slot: k, r: res.r, n: res.n };
        }
      }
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
          h('span', 'rxa-n num', { text: pick.n > 1 ? t('rx.count', { n: pick.n }) : '' }),
        );
        this.aim.style.setProperty('--rxc', em.color);
      }
      this.showAim(true);
    } else if (this.aimOn) {
      this.aimHold -= dt;
      if (this.aimHold <= 0) this.showAim(false);
    }
    if (this.aimOn) this.aim.style.transform = `translate(${(this.mouse.x + 22).toFixed(0)}px, ${(this.mouse.y - 34).toFixed(0)}px)`;
  }
  private showAim(on: boolean): void { if (on !== this.aimOn) { this.aimOn = on; this.aim.classList.toggle('on', on); if (!on) this.aimSig = ''; } }

  /** Enemies the held spell would hit (approximate area) that it would react with: best reaction + how many. */
  private aimHits(sv: SpellSlotView, sim: SimApi): { r: ReactionInfo; n: number } | null {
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
        if (!enemyHas(e, i, l[j].status)) continue;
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
  onReaction(e: Extract<SimEvent, { t: 'reaction' }>, store: EnemyStore | null): void {
    const kind = e.kind;
    const reached = this.reached(e, store);
    const first = !this.seenRun.has(kind);
    if (first) { this.seenRun.add(kind); if (reactionInfo(kind)) this.queue.push(kind); }
    // crowd label: merge into a live one of the same kind nearby
    let lab: Label | null = null;
    for (const l of this.labels) {
      if (!l.on || l.kind !== kind || l.age > MERGE_T) continue;
      const dx = l.x - e.x, dz = l.z - e.z;
      if (dx * dx + dz * dz <= MERGE_R2) { lab = l; break; }
    }
    if (lab) {
      lab.x = (lab.x * lab.ev + e.x) / (lab.ev + 1); lab.z = (lab.z * lab.ev + e.z) / (lab.ev + 1); lab.ev++;
      for (const id of reached) lab.ids.add(id);
      lab.n = Math.max(lab.ids.size, lab.ev);
      lab.life = Math.max(lab.life, lab.age + 0.8);
    } else {
      lab = this.labels.find((l) => !l.on) ?? this.labels.reduce((a, b) => (a.age > b.age ? a : b));
      lab.kind = kind; lab.x = e.x; lab.y = e.y; lab.z = e.z; lab.ev = 1; lab.ids.clear(); for (const id of reached) lab.ids.add(id);
      lab.n = Math.max(1, lab.ids.size); lab.age = 0; lab.life = LABEL_LIFE; lab.on = true; lab.text = '';
      lab.el.classList.add('on'); lab.el.classList.toggle('first', first);
      const info = reactionInfo(kind);
      lab.el.style.setProperty('--rxc', info ? elUi(info.element === 'heavy' ? 'earth' : info.element) : '#ffd36a');
    }
    const txt = lab.n > 1 ? `${reactionName(kind)} ${t('rx.count', { n: lab.n })}` : reactionName(kind);
    if (txt !== lab.text) { lab.text = txt; lab.el.textContent = txt; }
    // feed
    let it = this.items.find((x) => x.kind === kind && x.age < FEED_MERGE);
    const add = 1;   // feed counts reactions (times); the world label counts the enemies one burst reached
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

const rank = (r: ReactionInfo, n: number): number => (r.rule >= 0 && !REACTIONS[r.rule].event ? 0 : 1000) + n;

/** Could this slot be cast right now (not on cooldown, enough mana for its start cost)? */
function castable(sv: SpellSlotView, mana: number | undefined): boolean {
  if (sv.cooldown > 0.05) return false;
  const cost = sv.manaCost ?? 0;
  return !(cost > 0 && mana !== undefined && mana < cost);
}
