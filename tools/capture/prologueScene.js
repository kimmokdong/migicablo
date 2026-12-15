import { firstSeal } from './prologueReturn.js';
// 촬영 전용. 게임에 포함되는 영상과 같은 좌표에서 모델, 빛, 카메라를 한 프레임씩 움직인다.
import * as T from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Engine } from '../../src/render/engine';
import { Assets } from '../../src/render/assets';
import { WORLD_PACKS } from '../../src/render/worldView';
import { PlayerView, PLAYER_PACK } from '../../src/render/player';
import { Sanctuary } from '../../src/scenes/sanctuary';
import { texturesPending } from '../../src/render/materials';
import { PROLOGUE } from '../../src/data/prologue';
import { lightSet } from './prologueLight';
import { GU, NOISE_GLSL } from '../../src/render/globals';
import layout from './prologueLayout.json';
import { castVows, beacons } from './prologueVows.js';

const { smoothstep: ease, lerp } = T.MathUtils;
const fps = 30, dt = 1 / fps, V = T.Vector3;
const shots = {
  islands: [new V(-58,19,25), new V(-71,3,-14), new V(-62,-11,-78)],
  ruins: [new V(-68,8,-3), new V(-57,11,24), new V(-62,-11,-70)],
  memory: [new V(-6,3.3,6), new V(-4.7,2.2,3.6), new V(0,1.52,0)],
  ember: [new V(-3.6,1.9,.6), new V(-1.6,1.32,1.1), new V(0,1.04,4.35)],
  gate: [new V(2,3,16), new V(6,2.45,14), new V(12,2.42,6.3)],
};
const pulse = (s, width) => Math.exp(-((s / width) ** 2));
const rand = i => { const s = Math.sin(i * 28.137 + 17) * 1321.037; return s - Math.floor(s); };

