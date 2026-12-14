// 전투용 관절 모델. 같은 관절의 장갑·문양·발광부는 생성할 때 한 메시로 병합한다.
import * as T from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { GU, FOG_GLSL, PLAYER_VIEW_GLSL, patchLights } from './globals';
import { RELIEF_GLSL } from './mineral';
import type { StrikePoint } from '../sim/bossStrike';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { SimApi } from '../sim/api';

export type Arena = NonNullable<SimApi['bossArena']>;
export type Animate = (b:Arena,t:number,enter:number)=>void;
export type Joint = T.Group;
type Part=T.BufferGeometry;
type Section=[number,number,number,number,number?];

export const {sin,cos,PI}=Math;
export const tau=2*PI;
export const gold=0xffbc51, brass=0xba6927, ivory=0xfff1bb, ink=0x0c0618;
export function joint(parent:Joint,x=0,y=0,z=0) {
  const g=new T.Group();
  parent.add(g);
  g.position.set(x,y,z);
  return g;
}
const localTarget=new T.Vector3();
// 부모 관절의 회전·좌우 반전과 관계없이 공격 부위를 실제 충돌 지점에 놓는다.
export function reach(g:Joint,p:StrikePoint,ground:number,weight:number,dy=0) {
  localTarget.set(p.x,ground+p.up+dy,p.z);
  g.parent!.worldToLocal(localTarget);
  g.position.lerp(localTarget,weight);
}

export function ease(v:number) {
  const x=Math.min(1,Math.max(0,v));
  return x*x*(3-2*x);
}
// 타격 직전까지 준비하고 타격 순간에 정점, 이후 천천히 복귀한다.
export function strike(t:number,at:number,tail=.55,lead=.18) {
  return ease(1+(t-at)/lead)*(1-ease((t-at)/tail));
}
export function brace(t:number,at:number) {
  return ease(t/(at*.78))*(1-ease((t-at+.21)/.21));
}

// 음수 색은 자체 발광, -1은 현재 기관 원소를 따라가는 도선이다.
function part(geo:Part,c:number,x=0,y=0,z=0,a=0) {
  const g=geo.index?geo.toNonIndexed():geo;
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  const tint=new T.Color(c===-1 ? 0xffffff : Math.abs(c));
  const n=g.attributes.position.count;
  const colors=new T.BufferAttribute(new Float32Array(n*3),3);
  for(let i=0;i<n;i++) colors.setXYZ(i,tint.r,tint.g,tint.b);
  g.setAttribute('color',colors);
  g.setAttribute('heat',new T.BufferAttribute(new Float32Array(n).fill(c===-1 ? 2 : c<0 ? 1 : 0),1));
  return g.rotateZ(a).translate(x,y,z);
}
export const gem=(c:number,x:number,y:number,z:number,w:number,h:number,d:number,a=0)=>
  part(new T.OctahedronGeometry().scale(w,h,d),c,x,y,z,a);
export const box=(c:number,x:number,y:number,z:number,w:number,h:number,d:number,a=0)=>
  part(new RoundedBoxGeometry(w,h,d,1,Math.min(.104,w*.19,h*.19,d*.19)),c,x,y,z,a);
export const drum=(c:number,x:number,y:number,z:number,r:number,h:number,n=10,front=false)=>{
  const g=new T.CylinderGeometry(r,r,h,n);
  if(front) g.rotateX(PI/2);
  return part(g,c,x,y,z);
};
export const ring=(c:number,x:number,y:number,z:number,r:number,w:number,arc=tau,a=0)=>
  part(new T.TorusGeometry(r,w,5,Math.ceil(48*arc/tau),arc),c,x,y,z,a);

// 중심선의 폭과 등선을 단면마다 정한다. 휘어진 깃, 손톱, 갈고리를 같은 방식으로 조형한다.
export function crest(c:number,...path:Section[]) {
  const verts:number[]=[];
  let prev:number[][]=[];
  for(let i=0;i<path.length;i++) {
    const [x,y,z,w,h=w*.59]=path[i];
    const start=path[Math.max(0,i-1)],end=path[Math.min(i+1,path.length-1)];
    const a=Math.atan2(end[1]-start[1],end[0]-start[0]);
    const u=sin(a)*w,v=-cos(a)*w;
    const row=[[x+u,y+v,z],[x,y,z+h],[x-u,y-v,z],[x,y,z-h]];
    if(i) for(let j=0;j<4;j++) {
      const k=(j+1)%4;
      verts.push(...prev[j],...prev[k],...row[j],...row[j],...prev[k],...row[k]);
    }
    if(i===0||i===path.length-1) verts.push(...row[0],...row[1],...row[2],...row[2],...row[3],...row[0]);
    prev=row;
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(verts,3));
  return part(g,c);
}

export class Sculpt {
  private parts=new Map<Joint,Part[]>();
  add(g:Joint,...p:Part[]) {
    if(!this.parts.has(g)) this.parts.set(g,[]);
    this.parts.get(g)!.push(...p);
  }
  finish(mat:T.Material) {
    for(const [g,parts] of this.parts) {
      const geo=mergeGeometries(parts)!;
      // 깊이 그림자 패스도 동일한 실루엣으로 만든다.
      geo.computeVertexNormals();
      const mesh=new T.Mesh(geo,mat);
      mesh.castShadow=mesh.receiveShadow=true;
      g.add(mesh);
      for(const p of parts) p.dispose();
    }
    this.parts.clear();
  }
}

