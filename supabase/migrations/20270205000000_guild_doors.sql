-- Гильдии: открытые и по заявке, приглашения, отказ с причиной. Все прежние гильдии остаются открытыми.
set search_path = eltar;

alter table guilds add column if not exists mode text not null default 'open' check (mode in ('open', 'ask'));

-- kind: ask - игрок просится, inv - лидер зовёт. state: wait - ждёт ответа, no - отказано (до until повторить нельзя).
create table if not exists guild_asks (
  guild_id  bigint not null references guilds(id) on delete cascade,
  player_id bigint not null,
  kind      text not null check (kind in ('ask', 'inv')),
  state     text not null default 'wait' check (state in ('wait', 'no')),
  at        timestamptz not null default now(),
  until     timestamptz not null,
  primary key (guild_id, player_id)
);
create index if not exists guild_asks_player on guild_asks (player_id);
create index if not exists guild_asks_until on guild_asks (until);
alter table guild_asks enable row level security;

-- Вход: по приглашению или в открытую - сразу, иначе заявка лидеру.
create or replace function g_guild_enter(p_player bigint, p_guild bigint, p_name text, p_cap integer, p_cap_lvl integer, p_max integer, p_until timestamptz, p_now timestamptz)
returns jsonb language plpgsql set search_path = eltar as $$
declare p players; g guilds; a guild_asks; cnt integer;
begin
  select * into p from players where id = p_player for update;
  if not found then raise exception 'NO_PLAYER'; end if;
  if p.guild_id is not null then raise exception 'IN_GUILD'; end if;
  if p_name is not null then select * into g from guilds where lower(name) = lower(p_name) for update; end if;
  if g.id is null and p_guild is not null then select * into g from guilds where id = p_guild for update; end if;
  if g.id is null then raise exception 'NO_GUILD'; end if;
  select * into a from guild_asks where guild_id = g.id and player_id = p_player and until > p_now;
  select count(*) into cnt from players where guild_id = g.id;
  if cnt >= p_cap + p_cap_lvl * (g.level - 1) then raise exception 'GUILD_FULL'; end if;
  if g.mode = 'open' or (a.kind = 'inv' and a.state = 'wait') then
    update players set guild_id = g.id, version = version + 1 where id = p_player;
    delete from guild_asks where player_id = p_player;
    return jsonb_build_object('joined', true, 'guild', to_jsonb(g));
  end if;
  if a.kind = 'ask' and a.state = 'wait' then return jsonb_build_object('joined', false, 'again', true, 'guild', to_jsonb(g)); end if;
  if a.kind = 'ask' and a.state = 'no' then raise exception 'ASK_LATER'; end if;
  if coalesce((select data->'blk' from players where id = g.leader), '[]'::jsonb) @> to_jsonb(p_player) then raise exception 'ASK_BLOCKED'; end if;
  if (select count(*) from guild_asks where player_id = p_player and kind = 'ask' and state = 'wait' and until > p_now) >= p_max then raise exception 'ASK_MANY'; end if;
  insert into guild_asks (guild_id, player_id, kind, state, at, until) values (g.id, p_player, 'ask', 'wait', p_now, p_until)
    on conflict (guild_id, player_id) do update set kind = 'ask', state = 'wait', at = p_now, until = p_until;
  return jsonb_build_object('joined', false, 'again', false, 'guild', to_jsonb(g));
end $$;

-- Ответ лидера на заявку. Игрок успел вступить в другую гильдию - gone.
create or replace function g_guild_answer(p_leader bigint, p_player bigint, p_yes boolean, p_cap integer, p_cap_lvl integer, p_until timestamptz, p_now timestamptz)
returns jsonb language plpgsql set search_path = eltar as $$
declare p players; g guilds; cnt integer;
begin
  select * into p from players where id = p_player for update;
  select x.* into g from guilds x join players l on l.guild_id = x.id where l.id = p_leader for update of x;
  if not found then raise exception 'NO_GUILD'; end if;
  if g.leader <> p_leader then raise exception 'NOT_LEADER'; end if;
  perform 1 from guild_asks where guild_id = g.id and player_id = p_player and kind = 'ask' and state = 'wait' and until > p_now for update;
  if not found then raise exception 'NO_ASK'; end if;
  if p.id is null or p.banned or p.guild_id is not null then
    delete from guild_asks where guild_id = g.id and player_id = p_player;
    return jsonb_build_object('gone', true, 'guild', to_jsonb(g));
  end if;
  if not p_yes then
    update guild_asks set state = 'no', until = p_until where guild_id = g.id and player_id = p_player;
    return jsonb_build_object('gone', false, 'guild', to_jsonb(g));
  end if;
  select count(*) into cnt from players where guild_id = g.id;
  if cnt >= p_cap + p_cap_lvl * (g.level - 1) then raise exception 'GUILD_FULL'; end if;
  update players set guild_id = g.id, version = version + 1 where id = p_player;
  delete from guild_asks where player_id = p_player;
  return jsonb_build_object('gone', false, 'guild', to_jsonb(g));
end $$;

