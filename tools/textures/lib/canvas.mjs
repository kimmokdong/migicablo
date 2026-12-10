// Tiny anti-aliased coverage canvas (single float channel) for sprites, glyphs and sigils.
// All shapes are SDF-evaluated per pixel over their bounding box, coverage = clamp(0.5 - sd) (1 px AA).

export class Canvas {
  constructor(w, h = w) { this.w = w; this.h = h; this.d = new Float32Array(w * h); }
  /** Combine value into pixel: mode 'max' (default) | 'add' | 'sub' | 'mul'. */
  put(x, y, v, mode = 'max') {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h || v <= 0) return;
    const i = y * this.w + x, d = this.d;
    if (mode === 'max') { if (v > d[i]) d[i] = v; }
    else if (mode === 'add') d[i] += v;
    else if (mode === 'sub') d[i] = Math.max(0, d[i] - v);
    else if (mode === 'mul') d[i] *= 1 - v;
  }
  /** Evaluate fn(x,y) (pixel centre coords) over a box, combining its value. */
  field(x0, y0, x1, y1, fn, mode = 'max') {
    x0 = Math.max(0, Math.floor(x0)); y0 = Math.max(0, Math.floor(y0));
    x1 = Math.min(this.w - 1, Math.ceil(x1)); y1 = Math.min(this.h - 1, Math.ceil(y1));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) this.put(x, y, fn(x + 0.5, y + 0.5), mode);
  }
  segment(ax, ay, bx, by, width, val = 1, mode = 'max', taper = 0) {
    const pad = width + 2;
    const dx = bx - ax, dy = by - ay, ll = dx * dx + dy * dy || 1e-9;
    this.field(Math.min(ax, bx) - pad, Math.min(ay, by) - pad, Math.max(ax, bx) + pad, Math.max(ay, by) + pad, (x, y) => {
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / ll));
      const w = (width / 2) * (1 - taper * Math.abs(2 * t - 1));
      const d = Math.hypot(x - ax - dx * t, y - ay - dy * t) - w;
      return val * clamp01(0.5 - d);
    }, mode);
  }
  polyline(pts, width, val = 1, closed = false, mode = 'max') {
    for (let i = 0; i < pts.length - 1; i++) this.segment(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], width, val, mode);
    if (closed) this.segment(pts.at(-1)[0], pts.at(-1)[1], pts[0][0], pts[0][1], width, val, mode);
  }
  ring(cx, cy, r, width, val = 1, mode = 'max') {
    const pad = r + width + 2;
    this.field(cx - pad, cy - pad, cx + pad, cy + pad, (x, y) => val * clamp01(0.5 - (Math.abs(Math.hypot(x - cx, y - cy) - r) - width / 2)), mode);
  }
  disc(cx, cy, r, val = 1, mode = 'max') {
    this.field(cx - r - 2, cy - r - 2, cx + r + 2, cy + r + 2, (x, y) => val * clamp01(0.5 - (Math.hypot(x - cx, y - cy) - r)), mode);
  }
  /** Arc from angle a0 to a1 (radians, a1 > a0), round caps. */
  arc(cx, cy, r, a0, a1, width, val = 1, mode = 'max') {
    const pad = r + width + 2, am = (a0 + a1) / 2, ah = (a1 - a0) / 2;
    const p0 = [cx + r * Math.cos(a0), cy + r * Math.sin(a0)], p1 = [cx + r * Math.cos(a1), cy + r * Math.sin(a1)];
    this.field(cx - pad, cy - pad, cx + pad, cy + pad, (x, y) => {
      const ang = Math.atan2(y - cy, x - cx);
      let da = Math.atan2(Math.sin(ang - am), Math.cos(ang - am));
      let d;
      if (Math.abs(da) <= ah) d = Math.abs(Math.hypot(x - cx, y - cy) - r);
      else d = Math.min(Math.hypot(x - p0[0], y - p0[1]), Math.hypot(x - p1[0], y - p1[1]));
      return val * clamp01(0.5 - (d - width / 2));
    }, mode);
  }
  /** Filled polygon (any winding) with optional soft edge (px). */
  poly(pts, val = 1, mode = 'max', soft = 0) {
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    this.field(x0 - 2, y0 - 2, x1 + 2, y1 + 2, (x, y) => {
      const sd = polySD(pts, x, y);
      return val * (soft > 0 ? clamp01((0.5 - sd) / (soft + 1)) : clamp01(0.5 - sd));
    }, mode);
  }
  max() { let m = 0; for (const v of this.d) if (v > m) m = v; return m; }
}

