import * as T from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { FOG_GLSL, GU, patchLights } from './globals';
import { tex } from './materials';
import type { SimApi } from '../sim/api';
import { Surface, type EnvObject, type WorldData } from '../world/types';

type Detail = 'dryBrush' | 'sporePod' | 'heatVent' | 'manaConduit' | 'flame';
const TAU = 2 * Math.PI;

// 반응 지점은 통과 가능한 낮은 실루엣을 유지한다. 종류마다 하나의 원형을 만들어 인스턴싱한다.
function prototypeFor(kind: Detail): T.BufferGeometry {
  const parts: T.BufferGeometry[] = [];
  const add = (shape: T.BufferGeometry, hue: number, glow = 0) => {
    const g = shape.index ? shape.toNonIndexed() : shape;
    const count = g.getAttribute('position').count;
    const c = new T.Color(hue), colors = new Float32Array(count * 3);
    for (let j = 0; j < count; j++) c.toArray(colors, j * 3);
    g.setAttribute('color', new T.BufferAttribute(colors, 3));
    g.setAttribute('glow', new T.BufferAttribute(new Float32Array(count).fill(glow), 1));
    g.deleteAttribute('uv');
    parts.push(g);
  };
  const at = (a: number, r: number, h: number) => new T.Vector3(Math.cos(a)*r, h, Math.sin(a)*r);
  // 가는 가지와 휘어진 잎은 같은 단면을 공유하고 폭과 두께를 독립적으로 바꾼다.
  function sprig(path: T.Vector3[], widths: number[], color: number, flat = 1, glow = 0) {
    const curve = new T.CatmullRomCurve3(path);
    const g = new T.BufferGeometry();
    const points: number[] = [], indices: number[] = [];
    const right = new T.Vector3(), up = new T.Vector3();
    for (let i = 0; i < widths.length; i++) {
      const t = i / (widths.length-1), c = curve.getPoint(t), tangent = curve.getTangent(t);
      // 이전 단면의 가로 방향을 새 접선의 수직면에 투영해 굴곡에서 비틀리지 않게 한다.
      right.addScaledVector(tangent, -tangent.dot(right));
      if (right.lengthSq() < 1e-6) {
        right.set(0,1,0);
        if (Math.abs(tangent.y) > 0.98) right.set(1,0,0);
        right.crossVectors(tangent, right);
      }
      right.normalize();
      up.crossVectors(right, tangent);
      for (let j = 0; j < 6; j++) {
        const a = TAU*j/6;
        const p = c.clone().addScaledVector(right, widths[i]*Math.cos(a))
          .addScaledVector(up, widths[i]*(flat*Math.sin(a) + (1-flat)*0.38*Math.cos(a)**2));
        points.push(p.x,p.y,p.z);
        if (i) {
          const k = i*6+j, next = i*6+(j+1)%6;
          indices.push(k-6,k,next-6, k,next,next-6);
        }
      }
    }
    g.setAttribute('position', new T.Float32BufferAttribute(points, 3));
    g.setIndex(indices);
    g.computeVertexNormals();
    add(g, color, glow);
  }
  if (kind === 'dryBrush') {
    for (let i = 0; i < 12; i++) {
      const a = i*2.4, r = 0.12 + 0.071*(i%6), h = 0.41 - r*0.38 + 0.16*Math.cos(3.9*i);
      const start = at(a, r*0.55, -0.08), fork = at(a-0.24, r*0.79, h*0.42);
      const bend = at(a+0.22,r*1.14,h*0.83), end = at(a+0.09,r*1.64,h);
      sprig([start,fork,bend,end], [0.04,0.033,0.023,0.021,0.012,0.002], 0x714732);
      for (let j = 0; j < 3; j++) {
        const base = [fork,bend,end][j], b = a + 1.7*j - 1.2;
        const tip = base.clone().add(at(b, 0.15, 0.065 + 0.068*Math.sin(j+i)));
        const elbow = base.clone().lerp(tip,0.43).add(at(b+1,0.03,0.058));
        sprig([base,elbow,tip], [0.013,0.011,0.006,0.001], 0x9b693c);
        if ((j+i)%3 === 0) continue;
        sprig([elbow,tip.clone().add(at(b,0.04,0.018)),tip.clone().add(at(b,0.12,-0.061))],
          [0.004,0.037,0.029,0.001], i%2 ? 0xb78045 : 0xaa6237,0.16);
      }
    }
  } else if (kind === 'sporePod') {
    for (let i = 0; i < 5; i++) {
      const a = i*2.4, size = i ? 0.54 + 0.17*Math.cos(i*3) : 1;
      const c = at(a, i ? 0.32+0.06*Math.sin(i) : 0, 0);
      const center = (y: number) => at(a, size*(0.25*y*y-0.062*Math.sin(7*y)), y*size).add(c);
      const surface = (angle: number, radius: number, y: number) => {
        const flute = Math.cos(5*angle+2.3*y+i);
        const rim = T.MathUtils.smoothstep(y,0.61,0.75);
        return at(angle,radius*size*(1+0.129*flute+rim*0.16*Math.sin(3*angle)),
          size*rim*(0.041*flute+0.052*Math.sin(angle+a))).add(center(y));
      };
      const profile = [[0,-0.09],[0.17,0.043],[0.111,0.14],[0.138,0.234],[0.228,0.36],[0.255,0.479],
        [0.219,0.578],[0.135,0.667],[0.113,0.704],[0.159,0.765],[0.097,0.759],[0.062,0.694],[0,0.622]];
      const sides = i ? 20 : 30;
      const pod = new T.LatheGeometry(profile.map(([x,y])=>new T.Vector2(x,y)),sides);
      const pos = pod.getAttribute('position');
      for (let j = 0; j < pos.count; j++) {
        const [r,y] = profile[j%profile.length], angle = Math.PI/2 - TAU*Math.floor(j/profile.length)/sides;
        const p = surface(angle,r,y);
        pos.setXYZ(j,p.x,p.y,p.z);
      }
      pod.computeVertexNormals();
      add(pod,i%2 ? 0x707438 : 0x495331);
      for (let j = 0; j < 6; j++) {
        const b = j*2.4+a, y = 0.47+0.109*Math.cos(j*1.85);
        const p = surface(b,0.243-2.54*(y-0.47)**2,y);
        const spore = new T.SphereGeometry(size*(0.027+0.012*Math.sin(3.9*j)),7,5);
        add(spore.scale(1,1.63,1).rotateZ(0.35).rotateY(-b).translate(p.x,p.y,p.z),0xe8ab42,0.76);
      }
      for (let j = 0; j < (i ? 4 : 7); j++) {
        const b = a+2.4*j;
        sprig([center(0),surface(b,0.182,0.146),surface(b+0.17,0.321,0.254),
            surface(b+0.29,0.412,0.344),surface(b+0.5,0.511,0.251+0.197*Math.sin(2*j+i))],
          [0.026,0.079,0.126,0.128,0.111,0.063,0.002].map(w=>w*size),
          j%2 ? 0x495331 : 0x707438,0.17);
      }
      const lip = new T.TorusGeometry(1,0.1,5,sides);
      const rim = lip.getAttribute('position');
      for (let j = 0; j < rim.count; j++) {
        const b = Math.PI/2-TAU*(j%(sides+1))/sides;
        const p = surface(b,0.131*Math.hypot(rim.getX(j),rim.getY(j)),0.764+0.14*rim.getZ(j));
        rim.setXYZ(j,p.x,p.y,p.z);
      }
      lip.computeVertexNormals();
      add(lip,0xcad477,0.47);
    }
  } else if (kind === 'flame') {
    for (let i = 0; i < 7; i++) {
      const a = i*TAU/6, r = i === 6 ? 0 : 0.22, h = i === 6 ? 0.89 : 0.48 + 0.17*Math.sin(i*4);
      sprig([at(a,r,-0.06),at(a+0.21,r*1.18+0.03,h*0.26),at(a-0.16,r*0.93,h*0.56),
        at(a-0.56,r*0.55+0.067,h*0.79),at(a-1,r*0.52+0.03,h)],
        [0.06,0.131,0.145,0.119,0.076,0.034,0.002],0xff7926,0.94,2.9);
    }
  } else if (kind === 'heatVent') {
    // 각 조각은 안쪽 절벽부터 솟구친 능선을 지나 바깥쪽 지면까지 이어진다.
    const rim = (a: number) => 0.425 + 0.077*Math.sin(3*a) + 0.049*Math.cos(7*a);
    for (let i = 0; i < 14; i++) {
      const pts: number[] = [], indices: number[] = [];
      const peak = 0.175+0.091*Math.sin(2.2*i)+0.174*Math.max(0,Math.sin(i*0.85));
      for (let j = 0; j <= 3; j++) {
        const a = (i+(j*0.32))*TAU/14, r = rim(a), h = peak*(1+0.16*Math.sin(a*16));
        for (const p of [at(a,r,-0.045),at(a,r*0.96,h*0.81),at(a,r+0.087,h),
                         at(a,r+0.227,h*0.76),at(a,r+0.443+0.092*Math.cos(5*a),-0.062)]) pts.push(p.x,p.y,p.z);
        if (j) for (let k = 0; k < 4; k++) {
          const v = j*5+k;
          indices.push(v-5,v,v+1, v-5,v+1,v-4);
        }
      }
      indices.push(0,1,2,0,2,3,0,3,4,15,17,16,15,18,17,15,19,18);
      const slab = new T.BufferGeometry();
      slab.setAttribute('position',new T.Float32BufferAttribute(pts,3));
      slab.setIndex(indices);
      const facets = slab.toNonIndexed();
      facets.computeVertexNormals();
      add(facets,i%2 ? 0x423944 : 0x535265);
      if (i%2) {
        const a = TAU*i/14;
        sprig([at(a,0.264,0.036),at(a,0.457,0.038),at(a,0.681,0.022)],
              [0.019,0.018,0.002],0xe34c1a,0.73,1.6);
      }
    }
    add(new T.CylinderGeometry(0.548,0.55,0.11,28).translate(0,-0.018,0),0xe34c1a,1.2);
    for (let i = 0; i < 25; i++) {
      const p = at(i*2.4,0.097*Math.sqrt(i),0.036+0.009*Math.cos(i));
      const shard = new T.IcosahedronGeometry(0.114+0.027*Math.cos(2.73*i),0);
      add(shard.scale(1.23,0.32,0.89).rotateZ(0.18*Math.sin(i)).rotateY(i).translate(p.x,p.y,p.z),
          i%2 ? 0x372127 : 0x423944);
      if (i%3) {
        const q = at(i*2.4,0.71+0.185*Math.sin(i),0.011);
        const chip = new T.IcosahedronGeometry(0.067+0.036*Math.sin(i*2.7),0);
        add(chip.scale(1.35,0.79,0.83).rotateY(i).translate(q.x,q.y,q.z),0x423944);
      }
    }
  } else {
    add(new T.LatheGeometry([[0,-0.076],[0.68,-0.076],[0.706,0.031],[0.643,0.119],[0.508,0.13],
      [0.443,0.068],[0,0.049]].map(([x,y])=>new T.Vector2(x,y)),24),0x423944);
    for (let i = 0; i < 6; i++) {
      const a = TAU*i/6;
      sprig([at(a,0.691,0),at(a,0.563,0.178),at(a,0.441,0.209),at(a,0.31,0.36)],
        [0.093,0.136,0.122,0.07,0.002],0x535265,0.59);
    }
    for (const r of [0.17,0.37]) add(new T.TorusGeometry(r,0.024,6,24).rotateX(Math.PI/2)
      .translate(0,0.078,0),0x7cc8ff,1.65);
    add(new T.LatheGeometry([[0,0.14],[0.155,0.307],[0.12,0.522],[0,0.741]]
      .map(([x,y])=>new T.Vector2(x,y)),7).toNonIndexed(),0x718bff,1.2);
  }
  return mergeGeometries(parts)!;
}

