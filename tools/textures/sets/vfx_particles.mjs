// vfx_particles — 2048² atlas, 8×8 grid of 256² cells, white-on-black, alpha = luminance (premultiplied friendly).
import path from 'node:path';
import fs from 'node:fs';
import { perlin, rng, clamp, smoothstep, lerp } from '../lib/noise.mjs';
import { Canvas, makeGlyph, drawGlyph, polySD } from '../lib/canvas.mjs';
import { img, save, sheet, toRGB } from '../lib/image.mjs';

const S = 256, G = 8, A = S * G;
const n2 = (x, y, s) => perlin(x, y, 65536, 65536, s);
const fb = (x, y, oct, s) => { let a = 1, f = 1, t = 0, nn = 0; for (let o = 0; o < oct; o++) { t += a * n2(x * f, y * f, s + o * 31); nn += a; a *= 0.5; f *= 2; } return t / nn; };
const H = S / 2;
// normalized coords helper: fn(px,py) with p in [-1,1] (y down), returns value
const F = (L, fn, mode = 'max') => L.field(0, 0, S - 1, S - 1, (x, y) => fn((x - H) / H, (y - H) / H), mode);
const len = (x, y) => Math.hypot(x, y);

const sprites = [];
const def = (name, draw) => sprites.push({ name, draw });

// ---- glows / sparks ----
def('glow_soft', (L) => F(L, (x, y) => { const d = len(x, y); return Math.exp(-d * d * 5) * (1 - smoothstep(0.75, 0.95, d)); }));
def('glow_tight', (L) => F(L, (x, y) => { const d = len(x, y); return clamp(Math.pow(Math.max(0, 1 - d / 0.9), 2.6) + 0.5 * Math.exp(-d * d * 60)); }));
def('spark_core', (L) => F(L, (x, y) => { const d = len(x, y); return clamp(smoothstep(0.16, 0.1, d) + 0.55 * Math.exp(-d * d * 30) + 0.15 * Math.exp(-d * d * 6) * (1 - smoothstep(0.7, 0.95, d))); }));
def('star_4pt', (L) => F(L, (x, y) => {
  const d = len(x, y), ax = Math.abs(x), ay = Math.abs(y);
  const ray = (a, b) => Math.exp(-a * 55 / (0.3 + (1 - b))) * Math.pow(clamp(1 - b / 0.92), 2);
  return clamp(Math.max(ray(ax, ay), ray(ay, ax)) + Math.exp(-d * d * 60) + 0.25 * Math.exp(-d * d * 8) * (1 - smoothstep(0.6, 0.9, d)));
}));
def('streak', (L) => F(L, (x, y) => Math.exp(-y * y * 140) * Math.pow(clamp(1 - Math.abs(x) / 0.94), 1.5) * (0.6 + 0.4 * Math.exp(-x * x * 6))));
def('ring', (L) => F(L, (x, y) => { const d = len(x, y); return clamp(Math.exp(-Math.pow((d - 0.68) / 0.035, 2)) + 0.35 * Math.exp(-Math.pow((d - 0.66) / 0.14, 2))) * (1 - smoothstep(0.88, 0.96, d)); }));

// ---- smoke ×6 ----
for (let k = 0; k < 6; k++) def(`smoke_${k + 1}`, (L) => {
  const s = 100 + k * 17, R = rng(s);
  const sx = 0.85 + 0.3 * R(), sy = 0.85 + 0.3 * R();
  const lobes = Array.from({ length: 4 + (k % 3) }, () => [R.range(-0.3, 0.3), R.range(-0.3, 0.3), R.range(0.3, 0.5)]);
  F(L, (x, y) => {
    const wx = x + 0.18 * fb(x * 2, y * 2, 3, s), wy = y + 0.18 * fb(x * 2 + 9, y * 2, 3, s + 5);
    let m = 0;
    for (const [lx, ly, lr] of lobes) m += Math.exp(-((wx * sx - lx) ** 2 + (wy * sy - ly) ** 2) / (lr * lr));
    const body = smoothstep(0.25, 1.4, m);
    const detail = 0.55 + 0.45 * (0.5 + 0.5 * fb(x * 5, y * 5, 4, s + 9));
    const edge = 1 - smoothstep(0.7, 0.93, len(x, y));
    return clamp(body * detail * edge * 0.95);
  });
});