create or replace function g_guild_invite(p_leader bigint, p_player bigint, p_max integer, p_until timestamptz, p_now timestamptz)
returns jsonb language plpgsql set search_path = eltar as $$
declare p players; g guilds; a guild_asks;
begin
  select * into p from players where id = p_player for update;
  if not found then raise exception 'NO_PLAYER'; end if;
  select x.* into g from guilds x join players l on l.guild_id = x.id where l.id = p_leader for update of x;
  if not found then raise exception 'NO_GUILD'; end if;
  if g.leader <> p_leader then raise exception 'NOT_LEADER'; end if;
  if p.guild_id is not null then raise exception 'INV_TAKEN'; end if;
  if coalesce(p.data->'blk', '[]'::jsonb) @> to_jsonb(p_leader) then raise exception 'INV_BLOCKED'; end if;
  select * into a from guild_asks where guild_id = g.id and player_id = p_player and until > p_now;
  if a.kind = 'ask' and a.state = 'wait' then return jsonb_build_object('ask', true, 'guild', to_jsonb(g)); end if;
  if a.kind = 'inv' and a.state = 'wait' then return jsonb_build_object('again', true, 'guild', to_jsonb(g)); end if;
  if a.kind = 'inv' and a.state = 'no' then raise exception 'INV_LATER'; end if;
  if (select count(*) from guild_asks where guild_id = g.id and kind = 'inv' and state = 'wait' and until > p_now) >= p_max then raise exception 'INV_MANY'; end if;
  insert into guild_asks (guild_id, player_id, kind, state, at, until) values (g.id, p_player, 'inv', 'wait', p_now, p_until)
    on conflict (guild_id, player_id) do update set kind = 'inv', state = 'wait', at = p_now, until = p_until;
  return jsonb_build_object('guild', to_jsonb(g));
end $$;

-- Игрок передумал: своя заявка снимается, приглашение отклоняется.
create or replace function g_guild_drop(p_player bigint, p_guild bigint, p_until timestamptz, p_now timestamptz)
returns jsonb language plpgsql set search_path = eltar as $$
declare a guild_asks;
begin
  select * into a from guild_asks where guild_id = p_guild and player_id = p_player and state = 'wait' and until > p_now for update;
  if not found then raise exception 'NO_ASK'; end if;
  if a.kind = 'ask' then delete from guild_asks where guild_id = p_guild and player_id = p_player;
  else update guild_asks set state = 'no', until = p_until where guild_id = p_guild and player_id = p_player; end if;
  return jsonb_build_object('kind', a.kind, 'guild', (select to_jsonb(g) from guilds g where id = p_guild));
end $$;

create or replace function g_guild_mode(p_leader bigint, p_mode text)
returns jsonb language plpgsql set search_path = eltar as $$
declare g guilds;
begin
  select x.* into g from guilds x join players l on l.guild_id = x.id where l.id = p_leader for update of x;
  if not found then raise exception 'NO_GUILD'; end if;
  if g.leader <> p_leader then raise exception 'NOT_LEADER'; end if;
  update guilds set mode = p_mode where id = g.id returning * into g;
  return to_jsonb(g);
end $$;

-- Заявки гильдии: старые сверху.
create or replace function g_guild_asks(p_guild bigint, p_limit integer, p_now timestamptz)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object(
    'n', (select count(*) from guild_asks where guild_id = p_guild and kind = 'ask' and state = 'wait' and until > p_now),
    'list', coalesce((select jsonb_agg(to_jsonb(q)) from (
      select p.id, p.num, p.name, p.cls, p.level from guild_asks a join players p on p.id = a.player_id
      where a.guild_id = p_guild and a.kind = 'ask' and a.state = 'wait' and a.until > p_now order by a.at, p.id limit p_limit) q), '[]'::jsonb));
$$;

-- Список для выбора: сперва кто зовёт, потом куда уже попросились, потом где есть место.
create or replace function g_guild_list(p_player bigint, p_guild bigint, p_cap integer, p_cap_lvl integer, p_from integer, p_limit integer, p_now timestamptz)
returns jsonb language sql stable set search_path = eltar as $$
  with x as (
    select g.id, g.name, g.level, g.mode, g.leader, count(p.id)::int members, p_cap + p_cap_lvl * (g.level - 1) cap, coalesce(sum(p.level), 0)::bigint power
    from guilds g left join players p on p.guild_id = g.id where p_guild is null or g.id = p_guild group by g.id
  )
  select jsonb_build_object('total', (select count(*) from x), 'list', coalesce((select jsonb_agg(to_jsonb(q)) from (
    select x.*, l.name leader_name, l.num leader_num, a.kind, a.state from x left join players l on l.id = x.leader
      left join guild_asks a on a.guild_id = x.id and a.player_id = p_player and a.until > p_now
    order by (a.kind = 'inv' and a.state = 'wait') is true desc, (a.kind = 'ask' and a.state = 'wait') is true desc, (x.members < x.cap) desc, x.level desc, x.power desc, x.id
    offset p_from limit p_limit) q), '[]'::jsonb));
$$;

-- Сгоревшие заявки: вернуть, кому сказать.
create or replace function g_guild_expire(p_limit integer, p_now timestamptz)
returns jsonb language sql set search_path = eltar as $$
  with d as (delete from guild_asks where (guild_id, player_id) in (select guild_id, player_id from guild_asks where until <= p_now order by until limit p_limit)
    returning guild_id, player_id, kind, state)
  select coalesce(jsonb_agg(jsonb_build_object('player', d.player_id, 'name', g.name)), '[]'::jsonb)
  from d join guilds g on g.id = d.guild_id join players p on p.id = d.player_id where d.kind = 'ask' and d.state = 'wait' and p.guild_id is null;
$$;

do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'eltar' and p.proname in ('g_guild_enter', 'g_guild_answer', 'g_guild_invite', 'g_guild_drop', 'g_guild_mode', 'g_guild_asks', 'g_guild_list', 'g_guild_expire')
  loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon, authenticated', f.sig); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f.sig); end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on guild_asks from anon, authenticated; end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then grant select, insert, update, delete on guild_asks to service_role; end if;
end $$;

reset search_path;
