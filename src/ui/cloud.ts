import { createClient } from '@supabase/supabase-js';
import { saveStore, SAVE_VERSION, type Progress } from './saveStore';
import type { EndInfo } from './screens/types';
import type { Outfit } from '../data/skins';
import { bestCandidates, RANK_BOARDS, RANK_RULES, type RankBoard } from '../data/ranking';

// 브라우저 공개용 키만 사용한다. 다른 배포 환경에서는 두 값을 함께 바꾼다.
const url = import.meta.env?.VITE_SUPABASE_URL || 'https://byakdxflhsgbcjgialkx.supabase.co';
const key = import.meta.env?.VITE_SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_g5x-LJM-ca9OWWJR_7r51g_UCb-87rr';
const authKey = 'magica-auth-' + new URL(url).hostname;
const redirectKey = authKey + ':return';
const pendingKey = authKey + ':pending:';
const makeClient = () => createClient(url, key, {
  auth: { flowType: 'pkce', storageKey: authKey, detectSessionInUrl: false },
  global: { fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(12000) }) },
});
let client: ReturnType<typeof makeClient> | undefined;

export interface Standing {
  id: string; rank: number; nickname: string; elapsed: number; kills: number; mine: boolean; seed: string;
  seals: number; score: number | null;
}
export interface Board {
  rows: Standing[]; total: number; estimate: number | null; current:number; kind:RankBoard;
  legacy:boolean; legacyOnly?:boolean; needsUpdate?:boolean;
}
export interface Build {
  character: string; outfit: Outfit; level: number; seals: number; damage: number;
  spells: { id: string; level: number; damage: number }[];
  passives: { id: string; level: number }[]; relics: string[];
  milestones: number[]; reactions: number;
}
export interface Ticket { started: number; nonce: string; signature: string; rules:number; }
interface Entry extends Ticket { difficulty: number; seed: string; elapsed: number; kills: number; build: Build; }
interface Profile { nickname: string; revision: number; progress: Progress | null; updated: string; }

export function snapshot(end: EndInfo): Build {
  const { stats, player } = end;
  return {
    character: end.characterId, outfit: { ...saveStore.meta.wardrobe.equipped }, level: stats.level,
    seals: stats.sealsActivated, damage: Math.round(Object.values(stats.damageBySpell).reduce((a,b) => a+b, 0)),
    spells: player.spells.map(({id,level}) => ({id,level,damage:Math.round(stats.damageBySpell[id] ?? 0)})),
    passives: player.passives.map(({id,level}) => ({id,level})), relics: player.relics.map(r => r.id),
    milestones: stats.timeline.filter(e => e.type === 'seal').map(e => Math.round(e.time)),
    reactions: Object.values(stats.reactionCounts).reduce((a,b) => a+b, 0),
  };
}

export function syncDecision(local: {dirty:boolean;revision:number}, remote: Profile) {
  if (!remote.progress) return 'upload';
  if (remote.progress.version > SAVE_VERSION) return 'upgrade';
  if (remote.revision === local.revision) return local.dirty ? 'upload' : 'none';
  return local.dirty ? 'conflict' : 'download';
}

const listeners = new Set<() => void>();
const notify = () => listeners.forEach(fn => fn());
export function watchCloud(fn: () => void) { listeners.add(fn); return () => listeners.delete(fn); }
export const cloud = {
  enabled: false, admin:false, uid: '', nickname: '', message: '', conflict: null as Profile | null,
  ready: false, busy: false, openAfterLogin: false, changedSession: false,
  pending: [] as Entry[], lastRun: '' as string,
};
const cache = new Map<string,{expires:number;board:Board}>();
let playing = false;
let timer = 0;
let ticket: Promise<Ticket | null> | undefined;
let issued: Ticket | null = null;
let blocked = false;

// RPC 전송 직전에 계정을 확인해 다른 탭에서 바뀐 로그인으로 저장하지 않는다.
async function rpc<T>(op: string, args: object = {}, personal = false): Promise<T> {
  const headers: Record<string,string> = { apikey: key, 'Content-Type':'application/json' };
  if (cloud.uid && client) {
    const { data: { session } } = await client.auth.getSession();
    if (session?.user.id !== cloud.uid || cloud.changedSession) throw Error('session');
    headers.Authorization = 'Bearer ' + session.access_token;
  } else if (personal) throw Error('session');
  const response = await fetch(url + '/rest/v1/rpc/magica_' + (personal ? 'account' : 'read'), {
    method: 'POST', headers, body: JSON.stringify({op,args}), signal: AbortSignal.timeout(8000),
  });
  const data = await response.json();
  if (!response.ok) throw Error(data.code === '23505' ? 'duplicate' : data.message);
  return data as T;
}

