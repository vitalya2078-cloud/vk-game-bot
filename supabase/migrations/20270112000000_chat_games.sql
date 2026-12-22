-- Игры беседы: набег (общий враг), охота (добыча дня), клад (карта 3×3) и застава беседы.
set search_path = eltar;

create table if not exists chat_raids (
  id         bigserial primary key,
  peer_id    bigint not null,
  mob        integer not null,
  hp         integer not null,
  max_hp     integer not null,
  weak       integer not null default 0, -- слабое место: 0 сталь, 1 магия, 2 стрелы
  status     text not null default 'active', -- active, won, gone
  started_at timestamptz not null,
  ends_at    timestamptz not null,
  closed_at  timestamptz
);
create unique index if not exists chat_raids_active_idx on chat_raids (peer_id) where status = 'active';
create index if not exists chat_raids_peer_idx on chat_raids (peer_id, started_at desc);
create table if not exists chat_raid_hits (
  raid_id bigint not null references chat_raids(id) on delete cascade,
  user_id bigint not null,
  dmg     integer not null default 0,
  hits    integer not null default 0,
  last_at timestamptz not null,
  primary key (raid_id, user_id)
);
create table if not exists chat_digs (
  id         bigserial primary key,
  peer_id    bigint not null,
  cells      text not null, -- 9 знаков: T клад, C монеты, H травы, O руда, X ловушка, E пусто
  opened     jsonb not null default '{}', -- {"номер клетки": игрок}
  status     text not null default 'active', -- active, done, gone
  started_at timestamptz not null,
  ends_at    timestamptz not null,
  closed_at  timestamptz
);
create unique index if not exists chat_digs_active_idx on chat_digs (peer_id) where status = 'active';
create index if not exists chat_digs_peer_idx on chat_digs (peer_id, started_at desc);
create table if not exists chat_hunts (
  peer_id bigint not null,
  day     date not null,
  user_id bigint not null,
  prey    text not null,
  kg      integer not null,
  primary key (peer_id, day, user_id)
);
create table if not exists chat_hunt_days (
  peer_id bigint not null,
  day     date not null,
  primary key (peer_id, day)
);
alter table chat_raids enable row level security;
alter table chat_raid_hits enable row level security;
alter table chat_digs enable row level security;
alter table chat_hunts enable row level security;
alter table chat_hunt_days enable row level security;
alter table chats add column if not exists fort_xp integer not null default 0;
alter table chats add column if not exists raids_won integer not null default 0;

create or replace function c_raid_json(r chat_raids)
returns jsonb language sql stable set search_path = eltar as $$
  select to_jsonb(r) || jsonb_build_object('hits', coalesce((
    select jsonb_agg(jsonb_build_object('u', h.user_id, 'dmg', h.dmg, 'n', h.hits) order by h.dmg desc, h.user_id)
    from chat_raid_hits h where h.raid_id = r.id), '[]'::jsonb));
$$;

-- Начать набег или вернуть идущий. {wait: секунд} - заставе нужен отдых.
-- Здоровье врага растёт с числом тех, кто писал в беседе за неделю.
create or replace function c_raid_start(
  p_peer bigint, p_mob integer, p_weak integer, p_base integer, p_per integer, p_minutes integer, p_gap integer, p_now timestamptz
)
returns jsonb language plpgsql set search_path = eltar as $$
declare r chat_raids; v_last timestamptz; v_n integer;
begin
  insert into chats (peer_id) values (p_peer) on conflict do nothing;
  perform 1 from chats where peer_id = p_peer for update; -- двое нажали сразу - набег один
  update chat_raids set status = 'gone', closed_at = ends_at where peer_id = p_peer and status = 'active' and ends_at <= p_now;
  select * into r from chat_raids where peer_id = p_peer and status = 'active';
  if found then return c_raid_json(r) || '{"started":false}'::jsonb; end if;
  select max(closed_at) into v_last from chat_raids where peer_id = p_peer;
  if v_last + make_interval(mins => p_gap) > p_now then
    return jsonb_build_object('wait', ceil(extract(epoch from v_last + make_interval(mins => p_gap) - p_now))::int);
  end if;
  select least(20, greatest(1, count(distinct user_id))) into v_n from chat_activity
    where peer_id = p_peer and day > (p_now at time zone 'Europe/Moscow')::date - 7;
  insert into chat_raids (peer_id, mob, hp, max_hp, weak, started_at, ends_at)
    values (p_peer, p_mob, p_base + p_per * v_n, p_base + p_per * v_n, p_weak, p_now, p_now + make_interval(mins => p_minutes))
    returning * into r;
  return c_raid_json(r) || '{"started":true}'::jsonb;
