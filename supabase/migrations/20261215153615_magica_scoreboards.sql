-- 점수제 이전에는 각 난이도의 최단 한 판만 보관했다. 이전 기록과 종료 시즌은 그대로 열람한다.
alter table magica.best
  add column kind text not null default 'legacy' check(kind in ('legacy','score','time','full')),
  add column score integer,
  drop constraint best_pkey, drop constraint best_signed_run_key,
  add primary key(uid,difficulty,kind), add unique(signed_run,kind);
alter table magica.archive add column kind text not null default 'legacy', add column score integer;
create index magica_points on magica.best (difficulty, kind, score desc, elapsed, achieved, id);

-- src/data/ranking.ts와 동일한 규칙. 붕괴의 네 번째 봉인은 필수다.
create function magica.run_score(d integer, ms integer, kills integer, seals integer)
returns integer language sql immutable strict security invoker set search_path='' as $$
  select case when d between 0 and 2 and ms between 30000 and 21600000 and kills between 1 and 1000000
    and seals between (case when d=2 then 4 else 3 end) and 5 then
    greatest(0,10000 - ms/200
      + case when d<>2 and seals>=4 then 225 else 0 end
      + case when seals=5 then 275 else 0 end
      + least(300,120000::bigint*kills/ms))::integer end
$$;
revoke execute on function magica.run_score(integer,integer,integer,integer) from public,anon,authenticated;

-- 개편 전 발급된 서명은 새 부문에 제출할 수 없다.
create or replace function magica.signature(d integer, seed text, started bigint, nonce uuid)
returns text language sql stable security invoker set search_path='' as $$
  select encode(extensions.hmac(jsonb_build_array('score-v1',d,seed,started,nonce)::text, secret, 'sha256'), 'hex')
    from magica.signing
$$;

