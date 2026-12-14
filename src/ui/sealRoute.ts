import { colliderMask } from '../world/generator/grid';
import { Walk, cellIndex, type WorldData } from '../world/types';

// 선택 시 한 번만 역방향으로 길을 찾는다. 낭떠러지를 대각선으로 가로지르지 않는다.
export class SealRoute {
  target = -1;
  private next = new Int32Array(0);

  select(w: WorldData, poi?: { id: number; x: number; z: number }): void {
    this.target = poi?.id ?? -1;
    if (!poi) return;
    const n = w.cells, next = this.next = new Int32Array(w.walk.length).fill(-1);
    const blocked = colliderMask({n, half:n/2, walk:w.walk, colliders:w.colliders}, .35);
    const open = (i:number) => w.walk[i] === Walk.Open && !blocked[i];
    const queue = new Int32Array(next.length);
    let start = cellIndex(w, poi.x, poi.z);
    if (!open(start)) {
      let min = Infinity;
      for (let i = 0; i < next.length; i++) if (open(i)) {
        const d = Math.abs(i % n - start % n) + Math.abs(Math.floor(i / n) - Math.floor(start / n));
        if (d < min) { min = d; queue[0] = i; }
      }
      if (min === Infinity) return;
      start = queue[0];
    }
    next[start] = start; queue[0] = start;
    let count = 1;
    const offsets = [1, -1, n, -n, n+1, n-1, -n+1, -n-1];
    for (let head = 0; head < count; head++) {
      const i = queue[head];
      for (const d of offsets) {
        const j = i + d;
        if (next[j] !== -1 || !open(j) || Math.abs(j % n - i % n) > 1) continue;
        const side = j % n - i % n;
        if (side && Math.abs(d) > 1 && (!open(i+side) || !open(j-side))) continue;
        next[j] = i; queue[count++] = j;
      }
    }
  }

  draw(c: CanvasRenderingContext2D, w: WorldData, x: number, z: number, r: number, scale: number, dpr: number) {
    let i = cellIndex(w, x, z), angle: number | undefined;
    if (this.target < 0 || i < 0 || !(this.next[i] >= 0)) return;
    c.save(); c.beginPath(); c.moveTo(r, r);
    while (this.next[i] !== i) {
      i = this.next[i];
      const dx = (i % w.cells + 0.5 - w.cells / 2) * w.cell - x;
      const dz = (Math.floor(i / w.cells) + 0.5 - w.cells / 2) * w.cell - z;
      c.lineTo(r + dx * scale, r + dz * scale);
      const length = Math.hypot(dx, dz);
      if (length > 4 && angle === undefined) angle = Math.atan2(dz, dx);
      if (length * scale > r) break;
    }
    c.setLineDash([3*dpr, 2*dpr]); c.lineWidth = 1.7*dpr; c.strokeStyle = '#ffe498'; c.stroke(); c.restore();
    return angle;
  }
}