end $$;

-- Удар. Верное слабое место - урон в полтора раза. {wait} - рано, {over} - набег окончен.
create or replace function c_raid_hit(
  p_id bigint, p_peer bigint, p_user bigint, p_dmg integer, p_kind integer, p_cd integer, p_next_weak integer, p_now timestamptz
)
returns jsonb language plpgsql set search_path = eltar as $$
declare r chat_raids; h chat_raid_hits; v_dmg integer; v_good boolean;
begin
  select * into r from chat_raids where id = p_id and peer_id = p_peer for update;
  if not found then return '{"over":true}'::jsonb; end if;
  if r.status = 'active' and r.ends_at <= p_now then
    update chat_raids set status = 'gone', closed_at = ends_at where id = p_id returning * into r;
  end if;
  if r.status <> 'active' then return c_raid_json(r) || '{"over":true}'::jsonb; end if;
  select * into h from chat_raid_hits where raid_id = p_id and user_id = p_user;
  if found and h.last_at + make_interval(secs => p_cd) > p_now then
    return jsonb_build_object('wait', ceil(extract(epoch from h.last_at + make_interval(secs => p_cd) - p_now))::int);
  end if;
  v_good := p_kind = r.weak;
  v_dmg := least(r.hp, greatest(1, case when v_good then round(p_dmg * 1.5)::int else p_dmg end));
  insert into chat_raid_hits as t (raid_id, user_id, dmg, hits, last_at) values (p_id, p_user, v_dmg, 1, p_now)
    on conflict (raid_id, user_id) do update set dmg = t.dmg + excluded.dmg, hits = t.hits + 1, last_at = excluded.last_at;
  update chat_raids set hp = hp - v_dmg, weak = p_next_weak,
      status = case when hp - v_dmg <= 0 then 'won' else status end,
      closed_at = case when hp - v_dmg <= 0 then p_now else closed_at end
    where id = p_id returning * into r;
  return c_raid_json(r) || jsonb_build_object('dealt', v_dmg, 'good', v_good);
end $$;

create or replace function c_dig_start(p_peer bigint, p_cells text, p_minutes integer, p_gap integer, p_now timestamptz)
returns jsonb language plpgsql set search_path = eltar as $$
declare d chat_digs; v_last timestamptz;
begin
  if length(p_cells) <> 9 then raise exception 'BAD_KEY'; end if;
  insert into chats (peer_id) values (p_peer) on conflict do nothing;
  perform 1 from chats where peer_id = p_peer for update;
  update chat_digs set status = 'gone', closed_at = ends_at where peer_id = p_peer and status = 'active' and ends_at <= p_now;
  select * into d from chat_digs where peer_id = p_peer and status = 'active';
  if found then return to_jsonb(d); end if;
  select max(closed_at) into v_last from chat_digs where peer_id = p_peer;
  if v_last + make_interval(mins => p_gap) > p_now then
    return jsonb_build_object('wait', ceil(extract(epoch from v_last + make_interval(mins => p_gap) - p_now))::int);
  end if;
  insert into chat_digs (peer_id, cells, started_at, ends_at)
    values (p_peer, p_cells, p_now, p_now + make_interval(mins => p_minutes)) returning * into d;
  return to_jsonb(d);
end $$;

