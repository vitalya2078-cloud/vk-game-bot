-- Store which single autobattle limit the player selected.
alter table eltar.auto_battle_runs
  add column if not exists limit_mode text not null default 'count'
  check (limit_mode in ('count', 'time'));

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
  if p_mode = 'count' and (p_fight_limit < 1 or p_fight_limit > 300) then
    raise exception 'Лимит автобоя должен быть от 1 до 300 сражений';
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
    null, null, case when p_mode = 'count' then p_fight_limit else 300 end, p_mode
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
