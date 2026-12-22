import { SealRoute } from './sealRoute';
// Round minimap on a <canvas>. The land mask (WorldData.walk) is rasterised ONCE into an offscreen canvas; the
// exploration fog is a low-res mask grown from the player position. Redraws at ~20 Hz; north-up, player-centred.
// Object marks come from sim.poiViews() every redraw (no event bookkeeping) and use the same emblems as the HUD; each
// visible mark has an invisible DOM hit target (`hitLayer`) so hovering it opens the shared tooltip for that object.
import type { WorldData } from '../world/types';
import type { RunMemo } from './runSave';
import type { SimApi, PoiView } from '../sim/api';
import type { TipContent } from './tooltip';
import { setTip } from './tooltip';
import { t } from '../i18n/index';
import { ARENA_COLORS, arenaEscorts, arenaHint, arenaMatches, arenaName, arenaWarden } from './sealGuide';
import { poiViewsOf, poiEmblemImage, poiEmblem, poiName, poiGives, poiReason, poiStateLabel, kindColor } from './poiInfo';

const EXPLORE_CELL = 4;          // metres per fog cell
const REVEAL_R = 38;             // 지형을 밝히는 반경
const REWARD_REVEAL_R = 26;      // 가까이 탐색한 보상만 아이콘으로 표시
const VIEW_R = 72;               // metres from centre to the map edge

