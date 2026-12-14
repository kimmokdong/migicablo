import * as T from 'three';
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {RoomEnvironment} from 'three/examples/jsm/environments/RoomEnvironment.js';
import {SkinView} from '../../src/render/skins.ts';
import {sets,styles,parts,partName,fullSet,costumes,costumeIds,price,wardrobeState,changePart} from '../../src/data/skins.ts';
const $=q=>document.querySelector(q), main=$('main');
const scene=new T.Scene(),camera=new T.PerspectiveCamera(28,1,.02,80);
const renderer=new T.WebGLRenderer({antialias:true,alpha:true,preserveDrawingBuffer:true});
renderer.setPixelRatio(Math.min(2,devicePixelRatio));
renderer.toneMapping=T.ACESFilmicToneMapping;
renderer.toneMappingExposure=1.13;
main.append(renderer.domElement);
const pm=new T.PMREMGenerator(renderer);
scene.environment=pm.fromScene(new RoomEnvironment(),.04).texture;
scene.environmentIntensity=.52;
pm.dispose();
const controls=new OrbitControls(camera,renderer.domElement);
controls.minDistance=.85;controls.maxDistance=10;controls.autoRotateSpeed=1.65;

function resize(){
  const w=main.clientWidth,h=main.clientHeight;
  camera.aspect=w/h;camera.updateProjectionMatrix();
  renderer.setSize(w,h);
}
new ResizeObserver(resize).observe(main); resize();
function light(col,power,x,y,z){
  const l=new T.DirectionalLight(col,power);l.position.set(x,y,z);scene.add(l);
}
light(0xffead1,2.1,4,6,4);light(0x96bbff,1.05,-5,2,1);light(0xb6daff,3.6,-2,4,-4);
const disc=new T.Group();
scene.add(disc);
function circle(r,w,opacity){
  const mesh=new T.Mesh(new T.RingGeometry(r-w,r,128),new T.MeshBasicMaterial({color:0xffdd94,transparent:true,opacity,side:T.DoubleSide}));
  mesh.rotation.x=-Math.PI/2;disc.add(mesh);
}
circle(.9,.004,.45);circle(.86,.002,.34);circle(.71,.002,.19);
for(let i=0;i<48;i++){
  const a=i*Math.PI/24;
  const mesh=new T.Mesh(new T.OctahedronGeometry(i%6?.008:.022),new T.MeshBasicMaterial({color:0xe8c383}));
  mesh.position.set(.86*Math.sin(a),0,.86*Math.cos(a));mesh.scale.y=.14;disc.add(mesh);
}
const glow=new T.Mesh(new T.PlaneGeometry(1.6,1.1),new T.ShaderMaterial({transparent:true,depthWrite:false,
  vertexShader:'varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader:'varying vec2 v;void main(){gl_FragColor=vec4(.01,.02,.05,.85*exp(-16.*dot(v-.5,v-.5)));}'}));
glow.rotation.x=-Math.PI/2;disc.add(glow);
const data=Uint8Array.from(atob($('#model').textContent),s=>s.charCodeAt(0));
const colors={M_ClothBlue:0x244da0,M_ClothDark:0x0e122b,M_Wood:0x4a2432,M_Leather:0x64372d,M_Gold:0xf5b951,M_CrystalCore:0x7beaff,M_Rune:0xffc981};
const labels={Idle:'대기',Move:'이동',Cast:'시전',CastBig:'집중 시전',Dash:'대시',Hit:'피격',Death:'쓰러짐',Victory:'승리'};
function button(where,text,fn){
  const b=document.createElement('button');b.textContent=text;b.onclick=fn;$(where).append(b);return b;
}
function mark(btn,v){btn.classList.toggle('active',v);btn.setAttribute('aria-pressed',String(v))}
const groupMark=(where,i)=>[...$(where).children].forEach((b,j)=>mark(b,i===j));
new GLTFLoader().parse(data.buffer,'',g=>{
  const hero=g.scene, mix=new T.AnimationMixer(hero);
  scene.add(hero);

  hero.traverse(o=>{
    if(!o.isMesh)return;
    const m=o.material,n=m.name;
    m.vertexColors=false;m.side=T.DoubleSide;
    m.color.setHex(colors[n]??0x888888);
    m.roughness=n==='M_Gold'?.28:.79;m.metalness=n==='M_Gold'?.77:0;

    if(n==='M_CrystalCore'||n==='M_Rune'){m.emissive.copy(m.color);m.emissiveIntensity=n==='M_CrystalCore'?.45:.76}
    o.frustumCulled=false;
  });
  const angles=[['정면',0,6],['사선',-29,11],['후면',180,10],['위쪽',155,41]];
  function framing(wide){
    controls.target.set(0,wide?1.57:1.11,0);
    return (wide?8.5:6.39)*Math.max(1,.75/camera.aspect);
  }
  function view(i){
    const [,a,e]=angles[i],k=Math.PI/180;
    camera.position.setFromSphericalCoords(framing(main.dataset.wide==='1'),k*(90-e),k*a).add(controls.target);
    controls.update();groupMark('#views',i);
  }
  angles.forEach(([label],i)=>button('#views',label,()=>view(i)));
  controls.addEventListener('start',()=>groupMark('#views',-1));
  const skin=new SkinView(hero);
  let wear=fullSet('blue');
  function show(){
    skin.apply(wear);
    parts.forEach(p=>{
      const select=$('#'+p);
      if(p!=='Staff'&&wear.costume)select.value='suit';
      else select.value=wear[p];
    });
    const set=!wear.costume&&styles.find(id=>parts.every(p=>wear[p]===id));
    groupMark('#sets',styles.indexOf(set));
    groupMark('#suits',costumeIds.indexOf(wear.costume));
    $('h1').textContent=wear.costume?costumes[wear.costume].name:set?sets[set].name:'나만의 조합';
    $('#price').textContent='전체 미보유 기준  ·  '+price(wardrobeState(),wear)+' 파편';
  }
  for(const id of styles)button('#sets',sets[id].name+'　'+sets[id].cost*4,()=>{wear=fullSet(id);show()});
  for(const id of costumeIds)button('#suits',costumes[id].name+'　'+costumes[id].cost,()=>{wear.costume=id;show()});
  button('#suits','기존 복장으로',()=>{delete wear.costume;show()});
  for(const p of parts){
    const label=document.createElement('label'),select=document.createElement('select');
    select.id=p;label.textContent=partName[p];
    if(p!=='Staff'){
      const placeholder=new Option('인형옷 적용 중','suit');
      placeholder.disabled=true;placeholder.hidden=true;select.add(placeholder);
    }
    for(const id of styles)select.add(new Option(sets[id][p]+'　'+sets[id].cost,id));
    select.onchange=()=>{wear=changePart(wear,p,select.value);show()};
    label.append(select);$('#pieces').append(label);
  }
  for(const [id,label] of Object.entries(labels))$('#motion').add(new Option(label,id));
  const pause=(v)=>{mix.timeScale=v?0:1;$('#pause').textContent=v?'계속 재생':'일시 정지'};
  let action;
  const frame=$('#frame');
  frame.oninput=()=>{
    pause(true);
    action.time=Math.min(Number(frame.value),action.getClip().duration-.00001);
    mix.update(0);
  };
  function play(id){
    mix.stopAllAction();
    action=mix.clipAction(T.AnimationClip.findByName(g.animations,id)).reset().play();
    frame.max=String(action.getClip().duration);
    frame.value='0';
    $('#motion').value=id;pause(false);
    // 머리 위로 지팡이를 들어 올리는 자세는 화면 여백을 확보한다.
    const wide=['CastBig','Victory','Dash','Death'].includes(id);
    if(wide || main.dataset.wide==='1'){
      const dir=camera.position.clone().sub(controls.target).normalize();
      const distance=framing(wide);
      camera.position.copy(controls.target).addScaledVector(dir,distance);
      controls.update();
    }
    main.dataset.wide=wide?'1':'0';
  }
  $('#motion').onchange=e=>play(e.target.value);
  $('#pause').onclick=()=>pause(mix.timeScale!==0);
  $('#rotate').onclick=()=>mark($('#rotate'),controls.autoRotate=!controls.autoRotate);
  $('#reset').onclick=()=>{
    controls.autoRotate=false;mark($('#rotate'),false);
    view(1);$('#sets button').click();play('Idle');
  };
  $('#reset').click();
  let last=performance.now();
  renderer.setAnimationLoop(t=>{
    const dt=Math.min(.05,(t-last)/1000);last=t;
    mix.update(dt);if(mix.timeScale)frame.value=String(action.time);skin.update(dt*mix.timeScale);controls.update(dt);renderer.render(scene,camera);
    document.body.dataset.ready='1';
  });
},e=>console.error(e));
