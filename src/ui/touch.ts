import type { SpellSlotView } from '../sim/api';

// 화면 너비만으로 판단하면 작은 PC 창에 가상 패드가 나타난다.
export const touchDevice = typeof matchMedia === 'function' &&
  (matchMedia('(pointer: coarse)').matches ||
    (navigator.maxTouchPoints > 0 && matchMedia('(hover: none)').matches));
export const portrait = touchDevice ? matchMedia('(orientation: portrait)') : null;

type Press = {
  slot: number; x: number; y: number; start: number; repeat: boolean;
  range: number; dx: number; dy: number; fired: boolean;
};

/** 화면 기준 벡터. 오른쪽과 아래가 양수이며, 이동과 주문은 각각의 손가락을 추적한다. */
export class TouchInput {
  moveX = 0;
  moveY = 0;
  private moving?: number;
  dash?: { x: number; y: number };
  private outer = false;
  private lastX = 0;
  private lastY = 0;
  private againUntil = -1;
  private presses = new Map<number, Press>();
  private released = new Map<number, Press>();
  cast = 0;
  aim?: Press;

  move(id: number, x: number, y: number, radius: number, now = performance.now()): boolean {
    if (this.moving !== undefined && this.moving !== id) return false;
    this.moving = id;
    const d = Math.hypot(x, y);
    const scale = d < 5 ? 0 : Math.min(1, (d - 5) / radius) / d;
    this.moveX = x * scale;
    this.moveY = y * scale;
    // 바깥쪽을 따라 돌리는 평상시 방향 전환은 대시로 세지 않는다.
    // 처음 밀고 손을 떼거나 중앙으로 당긴 뒤 같은 방향(±35도)으로 한 번 더 민다.
    if (d <= radius * .35) this.center(now);
    if (d >= radius * .8) {
      const nx = x / d, ny = y / d;
      if (!this.outer && now <= this.againUntil && nx * this.lastX + ny * this.lastY >= .82) {
        this.dash = { x: nx, y: ny };
      }
      this.outer = true;
      this.lastX = nx; this.lastY = ny;
    }
    return true;
  }

  private center(now: number) {
    if (this.outer) this.againUntil = now + 260;
    this.outer = false;
  }

  press(id: number, slot: number, spell: SpellSlotView, x: number, y: number, now: number) {
    this.presses.set(id, {
      slot, x, y, start: now, fired: false, dx: 0, dy: 0,
      repeat: spell.input === 'rapid' || spell.input === 'channel',
      range: spell.aim === 'none' ? 0 : spell.range || 12,
    });
  }

  drag(id: number, x: number, y: number) {
    const p = this.presses.get(id);
    if (!p) return;
    const dx = x - p.x, dy = y - p.y, d = Math.hypot(dx, dy);
    // 8px 안쪽은 손떨림으로 보고 시뮬레이터의 가까운 적 조준을 사용한다.
    const scale = d <= 8 ? 0 : p.range * Math.min(1, (d - 8) / 54) / d;
    p.dx = dx * scale;
    p.dy = dy * scale;
  }

  release(id: number, cancelled: boolean, now = performance.now()) {
    if (this.moving === id) {
      this.center(now);
      if (cancelled) { this.againUntil = -1; this.dash = undefined; }
      this.moving = undefined;
      this.moveX = this.moveY = 0;
    }
    const p = this.presses.get(id);
    if (p && !cancelled && !p.fired) this.released.set(p.slot, p);
    this.presses.delete(id);
  }

  // 단발·지속은 손을 뗄 때 확정한다. 연사·집중은 첫 드래그 또는 꾹 누른 순간부터 유지한다.
  sample(now: number) {
    this.cast = 0;
    this.aim = undefined;
    for (const p of this.presses.values()) {
      if (p.dx || p.dy) this.aim = p;
      if (p.repeat && (p.fired || p.dx || p.dy || now - p.start >= 95)) this.cast |= 1 << p.slot;
    }
    for (const p of this.released.values()) {
      this.cast |= 1 << p.slot;
      if (p.dx || p.dy) this.aim = p;
    }
  }

  // 120Hz 화면이나 첫 여정의 감속 중에는 시뮬레이션이 한 번도 진행되지 않는 프레임이 있다.
  stepped() {
    this.dash = undefined;
    this.released.clear();
    for (const p of this.presses.values()) if (p.repeat && (this.cast & (1 << p.slot))) p.fired = true;
  }

  clear() {
    this.dash = undefined;
    this.outer = false;
    this.againUntil = -1;
    this.moving = this.aim = undefined;
    this.moveX = this.moveY = this.cast = 0;
    this.presses.clear();
    this.released.clear();
  }
}