export class Minimap {
  readonly route = new SealRoute();
  readonly goal = document.createElement('div');
  readonly arrow = document.createElement('div');
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private land: HTMLCanvasElement | null = null;
  private fog: HTMLCanvasElement | null = null;
  private fogCtx: CanvasRenderingContext2D | null = null;
  private fogBits: Uint8Array = new Uint8Array(0);
  private fogN = 0;
  private tmp: HTMLCanvasElement;
  private world: WorldData | null = null;
  private acc = 0;
  private px = -1;
  /** invisible hover targets over the marks (positioned in % of the map) */
  readonly hitLayer: HTMLElement;
  private hits: HTMLElement[] = [];
  private hitPoi: number[] = [];
  private sim: SimApi | null = null;
  private revealed = new Set<number>();
  private exploredCells = 0;
  private walkableFogCells = 1;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d')!;
    this.tmp = document.createElement('canvas');
    this.hitLayer = document.createElement('div');
    this.hitLayer.className = 'mm-hits';
  }

  bind(world: WorldData): void {
    this.world = world;
    this.route.select(world); this.goal.className = 'route-goal'; this.arrow.className = 'route-arrow';
    this.arrow.hidden = true; this.goal.textContent = '';
    const n = world.cells;
    // land raster: 1 px per cell
    const land = document.createElement('canvas');
    land.width = n; land.height = n;
    const lc = land.getContext('2d')!;
    const img = lc.createImageData(n, n);
    const d = img.data;
    for (let i = 0; i < n * n; i++) {
      const w = world.walk[i];
      const s = world.surface ? world.surface[i] : 0;
      let r = 0, g = 0, b = 0, a = 0;
      if (w === 1) {
        // warm parchment-stone, grass a touch olive, water blue, rune gold
        if (s === 3) { r = 88; g = 90; b = 66; }
        else if (s === 6) { r = 58; g = 92; b = 112; }
        else if (s === 7) { r = 104; g = 84; b = 128; }
        else if (s === 8) { r = 150; g = 122; b = 78; }
        else { r = 104; g = 94; b = 86; }
        a = 235;
      } else if (w === 2) { r = 44; g = 38; b = 40; a = 240; }
      const o = i * 4; d[o] = r; d[o + 1] = g; d[o + 2] = b; d[o + 3] = a;
    }
    lc.putImageData(img, 0, 0);
    // soft coast edge
    const blur = document.createElement('canvas');
    blur.width = n; blur.height = n;
    const bc = blur.getContext('2d')!;
    bc.filter = 'blur(0.6px)';
    bc.drawImage(land, 0, 0);
    this.land = blur;
    // fog
    this.fogN = Math.ceil((n * world.cell) / EXPLORE_CELL);
    this.fog = document.createElement('canvas');
    this.fog.width = this.fogN; this.fog.height = this.fogN;
    this.fogCtx = this.fog.getContext('2d')!;
    this.fogBits = new Uint8Array(this.fogN * this.fogN);
    this.exploredCells = 0;
    let walkFog = 0;
    for (let fz = 0; fz < this.fogN; fz++) for (let fx = 0; fx < this.fogN; fx++) {
      const cx = Math.min(n - 1, Math.floor(((fx + 0.5) * EXPLORE_CELL) / world.cell));
      const cz = Math.min(n - 1, Math.floor(((fz + 0.5) * EXPLORE_CELL) / world.cell));
      if (world.walk[cz * n + cx] === 1) walkFog++;
    }
    this.walkableFogCells = Math.max(1, walkFog);
    this.revealed.clear();
    for (const p of world.pois) {
      // seals and the core are always marked (§3: "first Seal visible on minimap"); others appear when explored
      if (p.kind === 'seal' || p.kind === 'core' || p.kind === 'start') this.revealed.add(p.id);
    }
  }

  revealPoi(id: number): void { this.revealed.add(id); }
  /** 이어하기에 저장하는, 밝혀진 지도와 발견한 장소. */
  get memo(): Pick<RunMemo, 'fog' | 'revealed'> { return { fog: this.fogBits.join(''), revealed: [...this.revealed] }; }
  restore(memo: Pick<RunMemo, 'fog' | 'revealed'>): void {
    const half = this.world ? (this.world.cells * this.world.cell) / 2 : 0;
    for (let i = 0; i < memo.fog.length; i++) if (memo.fog[i] === '1') {
      this.explore((i % this.fogN + .5) * EXPLORE_CELL - half, (Math.floor(i / this.fogN) + .5) * EXPLORE_CELL - half, EXPLORE_CELL / 2);
    }
    for (const id of memo.revealed) this.revealed.add(id);
  }
  /** Reveal a disc of the map (echo tablets). */
  reveal(x: number, z: number, r: number): void { this.explore(x, z, r); }
  /** Fraction 0..1 of walkable land explored (presentation estimate). */
  get exploredPct(): number { return this.exploredCells / this.walkableFogCells; }

  private explore(x: number, z: number, r: number, poiRadius = r): void {
    const w = this.world; if (!w || !this.fogCtx) return;
    const half = (w.cells * w.cell) / 2;
    const fx0 = Math.floor((x + half - r) / EXPLORE_CELL), fx1 = Math.floor((x + half + r) / EXPLORE_CELL);
    const fz0 = Math.floor((z + half - r) / EXPLORE_CELL), fz1 = Math.floor((z + half + r) / EXPLORE_CELL);
    const r2 = (r / EXPLORE_CELL) ** 2;
    const cx = (x + half) / EXPLORE_CELL, cz = (z + half) / EXPLORE_CELL;
    for (let fz = Math.max(0, fz0); fz <= Math.min(this.fogN - 1, fz1); fz++) {
      for (let fx = Math.max(0, fx0); fx <= Math.min(this.fogN - 1, fx1); fx++) {
        const dx = fx + 0.5 - cx, dz = fz + 0.5 - cz;
        if (dx * dx + dz * dz > r2) continue;
        const i = fz * this.fogN + fx;
        if (this.fogBits[i]) continue;
        this.fogBits[i] = 1;
        const ccx = Math.min(w.cells - 1, Math.floor(((fx + 0.5) * EXPLORE_CELL) / w.cell));
        const ccz = Math.min(w.cells - 1, Math.floor(((fz + 0.5) * EXPLORE_CELL) / w.cell));
        if (w.walk[ccz * w.cells + ccx] === 1) this.exploredCells++;
        this.fogCtx.fillStyle = '#fff';
        this.fogCtx.fillRect(fx, fz, 1, 1);
      }
    }
    // 이미 지형이 드러난 곳에서도 보상 발견 거리 안에 들어올 수 있다.
    for (const p of w.pois) {
      if (this.revealed.has(p.id)) continue;
      const dx = p.x - x, dz = p.z - z;
      if (dx * dx + dz * dz <= poiRadius * poiRadius) this.revealed.add(p.id);
    }
  }

  /** Call every frame; redraws at ~20 Hz. `size` = CSS pixel diameter. */
  update(dt: number, sim: SimApi, sizePx: number, showEnemies = true): void {
    const w = this.world; if (!w || !this.land || !this.fog) return;
    this.acc += dt;
    const p = sim.player;
    this.sim = sim;
    this.explore(p.x, p.z, REVEAL_R, REWARD_REVEAL_R);
    if (this.acc < 0.05 && this.px >= 0) return;
    this.acc = 0;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const px = Math.max(32, Math.round(sizePx * dpr));
    if (this.canvas.width !== px) { this.canvas.width = px; this.canvas.height = px; this.tmp.width = px; this.tmp.height = px; }
    this.px = px;
    const c = this.ctx;
    const R = px / 2;
    const scale = R / VIEW_R;                 // px per metre
    const half = (w.cells * w.cell) / 2;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, px, px);
    // background: deep sky
    const bg = c.createRadialGradient(R, R, R * 0.1, R, R, R);
    bg.addColorStop(0, '#1b1426'); bg.addColorStop(1, '#0a0710');
    c.fillStyle = bg;
    c.beginPath(); c.arc(R, R, R, 0, Math.PI * 2); c.fill();
    // explored land: land ∩ fog on tmp
    const t = this.tmp.getContext('2d')!;
    t.setTransform(1, 0, 0, 1, 0, 0);
    t.clearRect(0, 0, px, px);
    t.imageSmoothingEnabled = true;
    const ox = R - (p.x + half) * scale, oz = R - (p.z + half) * scale;
    t.globalCompositeOperation = 'source-over';
    t.drawImage(this.land, ox, oz, w.cells * w.cell * scale, w.cells * w.cell * scale);
    t.globalCompositeOperation = 'destination-in';
    t.filter = `blur(${Math.max(1, Math.round(EXPLORE_CELL * scale * 0.6))}px)`;
    t.drawImage(this.fog, ox, oz, this.fogN * EXPLORE_CELL * scale, this.fogN * EXPLORE_CELL * scale);
    t.filter = 'none';
    t.globalCompositeOperation = 'source-over';
    // unexplored land: faint silhouette so the island shape reads
    c.globalAlpha = 0.16;
    c.drawImage(this.land, ox, oz, w.cells * w.cell * scale, w.cells * w.cell * scale);
    c.globalAlpha = 1;
    c.drawImage(this.tmp, 0, 0);
    // enemies (density dots)
    if (showEnemies) {
      const e = sim.enemies;
      c.fillStyle = 'rgba(255, 70, 110, 0.85)';
      const step = e.count > 300 ? 3 : e.count > 120 ? 2 : 1;
      for (let i = 0; i < e.count; i += step) {
        const sx = R + (e.x[i] - p.x) * scale, sy = R + (e.z[i] - p.z) * scale;
        const dx = sx - R, dy = sy - R;
        if (dx * dx + dy * dy > (R - 3) * (R - 3)) continue;
        const s = e.elite[i] ? 2.6 * dpr : 1.3 * dpr;
        c.fillRect(sx - s / 2, sy - s / 2, s, s);
      }
    }
    // POIs (state from sim.poiViews(): seal idle / channel / paused / done, used = dimmed, core locked / open / boss)
    const views = poiViewsOf(sim, w);
    const iconPx = Math.round(15 * dpr);
    const time = performance.now() / 1000;
    const edges: number[] = [];
    const pending = w.pois.filter((q,k) => q.arena && views[k]?.state !== 'done');
    const distance = (q: {x:number; z:number}) => Math.hypot(q.x-p.x,q.z-p.z);
    const picked = pending.find(q => q.id === this.route.target);
    if (!picked && this.route.target !== -1) this.route.select(w);
    const goal = picked ?? pending.sort((a,b) => distance(a)-distance(b))[0];
    this.goal.textContent = goal && !sim.bossActive ? (picked ? '추적' : '가까운 봉인') + ' · ' + arenaName(goal.arena!.kind) + ' ' + Math.ceil(distance(goal)) + 'm' : '';
    this.arrow.hidden = !picked || distance(picked) < 7 || !!sim.bossActive;
    if (picked && !sim.bossActive) {
      const angle = this.route.draw(c,w,p.x,p.z,R,scale,dpr) ?? Math.atan2(picked.z-p.z,picked.x-p.x);
      this.arrow.style.transform = 'rotate(' + angle + 'rad) translateX(5.8rem)';
    }
    let nh = 0;
    for (let k = 0; k < w.pois.length; k++) {
      const poi = w.pois[k], v = views[k];
      if (!v || !this.revealed.has(poi.id) || poi.kind === 'start') continue;
      const accent = poi.arena ? ARENA_COLORS[poi.arena.kind] : undefined;
      let sx = R + (poi.x - p.x) * scale, sy = R + (poi.z - p.z) * scale;
      const dx = sx - R, dy = sy - R;
      const dist = Math.hypot(dx, dy);
      const edge = R - iconPx * 0.6;
      if (dist > edge) {
        if (poi.kind !== 'seal' && poi.kind !== 'core') continue;
        if (v.state === 'done') continue;
        const e2 = R - 9 * dpr, bearing = Math.atan2(dy, dx);
        let a = bearing;
        for (let step = 1; step < 16 && edges.some(b => Math.cos(b-a) > 0.981); step++)
          a = bearing + (step%2 ? 1 : -1)*Math.ceil(step/2)*0.20;
        edges.push(a);
        sx = R + Math.cos(a) * e2; sy = R + Math.sin(a) * e2;
        this.drawEdgeMarker(c, v, sx, sy, Math.atan2(dy, dx), dpr, time, accent);
        nh = this.placeHit(nh, k, sx, sy, px, 9);
        continue;
      }
      drawPoiMark(c, v.kind, markState(v), v.progress, sx, sy, iconPx, dpr, time, accent);
      nh = this.placeHit(nh, k, sx, sy, px, 11);
    }
    for (let i = nh; i < this.hits.length; i++) if (this.hits[i].style.display !== 'none') this.hits[i].style.display = 'none';
    // player arrow (aim-facing)
    const moving = Math.abs(p.vx) + Math.abs(p.vz) > 0.1;
    const ang = moving ? Math.atan2(p.vx, -p.vz) : Math.atan2(p.aimX || 0, -(p.aimZ || -1));
    c.save();
    c.translate(R, R);
    c.rotate(ang);
    const a = 6.5 * dpr;
    c.beginPath(); c.moveTo(0, -a * 1.35); c.lineTo(a, a); c.lineTo(0, a * 0.45); c.lineTo(-a, a); c.closePath();
    c.fillStyle = '#fff4d0'; c.shadowColor = 'rgba(255, 220, 140, 0.9)'; c.shadowBlur = 6 * dpr; c.fill();
    c.shadowBlur = 0; c.lineWidth = 1 * dpr; c.strokeStyle = '#3a2a10'; c.stroke();
    c.restore();
    // inner vignette
    const vg = c.createRadialGradient(R, R, R * 0.7, R, R, R);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.55)');
    c.fillStyle = vg; c.fillRect(0, 0, px, px);
    // clip circle
    c.globalCompositeOperation = 'destination-in';
    c.fillStyle = '#000';
    c.beginPath(); c.arc(R, R, R, 0, Math.PI * 2); c.fill();
    c.globalCompositeOperation = 'source-over';
  }

  private drawEdgeMarker(c: CanvasRenderingContext2D, v: PoiView, x: number, y: number, ang: number, dpr: number, time: number, accent?: string): void {
    const st = markState(v);
    c.save();
    c.translate(x, y); c.rotate(v.kind === 'seal' ? ang : ang + Math.PI / 4);
    const s = (v.kind === 'core' ? 5 : 4) * dpr;
    c.fillStyle = st === 'idle' && accent ? accent : MARK_COL[st] ?? '#e8d4a0';
    if (st === 'paused') c.globalAlpha = 0.55 + 0.45 * Math.abs(Math.sin(time * 4));
    c.strokeStyle = '#1a1208'; c.lineWidth = 1.2 * dpr;
    c.shadowColor = 'rgba(255,210,120,0.7)'; c.shadowBlur = 4 * dpr;
    c.beginPath();
    if (v.kind === 'seal') {
      c.moveTo(2*s, 0); c.lineTo(-1.6*s,-1.55*s); c.lineTo(-0.7*s,0); c.lineTo(-1.6*s,1.55*s); c.closePath();
      if (v.id === this.route.target) { c.strokeStyle = '#fff3ba'; c.shadowColor = '#ffb822'; }
    } else c.rect(-s, -s, s * 2, s * 2);
    c.fill(); c.stroke();
    if (st === 'done' || st === 'used') { c.shadowBlur = 0; c.fillStyle = '#1a1208'; c.fillRect(-s * 0.4, -s * 0.4, s * 0.8, s * 0.8); }
    c.restore();
  }

  /** Position the i-th invisible hit target (hover → tooltip for that object). */
  private placeHit(i: number, k: number, sx: number, sy: number, px: number, sizeCss: number): number {
    let el = this.hits[i];
    if (!el) {
      el = document.createElement('span'); el.className = 'mm-hit';
      const idx = i;
      setTip(el, () => this.tipFor(this.hitPoi[idx]));
      this.hitLayer.append(el); this.hits.push(el); this.hitPoi.push(-1);
    }
    this.hitPoi[i] = k;
    const l = `${((sx / px) * 100).toFixed(2)}%`, tp = `${((sy / px) * 100).toFixed(2)}%`;
    if (el.style.left !== l) el.style.left = l;
    if (el.style.top !== tp) el.style.top = tp;
    const wpx = `${sizeCss}px`; if (el.style.width !== wpx) { el.style.width = wpx; el.style.height = wpx; }
    if (el.style.display === 'none') el.style.display = '';
    return i + 1;
  }
  private tipFor(k: number): TipContent | null {
    const sim = this.sim, w = this.world; if (!w || k < 0) return null;
    const v = poiViewsOf(sim, w)[k]; if (!v) return null;
    const ctx = { sim, world: w };
    const reason = poiReason(v, ctx);
    const body = [poiGives(v, ctx)];
    const arena = w.pois[k].arena?.kind;
    if (arena && v.state !== 'done') {
      body.unshift(arenaHint(arena), t('arena.escorts', { names: arenaEscorts(arena) }), arenaWarden(arena));
      const spells = arenaMatches(arena, sim);
      if (spells) body.push(t('arena.match', { spells }));
    }
    if (v.kind === 'seal' && (v.state === 'channel' || v.state === 'paused')) body.push(t('objective.time', { cur: Math.floor(v.secondsTotal - v.secondsLeft), total: Math.round(v.secondsTotal) }));
    const p = sim?.player;
    const d = p ? Math.round(Math.hypot(v.x - p.x, v.z - p.z)) : 0;
    return {
      kicker: poiStateLabel(v), title: arena ? arenaName(arena) : poiName(v.kind), icon: poiEmblem(v.kind), accent: arena ? ARENA_COLORS[arena] : kindColor(v.kind), body,
      // the reason only where the body does not already say it (locked core: the body names the missing seals)
      foot: [v.kind !== 'core' && v.kind !== 'seal' ? reason : '', p ? t('poi.distance', { n: d }) : ''].filter(Boolean).join(' · ') || undefined,
    };
  }
}

