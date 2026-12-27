import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { SaveStore } from '../src/ui/saveStore';
import { beginRun, board, cloud, continueRun, finishRun, leaveRun, runTicket, syncDecision } from '../src/ui/cloud';
import { bestCandidates, rankPoints } from '../src/data/ranking';

test('필수 봉인과 분당 처치 상한, 종합·최단·완전 정화 제출 대기열', () => {
  assert.deepEqual(rankPoints(1,720000,1320,3),{time:3600,bonus:0,combat:220,score:6620});
  assert.equal(rankPoints(1,720000,9999,4)?.combat,300);
  assert.equal(rankPoints(1,720000,9999,4)?.bonus,225);
  assert.equal(rankPoints(0,720000,9999,5)?.bonus,500);
  assert.equal(rankPoints(2,720000,9999,3),null);
  assert.equal(rankPoints(2,720000,9999,4)?.bonus,0);
  assert.equal(rankPoints(2,720000,9999,5)?.bonus,275);
  const fast={difficulty:0,elapsed:720000,kills:1320,build:{seals:3}};
  const high={...fast,elapsed:749000,build:{seals:4}};
  const full={...fast,elapsed:840000,build:{seals:5}};
  assert.deepEqual(bestCandidates([fast,full,high,{...fast,elapsed:770000}]),[fast,full,high]);
  const all={...full,elapsed:700000};
  assert.deepEqual(bestCandidates([fast,full,high,all]),[all]);
});

test('점수제 클라이언트는 부문별로 조회하고 이어한 모험도 최초 서명으로 등록 대기한다', async () => {
  const fetchBefore = globalThis.fetch;
  const ticket = { rules:1, started:Date.now(), nonce:'nonce', signature:'test' };
  const requests: unknown[] = [];
  globalThis.fetch = async (_url, init) => {
    const req = JSON.parse(String(init?.body));
    requests.push(req);
    return Response.json(req.op === 'start' ? ticket : { kind:req.args.kind, total:0, rows:[] });
  };
  cloud.enabled = true;
  try {
    for (const kind of ['score','time','full'] as const) {
      assert.equal((await board(2,kind)).kind,kind);
      assert.deepEqual(requests.at(-1),{op:'board',args:{difficulty:2,kind,season:0}});
    }
    beginRun('test-1',2);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(requests.at(-1),{op:'start',args:{seed:'test-1',difficulty:2,rules:1}});
    const saved = structuredClone(runTicket());
    assert.deepEqual(saved.value,ticket);
    leaveRun();
    continueRun(saved);
    const end = {victory:true,seed:'test-1',difficulty:2,characterId:'emberPilgrim',
      stats:{time:720,kills:1234,level:20,sealsActivated:4,damageBySpell:{},reactionCounts:{},
        timeline:[...[90,180,300,500].map(time=>({type:'seal',time})),{type:'bossDefeated'}]},
      player:{spells:[],passives:[],relics:[]},world:{calamity:{type:'shatteredGuardian'}}};
    await finishRun(end as Parameters<typeof finishRun>[0]);
    assert.equal(cloud.pending.length,1);
    assert.equal(cloud.pending[0].rules,1);
    assert.equal(cloud.pending[0].signature,ticket.signature);
    assert.deepEqual(cloud.pending[0].build.milestones,[90,180,300,500]);
    continueRun({ranked:true,value:null});
    await finishRun(end as Parameters<typeof finishRun>[0]);
    assert.match(cloud.lastRun,/개인 기록만/);
    assert.equal(requests.length,4);
  } finally {
    leaveRun();
    cloud.enabled = false;
    cloud.pending = [];
    cloud.lastRun = '';
    globalThis.fetch = fetchBefore;
  }
});

