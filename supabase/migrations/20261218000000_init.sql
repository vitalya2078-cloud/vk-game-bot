-- «Хроники Эльтара» — схема базы.
-- Правила игры живут в коде (supabase/functions/eltar), здесь — хранение и операции,
-- которые затрагивают несколько строк сразу (гильдии, переводы золота, дуэли): они атомарны.
-- Каждая запись игрока имеет version; код сохраняет игрока только если version не изменилась,
-- иначе перечитывает и повторяет действие (защита от двойных нажатий и гонок).
-- Таблицы закрыты RLS без политик: доступ только у service_role (Edge Function).
-- Файл можно применять повторно.
-- Всё в отдельной схеме eltar: не пересекается с другими таблицами проекта и не видна в публичном API.
create schema if not exists eltar;
revoke all on schema eltar from public;
set search_path = eltar;

create table if not exists players (
  id          bigint primary key,
  name        text not null,
  cls         text not null,
  level       integer not null default 1,
  xp          integer not null default 0,
  gold        bigint not null default 0 check (gold >= 0),
  gems        integer not null default 0 check (gems >= 0),
  pvp         integer not null default 0,
  guild_id    bigint,
  banned      boolean not null default false,
  data        jsonb not null default '{}'::jsonb,
  version     integer not null default 1,
  created_at  timestamptz not null default now(),
  last_seen   timestamptz not null default now()
);
create index if not exists players_level_idx on players (level desc, xp desc);
create index if not exists players_gold_idx on players (gold desc);
create index if not exists players_pvp_idx on players (pvp desc);
create index if not exists players_guild_idx on players (guild_id);

create table if not exists guilds (
  id          bigserial primary key,
  name        text not null,
  leader      bigint not null,
  treasury    bigint not null default 0 check (treasury >= 0),
  level       integer not null default 1,
  created_at  timestamptz not null default now()
);
create unique index if not exists guilds_name_uq on guilds (lower(name));

create table if not exists duels (
  id          bigserial primary key,
  peer_id     bigint not null,
  challenger  bigint not null,
  target      bigint not null,
  stake       integer not null default 0 check (stake >= 0),
  status      text not null default 'open' check (status in ('open', 'accepted', 'declined', 'expired')),
  created_at  timestamptz not null default now()
);

create table if not exists events (
  event_id    text primary key,
  created_at  timestamptz not null default now()
);

create table if not exists bot_admins (
  vk_id bigint primary key
);

alter table bot_admins enable row level security;
alter table players enable row level security;
alter table guilds  enable row level security;
alter table duels   enable row level security;
alter table events  enable row level security;

-- ---------- игроки ----------

create or replace function g_player_get(p_id bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select to_jsonb(p) || jsonb_build_object('guild_level', (select g.level from guilds g where g.id = p.guild_id))
  from players p where p.id = p_id;
$$;

create or replace function g_player_create(p_id bigint, p_name text, p_cls text, p_gold bigint, p_data jsonb)
returns jsonb language plpgsql set search_path = eltar as $$
declare r players;
begin
  insert into players (id, name, cls, gold, data) values (p_id, p_name, p_cls, p_gold, p_data)
  returning * into r;
  return to_jsonb(r);
exception when unique_violation then
  raise exception 'EXISTS';
end $$;

-- Сохраняет игрока, только если version совпадает. null — кто-то успел изменить запись раньше.
create or replace function g_player_save(
  p_id bigint, p_version integer, p_name text, p_level integer, p_xp integer,
  p_gold bigint, p_gems integer, p_pvp integer, p_data jsonb)
returns jsonb language sql set search_path = eltar as $$
  update players set name = p_name, level = p_level, xp = p_xp, gold = p_gold, gems = p_gems,
                     pvp = p_pvp, data = p_data, version = version + 1, last_seen = now()
  where id = p_id and version = p_version
  returning to_jsonb(players.*);
$$;

create or replace function g_top(p_by text, p_limit integer)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', x.id, 'name', x.name, 'cls', x.cls, 'level', x.level,
           'gold', x.gold, 'pvp', x.pvp)), '[]'::jsonb)
  from (
    select * from players where not banned
    order by case when p_by = 'gold' then gold
                  when p_by = 'pvp' then pvp
                  else level::bigint * 1000000000 + xp end desc, id
    limit p_limit
  ) x;
$$;

