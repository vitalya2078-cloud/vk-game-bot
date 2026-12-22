-- Удержание для утренней сводки: в какие дни (по Москве) человек сам нажимал или писал боту. Автобой заходом не считается.
set search_path = eltar;

create table if not exists visits (
  day       date not null,
  player_id bigint not null,
  primary key (player_id, day)
);
create index if not exists visits_day on visits (day);
alter table visits enable row level security;

-- прошлые дни: создание героя и последние заходы из ночных копий (приблизительно)
insert into visits (day, player_id)
  select (created_at at time zone 'Europe/Moscow')::date, id from players
  union select (last_seen at time zone 'Europe/Moscow')::date, id from players
  union select ((row->>'last_seen')::timestamptz at time zone 'Europe/Moscow')::date, id from players_backup where row->>'last_seen' is not null
  on conflict do nothing;

-- p_dm: в личке отмечаем всех, в беседе - только тех, у кого есть герой
create or replace function g_visit(p_player bigint, p_day date, p_dm boolean)
returns jsonb language plpgsql set search_path = eltar as $$
begin
  if not p_dm and not exists (select 1 from players where id = p_player) then return jsonb_build_object('ok', false); end if;
  insert into visits (day, player_id) values (p_day, p_player) on conflict do nothing;
  return jsonb_build_object('ok', true);
end $$;

-- Сегодня ещё не закончилось, поэтому берём только тех, у кого нужный день уже прошёл целиком.
create or replace function g_retention(p_today date)
returns jsonb language plpgsql set search_path = eltar as $$
declare r jsonb;
begin
  delete from visits where day < p_today - 120;
  with h as (
    select p.id, p.level, p.data, (p.created_at at time zone 'Europe/Moscow')::date as d,
      (select max(v.day) from visits v where v.player_id = p.id) as last
    from players p where not p.banned and coalesce(p.data->>'nl', '') <> 'true'
  ), m as (select * from h where d >= p_today - 28 and d < p_today),
  d1 as (select exists (select 1 from visits v where v.player_id = h.id and v.day = h.d + 1) as back from h where d between p_today - 29 and p_today - 2),
  d7 as (select exists (select 1 from visits v where v.player_id = h.id and v.day between h.d + 7 and p_today - 1) as back from h where d between p_today - 35 and p_today - 8)
  select jsonb_build_object(
    'd1', (select jsonb_build_object('n', count(*), 'back', count(*) filter (where back)) from d1),
    'd7', (select jsonb_build_object('n', count(*), 'back', count(*) filter (where back)) from d7),
    'new', (select count(*) from m),
    'won', (select count(*) from m where coalesce((data->>'wins')::int, 0) > 0),
    'lvl5', (select count(*) from m where level >= 5 or coalesce((data->>'rb')::int, 0) > 0),
    'nohero', (select count(distinct v.player_id) from visits v where v.day between p_today - 28 and p_today - 1 and not exists (select 1 from players p where p.id = v.player_id)),
    'lost', (select coalesce(jsonb_agg(jsonb_build_object('level', level, 'wins', coalesce((data->>'wins')::int, 0), 'tut', data->'tut'->'n', 'name', coalesce((data->>'askName')::bigint, 0) > 0)), '[]'::jsonb)
             from m where coalesce(last, d) < p_today - 3)
  ) into r;
  return r;
end $$;

do $$
declare f text;
begin
  revoke all on table visits from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on table visits from anon, authenticated; end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then grant all on table visits to service_role; end if;
  foreach f in array array['g_visit(bigint, date, boolean)', 'g_retention(date)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon, authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
end $$;

reset search_path;