/** Mark state on the map (one word per visual). */
export type MarkState = 'idle' | 'channel' | 'paused' | 'done' | 'used' | 'locked' | 'open' | 'boss' | 'empty';
export function markState(v: Pick<PoiView, 'kind' | 'state' | 'usable'>): MarkState {
  if (v.state === 'idle' && !v.usable) return 'empty';
  return v.state;
}
const MARK_COL: Partial<Record<MarkState, string>> = {
  idle: '#e8d4a0', channel: '#fff3c4', paused: '#ff9a52', done: '#ffd36a', used: '#6f6759', locked: '#9a8cb8', open: '#ffb648', boss: '#ff5d7a',
};

/** Draw one object mark (emblem + state ring). Shared by the minimap and the legend so they always match. */
export function drawPoiMark(c: CanvasRenderingContext2D, kind: string, st: MarkState, progress: number, x: number, y: number, s: number, dpr: number, time: number, accent?: string): void {
  const img = poiEmblemImage(kind);
  const ready = img.complete && img.naturalWidth > 0;
  const r = s * 0.62;
  c.save();
  const dim = st === 'used';
  // backing disc
  c.fillStyle = st === 'done' ? 'rgba(70,52,16,0.85)' : 'rgba(8,6,12,0.72)';
  c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
  // ring by state
  const ring = (col: string, w: number, a0 = 0, a1 = Math.PI * 2, alpha = 1): void => {
    c.globalAlpha = alpha; c.strokeStyle = col; c.lineWidth = w * dpr;
    c.beginPath(); c.arc(x, y, r, a0 - Math.PI / 2, a1 - Math.PI / 2); c.stroke(); c.globalAlpha = 1;
  };
  if (kind === 'seal') {
    if (st === 'idle') ring(accent ?? '#c9a45c', accent ? 2 : 1.2, 0, Math.PI * 2, 0.9);
    else if (st === 'channel' || st === 'paused') {
      ring('rgba(0,0,0,0.75)', 2.4);
      const col = st === 'channel' ? '#fff3c4' : '#ff9a52';
      const a = st === 'paused' ? 0.55 + 0.45 * Math.abs(Math.sin(time * 4)) : 1;
      if (st === 'channel') { c.shadowColor = '#ffd36a'; c.shadowBlur = (6 + 4 * Math.sin(time * 5)) * dpr; }
      ring(col, 2.4, 0, Math.max(0.15, progress) * Math.PI * 2, a);
      c.shadowBlur = 0;
    } else if (st === 'done') ring('#ffd36a', 2);
  } else if (kind === 'core') {
    if (st === 'open') { c.shadowColor = '#ffb648'; c.shadowBlur = (6 + 4 * Math.sin(time * 4)) * dpr; ring('#ffb648', 2.2); c.shadowBlur = 0; }
    else if (st === 'boss') ring('#ff5d7a', 2.2);
    else ring('#9a8cb8', 1.2, 0, Math.PI * 2, 0.9);
  } else if (st === 'locked') ring('#ff956c', 1.6);
  else if (st === 'empty') ring('#8e8372', 1, 0, Math.PI * 2, 0.8);
  else if (!dim) ring(kindColor(kind), 1, 0, Math.PI * 2, 0.7);
  // emblem
  if (ready) {
    if (dim) { c.globalAlpha = 0.62; c.filter = 'grayscale(1) brightness(0.85)'; }
    else if (st === 'locked' || st === 'empty') { c.globalAlpha = 0.8; c.filter = 'saturate(0.45) brightness(0.85)'; }
    const e = s * 1.02;
    c.drawImage(img, x - e / 2, y - e / 2, e, e);
    c.filter = 'none'; c.globalAlpha = 1;
  }
  // corner badges: done = tick, locked = padlock
  const bx = x + r * 0.78, by = y + r * 0.78, br = Math.max(2.6 * dpr, s * 0.24);
  if (st === 'done' && kind === 'seal') {
    c.fillStyle = '#ffd36a'; c.strokeStyle = '#1a1208'; c.lineWidth = 1 * dpr;
    c.beginPath(); c.arc(bx, by, br, 0, Math.PI * 2); c.fill(); c.stroke();
    c.strokeStyle = '#1a1208'; c.lineWidth = 1.3 * dpr; c.lineCap = 'round';
    c.beginPath(); c.moveTo(bx - br * 0.5, by); c.lineTo(bx - br * 0.1, by + br * 0.42); c.lineTo(bx + br * 0.55, by - br * 0.4); c.stroke();
  } else if (st === 'locked') {
    c.fillStyle = '#1a1208'; c.beginPath(); c.arc(bx, by, br, 0, Math.PI * 2); c.fill();
    c.strokeStyle = '#cbbfe0'; c.lineWidth = 1 * dpr;
    c.beginPath(); c.arc(bx, by - br * 0.15, br * 0.36, Math.PI, 0); c.stroke();
    c.fillStyle = '#cbbfe0'; c.fillRect(bx - br * 0.5, by - br * 0.12, br, br * 0.62);
  } else if (st === 'paused') {
    c.fillStyle = '#ff9a52'; c.beginPath(); c.arc(bx, by, br, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#1a1208'; c.fillRect(bx - br * 0.42, by - br * 0.45, br * 0.28, br * 0.9); c.fillRect(bx + br * 0.14, by - br * 0.45, br * 0.28, br * 0.9);
  }
  c.restore();
}