export async function manage<T>(op:string,args:object):Promise<T> {
  const value = await rpc<T>(op,args,true);
  if (op !== 'dashboard') cache.clear();
  return value;
}
export async function board(difficulty:number, kind:RankBoard, season=0, refresh=false):Promise<Board> {
  const key = [difficulty,kind,season].join('/');
  const saved = cache.get(key);
  if (!refresh && saved && saved.expires > Date.now()) return saved.board;
  const result = await rpc<Board>('board', { difficulty, kind, season });
  // 먼저 설치된 클라이언트가 이전 서버의 시간순 목록을 점수순으로 표시하지 않게 한다.
  if (!result.kind) return {...result,kind:'legacy',legacy:true,current:1,legacyOnly:true,needsUpdate:true};
  cache.set(key, { board:result, expires:Date.now()+300000 });
  return result;
}
export const getBuild = (id: string) => rpc<Build | null>('build', {id});
export const estimate = (difficulty:number,elapsed:number,kills:number,seals:number) =>
  rpc<Board>('board', {difficulty,kind:'score',elapsed,kills,seals});

function pending(owner: string): Entry[] {
  try {
    const entries: Entry[] = JSON.parse(sessionStorage.getItem(pendingKey + owner) || '[]');
    return entries.filter(e => e.rules === RANK_RULES && Date.now() < e.started + 86400000);
  } catch { return []; }
}
function remember() {
  try { sessionStorage.setItem(pendingKey + cloud.uid, JSON.stringify(cloud.pending)); } catch { /* 현재 탭 메모리 유지 */ }
  notify();
}
function queue(entry: Entry) {
  cloud.pending = bestCandidates([...cloud.pending.filter(e => e.started + 86400000 > Date.now()), entry]);
  remember();
}

export async function login() {
  if (!client || !cloud.enabled) return;
  try {
    const settings = await fetch(url + '/auth/v1/settings', { headers:{apikey:key},signal:AbortSignal.timeout(6000) });
    if (!settings.ok || !(await settings.json()).external.google) {
      cloud.message = 'Google 로그인을 준비 중입니다. 게스트로 계속 플레이할 수 있습니다.'; notify(); return;
    }
    sessionStorage.setItem(redirectKey, '1');
    const { error } = await client.auth.signInWithOAuth({provider:'google',options:{
      redirectTo:location.origin + location.pathname, queryParams:{prompt:'select_account'},
    }});
    if (error) throw error;
  } catch { cloud.message = 'Google에 연결하지 못했습니다. 연결과 브라우저 저장 권한을 확인하세요.'; notify(); }
}

export async function logout() {
  if (!client || cloud.busy) return;
  try {
    const {error} = await client.auth.signOut({scope:'local'});
    if (error) throw error;
    sessionStorage.removeItem(pendingKey + cloud.uid);
    location.replace(location.pathname);
  } catch { cloud.message = '로그아웃에 실패했습니다. 연결을 확인하세요.'; notify(); }
}

function schedule() {
  clearTimeout(timer);
  if (!playing && cloud.ready && !cloud.busy && !cloud.conflict && saveStore.dirty)
    timer = window.setTimeout(() => void sync(), 1200);
}

async function loadProfile() {
  const remote = await rpc<Profile|null>('load',{},true);
  cloud.ready = false;
  if (!remote) { cloud.message = '공개할 닉네임을 정하면 이 기기의 진행 상황을 백업합니다.'; return; }
  cloud.nickname = remote.nickname;
  const action = syncDecision(saveStore,remote);
  if (action === 'upgrade') { cloud.message = '더 최신 버전의 저장입니다. 게임을 업데이트해 주세요.'; return; }
  if (action === 'conflict' || (playing && action === 'download')) {
    cloud.conflict = remote;
    cloud.message = '다른 기기와 진행 상황이 다릅니다. 사용할 기록을 선택하세요.';
    return;
  }
  if (action === 'download') saveStore.restoreRemote(remote.progress!, remote.revision);
  if (action === 'upload') saveStore.setRevision(remote.revision,true);
  cloud.ready = true;
}

export async function sync(register?: string, checkRemote = false) {
  if (!cloud.uid || cloud.busy || cloud.conflict || cloud.changedSession || playing) return;
  cloud.busy = true; notify();
  let completed = false;
  try {
    if (register) await rpc('register',{nickname:register},true);
    if (!cloud.ready || checkRemote) await loadProfile();
    if (!cloud.ready || playing) return;
    if (saveStore.dirty) {
      const progress = structuredClone(saveStore.progress);
      const result = await rpc<{revision:number}>('save',{progress,revision:saveStore.revision},true);
      saveStore.setRevision(result.revision, JSON.stringify(progress) !== JSON.stringify(saveStore.progress));
    }
    cloud.message = '클라우드 저장 완료';
    for (const entry of [...cloud.pending]) {
      try {
        const result = await rpc<{boards:RankBoard[]}>('submit',entry,true);
        cloud.lastRun = result.boards?.length ? result.boards.map(k=>RANK_BOARDS[k]).join(' · ')+' 기록 갱신' : '기존 최고 기록 유지';
        cache.clear();
      } catch (e) {
        if (!(e instanceof Error) || !['invalid_run','duplicate','rank_restricted'].includes(e.message)) throw e;
        cloud.lastRun = e.message==='rank_restricted' ? '랭킹 등록이 제한된 계정입니다.' : '기간이 지났거나 확인할 수 없는 기록입니다.';
      }
      cloud.pending = cloud.pending.filter(p => p !== entry);
      remember();
    }
    completed = true;
  } catch (e) {
    const reason = e instanceof Error ? e.message : '';
    if (reason === 'revision_conflict') {
      cloud.ready = false;
      try { await loadProfile(); } catch { cloud.message = '저장 충돌을 확인하려면 다시 연결하세요.'; }
    } else if (reason === 'duplicate') cloud.message = '이미 사용 중인 닉네임입니다.';
    else cloud.message = '동기화 대기 중 · 이 기기에 저장했습니다. 다시 시도해 주세요.';
  } finally {
    cloud.busy = false; notify();
    if (completed) schedule();
  }
}