test('게스트 원본 보존, 기기별 설정, 두 기기 복원과 충돌', () => {
  const data = new Map<string,string>();
  const previous = Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
    getItem: (key:string) => data.get(key), setItem: (key:string,v:string) => data.set(key,v),
  }});
  try {
    const first = new SaveStore();
    first.updateMeta(m=>{m.runs=4;m.wins=2;});
    first.useAccount('player');
    first.updateMeta(m=>m.shards=52);
    const remote = {nickname:'게임',revision:1,progress:structuredClone(first.progress),updated:''};
    first.setRevision(1,false);
    assert.equal(new SaveStore().meta.shards,0);
    assert.equal(syncDecision(first,remote),'none');
    first.updateMeta(m=>m.shards++);
    assert.equal(syncDecision(first,remote),'upload');
    assert.equal(syncDecision(first,{...remote,revision:2}),'conflict');
    data.clear();
    const second = new SaveStore();
    second.setSettings({masterVolume:0.21});
    second.useAccount('player');
    assert.equal(syncDecision(second,remote),'download');
    second.restoreRemote(remote.progress,1);
    assert.equal(second.meta.wins,2);
    assert.equal(second.meta.shards,52);
    assert.equal(second.settings.masterVolume,0.21);
    assert.equal(syncDecision(second,remote),'none');
    assert.equal(new SaveStore().meta.runs,0);
  } finally {
    if (previous) Object.defineProperty(globalThis,'localStorage',previous);
    else Reflect.deleteProperty(globalThis,'localStorage');
  }
});

