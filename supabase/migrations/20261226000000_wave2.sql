-- Вторая волна: конкурс «Первопроходец», войны и страж гильдий, подземелья и турниры (лобби),
-- капча, журнал модерации, график активности, служебные отметки, ежедневная копия игроков.
-- Файл можно применять повторно. Всё в схеме eltar, доступ только у service_role.
create schema if not exists eltar;
set search_path = eltar;

-- ---------- служебные отметки ----------
create table if not exists kv (
  key         text primary key,
  value       text not null,
  updated_at  timestamptz not null default now()
);
alter table kv enable row level security;

create or replace function g_kv_get(p_key text)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object('v', value) from kv where key = p_key;
$$;

create or replace function g_kv_set(p_key text, p_value text)
returns jsonb language sql set search_path = eltar as $$
  insert into kv (key, value) values (p_key, p_value)
  on conflict (key) do update set value = p_value, updated_at = now();
  select jsonb_build_object('ok', true);
$$;

create or replace function g_errors_since(p_minutes integer)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object('n', count(*)) from errors where at > now() - make_interval(mins => p_minutes);
$$;

-- ---------- конкурс «Первопроходец» ----------
create table if not exists pioneers (
  player_id  bigint primary key,
  rank       integer not null unique,
  at         timestamptz not null default now()
);
alter table pioneers enable row level security;

create or replace function g_pioneer(p_id bigint, p_places integer)
returns jsonb language plpgsql set search_path = eltar as $$
declare r integer;
begin
  lock table pioneers in exclusive mode;
  select rank into r from pioneers where player_id = p_id;
  if found then return jsonb_build_object('rank', r); end if;
  select count(*) + 1 into r from pioneers;
  if r > p_places then return null; end if;
  insert into pioneers (player_id, rank) values (p_id, r);
  return jsonb_build_object('rank', r);
end $$;

create or replace function g_pioneers()
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(jsonb_build_object('rank', x.rank, 'id', x.player_id, 'name', p.name) order by x.rank), '[]'::jsonb)
  from pioneers x join players p on p.id = x.player_id;
$$;

-- ---------- война гильдий ----------
alter table guilds add column if not exists wp integer not null default 0;
alter table guilds add column if not exists wk integer not null default 0;
alter table guilds add column if not exists gb_hp bigint;
alter table guilds add column if not exists gb_max bigint;
alter table guilds add column if not exists gb_wk integer not null default 0;

create or replace function g_guild_points(p_guild bigint, p_pts integer, p_wk integer)
returns jsonb language sql set search_path = eltar as $$
  update guilds set wp = case when wk = p_wk then wp + p_pts else p_pts end, wk = p_wk where id = p_guild;
  select jsonb_build_object('ok', true);
$$;

create or replace function g_guild_week_top(p_wk integer, p_limit integer)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'level', level, 'wp', wp) order by wp desc, id), '[]'::jsonb)
  from (select * from guilds where wk = p_wk and wp > 0 order by wp desc, id limit p_limit) g;
$$;

create table if not exists guild_weeks_closed (
  wk         integer primary key,
  closed_at  timestamptz not null default now()
);
alter table guild_weeks_closed enable row level security;

-- Закрыть неделю один раз: призёрам кристаллы каждому участнику и золото в казну.
create or replace function g_guild_week_close(p_wk integer, p_gems jsonb, p_treasury jsonb)
returns jsonb language plpgsql set search_path = eltar as $$
declare g record; n integer := 0; out jsonb := '[]'::jsonb; ids jsonb;
begin
  insert into guild_weeks_closed (wk) values (p_wk) on conflict do nothing;
  if not found then return null; end if;
  for g in select * from guilds where wk = p_wk and wp > 0 order by wp desc, id limit jsonb_array_length(p_gems) loop
    n := n + 1;
    update guilds set treasury = treasury + (p_treasury->>(n - 1))::bigint where id = g.id;
    select coalesce(jsonb_agg(id), '[]'::jsonb) into ids from players where guild_id = g.id and not banned;
    update players set gems = gems + (p_gems->>(n - 1))::int, version = version + 1 where guild_id = g.id and not banned;
    out := out || jsonb_build_object('id', g.id, 'name', g.name, 'rank', n, 'wp', g.wp, 'peer_id', g.peer_id, 'members', ids);
  end loop;
  return out;
end $$;

