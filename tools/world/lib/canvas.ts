// Tiny RGBA software canvas for map rendering (no dependencies): alpha blending, polygons, circles, lines, 5×7 text.
// PNG encoding reuses tools/textures/lib/png.mjs.
// @ts-ignore — plain .mjs helper without types
import { writePNG } from '../../textures/lib/png.mjs';

export type RGB = [number, number, number];

export class Canvas {
  readonly data: Uint8Array;
  constructor(readonly w: number, readonly h: number, bg: RGB = [0, 0, 0]) {
    this.data = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i++) { this.data[i * 4] = bg[0]; this.data[i * 4 + 1] = bg[1]; this.data[i * 4 + 2] = bg[2]; this.data[i * 4 + 3] = 255; }
  }
  px(x: number, y: number, c: RGB, a = 1): void {
    x = Math.floor(x); y = Math.floor(y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = (y * this.w + x) * 4, d = this.data;
    d[i] = d[i] + (c[0] - d[i]) * a; d[i + 1] = d[i + 1] + (c[1] - d[i + 1]) * a; d[i + 2] = d[i + 2] + (c[2] - d[i + 2]) * a;
  }
  poly(pts: Array<[number, number]>, c: RGB, a = 1): void {
    let y0 = Infinity, y1 = -Infinity;
    for (const [, y] of pts) { y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    for (let y = Math.max(0, Math.floor(y0)); y <= Math.min(this.h - 1, Math.ceil(y1)); y++) {
      const yc = y + 0.5, xs: number[] = [];
      for (let i = 0; i < pts.length; i++) {
        const [ax, ay] = pts[i], [bx, by] = pts[(i + 1) % pts.length];
        if ((ay <= yc && by > yc) || (by <= yc && ay > yc)) xs.push(ax + ((yc - ay) / (by - ay)) * (bx - ax));
      }
      xs.sort((p, q) => p - q);
      for (let k = 0; k + 1 < xs.length; k += 2) for (let x = Math.max(0, Math.ceil(xs[k] - 0.5)); x <= Math.min(this.w - 1, Math.floor(xs[k + 1] - 0.5)); x++) this.px(x, y, c, a);
    }
  }
  polyLine(pts: Array<[number, number]>, c: RGB, a = 1, closed = true): void {
    for (let i = 0; i < pts.length - (closed ? 0 : 1); i++) this.line(pts[i][0], pts[i][1], pts[(i + 1) % pts.length][0], pts[(i + 1) % pts.length][1], c, a);
  }
  circle(cx: number, cy: number, r: number, c: RGB, a = 1): void {
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      const dx = x + 0.5 - cx, dy = y + 0.5 - cy; if (dx * dx + dy * dy <= r * r) this.px(x, y, c, a);
    }
  }
  ring(cx: number, cy: number, r: number, c: RGB, a = 1, th = 1): void {
    for (let y = Math.floor(cy - r - th); y <= Math.ceil(cy + r + th); y++) for (let x = Math.floor(cx - r - th); x <= Math.ceil(cx + r + th); x++) {
      const d = Math.sqrt((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2); if (Math.abs(d - r) <= th / 2) this.px(x, y, c, a);
    }
  }
  line(x0: number, y0: number, x1: number, y1: number, c: RGB, a = 1, th = 1): void {
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
    for (let i = 0; i <= n; i++) {
      const x = x0 + ((x1 - x0) * i) / n, y = y0 + ((y1 - y0) * i) / n;
      if (th <= 1) this.px(x, y, c, a); else this.circle(x, y, th / 2, c, a);
    }
  }
  text(x: number, y: number, s: string, c: RGB, scale = 1, shadow = true): void {
    if (shadow) this.text(x + scale, y + scale, s, [0, 0, 0], scale, false);
    let cx = x;
    for (const ch of s.toUpperCase()) {
      const g = FONT[ch] ?? FONT['?'];
      for (let row = 0; row < 7; row++) for (let col = 0; col < 5; col++) if ((g[row] >> (4 - col)) & 1)
        for (let sy = 0; sy < scale; sy++) for (let sx = 0; sx < scale; sx++) this.px(cx + col * scale + sx, y + row * scale + sy, c);
      cx += 6 * scale;
    }
  }
  blit(src: Canvas, ox: number, oy: number): void {
    for (let y = 0; y < src.h; y++) for (let x = 0; x < src.w; x++) {
      const X = ox + x, Y = oy + y; if (X < 0 || Y < 0 || X >= this.w || Y >= this.h) continue;
      const i = (y * src.w + x) * 4, j = (Y * this.w + X) * 4;
      this.data[j] = src.data[i]; this.data[j + 1] = src.data[i + 1]; this.data[j + 2] = src.data[i + 2];
    }
  }
  downsample(f: number): Canvas {
    const out = new Canvas(Math.floor(this.w / f), Math.floor(this.h / f));
    for (let y = 0; y < out.h; y++) for (let x = 0; x < out.w; x++) {
      let r = 0, g = 0, b = 0;
      for (let sy = 0; sy < f; sy++) for (let sx = 0; sx < f; sx++) { const i = ((y * f + sy) * this.w + x * f + sx) * 4; r += this.data[i]; g += this.data[i + 1]; b += this.data[i + 2]; }
      const j = (y * out.w + x) * 4, k = f * f; out.data[j] = r / k; out.data[j + 1] = g / k; out.data[j + 2] = b / k;
    }
    return out;
  }
  save(file: string): void { writePNG(file, this.w, this.h, 4, this.data); }
}

// 5×7 bitmap font (rows top→bottom, 5 bits each)
const FONT: Record<string, number[]> = {
  'A': [14, 17, 17, 31, 17, 17, 17], 'B': [30, 17, 17, 30, 17, 17, 30], 'C': [14, 17, 16, 16, 16, 17, 14], 'D': [30, 17, 17, 17, 17, 17, 30],
  'E': [31, 16, 16, 30, 16, 16, 31], 'F': [31, 16, 16, 30, 16, 16, 16], 'G': [14, 17, 16, 23, 17, 17, 15], 'H': [17, 17, 17, 31, 17, 17, 17],
  'I': [14, 4, 4, 4, 4, 4, 14], 'J': [7, 2, 2, 2, 2, 18, 12], 'K': [17, 18, 20, 24, 20, 18, 17], 'L': [16, 16, 16, 16, 16, 16, 31],
  'M': [17, 27, 21, 21, 17, 17, 17], 'N': [17, 17, 25, 21, 19, 17, 17], 'O': [14, 17, 17, 17, 17, 17, 14], 'P': [30, 17, 17, 30, 16, 16, 16],
  'Q': [14, 17, 17, 17, 21, 18, 13], 'R': [30, 17, 17, 30, 20, 18, 17], 'S': [15, 16, 16, 14, 1, 1, 30], 'T': [31, 4, 4, 4, 4, 4, 4],
  'U': [17, 17, 17, 17, 17, 17, 14], 'V': [17, 17, 17, 17, 17, 10, 4], 'W': [17, 17, 17, 21, 21, 21, 10], 'X': [17, 17, 10, 4, 10, 17, 17],
  'Y': [17, 17, 10, 4, 4, 4, 4], 'Z': [31, 1, 2, 4, 8, 16, 31],
  '0': [14, 17, 19, 21, 25, 17, 14], '1': [4, 12, 4, 4, 4, 4, 14], '2': [14, 17, 1, 2, 4, 8, 31], '3': [31, 2, 4, 2, 1, 17, 14],
  '4': [2, 6, 10, 18, 31, 2, 2], '5': [31, 16, 30, 1, 1, 17, 14], '6': [6, 8, 16, 30, 17, 17, 14], '7': [31, 1, 2, 4, 8, 8, 8],
  '8': [14, 17, 17, 14, 17, 17, 14], '9': [14, 17, 17, 15, 1, 2, 12],
  ' ': [0, 0, 0, 0, 0, 0, 0], '-': [0, 0, 0, 31, 0, 0, 0], '/': [1, 1, 2, 4, 8, 16, 16], ':': [0, 12, 12, 0, 12, 12, 0], '.': [0, 0, 0, 0, 0, 12, 12],
  '#': [10, 10, 31, 10, 31, 10, 10], '%': [24, 25, 2, 4, 8, 19, 3], '+': [0, 4, 4, 31, 4, 4, 0], '=': [0, 0, 31, 0, 31, 0, 0], '?': [14, 17, 1, 2, 4, 0, 4],
  '(': [2, 4, 8, 8, 8, 4, 2], ')': [8, 4, 2, 2, 2, 4, 8], ',': [0, 0, 0, 0, 12, 4, 8], '_': [0, 0, 0, 0, 0, 0, 31],
};
