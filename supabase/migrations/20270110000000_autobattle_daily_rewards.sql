-- Daily cap shared by count- and time-based autobattle modes.
create table if not exists eltar.auto_battle_daily (
  player_id bigint not null references eltar.players(id) on delete cascade,
  day date not null,
  used integer not null default 0 check (used between 0 and 10),
  primary key (player_id, day)
);
alter table eltar.auto_battle_daily enable row level security;

-- Do not grant a fresh quota to an autobattle session already running on rollout day.
insert into eltar.auto_battle_daily(player_id, day, used)
select player_id,
       (now() at time zone 'Europe/Moscow')::date,
       least(10, greatest(0, coalesce((stats->>'fights')::integer, 0)))
  from eltar.auto_battle_runs
 where (started_at at time zone 'Europe/Moscow')::date = (now() at time zone 'Europe/Moscow')::date
   and coalesce((stats->>'fights')::integer, 0) > 0
on conflict (player_id, day) do update
  set used = greatest(auto_battle_daily.used, excluded.used);

create or replace function eltar.g_ab_daily_take(p_player bigint, p_requested integer default 0)
returns jsonb language plpgsql set search_path = eltar as $$
declare
  v_day date := (now() at time zone 'Europe/Moscow')::date;
  v_used integer;
  v_reserved integer;
begin
  insert into auto_battle_daily(player_id, day, used)
  values (p_player, v_day, 0)
  on conflict (player_id, day) do nothing;

  select used into v_used
    from auto_battle_daily
   where player_id = p_player and day = v_day
   for update;

  v_reserved := least(greatest(coalesce(p_requested, 0), 0), greatest(10 - v_used, 0));
  if v_reserved > 0 then
    update auto_battle_daily
       set used = used + v_reserved
     where player_id = p_player and day = v_day
     returning used into v_used;
  end if;

  return jsonb_build_object(
    'day', v_day,
    'used', v_used,
    'reserved', v_reserved,
    'remaining', greatest(10 - v_used, 0),
    'daily_limit', 10
  );
end $$;

create or replace function eltar.g_ab_daily_release(p_player bigint, p_day date, p_count integer)
returns integer language plpgsql set search_path = eltar as $$
declare v_used integer;
begin
  update auto_battle_daily
     set used = greatest(0, used - greatest(coalesce(p_count, 0), 0))
   where player_id = p_player and day = p_day
   returning used into v_used;
  return coalesce(v_used, 0);
end $$;

-- Daily quota, not an arbitrary large run limit, is the upper bound in either mode.
create or replace function eltar.g_ab_start(
  p_player bigint,
  p_loc integer,
  p_duration_minutes integer,
  p_fight_limit integer,
  p_mode text
)
returns jsonb language plpgsql set search_path = eltar as $$
declare r auto_battle_runs;
begin
  if p_mode not in ('count', 'time') then
    raise exception 'Недопустимый режим автобоя';
  end if;
  if p_mode = 'time' and p_duration_minutes not in (30, 60, 120, 180) then
    raise exception 'Недопустимая длительность автобоя';
  end if;
  if p_mode = 'count' and (p_fight_limit < 1 or p_fight_limit > 10) then
    raise exception 'Лимит автобоя должен быть от 1 до 10 сражений';
  end if;
  insert into auto_battle_runs (
    player_id, loc_id, started_at, ends_at, next_at, lease_until,
    status, stats, reason, finished_at, fight_limit, limit_mode
  )
  values (
    p_player, p_loc, now(),
    now() + make_interval(mins => case when p_mode = 'time' then p_duration_minutes else 180 end),
    now(), null, 'active',
    '{"fights":0,"wins":0,"losses":0,"turns":0,"potionsUsed":0,"gold":0,"goldLost":0,"xp":0,"gems":0,"stones":0,"toys":0,"items":{}}'::jsonb,
    null, null, case when p_mode = 'count' then p_fight_limit else 10 end, p_mode
  )
  on conflict (player_id) do update set
    loc_id = excluded.loc_id, started_at = excluded.started_at, ends_at = excluded.ends_at,
    next_at = excluded.next_at, lease_until = null, status = 'active',
    stats = excluded.stats, reason = null, finished_at = null,
    fight_limit = excluded.fight_limit, limit_mode = excluded.limit_mode
  where auto_battle_runs.status <> 'active'
  returning * into r;
  if not found then
    select * into r from auto_battle_runs where player_id = p_player;
  end if;
  return to_jsonb(r);
end $$;