export const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
export function polySD(pts, x, y) {
  let d = Infinity, inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    const ex = xj - xi, ey = yj - yi, wx = x - xi, wy = y - yi;
    const t = Math.max(0, Math.min(1, (wx * ex + wy * ey) / (ex * ex + ey * ey || 1e-9)));
    d = Math.min(d, Math.hypot(wx - ex * t, wy - ey * t));
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside ? -d : d;
}

/** Original abstract rune glyph generator: strokes on a 3x4 node lattice plus arcs/dots. Returns draw ops in [-1,1]². */
export function makeGlyph(R) {
  const nodes = [];
  for (let j = 0; j < 4; j++) for (let i = 0; i < 3; i++) nodes.push([(i - 1) * 0.6, (j - 1.5) * 0.55]);
  const ops = [];
  // spine: a vertical or slanted main stroke
  const top = R.int(0, 2), bot = 9 + R.int(0, 2);
  ops.push({ t: 'seg', a: nodes[top], b: nodes[bot] });
  const sym = R() < 0.65; // mirrored glyphs read as runes rather than letters
  const n = R.int(2, 3);
  if (sym) { ops[0] = { t: 'seg', a: [0, -0.85], b: [0, 0.85] }; }
  for (let k = 0; k < n; k++) {
    const kind = R();
    if (kind < 0.6) {
      const a = R.int(0, 11);
      let b = R.int(0, 11);
      if (b === a) b = (a + 4) % 12;
      ops.push({ t: 'seg', a: nodes[a], b: nodes[b] });
      if (sym) ops.push({ t: 'seg', a: [-nodes[a][0], nodes[a][1]], b: [-nodes[b][0], nodes[b][1]] });
    } else if (kind < 0.8) {
      const c = nodes[R.int(3, 8)];
      const a0 = R.int(0, 3) * (Math.PI / 2);
      const r = R.pick([0.3, 0.45]);
      ops.push({ t: 'arc', c: sym ? [0, c[1]] : c, r, a0: sym ? Math.PI * R.int(0, 1) : a0, a1: (sym ? Math.PI * R.int(0, 1) : a0) + (sym ? Math.PI : R.pick([Math.PI / 2, Math.PI])) });
    } else {
      ops.push({ t: 'dot', c: nodes[R.int(0, 11)], r: 0.09 });
    }
  }
  return ops;
}
/** Draw glyph ops at centre (cx,cy), scale s (px per unit), rotation rot. */
export function drawGlyph(cv, ops, cx, cy, s, rot, width, val = 1) {
  const c = Math.cos(rot), sn = Math.sin(rot);
  const T = ([x, y]) => [cx + (x * c - y * sn) * s, cy + (x * sn + y * c) * s];
  for (const o of ops) {
    if (o.t === 'seg') { const a = T(o.a), b = T(o.b); cv.segment(a[0], a[1], b[0], b[1], width, val); }
    else if (o.t === 'arc') { const p = T(o.c); cv.arc(p[0], p[1], o.r * s, o.a0 + rot, o.a1 + rot, width, val); }
    else { const p = T(o.c); cv.disc(p[0], p[1], o.r * s * 0.8 + width * 0.2, val); }
  }
}