// ---- flame wisps ×6 ----
for (let k = 0; k < 6; k++) def(`flame_${k + 1}`, (L) => {
  const s = 200 + k * 13, lean = (k % 3 - 1) * 0.15, tall = 0.85 + 0.1 * (k % 2);
  F(L, (x, y) => {
    const t = clamp((-y + 0.92) / (1.84 * tall)); // 0 bottom → 1 tip
    if (t <= 0 || t >= 1) return 0;
    const xo = x - lean * t * t - 0.22 * t * fb(t * 3, k, 2, s);
    const w = 0.5 * Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.15 + 0.08)), 0.7) * Math.pow(1 - t, 0.55) + 0.02;
    const nn = 0.5 + 0.5 * fb(x * 3, y * 3 + k * 2, 4, s + 3);
    const shape = smoothstep(w, w * 0.25, Math.abs(xo) + 0.12 * (nn - 0.5));
    const core = smoothstep(w * 0.6, 0, Math.abs(xo)) * smoothstep(0.7, 0.1, t);
    const tongues = smoothstep(0.35, 0.65, nn + 0.4 * (1 - t));
    return clamp((shape * (0.45 + 0.55 * tongues) + 0.5 * core) * smoothstep(0, 0.12, t) * (1 - smoothstep(0.85, 1, t)));
  });
});

