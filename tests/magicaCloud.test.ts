import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { SaveStore } from '../src/ui/saveStore';
import { syncDecision } from '../src/ui/cloud';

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
  } finally { await db.close(); }
});
