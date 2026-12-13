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
  /** 전방(+Z)은 둥글게, 뒤쪽은 서로 길이가 다른 불길로 모인다. */
  comet(): THREE.BufferGeometry {
    return cached('comet', () => grid(36, 20, (u, v, p, n) => {
      const a = -u * TAU, ph = (v - 0.5) * Math.PI, z = Math.sin(ph), tail = Math.max(0, -z);
      const c = Math.cos(a), s = Math.sin(a), lobe = Math.sin(5 * a + v * 9) + 0.55 * Math.sin(3 * a - 2);
      const r = Math.cos(ph) * (1 - 0.37 * tail + 0.17 * tail * lobe);
      p.set(c * r + 0.13 * tail * tail, s * r, z * (1 + 1.65 * tail + 1.5 * tail * Math.cos(ph) * lobe));
      n.set(c * Math.cos(ph), s * Math.cos(ph), z * (1 - 0.63 * tail)).normalize();
    }));
  },
  /** 굴러 올라가는 여러 불덩이가 겹친 폭발 외피. */
  blast(): THREE.BufferGeometry {
    return cached('blast', () => grid(40, 24, (u, v, p, n) => {
      const a = u * TAU, ph = (v - 0.5) * Math.PI, r = Math.cos(ph), h = Math.sin(ph);
      const fold = Math.sin(5 * a + 4 * h) * Math.cos(7 * h) + 0.58 * Math.cos(9 * a - 5 * h);
      const bulge = 0.94 + 0.17 * r * fold;
      n.set(Math.cos(a) * r, h, Math.sin(a) * r);
      p.copy(n).multiplyScalar(bulge);
      p.y += 0.28 * r * Math.max(0, h + 0.25) * (1 + Math.sin(6 * a + 0.8));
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
  /** +Z 방향의 결정. 중심 능선과 짧은 경사면마다 빛이 따로 반사된다. */
  shard(r = 0.16, sides = 6, back = 0.25): THREE.BufferGeometry {
    return cached(`shard:${r}:${sides}:${back}`, () => {
      const radius = [0, 0.74, 1, 0.76, 0], depth = [-back, -back * 0.42, 0, 0.27 * (1 - back), 1 - back];
      const g = grid(sides * 2, 4, (u, v, p, n) => {
        const row = Math.round(v * 4), edge = Math.round(u * sides * 2);
        const a = -TAU * (Math.floor(edge / 2) + 0.14 * (edge % 2)) / sides;
        const w = r * radius[row] * (0.94 + 0.06 * Math.cos(3 * a));
        p.set(w * Math.cos(a), w * Math.sin(a), depth[row] + 0.22 * w * Math.sin(2 * a));
        n.set(0, 0, 1);
      }).toNonIndexed();
      g.computeVertexNormals();
      return g;
    });
  },
  /** 높이와 절리 방향이 다른 네 개의 바위가 한 번에 솟는 지형. 하나의 메시로 그린다. */
  crag(variant: number): THREE.BufferGeometry {
    return cached(`crag:${variant}`, () => {
      const pos: number[] = [], uv: number[] = [];
      const width = [1, 0.83, 0.72, 0.76, 0.49, 0], height = [0, 0.29, 0.43, 0.46, 0.79, 1];
      for (let j = 0; j < 4; j++) {
        const axis = 2.22 * j + variant * 1.43, seed = 3.6 * variant + 2.5 * j;
        const h = j ? 0.44 + 0.18 * Math.cos(seed) : 1;
        const piece = grid(7, 5, (u, v, p, n) => {
          const k = Math.round(v * 5), a = TAU * u + axis, y = height[k];
          const w = (j ? 0.4 : 0.81) * width[k] * (1 + 0.12 * Math.sin(3 * a + seed) + 0.08 * Math.cos(2 * a + k));
          const offset = j ? 0.58 + 0.36 * y : 0.25 * y;
          const cut = k === 0 || k === 5 ? 0 : Math.sin(a - seed) * (k === 4 ? 0.15 : 0.065);
          p.set(Math.cos(axis) * offset + w * Math.cos(a), h * (y + cut), Math.sin(axis) * offset + 0.82 * w * Math.sin(a));
          n.set(0, 1, 0);
        }).toNonIndexed();
        pos.push(...piece.getAttribute('position').array);
        uv.push(...piece.getAttribute('uv').array);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.computeVertexNormals();
      return g;
    });
  },
  /** +Z로 밀려가는 파도. 앞으로 넘어진 마루 아래에 물이 안쪽으로 말려 들어간다. */
  wave(segU = 48, segV = 28): THREE.BufferGeometry {
    const PZ = [-0.5, -0.34, -0.18, -0.045, 0.085, 0.23, 0.36, 0.465, 0.485, 0.39, 0.29, 0.34, 0.5];
    const PY = [0.0, 0.07, 0.21, 0.47, 0.72, 0.93, 1.0, 0.93, 0.76, 0.79, 0.55, 0.22, 0.0];
    const prof = (v: number, out: THREE.Vector2) => {
      const f = Math.min(PZ.length - 1.0001, Math.max(0, v * (PZ.length - 1))), i = Math.floor(f), t = f - i;
      const i0 = Math.max(0, i - 1), i2 = Math.min(PZ.length - 1, i + 1), i3 = Math.min(PZ.length - 1, i + 2);
      const cr = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t);
      out.set(cr(PZ[i0], PZ[i], PZ[i2], PZ[i3]), cr(PY[i0], PY[i], PY[i2], PY[i3]));
    };
    const a = new THREE.Vector2(), b = new THREE.Vector2();
    return cached(`wave3:${segU}:${segV}`, () => grid(segU, segV, (u, v, p, n) => {
      const s = u * 2 - 1, hk = waveEnd(s), bow = -0.28 * s * s;
      const peak = hk * (0.94 + 0.087 * Math.cos(11 * s + 1.2) + 0.055 * Math.sin(22 * s));
      const depth = 0.15 + 0.85 * hk;
      prof(v, a); prof(v + (v < 1 ? 0.005 : -0.005), b);
      const tz = (b.x - a.x) * depth, ty = (b.y - a.y) * peak;
      p.set(u - 0.5, a.y * peak, a.x * depth + bow);
      n.set(0, tz, -ty).normalize().multiplyScalar(v < 1 ? 1 : -1);
    }));
  },
  /** Camera-facing quad helper geometry (−0.5..0.5 in XY). */
  quad(): THREE.BufferGeometry { return cached('quad', () => new THREE.PlaneGeometry(1, 1)); },
};
