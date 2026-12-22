-- Жизнь беседы: постройки заставы, игры с ходами (слова, тень), война за земли, итоги недели.
set search_path = eltar;

-- ---------- постройки ----------
alter table chats add column if not exists build jsonb not null default '{}';

-- Построить или улучшить за счёт казны. ok / reason: level - уже другой уровень, fort - мала застава, bank - не хватает.
create or replace function c_build_up(
  p_peer bigint, p_user bigint, p_key text, p_from integer, p_gold bigint, p_ore bigint, p_fort integer, p_day date, p_now timestamptz
)
returns jsonb language plpgsql set search_path = eltar as $$
declare c chats;
begin
  if p_key not in ('tower', 'camp', 'mine', 'wall') then raise exception 'BAD_KEY'; end if;
  select * into c from chats where peer_id = p_peer for update;
  if not found or coalesce((c.build->>p_key)::int, 0) <> p_from then return '{"ok":false,"reason":"level"}'::jsonb; end if;
  if c.fort_xp < p_fort then return '{"ok":false,"reason":"fort"}'::jsonb; end if;
  if c.bank_gold < p_gold or c.bank_ore < p_ore then return '{"ok":false,"reason":"bank"}'::jsonb; end if;
  update chats set bank_gold = bank_gold - p_gold, bank_ore = bank_ore - p_ore,
    build = build || jsonb_build_object(p_key, p_from + 1) where peer_id = p_peer;
  insert into chat_bank_log (peer_id, user_id, kind, res, n, day, at)
    values (p_peer, p_user, 'build', 'gold', p_gold, p_day, p_now), (p_peer, p_user, 'build', 'ore', p_ore, p_day, p_now);
  return '{"ok":true}'::jsonb;
end $$;

-- ---------- игры с ходами: правила в коде бота, здесь только состояние с защитой от гонок ----------
create table if not exists chat_tables (
  id      bigserial primary key,
  peer_id bigint not null,
  kind    text not null, -- word, shadow
  state   jsonb not null,
  version integer not null default 1,
  status  text not null default 'active', -- active, done
  until   timestamptz not null
);
create unique index if not exists chat_tables_active_idx on chat_tables (peer_id, kind) where status = 'active';
create index if not exists chat_tables_due_idx on chat_tables (until) where status = 'active';
alter table chat_tables enable row level security;

create or replace function c_tbl_open(p_peer bigint, p_kind text, p_state jsonb, p_until timestamptz)
returns jsonb language plpgsql set search_path = eltar as $$
declare t chat_tables;
begin
  insert into chats (peer_id) values (p_peer) on conflict do nothing;
  insert into chat_tables (peer_id, kind, state, until) values (p_peer, p_kind, p_state, p_until)
    on conflict (peer_id, kind) where status = 'active' do nothing returning * into t;
  if found then return to_jsonb(t) || '{"started":true}'::jsonb; end if;
  select * into t from chat_tables where peer_id = p_peer and kind = p_kind and status = 'active';
  return to_jsonb(t);
end $$;

create or replace function c_tbl_get(p_peer bigint, p_kind text)
returns jsonb language sql stable set search_path = eltar as $$
  select to_jsonb(t) from chat_tables t where peer_id = p_peer and kind = p_kind and status = 'active';
$$;

-- Записать ход; false - кто-то успел раньше, перечитать и повторить.
create or replace function c_tbl_save(p_id bigint, p_version integer, p_state jsonb, p_done boolean, p_until timestamptz)
returns boolean language plpgsql set search_path = eltar as $$
begin
  update chat_tables set state = p_state, version = version + 1, until = p_until,
    status = case when p_done then 'done' else status end
    where id = p_id and version = p_version and status = 'active';
  return found;
end $$;

create or replace function c_tbl_due(p_now timestamptz)
returns jsonb language plpgsql set search_path = eltar as $$
begin
  delete from chat_tables where status = 'done' and until < p_now - interval '7 days';
  return (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from (
    select * from chat_tables where status = 'active' and until <= p_now order by until limit 20) t);
end $$;

