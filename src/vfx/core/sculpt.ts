// 주문별 실루엣과 흐름. 생성 시 한 번만 좌표를 계산하며 동일한 원본은 모든 시전이 공유한다.
import * as THREE from 'three';
import type { MeshFx, SurfacePreset } from './meshfx';

type Profile = (p: THREE.Vector3, u: number, v: number, angle: number) => void;
const profiles = {
  // 깎인 현무암, 용암 덩어리, 얼음 껍질은 같은 구에서도 다른 파단면을 가진다.
  basalt(p, u, v, a) {
    const h = p.y;
    p.multiplyScalar(0.98 + 0.14 * Math.sin(4*a + 6*h) * Math.sin(v*Math.PI) + 0.06 * Math.cos(9*a - h*4));
    p.x += 0.15*h; p.y *= 0.91;
  },
  molten(p, u, v, a) {
    const h = p.y;
    p.multiplyScalar(0.97 + Math.sin(v*Math.PI) * (0.14*Math.sin(5*a+h*7) + 0.09*Math.cos(3*a-h*4)));
    p.y += 0.14 * Math.sin(v*Math.PI) * Math.cos(4*a);
  },
  frost(p, u, v, a) {
    const shoulder = Math.sin(v*Math.PI), h = p.y;
    p.multiplyScalar(0.9 + shoulder*(0.12 + 0.085*Math.cos(a*6) + 0.045*Math.sin(3*a+7*h)));
    p.y += 0.29 * Math.max(0,h) * shoulder * Math.sin(5*a+1.2);
    p.z -= 0.12 * h;
  },
  // 3차원으로 휘어진 칼날. 앞날을 가늘게 세우고 뒤쪽 능선을 굽힌다.
  scythe(p, u, v) {
    const rise = Math.sin(Math.PI*u);
    p.y = rise*(0.32*Math.sin(5.6*u) + 0.16*Math.sin(v*Math.PI) - 0.09*v);
    p.z -= 0.28*(1-v)*rise*rise; p.x *= 1.13;
  },
  squall(p, u, v) {
    p.y = Math.sin(Math.PI*u)*(0.45*Math.cos(4.6*u)+0.13*v);
    p.x *= 1.27; p.z *= 0.85 + 0.17*v;
  },
  eddy(p, u, v, a) {
    p.y += Math.sin(v*Math.PI)*(0.12+0.09*Math.sin(5*a+7*v));
    p.multiplyScalar(1 + 0.05*Math.sin(5*a+8*v));
  },
  veil(p, u, v, a) {
    const fold = Math.sin(a*8-6*v) + 0.41*Math.cos(a*15-10*v);
    p.x *= 0.98 + 0.08 * fold; p.z *= 0.98 + 0.08 * fold;
    p.y += 0.155*Math.sin(Math.PI*v)*fold;
  },
  cloak(p, u, v, a) {
    p.x *= 1.46 + 0.37*Math.cos(a*5 + v*4);
    p.z += 1.14*(1-v)*(1-v); p.y += 0.14*(1-v)*Math.sin(a*4+1);
  },
  current(p, u, v, a) {
    const r = 1 + 0.09*Math.cos(a*4-12*v) + 0.06*Math.cos(3*a-7*v);
    p.x = r*p.x + 0.12*v*Math.sin(6*v);
    p.z = r*p.z + 0.18*v*Math.cos(5*v); p.y += Math.pow(v,4)*0.16*Math.cos(5*a);
  },
  inferno(p, u, v, a) {
    const r = 1 + 0.12*Math.cos(a*3-11*v) + 0.05*Math.sin(a*7-25*v);
    p.x = r*p.x + 0.18*v*Math.sin(8*v); p.z = r*p.z + 0.13*v*Math.cos(7*v);
    p.y += Math.pow(v,5)*(0.11*Math.sin(9*a)+0.04*Math.cos(14*a));
  },
  tsunami(p, u, v) {
    const x = 2*u-1, crest = p.y*p.y;
    p.y *= 0.96+0.10*Math.cos(9*x);
    p.z += 0.14*crest*(1+Math.sin(x*13)) - 0.12*Math.sin(Math.PI*v)*x*x;
  },
  mushroom(p, u, v, a) {
    const edge = (1-v)*(1-v);
    const w = 1 + edge*(0.12*Math.cos(5*a)+0.04*Math.cos(12*a)) - 0.19*v;
    p.x = p.x*w + 0.19*v; p.z *= w;
    p.y = 0.8*p.y + edge*0.19*Math.sin(a*4+0.4) + 0.23*Math.sin(v*Math.PI);
  },
  stem(p, u, v, a) {
    const w = 0.86+0.52*Math.cos(v*Math.PI*2)+0.12*Math.sin(6*a+v);
    p.x = p.x*w + 0.4*Math.sin(v*Math.PI); p.z *= w;
  },
  chasm(p, u, v, a) {
    // 지면 아래로 가라앉지 않도록 절리로 끊어진 바깥 턱을 위로 세운다.
    const step = Math.floor(u*17)%17, k = 0.5+0.5*Math.sin(step*32.7);
    const w = 0.94+0.08*k+0.05*Math.sin(a*7);
    p.x *= w; p.z *= w;
    p.y += (0.16+0.64*k)*Math.sin(Math.PI*v)*v + 0.08*Math.sin(a*10)*v;
  },
  shroud(p,u,v,a) {
    const r = 1 + 0.10*Math.cos(5*a-4*v);
    p.x *= r; p.z *= r; p.y += Math.sin(Math.PI*v)*0.16*Math.sin(a*5+3*v);
  },
  spectral(p,u,v,a) {
    const d = Math.max(0,0.6-v);
    p.y -= d*(1.35+0.45*Math.sin(a*6)); p.z += d*d*2.6;
    p.x *= 1+0.16*Math.sin(a*5+7*v);
  },
  iceShelf(p,u,v) {
    const s = Math.sin(Math.PI*v), r = 1-0.08*v*v*(1+Math.sin(41*u)*Math.cos(17*u));
    p.x *= r; p.z *= r; p.y += s*(0.11+0.075*Math.sin(u*25+3*v));
  },
  geyser(p,u,v,a) {
    const r = 1 + v*(0.23*Math.cos(a*5-5*v) + 0.32*Math.sin(v*12));
    p.x *= r; p.z *= r;
    p.y *= 1+v*v*0.19*Math.cos(7*a+v);
  },
  fluke(p,u,v) {
    p.x *= 1.7 - 0.36*v; p.y *= 0.7;
    p.z -= p.x*p.x*0.54;
  },
  bile(p,u,v) {
    p.y += Math.sin(v*Math.PI)*(0.11+0.14*Math.cos(18*u-6*v));
    const r = 1-v*0.075*(1+Math.cos(22*u));
    p.x *= r; p.z *= r;
  },
  orbit(p,u,v,a) {
    p.y += 0.13 * Math.cos(2*a+v*2) * Math.sin(v*Math.PI);
    p.x *= 1+0.08*Math.sin(a*3+v*6);
  },
  floe(p,u,v) {
    const h = v*v, ridge = Math.pow(0.5+0.5*Math.cos(u*41), 3);
    const r = 1 - 0.075*Math.sin(v*Math.PI) + 0.05*h*ridge;
    p.x *= r; p.z *= r;
    p.y *= 1+h*(0.62*ridge+0.11*Math.sin(u*20));
  },
  robe(p,u,v,a) {
    const fold = 1+(1-v)*0.11*Math.sin(9*a+v*3);
    p.x *= fold; p.z = p.z*fold-0.25*(1-v)**3;
    p.y += 0.085*(1-v)**3*(1+Math.cos(5*a));
  },
  hat(p,u,v,a) {
    const brim = 1 + 0.9*Math.exp(-20*v);
    p.x = p.x*brim-0.89*v*v; p.z *= brim;
    p.y += 0.05*Math.sin(a*2)*(1-v)-0.26*v**4;
  },
  wail(p,u,v) {
    const wave = Math.sin(u*19-8*v);
    p.y += Math.sin(v*Math.PI)*(0.63+0.53*wave);
    p.z *= 1-0.13*v*(1+Math.sin(u*25));
  },
  finger(p) {
    const h = (p.y+1)*0.5;
    const joint = 0.9+0.16*Math.cos(6*Math.PI*h)-0.17*h;
    p.x *= joint; p.z = p.z*joint+0.96*h**3;
  },
} satisfies Record<string, Profile>;

