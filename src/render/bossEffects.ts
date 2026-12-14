import type { BossStrike } from '../sim/bossStrike';
import { armor } from './calamitySculpt';
import { tex } from './materials';
import { CalamityBody } from './calamityBody';
import { FORMS, PATTERN_KEYS } from '../data/calamities';
import { ELEMENTS } from '../data/elements';
// 수호자 전용 연출. 예고선과 충돌 위치를 동일한 FxEntity로부터 읽는다.
// 빛줄기·수정·불꽃은 세 묶음으로 재사용하고 투사체나 파티클 예산과 분리한다.
import * as THREE from 'three';
import type { SimApi, SimEvent, FxEntity } from '../sim/api';

const TAU = Math.PI * 2, { sin, cos } = Math;
const rose = 0xff2356, fire = 0xff793a, pearl = 0xffe9ce, ice = 0x47ffe0, violet = 0xab54ff;
const matrix = new THREE.Object3D(), color = new THREE.Color();
function batch(geo: THREE.BufferGeometry, count: number, glow = true) {
  const material = glow ? new THREE.MeshBasicMaterial({
    transparent:true, blending:THREE.AdditiveBlending, depthWrite:false, toneMapped:false,
  }) : new THREE.MeshStandardMaterial({roughness:0.32, metalness:0.28, flatShading:true});
  const mesh = new THREE.InstancedMesh(geo,material,count);
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.count = 0;
  return mesh;
}

export class BossEffects {
  readonly root = new THREE.Group();
  private body=new CalamityBody(armor(tex));
  private accent=violet; private light=pearl;
  private lastType='';
  private mendAt=-10;
  flashScale=1;
  custom(sim:SimApi) {
    const id=sim.bossArena?.type;
    if(id)this.lastType=id;
    return !!FORMS[this.lastType] && this.lastType!=='shatteredGuardian';
  }
  private beams = batch(new THREE.BoxGeometry(), 2400);
  private gems = batch(new THREE.OctahedronGeometry(), 170, false);
  private sparks = batch(new THREE.OctahedronGeometry(), 800);
  private layers = [this.gems,this.beams,this.sparks];
  private bx = 0; private bz = 0; private by = 0;
  private death = 0;
  private phaseAt = -10;
  private prevPhase = 0;
  constructor(private ground: (x:number,z:number) => number) {
    this.root.name = 'vfx.guardian';
    this.root.add(this.body.root,...this.layers);
    this.reset();
  }
  reset() { this.lastType='';this.mendAt=-10;this.body.root.visible=false;this.root.visible = false; this.death = this.prevPhase = 0; this.phaseAt = -10; }