create or replace function g_rank(p_id bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object('rank', 1 + (
    select count(*) from players o, players me
    where me.id = p_id and not o.banned
      and (o.level > me.level or (o.level = me.level and o.xp > me.xp))));
$$;

-- ---------- золото между игроками (дуэли) ----------

create or replace function g_transfer(p_from bigint, p_to bigint, p_amount bigint)
returns jsonb language plpgsql set search_path = eltar as $$
declare f players;
begin
  if p_amount <= 0 or p_from = p_to then return jsonb_build_object('ok', p_amount = 0); end if;
  -- блокируем в порядке id, чтобы встречные переводы не зашли во взаимоблокировку
  perform 1 from players where id in (p_from, p_to) order by id for update;
  select * into f from players where id = p_from;
  if not found or f.gold < p_amount then return jsonb_build_object('ok', false); end if;
  if not exists (select 1 from players where id = p_to) then return jsonb_build_object('ok', false); end if;
  update players set gold = gold - p_amount, version = version + 1 where id = p_from;
  update players set gold = gold + p_amount, version = version + 1 where id = p_to;
  return jsonb_build_object('ok', true);
end $$;

-- ---------- гильдии ----------

create or replace function g_guild_create(p_leader bigint, p_name text, p_cost bigint, p_min_level integer)
returns jsonb language plpgsql set search_path = eltar as $$
declare p players; g guilds;
begin
  select * into p from players where id = p_leader for update;
  if not found then raise exception 'NO_PLAYER'; end if;
  if p.guild_id is not null then raise exception 'IN_GUILD'; end if;
  if p.level < p_min_level then raise exception 'LOW_LEVEL'; end if;
  if p.gold < p_cost then raise exception 'NO_GOLD'; end if;
  if exists (select 1 from guilds where lower(name) = lower(p_name)) then raise exception 'NAME_TAKEN'; end if;
  insert into guilds (name, leader) values (p_name, p_leader) returning * into g;
  update players set gold = gold - p_cost, guild_id = g.id, version = version + 1 where id = p_leader;
  return to_jsonb(g);
end $$;

create or replace function g_guild_join(p_player bigint, p_name text, p_base_cap integer, p_cap_per_level integer)
returns jsonb language plpgsql set search_path = eltar as $$
declare p players; g guilds; cnt integer;
begin
  select * into p from players where id = p_player for update;
  if not found then raise exception 'NO_PLAYER'; end if;
  if p.guild_id is not null then raise exception 'IN_GUILD'; end if;
  select * into g from guilds where lower(name) = lower(p_name) for update;
  if not found then raise exception 'NO_GUILD'; end if;
  select count(*) into cnt from players where guild_id = g.id;
  if cnt >= p_base_cap + p_cap_per_level * (g.level - 1) then raise exception 'GUILD_FULL'; end if;
  update players set guild_id = g.id, version = version + 1 where id = p_player;
  return to_jsonb(g);
end $$;

create or replace function g_guild_leave(p_player bigint)
returns jsonb language plpgsql set search_path = eltar as $$
declare p players; g guilds; heir bigint;
begin
  select * into p from players where id = p_player for update;
  if not found or p.guild_id is null then raise exception 'NO_GUILD'; end if;
  select * into g from guilds where id = p.guild_id for update;
  update players set guild_id = null, version = version + 1 where id = p_player;
  if g.leader = p_player then
    select id into heir from players where guild_id = g.id order by level desc, xp desc, id limit 1;
    if heir is null then
      delete from guilds where id = g.id;
      return jsonb_build_object('disbanded', true, 'name', g.name);
    end if;
    update guilds set leader = heir where id = g.id;
    return jsonb_build_object('disbanded', false, 'name', g.name, 'new_leader', heir);
  end if;
  return jsonb_build_object('disbanded', false, 'name', g.name);
end $$;

create or replace function g_guild_kick(p_leader bigint, p_target bigint)
returns jsonb language plpgsql set search_path = eltar as $$
declare g guilds;
begin
  if p_leader = p_target then raise exception 'SELF'; end if;
  select g2.* into g from guilds g2 join players p on p.guild_id = g2.id
  where p.id = p_leader for update of g2;
  if not found then raise exception 'NO_GUILD'; end if;
  if g.leader <> p_leader then raise exception 'NOT_LEADER'; end if;
  update players set guild_id = null, version = version + 1 where id = p_target and guild_id = g.id;
  if not found then raise exception 'NOT_MEMBER'; end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function g_guild_info(p_guild bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select to_jsonb(g) || jsonb_build_object(
    'members_count', (select count(*) from players where guild_id = g.id),
    'power', (select coalesce(sum(level), 0) from players where guild_id = g.id),
    'members', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'level', m.level, 'cls', m.cls)
                                          order by m.level desc, m.xp desc), '[]'::jsonb)
                from (select * from players where guild_id = g.id order by level desc, xp desc limit 15) m))
  from guilds g where g.id = p_guild;
$$;

create or replace function g_guild_donate(p_player bigint, p_amount bigint)
returns jsonb language plpgsql set search_path = eltar as $$
declare p players; t bigint;
begin
  if p_amount <= 0 then raise exception 'BAD_AMOUNT'; end if;
  select * into p from players where id = p_player for update;
  if not found or p.guild_id is null then raise exception 'NO_GUILD'; end if;
  if p.gold < p_amount then raise exception 'NO_GOLD'; end if;
  update players set gold = gold - p_amount, version = version + 1 where id = p_player;
  update guilds set treasury = treasury + p_amount where id = p.guild_id returning treasury into t;
  return jsonb_build_object('treasury', t, 'gold', p.gold - p_amount);
