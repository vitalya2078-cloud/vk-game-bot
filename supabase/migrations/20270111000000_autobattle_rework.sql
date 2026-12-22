-- Автобой, сборка начисто: один атомарный запуск вместе с дневным лимитом, время передаёт бот,
-- завершение возвращает строку только один раз (иначе отчёт приходил бы дважды).
drop function if exists eltar.g_ab_start(bigint, integer);
drop function if exists eltar.g_ab_start(bigint, integer, integer, integer);
drop function if exists eltar.g_ab_start(bigint, integer, integer, integer, text);
drop function if exists eltar.g_ab_daily_take(bigint, integer);
drop function if exists eltar.g_ab_daily_release(bigint, date, integer);
drop function if exists eltar.g_ab_claim(integer);
drop function if exists eltar.g_ab_finish(bigint, text, text);
drop function if exists eltar.g_ab_stop(bigint);

-- p_daily: сколько запусков в сутки разрешено (null - без ограничения).
-- Ответ: строка запуска + started; при исчерпанном лимите - {started:false, quota:true}.
create or replace function eltar.g_ab_start(
  p_player bigint, p_loc integer, p_duration_minutes integer, p_fight_limit integer, p_mode text,
  p_now timestamptz default now(), p_daily integer default null
)
returns jsonb language plpgsql set search_path = eltar as $$
declare
  r auto_battle_runs;
  v_day date := (p_now at time zone 'Europe/Moscow')::date;
  v_used integer;
begin
  if p_mode not in ('count', 'time') then raise exception 'BAD_MODE'; end if;
  if p_duration_minutes not between 1 and 1440 or p_fight_limit < 1 then raise exception 'BAD_LIMIT'; end if;
  perform 1 from players where id = p_player for update; -- двойное нажатие не запустит два раза
  select * into r from auto_battle_runs where player_id = p_player;
  if found and r.status = 'active' then return to_jsonb(r) || '{"started":false}'::jsonb; end if;

  if p_daily is not null then
    insert into auto_battle_daily (player_id, day, used) values (p_player, v_day, 0)
      on conflict (player_id, day) do nothing;
    update auto_battle_daily set used = used + 1
      where player_id = p_player and day = v_day and used < p_daily
      returning used into v_used;
    if v_used is null then return '{"started":false,"quota":true}'::jsonb; end if;
  end if;

  insert into auto_battle_runs as t (player_id, loc_id, started_at, ends_at, next_at, status, stats, fight_limit, limit_mode)
  values (p_player, p_loc, p_now, p_now + make_interval(mins => p_duration_minutes), p_now, 'active', '{}'::jsonb, p_fight_limit, p_mode)
  on conflict (player_id) do update set
    loc_id = excluded.loc_id, started_at = excluded.started_at, ends_at = excluded.ends_at, next_at = excluded.next_at,
    lease_until = null, status = 'active', stats = excluded.stats, reason = null, finished_at = null,
    fight_limit = excluded.fight_limit, limit_mode = excluded.limit_mode
  returning * into r;
  return to_jsonb(r) || '{"started":true}'::jsonb;
end $$;

-- Сколько запусков уже потрачено сегодня (сутки по Москве).
create or replace function eltar.g_ab_used(p_player bigint, p_now timestamptz default now())
returns integer language sql stable set search_path = eltar as $$
  select coalesce((select used from auto_battle_daily
    where player_id = p_player and day = (p_now at time zone 'Europe/Moscow')::date), 0);
$$;

-- Взять запуски, которым пора сделать шаг. p_player - только этого игрока (первый шаг сразу при запуске).
create or replace function eltar.g_ab_claim(p_limit integer default 20, p_now timestamptz default now(), p_player bigint default null)
returns jsonb language sql set search_path = eltar as $$
  with picked as (
    select player_id from auto_battle_runs
    where status = 'active' and (p_player is null or player_id = p_player)
      and (next_at <= p_now or ends_at <= p_now)
      and (lease_until is null or lease_until < p_now)
    order by next_at
    limit greatest(1, least(coalesce(p_limit, 20), 50))
    for update skip locked
  ), claimed as (
    update auto_battle_runs r set lease_until = p_now + interval '55 seconds'
      from picked p where r.player_id = p.player_id
    returning r.*
  )
  select coalesce(jsonb_agg(to_jsonb(c)), '[]'::jsonb) from claimed c;
$$;

create or replace function eltar.g_ab_finish(p_player bigint, p_status text, p_reason text, p_now timestamptz default now())
returns jsonb language sql set search_path = eltar as $$
  update auto_battle_runs
     set status = case when p_status = 'stopped' then 'stopped' else 'completed' end,
         reason = left(coalesce(p_reason, 'Завершено'), 300), finished_at = p_now, lease_until = null
   where player_id = p_player and status = 'active'
  returning to_jsonb(auto_battle_runs.*);
$$;

-- Доступ к функциям - только сервисной роли (функция бота).
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'eltar' and p.proname like 'g\_ab\_%'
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
