// vfx_sigils — 2048² atlas (2×2) of original ornate magic circles, white on transparent, crisp AA lines.
import path from 'node:path';
import { rng } from '../lib/noise.mjs';
import { Canvas, makeGlyph, drawGlyph } from '../lib/canvas.mjs';
import { img, save, toRGB } from '../lib/image.mjs';

const C = 1024, A = 2048, H = C / 2;
const TAU = Math.PI * 2;
const P = (r, a) => [H + Math.cos(a) * r, H + Math.sin(a) * r];

function ticks(cv, r0, r1, n, w, every = 0, r1b = r1) {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU, rr = every && i % every === 0 ? r1b : r1;
    const p = P(r0, a), q = P(rr, a);
    cv.segment(p[0], p[1], q[0], q[1], w);
  }
}
function starPoly(cv, r, n, step, w, rot = -Math.PI / 2) {
  const pts = Array.from({ length: n }, (_, i) => P(r, rot + (i / n) * TAU));
  for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + step) % n]; cv.segment(a[0], a[1], b[0], b[1], w); }
  return pts;
}
function polygon(cv, r, n, w, rot = -Math.PI / 2) {
  const pts = Array.from({ length: n }, (_, i) => P(r, rot + (i / n) * TAU));
  cv.polyline(pts, w, 1, true);
  return pts;
}
function runeBand(cv, R, r, count, size, w, gapEvery = 0) {
  for (let i = 0; i < count; i++) {
    if (gapEvery && i % gapEvery === gapEvery - 1) continue;
    const a = (i / count) * TAU;
    const p = P(r, a);
    drawGlyph(cv, makeGlyph(R), p[0], p[1], size, a + Math.PI / 2, w);
  }
}

const designs = [
  // A: hexagram ward
  (cv) => {
    const R = rng(11);
    cv.ring(H, H, 490, 5); cv.ring(H, H, 470, 2.5); cv.ring(H, H, 395, 4); cv.ring(H, H, 380, 2);
    ticks(cv, 470, 456, 120, 2, 5, 446);
    runeBand(cv, R, 432, 24, 17, 4);
    const tri1 = starPoly(cv, 380, 3, 1, 5), tri2 = starPoly(cv, 380, 3, 1, 5, Math.PI / 2);
    for (const p of [...tri1, ...tri2]) { cv.ring(p[0], p[1], 26, 3.5); cv.disc(p[0], p[1], 9); }
    cv.ring(H, H, 220, 4); cv.ring(H, H, 205, 2);
    polygon(cv, 205, 6, 3, 0);
    runeBand(cv, R, 165, 12, 12, 3);
    cv.ring(H, H, 120, 3);
    drawGlyph(cv, makeGlyph(rng(99)), H, H, 70, 0, 7);
  },
  // B: octagram star-gate
  (cv) => {
    const R = rng(22);
    cv.ring(H, H, 492, 3); cv.ring(H, H, 478, 6); cv.ring(H, H, 440, 2.5);
    ticks(cv, 440, 425, 64, 3, 2, 410);
    for (let i = 0; i < 32; i++) { const p = P(459, (i / 32) * TAU); cv.disc(p[0], p[1], i % 2 ? 3.5 : 6); }
    starPoly(cv, 410, 8, 3, 4.5);
    starPoly(cv, 410, 8, 2, 2.5);
    cv.ring(H, H, 255, 4);
    runeBand(cv, R, 222, 16, 14, 3.5);
    cv.ring(H, H, 190, 2.5);
    polygon(cv, 190, 4, 4, Math.PI / 4); polygon(cv, 190, 4, 4, 0);
    for (let i = 0; i < 8; i++) { const p = P(190, (i / 8) * TAU); cv.ring(p[0], p[1], 14, 3); }
    cv.ring(H, H, 70, 4); cv.disc(H, H, 22);
    ticks(cv, 80, 120, 16, 3);
  },
  // C: pentacle with crescent orbit
  (cv) => {
    const R = rng(33);
    cv.ring(H, H, 488, 4);
    for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU; cv.arc(H, H, 462, a + 0.05, a + TAU / 10 - 0.05, 4); }
    runeBand(cv, R, 425, 20, 15, 3.5, 5);
    cv.ring(H, H, 392, 2.5); cv.ring(H, H, 380, 5);
    const pts = starPoly(cv, 380, 5, 2, 5);
    for (const p of pts) { cv.disc(p[0], p[1], 34, 1); cv.disc(p[0], p[1], 27, 1, 'sub'); drawGlyph(cv, makeGlyph(R), p[0], p[1], 15, 0, 3); }
    for (let i = 0; i < 5; i++) { // crescents between points
      const a = -Math.PI / 2 + ((i + 0.5) / 5) * TAU, p = P(300, a);
      cv.arc(p[0], p[1], 30, a + Math.PI * 0.5, a + Math.PI * 1.5, 4);
    }
    cv.ring(H, H, 145, 4);
    ticks(cv, 145, 160, 40, 2.5);
    // inner spiral arcs
    for (let k = 0; k < 3; k++) cv.arc(H, H, 60 + k * 25, (k * TAU) / 3, (k * TAU) / 3 + Math.PI * 1.3, 3.5);
    cv.disc(H, H, 14);
  },
  // D: dodecagon lattice with vesica eye
  (cv) => {
    const R = rng(44);
    cv.ring(H, H, 494, 2.5); cv.ring(H, H, 484, 5);
    ticks(cv, 484, 468, 180, 1.8, 15, 450);
    const outer = polygon(cv, 440, 12, 3.5, 0);
    for (let i = 0; i < 12; i++) { const a = outer[i], b = outer[(i + 5) % 12]; cv.segment(a[0], a[1], b[0], b[1], 2); }
    for (const p of outer) cv.disc(p[0], p[1], 10);
    cv.ring(H, H, 330, 5);
    runeBand(cv, R, 300, 18, 13, 3.2);
    cv.ring(H, H, 268, 2.5);
    polygon(cv, 268, 4, 4.5, 0); polygon(cv, 268, 4, 4.5, Math.PI / 4);
    for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU, p = P(268, a); cv.disc(p[0], p[1], 12); }
    // vesica eye
    const off = 60, r = 120;
    cv.arc(H, H - off, r, Math.PI * 0.5 - 0.95, Math.PI * 0.5 + 0.95, 5);
    cv.arc(H, H + off, r, -Math.PI * 0.5 - 0.95, -Math.PI * 0.5 + 0.95, 5);
    cv.ring(H, H, 38, 4); cv.disc(H, H, 16);
    ticks(cv, 150, 175, 24, 2.5);
  },
];

export default function vfxSigils(ctx) {
  const atlas = img(A, A, 4);
  designs.forEach((draw, k) => {
    const cv = new Canvas(C);
    draw(cv);
    const ox = (k % 2) * C, oy = Math.floor(k / 2) * C;
    for (let y = 0; y < C; y++) for (let x = 0; x < C; x++) {
      const o = ((oy + y) * A + ox + x) * 4;
      atlas.data[o] = atlas.data[o + 1] = atlas.data[o + 2] = 255;
      atlas.data[o + 3] = Math.round(Math.min(1, cv.d[y * C + x]) * 255);
    }
  });
  const files = { 'vfx_sigils.png': save(path.join(ctx.outDir, 'vfx_sigils.png'), atlas) };
  save(path.join(ctx.reviewDir, 'vfx_sigils_sheet.png'), toRGB(atlas, [0, 0, 0], true));
  return { files, review: path.join(ctx.reviewDir, 'vfx_sigils_sheet.png') };
}