-- ---------- война за земли ----------
create table if not exists chat_lands (
  land    integer primary key,
  peer_id bigint,            -- чья земля, null - ничья
  hp      integer not null,
  max_hp  integer not null,
  taken_at timestamptz,
  safe_until timestamptz,    -- после захвата земля отдыхает
  paid    date               -- за какой день выплачен доход
);
create table if not exists chat_land_hits (
  land    integer not null references chat_lands(land) on delete cascade,
  peer_id bigint not null,
  dmg     integer not null default 0,
  primary key (land, peer_id)
);
create table if not exists chat_land_tries (
  day     date not null,
  user_id bigint not null,
  n       integer not null default 0,
  primary key (day, user_id)
);
alter table chat_lands enable row level security;
alter table chat_land_hits enable row level security;
alter table chat_land_tries enable row level security;
insert into chat_lands (land, hp, max_hp) select g, 600, 600 from generate_series(0, 5) g on conflict do nothing;

create or replace function c_land_list(p_user bigint, p_day date)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object(
    'tries', coalesce((select n from chat_land_tries where day = p_day and user_id = p_user), 0),
    'lands', (select jsonb_agg(to_jsonb(l) || jsonb_build_object('title', c.title, 'title_ts', c.title_ts, 'hidden', coalesce(c.hidden, false)) order by l.land)
      from chat_lands l left join chats c on c.peer_id = l.peer_id));
$$;

-- Удар по чужой земле или починка своей. Ответ: limit, safe, cap, ally, full - нельзя; fixed - починено;
-- dealt - урон, taken - беседа, которой досталась земля, prev - прежний хозяин.
create or replace function c_land_hit(
  p_land integer, p_peer bigint, p_user bigint, p_dmg integer, p_tries integer, p_day date, p_cap integer, p_base integer, p_safe_hours integer, p_now timestamptz
)
returns jsonb language plpgsql set search_path = eltar as $$
declare l chat_lands; v_n integer; v_dmg integer; v_win bigint; v_wall integer; v_union bigint;
begin
  perform 1 from chat_lands order by land for update; -- шесть строк: захваты идут строго по очереди
  select * into l from chat_lands where land = p_land;
  if not found then raise exception 'BAD_KEY'; end if;
  select n into v_n from chat_land_tries where day = p_day and user_id = p_user;
  if coalesce(v_n, 0) >= p_tries then return '{"limit":true}'::jsonb; end if;
  if l.peer_id = p_peer then
    if l.hp >= l.max_hp then return '{"full":true}'::jsonb; end if;
    v_dmg := least(p_dmg, l.max_hp - l.hp);
    update chat_lands set hp = hp + v_dmg where land = p_land returning * into l;
  else
    if l.safe_until > p_now then
      return jsonb_build_object('safe', ceil(extract(epoch from l.safe_until - p_now))::int);
    end if;
    if (select count(*) from chat_lands where peer_id = p_peer) >= p_cap then return '{"cap":true}'::jsonb; end if;
    select union_id into v_union from chat_union_chats where peer_id = p_peer;
    if v_union is not null and exists (select 1 from chat_union_chats where peer_id = l.peer_id and union_id = v_union) then
      return '{"ally":true}'::jsonb;
    end if;
    v_dmg := least(p_dmg, l.hp);
    insert into chat_land_hits as t (land, peer_id, dmg) values (p_land, p_peer, v_dmg)
      on conflict (land, peer_id) do update set dmg = t.dmg + excluded.dmg;
    update chat_lands set hp = hp - v_dmg where land = p_land returning * into l;
  end if;
  insert into chat_land_tries as t (day, user_id, n) values (p_day, p_user, 1) on conflict (day, user_id) do update set n = t.n + 1;
  if l.peer_id = p_peer then
    return to_jsonb(l) || jsonb_build_object('fixed', v_dmg, 'left', p_tries - coalesce(v_n, 0) - 1);
  end if;
  if l.hp > 0 then
    return to_jsonb(l) || jsonb_build_object('dealt', v_dmg, 'left', p_tries - coalesce(v_n, 0) - 1);
  end if;
  -- земля достаётся беседе с наибольшим уроном, у которой ещё есть место
  select h.peer_id into v_win from chat_land_hits h
    where h.land = p_land and (select count(*) from chat_lands x where x.peer_id = h.peer_id) < p_cap
    order by h.dmg desc, h.peer_id limit 1;
  v_win := coalesce(v_win, p_peer);
  select coalesce((build->>'wall')::int, 0) into v_wall from chats where peer_id = v_win;
  delete from chat_land_hits where land = p_land;
  delete from chat_land_tries where day < p_day - 7;
  update chat_lands set peer_id = v_win, hp = round(p_base * (1 + 0.1 * coalesce(v_wall, 0))), max_hp = round(p_base * (1 + 0.1 * coalesce(v_wall, 0))),
    taken_at = p_now, safe_until = p_now + make_interval(hours => p_safe_hours), paid = p_day where land = p_land;
  return (select to_jsonb(x) from chat_lands x where land = p_land)
    || jsonb_build_object('dealt', v_dmg, 'taken', v_win, 'prev', l.peer_id, 'left', p_tries - coalesce(v_n, 0) - 1);