const shapes = new WeakMap<THREE.BufferGeometry, Map<string, THREE.BufferGeometry>>();
export function sculpt(source: THREE.BufferGeometry, kind: keyof typeof profiles): THREE.BufferGeometry {
  let variants = shapes.get(source);
  if (!variants) { variants = new Map(); shapes.set(source, variants); }
  const cached = variants.get(kind);
  if (cached) return cached;
  const g = source.clone(), pos = g.getAttribute('position'), uv = g.getAttribute('uv');
  const p = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    profiles[kind](p, uv.getX(i), uv.getY(i), 2*Math.PI*uv.getX(i));
    pos.setXYZ(i,p.x,p.y,p.z);
  }
  g.computeVertexNormals();
  g.computeBoundingSphere(); variants.set(kind,g);
  return g;
}

type Colour = readonly [number, number, number];
type Path = (i: number, u: number, w: number, p: THREE.Vector3) => void;
export interface Threads { geometry(): THREE.BufferGeometry; surface: SurfacePreset }

/** 여러 물줄기·불길·궤도를 하나의 메시로 묶는다. u는 길이, w는 중심선 기준 좌우 폭이다. */
export function strands(count: number, steps: number, speed: number, from: Colour, to: Colour, path: Path): Threads {
  let cache: THREE.BufferGeometry | undefined;
  return {
    surface: { ramp: 0, tint: from, filament: [to[0], to[1], to[2], speed] },
    geometry() {
      if (cache) return cache;
      const pos: number[] = [], uv: number[] = [], idx: number[] = [];
      const p = new THREE.Vector3();
      for (let i = 0; i < count; i++) {
        for (let k = 0; k <= steps; k++) {
          const u = k / steps, a = pos.length / 3;
          for (const side of [-1,1]) {
            path(i, u, side, p);
            pos.push(p.x,p.y,p.z); uv.push(i+u*0.9999, 0.5+side*0.5);
          }
          if (k < steps) idx.push(a, a+1, a+2, a+2, a+1, a+3);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos,3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv,2));
      g.setIndex(idx); g.computeVertexNormals(); g.computeBoundingSphere();
      return cache = g;
    },
  };
}

export function polar(p: THREE.Vector3, a: number, r: number, y: number): void {
  p.set(r*Math.cos(a),y,r*Math.sin(a));
}

export function place(f: MeshFx, x: number, y: number, z: number, r: number, height: number, yaw: number, alpha: number, depth = r): void {
  const m = f.mesh;
  m.position.set(x,y,z); m.rotation.set(0,yaw,0);
  m.scale.set(r,height,depth); f.alpha = Math.max(0, alpha);
}
