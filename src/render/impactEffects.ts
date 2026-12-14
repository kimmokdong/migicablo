// 실제 반응 대상과 지형의 좌표를 쓴다. 공격 경고용 기하와 별도의 고정 예산으로 관리한다.
import * as T from 'three';
import type {SimApi, SimEvent} from '../sim/api';
import {ELEMENTS} from '../data/elements';

const {sin,cos}=Math, tau=Math.PI*2;
const group:Record<string,string>={
  conductiveSurge:'arc',crystalConduct:'arc',magnetize:'arc',curseDischarge:'arc',puddleElectrify:'arc',
  flashFreeze:'ice',puddleFreeze:'ice',shatter:'ice',windChill:'ice',
  wildfire:'flame',thermalCrack:'flame',overload:'flame',brushfire:'flame',flammableIgnite:'flame',ventThermal:'flame',ventErupt:'flame',puddleSteam:'vapor',puddleToxic:'toxic',puddleMud:'ground',crystalRefract:'prism',crystalShatter:'ice',deviceOverload:'arc',
  toxicDetonation:'toxic',gasExplosion:'toxic',corrosiveSpread:'toxic',blight:'toxic',
  gravitySlam:'gravity',mudRoot:'ground',crushingSpire:'ground',
  refraction:'prism',barrierBreak:'prism',wardBreak:'prism',purgingFlare:'prism',steamBurst:'vapor',
};
interface Pulse {x:number; z:number; r:number; kind:string; age:number; life:number; color:number; targets?:number[]}
const matrix=new T.Object3D(), paint=new T.Color();
const material=new T.MeshBasicMaterial({transparent:true,depthWrite:false,blending:T.AdditiveBlending,toneMapped:false});
const ice=0x8adaff, gold=0xffdb75, fire=0xff8236;
export class ImpactEffects {
  readonly root=new T.Group();
  private shards=new T.InstancedMesh(new T.OctahedronGeometry(),material,640);
  private lines=new T.InstancedMesh(new T.BoxGeometry(),material,900);
  private pulses:Pulse[]=[];
  private strength=1;
  private clock=0;
  private lastKill=-10;
  private lastRx=-10;
  private px=0; private pz=0;
  constructor(private ground:(x:number,z:number)=>number){
    for(const m of [this.shards,this.lines]){
      m.count=0;m.frustumCulled=false;m.instanceMatrix.setUsage(T.DynamicDrawUsage);
      this.root.add(m);
    }
  }
  reset(){this.pulses.length=0;this.root.visible=false;this.clock=0;this.lastKill=this.lastRx=-10;}
  private place(mesh:T.InstancedMesh,x:number,y:number,z:number,w:number,h:number,d:number,rot:number,roll:number,c:number,gain:number) {
    if(mesh.count>=mesh.instanceMatrix.count||gain<=.01)return;
    const near=(x-this.px)**2+(z-this.pz)**2<1.4;
    matrix.position.set(x,y,z);matrix.scale.set(w,h,d);matrix.rotation.set(0,rot,roll,'YXZ');matrix.updateMatrix();
    mesh.setMatrixAt(mesh.count,matrix.matrix);
    mesh.setColorAt(mesh.count++,paint.setHex(c).multiplyScalar(gain*this.strength*(near?.35:1)));
  }
  private streak(x:number,z:number,a:number,len:number,y:number,w:number,c:number,k:number) {
    this.place(this.lines,x,this.ground(x,z)+y,z,w,w,len,a,0,c,k);
  }
  private arcs(x:number,z:number,tx:number,tz:number,k:number,col:number,j:number) {
    const dx=tx-x,dz=tz-z;
    let u=x,v=z;
    for(let i=1;i<=6;i++){
      const wobble= i===6?0:.078*sin(j+i*12.7+Math.floor(this.clock*16)*4);
      const a=x+dx*i/6+dz*wobble,b=z+dz*i/6-dx*wobble;
      this.streak((a+u)/2,(b+v)/2,Math.atan2(a-u,b-v),Math.hypot(a-u,b-v)+.03,.21,.067,col,k);
      u=a;v=b;
    }
  }
  private pulse(kind:string,x:number,z:number,r:number,c:number,life:number,targets?:number[]){
    if(this.pulses.length>=32)return;
    this.pulses.push({kind,x,z,r,life,color:c,targets,age:0});
  }
  update(dt:number,sim:SimApi,events:readonly SimEvent[],flash:number){
    this.clock+=dt;
    this.px=sim.player.x;this.pz=sim.player.z;
    this.strength=flash*(sim.bossActive?.58:1);
    for(const e of events){
      if(e.t==='reaction'||e.t==='env'||e.t==='burst'&&e.kind==='gasExplosion'){
        const kind=group[e.kind]; if(!kind||e.t==='reaction'&&e.minor)continue;
        if(e.t==='reaction'&&this.clock-this.lastRx<.042)continue;
        if(e.t==='reaction')this.lastRx=this.clock;
        this.pulse(kind,e.x,e.z,Math.max(1.45,Math.min(8,e.radius)),
          e.t==='reaction'&&e.elements[0]?ELEMENTS[e.elements[0]].core:ice,kind==='ice'?1.05:.78,e.t==='reaction'?e.targets:undefined);
      }else if(e.t==='kill' && e.elite!==3 && (e.elite||this.clock-this.lastKill>.045)){
        this.lastKill=this.clock;
        const key=e.deathElement??e.element;
        this.pulse('death-'+key,e.x,e.z,Math.max(.56,e.radius)*(e.elite?1.3:1),ELEMENTS[key].core,e.frozen?.79:.54);
      }else if(e.t==='levelUp'||e.t==='spellChange'&&['evolve','legendary','fuse'].includes(e.change)||e.t==='announce'&&e.key==='announce.relic'){
        this.pulse('ascend',this.px,this.pz,e.t==='spellChange'?3.1:2,e.t==='spellChange'?0xb892ff:gold,1);
      }
    }
    this.shards.count=this.lines.count=0;
    // 유성 낙하의 인력 범위에 모이는 불씨. 실제 폭발은 기존 meteorImpact가 담당한다.
    for(const f of sim.fx)if(f.kind==='meteorLens'){
      for(let j=0;j<21;j++){
        const u=(f.age*1.4+j*.618)%1, a=j*2.4+u, r=f.radius*(1-u);
        this.streak(f.x+sin(a)*r,f.z+cos(a)*r,a-.32,.85,.18+u*.54,.08,j%3?fire:0xbc7aff,1.65*u);
      }
    }
    for(let i=this.pulses.length-1;i>=0;i--){
      const m=this.pulses[i];m.age+=dt;
      if(m.age>=m.life){this.pulses.splice(i,1);continue;}
      this.draw(m);
    }
    this.root.visible=this.shards.count+this.lines.count>0;
    for(const m of [this.shards,this.lines])if(m.count){m.instanceMatrix.needsUpdate=true;if(m.instanceColor)m.instanceColor.needsUpdate=true;}
  }
  private draw(m:Pulse){
    const {x,z,r,kind,color:c,targets:pts}=m, u=m.age/m.life,k=1-u, y=this.ground(x,z);
    if(kind==='arc'||kind==='death-lightning') {
      for(let i=0;i<6;i++){
        const a=i*tau/6+u*.62, l=r*(.74+.2*sin(i+u*10));
        this.arcs(x,z,x+l*sin(a),z+l*cos(a),k*1.48,i%2?ice:0xb48aff,i);
      }
      if(pts)for(let j=4;j<pts.length&&j<=28;j+=4)this.arcs(x,z,pts[j+1],pts[j+3],k*1.8,0x8eeaff,j);
    }else if(kind==='ice'||kind==='ground'){
      for(let i=0;i<12;i++){
        const a=i*2.4, l=(.29+i%5*.14)*r, w=Math.max(0,Math.min(1,(u-.025*i)*6))*Math.min(1,3*k);
        if(w<=0)continue;
        const xx=x+l*sin(a),zz=z+l*cos(a), h=w*(.33+i%4*.18), pigment=kind==='ice'?ice:0xe8b988;
        this.streak((x+xx)*.5,(z+zz)*.5,a,l*w,.14,.058,pigment,1.25*k);
        this.place(this.shards,xx,this.ground(xx,zz)+.18+h*.48,zz,.128,h,.14,a,.4,pigment,.97*w);
      }
    }else if(kind==='flame'||kind==='toxic'){
      if(pts)for(let j=4;j<pts.length&&j<=32;j+=4){
        const dx=pts[j+1]-x,dz=pts[j+3]-z;
        for(let i=0;i<4;i++){
          const d=Math.min(1,u*1.8-i*.09);
          if(d>0)this.streak(x+dx*d,z+dz*d,Math.atan2(dx,dz),.56,.29+.32*sin(d*3),.092,kind==='flame'?fire:0x95ed54,1.65*k);
        }
      }
      for(let i=0;i<14;i++){
        const a=i*2.4,l=r*Math.sqrt(u)*(.36+.15*(i%4));
        this.place(this.shards,x+l*sin(a),y+.24+u*(1+i%3),z+l*cos(a),.105,k*.34,.105,a,.56,kind==='toxic'&&i%2?0x90ee41:fire,k*1.32);
      }
    }else if(kind==='gravity'||kind==='ascend'||kind==='prism'||kind==='vapor'){
      for(let j=0;j<20;j++){
        const a=j*tau/20+u*1.4, l=r*(kind==='gravity'?k:Math.min(1,u*4))*(.58+.2*(j%3));
        const h=kind==='gravity'?.12:kind==='vapor'?u*1.7:.2+3.5*u*(.5+(j%4)/5);
        this.place(this.shards,x+sin(a)*l,y+h,z+cos(a)*l,.07,k*(kind==='ascend'?.54:.26),.07,a,.22,kind==='gravity'?0xb987ff:j%2?c:0xfff1be,1.4*k);
      }
    }else{
      const icy=kind==='death-ice', soot=kind==='death-fire', inward=kind==='death-dark'||kind==='death-gravity';
      for(let j=0;j<(icy?11:7);j++){
        const a=j*2.4+(inward?u*4:.11*u), d=r*(.9+j%4*.44)*(inward?k:u), l=(icy?.125:.08)*k;
        const h=soot||inward?.4+u*(1+j%3):.17+k*r*.65+u*k*(2+j%5);
        this.place(this.shards,x+sin(a)*d,y+h,z+cos(a)*d,l,l*(icy?2.6:1.6),l,a,icy?u*7:.5,icy?ice:soot?fire:c,k*1.54);
      }
    }
  }
}