-- Копнуть клетку: over - карта закрыта, taken - уже раскопано, limit - попытки кончились, иначе got.
create or replace function c_dig_open(p_id bigint, p_peer bigint, p_user bigint, p_cell integer, p_max integer, p_now timestamptz)
returns jsonb language plpgsql set search_path = eltar as $$
declare d chat_digs; v_mine integer; v_got text;
begin
  if p_cell not between 0 and 8 then raise exception 'BAD_KEY'; end if;
  select * into d from chat_digs where id = p_id and peer_id = p_peer for update;
  if not found or d.status <> 'active' or d.ends_at <= p_now then return '{"over":true}'::jsonb; end if;
  if d.opened ? p_cell::text then return '{"taken":true}'::jsonb; end if;
  select count(*) into v_mine from jsonb_each_text(d.opened) e where e.value = p_user::text;
  if v_mine >= p_max then return '{"limit":true}'::jsonb; end if;
  v_got := substr(d.cells, p_cell + 1, 1);
  update chat_digs set opened = opened || jsonb_build_object(p_cell::text, p_user),
      status = case when v_got = 'T' then 'done' else status end,
      closed_at = case when v_got = 'T' then p_now else closed_at end
    where id = p_id returning * into d;
  return to_jsonb(d) || jsonb_build_object('got', v_got, 'left', p_max - v_mine - 1);
end $$;

-- Лучшая добыча игрока за день; пустой prey - только посмотреть. Ответ: топ дня.
create or replace function c_hunt_add(p_peer bigint, p_day date, p_user bigint, p_prey text, p_kg integer)
returns jsonb language plpgsql set search_path = eltar as $$
begin
  if p_prey <> '' then
    insert into chat_hunts as t (peer_id, day, user_id, prey, kg) values (p_peer, p_day, p_user, p_prey, p_kg)
      on conflict (peer_id, day, user_id) do update set prey = excluded.prey, kg = excluded.kg where excluded.kg > t.kg;
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('u', x.user_id, 'prey', x.prey, 'kg', x.kg) order by x.kg desc, x.user_id)
    from (select * from chat_hunts where peer_id = p_peer and day = p_day order by kg desc, user_id limit 5) x), '[]'::jsonb);
end $$;

-- Победитель последнего прошедшего дня охоты, один раз; приз - если охотились хотя бы двое.
create or replace function c_hunt_prize(p_peer bigint, p_day date)
returns jsonb language plpgsql set search_path = eltar as $$
declare v_day date; v_n integer;
begin
  select max(day) into v_day from chat_hunts where peer_id = p_peer and day < p_day;
  if v_day is null then return null; end if;
  insert into chat_hunt_days (peer_id, day) values (p_peer, v_day) on conflict do nothing;
  if not found then return null; end if;
  select count(*) into v_n from chat_hunts where peer_id = p_peer and day = v_day;
  if v_n < 2 then return null; end if;
  return (select jsonb_build_object('u', user_id, 'prey', prey, 'kg', kg) from chat_hunts
    where peer_id = p_peer and day = v_day order by kg desc, user_id limit 1);
end $$;

create or replace function c_fort_add(p_peer bigint, p_xp integer, p_won integer default 0)
returns integer language sql set search_path = eltar as $$
  update chats set fort_xp = fort_xp + p_xp, raids_won = raids_won + p_won where peer_id = p_peer returning fort_xp;
$$;

-- Защитники недели: урон в набегах за 7 дней.
create or replace function c_fort_top(p_peer bigint, p_now timestamptz)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(jsonb_build_object('u', x.user_id, 'dmg', x.dmg) order by x.dmg desc, x.user_id), '[]'::jsonb)
  from (select h.user_id, sum(h.dmg)::int dmg from chat_raid_hits h join chat_raids r on r.id = h.raid_id
    where r.peer_id = p_peer and r.started_at > p_now - interval '7 days'
    group by h.user_id order by 2 desc, 1 limit 5) x;
$$;

-- Доступ к функциям - только сервисной роли (функция бота).
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'eltar' and (p.proname like 'c\_raid\_%' or p.proname like 'c\_dig\_%' or p.proname like 'c\_hunt\_%' or p.proname like 'c\_fort\_%')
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