  private put(mesh: THREE.InstancedMesh, x:number,y:number,z:number, w:number,h:number,d:number, yaw:number,roll:number, rgb:number, gain:number) {
    if (mesh.count >= mesh.instanceMatrix.count || gain < .005) return;
    matrix.position.set(x,y,z); matrix.scale.set(w,h,d); matrix.rotation.set(0,yaw,roll,'YXZ');
    matrix.updateMatrix();
    mesh.setMatrixAt(mesh.count,matrix.matrix);
    mesh.setColorAt(mesh.count++,color.setHex(rgb).multiplyScalar(gain*(mesh===this.sparks?this.flashScale:mesh===this.beams?.72+.28*this.flashScale:1)));
  }
  private beam(x:number,y:number,z:number,a:number,len:number,w:number,h:number,c:number,k:number) {
    this.put(this.beams,x+sin(a)*len*.5,y,z+cos(a)*len*.5,w,h,len,a,0,c,k);
  }
  private shard(x:number,y:number,z:number,s:number,a:number,roll:number,c:number,k=1) {
    this.put(this.gems,x,y,z,s*.44,s,s*.44,a,roll,c,1.35);
    this.put(this.sparks,x,y,z,s*.46,s*1.18,s*.46,a,roll,c,k*.72);
    this.put(this.sparks,x,y,z,s*.22,s*1.32,s*.22,a,roll,pearl,k);
  }
  // 원호는 화면 이펙트와 별개로 지형 높이를 따라간다.
  private hoop(x:number,z:number,r:number,c:number,k:number,w=.055,dy=.105,n=48,start=0,span=TAU,skip=0) {
    const step=span/n;
    for(let j=0;j<n;j++) {
      if(skip && j%skip===0) continue;
      const a=start+(j+.5)*step, xx=x+sin(a)*r, zz=z+cos(a)*r;
      this.put(this.beams,xx,this.ground(xx,zz)+dy,zz,2*r*sin(step*.5)+.025,.036,w,a,0,c,k);
    }
  }
  update(dt:number,sim:SimApi,events:readonly SimEvent[]) {
    const arena=sim.bossArena, t=sim.time;
    if (events.some(ev => ev.t==='boss' && ev.stage==='defeated')) this.death=1.75;
    if(!arena && this.death<=0) { this.root.visible=false; return; }
    this.root.visible=true;
    for (const m of this.layers) m.count=0;
    if(arena) {
      const {coreX:x,coreZ:z,radius:r,phase:p,hint:i}=arena;
      const form=FORMS[arena.type]??FORMS.shatteredGuardian;
      this.accent=arena.type==='elementalEngine'?ELEMENTS[arena.element].secondary:form.color;
      this.light=arena.type==='elementalEngine'?ELEMENTS[arena.element].core:form.light;
      const c=arena.enraged ? fire : p===3 ? rose : this.accent;
      const e=sim.enemies;
      this.bx=e.x[i]; this.by=e.y[i]; this.bz=e.z[i];
      this.body.update(arena,sim,this.ground(this.bx,this.bz));
      if(events.some(v=>v.t==='burst'&&v.kind==='wardMend'))this.mendAt=t;
      if(t-this.mendAt<.9) {
        const k=(t-this.mendAt)/.9;
        this.hoop(this.bx,this.bz,2.9,0x44ffc8,1-k,.1,.16+k*4);
      }
      if(e.shield[i]>0) {
        for(let j=0;j<3;j++)this.hoop(this.bx,this.bz,3.2+.09*sin(t*3+j),0x68caff,.64,.072,.5+j*.56,48,t*.42+j,TAU,5);
      }
      if(this.prevPhase!==p) { this.prevPhase=p; this.phaseAt=t; }
      const burst=t-this.phaseAt;
      const edge=Math.hypot(sim.player.x-x,sim.player.z-z)>r-3 ? 1.5 : .53;
      this.hoop(x,z,r,c,1.15*edge,.105,.14,128);
      this.hoop(x,z,r-.23,pearl,.54*edge,.037,.115,128,t*.05,TAU,4);
      for(let j=0;j<96;j++) {
        const a=j*TAU/96, xx=x+sin(a)*r, zz=z+cos(a)*r, y=this.ground(xx,zz);
        const h=.48+.2*sin(t*2+j*.4)+.18*p;
        this.put(this.beams,xx,y+h*.5,zz,.94,h,.045,a,0,c,.082*edge);
        if(j%4===0) {
          this.shard(xx,y+h*.51,zz,h*.49,a,0,c,.8);
          this.put(this.beams,xx,y+.2,zz,.047,h*1.7,.047,a,0,c,.8*edge);
        }
        const u=(t*.52+j*.618)%1;
        this.put(this.sparks,xx,y+u*2,zz,.038,.105,.038,a,0,c,1.1*(1-u));
      }
      if (burst<1.24) {
        this.hoop(this.bx,this.bz,.3+burst*10,c,1.7*(1-burst/1.24),.18,.2,96);
        for (let j=0;j<28;j++) {
          const a=j*2.4, l=(1+burst*6)*(.45+(j%4)*.15);
          this.put(this.sparks,this.bx+sin(a)*l,this.by+1+burst*(6-5*burst),this.bz+cos(a)*l,.09,.25,.09,a,burst*4,c,2-burst);
        }
      }
      if(arena.strike)this.bodyAttack(arena.strike,t);
      if(!arena.strike && !this.body.root.visible) for(let j=0;j<4+p*2;j++) {
        const a=t*(.48+p*.14)+TAU*j/(4+p*2), l=1.6+.13*sin(t*3+j);
        this.shard(this.bx+sin(a)*l,this.by+2.15+.28*cos(t*2+2*a),this.bz+cos(a)*l,.35+.065*(j%3),a+1.57,.38,c);
      }
      if(this.body.root.visible && arena.introT<.95) this.aura(arena.type,t,p);
      for (const f of sim.fx) if(f.ownerId==='shatteredGuardian') this.pattern(f,t);
    } else {
      this.body.root.visible=false;
      const u=1-this.death/1.75;
      this.hoop(this.bx,this.bz,8*u,this.accent,1.7*(1-u),.19,.4,84);
      for(let j=0;j<20;j++){
        const a=j*2.4, k=(1-u)*(1-u);
        this.beam(this.bx,this.by+1+u*4,this.bz,a,2+u*12,.08+.14*k,.075,this.light,k*2.3);
      }
      this.hoop(this.bx,this.bz,13*u,pearl,1.5*(1-u),.16,.17,96);
      if(this.lastType==='rampantSun'){
        for(let j=0;j<3;j++)this.hoop(this.bx,this.bz,1+u*(7+j*2),fire,1.45*(1-u),.24,.28+j*.36,72);
      }else if(this.lastType==='dimensionalCollapse'){
        for(let j=0;j<42;j++){
          const a=j*2.4+u*7,l=9*(1-u)**2;
          this.shard(this.bx+sin(a)*l,this.by+1+u,this.bz+cos(a)*l,.4*(1-u),a,.6,ice,1-u);
        }
      }else if(this.lastType==='elementalEngine'){
        for(let j=0;j<12;j++){
          const a=j*TAU/12, l=u*7;
          this.put(this.gems,this.bx+sin(a)*l,this.by+1+u*(8-9*u),this.bz+cos(a)*l,.4,.7,.32,a+3*u,6*u,0xcb8649,1-u);
        }
      }
      for(let j=0;j<78;j++) {
        const a=j*2.4,r=u*(3+j%11),h=1+(6+j%8)*u-13*u*u;
        const x=this.bx+sin(a)*r,z=this.bz+cos(a)*r;
        if(h>0) this.shard(x,this.by+h,z,(1-u)*(.16+.055*(j%6)),j+u*3,u*8,j%2 ? this.accent : this.light,1-u);
      }
      this.death-=dt;
    }
    for(const m of this.layers) {
      m.instanceMatrix.needsUpdate=true;
      if(m.instanceColor) m.instanceColor.needsUpdate=true;
    }
  }
  // 발광은 기존 인스턴스 예산 안에서 처리한다. 예고가 끝나면 붉은 경계도 바로 없앤다.
  private wings(f:FxEntity,t:number,a:number) {
    const {x,z,power:u,length:r}=f, half=f.data[0],start=a-half,span=half*2;
    if(!f.phase) {
      for(const dir of [start,a+half]) for(let k=0;k<12;k++){
        const l=k*r/12,xx=x+sin(dir)*l,zz=z+cos(dir)*l;
        this.beam(xx,this.ground(xx,zz)+.16,zz,dir,r/12+.04,.13,.09,rose,1.65);
      }
      this.hoop(x,z,r,rose,1.32,.12,.15,64,start,span);
      this.hoop(x,z,Math.max(.4,r*(1-u)),fire,1.35,.08,.19,46,start,span,4);
    }
    for(let j=0;j<38;j++){
      const dir=start+(j+.5)*span/38;
      const k=f.phase?1-u:u, d=f.phase?1+17*Math.min(1,k*1.78):1.4+((t*.68+j*.29)%1)*15;
      // 부채꼴 중심이 과노출되지 않도록 거리별로 부채살 폭을 줄인다.
      if(!f.phase) for(let k=0;k<7;k++) {
        const step=r/7,l=(k+.5)*step,xx=x+sin(dir)*l,zz=z+cos(dir)*l;
        this.put(this.beams,xx,this.ground(xx,zz)+.104,zz,span*l/38,.045,step+.012,dir,0,fire,.105+.087*u);
      }
      for(let h=0;h<(f.phase?4:1);h++){
        const l=Math.max(.1,d-h*1.21),xx=x+sin(dir)*l,zz=z+cos(dir)*l;
        const height=f.phase?(.68+1.76*Math.abs(sin(j*4.2+t*7)))*u:.13+u*.35;
        this.put(this.sparks,xx,this.ground(xx,zz)+height*.76,zz,
          f.phase?.46:.085,height,1.18,dir,.16*sin(j+t*6),h%2?pearl:fire,f.phase?u*2.34:1.22);
      }
    }
  }
  private fracture(f:FxEntity,t:number,a:number) {
    const {x,z,dx,dz,length,power:u,phase}=f;
    const n=Math.ceil(length/.73),d=length/n;
    let ox=x,oz=z;
    for(let j=1;j<=n;j++){
      const o=j===n?0:sin(j*5.4+f.seed*6)*.26+.16*cos(j*1.93);
      const xx=x+j*d*dx+o*dz,zz=z+j*d*dz-o*dx,gy=this.ground(xx,zz);
      const dir=Math.atan2(xx-ox,zz-oz),l=Math.hypot(xx-ox,zz-oz)+.03;
      this.beam(ox,gy+.18,oz,dir,l,phase?.68*u:.24,.09,violet,phase?u*2:.4+u);
      this.beam(ox,gy+.21,oz,dir,l,phase?.15:.045,.08,ice,phase?u*2.4:u);
      if(phase && j%2===0){
        const h=(.58+.94*Math.abs(sin(t*4+j)))*u;
        this.put(this.gems,xx,gy+h*.69,zz,.39,h,.52,a,.28*sin(j*4),0x351768,1);
        this.put(this.sparks,xx,gy+h,zz,.44,h*.94,.53,a,.28*sin(j*4),violet,1.65*u);
      }
      ox=xx;oz=zz;
    }
  }
  private pressure(f:FxEntity,a:number) {
    const {x,z,dx,dz,length,power:u,phase,radius:r}=f;
    for(let j=0;j<16;j++){
      const l=(j+.5)*length/16,xx=x+l*dx,zz=z+l*dz,gy=this.ground(xx,zz);
      const rise=Math.max(0,1-Math.abs(j/16-(1-u)*1.9)*2.4);
      if(!phase) {
        this.put(this.beams,xx,gy+.17,zz,r*1.71,.07,.109,a,0,fire,j/16<u?1.46:.31);
      } else if(rise>0){
        const h=rise*(.73+.43*sin(j*4));
        this.put(this.beams,xx,gy+h*.49,zz,r*1.87,h,.39,a,0,fire,rise*.87);
        this.put(this.beams,xx,gy+h,zz,r*1.86,.09,.26,a,0,pearl,rise*1.72);
        for(const s of [-1,1]) this.put(this.gems,xx+s*dz*r,gy+h,zz-s*dx*r,.24,h,.22,a,-s*.38,0xde8246,1);
      }
    }
  }
  // 공격 부위가 지나간 자리에는 짧은 잔광만 남는다. 실제로 닿을 때만 발광을 강화한다.
  private bodyAttack(s:BossStrike,t:number) {
    const u=s.age-s.wind, power=s.blend*(s.active?1.8:.78);
    const dx=sin(s.yaw),dz=cos(s.yaw);
    if(s.id==='solarDive'){
      if(u<0) for(let j=1;j<=13;j++){
        const l=Math.hypot(s.tx-s.sx,s.tz-s.sz)*j/13;
        const x=s.sx+dx*l,z=s.sz+dz*l;
        this.put(this.sparks,x,this.ground(x,z)+.56,z,.07,.15,.37,s.yaw,0,fire,power);
      }
      for(let j=0;j<26;j++){
        const v=(t*2+j*.618)%1, off=(j%2?-1:1)*(2.85+1.65*sin(j*1.5));
        const x=this.bx+dz*off-dx*v*3,z=this.bz-dx*off-dz*v*3;
        this.put(this.sparks,x,this.by+2.45+s.lift+sin(t*4+j)*.66,z,.085,.24,s.active?1.3:.23,s.yaw,.35,
          j%3?fire:pearl,power*(1-v));
      }
    }
    for(const a of s.points){
      const y=this.ground(a.x,a.z)+a.up;
      if(s.id==='crystalOrbit'){
        const theta=Math.atan2(a.x-s.sx,a.z-s.sz);
        this.shard(a.x,y+.47,a.z,1.49,theta,s.turn*.62,violet,power);
        for(let j=1;j<11;j++){
          const q=theta-s.turn*j*.037,l=Math.hypot(a.x-s.sx,a.z-s.sz);
          this.put(this.sparks,s.sx+l*sin(q),y+.43,s.sz+l*cos(q),.32,.17,.13,q,0,violet,(1-j/11)*power);
        }
      }
      if(s.id==='voidClasp'){
        const side=a===s.points[0]?-1:1;
        const x=this.bx+dz*side*2,z=this.bz-dx*side*2;
        // 손과 소환 지점 사이를 흐르는 잔광. 손바닥만 위험하므로 사이를 실선으로 잇지 않는다.
        for(let j=0;j<27;j++){
          const k=(t*.87+j*.618)%1,l=.39*sin(t*5+j*1.34),v=k*(1-k);
          this.put(this.sparks,x+(a.x-x)*k+dz*l,this.by+1.42+(y-this.by-1.42)*k+v*2+.22*cos(t*7+j),
            z+(a.z-z)*k-dx*l,.047,.095,.19,s.yaw,j*.38,j%3?violet:ice,s.blend*(.29+2*v));
        }
      }
      if(s.id==='pistonSlam' && u<0){
        // 고정된 망치 바로 아래 그림자. 반경 밖에는 충격파 피해가 없다.
        this.hoop(a.x,a.z,a.radius,fire,.8,.063,.1,24,t,TAU,3);
      }
      if(s.active || s.id==='pistonSlam' && u>=0 && u<.46) {
        const force=s.active?1:1-u/.46;
        for(let j=0;j<17;j++){
          const dir=j*2.4,v=(j*.62+t*2)%1;
          this.put(this.sparks,a.x+sin(dir)*a.radius*v,y+v*.85,a.z+cos(dir)*a.radius*v,.074,.19,.16,dir,.22,
            j%2?this.light:this.accent,force*1.51);
        }
      }
    }
  }
  private aura(type:string,t:number,p:number) {
    const sun=type==='rampantSun',engine=type==='elementalEngine';
    for(const side of [-1,1]) for(let i=0;i<20;i++) {
      const v=(t*(engine?.85:.49)+i*.618)%1;
      if(engine){
        const xx=this.bx+side*(1.91+v*.6)+.17*sin(i+t),zz=this.bz-2.17-v*.8;
        this.put(this.sparks,xx,this.by+4.34+v*2.34,zz,.12+.31*v,.47,.19,0,side*.25,
          v<.24?fire:pearl,(1-v)*(v<.24?.52:.11));
      }else{
        const w=sin(i*2.42),l=sun?2.6+2.9*(.5+.5*w)+v*.68:5.56-2.1*v;
        this.put(this.sparks,this.bx+side*l,this.by+(sun?1.4:1)+v*3.5+cos(i*7),
          this.bz+sin(i*6.1+t)-1.13,.037,.085+.11*v,.072,t,-side*.54,
          sun?(p===3?rose:fire):violet,1.95*sin(v*Math.PI));
      }
    }
  }
  private pattern(f:FxEntity,t:number) {
    const {x,z,radius:r,kind,power:u}=f, y=this.ground(x,z), mode=f.data[12];
    const a=Math.atan2(f.dx,f.dz);
    const skill=PATTERN_KEYS[f.data[13]-1];
    const sun=this.lastType==='rampantSun',engine=this.lastType==='elementalEngine';
    const glow=engine ? this.accent : sun ? fire : violet;
    if(kind==='enemyBolt' && mode===8){
      this.put(this.sparks,x,y+.85,z,.36,.34,1.16,a,0,fire,2.15);
      this.put(this.sparks,x,y+.86,z,.14,.13,.85,a,0,pearl,2.36);
      this.beam(x,y+.85,z,a+Math.PI,1.85,.22,.12,rose,.82);
      return;
    }
    if(skill==='solarFlare' && kind==='telegraphCone') {this.wings(f,t,a);return;}
    if(kind==='telegraphRing' || kind==='ringShock') {
      const warn=kind==='telegraphRing';
      if(warn && f.phase!==0) return;
      const gaps=f.data[2], half=f.data[1], n=144;
      for(let j=0;j<n;j++) {
        const b=(j+.5)*TAU/n;
        let skip=false;
        for(let g=0;g<gaps;g++) if(cos(f.data[3+g]-b)>cos(half)) skip=true;
        if(skip) continue;
        const radius=warn ? 1.4+u*2.5 : r, xx=x+sin(b)*radius, zz=z+cos(b)*radius;
        const yy=this.ground(xx,zz)+.17, w=radius*TAU/n+.02;
        this.put(this.beams,xx,yy,zz,w,.1,warn ? .15 : f.data[0],b,0,warn?rose:glow,warn ? .88 : .68);
        this.put(this.beams,xx,yy+.09,zz,w,.12,.12,b,0,pearl,warn ? .52 : 2.2);
        if(!warn && j%3===0) this.put(this.sparks,xx,yy+.24,zz,.095,.33+.21*sin(j+t*10),.095,b,.34,glow,1.6);
        if(engine && !warn && j%4===0) this.put(this.beams,xx,yy+.27,zz,.18,.52,.74,b,0,glow,1.47);
      }
      for(let g=0;g<gaps;g++) {
        const b=f.data[3+g];
        for(const sign of [-1,1]) {
          const dir=b+sign*half;
          for(let j=0;j<14;j++) {
            const l=(warn ? 1 : r)+j*1.1, xx=x+sin(dir)*l, zz=z+cos(dir)*l;
            this.beam(xx,this.ground(xx,zz)+.14,zz,dir,.88,.07,.07,ice,.93);
          }
        }
        for(let j=0;j<4;j++){
          const l=(warn ? 2 : r)+j*2.6+(t*3)%2.6,xx=x+sin(b)*l,zz=z+cos(b)*l;
          for(const sign of [-1,1]) this.beam(xx,this.ground(xx,zz)+.18,zz,b+Math.PI+sign*.79,.43,.09,.08,ice,1.42);
        }
      }
    } else if(kind==='sweepBeam' || kind==='telegraphCone') {
      const warn=kind==='telegraphCone';
      if(warn && f.phase!==0) return;
      const dir=warn ? a-f.data[0]*f.data[1] : a;
      if(warn) {
        for(let j=1;j<=4;j++) this.hoop(x,z,j*4,rose,.52,.07,.13,48,a-f.data[0],2*f.data[0],3);
        for(let j=0;j<4;j++) this.hoop(x,z,2.7+j*1.25,fire,1.2,.12,.23,12,dir+(f.data[1]>0 ? 0 : -.38),.38);
      }
      this.beam(x,y+.29,z,dir,f.length,warn ? .13 : r*2,.16,rose,warn ? 1.4 : .78);
      this.beam(x,y+1,z,dir,f.length,warn ? .035 : .20,warn ? .035 : .26,pearl,warn ? u*.84 : 3);
      if (!warn) {
        this.beam(x,y+.85,z,dir,f.length,r*1.28,1.06,glow,.83);
        // 전선은 중심 광선에 번개가 감기고, 홍염은 빛기둥이 일렁인다.
        if(engine) {
          let ox=x,oz=z;
          for(let j=1;j<=44;j++){
            const d=j*f.length/44,off=sin(j*11.6+Math.floor(t*19))*.62;
            const px=x+sin(dir)*d+cos(dir)*off,pz=z+cos(dir)*d-sin(dir)*off;
            this.beam(ox,y+1.36,oz,Math.atan2(px-ox,pz-oz),Math.hypot(px-ox,pz-oz)+.05,.116,.148,ice,2.46);
            ox=px;oz=pz;
          }
        }
        for(let j=0;j<72;j++) {
          const d=((j*.618+t*.55)%1)*f.length, k=Math.sin(t*14+j)*.55;
          this.put(this.sparks,x+sin(dir)*d+cos(dir)*k,y+.24+(j%11)*.17,z+cos(dir)*d-sin(dir)*k,sun?.13:.048,sun?.67:.074,.35,dir,0,j%2 ? glow : pearl,1.55);
        }
      }
      this.shard(x,y+1.55,z,.55+u*.4,t*2,t*4,rose,1.5);
    } else if(kind==='telegraphLine') {
      const tear=skill==='riftTear'||skill==='mirrorRift', slam=skill==='overloadVent';
      if(tear) this.fracture(f,t,a);
      if(slam) this.pressure(f,a);
      if(f.phase && (tear||slam))return;
      // 판정과 같은 캡슐의 폭을 바닥 기복에 맞춰 읽히게 한다.
      const cuts=Math.ceil(f.length/1.5);
      for(let j=0;j<cuts;j++){
        const l=f.length*j/cuts, len=f.length/cuts+.035;
        const xx=x+f.dx*l, zz=z+f.dz*l, gy=this.ground(xx,zz);
        this.beam(xx,gy+.11,zz,a,len,2*r,.03,rose,.12+.18*u);
        for(const side of [-1,1]){
          const qx=xx+f.dz*r*side, qz=zz-f.dx*r*side;
          this.beam(qx,this.ground(qx,qz)+.135,qz,a,len,.075,.07,rose,1.1+u*.43);
        }
      }
      this.hoop(x,z,r,rose,1,.07,.13,12,a+Math.PI/2,Math.PI);
      this.hoop(x+f.dx*f.length,z+f.dz*f.length,r,rose,1,.07,.13,12,a-Math.PI/2,Math.PI);
      if(mode===4) for(let j=0;j<6;j++) {
        const b=j*TAU/6+t;
        this.shard(x+sin(b),y+2+.45*cos(b),z+cos(b),.42,b,.47,violet);
      }
      if(!tear&&!slam)for(let j=0;j<5;j++) {
        const l=((j+t*3)%5)*f.length/5, xx=x+f.dx*l, zz=z+f.dz*l;
        for(const s of [-1,1]) this.beam(xx,this.ground(xx,zz)+.18,zz,a+Math.PI+s*.88,r*.91,.105,.105,fire,1.32);
      }
      if(f.phase) this.beam(x,y+.84,z,a,f.length,r*1.7,.65,pearl,u*1.6);
    } else if(kind==='telegraphCircle' && f.phase===0) {
      const portal=mode===5 || mode===2;
      this.hoop(x,z,r,rose,.78+u*.52,.085,.12,36);
      this.hoop(x,z,r*(1-u),portal ? violet : this.body.root.visible?glow:fire,1.12,.064,.14,32);
      if(portal || mode===3) {
        for(let j=0;j<36;j++) {
          const b=j*2.399+t*3, v=(t*.85+j*.618)%1, l=mode===3 ? 11*(1-v) : 1.7+sin(v*Math.PI);
          this.put(this.sparks,x+sin(b)*l,y+.3+v*(portal?4:.75),z+cos(b)*l,.08,.24,.08,b,1.5,portal ? violet : fire,1.46);
        }
        if(portal) for(let j=0;j<8;j++) {
          const b=j*TAU/8-t;
          this.shard(x+sin(b)*1.68,y+u*1.4,z+cos(b)*1.68,.68,b,.25,violet);
        }
      } else if(this.body.root.visible) {
        if(skill==='sunspotMines'){
          // 검게 식은 핵과 그 주위의 불꽃.
          this.put(this.gems,x,y+.26,z,.52,.32,.52,t,0,0x301025,1);
          this.hoop(x,z,.57,fire,1.74,.084,.25,16);
        }
        if(skill==='gearStorm')this.hoop(x,z,r*.68,this.accent,1.44,.17,.23,24);
        // 부채꼴로 퍼지는 열기, 가라앉는 차원 균열, 맞물려 돌아가는 톱니.
        for(let j=0;j<8;j++){
          const b=j*TAU/8+t*(engine?-1:1), l=r*(engine?.84:sun?.76:.96-u*.83);
          const h=sun?.18+u*u*(.3+j%3*.32):.12;
          this.put(engine?this.beams:this.sparks,x+sin(b)*l,y+h,z+cos(b)*l,
            engine?.28:.09,h*1.6,engine?r*.4:.16,b,0,j%2?this.accent:this.light,1.13);
        }
        if(!engine&&!sun)this.hoop(x,z,r*.58,this.accent,1.6,.1,.19,22,t,TAU,4);
      } else {
        const fall=5.7*(1-u*u)+.64;
        this.shard(x,y+fall,z,.62,t*2+f.seed*6,.15,rose,1);
        this.put(this.sparks,x,y+fall+1.1,z,.18,1.31,.18,0,0,fire,.9);
        this.beam(x,y+fall*.5,z,0,.074,.074,fall,rose,.68);
      }
    } else if(kind==='telegraphCircle' && f.phase>0 && mode!==5) {
      const v=1-u;
      for(let j=0;j<14;j++) {
        const b=j*2.4,l=r*(.24+.72*v),h=(.4+(j%4)*.54)*u;
        const xx=x+sin(b)*l,zz=z+cos(b)*l;
        this.put(this.sparks,xx,y+h,zz,.21,h,.21,b,-.34,j%2?glow:this.light,1.9*u);
        if(engine && j%2===0) this.put(this.beams,xx,y+h*.52,zz,.28,h,.39,b,0,fire,1.27*u);
      }
      if(this.body.root.visible) this.hoop(x,z,r*(.25+.75*v),glow,1.72*u,.18,.23,24);
    } else if(kind==='fragmentFall') {
      const v=f.age/f.life;
      this.hoop(x,z,r*v,fire,1.75*(1-v),.16,.14,20);
      for(let j=0;j<6;j++) {
        const b=j*TAU/6+f.seed*5;
        this.put(this.sparks,x+sin(b)*v*r,y+.16+4*v*(1-v),z+cos(b)*v*r,.135,.42*(1-v),.135,b,1.26,fire,2*(1-v));
      }
    }
  }
}
