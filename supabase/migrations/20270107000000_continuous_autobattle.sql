-- Persistent three-hour continuous autobattle runs.
create table if not exists eltar.auto_battle_runs (
  player_id bigint primary key references eltar.players(id) on delete cascade,
  loc_id integer not null,
  started_at timestamptz not null default now(),
  ends_at timestamptz not null,
  next_at timestamptz not null default now(),
  lease_until timestamptz,
  status text not null default 'active' check (status in ('active','completed','stopped')),
  stats jsonb not null default '{"fights":0,"wins":0,"losses":0,"turns":0,"potionsUsed":0,"gold":0,"goldLost":0,"xp":0,"gems":0,"stones":0,"toys":0,"items":{}}'::jsonb,
  reason text,
  finished_at timestamptz
);
create index if not exists auto_battle_runs_due_idx
  on eltar.auto_battle_runs (next_at, lease_until) where status = 'active';
alter table eltar.auto_battle_runs enable row level security;

create or replace function eltar.g_ab_start(p_player bigint, p_loc integer)
returns jsonb language plpgsql set search_path = eltar as $$
declare r auto_battle_runs;
begin
  insert into auto_battle_runs (player_id, loc_id, started_at, ends_at, next_at, lease_until, status, stats, reason, finished_at)
  values (p_player, p_loc, now(), now() + interval '3 hours', now(), null, 'active',
    '{"fights":0,"wins":0,"losses":0,"turns":0,"potionsUsed":0,"gold":0,"goldLost":0,"xp":0,"gems":0,"stones":0,"toys":0,"items":{}}'::jsonb,
    null, null)
  on conflict (player_id) do update set
    loc_id = excluded.loc_id, started_at = excluded.started_at, ends_at = excluded.ends_at,
    next_at = excluded.next_at, lease_until = null, status = 'active',
    stats = excluded.stats, reason = null, finished_at = null
  where auto_battle_runs.status <> 'active'
  returning * into r;
  if not found then
    select * into r from auto_battle_runs where player_id = p_player;
  end if;
  return to_jsonb(r);
end $$;

create or replace function eltar.g_ab_get(p_player bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select to_jsonb(r) from auto_battle_runs r where r.player_id = p_player;
$$;

create or replace function eltar.g_ab_claim(p_limit integer default 20)
returns jsonb language sql set search_path = eltar as $$
  with picked as (
    select player_id from auto_battle_runs
    where status = 'active'
      and (next_at <= now() or ends_at <= now())
      and (lease_until is null or lease_until < now())
    order by ends_at, next_at
    limit greatest(1, least(coalesce(p_limit, 20), 50))
    for update skip locked
  ), claimed as (
    update auto_battle_runs r
       set lease_until = now() + interval '55 seconds'
      from picked p
     where r.player_id = p.player_id
    returning r.*
  )
  select coalesce(jsonb_agg(to_jsonb(c)), '[]'::jsonb) from claimed c;
$$;

create or replace function eltar.g_ab_save(p_player bigint, p_stats jsonb, p_next_at timestamptz)
returns jsonb language sql set search_path = eltar as $$
  update auto_battle_runs
     set stats = coalesce(p_stats, stats), next_at = p_next_at, lease_until = null
   where player_id = p_player and status = 'active'
  returning to_jsonb(auto_battle_runs.*);
$$;

create or replace function eltar.g_ab_finish(p_player bigint, p_status text, p_reason text)
returns jsonb language plpgsql set search_path = eltar as $$
declare r auto_battle_runs;
begin
  update auto_battle_runs
     set status = case when p_status = 'stopped' then 'stopped' else 'completed' end,
         reason = left(coalesce(p_reason, 'Завершено'), 300),
         finished_at = now(), lease_until = null
   where player_id = p_player and status = 'active'
  returning * into r;
  if not found then select * into r from auto_battle_runs where player_id = p_player; end if;
  if not found then return null; end if;
  return to_jsonb(r);
end $$;

create or replace function eltar.g_ab_stop(p_player bigint)
returns jsonb language sql set search_path = eltar as $$
  update auto_battle_runs
     set status = 'stopped', reason = 'Остановлено игроком', finished_at = now(), lease_until = null
   where player_id = p_player and status = 'active'
  returning to_jsonb(auto_battle_runs.*);
$$;

do $do$
begin
  -- PGlite tests do not install pg_cron; production Supabase does.
  if to_regclass('cron.job') is not null
     and to_regprocedure('cron.schedule(text,text,text)') is not null then
    execute $q$
      select cron.schedule(
        'eltar-autobattle',
        '* * * * *',
        'select net.http_get(''https://borubfgvjhntepnijxxo.supabase.co/functions/v1/eltar?autobattle=1'', timeout_milliseconds => 60000)'
      )
      where not exists (select 1 from cron.job where jobname = 'eltar-autobattle')
    $q$;
  end if;
end $do$;
