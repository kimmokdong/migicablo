// 스킨은 전투 능력과 무관하다. 한 번 구매한 부위는 다른 세트와 자유롭게 조합한다.
export const parts = ['Hood','Robe','Cape','Staff'] as const;
export type Part = typeof parts[number];
export const partName: Record<Part,string> = { Hood:'머리', Robe:'로브', Cape:'등 장식', Staff:'지팡이' };
export const styles = ['blue','grove','ember','frost','raven','eclipse'] as const;
export type Style = typeof styles[number];
export const costumes = {
  tabby:{name:'치즈 고양이',cost:90,detail:'젤리 발바닥과 방울 · 살랑이는 줄무늬 꼬리',color:'#ffb44f',icon:'ฅ'},
  berry:{name:'딸기 토끼',cost:120,detail:'접힌 귀와 딸기 브로치 · 솜방울 꼬리',color:'#fc98b2',icon:'♡'},
  melon:{name:'통통 수박',cost:150,detail:'꼬불꼬불 덩굴과 수박씨 · 반달 수박 가방',color:'#79d34b',icon:'◒'},
} as const;
export type Costume=keyof typeof costumes;
export const costumeIds=Object.keys(costumes) as Costume[];
export type Outfit = Record<Part,Style> & {costume?:Costume};
export const suitKey=(id:Costume)=>'suit_'+id;
export const hasSuit=(w:Wardrobe,id:Costume)=>w.owned.includes(suitKey(id));
export function changePart(outfit:Outfit,p:Part,id:Style):Outfit{
  const result={...outfit,[p]:id};
  if(p!=='Staff')delete result.costume;
  return result;
}
export interface Wardrobe { owned:string[]; equipped:Outfit }

export const sets = {
  blue: { name:'청람의 순례자', cost:0, cloth:0x244da0, lining:0x141933, metal:0xffce75, gem:0x8adaff,
    Hood:'순례자의 후드', Robe:'청람의 예복', Cape:'별무늬 망토', Staff:'별의 지팡이' },
  grove: { name:'비취의 숲', cost:15, cloth:0x16765c, lining:0x103638, metal:0xd9b370, gem:0x9cffad,
    Hood:'새잎 고깔모자', Robe:'월계수 로브', Cape:'숲지기의 깃', Staff:'싹을 틔운 가지' },
  ember: { name:'홍련의 용', cost:40, cloth:0xa11a29, lining:0x281525, metal:0xf79246, gem:0xff5820,
    Hood:'흑룡의 뿔', Robe:'용비늘 갑주', Cape:'홍련의 비막', Staff:'용의 송곳니' },
  frost: { name:'서리의 여왕', cost:85, cloth:0x8cc9ee, lining:0x243f79, metal:0xd0ecff, gem:0x32ebff,
    Hood:'빙정의 왕관', Robe:'겨울 궁정복', Cape:'부유하는 빙익', Staff:'영하의 수정탑' },
  raven: { name:'그믐의 까마귀', cost:115, cloth:0x241733, lining:0x0b0a1a, metal:0x837eac, gem:0xe63992,
    Hood:'밤의 가면', Robe:'검은 서약', Cape:'그림자 깃날개', Staff:'그믐달 지팡이' },
  eclipse: { name:'일식의 천사', cost:160, cloth:0x442580, lining:0x160f37, metal:0xffc35e, gem:0xffdf92,
    Hood:'일식의 광륜', Robe:'황도십이궁 예복', Cape:'여섯 날개', Staff:'천체의 궤도' },
} as const;

export function fullSet(id:Style):Outfit { return {Hood:id,Robe:id,Cape:id,Staff:id}; }
export const itemKey = (part:Part,style:Style)=>part+'_'+style;
export const owns = (w:Wardrobe,part:Part,style:Style)=>style==='blue'||w.owned.includes(itemKey(part,style));

export function wardrobeState(raw?:Partial<Wardrobe>):Wardrobe {
  const w:Wardrobe={owned:[],equipped:fullSet('blue')};
  for(const part of parts) for(const style of styles){
    const key=itemKey(part,style);
    if(style!=='blue' && Array.isArray(raw?.owned) && raw.owned.includes(key)){
      w.owned.push(key);
      if(raw?.equipped?.[part]===style) w.equipped[part]=style;
    }
  }
  // 이전 박쥐 인형옷을 보유한 경우 해금과 착용 상태를 수박옷으로 승계한다.
  const owned=Array.isArray(raw?.owned)?raw.owned:[];
  const equipped:string|undefined=raw?.equipped?.costume;
  for(const id of costumeIds){
    const legacy=id==='melon'&&owned.includes('suit_bat');
    if(!legacy&&!owned.includes(suitKey(id)))continue;
    w.owned.push(suitKey(id));
    if(equipped===id||(legacy&&equipped==='bat'))w.equipped.costume=id;
  }
  return w;
}

export function price(w:Wardrobe,outfit:Outfit) {
  const id=outfit.costume;
  if(id)return (hasSuit(w,id)?0:costumes[id].cost)+(owns(w,'Staff',outfit.Staff)?0:sets[outfit.Staff].cost);
  return parts.reduce((sum,p)=>sum+(owns(w,p,outfit[p])?0:sets[outfit[p]].cost),0);
}

export function wear(meta:{shards:number;wardrobe:Wardrobe},outfit:Outfit):boolean {
  if(!parts.every(p=>styles.includes(outfit[p]))) return false;
  const id=outfit.costume;
  if(id!==undefined&&!costumeIds.includes(id))return false;
  const w=wardrobeState(meta.wardrobe);
  const cost=price(w,outfit);
  if(!Number.isFinite(meta.shards)||meta.shards<cost) return false;
  // 인형옷 아래의 세 부위는 구매하지 않고, 마지막으로 실제 착용했던 조합을 보존한다.
  if(id){
    if(!hasSuit(w,id))w.owned.push(suitKey(id));
    w.equipped.costume=id;
  }else delete w.equipped.costume;
  for(const p of parts){
    if(id&&p!=='Staff')continue;
    if(!owns(w,p,outfit[p]))w.owned.push(itemKey(p,outfit[p]));
    w.equipped[p]=outfit[p];
  }
  meta.shards-=cost;
  meta.wardrobe=w;
  return true;
}
