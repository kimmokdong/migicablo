import * as T from 'three';
import { nearestSite, plazaHeight, walkable, siteIds, SITES, RESTORE_PATH, investedShards, type Site } from '../data/sanctuary';
import { BIND } from '../core/bindings';
import type { TouchInput } from '../ui/touch';
import { SanctuaryView } from '../render/sanctuary';
import { GU } from '../render/globals';
import type { Engine } from '../render/engine';
import type { Assets } from '../render/assets';
import type { PlayerView } from '../render/player';
import { saveStore } from '../ui/saveStore';
import type { Ornament } from '../data/ornaments';

export class Sanctuary {
  readonly view: SanctuaryView;
  preview?: Ornament;
  private inspection = 0;
  private x=0; private z=4.35; private yaw=Math.PI;
  private time=0; private intro=0; private dash=0; private cooldown=0;
  private pad=0; private pressed=false;
  private point=new T.Vector3();
  private follow=new T.Vector3();
  private distance=40;
  private zoomTarget=this.distance;
  private markers = Object.fromEntries(siteIds.map(key=>[key,{x:0,y:0}])) as Record<Site,{x:number;y:number}>;
  private hero = { x: 50, y: 50 };
  private moved = false;
  private spent = investedShards(saveStore.meta.research);
  private reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor(private engine: Engine, assets: Assets, private player: PlayerView) {
    this.view=new SanctuaryView(assets);
    this.view.update(0,this.spent,true,saveStore.meta.workshop.equipped);
  }

