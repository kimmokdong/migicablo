export const QUALITY_LEVELS = ['very-low', 'low', 'medium', 'high', 'ultra'] as const;
export type Quality = typeof QUALITY_LEVELS[number];
export type GraphicsMode = 'auto' | Quality;
export function graphicsMode(value: unknown): GraphicsMode {
  if (value === 'new-low') return 'low';
  if (value === 'new-medium') return 'medium';
  return QUALITY_LEVELS.includes(value as Quality) ? value as Quality : 'auto';
}

export function resolutionScale(value: number): number {
  return Number.isFinite(value) ? Math.max(.5, Math.min(1, value)) : 1;
}

// 첫 화면에서만 쓰는 추정치. 이후에는 실제로 게임을 그린 프레임 간격으로 판단한다.
export function initialQuality(threads: number, pixels: number): Quality {
  if (threads > 0 && threads <= 2) return 'very-low';
  return (threads > 0 && threads <= 4) || pixels > 4_000_000 ? 'medium' : 'high';
}

export type GraphicsDevice = 'entry' | 'integrated' | 'standard';

// WebGL이 실제로 선택한 장치를 기준으로 판단한다. 이름이 가려진 경우 프레임 측정을 사용한다.
export function graphicsDevice(renderer: string): GraphicsDevice {
  if (/Intel.*(?:UHD|HD Graphics)|SwiftShader|llvmpipe|Microsoft Basic Render/i.test(renderer)) return 'entry';
  if (/Intel(?!.*Arc)|Radeon(?:\(TM\))? (?:Vega |\d{3}M )?Graphics|Adreno|Mali-|Apple GPU/i.test(renderer)) return 'integrated';
  return 'standard';
}

export class AutoQuality {
  constructor(readonly device: GraphicsDevice = 'standard') {}

  initial(threads: number, pixels: number): Quality {
    if (this.device === 'entry') return 'very-low';
    const estimate = initialQuality(threads, pixels);
    return this.device === 'integrated' && estimate === 'high' ? 'medium' : estimate;
  }

  // 최저 단계에서도 부하가 지속될 때만 3D 버퍼를 줄인다. 글자와 HUD는 항상 원본 크기다.
  private reduction = 0;
  get scale(): number { return 1 - this.reduction / 12; }

  private warmup = 1.5;
  private elapsed = 0;
  private count = 0;
  private slow = 0;
  private fast = 0;
  private retry = 0;
  private backoff = 30;

  pause(): void {
    this.warmup = 1.5;
    this.elapsed = this.count = this.fast = this.slow = 0;
  }

  // 단발성 멈춤의 영향은 100ms로 제한하고, 구간을 연속으로 통과할 때만 한 단계씩 조절한다.
  sample(seconds: number, quality: Quality): Quality {
    if (!(seconds > 0) || !Number.isFinite(seconds)) return quality;
    const dt = Math.min(.1, seconds);
    if (this.warmup > 0) { this.warmup -= dt; return quality; }
    this.retry = Math.max(0, this.retry - dt);
    this.count++;
    this.elapsed += dt;
    if (this.elapsed < 1) return quality;
    const fps = this.count / this.elapsed;
    this.count = this.elapsed = 0;
    const integrated = this.device !== 'standard';
    this.slow = fps < (integrated ? 57 : 52) ? this.slow + 1 : 0;
    // 보급형 내장 GPU는 60Hz 한계에 도달한 것만으로 더 무거운 단계를 시도하지 않는다.
    const threshold = this.device === 'entry' && !this.reduction ? 65 : 59;
    this.fast = fps >= threshold && !this.retry ? this.fast + 1 : 0;
    const index = QUALITY_LEVELS.indexOf(quality);
    if (this.slow >= 3 && index === 0 && this.reduction < 2) {
      this.pause();
      this.reduction++;
      this.retry = 8;
      return quality;
    }
    if (this.slow >= 3 && index > 0) {
      this.pause();
      this.retry = this.backoff;
      this.backoff = Math.min(240, this.backoff * 2);
      return QUALITY_LEVELS[index - 1];
    }
    if (this.fast >= 12 && this.reduction) {
      this.pause();
      this.reduction--;
      return quality;
    }
    const ceiling = integrated ? QUALITY_LEVELS.indexOf('medium') : QUALITY_LEVELS.length - 1;
    if (this.fast >= 12 && index < ceiling) {
      this.pause();
      return QUALITY_LEVELS[index + 1];
    }
    return quality;
  }
}