test('마기카 랭킹과 클라우드 저장 권한', async () => {
  const db = new PGlite({ extensions: { pgcrypto } });
  try {
    await db.exec(`
      create schema extensions;
      create extension pgcrypto with schema extensions;
      create role anon;
      create role authenticated;
      create schema auth;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql as $$select current_setting('test.uid',true)::uuid$$;
      create function auth.jwt() returns jsonb language sql as $$select current_setting('test.jwt',true)::jsonb$$;
    `);
    await db.exec(readFileSync(new URL('../supabase/migrations/20261214125729_magica_cloud_rankings.sql',import.meta.url),'utf8'));
    const rpc = async (op:string,args:object={},api='account') => (await db.query<{r:any}>(
      'select public.magica_'+api+'($1,$2) r',[op,JSON.stringify(args)])).rows[0].r;
    const read = (op:string,args:object) => rpc(op,args,'read');
    const login = async () => db.exec(`
      reset role;
      insert into auth.users values(set_config('test.uid',gen_random_uuid()::text,false)::uuid);
      set role authenticated;
      set test.jwt = '{"app_metadata":{"provider":"google"}}';
    `);
    await db.exec('set role anon');
    await assert.rejects(rpc('load'), /permission denied/);
    await assert.rejects(db.query('select * from magica.signing'), /permission denied/);
    const config = { difficulty:1,seed:'ASH-4471' };
    const ticket = await read('start',config);
    const run = { ...config,...ticket,elapsed:92000,kills:400,build:{
      seals:3,level:18,spells:[{id:'fireball',level:5,damage:9600}],passives:[],relics:[],milestones:[],
    }};
    await login();
    await db.exec("set test.jwt = '{}'");
    await assert.rejects(rpc('load'), /google_required/);
    await login();
    await rpc('register',{nickname:'마법사1'});
    const progress = {meta:{wins:1},codex:{}};
    assert.equal((await rpc('save',{revision:0,progress})).revision,1);
    await assert.rejects(rpc('save',{revision:0,progress}),/revision_conflict/);
    assert.deepEqual((await rpc('load')).progress,progress);
    await assert.rejects(db.query('select * from magica.players'),/permission denied/);
    await assert.rejects(rpc('submit',run),/invalid_run/);
    // 테스트 DB에서만 2분 전 시작한 서명을 생성한다.
    const start = async () => {
      await db.exec('reset role');
      const { rows } = await db.query<any>(`
        select started::float8, nonce, magica.signature(1,'ASH-4471',started,nonce) as signature
        from (select floor(extract(epoch from now())*1000)::bigint - 120000 as started, gen_random_uuid() as nonce) q`);
      await db.exec('set role authenticated');
      return {...run,...rows[0]};
    };
    const valid = await start();
    await assert.rejects(rpc('submit',{...valid,seed:'OTHER'}),/invalid_run/);
    assert.equal((await rpc('submit',valid)).improved,true);
    assert.equal((await rpc('submit',{...await start(),elapsed:96000})).improved,false);
    assert.equal((await rpc('submit',{...await start(),elapsed:87000})).improved,true);
    assert.equal((await read('board',config)).rows[0].mine,true);
    await login();
    assert.equal(await rpc('load'),null);
    await assert.rejects(rpc('register',{nickname:'마법사1'}),/duplicate key/);
    await rpc('register',{nickname:'마법사2'});
    await rpc('submit',await start());
    await db.exec('set role anon');
    const board = await read('board',{...config,elapsed:89000});
    assert.equal(board.total,2);
    assert.equal(board.estimate,2);
    assert.equal(board.rows[0].elapsed,87000);
    assert.equal(board.rows[0].mine,false);
    assert.equal('uid' in board.rows[0],false);
    assert.deepEqual(await read('build',{id:board.rows[0].id}),run.build);
    assert.equal((await read('board',{difficulty:0})).total,0);
    await db.exec('reset role');
    await db.exec(readFileSync(new URL('../supabase/migrations/20261215005444_magica_admin.sql',import.meta.url),'utf8'));
    await db.exec('set role anon');
    await assert.rejects(rpc('dashboard'),/permission denied/);
    await db.exec('set role authenticated');
    assert.equal(await rpc('is_admin'),false);
    await assert.rejects(rpc('dashboard'),/admin_required/);
    await assert.rejects(rpc('season',{version:0,confirm:'초기화'}),/admin_required/);
    await assert.rejects(db.query("select magica.account_core('load','{}')"),/permission denied/);
    await db.exec("reset role; insert into magica.admins values(auth.uid()); set role authenticated");
    const dash=await rpc('dashboard',{search:'법사1'});
    assert.equal(dash.records,2);
    assert.equal(dash.players.length,1);
    const uid=dash.players[0].uid;
    await rpc('restrict',{version:0,uid});
    await db.exec("reset role; set test.admin to 'none'; select set_config('test.admin',auth.uid()::text,false)");
    await db.query("select set_config('test.uid',$1,false)",[uid]);
    await db.exec("set role authenticated");
    await assert.rejects(rpc('submit',valid),/rank_restricted/);
    assert.deepEqual((await rpc('load')).progress,progress);
    await db.exec("select set_config('test.uid',current_setting('test.admin'),false)");
    await rpc('allow',{version:1,uid});
    await rpc('remove',{version:2,id:dash.players[0].scores[0].id});
    await assert.rejects(rpc('reset',{version:2,scope:'all',confirm:'초기화'}),/stale/);
    await assert.rejects(rpc('reset',{version:3,scope:'all'}),/confirm/);
    await assert.rejects(rpc('reset',{version:3,confirm:'초기화'}),/scope/);
    await rpc('reset',{version:3,scope:0,confirm:'초기화'});
    assert.equal((await read('board',config)).total,1);
    await rpc('season',{version:4,confirm:'초기화'});
    assert.equal((await read('board',config)).total,0);
    await assert.rejects(rpc('submit',valid),/invalid_run/);
    assert.equal((await rpc('dashboard')).season,2);
    await db.exec('set role anon');
    const past=(await db.query<any>('select public.magica_seasons(1,1) as data')).rows[0].data;
    assert.equal(past.rows.length,1);
    assert.equal(past.rows[0].nickname,'마법사2');
    await assert.rejects(db.query('select * from magica.archive'),/permission denied/);
    await db.exec('reset role');
    assert.equal((await db.query('select * from magica.archive')).rows.length,2);
    assert.equal((await db.query("select * from magica.players where progress is not null")).rows.length,1);
    // 점수제로 이행할 때 진행 중인 시즌과 종료한 시즌의 최단 기록을 모두 남긴다.
    await db.exec("set role authenticated");
    const legacy = await start();
    await db.exec("reset role; update magica.events set created=now()-interval '2 days'; set role authenticated");
    await rpc('submit',legacy);
    await db.exec('reset role');
    await db.exec(readFileSync(new URL('../supabase/migrations/20261215153615_magica_scoreboards.sql',import.meta.url),'utf8'));
    await db.exec('set role anon');
    const scores = (args:object={})=>read('board',{difficulty:1,kind:'score',...args});
    assert.equal((await scores()).total,0);
    assert.equal((await scores({season:1})).kind,'legacy');
    assert.equal((await scores({season:1})).legacyOnly,true);
    assert.equal((await scores({kind:'legacy'})).total,1);
    assert.equal((await read('start',{...config,rules:1})).rules,1);
    await assert.rejects(read('start',config),/update_required/);
    await assert.rejects(db.query('select magica.run_score(1,720000,1320,5)'),/permission denied/);
    const ranked = async (elapsed:number,seals:number,kills:number,difficulty=1) => {
      await db.exec('reset role');
      const {rows}=await db.query<any>(`select started::float8, nonce, magica.signature($1,'ASH-4471',started,nonce) signature
        from (select floor(extract(epoch from now())*1000)::bigint - 1800000 started,gen_random_uuid() nonce) q`,[difficulty]);
      await db.exec('set role authenticated');
      return {...run,...rows[0],rules:1,elapsed,kills,difficulty,score:99999,
        build:{...run.build,seals,milestones:Array.from({length:seals},(_,i)=>(i+1)*90)}};
    };
    await assert.rejects(rpc('submit',await ranked(720000,3,1320,2)),/invalid_run/);
    const forged = await ranked(720000,5,1320);
    forged.build.milestones=[90,180,270];
    await assert.rejects(rpc('submit',forged),/invalid_run/);
    const fast=await ranked(720000,3,1320);
    assert.equal((await rpc('submit',fast)).score,6620);
    await assert.rejects(rpc('submit',fast),/invalid_run/);
    const high=await ranked(755001,4,1320);
    const full=await ranked(840000,5,1320);
    assert.deepEqual((await rpc('submit',high)).boards,['score']);
    assert.deepEqual((await rpc('submit',full)).boards,['full']);
    assert.equal((await scores()).rows[0].elapsed,high.elapsed);
    assert.equal((await scores({kind:'time'})).rows[0].elapsed,fast.elapsed);
    assert.equal((await scores({kind:'full'})).rows[0].elapsed,full.elapsed);
    assert.equal((await scores()).rows[0].score,rankPoints(1,high.elapsed,1320,4)?.score);
    assert.equal((await rpc('submit',await ranked(1150000,5,2131,2))).score,rankPoints(2,1150000,2131,5)?.score);
    await login();
    await rpc('register',{nickname:'마법사3'});
    assert.equal((await scores({elapsed:720000,kills:1320,seals:3})).estimate,2);
    const top=await ranked(810000,5,1485);
    assert.equal((await rpc('submit',top)).score,6670);
    assert.equal((await scores()).rows[0].mine,true);
    assert.equal((await scores({kind:'time'})).rows[0].mine,false);
    const tie=await ranked(720000,3,1620);
    assert.equal((await rpc('submit',tie)).score,6670);
    assert.equal((await scores()).rows[0].elapsed,720000);
    await db.exec("select set_config('test.uid',current_setting('test.admin'),false)");
    const current=await rpc('dashboard',{search:'마법사2'});
    assert.ok(current.players[0].scores.some((r:any)=>r.kind==='score'));
    await rpc('remove',{version:current.version,id:(await scores({kind:'full'})).rows[1].id});
    assert.equal((await scores({kind:'full'})).total,1);
    assert.equal((await scores()).total,2);
    await rpc('season',{version:current.version+1,confirm:'초기화'});
    await db.exec('set role anon');
    assert.equal((await scores()).total,0);
    const history=await scores({season:2});
    assert.equal(history.rows[0].score,6670);
    assert.equal(history.rows[0].id,null);
    assert.equal(history.legacyOnly,false);
    assert.equal((await scores({season:2,kind:'full'})).total,1);
    assert.equal((await scores({season:2,kind:'legacy'})).total,1);
  } finally { await db.close(); }
});