  enter(returning:boolean) {
    this.engine.scene.add(this.view.root);
    this.engine.setTimeOfDay('dusk');
    this.engine.sky.mesh.visible=false;
    this.engine.hemi.intensity=1.58;
    this.engine.sun.color.setHex(0xffd0a3);
    this.engine.sun.intensity=4.65;
    this.engine.sky.sunDir.set(-.53,.41,-.74).normalize();
    GU.uSunDir.value.copy(this.engine.sky.sunDir);
    this.player.revive();
    this.x=returning?8.2:0; this.z=4.35; this.yaw=returning?-Math.PI*.66:Math.PI;
    this.intro=returning?1:0;
    this.follow.set(this.x,0,this.z);
    this.cooldown=this.dash=0; this.pressed=false; this.moved=false;
  }
  leave() {
    this.player.root.visible=true;
    this.preview=undefined;
    this.inspection=0;
    this.view.root.removeFromParent();
    this.engine.sky.mesh.visible=true;
    this.pressed=false;
  }
  dispose() { this.leave(); this.view.dispose(); }
  zoom(delta:number) {
    this.zoomTarget=T.MathUtils.clamp(this.zoomTarget+delta,23,46);
  }
  key(code:string) {
    if (BIND.dash.includes(code) && this.cooldown<=0) {
      this.dash=.16; this.cooldown=.62;
      this.player.play('Dash',.04);
    }
    if (BIND.interact.includes(code)) this.pressed=true;
  }
  prompt() {
    const interact=this.pressed;
    this.pressed=false;
    const edge=this.z>8 && Math.hypot(this.x,this.z)>13.3;
    return { nearest:nearestSite(this.x,this.z), markers:this.markers, interact, hero:this.hero, moved:this.moved, edge };
  }
  private move(keys:Set<string>,dt:number,active:boolean,touch?:TouchInput) {
    let dx=0,dz=0;
    if (active) {
      if (touch) { dx+=touch.dash?.x ?? touch.moveX; dz+=touch.dash?.y ?? touch.moveY; }
      if (keys.has('KeyA')||keys.has('ArrowLeft')) dx--;
      if (keys.has('KeyD')||keys.has('ArrowRight')) dx++;
      if (keys.has('KeyS')||keys.has('ArrowDown')) dz++;
      if (keys.has('KeyW')||keys.has('ArrowUp')) dz--;
    }
    const pad=navigator.getGamepads?.().find(g=>g?.connected);
    if (pad) {
      const bits=(pad.buttons[0]?.pressed?1:0)|(pad.buttons[1]?.pressed?2:0);
      if (active) {
        if (Math.hypot(pad.axes[0],pad.axes[1])>.22) { dx+=pad.axes[0]; dz+=pad.axes[1]; }
        if (bits & ~this.pad & 1) this.key(BIND.dash[0]);
        if (bits & ~this.pad & 2) this.pressed=true;
      }
      this.pad=bits;
    }
    const len=Math.hypot(dx,dz);
    this.moved = len > 0;
    if (this.moved) this.yaw=Math.atan2(dx,dz);
    if (!active) {this.dash=0; this.pressed=false;}
    const boost=Math.min(this.dash,dt);
    this.dash-=boost; this.cooldown=Math.max(0,this.cooldown-dt);
    const d=boost*20+(dt-boost)*Math.min(1,len)*6.5;
    const steps=Math.ceil(d/.18);
    for(let i=0;i<steps;i++) {
      const x=this.x+Math.sin(this.yaw)*d/steps,z=this.z+Math.cos(this.yaw)*d/steps;
      if(walkable(x,this.z))this.x=x;
      if(walkable(this.x,z))this.z=z;
    }
    const x=this.x, z=this.z, y=plazaHeight(x,z);
    this.player.update(dt,x,y,z,this.yaw,len);
    GU.uPlayerPos.value.set(x,y,z);
    this.engine.focus.set(x,y,z);
  }
  finishPrologue() {
    // 마지막에 영화 속 카메라가 이미 성역까지 내려왔다.
    this.intro = 1;
  }
  update(dt:number, keys:Set<string>, title:boolean, active:boolean,touch?:TouchInput) {
    this.time+=dt;
    if (title || active) this.spent=investedShards(saveStore.meta.research);
    this.view.update(dt,this.spent,this.reduced,this.preview ?? saveStore.meta.workshop.equipped);
    this.move(keys,dt,active,touch);
    if (title) this.intro=0;
    else this.intro=this.reduced?1:Math.min(1,this.intro+dt/1.55);
    const t=T.MathUtils.smootherstep(this.intro,0,1);
    const tower=this.spent>=RESTORE_PATH.tower[3][0];
    const drift=this.reduced ? 0 : Math.sin(this.time*.085)*(tower ? .13 : .21);
    const angle=((tower ? .57 : .13)+drift)*(1-t);
    const camera=this.engine.camera;
    const aspect=Math.min(1,camera.aspect/1.6);
    const smooth=this.reduced?1:1-Math.exp(-dt*9);
    this.inspection=T.MathUtils.lerp(this.inspection,this.preview ? 1 : 0,smooth);
    const zoom=T.MathUtils.smootherstep(this.inspection,0,1);
    this.player.root.visible=zoom<.38;
    this.follow.lerp(this.engine.focus,smooth);
    this.distance=T.MathUtils.lerp(this.distance,this.zoomTarget,smooth);
    const portrait=camera.aspect<=1;
    // 다리를 건너며 입구와 처마가 화면 안으로 들어오도록 시선을 부드럽게 들어 올린다.
    const atShop=T.MathUtils.smootherstep(Math.abs(this.follow.x),11,18)*T.MathUtils.smootherstep(-this.follow.z,3,8);
    const framed=this.distance+atShop*4.5*(1-T.MathUtils.smootherstep(this.distance,23,35));
    const distance=T.MathUtils.lerp(T.MathUtils.lerp(tower ? 68 : 55,framed,t)/Math.max(.65,aspect),portrait?17:11.4,zoom);
    const pitch=T.MathUtils.degToRad(T.MathUtils.lerp(T.MathUtils.lerp(20,29+(this.distance-33)*.4,t),18,zoom));
    const cx=T.MathUtils.lerp(t*this.follow.x*(.9+.102*atShop),portrait?0:1.75*camera.aspect,zoom);
    const cy=T.MathUtils.lerp((tower ? 9.1 : 8.75)*(1-t)+1.33+t*(this.follow.y*.87+atShop*2.92),portrait?-.94:2.22,zoom);
    const cz=T.MathUtils.lerp(t*(this.follow.z*.91-3.7),0,zoom);
    camera.position.set(cx+Math.sin(angle)*Math.cos(pitch)*distance,cy+Math.sin(pitch)*distance,cz+Math.cos(angle)*Math.cos(pitch)*distance);
    camera.lookAt(cx,cy,cz); camera.updateMatrixWorld();
    const hero=this.point.set(this.x,plazaHeight(this.x,this.z)+2.2,this.z).project(camera);
    this.hero.x=50*(1+hero.x); this.hero.y=50*(1-hero.y);
    for(const id of siteIds) {
      const {x,z,height}=SITES[id];
      const pt=this.point.set(x,height,z).project(camera);
      this.markers[id].x=50*(1+pt.x); this.markers[id].y=50*(1-pt.y);
    }
  }
}
