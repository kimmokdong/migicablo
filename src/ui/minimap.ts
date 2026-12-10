// Round minimap on a <canvas>. The land mask (WorldData.walk) is rasterised ONCE into an offscreen canvas; the
// exploration fog is a low-res mask grown from the player position. Redraws at ~20 Hz; north-up, player-centred.
import type { WorldData, Poi } from '../world/types';
import type { SimApi } from '../sim/api';
import { poiIcon, iconImage } from './icons';

const EXPLORE_CELL = 4;          // metres per fog cell
const REVEAL_R = 38;             // metres revealed around the player
const VIEW_R = 72;               // metres from centre to the map edge

export type PoiState = 'hidden' | 'idle' | 'active' | 'done' | 'used';

export class Minimap {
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
  private poiState = new Map<number, PoiState>();
  private revealed = new Set<number>();
  private exploredCells = 0;
  private walkableFogCells = 1;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d')!;
    this.tmp = document.createElement('canvas');
  }

  bind(world: WorldData): void {
    this.world = world;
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
    this.poiState.clear();
    this.revealed.clear();
    for (const p of world.pois) {
      // seals and the core are always marked (§3: "first Seal visible on minimap"); others appear when explored
      if (p.kind === 'seal' || p.kind === 'core' || p.kind === 'start') this.revealed.add(p.id);
    }
  }

  setPoiState(id: number, s: PoiState): void { this.poiState.set(id, s); }
  revealPoi(id: number): void { this.revealed.add(id); }
  /** Reveal a disc of the map (echo tablets). */
  reveal(x: number, z: number, r: number): void { this.explore(x, z, r); }
  /** Fraction 0..1 of walkable land explored (presentation estimate). */
  get exploredPct(): number { return this.exploredCells / this.walkableFogCells; }

  private explore(x: number, z: number, r: number): void {
    const w = this.world; if (!w || !this.fogCtx) return;
    const half = (w.cells * w.cell) / 2;
    const fx0 = Math.floor((x + half - r) / EXPLORE_CELL), fx1 = Math.floor((x + half + r) / EXPLORE_CELL);
    const fz0 = Math.floor((z + half - r) / EXPLORE_CELL), fz1 = Math.floor((z + half + r) / EXPLORE_CELL);
    const r2 = (r / EXPLORE_CELL) ** 2;
    const cx = (x + half) / EXPLORE_CELL, cz = (z + half) / EXPLORE_CELL;
    let changed = false;
    for (let fz = Math.max(0, fz0); fz <= Math.min(this.fogN - 1, fz1); fz++) {
      for (let fx = Math.max(0, fx0); fx <= Math.min(this.fogN - 1, fx1); fx++) {
        const dx = fx + 0.5 - cx, dz = fz + 0.5 - cz;
        if (dx * dx + dz * dz > r2) continue;
        const i = fz * this.fogN + fx;
        if (this.fogBits[i]) continue;
        this.fogBits[i] = 1; changed = true;
        const ccx = Math.min(w.cells - 1, Math.floor(((fx + 0.5) * EXPLORE_CELL) / w.cell));
        const ccz = Math.min(w.cells - 1, Math.floor(((fz + 0.5) * EXPLORE_CELL) / w.cell));
        if (w.walk[ccz * w.cells + ccx] === 1) this.exploredCells++;
        this.fogCtx.fillStyle = '#fff';
        this.fogCtx.fillRect(fx, fz, 1, 1);
      }
    }
    if (changed) {
      for (const p of w.pois) {
        if (this.revealed.has(p.id)) continue;
        const dx = p.x - x, dz = p.z - z;
        if (dx * dx + dz * dz < r * r) this.revealed.add(p.id);
      }
    }
  }

  /** Call every frame; redraws at ~20 Hz. `size` = CSS pixel diameter. */
  update(dt: number, sim: SimApi, sizePx: number, showEnemies = true): void {
    const w = this.world; if (!w || !this.land || !this.fog) return;
    this.acc += dt;
    const p = sim.player;
    this.explore(p.x, p.z, REVEAL_R);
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
    // POIs
    const iconPx = Math.round(15 * dpr);
    for (const poi of w.pois) {
      if (!this.revealed.has(poi.id) || poi.kind === 'start') continue;
      const st = this.poiState.get(poi.id) ?? 'idle';
      let sx = R + (poi.x - p.x) * scale, sy = R + (poi.z - p.z) * scale;
      const dx = sx - R, dy = sy - R;
      const dist = Math.hypot(dx, dy);
      const edge = R - iconPx * 0.6;
      const off = dist > edge;
      if (off) {
        if (poi.kind !== 'seal' && poi.kind !== 'core') continue;
        const e2 = R - 7 * dpr;
        sx = R + (dx / dist) * e2; sy = R + (dy / dist) * e2;
        this.drawEdgeMarker(c, poi.kind, st, sx, sy, Math.atan2(dy, dx), dpr);
        continue;
      }
      this.drawPoi(c, poi, st, sx, sy, off ? iconPx * 0.8 : iconPx, off);
    }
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

  private drawEdgeMarker(c: CanvasRenderingContext2D, kind: string, st: PoiState, x: number, y: number, ang: number, dpr: number): void {
    c.save();
    c.translate(x, y); c.rotate(ang + Math.PI / 4);
    const s = (kind === 'core' ? 5 : 4) * dpr;
    c.fillStyle = kind === 'core' ? '#ffb648' : st === 'done' ? '#ffd36a' : '#e8d4a0';
    c.strokeStyle = '#1a1208'; c.lineWidth = 1.2 * dpr;
    c.shadowColor = 'rgba(255,210,120,0.7)'; c.shadowBlur = 4 * dpr;
    c.beginPath(); c.rect(-s, -s, s * 2, s * 2); c.fill(); c.stroke();
    if (st === 'done') { c.fillStyle = '#fff6d0'; c.fillRect(-s * 0.4, -s * 0.4, s * 0.8, s * 0.8); }
    c.restore();
  }

  private drawPoi(c: CanvasRenderingContext2D, poi: Poi, st: PoiState, x: number, y: number, s: number, off: boolean): void {
    let col = '#f2e9d8';
    if (poi.kind === 'seal') col = st === 'done' ? '#ffd36a' : st === 'active' ? '#fff3c4' : '#c9a45c';
    else if (poi.kind === 'core') col = st === 'active' || st === 'done' ? '#ffb648' : '#b09ad0';
    else if (poi.kind === 'cursedAltar') col = '#d77bff';
    else if (poi.kind === 'spring') col = '#8fd8ff';
    else if (poi.kind === 'crucible') col = '#ffb070';
    if (st === 'used') col = '#6f6759';
    const key = `mm:${poi.kind}:${col}`;
    const img = iconImage(key, poiIcon(poi.kind, { color: col, accent: col }));
    if (!img.complete || img.naturalWidth === 0) return;
    c.save();
    if (poi.kind === 'seal' && st === 'active') { c.shadowColor = '#ffd36a'; c.shadowBlur = 10; }
    c.globalAlpha = off ? 0.85 : 1;
    // dark backing disc for legibility
    c.fillStyle = 'rgba(8,6,12,0.7)';
    c.beginPath(); c.arc(x, y, s * 0.62, 0, Math.PI * 2); c.fill();
    c.drawImage(img, x - s / 2, y - s / 2, s, s);
    c.restore();
  }
}