export async function resolveSave(useRemote: boolean) {
  const remote = cloud.conflict;
  if (!remote?.progress || cloud.busy) return;
  if (useRemote) saveStore.restoreRemote(remote.progress, remote.revision);
  else saveStore.setRevision(remote.revision,true);
  cloud.conflict = null;
  cloud.ready = true;
  await sync();
}

export async function connectCloud() {
  cloud.enabled = true;
  try {
    client = makeClient();
    const query = new URLSearchParams(location.search);
    const code = query.get('code');
    const callback = !!sessionStorage.getItem(redirectKey) && (code || query.has('error') || location.hash.includes('error='));
    if (callback) {
      cloud.openAfterLogin = true;
      sessionStorage.removeItem(redirectKey);
      history.replaceState(null,'',location.pathname);
      if (!code || (await client.auth.exchangeCodeForSession(code)).error) throw Error('login');
    }
    const session = (await client.auth.getSession()).data.session;
    cloud.uid = session?.user.id ?? '';
    cloud.pending = pending(cloud.uid);
    if (cloud.uid) {
      saveStore.useAccount(cloud.uid);
      void rpc<boolean>('is_admin',{},true).then(value=>{
        cloud.admin = value && !cloud.changedSession;
        notify();
      }).catch(()=>{ cloud.admin=false; });
      if (callback) {
        for (const entry of pending('')) queue(entry);
        sessionStorage.removeItem(pendingKey);
      }
      await sync();
      if (!cloud.ready) cloud.openAfterLogin = true;
      saveStore.onChange(schedule);
      window.addEventListener('online', () => void sync(undefined,true));
    }
    client.auth.onAuthStateChange((_event,next) => {
      if ((next?.user.id ?? '') !== cloud.uid) {
        cloud.changedSession = true;
        cloud.admin = false;
        cloud.message = '계정이 변경되었습니다. 새로고침해 주세요.'; notify();
      }
    });
  } catch { cloud.message = '로그인 연결을 완료하지 못했습니다. 다시 시도해 주세요.'; }
}

export function beginRun(seed:string, difficulty:number, ranked=true) {
  cloud.lastRun = '';
  blocked = !ranked;
  playing = true;
  issued = null;
  const started = cloud.enabled && !blocked ? rpc<Ticket>('start',{seed,difficulty,rules:RANK_RULES}).then(t => {
    // 이전 모험의 응답이 늦게 도착해도 지금 모험의 저장을 덮어쓰지 않는다.
    if (ticket === started) issued = t;
    return t;
  }, () => null) : undefined;
  ticket = started;
}
/** 이어하기에 함께 저장하는 랭킹 시작 증명. 이어서 한 모험도 처음 시작한 시각으로 등록한다. */
export const runTicket = () => ({ value: issued, ranked: !blocked });
export function continueRun(saved: ReturnType<typeof runTicket>) {
  cloud.lastRun = '';
  blocked = !saved.ranked;
  playing = true;
  issued = saved.value;
  ticket = blocked ? undefined : Promise.resolve(issued);
}
export function blockTestRun() { blocked = true; ticket = undefined; }
export function leaveRun() { playing = false; ticket = undefined; schedule(); }
export async function finishRun(end: EndInfo) {
  playing = false;
  const started = ticket;
  ticket = undefined;
  if (!cloud.enabled) return;
  if (end.victory) {
    const signed = await started;
    if (signed?.rules === RANK_RULES && !blocked && end.stats.timeline.some(e => e.type === 'bossDefeated')) {
      queue({ ...signed, difficulty:end.difficulty, seed:end.seed, elapsed:Math.round(end.stats.time*1000),
        kills:end.stats.kills, build:snapshot(end) });
      cloud.lastRun = cloud.uid ? '랭킹 등록 대기 중' : 'Google로 로그인하면 이 탭의 최고 기록을 등록합니다.';
    } else if (signed && signed.rules !== RANK_RULES) cloud.lastRun = '랭킹 업데이트 대기 중 · 개인 기록만 저장했습니다.';
    else if (end.world.calamity.type === 'echoCore') cloud.lastRun = '최종장 · 개인 기록만 저장했습니다.';
    else cloud.lastRun = '오프라인 또는 테스트 플레이 · 개인 기록만 저장했습니다.';
  }
  await sync();
  notify();
}