async function dressSet(engine, view) {
  const { scene: prop } = await new GLTFLoader().loadAsync('/captures/prologue/sanctum.glb');
  const { scene:remnant } = await new GLTFLoader().loadAsync('/captures/prologue/remnant.glb');
  prop.add(remnant);
  const sky = view.root.children.find(o => o.material?.uniforms?.skyMap);
  const landscape = new T.Group();
  engine.scene.add(sky, landscape);
  const light = await lightSet(engine, prop, sky);
  prop.traverse(o => {
    if (!o.isMesh) return;
    o.castShadow = o.receiveShadow = true;
    const m = o.material;
    if (['Star','Mist','Gold','Amethyst','Lilac'].includes(m.name)) {
      m.emissive.copy(m.color);
      m.emissiveIntensity = m.name === 'Star' ? 1.9 : m.name === 'Amethyst' ? 1.24 : m.name === 'Mist' ? .44 : .24;
    }
  });
  view.root.add(remnant);
  remnant.rotation.y=-Math.PI/2;
  remnant.position.set(0,.045,14.55);
  const ring = prop.getObjectByName('Orrery');
  const wings = prop.getObjectByName('Wings');
  // 재앙 이전에는 모든 섬을 연결한다. 현재의 성역과 먼 폐허들은 이 두 컷에서 제외한다.
  const [mill,pagoda,center,astral,aqueduct] = layout.map(({name,x,y,z,scale,angle}) => {
    const city = prop.getObjectByName(name).clone();
    city.position.set(-62+x,-8+y,-46+z);
    city.rotation.y = angle;
    city.scale.setScalar(scale);
    landscape.add(city);
    return city;
  });
  const sails = prop.getObjectByName('Sails');
  mill.add(sails);
  sails.position.set(0,6.16,1.58);
  const water = new T.Mesh(new T.PlaneGeometry(2.49,23),new T.ShaderMaterial({
    uniforms:{clockSec:GU.uTime}, transparent:true, depthWrite:false,
    vertexShader:`varying vec2 st;void main(){st=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`${NOISE_GLSL}
      varying vec2 st;
      uniform float clockSec;
      void main(){
        float falling = st.y*3.7 + clockSec*.94;
        float x = st.x + .18*(1.-st.y)*sin(st.y*5.+clockSec*.54);
        float flow = aaFbm(vec2(x*18.,falling)) + .33*aaNoise(vec2(x*54.,falling*2.8));
        float edge = 1.-smoothstep(.08,.3+.33*(1.-st.y),abs(x-.5));
        float opacity = edge * smoothstep(.08,.72,st.y) * smoothstep(.27,.9,flow);
        gl_FragColor=vec4(mix(vec3(.38,.54,.86),vec3(1.31,1.54,2.07),flow),opacity*.8);
      }`,
  }));
  water.position.set(-62.5,-19.63,-38.89);
  landscape.add(water);
  for (const x of [-1.76,1.32]) {
    const cascade = water.clone();
    cascade.geometry = new T.PlaneGeometry(2.3,1,4,32);
    const { position,uv } = cascade.geometry.attributes;
    for (let i=0;i<position.count;i++) {
      const t = 1-uv.getY(i);
      position.setY(i,6.25 - 28*t*t);
      position.setZ(i,.26+Math.min(7.8,14*t));
    }
    cascade.position.set(x,0,0);
    aqueduct.add(cascade);
  }
  // 풍차 → 누각 → 신전 → 천문대 → 수로 순으로 이웃만 잇는다. 균열은 신전 양쪽에서 바깥으로 퍼진다.
  const links = [[center,pagoda],[center,astral],[pagoda,mill],[astral,aqueduct]];
  for (const [a,b] of links) {
    approach(a,b,5.64);
    approach(b,a,5.42);
  }
  const lamps=beacons(links,landscape);
  const split = fracture(engine, landscape, center, water);
  const road = prop.getObjectByName('Skybridge');
  const paths = links.map(([a,b],i) => {
    const delay = i < 2 ? .05 + i*.15 : .18 + center.position.distanceTo(a.position)/54;
    return crossing(landscape,road,a,b,i,delay);
  });
  view.root.add(ring);
  view.gateway.parent.add(wings);
  return {links, update(scene, s, target) {
    const past = ['islands','promise','ruins','rekindle'].includes(scene);
    if(past) lamps(scene,s);
    sails.rotation.z = .42 + (s + (scene === 'ruins' ? PROLOGUE[0].seconds : 0)) * .78;
    landscape.visible = past;
    view.root.visible = !past && scene!=='rift' && scene!=='seal';
    remnant.visible=['aftermath','absence','gate','together'].includes(scene);
    sky.visible=scene!=='rift'&&scene!=='seal';
    const age = scene === 'ruins' ? s : 0;
    const flash = split(age);
    if (past) paths.forEach(move => move(Math.max(0,age-1.35)));
    light(scene, target, flash, s);
    ring.visible = scene === 'memory'||scene==='opening';
    ring.position.set(.26,view.shard.position.y,-.36);
    ring.rotation.set(.22,-.7,.07*s,'YXZ');
    ring.rotateX(Math.PI/2);
    ring.rotateY(s*.42);
    ring.scale.setScalar(1 + .055 * Math.sin(s*3));
    wings.visible = scene === 'gate';
    wings.scale.setScalar(.73 + .27*ease(s,.32,2.92) - .999*ease(s,4.6,6.3));
    return flash;
  }};
}

function approach(isle, other, distance) {
  const stone = new T.MeshStandardMaterial({color:0xb6a39b, roughness:.84});
  const entry = new T.Group();
  const delta = other.position.clone().sub(isle.position);
  entry.rotation.y = Math.atan2(-delta.z,delta.x) - isle.rotation.y;
  isle.add(entry);
  const width = 2.32/isle.scale.x;
  const tile = new T.BoxGeometry(distance/8-.012,.2,width/2-.01);
  for (let i=0;i<8;i++) for (const side of [-1,1]) {
    const slab = new T.Mesh(tile,stone);
    slab.position.set(distance*(i+.5)/8, (.083+.1*i/7)/isle.scale.x, side*width/4);
    slab.receiveShadow = true;
    entry.add(slab);
  }
}

// 다리의 양단은 섬 안쪽까지 묻는다. 좌우 반경간은 합쳐져 하나의 석조 아치가 된다.
function crossing(root, model, from, to, id, delay) {
  const a = from.position.clone(), b = to.position.clone();
  const axis = b.clone().sub(a);
  const length = Math.hypot(axis.x,axis.z);
  const start = 5.64 * from.scale.x / length, end = 1 - 5.42 * to.scale.x / length;
  const count = 2 * Math.round((end-start)*length / 8.6);
  const step = axis.clone().multiplyScalar((end-start)/count);
  const yaw = Math.atan2(-step.z,step.x), slope = Math.asin(step.y / step.length());
  const sections = Array.from({length:count}, (_,i) => {
    const deck = model.clone(), pivot = new T.Group();
    root.add(pivot);
    pivot.add(deck);
    deck.rotation.y = i%2 ? Math.PI : 0;
    deck.scale.x = step.length()/3.4;
    const pos = a.clone().lerp(b,start).addScaledVector(step,i+.5);
    pos.y += .23;
    const seed = id*31+i;
    // 균열이 퍼질 때 맞은편에 부러진 교대만 남고 각 부재는 들렸다가 낙하한다.
    const release = delay + i*step.length()/54 + rand(seed)*.069;
    const remain = i === count-1 || (id >= 2 && i === 0);
    const sign = i%2 ? -1 : 1;
    const chips = Array.from({length:7},(_,j) => {
      const rock = new T.Mesh(new T.DodecahedronGeometry(.07+rand(99*seed+j)*.28),
        new T.MeshStandardMaterial({color:j%2?0xd0a787:0x7d5861,flatShading:true}));
      const speed = new V((rand(seed*3+j)-.5)*6,rand(seed*5+j)*4,(rand(seed*8+j)-.5)*7);
      root.add(rock);
      return age => {
        rock.visible = age > 0 && age < 3.6;
        rock.position.copy(pos).addScaledVector(speed,age);
        rock.position.y -= 4.9*age*age + 1;
        rock.rotation.set(age*4.2,j+age*3,age*j);
      };
    });
    return t => {
      const age = remain ? 0 : Math.max(0,t-release);
      chips.forEach(drop => drop(age));
      pivot.position.copy(pos).addScaledVector(step, -age*(.25 + rand(seed)*.56));
      pivot.position.y += (1.4 + 2.3*rand(seed+1))*age - 4.905*age*age;
      pivot.position.z += sign * age * (1 + rand(seed+4));
      pivot.rotation.set(.42*age*sign,yaw+.27*age*(rand(seed+5)-.5),
        slope+sign*age*(.49+.65*rand(seed+6)), 'YXZ');
      pivot.visible = age < 3.65;
    };
  });
  return t => sections.forEach(move => move(t));
}

function fracture(engine, root, island, water) {
  const origin = island.position;
  // 두 절단면을 각 반쪽의 로컬 좌표에 고정해 기울어지는 섬과 폐허가 함께 갈라진다.
  engine.renderer.localClippingEnabled = true;
  const halves = [-1, 1].map(sign => {
    const side = new T.Group(), plane = new T.Plane();
    root.add(side);
    {
      const piece = island.clone();
      piece.position.sub(origin);
      piece.traverse(m => {
        if (!m.isMesh) return;
        const source = m.material;
        m.material = source.clone();
        m.material.onBeforeCompile = source.onBeforeCompile;
        m.material.customProgramCacheKey = source.customProgramCacheKey;
        m.material.clippingPlanes = [plane];
        m.material.clipShadows = true;
        m.material.side = T.DoubleSide;
      });
      side.add(piece);
    }
    const cut = new T.Plane(new V(sign, -.16 * sign, -.14 * sign).normalize(), 0);
    return t => {
      side.position.copy(origin);
      side.position.x += sign * (1 - Math.exp(-t * .53)) * 5.2;
      side.position.y -= (sign < 0 ? .48 : .084) * t * t;
      side.rotation.z = sign * t * .091;
      side.updateMatrixWorld();
      plane.copy(cut).applyMatrix4(side.matrixWorld);
    };
  });
  island.visible = false;
  const group = new T.Group();
  group.position.copy(origin);
  root.add(group);
  const stone = new T.MeshStandardMaterial({color: 0x92707f, emissive: 0x271629, flatShading: true});
  const hot = new T.MeshBasicMaterial({color: new T.Color(7, 2.18, .54)});
  const basalt = new T.DodecahedronGeometry(1), chip = new T.OctahedronGeometry(1);
  const rocks = Array.from({length: 186}, (_, i) => {
    const lit = i % 2 === 0;
    const rock = new T.Mesh(lit ? chip : basalt, lit ? hot : stone);
    const size = lit ? .068 : .065 + rand(i) ** 3 * .79;
    rock.scale.set(size, size * (rand(i+53) * 2 + .6), size * .82);
    group.add(rock);
    const velocity = new V(10 * rand(i+6) - 5, 3.8 + 5.1 * rand(i+31), 7 * rand(i+17) - 1);
    return t => {
      const age = t - .62 * rand(i+1);
      rock.visible = age > 0;
      rock.position.copy(velocity).multiplyScalar(age);
      rock.position.z += (rand(i+9) - .5) * 12;
      rock.position.y -= 2.7 * age * age + 4.4 * rand(i+3);
      rock.position.x += (rand(i+77) - .5) * 2;
      rock.rotation.set(i + age * 1.8, i, i - age * velocity.x);
    };
  });
  const lightning = new T.Group();
  group.add(lightning);
  for (let i = 0; i < 7; i++) {
    const path = Array.from({length: 26}, (_, j) => {
      const y = j / 25, width = i === 0 ? 2 : 1;
      return new V(y * (i === 0 ? 2 : 28 * rand(i) - 14) + Math.sin(j * .74) * width * .5 + rand(i+j) * .52,
        y * (i === 0 ? 23 : rand(i+6) * 14 + 3), y * (i - 3) + .5);
    });
    lightning.add(new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(path), 70, i === 0 ? .105 : .035, 5),
      new T.MeshBasicMaterial({color: new T.Color(6, 3.4, 7), transparent:true})));
  }
  return t => {
    const age = Math.max(0, t - 1.35);
    halves.forEach(move => move(age));
    water.visible = t < 1.35;
    rocks.forEach(move => move(age));
    lightning.visible = t > .74 && t < 2.6;
    lightning.children.forEach((o,i) => o.material.opacity = pulse(t - 1.35, i === 0 ? .39 : .25));
    return pulse(t - 1.44, .34);
  };
}

function spirit(engine) {
  const path = new T.CatmullRomCurve3([
    new V(-1.8,1.72,2.1), new V(-1.45,1.45,3.9), new V(-.3,2.42,4.85), new V(.9,1.76,4.4),
    new V(.52,.84,3.48), new V(-.57,1.22,3.35), new V(-.25,1.42,3.96), new V(0,1.18,4.28),
  ]);
  const geo = new T.SphereGeometry(1, 10, 8);
  const light = new T.PointLight(0x6ffffb, 0, 4);
  engine.scene.add(light);
  const veil = new T.Group();
  engine.scene.add(veil);
  const dust = Array.from({length: 170}, (_, i) => {
    const bead = new T.Mesh(geo, new T.MeshBasicMaterial({color: i % 4 ? new T.Color(1, 5, 6) : new T.Color(6,3.2,.8)}));
    veil.add(bead);
    return (scene, s) => {
      const u = i / 170, a = u * 45.6 + s * 2.2;
      let size = .005 + .011 * rand(i);
      if (scene === 'memory') {
        const r = .65 + .45 * Math.cos(5 * u + s);
        bead.position.set(r * Math.cos(a), .12 + 3.3 * ((u + s * .127) % 1), r * Math.sin(a));
        size *= .6 + .6 * Math.sin(s * 3 + i);
      } else if (scene === 'ember') {
        const t = Math.max(0, s - u * 1.36);
        const r = u * .21 * Math.sin(8 * u + s);
        path.getPointAt(ease(t, .33, 5.26), bead.position);
        bead.position.add(new V(Math.cos(a), Math.sin(a), Math.sin(i)).multiplyScalar(r));
        size = i === 0 ? .081 : (.005 + .033 * rand(i)) * (1 - u);
        size *= ease(t, 0, 1) * (1 - ease(t, 5.22, 5.56));
        if (!i) light.position.copy(bead.position);
      } else {
        const r = ((u + .25 * s) % 1) * 2.32;
        bead.position.set(r * Math.cos(a), r * Math.sin(a), .35 + rand(i) * .54);
        size *= 2.1 * ease(s, 1, 2.9) * (1 - ease(s, 5, 7));
      }
      bead.scale.setScalar(size);
    };
  });
  return (scene, s) => {
    veil.visible = ['memory', 'ember', 'gate'].includes(scene);
    if (!veil.visible) return;
    if (scene === 'gate') { veil.position.set(12, 2.77, 6.3); veil.rotation.y = -.58; }
    else { veil.position.set(0,0,0); veil.rotation.y = 0; }
    dust.forEach(move => move(scene, s));
    light.intensity = scene === 'ember' ? 2 * ease(s,0,1) * (1 - ease(s,5.22,6.7)) : 0;
  };
}

export async function prepare(canvas) {
  const engine = new Engine(canvas, 'high');
  const assets = new Assets();
  await Promise.all([...WORLD_PACKS, PLAYER_PACK].map(pack => assets.loadPack(pack)));
  const player = new PlayerView(assets);
  const home = new Sanctuary(engine, assets, player);
  await Promise.all([home.view.ready, ...texturesPending]);
  engine.scene.add(player.root);
  home.enter(false);
  const set = await dressSet(engine, home.view), wisp = spirit(engine);
  const seal=firstSeal(engine,assets);
  await Promise.all(texturesPending);
  const vows=castVows(engine,player,home,set.links);
  const { camera, sun, hemi, grade } = engine, { gateway, crystalLight } = home.view;
  const key = new T.DirectionalLight(0xffd69b, .84);
  key.position.set(16,20,9);
  engine.scene.add(key);
  const haze = new T.Fog(0xd29ba5, 29, 151);
  engine.scene.fog = haze;
  const tint = grade.u('uTint').value, daylight = tint.clone();
  const keys = new Set();
  const draw = (i, frame, snap) => {
    const shot = PROLOGUE[i], { scene } = shot, s = frame / fps;
    home.update(dt, keys, false, false);
    if (!snap) { engine.time += dt; return; }
    const [from,to,look] = shots[scene] || shots.memory;
    const wide = ['islands','ruins','promise','rekindle'].includes(scene);
    const move = ease(s, 0, scene==='islands'?6.84:shot.seconds);
    camera.position.lerpVectors(from, to, scene === 'islands' ? move**1.66 : move);
    if (scene === 'islands') {
      const travel = move**1.66;
      camera.lookAt(-62+3*ease(s,6.42,8),-11+2.2*travel,-78+travel*25);
    }
    else camera.lookAt(look);
    key.intensity = wide ? .84 : 0;
    haze.near = wide ? 231 : 52;
    haze.far = wide ? 375 : 151;
    if (wide) engine.focus.set(-62,-8,-61);
    vows(scene,s);
    seal(scene,s);
    gateway.visible=!['aftermath','absence'].includes(scene);
    gateway.scale.setScalar(1);
    const flash = set.update(scene, s, scene==='opening' ? home.view.shard.position : look);
    const night = ['opening','rift','memory'].includes(scene) ? 1 : scene==='ember'?1-ease(s,3.78,6.18):scene==='promise'?.51:scene==='seal'?.85:scene==='absence'?.32:scene==='aftermath'?.18:scene==='rekindle'?.55*(1-ease(s,1,10)):0;
    tint.copy(daylight).lerp(new T.Color(.28, .42, .86), night);
    grade.u('uVignette').value = .43 + .44 * night;
    engine.exposure.exposure = engine.tod.exposure * (1 + flash * .55 - .59 * night);
    sun.intensity = (wide ? 3.4 : 4.65) - 3.65 * night;
    hemi.intensity = 1.58 - 1.05 * night;
    player.light.intensity=scene==='promise'?2:7;
    crystalLight.intensity=2;
    if(scene==='opening')crystalLight.intensity=18+94*pulse(s-1.5,.2)+420*ease(s,1.85,2.76);
    if (scene === 'ruins') {
      camera.position.y += flash * Math.sin(s*38) * .32;
      camera.lookAt(-62,-10-ease(s,1.4,7)*6,-62-ease(s,.5,7)*14);
      tint.lerp(new T.Color(.66,.39,.62), ease(s,.3,3.1));
    }
    if (scene === 'memory') {
      crystalLight.intensity = 31+47*pulse(s-1.15,.28)+42*pulse(s-2.46,.29)+450*pulse(s-7.05,.28);
    }
    if (scene === 'ember') {
      const hit = pulse(s - 5.26, .48);
      player.light.intensity = 3 + hit * 24;
      player.light.color.setHex(0xffce78);
      engine.exposure.exposure = engine.tod.exposure * (1 - night * .59 + hit * .36);
    }
    if (scene === 'gate') {
      player.light.intensity = 7;
      gateway.scale.setScalar(.001 + .999 * ease(s, .82, 3.25));
      crystalLight.intensity=2+380*pulse(s-.78,.42);
    }
    wisp(scene==='ember'?'quiet':scene, s);
    engine.render(dt);
    if (canvas.width !== 1920 || canvas.height !== 1080 || engine.renderer.getContext().isContextLost())
      throw Error('촬영 해상도 또는 그래픽 장치 오류');
    return canvas.toDataURL('image/jpeg', .97);
  };
  return { fps, shots: PROLOGUE, draw };
}
