import * as T from 'three';
import { CALAMITY } from '../data/director';
import { FORMS } from '../data/calamities';
import { ELEMENTS } from '../data/elements';
import type { SimApi } from '../sim/api';
import { joint, gem, ring, type Arena, type Animate, Sculpt, armor, ease } from './calamitySculpt';
import { phoenix } from './phoenix';
import { voidLord } from './voidLord';
import { furnace } from './furnace';

export class CalamityBody {
  readonly root=new T.Group();
  private type='';
  constructor(private shell=armor()) {}
  private animate?:Animate;

  clear() {
    this.root.traverse(o=>{if(o instanceof T.Mesh) o.geometry.dispose();});
    this.root.clear();
    this.type='';
    this.animate=undefined;
  }
  private build(type:string) {
    this.clear();
    this.type=type;
    const m=new Sculpt();
    if(type==='rampantSun') this.animate=phoenix(this.root,m);
    if(type==='dimensionalCollapse') this.animate=voidLord(this.root,m);
    if(type==='echoCore') {
      // 두 손 뒤의 광륜은 각각 다섯 봉인과 네 재앙을 나타낸다.
      const move=voidLord(this.root,m);
      const orbits=[5,4].map((n,j)=>{
        const halo=joint(this.root,0,.65,-1.92);
        const r=3.85+j*1.02, c=j ? 0x77faff : 0xffbd51;
        // 궤도 하나의 고리와 보석은 한 메시로 묶고, 서로 다른 두 궤도만 회전한다.
        m.add(halo,ring(-c,0,0,0,r,.048),ring(0xbd8b51,0,0,0,r+.18,.035));
        for(let i=0;i<n*8;i++){
          const a=i*Math.PI*2/(n*8), x=r*Math.cos(a), y=r*Math.sin(a);
          if(i%8===0) m.add(halo,
            gem(0x603974,x,y,0,.73,.44,.35,a),
            gem(-c,x,y,.21,.62,.32,.24,a),
            gem(-0xfffce9,x,y,.4,.33,.12,.1,a));
          else m.add(halo,gem(-c,x,y,0,.14,.05,.06,a));
        }
        return halo;
      });
      this.animate=(b,t,enter)=>{
        move(b,t,enter);
        orbits.forEach((ring,j)=>{
          ring.rotation.z=t*(j?-.29:.24)*b.phase;
          ring.rotation.x=-.4+.17*Math.sin(t*.8+j*3);
          ring.scale.setScalar(enter*(.96+.04*Math.sin(2*t+j)));
        });
      };
    }
    if(type==='elementalEngine') this.animate=furnace(this.root,m);
    m.finish(this.shell.material);
  }
  update(b:Arena,sim:SimApi,ground:number) {
    if(this.type!==b.type) this.build(b.type);
    this.root.visible=!!this.animate;
    if(!this.animate)return;
    const e=sim.enemies,i=b.hint,engine=b.type==='elementalEngine',sun=b.type==='rampantSun';
    const enter=ease((1-b.introT/CALAMITY.intro)*1.62);
    const scale=(.05+.95*enter)*(1+.023*(b.phase-1));
    const u=this.shell.uniforms;
    u.metal.value=engine?.58:sun?.23:.084;
    u.tint.value.setHex(ELEMENTS[b.element].secondary);
    u.flash.value=Math.min(1,e.hitFlash[i]);
    u.edge.value.setHex(engine?0xffbf86:FORMS[b.type].color);
    u.eclipse.value=sun&&b.phase===3?1:0;
    u.charge.value=Math.max(e.attack[i],b.pose?Math.max(0,1-Math.abs(b.poseT-1.24)):0);
    this.root.scale.setScalar(scale);
    this.root.rotation.y=b.strike?.yaw ?? e.yaw[i];
    this.root.position.set(e.x[i],ground+(b.strike?.lift??0)+(engine?3.49:3.62)*scale+(1-enter)**2*4,e.z[i]);
    this.animate(b,sim.time,enter);
  }
}
