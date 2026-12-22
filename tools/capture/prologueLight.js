// 촬영에만 쓰는 재질과 심도 처리. 실제 게임은 완성된 영상을 재생한다.
import * as T from 'three';
import { Effect, EffectPass, EffectAttribute, BlendFunction } from 'postprocessing';
import { GU } from '../../src/render/globals';

export async function lightSet(engine, prop, sky) {
  const loader = new T.TextureLoader();
  const load = async (name, color) => {
    const map = await loader.loadAsync('/assets/textures/' + name + '.webp');
    map.wrapS = map.wrapT = T.RepeatWrapping;
    map.anisotropy = 8;
    if (color) map.colorSpace = T.SRGBColorSpace;
    return map;
  };
  const sets = {};
  await Promise.all(['stone','rock','gold','grass'].map(async type => {
    sets[type] = await Promise.all([load(type + '_albedo', true), load(type + '_normal'), load(type + '_orm')]);
  }));
  const reflected = sky.material.uniforms.skyMap.value.clone();
  reflected.mapping = T.EquirectangularReflectionMapping;
  reflected.needsUpdate = true;
  // 성역 하늘 그림의 지평선 양쪽에는 이미 부서진 폐허가 있다. 과거에는 구름 사이만 조망한다.
  const oldWorld = new T.Uniform(0);
  sky.material.uniforms.oldWorld = oldWorld;
  sky.material.fragmentShader = 'uniform float oldWorld;\n' + sky.material.fragmentShader.replace(
    'vec3 color=texture2D(skyMap,st).rgb;', `
      if (oldWorld > .5) {
        float edge = smoothstep(.49,.67,st.y);
        float panorama = .163 + uv.x*.527 + .003*sin(time*.064);
        st.x = mix(st.x,panorama,edge);
      }
      vec3 color=texture2D(skyMap,st).rgb;
    `);
  prop.traverse(o => {
    if (!o.isMesh) return;
    const m = o.material;
    const metal = ['Brass','Gold','Turquoise','Indigo'].includes(m.name);
    const cliff = ['Basalt','Slate','Schist','Ash','Ochre','Nightstone','Teal'].includes(m.name);
    const grass = m.name === 'Loam';
    const leaves = ['Garnet','Vermilion','Russet','Maple','Sunleaf','Amber','Rose','Petal','Mint','Fernlight'].includes(m.name);
    if (leaves || ['Grass','Jade','Moss','Wheat','Fern','Honey','Pine','Cypress'].includes(m.name)) {
      m.side = T.DoubleSide;
      m.roughness = .86;
      m.onBeforeCompile = shader => {
        shader.uniforms.breeze = GU.uTime;
        shader.vertexShader = 'uniform float breeze;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
          vec3 transformed = vec3(position);
          float gust = sin(breeze*1.7 + position.z*1.5 + position.x*.7);
          transformed.x += (.03 * gust + .013*sin(3.2*breeze + position.x*2.)) * smoothstep(.02,.42,position.y);
        `);
        shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
          float rim = pow(1.-abs(dot(normal,normalize(vViewPosition))),2.);
          outgoingLight += diffuseColor.rgb * (.22+.49*rim) * vec3(1.12,.92,.59);
          #include <opaque_fragment>
        `);
      };
      return;
    }
    const marble = ['Marble','Ivory'].includes(m.name);
    if (!(metal || cliff || grass || marble)) return;
    const type = metal ? 'gold' : cliff ? 'rock' : grass ? 'grass' : 'stone';
    const [diffuse, normal, orm] = sets[type];
    m.normalMap = normal;
    m.normalScale.setScalar(cliff ? 1.38 : metal ? .36 : .64);
    m.roughnessMap = orm;
    m.roughness = metal ? .89 : 1;
    m.envMap = reflected;
    m.envMapIntensity = metal ? 1.35 : .21;
    if (metal) m.metalness = m.name === 'Turquoise' ? .43 : .66;
    // 석재와 나뭇잎의 고유색을 유지하면서 절리와 작은 흠집의 명암만 섞는다.
    m.map = diffuse;
    m.onBeforeCompile = shader => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
        vec3 grain = texture2D(map, vMapUv).rgb;
        float luma = dot(grain, vec3(.2126,.7152,.0722));
        diffuseColor.rgb *= clamp(.62 + luma * ${cliff ? '2.4' : grass ? '3.8' : '1.48'}, .62, 1.48);
      `);
    };
    m.customProgramCacheKey = () => 'film-' + type;
  });
  const { camera, composer } = engine;
  const uniforms = new Map([
    ['storyFX',new T.Uniform(new T.Vector3())],
    ['inverseLens', new T.Uniform(camera.projectionMatrixInverse)],
    ['eyeToWorld', new T.Uniform(camera.matrixWorld)],
    ['cloudNoise', new T.Uniform(await load('vfx_noise'))],
    ['focus', new T.Uniform(0)], ['horizon',new T.Uniform(0)],
    ['clockSec',new T.Uniform(0)], ['sundown',new T.Uniform(new T.Vector2())],
  ]);
  // 선형 색 공간에서 심도에 따라 노을빛, 구름층의 안개, 원경의 흐림을 합친 뒤 톤 매핑한다.
  const air = new Effect('SunsetAir', /* glsl */ `
    uniform mat4 inverseLens, eyeToWorld;
    uniform sampler2D cloudNoise;
    uniform float focus, horizon, clockSec;
    uniform vec2 sundown;
    uniform vec3 storyFX;
    void mainImage(const in vec4 pixel, const in vec2 uv, const in float depth, out vec4 result) {
      vec4 eye = inverseLens * vec4(uv * 2. - 1., depth * 2. - 1., 1.);
      vec3 local = eye.xyz / eye.w;
      vec3 world = (eyeToWorld * vec4(local,1.)).xyz;
      vec3 rgb = pixel.rgb;
      float z = -local.z;
      if (focus > 0. && z > focus + .55) {
        float blur = smoothstep(.55, focus * 1.23, z - focus);
        vec3 sum = rgb;
        float weight = 1.;
        for(int i=0;i<12;i++){
          float a = float(i) * 2.39996;
          vec2 q = uv + vec2(cos(a),sin(a)) * texelSize * sqrt(float(i)+1.) * blur * 1.26;
          float w = step(depth-.001,readDepth(q));
          sum += texture2D(inputBuffer,q).rgb * w;
          weight += w;
        }
        rgb = mix(rgb, sum / weight, blur);
      }
      if (horizon > 0.) {
        // 먼 절벽 아래로 흐르는 운해. 섬과 낙하하는 부재도 같은 고도에서 구름 속으로 사라진다.
        if(z < 290.) {
          vec2 plane = world.xz * .018 + vec2(clockSec*.013,0.);
          float n = texture2D(cloudNoise,plane).r + .38*texture2D(cloudNoise,plane*3.2).r;
          float mist = smoothstep(21.,54.,-world.y + 7.8*n);
          float farMist = smoothstep(62.,218.,z)*.48;
          vec3 fog = mix(vec3(.47,.28,.42),vec3(1.53,.84,.57),clamp(n*.83 + .24-uv.x*.3,0.,1.));
          rgb = mix(rgb,fog,mist);
          rgb = mix(rgb,vec3(.69,.45,.57),farMist);
        }
        // 아치와 탑이 가린 하늘은 광선에 기여하지 않는다.
        vec2 beam = sundown - uv;
        float transmission = 0.;
        for (int i=1; i<=12; ++i) {
          float radius = float(i) * .034;
          transmission += smoothstep(.995,.999,readDepth(uv + beam*radius));
        }
        float falloff = exp(-length(beam * vec2(1.78,1.))*4.);
        rgb += vec3(1.,.58,.26) * falloff * (.073 + transmission*.042) * horizon;
      }
      vec2 q = (uv-.5)*vec2(1.77778,1.);
      if(horizon>0.){
        float edge=smoothstep(.42,1.01,length(q));
        rgb=mix(rgb,vec3(.14,.028,.22),edge*.22);
        rgb+=.01*fract(sin(dot(floor(uv*1080.),vec2(12.989,78.233))+clockSec)*4358.5453);
      }
      if(storyFX.y>0.){
        vec2 p=q*6.;
        vec2 g=floor(p);
        float near1=99.,near2=99.;
        for(int a=-1;a<=1;a++) for(int b=-1;b<=1;b++){
          vec2 cell=g+vec2(float(a),float(b));
          vec2 center=cell+.5+.43*sin(vec2(dot(cell,vec2(27.1,47.3)),dot(cell,vec2(34.8,7.8))));
          float d=length(center-p);
          near2=min(near2,max(near1,d));near1=min(near1,d);
        }
        float fracture=(1.-smoothstep(.005,.036,near2-near1))*smoothstep(length(q),length(q)+.19,storyFX.y*2.);
        rgb=(rgb+fracture*vec3(1.2,.8,2.5))*(1.-smoothstep(.52,1.,storyFX.y));
      }
      rgb+=storyFX.x*vec3(2.9,5.,6.)*exp(-dot(q,q)*2.6);
      rgb+=storyFX.z*vec3(.28,1.6,2.)*exp(-dot(q,q)*10.);
      result = vec4(rgb,pixel.a);
    }
  `, { uniforms, attributes: EffectAttribute.DEPTH, blendFunction: BlendFunction.SET });
  composer.addPass(new EffectPass(camera,air), composer.passes.indexOf(engine.colorPass));
  engine.sun.shadow.radius = 2.7;
  engine.sun.shadow.normalBias = .021;
  engine.bloom.intensity = .62;
  const ao = engine.ao.configuration;
  ao.intensity = 2.05;
  return (scene, target, flash, s) => {
    const e=T.MathUtils.smoothstep;
    uniforms.get('storyFX').value.set(
      scene==='opening'?e(s,2,2.97):scene==='rift'?e(s,3.5,3.97):scene==='gate'?e(s,9.35,9.99):scene==='seal'?1-e(s,0,.62)+e(s,13.42,14):scene==='rekindle'?1-e(s,0,.66):0,
      scene==='ruins'?e(s,7.16,7.91):0,
      scene==='memory'?Math.exp(-(((s-7.05)/.23)**2)):0);
    const wide = scene === 'islands' || scene === 'ruins' || scene === 'promise' || scene === 'rekindle';
    oldWorld.value = wide ? 1 : 0;
    const portrait = scene === 'memory' || scene === 'ember' || scene === 'opening';
    ao.aoRadius = wide ? 2.36 : .69;
    uniforms.get('clockSec').value = engine.time;
    uniforms.get('focus').value = portrait ? camera.position.distanceTo(target) : 0;
    uniforms.get('horizon').value = wide ? 1 + flash : 0;
    const back = new T.Vector3(0,0,1).applyQuaternion(camera.quaternion);
    uniforms.get('sundown').value.set(
      (.27 - .163)/.527,
      (.708 - T.MathUtils.clamp(.36-.49*back.y,.01,.22))/.77);
  };
}
