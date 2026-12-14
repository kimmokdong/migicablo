import * as T from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { SkinView } from './skins';
import { PLAYER_PACK } from './player';
import type { Outfit } from '../data/skins';

// 미리보기 전용 장면. 실제 플레이어의 뼈대와 재질에는 손대지 않는다.
export function fittingRoom(canvas:HTMLCanvasElement, initial:Outfit, report:(ok:boolean)=>void){
  const renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true});
  renderer.setPixelRatio(Math.min(1.6,devicePixelRatio));
  renderer.toneMapping=T.ACESFilmicToneMapping;
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(30,1,.05,40);
  const controls=new OrbitControls(camera,canvas);
  controls.enablePan=false;
  controls.minDistance=2.9;controls.maxDistance=10;
  controls.target.set(0,1.1,0);
  function turn(back=false){
    const a=back?Math.PI+.14:-.14;
    const d=5.91/Math.min(1,camera.aspect);
    camera.position.set(d*Math.sin(a),1.86,d*Math.cos(a));
    controls.update();
  }
  const resize=new ResizeObserver(()=>{
    const w=canvas.clientWidth,h=canvas.clientHeight;
    if(!w||!h)return;
    renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();turn();
  });
  resize.observe(canvas);
  turn();
  scene.add(new T.HemisphereLight(0xfff4e4,0xc7c6ff,1.5));
  for(const [color,strength,x,y,z] of [[0xffedd7,2.9,4,5,3],[0xc5dcff,1.5,-5,3,3],[0xbadaff,3.5,-2,3,-4]]){
    const l=new T.DirectionalLight(color,strength);l.position.set(x,y,z);scene.add(l);
  }
  const colors:Record<string,number>={M_ClothBlue:0x244da0,M_ClothDark:0x0e122b,M_Wood:0x4a2432,M_Leather:0x64372d,M_Gold:0xf5b951,M_CrystalCore:0x7beaff,M_Rune:0xffc981};
  let outfit=initial,skin:SkinView|undefined,mixer:T.AnimationMixer|undefined,closed=false;
  function disposeModel(root:T.Object3D){
    root.traverse(o=>{
      if(o instanceof T.Mesh){o.geometry.dispose();o.material.dispose();}
      if(o instanceof T.SkinnedMesh)o.skeleton.dispose();
    });
  }
  new GLTFLoader().loadAsync(import.meta.env.BASE_URL+'assets/models/'+PLAYER_PACK+'.glb').then(g=>{
    if(closed){disposeModel(g.scene);return;}
    scene.add(g.scene);
    g.scene.traverse(o=>{
      if(!(o instanceof T.Mesh))return;
      const m=o.material,n=m.name;
      m.vertexColors=false;m.side=T.DoubleSide;m.color.setHex(colors[n]??0x888888);
      m.metalness=n==='M_Gold'?.55:0;m.roughness=n==='M_Gold'?.32:.78;
      if(n==='M_CrystalCore'||n==='M_Rune'){m.emissive.copy(m.color);m.emissiveIntensity=.65;}
    });
    skin=new SkinView(g.scene);skin.apply(outfit);
    mixer=new T.AnimationMixer(g.scene);
    mixer.clipAction(T.AnimationClip.findByName(g.animations,'Idle')!).play();
    report(true);
  }).catch(e=>{if(!closed){console.error(e);report(false);}});
  const clock=new T.Timer();
  renderer.setAnimationLoop(t=>{
    clock.update(t);
    if(!skin || !canvas.clientWidth)return;
    const dt=Math.min(.05,clock.getDelta());
    mixer?.update(dt);skin.update(dt);controls.update();renderer.render(scene,camera);
  });
  return {turn,apply(next:Outfit){outfit=next;skin?.apply(next);},
    dispose(){
      closed=true;renderer.setAnimationLoop(null);resize.disconnect();controls.dispose();clock.dispose();
      skin?.clear();mixer?.stopAllAction();disposeModel(scene);renderer.dispose();renderer.forceContextLoss();
    }};
}