function detailMaterial(flame: boolean) {
  const mat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.79 });
  mat.customProgramCacheKey = () => 'fieldDetails-' + flame;
  mat.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, GU, { tDetail: { value: tex('field_crag.webp', true, [128,128,128]) } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        uniform float uTime; uniform vec4 uWind; attribute float glow; varying float vGlow; varying vec3 vW;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vGlow = glow;
        ${flame ? `
          float h = max(0., position.y);
          float t = uTime * 5.1 + instanceMatrix[3].x + position.x * 4.;
          transformed.y *= 0.92 + 0.13*sin(t) + 0.09*sin(t * 2.3);
          transformed.xz += h*h * (vec2(sin(t), cos(t*1.38))*0.16 + uWind.xz * uWind.y * 0.46);
          vGlow *= 1.36 - h;
        ` : ''}
        vW = (modelMatrix * instanceMatrix * vec4(transformed,1.)).xyz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D tDetail; uniform float uTime; varying float vGlow; varying vec3 vW;
        ${FOG_GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb *= 0.59 + 2.2 * texture2D(tDetail, vW.xz*0.24 + vW.y*vec2(0.16,0.23)).g;`)
      .replace('#include <emissivemap_fragment>', `totalEmissiveRadiance = vColor.rgb * vGlow * (1.0 + 0.14*sin(uTime*3.0+vW.x));`)
      .replace('#include <fog_fragment>', '#include <fog_fragment>\ngl_FragColor.rgb = aaFog(gl_FragColor.rgb, vW);');
    shader.fragmentShader = patchLights(shader.fragmentShader);
  };
  return mat;
}

type Entry = { index: number; matrix: T.Matrix4; bounds: T.Sphere; active: boolean };
type Batch = { mesh: T.InstancedMesh; entries: Entry[] };

// 지형과 같은 격자 및 대각선으로 웅덩이를 밀착시킨다. 낭떠러지 밖으로 뻗는 셀은 제외한다.
function puddleGeometry(w: WorldData, o: EnvObject): T.BufferGeometry {
  const n = w.cells, half = n * w.cell / 2, s = n+1;
  const x0 = Math.max(0, Math.floor((o.x + half - o.r) / w.cell));
  const z0 = Math.max(0, Math.floor((o.z + half - o.r) / w.cell));
  const x1 = Math.min(n, Math.ceil((o.x + half + o.r) / w.cell));
  const z1 = Math.min(n, Math.ceil((o.z + half + o.r) / w.cell));
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let z=z0; z<=z1; z++) for (let x=x0; x<=x1; x++) {
    const k = z*s+x, wx = x*w.cell-half, wz = z*w.cell-half;
    const i = pos.length/3, row = x1-x0+1;
    pos.push(wx, w.height[k]+0.016, wz);
    uv.push((wx-o.x)/o.r, (wz-o.z)/o.r);
    if (x<x1 && z<z1 && Math.min(w.land[k],w.land[k+1],w.land[k+s],w.land[k+s+1]) > 0)
      idx.push(i,i+row,i+row+1, i,i+row+1,i+1);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function waterMaterial(): T.MeshStandardMaterial {
  const mat = new T.MeshStandardMaterial({ color: 0x447b86, roughness: 0.16, transparent: true, depthWrite: false });
  mat.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, GU);
    shader.vertexShader = 'varying vec2 vBasin; varying vec3 vW;\n' + shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nvBasin = uv; vW = position;');
    shader.fragmentShader = 'varying vec2 vBasin; varying vec3 vW; uniform float uTime;\n' + FOG_GLSL + shader.fragmentShader
      .replace('#include <map_fragment>', `
        float radius = length(vBasin) + 0.063*sin(vW.x*4.)*cos(vW.z*5.3);
        float wave = sin(vW.x*5.2+uTime*1.8) + cos(vW.z*6.4+vW.x*2.6-uTime*2.4);
        diffuseColor.a = 0.46 * (1.0-smoothstep(0.81,0.99,radius));
        diffuseColor.rgb *= 0.84 + wave*0.07 + smoothstep(0.7,0.97,radius);
      `)
      .replace('#include <normal_fragment_maps>', 'normal = normalize(normal + mat3(viewMatrix)*vec3(wave*0.041,0.,sin(wave)*0.062));')
      .replace('#include <fog_fragment>', '#include <fog_fragment>\ngl_FragColor.rgb = aaFog(gl_FragColor.rgb, vW);');
    shader.fragmentShader = patchLights(shader.fragmentShader);
  };
  return mat;
}

/** 월드 생성 시 예약된 반응 지점만 표시한다. 주문이 만든 일시적 지점은 기존 효과가 담당한다. */
export class FieldDetails {
  readonly group = new T.Group();
  private batches: Batch[] = [];
  private readonly solid = detailMaterial(false);
  private readonly fire = detailMaterial(true);
  private readonly water = waterMaterial();
  private pools: { mesh: T.Mesh; index: number }[] = [];

  constructor(world: WorldData) {
    const kinds = new Map<Detail, Entry[]>();
    const place = (kind: Detail, index: number, x: number, y: number, z: number, scale: number, angle: number) => {
      const matrix = new T.Matrix4().makeRotationY(angle).scale(new T.Vector3(scale,scale,scale)).setPosition(x,y,z);
      if (!kinds.has(kind)) kinds.set(kind, []);
      const bounds = new T.Sphere(new T.Vector3(x,y,z), 1.7*scale);
      kinds.get(kind)!.push({ index, matrix, bounds, active: true });
    };
    world.envObjects.forEach((o,index) => {
      if (o.kind === 'puddle') {
        const x = Math.floor(o.x/world.cell + world.cells/2), z = Math.floor(o.z/world.cell + world.cells/2);
        if (world.surface[z*world.cells+x] === Surface.Water) return; // 상시 침수 구역의 물은 지형이 처리한다.
        const mesh = new T.Mesh(puddleGeometry(world,o), this.water);
        mesh.name = 'field-puddle';
        mesh.receiveShadow = true;
        this.group.add(mesh); this.pools.push({ mesh, index });
        return;
      }
      if (o.kind !== 'heatVent' && o.kind !== 'sporePod' && o.kind !== 'dryBrush' && o.kind !== 'manaConduit') return;
      if (o.kind === 'manaConduit' && world.props.some(p => /^(Obelisk|CoreEngine)/.test(p.module) && Math.hypot(p.x-o.x, p.z-o.z)<1)) return;
      place(o.kind, index, o.x, o.y, o.z, Math.min(1.28, o.r * 0.68), index*2.4);
    });
    for (const p of world.props) if (p.module === 'Brazier_A') {
      const index = world.envObjects.findIndex(o => o.kind === 'brazier' && Math.hypot(p.x-o.x,p.z-o.z)<0.1);
      place('flame', index, p.x,p.y+1.55*p.scale,p.z,p.scale,0);
    }
    for (const [kind, entries] of kinds) {
      const mesh = new T.InstancedMesh(prototypeFor(kind), kind === 'flame' ? this.fire : this.solid, entries.length);
      mesh.name = 'field-' + kind;
      mesh.receiveShadow = kind !== 'flame';
      entries.forEach((e,i) => mesh.setMatrixAt(i,e.matrix));
      mesh.computeBoundingSphere();
      mesh.boundingSphere!.radius += 0.8;
      this.group.add(mesh);
      this.batches.push({ mesh, entries });
    }
  }

  update(sim?: SimApi, frustum?: T.Frustum): void {
    for (const {mesh,index} of this.pools) mesh.visible = sim?.environmentActive?.(index) ?? true;
    for (const { mesh, entries } of this.batches) {
      let dirty = false;
      for (const e of entries) {
        const enabled = e.index < 0 || (sim?.environmentActive?.(e.index) ?? true);
        const visible = enabled && (!frustum || frustum.intersectsSphere(e.bounds));
        if (visible !== e.active) { e.active = visible; dirty = true; }
      }
      if (dirty) {
        mesh.count = 0;
        for (const e of entries) if (e.active) mesh.setMatrixAt(mesh.count++, e.matrix);
        mesh.instanceMatrix.needsUpdate = true;
      }
    }
  }

  dispose(): void {
    for (const { mesh } of this.batches) { mesh.geometry.dispose(); mesh.dispose(); }
    for (const {mesh} of this.pools) mesh.geometry.dispose();
    this.fire.dispose(); this.solid.dispose(); this.water.dispose();
  }
}
