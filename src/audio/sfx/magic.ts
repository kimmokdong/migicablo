// 원소별 발사·충돌 질감. 원본과 구간 편집은 tools/audio/build_magic.py에서 관리한다.
import { ELEMENT_IDS, type ElementId } from '../../data/elements';
import { E, type Layer, type Recipe } from '../synth/layers';
import clips from './magicClips.json';

type Clip = keyof typeof clips;
type Accent = { clip: Clip; gain: number; at: number; rate: number };
const sound = (clip: Clip, gain: number, at = 0, rate = 1): Accent => ({ clip, gain, at, rate });

const elements: Record<ElementId, { cast: Accent; impact: Accent }> = {
  fire:      { cast: sound('flare', 0.86),             impact: sound('blast', 1.45) },
  water:     { cast: sound('wave', 0.78, 0, 1.12),     impact: sound('wash', 0.98) },
  ice:       { cast: sound('frost', 0.74, 0, 1.15),    impact: sound('shards', 1.05) },
  lightning: { cast: sound('zap', 0.9, 0, 1.06),       impact: sound('bolt', 1.42, 0.025) },
  poison:    { cast: sound('venom', 0.89, 0, 1.08),    impact: sound('acid', 0.98, 0.01, 0.84) },
  wind:      { cast: sound('cut', 0.29, 0, 0.94),      impact: sound('buffet', 0.6) },
  earth:     { cast: sound('stone', 0.95, 0, 0.79),    impact: sound('rubble', 0.84, 0.02, 0.82) },
  light:     { cast: sound('halo', 0.79, 0, 1.08),     impact: sound('radiance', 0.82) },
  dark:      { cast: sound('drain', 0.46, 0, 1.03),    impact: sound('curse', 1.17, 0.1, 0.82) },
  gravity:   { cast: sound('warp', 0.93, 0, 0.98),     impact: sound('collapse', 1.2, 0, 1.12) },
};

// 반응은 선행 상태와 기폭음을 수십 ms씩 엇갈리게 한다. 자주 터지는 증발은 짧고 가볍게.
const accents: Record<string, Accent[]> = {
  'rx.shatter': [sound('crack', 1.3, 0, 0.82), sound('glass', 0.97, 0.064)],
  'rx.toxicDetonation': [sound('bubble', 0.75, 0, 0.72), sound('blast', 1.4, 0.065, 0.87)],
  'rx.conductiveSurge': [sound('splash', 1.1), sound('zap', 1.28, 0.055, 0.96)],
  'rx.flashFreeze': [sound('wash', 0.54, 0, 1.4), sound('shards', 0.85, 0.075, 1.2)],
  'rx.steamBurst': [sound('wash', 0.9), sound('gust', 0.78, 0.03, 1.36)],
  'rx.purgingFlare': [sound('dispel', 0.71), sound('radiance', 0.8, 0.16)],
  'rx.gravitySlam': [sound('pulse', 1.1, 0.105, 0.78), sound('rubble', 0.94, 0.15, 0.76)],
  'rx.overload': [sound('charge', 1.03, 0, 1.42), sound('flame', 1.04, 0.05, 1.15)],
  'rx.crystalConduct': [sound('crack', 0.82, 0, 1.13), sound('zap', 0.94, 0.045, 1.22)],
  'rx.thermalCrack': [sound('ignite', 0.69), sound('glass', 1.2, 0.058, 0.81)],
  'rx.crushingSpire': [sound('stone', 1.07, 0, 1.37), sound('rubble', 1.1, 0.09, 1.3)],
  'rx.mudRoot': [sound('splash', 0.62, 0, 0.81), sound('rubble', 0.79, 0.13, 1.42)],
  'rx.refraction': [sound('glass', 0.6, 0, 1.4), sound('halo', 0.57, 0.044, 1.2)],
  'rx.curseDischarge': [sound('drain', 0.59, 0, 1.24), sound('zap', 0.92, 0.11, 0.89)],
  'rx.wildfire': [sound('flame', 0.7), sound('gust', 0.47, 0.14)],
  'rx.windChill': [sound('cut', 0.31, 0, 1.13), sound('frost', 0.41, 0.08, 1.31)],
  'rx.corrosiveSpread': [sound('splash', 0.67), sound('acid', 0.79, 0.045, 1.13)],
  'rx.blight': [sound('venom', 0.75, 0, 1.19), sound('drain', 0.54, 0.09, 1.25)],
  'rx.magnetize': [sound('collapse', 0.58, 0, 1.25), sound('charge', 0.72, 0.1)],
  'rx.evaporate': [sound('splash', 0.32, 0, 1.7)],
  'sig.hellfire.fall': [sound('gust', 0.52, 0.36, 0.79), sound('flare', 0.77, 0.72)],
  'sig.hellfire.impact': [sound('blast', 1.8, 0, 0.69), sound('rubble', 1.18, 0.095, 0.64)],
  'sig.absoluteZero.nova': [sound('crack', 0.95), sound('shards', 1.27, 0.115, 0.71)],
  'sig.thunderstorm.strike': [sound('zap', 1.1), sound('bolt', 1.45, 0.067, 0.71)],
  'sig.infernoTornado.cast': [sound('gust', 0.63, 0, 0.76), sound('flame', 0.98, 0.29, 0.87)],
  'sig.stormDeluge.cast': [sound('wash', 1.14, 0, 0.77), sound('bolt', 1.31, 0.12, 0.88)],
  'sig.emSingularity.cast': [sound('collapse', 1.01), sound('charge', 1.2, 0.17, 0.87)],
  'sig.thermalShock.impact': [sound('flame', 0.89), sound('crack', 1.15, 0.051)],
};