-- ---------- страж гильдии ----------
create table if not exists guild_boss_hits (
  guild_id   bigint not null,
  wk         integer not null,
  player_id  bigint not null,
  dmg        bigint not null default 0,
  primary key (guild_id, wk, player_id)
);
alter table guild_boss_hits enable row level security;

create or replace function g_gboss_state(p_guild bigint, p_wk integer, p_player bigint, p_hp_per integer)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object(
    'max_hp', case when g.gb_wk = p_wk then g.gb_max else greatest(1, (select count(*) from players where guild_id = g.id)) * p_hp_per end,
    'hp', case when g.gb_wk = p_wk then g.gb_hp else greatest(1, (select count(*) from players where guild_id = g.id)) * p_hp_per end,
    'my', coalesce((select dmg from guild_boss_hits h where h.guild_id = g.id and h.wk = p_wk and h.player_id = p_player), 0),
    'top', (select coalesce(jsonb_agg(jsonb_build_object('name', p.name, 'dmg', h.dmg) order by h.dmg desc), '[]'::jsonb)
            from (select * from guild_boss_hits h where h.guild_id = g.id and h.wk = p_wk order by dmg desc limit 5) h
            join players p on p.id = h.player_id))
  from guilds g where g.id = p_guild;
$$;

-- Удар по стражу: атомарно, новый страж каждую неделю. При победе - награда всем, кто бил.
create or replace function g_gboss_hit(p_player bigint, p_dmg bigint, p_wk integer, p_hp_per integer,
                                       p_gold integer, p_gems integer, p_treasury integer)
returns jsonb language plpgsql set search_path = eltar as $$
declare g guilds; dealt bigint; members integer; n integer := 0;
begin
  select g2.* into g from guilds g2 join players p on p.guild_id = g2.id where p.id = p_player for update of g2;
  if not found then raise exception 'NO_GUILD'; end if;
  if g.gb_wk <> p_wk or g.gb_hp is null then
    select greatest(1, count(*)) into members from players where guild_id = g.id;
    update guilds set gb_wk = p_wk, gb_max = members * p_hp_per, gb_hp = members * p_hp_per where id = g.id returning * into g;
  end if;
  if g.gb_hp <= 0 then raise exception 'GB_DEAD'; end if;
  dealt := least(g.gb_hp, greatest(1, p_dmg));
  update guilds set gb_hp = gb_hp - dealt where id = g.id returning * into g;
  insert into guild_boss_hits (guild_id, wk, player_id, dmg) values (g.id, p_wk, p_player, dealt)
  on conflict (guild_id, wk, player_id) do update set dmg = guild_boss_hits.dmg + dealt;
  if g.gb_hp <= 0 then
    update guilds set treasury = treasury + p_treasury where id = g.id;
    update players set gold = gold + p_gold, gems = gems + p_gems,
      data = jsonb_set(data, '{c}', coalesce(data->'c', '{}'::jsonb) || jsonb_build_object('gbossWin', coalesce((data->'c'->>'gbossWin')::int, 0) + 1)),
      version = version + 1
    where id in (select player_id from guild_boss_hits where guild_id = g.id and wk = p_wk);
    get diagnostics n = row_count;
  end if;
  return jsonb_build_object('dealt', dealt, 'hp', g.gb_hp, 'killed_now', g.gb_hp <= 0, 'hitters', n);
end $$;

-- ---------- лобби подземелий и турниров ----------
create table if not exists parties (
  id          bigserial primary key,
  peer_id     bigint not null,
  kind        text not null check (kind in ('dungeon', 'tour')),
  leader      bigint not null,
  members     jsonb not null default '[]'::jsonb,
  fee         integer not null default 0,
  status      text not null default 'open' check (status in ('open', 'done', 'cancel')),
  created_at  timestamptz not null default now()
);
create index if not exists parties_open_idx on parties (peer_id, kind) where status = 'open';
alter table parties enable row level security;

create or replace function g_party_open(p_peer bigint, p_kind text, p_leader bigint, p_fee integer, p_age_min integer)
returns jsonb language plpgsql set search_path = eltar as $$
declare x parties;
begin
  update parties set status = 'cancel'
  where peer_id = p_peer and kind = p_kind and status = 'open' and created_at < now() - make_interval(mins => p_age_min);
  if exists (select 1 from parties where peer_id = p_peer and kind = p_kind and status = 'open') then raise exception 'PARTY_EXISTS'; end if;
  insert into parties (peer_id, kind, leader, members, fee) values (p_peer, p_kind, p_leader, jsonb_build_array(p_leader), p_fee)
  returning * into x;
  return to_jsonb(x);