create or replace function magica.account_core(op text, args jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  d integer;
  ms integer;
  started bigint;
  token text;
  info jsonb;
  rev integer;
  winners text[];
  pts integer;
  seals integer;
begin
  if me is null or (auth.jwt()->'app_metadata'->>'provider') is distinct from 'google'
      or coalesce((auth.jwt()->>'is_anonymous')::boolean,false) then raise exception 'google_required'; end if;
  if op = 'load' then
    return (select jsonb_build_object('nickname',nickname,'revision',revision,'progress',progress,'updated',updated_at)
            from magica.players where uid = me);
  elsif op = 'register' then
    insert into magica.players(uid,nickname) values (me,args->>'nickname') on conflict(uid) do nothing;
    return '{}'::jsonb;
  elsif op = 'save' then
    info := args->'progress';
    if (jsonb_typeof(info->'meta') = 'object' and jsonb_typeof(info->'codex') = 'object'
        and octet_length(info::text) <= 65536) is not true then raise exception 'bad_save'; end if;
    update magica.players set progress = info, revision = revision+1, updated_at = now()
      where uid = me and revision = (args->>'revision')::integer returning revision into rev;
    if rev is null then raise exception 'revision_conflict'; end if;
    return jsonb_build_object('revision',rev);
  elsif op = 'submit' then
    d := (args->>'difficulty')::integer;
    ms := (args->>'elapsed')::integer;
    started := (args->>'started')::bigint;
    token := args->>'signature';
    info := args->'build';
    seals := (info->>'seals')::integer;
    pts := magica.run_score(d,ms,(args->>'kills')::integer,seals);
    if (pts is not null and (args->>'rules')::int = 1
        and token = magica.signature(d,args->>'seed',started,(args->>'nonce')::uuid)
        and floor(extract(epoch from now()) * 1000) - started between ms - 5000 and 86400000
        and (info->>'level')::integer between 1 and 1000
        and jsonb_array_length(info->'spells') between 1 and 8
        and jsonb_array_length(info->'passives') <= 32 and jsonb_array_length(info->'relics') <= 64
        and jsonb_array_length(info->'milestones') = seals
        and not exists (select from (
          select stamp::integer as seconds, lag(stamp::integer,1,0) over(order by seq) as prior
          from jsonb_array_elements_text(info->'milestones') with ordinality as marks(stamp,seq)
        ) m where seconds is null or seconds-prior < 25 or seconds > (ms+500)/1000) and octet_length(info::text) <= 8192
        and (args->>'kills')::integer <= ms / 10) is not true then raise exception 'invalid_run'; end if;
    -- 한 번의 제출로 세 부문의 최고 기록을 독립적으로 갱신한다.
    perform pg_advisory_xact_lock(hashtextextended(token,0));
    if exists(select from magica.best where signed_run=token) then raise exception 'invalid_run'; end if;
    with updated as (
      insert into magica.best(uid,difficulty,elapsed,kills,seed,build,signed_run,kind,score)
        select me,d,ms,(args->>'kills')::int,args->>'seed',info,token,k,pts
        from (values ('score'),('time'),('full')) as kinds(k)
        where k<>'full' or seals=5
        on conflict(uid,difficulty,kind) do update set elapsed=excluded.elapsed,kills=excluded.kills,
          seed=excluded.seed,build=excluded.build,signed_run=excluded.signed_run,achieved=now(),id=excluded.id,
          score=excluded.score
        where case when excluded.kind='score' then
          (excluded.score,-excluded.elapsed) > (magica.best.score,-magica.best.elapsed)
          else excluded.elapsed < magica.best.elapsed end
        returning kind
    ) select coalesce(array_agg(kind order by kind),'{}'::text[]) into winners from updated;
    return jsonb_build_object('improved',cardinality(winners)>0,'boards',winners,'score',pts);
  end if;
  raise exception 'unknown_action';
end $$;
revoke execute on function magica.account_core(text,jsonb) from public,anon,authenticated;

-- 기존 관리자 권한 검사와 시즌 잠금을 유지한다. 삭제는 선택한 한 판이 보유한 부문에만 적용한다.
create or replace function magica.account(op text,args jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  me uuid := auth.uid();
  admin boolean;
  who uuid;
  selected_run text;
  d integer;
  eid integer;
  n integer;
  version integer;
  season_no integer;
  off_n integer;
begin
  if me is null or (auth.jwt()->'app_metadata'->>'provider') is distinct from 'google'
    or coalesce((auth.jwt()->>'is_anonymous')::boolean,false) then raise exception 'google_required'; end if;
  if op in ('load','save','register') then return magica.account_core(op,args); end if;
  if op='submit' then
    perform pg_advisory_xact_lock_shared(139342,1);
    if exists(select from magica.restricted where uid=me) then raise exception 'rank_restricted'; end if;
    if exists(select from magica.events e where
      (e.action in ('season','reset') or (e.action in ('remove','allow') and e.target=me))
      and (e.difficulty is null or e.difficulty=(args->>'difficulty')::int)
      and (args->>'started')::bigint <= floor(extract(epoch from e.created)*1000))
      then raise exception 'invalid_run'; end if;
    return magica.account_core(op,args);
  end if;
  admin := exists(select from magica.admins where uid=me);
  if op='is_admin' then return to_jsonb(admin); end if;
  if not admin then raise exception 'admin_required'; end if;
  if op <> 'dashboard' then perform pg_advisory_xact_lock(139342,1); end if;
  select coalesce(max(seq),0),1+count(*) filter(where action='season')
    into version,season_no from magica.events;
  if op='dashboard' then
    off_n := greatest(0,(args->>'offset')::integer);
    return jsonb_build_object('version',version,'season',season_no,
      'registered',(select count(*) from magica.players),
      'played',(select count(*) from magica.players where (progress#>>'{meta,runs}') ~ '^[1-9][0-9]*$'),
      'records',(select count(*) from magica.best),
      'players',coalesce((select jsonb_agg(x) from (
        select p.uid,p.nickname,r.uid is not null as restricted, a.uid is not null as admin,
          coalesce((select jsonb_agg(jsonb_build_object('id',b.id,'d',b.difficulty,'ms',b.elapsed,'kills',b.kills,'kind',b.kind,'score',b.score)
            order by b.difficulty,b.kind) from magica.best b where b.uid=p.uid),'[]') as scores
        from magica.players p left join magica.restricted r using(uid) left join magica.admins a using(uid)
        where strpos(lower(p.nickname),lower(coalesce(args->>'search','')))>0
        order by p.nickname limit 21 offset off_n) x),'[]'),
      'history',coalesce((select jsonb_agg(x) from (
        select e.seq,e.action,e.season,e.affected,e.created,e.difficulty,p.nickname as target,a.nickname as actor
        from magica.events e left join magica.players p on e.target=p.uid left join magica.players a on e.actor=a.uid
        order by e.seq desc limit 21 offset greatest(0,(args->>'historyOffset')::int)) x),'[]'));
  end if;
  if (args->>'version')::integer is distinct from version then raise exception 'stale'; end if;
  if op in ('season','reset') then
    if (args->>'confirm') is distinct from '초기화' then raise exception 'confirm'; end if;
    if op='reset' then
      if args->>'scope'='all' then d:=null;
      elsif args->>'scope' in ('0','1','2') then d:=(args->>'scope')::integer;
      else raise exception 'scope'; end if;
    end if;
  elsif op='remove' then
    select uid,difficulty,signed_run into strict who,d,selected_run from magica.best where id=(args->>'id')::uuid;
  elsif op in ('restrict','allow') then
    select uid into strict who from magica.players where uid=(args->>'uid')::uuid;
    if exists(select from magica.admins where uid=who) then raise exception 'protected'; end if;
    if op='restrict' then insert into magica.restricted values(who);
    else delete from magica.restricted where uid=who;
      if not found then raise exception 'stale'; end if;
    end if;
  else raise exception 'unknown_action'; end if;
  insert into magica.events(actor,action,season,difficulty,target)
    values(me,op,season_no,d,who) returning seq into eid;
  if op in ('season','reset','remove') then
    -- 백업과 삭제는 한 트랜잭션으로 처리한다. 실패하면 양쪽 모두 취소된다.
    with moved as (delete from magica.best b where (d is null or b.difficulty=d)
      and (who is null or (b.uid=who and b.signed_run=selected_run)) returning *)
    insert into magica.archive select eid,m.* from moved m;
    get diagnostics n = row_count;
    update magica.events set affected=n where seq=eid;
  end if;
  return jsonb_build_object('affected',coalesce(n,0));
end $$;

create or replace function magica.read_game(op text, args jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  d integer := (args->>'difficulty')::integer;
  me uuid := auth.uid();
  ms integer := (args->>'elapsed')::integer;
  started bigint := floor(extract(epoch from now()) * 1000);
  nonce uuid := gen_random_uuid();
  mode text := coalesce(args->>'kind','legacy');
  s integer := coalesce((args->>'season')::int,0);
  current_no integer;
  expected integer;
  has_old boolean;
  old_only boolean := false;
begin
  if op = 'build' then
    return (select build from magica.best where id = (args->>'id')::uuid);
  end if;
  if d is null or d not between 0 and 2 then raise exception 'difficulty'; end if;
  if op = 'start' and length(args->>'seed') between 1 and 64 then
    if (args->>'rules')::integer is distinct from 1 then raise exception 'update_required'; end if;
    return jsonb_build_object('started',started,'nonce',nonce,'rules',1,
      'signature',magica.signature(d,args->>'seed',started,nonce));
  end if;
  if op is distinct from 'board' or mode not in ('score','time','full','legacy') then
    raise exception 'unknown_action';
  end if;
  select 1+count(*) into current_no from magica.events where action='season';
  if s<0 or s>=current_no then raise exception 'season'; end if;
  expected := magica.run_score(d,ms,(args->>'kills')::integer,(args->>'seals')::integer);
  if s=0 then
    select exists(select from magica.best where difficulty=d and kind='legacy') into has_old;
  else
    select exists(select from magica.archive a join magica.events e on e.seq=a.event
      where e.action='season' and e.season=s and a.difficulty=d and a.kind='legacy') into has_old;
    old_only := has_old and not exists(select from magica.archive a join magica.events e on e.seq=a.event
      where e.action='season' and e.season=s and a.difficulty=d and a.kind<>'legacy');
    if old_only then mode:='legacy'; end if;
  end if;
  if not has_old and mode='legacy' and args ? 'kind' then mode:='score'; end if;
  return (
    with source as (
      select id,uid,elapsed,kills,seed,score,(build->>'seals')::int as seals,achieved
        from magica.best where s=0 and difficulty=d and kind=mode
      union all
      select a.id,a.uid,a.elapsed,a.kills,null::text,a.score,(a.build->>'seals')::int,a.achieved
        from magica.archive a join magica.events e on e.seq=a.event
        where s>0 and e.action='season' and e.season=s and a.difficulty=d and a.kind=mode
    ), places as (
      select *,row_number() over (order by case when mode='score' then score end desc,elapsed,achieved,id,uid) as pos
        from source
    ), mine as (select pos from places where uid=me)
    select jsonb_build_object('current',current_no,'kind',mode,'legacy',has_old,'legacyOnly',old_only,
      'total',(select count(*) from places),
      'estimate',case when expected is not null and mode='score' and s=0 then 1 +
        (select count(*) from places where uid is distinct from me and
           (score>expected or (score=expected and elapsed<=ms))) end,
      'rows',coalesce((select jsonb_agg(jsonb_build_object('id',case when s=0 then b.id end,'nickname',p.nickname,
        'elapsed',b.elapsed,'kills',b.kills,'seed',b.seed,'score',b.score,'seals',b.seals,
        'rank',b.pos,'mine',coalesce(b.uid=me,false)) order by b.pos)
        from places b join magica.players p using(uid)
        where b.pos<=50 or (s=0 and abs(b.pos-(select pos from mine))<=2)),'[]'::jsonb))
  );
end $$;

-- 이전 클라이언트의 지난 시즌 조회도 시간 기록만 반환한다.
create or replace function magica.seasons(d integer,s integer) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('current',1+(select count(*) from magica.events where action='season'),
    'rows',coalesce((select jsonb_agg(x) from (
      select p.nickname,b.elapsed,b.kills from magica.archive b
      join magica.events e on e.seq=b.event join magica.players p on p.uid=b.uid
      where e.action='season' and e.season=s and b.difficulty=d and b.kind='legacy'
      order by b.elapsed,b.achieved,b.id limit 50) x),'[]'))
$$;
