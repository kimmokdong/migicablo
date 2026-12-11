// Reusable procedural VFX geometries (unit-sized; scale with the Object3D). Cached by key — never rebuilt per effect.
// UV convention for every shape: u runs AROUND (or across), v runs ALONG (height / radius / length), both 0..1.
// The FX surface shader scrolls/twists noise in this space, so a "spiral" is just uTwist on a vortex.
import * as THREE from 'three';

const cache = new Map<string, THREE.BufferGeometry>();
function cached(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let g = cache.get(key);
  if (!g) { g = make(); g.computeBoundingSphere(); cache.set(key, g); }
  return g;
}

/** Grid surface from a parametric function f(u, v, outPos, outNormal). (segU+1)×(segV+1) vertices. */
function grid(segU: number, segV: number, f: (u: number, v: number, p: THREE.Vector3, n: THREE.Vector3) => void): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
  const p = new THREE.Vector3(), n = new THREE.Vector3();
  for (let j = 0; j <= segV; j++) for (let i = 0; i <= segU; i++) {
    const u = i / segU, v = j / segV; f(u, v, p, n);
    pos.push(p.x, p.y, p.z); nor.push(n.x, n.y, n.z); uv.push(u, v);
  }
  for (let j = 0; j < segV; j++) for (let i = 0; i < segU; i++) {
    const a = j * (segU + 1) + i, b = a + 1, c = a + segU + 1, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

const TAU = Math.PI * 2;

/** Rolling-wave end taper across the width (s = −1..1): level over the middle, short smooth drop at the ends. */
export function waveEnd(s: number): number { const e = Math.min(1, Math.max(0, (Math.abs(s) - 0.72) / 0.28)); return 1 - 0.95 * e * e * (3 - 2 * e); }

export const Geo = {
  /** Open funnel / tornado shell along +Y (height 1). Radius profile r(v) = rBottom + (rTop − rBottom)·v^curve + bulge·sin(πv).
   *  `lean` bends the axis sideways (x) by lean·v² for a swaying funnel. */
  vortex(rBottom = 0.25, rTop = 1, curve = 1.6, bulge = 0, segU = 48, segV = 40, lean = 0): THREE.BufferGeometry {
    return cached(`vortex:${rBottom}:${rTop}:${curve}:${bulge}:${segU}:${segV}:${lean}`, () => grid(segU, segV, (u, v, p, n) => {
      const r = rBottom + (rTop - rBottom) * Math.pow(v, curve) + bulge * Math.sin(Math.PI * v);
      const a = u * TAU, c = Math.cos(a), s = Math.sin(a);
      p.set(c * r + lean * v * v, v, s * r); n.set(c, 0, s);
    }));
  },
  /** Full sphere radius 1. v = 0 bottom → 1 top. */
  sphere(segU = 40, segV = 24): THREE.BufferGeometry {
    return cached(`sphere:${segU}:${segV}`, () => grid(segU, segV, (u, v, p, n) => {
      const ph = (v - 0.5) * Math.PI, a = u * TAU;
      n.set(Math.cos(ph) * Math.cos(a), Math.sin(ph), Math.cos(ph) * Math.sin(a)); p.copy(n);
    }));
  },
  /** Dome (upper hemisphere) radius 1. v = 0 at the ground rim → 1 at the top. */
  dome(segU = 40, segV = 16): THREE.BufferGeometry {
    return cached(`dome:${segU}:${segV}`, () => grid(segU, segV, (u, v, p, n) => {
      const ph = v * Math.PI * 0.5, a = u * TAU;
      n.set(Math.cos(ph) * Math.cos(a), Math.sin(ph), Math.cos(ph) * Math.sin(a)); p.copy(n);
    }));
  },
  /** Torus in the XZ plane, major radius 1, tube radius `tube`. u around the ring, v around the tube. */
  torus(tube = 0.12, segU = 64, segV = 12): THREE.BufferGeometry {
    return cached(`torus:${tube}:${segU}:${segV}`, () => grid(segU, segV, (u, v, p, n) => {
      const a = u * TAU, b = v * TAU, c = Math.cos(a), s = Math.sin(a);
      n.set(c * Math.cos(b), Math.sin(b), s * Math.cos(b));
      p.set(c * (1 + tube * Math.cos(b)), tube * Math.sin(b), s * (1 + tube * Math.cos(b)));
    }));
  },
  /** Flat ring in the XZ plane (normal +Y) between radius `inner` and 1. v = 0 inner → 1 outer. */
  ring(inner = 0.7, segU = 64, segV = 2): THREE.BufferGeometry {
    return cached(`ring:${inner}:${segU}:${segV}`, () => grid(segU, segV, (u, v, p, n) => {
      const a = u * TAU, r = inner + (1 - inner) * v; p.set(Math.cos(a) * r, 0, Math.sin(a) * r); n.set(0, 1, 0);
    }));
  },
  /** Flat disc radius 1 (ring with inner 0). */
  disc(segU = 48, segV = 8): THREE.BufferGeometry { return Geo.ring(0, segU, segV); },
  /** Flat sector (cone / fan) in XZ, centred on +Z, half-angle `half`. u across the angle, v radial. */
  fan(half = 0.5, inner = 0, segU = 32, segV = 8): THREE.BufferGeometry {
    return cached(`fan:${half}:${inner}:${segU}:${segV}`, () => grid(segU, segV, (u, v, p, n) => {
      const a = (u * 2 - 1) * half, r = inner + (1 - inner) * v; p.set(Math.sin(a) * r, 0, Math.cos(a) * r); n.set(0, 1, 0);
    }));
  },
  /** 3D cone shell along +Y (apex at y = 1 when `apexUp`), base radius 1. */
  cone(segU = 32, segV = 12, apexUp = true): THREE.BufferGeometry {
    return cached(`cone:${segU}:${segV}:${apexUp}`, () => grid(segU, segV, (u, v, p, n) => {
      const a = u * TAU, r = apexUp ? 1 - v : v; p.set(Math.cos(a) * r, v, Math.sin(a) * r); n.set(Math.cos(a), 0.7, Math.sin(a)).normalize();
    }));
  },
  /** Crescent / slash arc in XZ: arc of `arc` radians centred on +Z, radius 1, max thickness `thick`, tapered ends.
   *  u along the arc, v across (0 inner → 1 outer). */
  crescent(arc = 2.4, thick = 0.3, segU = 48, segV = 4): THREE.BufferGeometry {
    return cached(`crescent:${arc}:${thick}:${segU}:${segV}`, () => grid(segU, segV, (u, v, p, n) => {
      const a = (u - 0.5) * arc, w = thick * Math.sin(Math.PI * u), r = 1 - w * 0.5 + w * v;
      p.set(Math.sin(a) * r, 0, Math.cos(a) * r); n.set(0, 1, 0);
    }));
  },
  /** Open cylinder along +Y (height 1, radius 1). Beams, pillars of light, heat columns. */
  beam(segU = 32, segV = 8): THREE.BufferGeometry {
    return cached(`beam:${segU}:${segV}`, () => grid(segU, segV, (u, v, p, n) => {
      const a = u * TAU; p.set(Math.cos(a), v, Math.sin(a)); n.set(Math.cos(a), 0, Math.sin(a));
    }));
  },
  /** Faceted crystal shard along +Z (length 1, max radius `r`): hexagonal bipyramid, flat-shaded (non-indexed). */
  shard(r = 0.16, sides = 6, back = 0.25): THREE.BufferGeometry {
    return cached(`shard:${r}:${sides}:${back}`, () => {
      const pos: number[] = [], uv: number[] = [];
      const ring: THREE.Vector3[] = [];
      for (let i = 0; i < sides; i++) { const a = (i / sides) * TAU; ring.push(new THREE.Vector3(Math.cos(a) * r * (i % 2 ? 0.8 : 1), Math.sin(a) * r * (i % 2 ? 0.8 : 1), 0)); }
      const tip = new THREE.Vector3(0, 0, 1 - back), tail = new THREE.Vector3(0, 0, -back);
      for (let i = 0; i < sides; i++) {
        const a = ring[i], b = ring[(i + 1) % sides], u0 = i / sides, u1 = (i + 1) / sides;
        pos.push(a.x, a.y, a.z, b.x, b.y, b.z, tip.x, tip.y, tip.z); uv.push(u0, back, u1, back, (u0 + u1) / 2, 1);
        pos.push(b.x, b.y, b.z, a.x, a.y, a.z, tail.x, tail.y, tail.z); uv.push(u1, back, u0, back, (u0 + u1) / 2, 0);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.computeVertexNormals();
      return g;
    });
  },
  /** Rolling surf bore moving toward +Z (a low, deep roller, NOT a sheet): x across (−0.5..0.5, width 1), unit height.
   *  Profile in (z, y): back foot (z −0.5) → long gentle back slope → broad rounded top (crest y 1 at z ≈ +0.2) → steep
   *  rounded front face → front foot (z +0.5). The top stays level across the width; the last ~14 % at each end tapers
   *  down to a closed tip; the ends sweep back (crescent bow −0.28 × depth). u across (0..1), v along the profile
   *  (0 back foot → ≈0.62 crest → 1 front foot). */
  wave(segU = 48, segV = 28): THREE.BufferGeometry {
    const PZ = [-0.5, -0.36, -0.2, -0.04, 0.1, 0.2, 0.3, 0.38, 0.44, 0.48, 0.5];
    const PY = [0.0, 0.14, 0.38, 0.66, 0.88, 0.98, 1.0, 0.92, 0.72, 0.4, 0.0];
    const prof = (v: number, out: THREE.Vector2) => {
      const f = Math.min(PZ.length - 1.0001, Math.max(0, v * (PZ.length - 1))), i = Math.floor(f), t = f - i;
      const i0 = Math.max(0, i - 1), i2 = Math.min(PZ.length - 1, i + 1), i3 = Math.min(PZ.length - 1, i + 2);
      const cr = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t);
      out.set(cr(PZ[i0], PZ[i], PZ[i2], PZ[i3]), cr(PY[i0], PY[i], PY[i2], PY[i3]));
    };
    const a = new THREE.Vector2(), b = new THREE.Vector2();
    return cached(`wave3:${segU}:${segV}`, () => grid(segU, segV, (u, v, p, n) => {
      const s = u * 2 - 1, hk = waveEnd(s), bow = -0.28 * s * s;
      prof(v, a); prof(Math.min(1, v + 0.01), b);
      const tz = b.x - a.x, ty = (b.y - a.y) * hk, tl = Math.hypot(tz, ty) || 1;
      // ends also pull in a little front-to-back so the roller closes off instead of ending in a cut
      p.set(u - 0.5, a.y * hk, a.x * (0.15 + 0.85 * hk) + bow);
      n.set(0, tz / tl, -ty / tl);
    }));
  },
  /** Camera-facing quad helper geometry (−0.5..0.5 in XY). */
  quad(): THREE.BufferGeometry { return cached('quad', () => new THREE.PlaneGeometry(1, 1)); },
};
