// 지각 변동. 한 차례의 본진과 여진은 각각 하나의 명중 기록을 공유한다.
// 대지 송곳 5레벨의 네 번째 시전을 계승한다. 십자 단층이 먼저 열리고 대각선이 따라간다.
// spireTelegraph.data[0..5] = 예고 시간, 중심 반경, 방향 수, 간격, 진행 간격(초), 대각선 지연.
// data[6..13] = 방향별 마지막 유효 거리, [14..21] = 방향각, [22] = 본진에서 여진까지 시간.
// stoneSpire.data[3..5] = 끝 돌무더기, 단층 위 순번(0이면 중심 또는 고리), 강화 시전 여부.
import { isVoid } from '../../worldQuery';
import { weatherMul } from '../../environment';
import { CAST, rot, spawnSpellFx, V, type SpellBehaviour } from '../common';
import { spire } from './stoneSpires';

const ERUPT_T = 0.3;
const STEP_T = 0.05;

export const tectonicShift: SpellBehaviour = {
  kind: 'tectonicShift',
  cast(ctx, slot, p, t) {
    const x0 = t.x, z0 = t.z;
    if (isVoid(ctx, x0, z0)) return;
    const wm = weatherMul(ctx, 'earthDamage');
    const r = (p.radius ?? 3) * CAST.area;
    const delay = p.delay ?? 0.45;
    const star = !!p.starEvery && (slot.castCount + 1) % p.starEvery === 0;
    const rays = star ? 8 : p.cross ? 4 : 2;
    const extraDelay = star ? 0.08 : 0;
    const len = ((p.lineLen ?? 6) + (star ? 2.6 : 0)) * CAST.area, spacing = p.spacing ?? 1.3;
    const count = Math.max(1, Math.floor(len / spacing));
    const lastDelay = delay + 0.08 + extraDelay + count * STEP_T;
    const after = p.aftershock ? lastDelay + 0.5 : 0;
    const life = (d: number) => Math.max(d, after) + ERUPT_T + 0.05;
    const tel = spawnSpellFx(ctx, slot, { kind: 'spireTelegraph', x: x0, y: 0, z: z0, dx: t.dx, dz: t.dz, radius: len, life: delay, dmg: 0, phase: 0 });
    tel?.data.set([delay, r, rays, spacing, STEP_T, extraDelay]);
    const lead = spire(ctx, slot, x0, z0, t.dx, t.dz, r, p.dmg * wm, delay, after, life(lastDelay), false, 0, null, -1);
    if (tel) tel.data[22] = after ? after - delay : 0;
    if (!lead) return;
    lead.data[5] = Number(star);
    const li = lead.n[2];
    let idx = 1;
    const lr = (p.lineR ?? 1.1) * CAST.area, ld = (p.lineDmg ?? p.dmg * 0.45) * wm;
    for (let arm = 0; arm < rays; arm++) {
      const diagonal = star && arm >= 4;
      const angle = diagonal ? (arm - 4 + 0.5) * Math.PI / 2 : arm * (Math.PI * 2 / Math.min(4, rays));
      rot(t.dx, t.dz, angle, V);
      const dx = V.x, dz = V.z;
      if (tel) tel.data[14 + arm] = Math.atan2(dx, dz);
      for (let k = 1; k <= count; k++) {
        const d = r * 0.6 + k * spacing;
        const x = x0 + dx * d, z = z0 + dz * d;
        if (isVoid(ctx, x, z)) break;
        const dl = delay + 0.08 + k * STEP_T + (diagonal ? extraDelay : 0);
        const f = spire(ctx, slot, x, z, dx, dz, lr, ld, dl, after, life(dl), false, idx++, lead, li);
        if (!f) break;
        if (k === count && p.rubble) f.data[3] = 1;
        f.data[4] = k; f.data[5] = Number(star);
        if (tel) tel.data[6 + arm] = d;
      }
    }
    const ringN = p.ring ?? 0;
    if (ringN > 0) {
      const rr = (p.ringR ?? 1.1) * CAST.area, rd = r + rr * 0.6;
      for (let k = 0; k < ringN; k++) {
        rot(t.dx, t.dz, (k + 0.5) * (Math.PI * 2 / ringN), V);
        const x = x0 + V.x * rd, z = z0 + V.z * rd;
        if (isVoid(ctx, x, z)) continue;
        spire(ctx, slot, x, z, V.x, V.z, rr, (p.ringDmg ?? ld) * wm, delay + 0.08, after, life(delay + 0.08), false, idx++, lead, li);
      }
    }
  },
};
