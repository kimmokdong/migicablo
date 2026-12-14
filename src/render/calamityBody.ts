import * as T from 'three';
import { CALAMITY } from '../data/director';
import { FORMS } from '../data/calamities';
import { ELEMENTS } from '../data/elements';
import type { SimApi } from '../sim/api';
import { type Arena, type Animate, Sculpt, armor, ease } from './calamitySculpt';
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
