import * as T from 'three';
import { GU, NOISE_GLSL } from './globals';

// 광장 너머의 노을과 운해. 카메라가 내려오면서 구름 위쪽에서 절벽 아래까지 보인다.
export function eveningSky(texture: T.Texture) {
  const sky = new T.Mesh(new T.SphereGeometry(700, 40, 24), new T.ShaderMaterial({
    side: T.BackSide, uniforms: { time: GU.uTime, skyMap: { value: texture } },
    vertexShader: `varying vec3 clip;
      void main(){
        gl_Position=projectionMatrix*viewMatrix*vec4(cameraPosition+position,1.);
        clip=gl_Position.xyw;
        // 세로 화면에서는 너비에 맞게 잘라 노을과 해의 비율을 유지한다.
        clip.x*=min(1.,.75*projectionMatrix[1][1]/projectionMatrix[0][0]);
      }`,
    fragmentShader: `varying vec3 clip;
      uniform sampler2D skyMap;
      uniform float time;
      void main() {
        vec2 uv=clip.xy/clip.z*.5+.5;
        // 카메라의 고도와 회전에 따라 구름층을 이동시킨다.
        vec3 back=vec3(viewMatrix[0].z,viewMatrix[1].z,viewMatrix[2].z);
        // 서장의 낮은 시점에서도 하늘 그림의 반대편이 이어져 보이지 않게 한다.
        vec2 offset=clamp(vec2(.126-.15*back.x,.36-.49*back.y),vec2(.01),vec2(.16,.22));
        vec2 st=uv*vec2(.83,.77)+offset;
        st.x+=.004*sin(time*.045+st.y*5.);
        vec3 color=texture2D(skyMap,st).rgb;
        color*=1.24+.58*smoothstep(.32,.86,color.r);
        color+=vec3(1.,.62,.28)*3.*exp(-length((st-vec2(.27,.708))*vec2(145.,84.)));
        gl_FragColor=vec4(color,1.);
      }`,
  }));
  sky.frustumCulled = false;
  return sky;
}

