import * as T from 'three';
import { type Masonry, type Parent, group, wood, gold, stone } from './sanctuaryMasonry';

const leather=[0x9d3a28,0x245e61,0xb57035,0x303d67,0x713924,0x813137,0x465940,0x544477];

// 책등 하나는 장정 그림 8칸 중 하나만 사용한다. 가장자리에서 이웃 책의 색이 섞이지 않게 한다.
function spine(index:number) {
  const g=new T.PlaneGeometry(1,1,8,1);
  const {position,uv}=g.attributes;
  for(let i=0;i<position.count;i++) {
    const t=uv.getX(i);
    position.setZ(i,.176*Math.sin(Math.PI*t));
    uv.setXY(i,(index+.027+.946*t)/8,.013+.974*uv.getY(i));
  }
  g.computeVertexNormals();
  return g;
}

function manuscript(k:Masonry,p:Parent,folio:T.Texture) {
  const desk=group(p,0,1.51,2.21);
  desk.rotation.x=.43;
  const sheet=new T.PlaneGeometry(1.82,1.12,48,8).rotateX(-Math.PI/2);
  const pos=sheet.attributes.position;
  for(let i=0;i<pos.count;i++){
    const t=Math.abs(pos.getX(i))/.91, z=pos.getZ(i);
    pos.setY(i,.051+.15*Math.sin(Math.PI*t**.66)+.088*t+.025*Math.sin(z*5+t*2)*t);
  }
  sheet.computeVertexNormals();
  const paper=new T.MeshStandardMaterial({map:folio,roughness:.9,emissiveMap:folio,emissive:0xf9d3aa,emissiveIntensity:.43,side:T.DoubleSide});
  for(let i=0;i<6;i++) {
    k.piece(desk,sheet,i%2?0xf6d393:0xffedc0,0,-.129+i*.021,0,1.013-.002*i,1,1.015-i*.002,0,0,k.limestone);
  }
  k.piece(desk,sheet,0xffffff,0,.012,0,1,1,1,0,0,paper);
  for(const s of [-1,1]) {
    k.box(desk,0x823729,.478*s,-.094,0,.96,.075,1.23,0,s*.093);
    k.box(desk,gold,.923*s,-.033,0,.039,.034,1.221,0,s*.093);
    for(const z of [-.526,.526]) k.box(desk,gold,.86*s,-.027,z,.186,.046,.15);
  }
  k.box(desk,0x8b1f2f,.034,-.041,.68,.082,.024,.371);
  k.box(desk,gold,.034,-.022,.845,.093,.023,.039);
}