def('ember', (L) => F(L, (x, y) => { const d = len(x * 0.8, y * 1.25); return clamp(smoothstep(0.14, 0.08, d) + 0.6 * Math.exp(-d * d * 22) + 0.2 * Math.exp(-d * d * 5)) * (1 - smoothstep(0.8, 0.95, len(x, y))); }));
def('water_droplet', (L) => {
  F(L, (x, y) => {
    // teardrop: circle at bottom, cone to the top
    const cy = 0.25, r = 0.42;
    const yy = y - cy, d = len(x, yy);
    const tip = -0.82;
    let sd;
    if (y > cy) sd = d - r;
    else { const t = clamp((y - tip) / (cy - tip)); const w = r * Math.pow(t, 0.8); sd = Math.abs(x) - w; if (y < tip) sd = len(x, y - tip); }
    const fill = clamp(0.5 - sd * H);
    const rim = Math.exp(-Math.pow(sd * H / 6, 2));
    const hl = Math.exp(-((x + 0.15) ** 2 + (y - 0.12) ** 2) * 60);
    return clamp(fill * (0.35 + 0.25 * (1 - d)) + rim * 0.55 + hl * 0.9);
  });
});
for (let k = 0; k < 2; k++) def(`splash_crown_${k + 1}`, (L) => {
  const R = rng(300 + k), n = 9 + k * 4;
  const spikes = Array.from({ length: n }, (_, i) => [((i + R.range(-0.3, 0.3)) / n) * Math.PI * 2, R.range(0.55, 0.88), R.range(0.05, 0.09)]);
  F(L, (x, y) => {
    const d = len(x, y), a = Math.atan2(y, x);
    let v = Math.exp(-Math.pow((d - 0.42) / 0.06, 2)) * 0.9;
    for (const [sa, sl, sw] of spikes) {
      const da = Math.atan2(Math.sin(a - sa), Math.cos(a - sa));
      if (d > 0.4 && d < sl) { const t = (d - 0.4) / (sl - 0.4); const w = sw * (1 - t * 0.8); v = Math.max(v, smoothstep(w, w * 0.4, Math.abs(da) * d) * (1 - t * 0.4)); }
      const drop = len(x - Math.cos(sa) * (sl + 0.06), y - Math.sin(sa) * (sl + 0.06));
      v = Math.max(v, smoothstep(0.045, 0.025, drop));
    }
    return v;
  });
});
for (let k = 0; k < 3; k++) def(`ice_shard_${k + 1}`, (L) => {
  const R = rng(400 + k);
  const len0 = 0.85, w = 0.22 + 0.08 * k, sk = R.range(-0.15, 0.15);
  const pts = [[sk, -len0], [w, -0.1 + R.range(-0.1, 0.1)], [w * 0.6, len0 * 0.8], [-w * 0.5, len0 * 0.9], [-w, 0.05 + R.range(-0.1, 0.1)]].map(([x, y]) => [H + x * H, H + y * H]);
  L.poly(pts, 0.55);
  // facet: brighter half + ridge line + bright edges
  const mid = [H + sk * 0.2 * H, H + 0.85 * H];
  L.poly([pts[0], pts[1], pts[2], mid], 0.8);
  L.segment(pts[0][0], pts[0][1], mid[0], mid[1], 3, 1);
  L.polyline(pts, 2.5, 0.95, true);
});
for (let k = 0; k < 2; k++) def(`snowflake_${k + 1}`, (L) => {
  const R = rng(500 + k);
  const br = Array.from({ length: 3 }, () => [R.range(0.25, 0.75), R.range(0.12, 0.3)]);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 - Math.PI / 2, ca = Math.cos(a), sa = Math.sin(a);
    const P = (r) => [H + ca * r * H, H + sa * r * H];
    const e = P(0.86); L.segment(H, H, e[0], e[1], 7 - k * 2, 1, 'max', 0.4);
    for (const [r, l] of br) for (const s of [-1, 1]) {
      const b = P(r), ba = a + s * Math.PI / 3;
      L.segment(b[0], b[1], b[0] + Math.cos(ba) * l * H, b[1] + Math.sin(ba) * l * H, 5 - k, 1);
    }
  }
  L.disc(H, H, 14, 1);
  F(L, (x, y) => 0.25 * Math.exp(-(len(x, y) ** 2) * 6));
});
def('leaf_petal', (L) => F(L, (x, y) => {
  // vesica (lens) leaf along the diagonal with a midrib
  const c = Math.SQRT1_2, u = (x + y) * c, v = (y - x) * c;
  const r = 0.9, off = 0.62;
  const sd = Math.max(len(u, v - off) - r, len(u, v + off) - r) * 0.9 + 0.0 * u;
  const fill = clamp(0.5 - sd * H);
  const rib = Math.exp(-Math.pow(v * H / 2.2, 2)) * (Math.abs(u) < 0.8 ? 1 : 0);
  const veins = 0.12 * Math.pow(Math.abs(Math.sin((u * 6 + Math.abs(v) * 5) * Math.PI)), 6);
  return fill * clamp(0.78 + 0.22 * (1 - Math.abs(v) * 3) - 0.25 * rib - veins);
}));
for (let k = 0; k < 4; k++) def(`rock_chunk_${k + 1}`, (L) => {
  const R = rng(600 + k), n = 6 + R.int(0, 3), pts = [];
  for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2 + R.range(-0.25, 0.25); const r = R.range(0.55, 0.85); pts.push([H + Math.cos(a) * r * H, H + Math.sin(a) * r * H * R.range(0.7, 1)]); }
  L.poly(pts, 1);
  // subtle facet shading (still a silhouette; alpha stays solid)
  F(L, (x, y) => (polySD(pts, H + x * H, H + y * H) < -2 ? 0.08 * fb(x * 4, y * 4, 2, 600 + k) : 0), 'sub');
});
def('lightning_flare', (L) => {
  const R = rng(700);
  for (let i = 0; i < 7; i++) {
    let a = (i / 7) * Math.PI * 2 + R.range(-0.3, 0.3), x = H, y = H;
    const pts = [[x, y]];
    const l = R.range(0.5, 0.85) * H, segs = 5;
    for (let s = 1; s <= segs; s++) { a += R.range(-0.5, 0.5); x += Math.cos(a) * l / segs; y += Math.sin(a) * l / segs; pts.push([x, y]); }
    for (let s = 0; s < segs; s++) L.segment(pts[s][0], pts[s][1], pts[s + 1][0], pts[s + 1][1], 4 * (1 - s / segs) + 1, 1 - s / segs * 0.5);
  }
  F(L, (x, y) => { const d = len(x, y); return clamp(smoothstep(0.14, 0.06, d) + 0.6 * Math.exp(-d * d * 18)); });
});
def('lens_ghost', (L) => F(L, (x, y) => {
  let m = 0; for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; m = Math.max(m, x * Math.cos(a) + y * Math.sin(a)); }
  return 0.55 * (smoothstep(0.72, 0.68, m) * (0.25 + 0.75 * smoothstep(0.4, 0.7, m)) + 0.0);
}));
for (let k = 0; k < 8; k++) def(`rune_${k + 1}`, (L) => {
  const g = makeGlyph(rng(800 + k * 7));
  const tmp = new Canvas(S);
  drawGlyph(tmp, g, H, H, H * 0.62, 0, 13, 1);
  // soft glow halo from a blurred copy
  const b = blurC(tmp.d, S, 9);
  for (let i = 0; i < S * S; i++) L.d[i] = clamp(tmp.d[i] + 0.45 * b[i]);
});
def('bubble', (L) => F(L, (x, y) => {
  const d = len(x, y), r = 0.8;
  const inside = clamp(0.5 - (d - r) * H);
  const fres = Math.pow(clamp(d / r), 6);
  const hl = Math.exp(-((x + 0.32) ** 2 + (y + 0.34) ** 2) * 30) + 0.6 * Math.exp(-((x - 0.3) ** 2 + (y - 0.38) ** 2) * 90);
  return clamp(inside * (0.08 + 0.75 * fres) + hl * inside);
}));
for (let k = 0; k < 2; k++) def(`poison_blob_${k + 1}`, (L) => {
  const R = rng(900 + k);
  const balls = Array.from({ length: 6 }, () => [R.range(-0.35, 0.35), R.range(-0.35, 0.35), R.range(0.18, 0.3)]);
  const holes = Array.from({ length: 5 }, () => [R.range(-0.4, 0.4), R.range(-0.4, 0.4), R.range(0.04, 0.09)]);
  F(L, (x, y) => {
    let m = 0; for (const [bx, by, br] of balls) m += (br * br) / ((x - bx) ** 2 + (y - by) ** 2 + 1e-4);
    const body = smoothstep(0.9, 1.15, m) * (1 - smoothstep(0.8, 0.94, len(x, y)));
    let v = body * (0.55 + 0.25 * (0.5 + 0.5 * fb(x * 4, y * 4, 3, 900 + k)) + 0.2 * smoothstep(1.2, 3, m));
    for (const [hx, hy, hr] of holes) { const d = len(x - hx, y - hy); v = Math.max(0, v - body * 0.45 * smoothstep(hr, hr * 0.6, d)) + body * 0.6 * Math.exp(-Math.pow((d - hr) / 0.012, 2)); }
    return clamp(v);
  });
});
def('dust_mote', (L) => F(L, (x, y) => { const d = len(x * (1 + 0.15 * n2(x * 3, y * 3, 77)), y); return clamp(0.8 * Math.exp(-d * d * 40) + 0.25 * Math.exp(-d * d * 8)) * (1 - smoothstep(0.7, 0.9, len(x, y))); }));
for (let k = 0; k < 2; k++) def(`crescent_slash_${k + 1}`, (L) => F(L, (x, y) => {
  const r1 = 0.82, off = k ? 0.32 : 0.22, r2 = 0.78;
  const d1 = len(x, y + 0.05) - r1, d2 = len(x, y - off) - r2;
  const sd = Math.max(d1, -d2);
  const fill = clamp(0.5 - sd * H);
  const ang = Math.atan2(y, x);
  const taper = smoothstep(0.0, 0.9, 1 - Math.abs(ang + Math.PI / 2) / (Math.PI / 2)) ; // bright in the middle of the arc (top), fading to tips
  const inner = Math.exp(-Math.pow(d1 * H / 6, 2));
  return clamp(fill * (0.25 + 0.75 * taper) + inner * taper * 0.6 * fill);
}));
for (let k = 0; k < 3; k++) def(`wind_streak_${k + 1}`, (L) => {
  const R = rng(1000 + k);
  const lines = 2 + k;
  for (let i = 0; i < lines; i++) {
    const r = R.range(0.9, 1.6) * H, cy = H + r - R.range(-0.25, 0.25) * H, a0 = -Math.PI / 2 - R.range(0.35, 0.6), a1 = -Math.PI / 2 + R.range(0.35, 0.6);
    const steps = 40;
    for (let s = 0; s < steps; s++) {
      const t0 = s / steps, t1 = (s + 1) / steps;
      const aa = lerp(a0, a1, t0), ab = lerp(a0, a1, t1);
      const fade = Math.sin(Math.PI * (t0 + t1) / 2);
      L.segment(H + Math.cos(aa) * r, cy + Math.sin(aa) * r, H + Math.cos(ab) * r, cy + Math.sin(ab) * r, 2 + 4 * fade * (i === 0 ? 1 : 0.6), fade * (i === 0 ? 1 : 0.65));
    }
  }
});
def('hex_prism', (L) => {
  const hex = (r, a0 = 0) => Array.from({ length: 6 }, (_, i) => [H + Math.cos(a0 + i * Math.PI / 3) * r * H, H + Math.sin(a0 + i * Math.PI / 3) * r * H * 0.55]);
  const top = hex(0.6).map(([x, y]) => [x, y - 0.32 * H]), bot = hex(0.6).map(([x, y]) => [x, y + 0.32 * H]);
  L.poly([...top.slice(0, 4), ...bot.slice(3).concat(bot.slice(0, 1))], 0.25);
  L.polyline(top, 5, 1, true); L.polyline(bot.slice(0, 4), 5, 0.8);
  for (const i of [0, 1, 2, 3]) L.segment(top[i][0], top[i][1], bot[i][0], bot[i][1], 5, 0.85);
});
def('shockwave_thin', (L) => F(L, (x, y) => { const d = len(x, y); return clamp(Math.exp(-Math.pow((d - 0.82) / 0.018, 2)) + 0.25 * Math.exp(-Math.pow((d - 0.76) / 0.08, 2)) * (d < 0.82 ? 1 : 0.3)) * (1 - smoothstep(0.9, 0.97, d)); }));
def('shockwave_thick', (L) => F(L, (x, y) => { const d = len(x, y); return clamp(Math.exp(-Math.pow((d - 0.7) / 0.12, 2)) * (0.75 + 0.25 * (0.5 + 0.5 * fb(Math.atan2(y, x) * 3, d * 4, 3, 1100))) + 0.15 * smoothstep(0.7, 0.2, d) * (d < 0.7 ? 1 : 0)) * (1 - smoothstep(0.88, 0.96, d)); }));
for (let k = 0; k < 2; k++) def(`magic_sparkle_${k + 1}`, (L) => {
  const R = rng(1200 + k), pts = k ? 8 : 4;
  F(L, (x, y) => {
    const d = len(x, y), a = Math.atan2(y, x);
    const star = Math.pow(Math.abs(Math.cos(a * pts / 2)), 40 / (k + 1)) * Math.pow(clamp(1 - d / 0.85), 2.5);
    return clamp(star + Math.exp(-d * d * 70) + 0.2 * Math.exp(-d * d * 10));
  });
  for (let i = 0; i < 6; i++) { const a = R() * Math.PI * 2, r = R.range(0.45, 0.75); L.disc(H + Math.cos(a) * r * H, H + Math.sin(a) * r * H, R.range(2, 5), R.range(0.5, 1)); }
});
// ---- extras ----
def('glow_ring_soft', (L) => F(L, (x, y) => { const d = len(x, y); return Math.exp(-Math.pow((d - 0.55) / 0.2, 2)) * (1 - smoothstep(0.85, 0.96, d)); }));
def('star_6pt', (L) => F(L, (x, y) => { const d = len(x, y), a = Math.atan2(y, x); return clamp(Math.pow(Math.abs(Math.cos(a * 3)), 60) * Math.pow(clamp(1 - d / 0.9), 2) + Math.exp(-d * d * 50)); }));
def('orb_halo', (L) => F(L, (x, y) => { const d = len(x, y); return clamp(smoothstep(0.3, 0.26, d) * (0.7 + 0.3 * (1 - d / 0.3)) + 0.5 * Math.exp(-Math.pow((d - 0.42) / 0.05, 2)) + 0.25 * Math.exp(-d * d * 4) * (1 - smoothstep(0.7, 0.95, d))); }));
def('flare_cross', (L) => F(L, (x, y) => { const ax = Math.abs(x), ay = Math.abs(y), d = len(x, y); return clamp(Math.exp(-ay * 90) * Math.pow(clamp(1 - ax / 0.95), 1.5) + Math.exp(-ax * 90) * Math.pow(clamp(1 - ay / 0.95), 1.5) * 0.6 + Math.exp(-d * d * 40)); }));
def('smoke_wisp', (L) => F(L, (x, y) => { const t = clamp((-y + 0.9) / 1.8); const xo = x - 0.3 * Math.sin(t * 5 + 1) * t; const w = 0.12 + 0.25 * t; const nn = 0.5 + 0.5 * fb(x * 4, y * 3, 4, 1300); return clamp(smoothstep(w, w * 0.2, Math.abs(xo)) * smoothstep(0, 0.15, t) * (1 - smoothstep(0.75, 1, t)) * (0.4 + 0.6 * nn)); }));
def('circle_solid', (L) => L.disc(H, H, 0.85 * H, 1));
def('noise_blob', (L) => F(L, (x, y) => { const d = len(x, y); return clamp((0.5 + 0.5 * fb(x * 3, y * 3, 5, 1400)) * 1.4 - 0.3) * (1 - smoothstep(0.55, 0.92, d)); }));
def('trail_taper', (L) => F(L, (x, y) => { const t = (x + 0.88) / 1.76; if (t < 0 || t > 1) return 0; const w = 0.02 + 0.14 * Math.pow(t, 1.5); return smoothstep(w, w * 0.3, Math.abs(y)) * Math.pow(t, 0.8) * (1 - smoothstep(0.92, 1, t)); }));