end $$;

-- Доход хозяевам: раз в сутки за каждую землю, которую держат со вчерашнего дня.
create or replace function c_land_pay(p_n integer, p_day date, p_now timestamptz)
returns integer language plpgsql set search_path = eltar as $$
declare v integer;
begin
  with d as (
    update chat_lands set paid = p_day where peer_id is not null and (paid is null or paid < p_day) returning peer_id
  ), s as (select peer_id, count(*) * p_n as n from d group by peer_id),
  u as (update chats c set bank_gold = bank_gold + s.n from s where c.peer_id = s.peer_id returning c.peer_id, s.n),
  l as (insert into chat_bank_log (peer_id, kind, res, n, day, at) select peer_id, 'land', 'gold', n, p_day, p_now from u returning 1)
  select count(*) into v from l;
  return v;
end $$;

-- ---------- итоги недели ----------
create or replace function c_week_report(p_peer bigint, p_from date, p_to date)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object(
    'msgs', coalesce((select sum(msgs) from chat_activity where peer_id = p_peer and day >= p_from and day < p_to), 0),
    'prev', coalesce((select sum(msgs) from chat_activity where peer_id = p_peer and day >= p_from - 7 and day < p_from), 0),
    'users', (select count(distinct user_id) from chat_activity where peer_id = p_peer and day >= p_from and day < p_to),
    'top', coalesce((select jsonb_agg(jsonb_build_object('u', q.user_id, 'n', q.n) order by q.n desc, q.user_id) from (
      select user_id, sum(msgs)::int n from chat_activity where peer_id = p_peer and day >= p_from and day < p_to group by 1 order by 2 desc, 1 limit 3) q), '[]'::jsonb),
    'raids', (select count(*) from chat_raids where peer_id = p_peer and status = 'won' and (closed_at at time zone 'Europe/Moscow')::date >= p_from and (closed_at at time zone 'Europe/Moscow')::date < p_to),
    'digs', (select count(*) from chat_digs where peer_id = p_peer and status = 'done' and (closed_at at time zone 'Europe/Moscow')::date >= p_from and (closed_at at time zone 'Europe/Moscow')::date < p_to),
    'def', (select jsonb_build_object('u', h.user_id, 'n', sum(h.dmg)) from chat_raid_hits h join chat_raids r on r.id = h.raid_id
      where r.peer_id = p_peer and (r.started_at at time zone 'Europe/Moscow')::date >= p_from and (r.started_at at time zone 'Europe/Moscow')::date < p_to group by h.user_id order by sum(h.dmg) desc, h.user_id limit 1),
    'hunt', (select jsonb_build_object('u', user_id, 'prey', prey, 'kg', kg) from chat_hunts
      where peer_id = p_peer and day >= p_from and day < p_to order by kg desc, user_id limit 1),
    'lands', (select count(*) from chat_lands where peer_id = p_peer),
    'fort', coalesce((select fort_xp from chats where peer_id = p_peer), 0));
$$;

-- Кому слать итоги сами: в беседе говорили и не выключили.
create or replace function c_week_due(p_from date, p_to date, p_min integer)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(q.peer_id), '[]'::jsonb) from (
    select a.peer_id from chat_activity a join chats c on c.peer_id = a.peer_id
    where a.day >= p_from and a.day < p_to and coalesce((c.ext->>'weekly')::boolean, true)
    group by a.peer_id having sum(a.msgs) >= p_min order by sum(a.msgs) desc limit 200) q;
$$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'eltar' and (p.proname like 'c\_build\_%' or p.proname like 'c\_tbl\_%' or p.proname like 'c\_land\_%' or p.proname like 'c\_week\_%')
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