// 기존 수호자와 같은 월드 조명, 흑요석·암벽 지도, 표면 요철 및 대기 안개를 사용한다.
export function armor(read?:typeof import('./materials').tex) {
  const m=new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide});
  const uniforms={
    tint:{value:new T.Color()},flash:{value:0},charge:{value:0},eclipse:{value:0},
    edge:{value:new T.Color()},metal:{value:0},uPlayerView:GU.uPlayerView,
    tDetail:{value:read?.('field_obsidian.webp',true,[46,47,58])},
    tCut:{value:read?.('field_crag.webp',true,[118,115,112])},
    uEmissiveBoost:GU.uEmissiveBoost, uFogColor:GU.uFogColor, uFogSun:GU.uFogSun,
    uFogParams:GU.uFogParams,uSunDir:GU.uSunDir,uTime:GU.uTime
  };
  m.customProgramCacheKey=()=> 'aaCalamity';
  m.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,uniforms);
    shader.vertexShader=shader.vertexShader.replace('#include <common>',`
      #include <common>
      attribute float heat;
      varying vec3 localPoint, localNorm, surfaceWorld;
      varying float energy;
    `).replace('#include <begin_vertex>',`
      #include <begin_vertex>
      energy=heat; localPoint=position; localNorm=normal;
      surfaceWorld=(modelMatrix*vec4(position,1.)).xyz;
    `);
    shader.fragmentShader=patchLights(shader.fragmentShader.replace('#include <common>',`
      #include <common>
      ${PLAYER_VIEW_GLSL}
      ${FOG_GLSL}
      ${RELIEF_GLSL}
      uniform sampler2D tDetail, tCut;
      uniform vec3 tint, edge;
      uniform float flash, charge, eclipse, metal, uEmissiveBoost, uTime;
      varying vec3 localPoint, localNorm, surfaceWorld;
      varying float energy;
      vec3 surfaceAt(sampler2D field, vec3 p, vec3 w) {
        return texture2D(field,p.zy).rgb*w.x+texture2D(field,p.xz).rgb*w.y+texture2D(field,p.xy).rgb*w.z;
      }
    `).replace('#include <color_fragment>',`
      #include <color_fragment>
      revealPlayer(vViewPosition,surfaceWorld.y);
      vec3 weights=pow(abs(localNorm),vec3(4.));
      weights/=max(.00001,dot(weights,vec3(1.)));
      vec3 mineral=surfaceAt(tDetail,localPoint*.52,weights);
      float grit=surfaceAt(tCut,localPoint*.29,weights).g;
      float veins=smoothstep(.01,.145,mineral.r-mineral.b*.72);
      float grain=clamp(sqrt(mineral.g)*3.2+grit*1.2,.12,1.36);
      vec3 pigment=diffuseColor.rgb;
      float bronze=smoothstep(.13,.48,pigment.r-pigment.b)*smoothstep(.05,.3,pigment.g);
      float lit=step(.5,energy);
      float alloy=max(bronze*.74,metal)*(1.-lit);
      vec3 aged=mix(pigment,vec3(.18,.18,.235),.115);
      aged=mix(aged,vec3(.048,.028,.058),eclipse);
      aged*=.34+.88*grain;
      aged+=vec3(.19,.155,.11)*smoothstep(.055,.34,grit);
      aged=mix(aged,mix(vec3(.67,.36,.13),edge,.34),.56*veins);
      diffuseColor.rgb=mix(aged,pigment*.32,lit);
      float bump=(grit*.058+grain*.007-veins*.006)*(1.-lit*.84);
    `).replace('#include <roughnessmap_fragment>',`
      float roughnessFactor=mix(.79,.33,alloy)+.1*grain-.18*veins;
    `).replace('#include <metalnessmap_fragment>',`
      float metalnessFactor=max(alloy,veins*.46);
    `).replace('#include <normal_fragment_maps>',`
      normal=aaRelief(normal,-vViewPosition,bump);
    `).replace('#include <emissivemap_fragment>',`
      float rim=pow(1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.),2.4);
      vec3 lamp=mix(energy>1.5?tint:pigment,vec3(1.,.064,.012),eclipse*.9);
      float pulse=.94+.09*sin(uTime*3.1);
      vec3 rad=lamp*lit*(.69+grain*.39+rim+.48*charge)*pulse*uEmissiveBoost;
      rad+=vec3(.20,.16,.42)*rim*.55+edge*(.038+.07*charge)*veins;
      totalEmissiveRadiance=rad+flash*.34+(.024+pigment*.052)*(1.-lit);
    `).replace('#include <fog_fragment>',`
      #include <fog_fragment>
      gl_FragColor.rgb=aaFog(gl_FragColor.rgb,surfaceWorld);
    `));
  };
  return {material:m,uniforms};
}