function blurC(src, w, r) {
  const a = Float32Array.from(src), b = new Float32Array(src.length);
  for (let p = 0; p < 3; p++) {
    for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) { let s = 0, c = 0; for (let k = -r; k <= r; k++) { const xx = x + k; if (xx >= 0 && xx < w) { s += a[y * w + xx]; c++; } } b[y * w + x] = s / (2 * r + 1); }
    for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) { let s = 0; for (let k = -r; k <= r; k++) { const yy = y + k; if (yy >= 0 && yy < w) s += b[yy * w + x]; } a[y * w + x] = s / (2 * r + 1); }
  }
  return a;
}

export default function vfxParticles(ctx) {
  if (sprites.length !== G * G) throw new Error(`expected 64 sprites, have ${sprites.length}`);
  const atlas = img(A, A, 4);
  const meta = { file: 'vfx_particles.png', size: A, cell: S, grid: G, uvOrigin: 'bottom-left (flipY=true, three.js default)', sprites: {} };
  const report = [];
  sprites.forEach((sp, idx) => {
    const L = new Canvas(S);
    sp.draw(L);
    // guarantee a clean 4 px transparent border (mip/bilinear safe) and report clipping
    let edgeMax = 0;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const e = Math.min(x, y, S - 1 - x, S - 1 - y);
      const i = y * S + x;
      if (e < 12) edgeMax = Math.max(edgeMax, L.d[i]);
      L.d[i] = clamp(L.d[i]) * smoothstep(3, 10, e);
    }
    if (edgeMax > 0.02) report.push(`${sp.name}: edge ${edgeMax.toFixed(3)}`);
    const col = idx % G, row = Math.floor(idx / G);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const v = Math.round(L.d[y * S + x] * 255), o = ((row * S + y) * A + col * S + x) * 4;
      atlas.data[o] = atlas.data[o + 1] = atlas.data[o + 2] = v; atlas.data[o + 3] = v;
    }
    meta.sprites[sp.name] = { index: idx, col, row, px: [col * S, row * S, S, S], uv: [col / G, 1 - (row + 1) / G, (col + 1) / G, 1 - row / G] };
  });
  const files = {};
  files['vfx_particles.png'] = save(path.join(ctx.outDir, 'vfx_particles.png'), atlas);
  fs.writeFileSync(path.join(ctx.outDir, 'vfx_particles.json'), JSON.stringify(meta, null, 1) + '\n');
  files['vfx_particles.json'] = fs.statSync(path.join(ctx.outDir, 'vfx_particles.json')).size;
  // review: atlas over a checker + cell grid lines
  const rv = toRGB(atlas, [0, 0, 0], true);
  for (let k = 1; k < G; k++) for (let t = 0; t < A; t++) { for (const o of [(t * A + k * S) * 3, (k * S * A + t) * 3]) { rv.data[o] = 120; rv.data[o + 1] = 40; rv.data[o + 2] = 40; } }
  save(path.join(ctx.reviewDir, 'vfx_particles_sheet.png'), rv);
  if (report.length) console.log('  particle edge warnings:', report.join('; '));
  return { files, review: path.join(ctx.reviewDir, 'vfx_particles_sheet.png') };
}