end $$;

create or replace function g_party_get(p_id bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select to_jsonb(x) from parties x where id = p_id;
$$;

create or replace function g_party_join(p_id bigint, p_player bigint, p_max integer, p_age_min integer)
returns jsonb language plpgsql set search_path = eltar as $$
declare x parties;
begin
  select * into x from parties where id = p_id for update;
  if not found or x.status <> 'open' or x.created_at < now() - make_interval(mins => p_age_min) then raise exception 'PARTY_CLOSED'; end if;
  if x.members @> to_jsonb(p_player) then raise exception 'ALREADY_IN'; end if;
  if jsonb_array_length(x.members) >= p_max then raise exception 'PARTY_FULL'; end if;
  update parties set members = members || to_jsonb(p_player) where id = p_id returning * into x;
  return to_jsonb(x);
end $$;

create or replace function g_party_leave(p_id bigint, p_player bigint)
returns jsonb language plpgsql set search_path = eltar as $$
declare x parties;
begin
  select * into x from parties where id = p_id for update;
  if not found or x.status <> 'open' then raise exception 'PARTY_CLOSED'; end if;
  if not x.members @> to_jsonb(p_player) then raise exception 'NOT_IN_PARTY'; end if;
  update parties set members = coalesce((select jsonb_agg(m) from jsonb_array_elements(members) m where m <> to_jsonb(p_player)), '[]'::jsonb),
    status = case when leader = p_player then 'cancel' else status end
  where id = p_id returning * into x;
  return to_jsonb(x);
end $$;

create or replace function g_party_start(p_id bigint, p_leader bigint, p_min integer)
returns jsonb language plpgsql set search_path = eltar as $$
declare x parties;
begin
  select * into x from parties where id = p_id for update;
  if not found or x.status <> 'open' then raise exception 'PARTY_CLOSED'; end if;
  if x.leader <> p_leader then raise exception 'NOT_PARTY_LEADER'; end if;
  if jsonb_array_length(x.members) < p_min then raise exception 'PARTY_SMALL'; end if;
  update parties set status = 'done' where id = p_id returning * into x;
  return to_jsonb(x);
end $$;

-- ---------- беседы: капча, журнал, график ----------
alter table chats add column if not exists captcha boolean not null default false;

create table if not exists chat_captcha (
  peer_id  bigint not null,
  user_id  bigint not null,
  until    timestamptz not null,
  primary key (peer_id, user_id)
);
create index if not exists chat_captcha_until_idx on chat_captcha (until);
alter table chat_captcha enable row level security;

create table if not exists chat_modlog (
  id       bigserial primary key,
  peer_id  bigint not null,
  at       timestamptz not null default now(),
  actor    bigint not null,
  target   bigint not null,
  action   text not null,
  detail   text not null default ''
);
create index if not exists chat_modlog_peer_idx on chat_modlog (peer_id, id desc);
alter table chat_modlog enable row level security;

create or replace function c_captcha_add(p_peer bigint, p_user bigint, p_minutes integer)
returns jsonb language sql set search_path = eltar as $$
  insert into chat_captcha (peer_id, user_id, until) values (p_peer, p_user, now() + make_interval(mins => p_minutes))
  on conflict (peer_id, user_id) do update set until = excluded.until;
  select jsonb_build_object('ok', true);
$$;

create or replace function c_captcha_pass(p_peer bigint, p_user bigint)
returns jsonb language plpgsql set search_path = eltar as $$
begin
  delete from chat_captcha where peer_id = p_peer and user_id = p_user and until > now();
  return jsonb_build_object('ok', found);
end $$;

-- Просроченные проверки: забираем и удаляем одним запросом (никого не исключим дважды).
create or replace function c_captcha_expired()
returns jsonb language sql set search_path = eltar as $$
  with gone as (delete from chat_captcha where until <= now() returning peer_id, user_id)
  select coalesce(jsonb_agg(jsonb_build_object('peer_id', peer_id, 'user_id', user_id)), '[]'::jsonb) from gone;
$$;

create or replace function c_modlog_add(p_peer bigint, p_actor bigint, p_target bigint, p_action text, p_detail text)
returns jsonb language sql set search_path = eltar as $$
  insert into chat_modlog (peer_id, actor, target, action, detail) values (p_peer, p_actor, p_target, p_action, coalesce(p_detail, ''));
  select jsonb_build_object('ok', true);
$$;

create or replace function c_modlog_list(p_peer bigint, p_limit integer)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(jsonb_build_object('at', at, 'actor', actor, 'target', target, 'action', action, 'detail', detail) order by id desc), '[]'::jsonb)
  from (select * from chat_modlog where peer_id = p_peer order by id desc limit p_limit) x;