export function furnishLibrary(k:Masonry,base:Parent,old:Parent,interim:Parent,house:Parent,bindings:T.Texture,folio:T.Texture) {
  const covers=new T.MeshStandardMaterial({map:bindings,roughness:.51,bumpMap:bindings,bumpScale:.013,
    emissiveMap:bindings,emissive:0xffd79d,emissiveIntensity:.16});
  const spines=leather.map((_,i)=>spine(i));
  const pageBlock=new T.MeshStandardMaterial({color:0xeed3a4,roughness:.95});
  const hide=new T.MeshStandardMaterial({roughness:.57,bumpMap:k.limestone.map,bumpScale:.012});
  // 폐허에서는 낮아진 쪽에 책이 몰리고, 일부는 선반 위로 넘어져 있다.
  function damagedRow(g:Parent,right:boolean,row:number,floor:number) {
    const side=right?1:-1;
    let edge=1.183;
    function lean(id:number,angle:number,h:number,w:number,z:number) {
      // 회전한 책의 모서리가 선반 바닥과 옆 책에 닿도록 배치한다.
      const span=w*Math.cos(angle)+h*Math.sin(angle);
      const rise=h*Math.cos(angle)+w*Math.sin(angle);
      const b=group(g,side*(edge-span/2),floor+rise/2,z);
      b.rotation.z=-side*angle;
      k.piece(b,k.plank,0xffffff,0,0,0,w*.89,h-.033,.41,0,0,pageBlock);
      for(const s of [-1,1]) k.piece(b,k.plank,leather[id],s*w*.45,0,0,w*.1,h,.437,0,0,hide);
      k.piece(b,spines[id],0xffffff,0,0,.219,w,h,w,0,0,covers);
      edge-=span+.004;
    }
    if(right) {
      if(row===0) {
        lean(4,0,.55,.19,.08);
        lean(1,0,.51,.24,.04);
        lean(0,.67,.55,.17,.12);
        volume(g,-.66,floor+.082,.13,.57,.42,.15,3,-.19);
      } else if(row===1) {
        volume(g,.85,floor+.091,.1,.59,.45,.17,7,.04);
        volume(g,.79,floor+.255,.15,.52,.38,.14,2,-.14);
      } else if(row===3) {
        lean(3,0,.47,.17,.06);
        lean(2,.43,.52,.2,.1);
      }
    } else if(row===0) {
      volume(g,-.8,floor+.09,.07,.61,.43,.17,0,.12);
      volume(g,.34,floor+.083,.2,.49,.39,.15,6,-.38);
    } else if(row===1) {
      lean(7,0,.58,.22,.07);
      lean(4,0,.46,.16,.04);
      lean(1,.83,.55,.21,.12);
    }
  }
  function shelves(parent:Parent,x:number,y:number,z:number,tilt:number,rows:number) {
    const g=group(parent,x,y,z);
    g.rotation.z=tilt;
    const top=rows*.76;
    k.box(g,wood,0,top*.5,-.34,2.64,top,.17);
    for(const sign of [-1,1]) {
      k.box(g,wood,1.273*sign,top*.5,0,.157,top+.11,.84);
      k.box(g,wood,1.273*sign,top*.5,.423,.108,top+.097,.059);
      k.piece(g,k.plank,gold,1.273*sign,top*.5,.456,.026,top-.21,.013);
      for(const py of [.135,top-.128]) k.box(g,gold,1.273*sign,py,.413,.185,.113,.118);
    }
    k.box(g,wood,0,top+.112,0,2.81,.153,.968);
    k.box(g,gold,0,top+.062,.489,2.77,.036,.023);
    for(let j=0;j<=rows;j++) {
      const py=j*.76+.059;
      k.box(g,wood,0,py,0,2.65,.118,.815);
      k.piece(g,k.plank,0xc59555,0,py+.017,.409,2.39,.021,.017,0,0,k.brass);
      if(j===rows) break;
      if(parent===old || (parent===interim && (j===2 || (x>0 && j===1)))) {
        damagedRow(g,x>0,j,py+.059);
        continue;
      }
      const key=(x>0?13:6)+j*31;
      const count=9+key%3;
      let left=-1.166;
      for(let i=0;i<count;i++) {
        const variety=Math.sin((key+i)*39.14);
        const w=(1.166-left)/(count-i);
        const width=i===count-1?w:w*(1+.21*variety);
        const h=.444+.155*Math.abs(Math.cos(i*1.82+key));
        const mid=left+width*.5, bottom=py+.063, depth=.409+.038*Math.sin(key+3*i);
        const id=(i*5+key+Math.floor(i/3))%8;
        const thick=width-.012;
        k.piece(g,k.plank,0xffffff,mid,bottom+h*.49,.061,thick*.89,h-.033,depth,0,0,pageBlock);
        for(const s of [-1,1]) k.piece(g,k.plank,leather[id],mid+s*thick*.45,bottom+h/2,.06,
          thick*.1,h,depth+.027,0,0,hide);
        k.piece(g,spines[id],0xffffff,mid,bottom+h/2,.074+depth/2,thick,h,thick,0,0,covers);
        left+=width;
      }
    }
  }
  function volume(parent:Parent,x:number,y:number,z:number,width:number,depth:number,height:number,id:number,yaw:number) {
    const g=group(parent,x,y,z,yaw);
    k.piece(g,k.cube,0xffffff,0,0,0,width*.973,height*.73,depth*.962,0,0,pageBlock);
    for(const sign of [-1,1]) {
      k.piece(g,k.cube,leather[id],0,sign*height*.437,0,width,height*.154,depth,0,0,hide);
      k.box(g,gold,sign*(width*.5-.063),height*.52,0,.016,.011,depth-.081);
      k.box(g,gold,0,height*.52,sign*(depth*.5-.05),width-.112,.011,.016);
    }
    k.piece(g,spines[id],0xffffff,0,0,depth*.5,height,width,height,0,Math.PI/2,covers);
    k.piece(g,k.trim,gold,0,height*.524,0,.161,.161,.155,0,0,k.brass,Math.PI/2);
    for(let i=0;i<3;i++) k.piece(g,k.gem,gold,0,height*.558,0,.046,.009,.134,i*Math.PI/3);
  }
  for(const s of [-1,1]){
    k.column(old,s*2.8,.03,-1.24,.385,2.75);
    shelves(interim,s*1.36,.045,-.38,0,3);
    k.box(interim,wood,s*1.36,2.59,-.41,2.78,.17,.95);
    for(let i=0;i<3;i++) volume(interim,s*1.68,.12+i*.174,1.67,.77,.48,.165,i+1,i*.16);
    shelves(house,s*1.36,.045,-.38,0,5);
    k.box(house,wood,s*1.36,4.06,-.41,2.78,.18,.95);
    k.box(house,gold,s*1.36,4.01,.075,2.74,.044,.035);
    const stack=group(house,s*1.711,.026,1.79,s*.28);
    k.contact(house,s*1.711,.015,1.79,.95,.79);
    for(let i=0;i<(s<0?4:2);i++) volume(stack,.033*i,.12+.239*i,0,1.02-.045*i,.755,.232,(i*3+2+s)%8,.14*Math.sin(4*i));
  }
  // 떨어진 책은 복원과 함께 치워지고 양쪽에 정돈된 책 더미가 나타난다.
  for(const [x,z,w,id,yaw] of [
    [-1.91,1.24,.78,3,-.57],[-1.33,2.03,.67,0,.39],[-2.13,2.41,.55,5,-.25],
    [-.47,.86,.57,2,.63],[.63,.34,.65,6,-.39],[1.68,1.52,.82,7,.75],
    [2.08,2.27,.57,1,-.23],
  ]) {
    k.contact(old,x,.025,z,w*.68,w*.5);
    volume(old,x,.036+w*.118,z,w,w*.73,w*.22,id,yaw);
  }
  k.arch(old,0,2.78,-1.24,2.8,.76);
  k.portico(house);
  shelves(old,.93,.252,-.61,-.169,4);
  shelves(old,-1.636,.131,.072,.079,3);
  for(const dx of [-.29,.29]) {
    k.box(house,wood,dx-1.02,1.84,.367,.092,3.77,.106,0,-.16);
    k.box(house,gold,dx-.73,3.665,.367,.115,.143,.12);
  }
  for(let i=0;i<10;i++) k.box(house,wood,-1.3+.057*i,.16+i*.355,.367,.59,.061,.125,0,-.16);
  k.disc(base,stone,0,.13,2.14,.63,.23);
  k.contact(base,0,.015,2.14,1.06);
  k.disc(base,wood,0,.64,2.14,.34,.98);
  for(const y of [.28,.36,1.04]) k.disc(base,gold,0,y,2.14,.46,.059);
  k.box(base,wood,0,1.16,2.14,1.67,.17,.965);
  k.box(base,gold,0,1.243,2.14,1.68,.034,.98);
  volume(old,0,1.413,2.14,1.36,.934,.299,0,.21);
  volume(interim,0,1.395,2.14,1.34,.95,.267,4,0);
  manuscript(k,house,folio);
}