end $$;

create or replace function g_guild_upgrade(p_player bigint, p_cost_per_level bigint, p_max_level integer)
returns jsonb language plpgsql set search_path = eltar as $$
declare g guilds; cost bigint;
begin
  select g2.* into g from guilds g2 join players p on p.guild_id = g2.id
  where p.id = p_player for update of g2;
  if not found then raise exception 'NO_GUILD'; end if;
  if g.leader <> p_player then raise exception 'NOT_LEADER'; end if;
  if g.level >= p_max_level then raise exception 'MAX_LEVEL'; end if;
  cost := g.level * p_cost_per_level;
  if g.treasury < cost then raise exception 'NO_TREASURY'; end if;
  update guilds set treasury = treasury - cost, level = level + 1 where id = g.id;
  return jsonb_build_object('level', g.level + 1, 'treasury', g.treasury - cost, 'cost', cost);
end $$;

create or replace function g_guild_top(p_limit integer)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(x order by (x->>'level')::int desc, (x->>'power')::int desc), '[]'::jsonb)
  from (
    select jsonb_build_object('id', g.id, 'name', g.name, 'level', g.level,
             'members', count(p.id), 'power', coalesce(sum(p.level), 0)) x
    from guilds g left join players p on p.guild_id = g.id
    group by g.id
    order by g.level desc, coalesce(sum(p.level), 0) desc
    limit p_limit
  ) s;
$$;

-- ---------- дуэли ----------

create or replace function g_duel_create(p_peer bigint, p_challenger bigint, p_target bigint, p_stake integer)
returns jsonb language plpgsql set search_path = eltar as $$
declare d duels;
begin
  update duels set status = 'expired'
  where challenger = p_challenger and status = 'open';
  insert into duels (peer_id, challenger, target, stake) values (p_peer, p_challenger, p_target, p_stake)
  returning * into d;
  return to_jsonb(d);
end $$;

-- Ответ на вызов. Принять или отказаться может только вызванный; вызов живёт 5 минут.
create or replace function g_duel_answer(p_id bigint, p_user bigint, p_accept boolean)
returns jsonb language plpgsql set search_path = eltar as $$
declare d duels;
begin
  select * into d from duels where id = p_id for update;
  if not found then raise exception 'NO_DUEL'; end if;
  if d.target <> p_user then raise exception 'NOT_YOURS'; end if;
  if d.status <> 'open' then raise exception 'CLOSED'; end if;
  if d.created_at < now() - interval '5 minutes' then
    update duels set status = 'expired' where id = d.id;
    raise exception 'EXPIRED';
  end if;
  update duels set status = case when p_accept then 'accepted' else 'declined' end where id = d.id
  returning * into d;
  return to_jsonb(d);
end $$;

-- ---------- служебное ----------

create or replace function g_claim_event(p_event text)
returns jsonb language plpgsql set search_path = eltar as $$
begin
  insert into events (event_id) values (p_event);
  return jsonb_build_object('new', true);
exception when unique_violation then
  return jsonb_build_object('new', false);
end $$;

create or replace function g_cleanup()
returns jsonb language sql set search_path = eltar as $$
  delete from events where created_at < now() - interval '3 days';
  update duels set status = 'expired' where status = 'open' and created_at < now() - interval '5 minutes';
  delete from duels where created_at < now() - interval '7 days';
  select jsonb_build_object('ok', true);
$$;

create or replace function g_admin_give(p_id bigint, p_gold bigint, p_gems integer)
returns jsonb language sql set search_path = eltar as $$
  update players set gold = greatest(0, gold + p_gold), gems = greatest(0, gems + p_gems), version = version + 1
  where id = p_id
  returning jsonb_build_object('gold', gold, 'gems', gems);
$$;

create or replace function g_admin_ban(p_id bigint, p_banned boolean)
returns jsonb language sql set search_path = eltar as $$
  update players set banned = p_banned, version = version + 1 where id = p_id
  returning jsonb_build_object('ok', true);
$$;

create or replace function g_is_admin(p_id bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object('admin', exists (select 1 from bot_admins where vk_id = p_id));
$$;

create or replace function g_stats()
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object(
    'players', (select count(*) from players),
    'active_day', (select count(*) from players where last_seen > now() - interval '1 day'),
    'new_day', (select count(*) from players where created_at > now() - interval '1 day'),
    'guilds', (select count(*) from guilds),
    'gold_total', (select coalesce(sum(gold), 0) from players),
    'max_level', (select coalesce(max(level), 0) from players));
$$;

-- Функции не должны вызываться из публичного REST API (anon/authenticated).
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p
           join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'eltar' and p.proname like 'g\_%'
  loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke all on function %s from anon, authenticated', f.sig);
    end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then
      execute format('grant execute on function %s to service_role', f.sig);
    end if;
  end loop;
end $$;

reset search_path;