for (const [i, a] of ELEMENT_IDS.entries()) {
  for (const action of ['cast', 'impact'] as const) {
    const x = elements[a][action];
    accents[`${action}.${a}`] = [x];
    accents[`${action}.${a}.big`] = [sound(x.clip, x.gain * 1.14, x.at, x.rate * 0.82)];
    // 융합은 두 원소의 타이밍을 나누고 각 소리의 세기를 줄인다.
    for (const b of ELEMENT_IDS.slice(i + 1)) {
      const y = elements[b][action];
      accents[`pair.${a}+${b}.${action}`] = [
        sound(x.clip, x.gain * 0.65, x.at, x.rate * 0.91),
        sound(y.clip, y.gain * 0.65, y.at + 0.055, y.rate * 0.96),
      ];
    }
  }
}

export const usesMagic = (r: Recipe): boolean => !r.loop && Object.hasOwn(accents, r.id);

// 피크를 맞춘 뒤에도 지속음의 평균 음량이 커지는 조합은 dB 단위로 보정한다.
const trimDb: Record<string, number> = {
  'cast.fire': -1.5, 'cast.fire.big': -1, 'cast.wind': -1, 'cast.wind.big': -1.5,
  'cast.lightning.big': -1, 'impact.earth': -1.5, 'impact.earth.big': -1.5,
  'rx.wildfire': -3, 'rx.windChill': -1.5, 'rx.magnetize': -2.5,
};

export async function loadMagicBank(): Promise<AudioBuffer | null> {
  if (typeof OfflineAudioContext === 'undefined') return null;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(new URL('./magic.flac', import.meta.url), { signal: controller.signal });
    if (!res.ok) throw new Error(String(res.status));
    const ctx = new OfflineAudioContext(1, 1, 32000);
    const bank = await ctx.decodeAudioData(await res.arrayBuffer());
    if (Object.values(clips).some(([start, len]) => start + len > bank.duration * 1000)) throw new Error('truncated magic.flac');
    return bank;
  } catch (e) {
    console.warn('[audio] 마법 샘플을 불러오지 못해 합성음으로 재생합니다.', e);
    return null;
  } finally { clearTimeout(timeout); }
}

/** 기존 레이어 뒤에 추가해 시드로 만든 변형과 전투 중 동시 재생 수를 유지한다. */
export function withMagic(r: Recipe, bank: AudioBuffer | null): Recipe {
  if (!bank || !usesMagic(r)) return r;
  const layers = accents[r.id].map(({ clip, gain, at, rate }): Layer => {
    const [start, length] = clips[clip];
    const span = Math.min(length / (1000 * rate), r.dur - at * 1.06);
    return { k: 'sample', buffer: bank, offset: start / 1000, len: length / 1000,
      g: gain, at, rate, env: E(span * 0.32, 0.001, span * 0.68) };
  });
  return { ...r, peak: (r.peak ?? -3) + (trimDb[r.id] ?? 0), layers: [...r.layers, ...layers] };
}
