// 진행 중인 전투를 문자열로 저장하고 되살린다. 끈 순간의 체력, 적, 투사체, 난수까지 그대로 이어진다.
// 시드로 다시 만들 수 있는 것(세계, 길찾기, 공간 격자)과 게임 데이터는 내용 대신 위치만 적는다. 그래서 저장본은
// 같은 버전의 게임에서만 열 수 있다(__SIM_VERSION__, src/ui/runSave.ts).
import type { SimCtx } from './ctx';
import type { FlowField } from './flowfield';
import { restoreFlow } from './flowfield';
import { rebuildGrid } from './spatial';
import { EventQueue } from './events';
import { FxPool } from './fx';
import { Rng } from '../core/rng';
import * as spells from '../data/spells';
import * as passives from '../data/passives';
import * as relics from '../data/relics';
import * as enemies from '../data/enemies';
import * as elements from '../data/elements';
import * as reactions from '../data/reactions';
import * as calamities from '../data/calamities';
import * as worldLaws from '../data/worldLaws';
import * as environment from '../data/environment';
import * as sealPacks from '../data/sealPacks';
import * as director from '../data/director';
import * as balance from '../data/balance';
import * as characters from '../data/characters';

const DATA = { spells, passives, relics, enemies, elements, reactions, calamities, worldLaws, environment, sealPacks, director, balance, characters };
const CLASSES = { Rng, FxPool, EventQueue } as unknown as Record<string, { prototype: object }>;
const ARRAYS = { Float32Array, Float64Array, Int8Array, Int16Array, Int32Array, Uint8Array, Uint16Array, Uint32Array };
type AnyArray = InstanceType<(typeof ARRAYS)[keyof typeof ARRAYS]>;

/** 그대로 저장하는 상태. 적과 줍는 물건은 살아 있는 칸만, 길찾기는 마지막 계산 위치만 따로 저장한다. */
const FIELDS = ['rng', 'tick', 'time', 'events', 'fx', 'player', 'spells', 'mods', 'director', 'pois', 'boss', 'env', 'offers',
  'progress', 'cast', 'stats'] as const;
const FLOW = ['ox', 'oz', 'srcX', 'srcZ', 'stepsSince', 'valid'] as const;
const PICKUP_SCRATCH = new Set(['mergeHead', 'mergeStamp', 'stamp']);

type Refs = { path: Map<object, string>; at: Map<string, object> };
function collect(refs: Refs, value: unknown, path: string): void {
  if (!value || typeof value !== 'object' || refs.path.has(value)) return;
  refs.path.set(value, path); refs.at.set(path, value);
  if (ArrayBuffer.isView(value) || value instanceof Map || value instanceof Set) return;
  for (const key of Object.keys(value)) collect(refs, (value as Record<string, unknown>)[key], path + '/' + key);
}
let dataRefs: Refs | undefined;
function refsOf(ctx: SimCtx): Refs {
  if (!dataRefs) {
    dataRefs = { path: new Map(), at: new Map() };
    for (const [name, module] of Object.entries(DATA)) for (const [key, value] of Object.entries(module)) collect(dataRefs, value, name + '/' + key);
  }
  const refs = { path: new Map(dataRefs.path), at: new Map(dataRefs.at) };
  collect(refs, ctx.world, 'world');
  return refs;
}

const toText = (a: AnyArray): string => {
  const bytes = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  let end = bytes.length; while (end > 0 && !bytes[end - 1]) end--;       // 뒤쪽의 0은 길이만으로 되살린다
  let s = ''; for (let i = 0; i < end; i += 8192) s += String.fromCharCode(...bytes.subarray(i, Math.min(end, i + 8192)));
  return btoa(s);
};
const fromText = (type: keyof typeof ARRAYS, length: number, text: string): AnyArray => {
  const out = new ARRAYS[type](length), s = atob(text), bytes = new Uint8Array(out.buffer);
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  return out;
};

