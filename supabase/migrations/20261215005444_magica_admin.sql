-- 관리자 지정은 DB 운영자만 가능하다. 게임 계정과 타 서비스 권한은 분리한다.
create table magica.admins(uid uuid primary key references auth.users on delete cascade);
create table magica.restricted(uid uuid primary key references magica.players on delete cascade);
create table magica.events(
  seq integer generated always as identity primary key,
  actor uuid references auth.users on delete set null,
  action text not null, season integer not null, difficulty integer,
  target uuid references magica.players on delete set null,
  affected integer not null default 0, created timestamptz not null default clock_timestamp()
);
create table magica.archive(
  event integer references magica.events, like magica.best,
  foreign key(uid) references magica.players on delete cascade,
  primary key(event,id)
);
alter table magica.admins enable row level security;
alter table magica.restricted enable row level security;
alter table magica.events enable row level security;
alter table magica.archive enable row level security;
revoke all on magica.admins,magica.restricted,magica.events,magica.archive from public,anon,authenticated;
create index magica_archive_uid on magica.archive(uid);
create index magica_events_target on magica.events(target);
create index magica_events_actor on magica.events(actor);

-- 기존 제출 함수를 직접 호출해 제한을 우회하지 못하도록 한다.
alter function magica.account(text,jsonb) rename to account_core;
revoke execute on function magica.account_core(text,jsonb) from public,anon,authenticated;
create function magica.account(op text,args jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  me uuid := auth.uid();
  admin boolean;
  who uuid;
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
          coalesce((select jsonb_agg(jsonb_build_object('id',b.id,'d',b.difficulty,'ms',b.elapsed,'kills',b.kills)
            order by b.difficulty) from magica.best b where b.uid=p.uid),'[]') as scores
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
    select uid,difficulty into strict who,d from magica.best where id=(args->>'id')::uuid;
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
      and (who is null or b.uid=who) returning *)
    insert into magica.archive select eid,m.* from moved m;
    get diagnostics n = row_count;
    update magica.events set affected=n where seq=eid;
  end if;
  return jsonb_build_object('affected',coalesce(n,0));
end $$;
revoke execute on function magica.account(text,jsonb) from public,anon;
grant execute on function magica.account(text,jsonb) to authenticated;
create or replace function public.magica_account(op text,args jsonb)
returns jsonb language sql security invoker set search_path='' as $$
  select magica.account(op,args)
$$;

-- 종료한 시즌만 공개한다. 삭제 또는 초기화 백업과 서명은 공개하지 않는다.
create function magica.seasons(d integer,s integer) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('current',1+(select count(*) from magica.events where action='season'),
    'rows',coalesce((select jsonb_agg(x) from (
      select p.nickname,b.elapsed,b.kills from magica.archive b
      join magica.events e on e.seq=b.event join magica.players p on p.uid=b.uid
      where e.action='season' and e.season=s and b.difficulty=d
      order by b.elapsed,b.achieved,b.id limit 50) x),'[]'))
$$;
create function public.magica_seasons(d integer,s integer) returns jsonb
language sql stable security invoker set search_path='' as $$ select magica.seasons(d,s) $$;
revoke execute on function magica.seasons(integer,integer), public.magica_seasons(integer,integer) from public;
grant execute on function magica.seasons(integer,integer), public.magica_seasons(integer,integer) to anon,authenticated;
