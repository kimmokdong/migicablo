// 대해일 · 해일 진화. 물벽 하나가 전진하며 적을 쓸고 최대 사거리에서 한 번 무너진다.
// 같은 경로로 낮은 역류가 돌아오며 다시 피해를 주고 웅덩이를 남긴다.
// tidalWave.data[2] = 0 전진, 2 역류. 1은 기본 해일의 두 번째 파도에만 사용한다.
import { wave } from './tidalWave';
import type { SpellBehaviour } from '../common';

export const greatTsunami: SpellBehaviour = {
  kind: 'greatTsunami',
  cast(ctx, slot, p, t) {
    wave(ctx, slot, p, t.dx, t.dz, false);
  },
};
