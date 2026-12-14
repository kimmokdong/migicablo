-- 다른 서비스와 같은 Auth 프로젝트를 사용한다. 테이블은 Data API에 노출하지 않는다.
create schema magica;
revoke all on schema magica from public, anon, authenticated;
grant usage on schema magica to anon, authenticated;

create table magica.players (
  uid uuid primary key references auth.users(id) on delete cascade,
  nickname text not null check (nickname ~ '^[가-힣A-Za-z0-9_]{2,12}$'),
  revision integer not null default 0,
  progress jsonb,
  updated_at timestamptz not null default now()
);
create unique index magica_nickname on magica.players (lower(nickname));
create table magica.best (
  uid uuid references magica.players(uid) on delete cascade,
  difficulty smallint check (difficulty between 0 and 2),
  id uuid not null unique default gen_random_uuid(),
  elapsed integer not null check (elapsed between 30000 and 21600000),
  kills integer not null check (kills between 1 and 1000000),
  seed text not null check (length(seed) between 1 and 64 and seed !~ '[[:cntrl:]]'),
  build jsonb not null,
  signed_run text unique not null,
  achieved timestamptz not null default now(),
  primary key (uid, difficulty)
);
create index magica_times on magica.best (difficulty, elapsed, achieved, id);
create table magica.signing (secret text not null);
insert into magica.signing values (encode(extensions.gen_random_bytes(32), 'hex'));
alter table magica.players enable row level security;
alter table magica.best enable row level security;
alter table magica.signing enable row level security;
revoke all on all tables in schema magica from public, anon, authenticated;

-- 토큰은 시작 시점에만 발급한다. 게스트가 중도 이탈해도 서버에 행을 남기지 않는다.
create function magica.signature(d integer, seed text, started bigint, nonce uuid)
returns text language sql stable security invoker set search_path = '' as $$
  select encode(extensions.hmac(jsonb_build_array(d,seed,started,nonce)::text, secret, 'sha256'), 'hex')
    from magica.signing
$$;

create function magica.read_game(op text, args jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  d integer := (args->>'difficulty')::integer;
  me uuid := auth.uid();
  ms integer := (args->>'elapsed')::integer;
  started bigint := floor(extract(epoch from now()) * 1000);
  nonce uuid := gen_random_uuid();
begin
  if op = 'build' then
    return (select build from magica.best where id = (args->>'id')::uuid);
  end if;
  if d is null or d not between 0 and 2 then raise exception 'difficulty'; end if;
  if op = 'start' and length(args->>'seed') between 1 and 64 then
    return jsonb_build_object('started', started, 'nonce', nonce,
      'signature', magica.signature(d,args->>'seed',started,nonce));
  elsif op = 'board' then
    -- 상위 50명과 내 앞뒤 두 명만 전송한다. 같은 시간은 먼저 등록한 순서.
    return (
      with places as (
        select id, uid, elapsed, kills, seed,
          row_number() over (order by elapsed, achieved, id) as pos
        from magica.best where difficulty = d
      ), mine as (select pos from places where uid = me)
      select jsonb_build_object(
        'total', (select count(*) from places),
        'estimate', case when ms > 0 then 1 + (select count(*) from places where elapsed <= ms and uid is distinct from me) end,
        'rows', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'nickname', p.nickname,
            'elapsed', b.elapsed, 'kills', b.kills, 'seed', b.seed, 'rank', b.pos, 'mine', coalesce(b.uid = me, false)) order by b.pos)
          from places b join magica.players p using (uid)
          where b.pos <= 50 or abs(b.pos - (select pos from mine)) <= 2), '[]'::jsonb))
    );
  end if;
  raise exception 'unknown_action';
end $$;

create function magica.account(op text, args jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  d integer;
  ms integer;
  started bigint;
  token text;
  info jsonb;
  rev integer;
  result uuid;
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
    if (token = magica.signature(d,args->>'seed',started,(args->>'nonce')::uuid)
        and floor(extract(epoch from now()) * 1000) - started between ms - 5000 and 86400000
        and (info->>'seals')::integer between 3 and 5 and (info->>'level')::integer between 1 and 1000
        and jsonb_array_length(info->'spells') between 1 and 8
        and jsonb_array_length(info->'passives') <= 32 and jsonb_array_length(info->'relics') <= 64
        and jsonb_array_length(info->'milestones') <= 6 and octet_length(info::text) <= 8192
        and (args->>'kills')::integer <= ms / 10) is not true then raise exception 'invalid_run'; end if;
    insert into magica.best(uid,difficulty,elapsed,kills,seed,build,signed_run)
      values(me,d,ms,(args->>'kills')::integer,args->>'seed',info,token)
      on conflict(uid,difficulty) do update set elapsed=excluded.elapsed,kills=excluded.kills,
        seed=excluded.seed,build=excluded.build,signed_run=excluded.signed_run,achieved=now(),id=excluded.id
      where excluded.elapsed < magica.best.elapsed and magica.best.signed_run <> excluded.signed_run
      returning id into result;
    return jsonb_build_object('improved',result is not null);
  end if;
  raise exception 'unknown_action';
end $$;

-- 공개 API는 호출자 권한으로 실행하고, 제한된 두 함수만 비공개 스키마에 접근한다.
create function public.magica_read(op text, args jsonb)
returns jsonb language sql security invoker set search_path = '' as $$
  select magica.read_game(op,args)
$$;
create function public.magica_account(op text, args jsonb)
returns jsonb language sql security invoker set search_path = '' as $$
  select magica.account(op,args)
$$;
revoke execute on all functions in schema magica from public, anon, authenticated;
revoke execute on function public.magica_read(text,jsonb), public.magica_account(text,jsonb) from public, anon, authenticated;
grant execute on function magica.read_game(text,jsonb), public.magica_read(text,jsonb) to anon, authenticated;
grant execute on function magica.account(text,jsonb), public.magica_account(text,jsonb) to authenticated;