// 객체는 번호로 적어 여러 곳에서 같은 객체를 가리키는 관계(공유 참조와 순환)를 유지한다.
function encode(root: unknown, refs: Refs): unknown[] {
  const nodes: unknown[] = [], seen = new Map<object, number>();
  const put = (v: unknown): unknown => {
    if (v === undefined) return { u: 1 };
    if (typeof v === 'number') return Number.isFinite(v) && !Object.is(v, -0) ? v : { n: Object.is(v, -0) ? '-0' : String(v) };
    if (typeof v === 'function') throw Error('저장할 수 없는 함수가 전투 상태에 있다');
    if (!v || typeof v !== 'object') return v;
    const path = refs.path.get(v); if (path !== undefined) return { x: path };
    const known = seen.get(v); if (known !== undefined) return { r: known };
    const id = nodes.length; seen.set(v, id); nodes.push(null);
    // 배포용 빌드는 클래스 이름을 줄이므로 이름이 아니라 형식으로 찾는다.
    const proto = Object.getPrototypeOf(v);
    const kind = proto === Object.prototype ? 'o' : Object.keys(CLASSES).find((k) => CLASSES[k].prototype === proto);
    if (ArrayBuffer.isView(v)) nodes[id] = ['t', v.constructor.name, (v as AnyArray).length, toText(v as AnyArray)];
    else if (Array.isArray(v)) nodes[id] = ['a', v.map(put)];
    else if (v instanceof Map) nodes[id] = ['m', [...v].map(([k, x]) => [put(k), put(x)])];
    else if (v instanceof Set) nodes[id] = ['s', [...v].map(put)];
    else if (kind) {
      nodes[id] = [kind, Object.entries(v).map(([k, x]) => [k, v instanceof FxPool && k === 'free' ? put([]) : put(x)])];
    } else throw Error('저장 방법을 모르는 형식: ' + v.constructor?.name);
    return { r: id };
  };
  put(root);
  return nodes;
}
function decode(nodes: any[], refs: Refs): any {
  const made: any[] = [];
  const get = (v: any): any => {
    if (!v || typeof v !== 'object') return v;
    if ('u' in v) return undefined;
    if ('n' in v) return Number(v.n);
    if ('x' in v) { const o = refs.at.get(v.x); if (!o) throw Error('저장본이 가리키는 데이터가 없다: ' + v.x); return o; }
    return build(v.r);
  };
  const build = (id: number): any => {
    if (made[id]) return made[id];
    const [kind, body, length, text] = nodes[id];
    if (kind === 't') return (made[id] = fromText(body, length, text));
    if (kind === 'a') { const out: any[] = (made[id] = []); for (const x of body) out.push(get(x)); return out; }
    if (kind === 'm') { const out = (made[id] = new Map()); for (const [k, x] of body) out.set(get(k), get(x)); return out; }
    if (kind === 's') { const out = (made[id] = new Set()); for (const x of body) out.add(get(x)); return out; }
    const out = (made[id] = kind === 'o' ? {} : Object.create(CLASSES[kind].prototype));
    for (const [k, x] of body) out[k] = get(x);
    return out;
  };
  return build(0);
}

/** 용량만큼 미리 잡아 둔 저장소에서 살아 있는 칸만 떼어 낸다. 배열을 다시 묶은 목록(enemies.rIcd)은 새 전투의 것을 그대로 쓴다. */
function packStore(store: object & { count: number; capacity: number }, skip?: ReadonlySet<string>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(store)) {
    if (skip?.has(k) || (typeof v === 'object' && !ArrayBuffer.isView(v))) continue;
    out[k] = ArrayBuffer.isView(v) ? (v as unknown as AnyArray).slice(0, (v as unknown as AnyArray).length / store.capacity * store.count) : v;
  }
  return out;
}
function unpackStore(store: object, saved: Record<string, unknown>): void {
  const target = store as Record<string, unknown>;
  for (const [k, v] of Object.entries(saved)) if (ArrayBuffer.isView(v)) (target[k] as AnyArray).set(v as never); else target[k] = v;
}

export function saveCtx(ctx: SimCtx, extra: unknown): string {
  const state = Object.fromEntries(FIELDS.map((k) => [k, ctx[k]]));
  const flow = Object.fromEntries(FLOW.map((k) => [k, ctx.flow[k]]));
  return JSON.stringify(encode({ state, flow, enemies: packStore(ctx.enemies), pickups: packStore(ctx.pickups, PICKUP_SCRATCH), extra }, refsOf(ctx)));
}

/** 같은 설정과 세계로 새로 만든 전투에 저장본을 덮어쓴다. saveCtx에 넘긴 extra를 돌려준다. */
export function restoreCtx(ctx: SimCtx, text: string): any {
  const saved = decode(JSON.parse(text), refsOf(ctx));
  Object.assign(ctx, saved.state);
  unpackStore(ctx.enemies, saved.enemies);
  unpackStore(ctx.pickups, saved.pickups);
  restoreFlow(ctx, saved.flow as Pick<FlowField, typeof FLOW[number]>);
  rebuildGrid(ctx);
  return saved.extra;
}