$$;

create or replace function c_activity_days(p_peer bigint, p_days integer)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(jsonb_build_object('day', d::date, 'msgs', coalesce(a.msgs, 0)) order by d), '[]'::jsonb)
  from generate_series((((now() at time zone 'UTC') + interval '3 hours')::date - (p_days - 1))::timestamp,
                       (((now() at time zone 'UTC') + interval '3 hours')::date)::timestamp, interval '1 day') d
  left join (select day, sum(msgs)::int msgs from chat_activity where peer_id = p_peer group by day) a on a.day = d::date;
$$;

create or replace function c_on_message(p_peer bigint, p_user bigint)
returns jsonb language plpgsql set search_path = eltar as $$
declare m chat_members; c chats;
begin
  insert into chats (peer_id) values (p_peer) on conflict do nothing;
  insert into chat_members (peer_id, user_id, msgs, last_msg_at, flood_ts, flood_n) values (p_peer, p_user, 1, now(), now(), 1)
  on conflict (peer_id, user_id) do update set msgs = chat_members.msgs + 1, last_msg_at = now(),
    flood_n = case when chat_members.flood_ts > now() - interval '10 seconds' then chat_members.flood_n + 1 else 1 end,
    flood_ts = case when chat_members.flood_ts > now() - interval '10 seconds' then chat_members.flood_ts else now() end
  returning * into m;
  insert into chat_activity (peer_id, user_id, day, msgs)
  values (p_peer, p_user, ((now() at time zone 'UTC') + interval '3 hours')::date, 1)
  on conflict (peer_id, day, user_id) do update set msgs = chat_activity.msgs + 1;
  select * into c from chats where peer_id = p_peer;
  return jsonb_build_object(
    'muted', m.muted_until is not null and m.muted_until > now(),
    'muted_until', m.muted_until, 'banned', m.banned, 'role', m.role,
    'antilink', c.antilink, 'antimat', c.antimat, 'antiflood', c.antiflood, 'flood_n', m.flood_n,
    'quiz', exists (select 1 from chat_quiz q where q.peer_id = p_peer and q.winner is null
                    and q.started_at > now() - interval '120 seconds'),
    'captcha', exists (select 1 from chat_captcha k where k.peer_id = p_peer and k.user_id = p_user and k.until > now()));
end $$;

create or replace function c_chat_set(p_peer bigint, p_key text, p_value text)
returns jsonb language plpgsql set search_path = eltar as $$
begin
  insert into chats (peer_id) values (p_peer) on conflict do nothing;
  if p_key = 'welcome' then update chats set welcome = nullif(p_value, '') where peer_id = p_peer;
  elsif p_key = 'rules' then update chats set rules = nullif(p_value, '') where peer_id = p_peer;
  elsif p_key = 'antilink' then update chats set antilink = p_value = 'on' where peer_id = p_peer;
  elsif p_key = 'antimat' then update chats set antimat = p_value = 'on' where peer_id = p_peer;
  elsif p_key = 'antiflood' then update chats set antiflood = p_value = 'on' where peer_id = p_peer;
  elsif p_key = 'captcha' then update chats set captcha = p_value = 'on' where peer_id = p_peer;
  elsif p_key = 'warn_limit' then update chats set warn_limit = greatest(1, least(10, p_value::int)) where peer_id = p_peer;
  else raise exception 'BAD_KEY';
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- ---------- ежедневная копия игроков (7 дней) ----------
create table if not exists players_backup (
  day   date not null,
  id    bigint not null,
  row   jsonb not null,
  primary key (day, id)
);
alter table players_backup enable row level security;

create or replace function g_backup()
returns jsonb language plpgsql set search_path = eltar as $$
declare d date := ((now() at time zone 'UTC') + interval '3 hours')::date; n integer;
begin
  delete from players_backup where day = d or day < d - 7;
  insert into players_backup (day, id, row) select d, id, to_jsonb(p) from players p;
  get diagnostics n = row_count;
  return jsonb_build_object('day', d, 'players', n);
end $$;

-- ---------- права на функции ----------
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p
           join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'eltar' and (p.proname like 'g\_%' or p.proname like 'c\_%')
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