export function gateSurface() {
  const disk = new T.Mesh(new T.CircleGeometry(1.73, 80), new T.ShaderMaterial({
    uniforms: { time: GU.uTime },
    vertexShader: `varying vec2 p;
      void main() { p=uv*2.-1.; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `${NOISE_GLSL}
      varying vec2 p;
      uniform float time;
      void main(){
        float r=length(p), a=r*4.9-time*.23;
        vec2 q=mat2(cos(a),sin(a),-sin(a),cos(a))*p;
        float f=aaFbm(q*4.7+vec2(0.,time*.08));
        float streak=aaFbm(q*vec2(9.,42.)+vec2(time*.31,f*3.));
        float belt=pow(max(0.,1.-abs(q.y+.62*(f-.5))),7.);
        float glint=pow(aaHash(floor(p*53.)),15.)*(1.-smoothstep(.02,.19,length(fract(p*53.)-.5)));
        vec3 col=mix(vec3(.004,.003,.043),vec3(.12,.018,.42),f*f);
        col+=vec3(.21,.61,2.45)*belt*pow(streak,4.)*10.;
        col+=vec3(.43,.13,2.2)*(pow(r,6.)*streak+pow(r,31.)*1.2);
        col+=vec3(.48,.18,.84)*pow(f,3.)*streak;
        col+=vec3(1.2,1.5,2.)*glint*(1.5+sin(time*2.+p.y*47.));
        gl_FragColor=vec4(col,1.);
      }`,
  }));
  return disk;
}

// 길게 연마한 양끝과 두꺼운 허리. 면 사이에 좁은 띠를 둬 회전할 때 모서리만 빛난다.
export function jewelCut(sides=8) {
  const g=new T.BufferGeometry();
  const rows=[[-1,0],[-.954,.084],[-.69,.502],[-.655,.54],[-.312,.887],[-.276,.915],
    [-.19,.95],[.13,1],[.193,.982],[.465,.792],[.5,.757],[.927,.137],[.992,.034],[1,0]];
  const xyz:number[]=[], tex:number[]=[], indices:number[]=[];
  const count=sides*3;
  for(const [j,[y,r]] of rows.entries()) {
    for(let i=0;i<count;i++) {
      const a=(Math.floor(i/3)+[-.055,0,.055][i%3])*Math.PI*2/sides;
      const radius=r*(i%3===1?1:.985);
      xyz.push(Math.cos(a)*radius,y,Math.sin(a)*radius);
      tex.push(i/count,(y+1)/2);
      if(j>0){
        const k=(j-1)*count+i, n=(j-1)*count+(i+1)%count;
        indices.push(k,k+count,n,n,k+count,n+count);
      }
    }
  }
  g.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(tex,2));
  g.setIndex(indices); g.computeVertexNormals();
  return g;
}

// 중심 수정과 작은 세공석의 조명은 공유하되 작은 보석은 인스턴스 색으로 구별한다.
export function jewelMaterial(tint=new T.Color(0xffffff)) {
  return new T.ShaderMaterial({
    uniforms:{time:GU.uTime,tint:{value:tint}},
    vertexShader:`varying vec3 p,v,nEye,hue; varying vec2 coreUV; uniform vec3 tint;
      void main(){
        p=position;
        vec4 pt=vec4(p,1.);
        vec3 n=normal;
        hue=tint;
        #ifdef USE_INSTANCING
          pt=instanceMatrix*pt;
          mat3 im=mat3(instanceMatrix);
          n=im*(n/vec3(dot(im[0],im[0]),dot(im[1],im[1]),dot(im[2],im[2])));
        #endif
        #ifdef USE_INSTANCING_COLOR
          hue=instanceColor;
        #endif
        nEye=normalMatrix*n;
        vec4 eye=modelViewMatrix*pt;
        vec3 center=modelViewMatrix[3].xyz;
        coreUV=(eye.xy*center.z/eye.z-center.xy)/max(length(modelViewMatrix[0].xyz),.001);
        v=eye.xyz; gl_Position=projectionMatrix*eye;
      }`,
    fragmentShader:`${NOISE_GLSL}
      varying vec3 p,v,nEye,hue; varying vec2 coreUV; uniform float time;
      void main(){
        vec3 V=normalize(-v);
        vec3 face=normalize(cross(dFdx(v),dFdy(v)));
        vec3 N=normalize(mix(face,normalize(nEye),.46));
        vec3 R=reflect(-V,N);
        float edge=pow(1.-clamp(dot(N,V),0.,1.),2.3);
        vec3 ice=mix(hue,vec3(.65,.96,1.),.52);
        vec3 dark=hue*hue*.19+vec3(.017,.006,.054);
        // 뒷면의 무늬를 굴절 방향으로 밀어 내부에 층이 보이게 한다.
        vec3 q=p+refract(-V,N,.61)*.48;
        float cloud=aaFbm3(q*3.1+vec3(0.,-.14*time,.0));
        float fold=abs(fract(dot(q,vec3(1.25,1.8,.52))+.48*cloud)-.5);
        float light=.13+.57*(p.y*.5+.5)+.31*R.y+.3*R.x;
        vec3 col=mix(dark,hue*1.08,smoothstep(.09,.99,light));
        col+=ice*(.32*smoothstep(.34,.65,cloud)+.22*exp(-fold*28.));
        float shine=max(0.,dot(R,normalize(vec3(-.46,.61,.65))));
        float strip=1.-smoothstep(.008,.072,abs(R.x-.42*R.y+.46));
        col+=ice*(.23*strip+1.15*edge)+vec3(2.7,2.3,1.88)*pow(shine,30.);
        col+=vec3(.96,.81,.61)*smoothstep(.84,.995,R.y)*.84;
        #ifndef USE_INSTANCING
          vec2 uv=coreUV*vec2(1.,.8);
          float dist=length(uv);
          float star=exp(-11.*sqrt(abs(uv.x*uv.y))-3.8*dist);
          float flame=aaNoise3(q*7.+time*.12);
          col+=ice*(.14+flame*.54)*exp(-1.65*dist);
          col+=vec3(1.9,2.,2.5)*(star*2.+pow(abs(p.y),9.))*(.9+.09*sin(2.*time));
          col+=hue*pow(smoothstep(.56,.88,aaNoise3(q*14.)),3.)*.87;
        #endif
        gl_FragColor=vec4(col,1.);
      }`
  });
}

export function memoryShard(tint:T.Color) {
  const jewel=new T.Group();
  const cut=new T.Mesh(jewelCut(),jewelMaterial(tint));
  cut.scale.set(.728,1.52,.728);
  jewel.add(cut);
  // 가는 금속 잎맥이 결정 끝을 타고 올라가도록 세공한다.
  const metal=new T.MeshStandardMaterial({color:0xffc15e,metalness:.62,roughness:.25});
  const curl=new T.CatmullRomCurve3([[.018,-1.525],[.232,-1.24],[.423,-.975],[.646,-.523],[.673,-.391]]
    .map(([r,y],i)=>new T.Vector3(Math.sin(i*.095)*r,y,Math.cos(i*.095)*r)));
  const frame=new T.InstancedMesh(new T.TubeGeometry(curl,22,.016,7,false),metal,8);
  for(let i=0;i<8;i++) frame.setMatrixAt(i,new T.Matrix4().makeRotationY(i*Math.PI/4));
  jewel.add(frame);
  const cap=new T.LatheGeometry([[0,-1.63],[.052,-1.54],[.089,-1.49],[.086,-1.46],[.154,-1.36],[.105,-1.37]]
    .map(([r,y])=>new T.Vector2(r,y)),32);
  for(const sign of [1,-1]) {
    const tip=new T.Mesh(cap,metal);
    if(sign<0) tip.rotation.x=Math.PI;
    jewel.add(tip);
  }
  return jewel;
}

// 수정에서 피어오르는 잔광.
export function sparks(tint:T.Color) {
  const points = new Float32Array(180 * 3);
  for (let i = 0; i < points.length; i++) points[i] = (i * .618033989 + Math.sin(i * 3.71) + 2) % 1;
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.BufferAttribute(points,3));
  const particles = new T.Points(geometry, new T.ShaderMaterial({
    transparent:true, depthWrite:false, blending:T.AdditiveBlending, uniforms:{time:GU.uTime,tint:{value:tint}},
    vertexShader:`uniform float time; varying float f;
      void main(){
        float t=fract(position.y+time*(.1+.12*position.z));
        float a=position.x*6.28+time*.5;
        vec3 p=vec3(sin(a)*position.z*1.7,t*4.7,cos(a)*position.z*1.7);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
        f=sin(t*3.14);
        gl_PointSize=1.+f*3.;
      }`,
    fragmentShader:`varying float f; uniform vec3 tint; void main(){gl_FragColor=vec4(tint*2.+.27,f*(1.-smoothstep(.0,.5,length(gl_PointCoord-.5))));}`,
  }));
  particles.frustumCulled=false;
  return particles;
}
