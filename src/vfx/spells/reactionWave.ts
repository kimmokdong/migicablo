import { REACTION_VISUAL_TARGETS } from '../../data/reactions';

// 최초 피격 대상은 다른 적에게 향하는 연결선에 포함하지 않는다.
export const MAX_LINKS = REACTION_VISUAL_TARGETS - 1;

// 낮은 설정은 후처리 광원이 없다. 중심선을 굵게 유지하면서 부가 효과 수만 줄인다.
const FULL = { width: 0.13, richLinks: 6, soloArcs: 5, splashes: 5, pieces: 6, clouds: 6, pops: 18 };
const LOW = { width: 0.16, richLinks: 2, soloArcs: 3, splashes: 2, pieces: 3, clouds: 2, pops: 12 };
const MINIMAL = { width: 0.2, richLinks: 0, soloArcs: 2, splashes: 0, pieces: 1, clouds: 0, pops: 8 };
export function reactionQuality(detail?: 'low' | 'very-low'): Readonly<typeof FULL> {
  return detail === 'very-low' ? MINIMAL : detail === 'low' ? LOW : FULL;
}

export class ReactionWave {
  readonly offsets = new Uint16Array(MAX_LINKS);
  readonly delays = new Float32Array(MAX_LINKS);
  count = 0;

  private insert(offset: number, distance: number): void {
    const delay = Math.fround(Math.min(0.2, 0.022 * distance));
    let i = this.count++;
    while (i > 0 && this.delays[i - 1] > delay) {
      this.offsets[i] = this.offsets[i - 1];
      this.delays[i] = this.delays[i - 1];
      i--;
    }
    this.offsets[i] = offset;
    this.delays[i] = delay;
  }

  // 첫 [id, x, y, z]는 발동 대상이다. 나머지 대상의 적중 연출만 지연한다.
  targets(p: readonly number[], x: number, z: number): void {
    this.count = 0;
    for (let i = 4; i + 3 < p.length && this.count < MAX_LINKS; i += 4) {
      this.insert(i, Math.hypot(p[i + 1] - x, p[i + 3] - z));
    }
  }

  // chain 이벤트의 각 여섯 값이 독립적인 출발점과 도착점 한 쌍이다.
  links(p: readonly number[]): void {
    this.count = 0;
    for (let i = 0; i + 5 < p.length && this.count < MAX_LINKS; i += 6) {
      const distance = Math.hypot(p[i + 3] - p[i], p[i + 5] - p[i + 2]);
      if (distance > 0.01) this.insert(i, distance);
    }
  }
}
