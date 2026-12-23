-- Сводка: полный путь новичка (победа, 2, 3, 5 и 10 уровень) и польза уроков.
set search_path = eltar;

create or replace function g_retention(p_today date) returns jsonb
language plpgsql set search_path = eltar as $$
declare r jsonb;
begin
  delete from visits where day < p_today - 120;
  with h as (
    select p.id, p.data, case when coalesce((p.data->>'rb')::int, 0) > 0 then greatest(p.level, 100) else p.level end as top, p.level,
      (p.created_at at time zone 'Europe/Moscow')::date as d,
      (select max(v.day) from visits v where v.player_id = p.id) as last
    from humans p where not p.banned and coalesce(p.data->>'nl', '') <> 'true'
  ), m as (select h.*, coalesce((data->>'wins')::int, 0) as wins, coalesce((data->>'lsn')::int, 0) > 0 as rd from h where d >= p_today - 28 and d < p_today),
  d1 as (select exists (select 1 from visits v where v.player_id = h.id and v.day = h.d + 1) as back from h where d between p_today - 29 and p_today - 2),
  d7 as (select exists (select 1 from visits v where v.player_id = h.id and v.day between h.d + 7 and p_today - 1) as back from h where d between p_today - 35 and p_today - 8)
  select jsonb_build_object(
    'd1', (select jsonb_build_object('n', count(*), 'back', count(*) filter (where back)) from d1),
    'd7', (select jsonb_build_object('n', count(*), 'back', count(*) filter (where back)) from d7),
    'nohero', (select count(distinct v.player_id) from visits v where v.day between p_today - 28 and p_today - 1 and not exists (select 1 from humans p where p.id = v.player_id)),
    'lost', (select coalesce(jsonb_agg(jsonb_build_object('level', level, 'wins', wins, 'tut', data->'tut'->'n', 'name', coalesce((data->>'askName')::bigint, 0) > 0)), '[]'::jsonb)
             from m where coalesce(last, d) < p_today - 3)
  ) || (select jsonb_build_object(
    'new', count(*), 'won', count(*) filter (where wins > 0),
    'lvl2', count(*) filter (where top >= 2), 'lvl3', count(*) filter (where top >= 3), 'lvl5', count(*) filter (where top >= 5), 'lvl10', count(*) filter (where top >= 10),
    'read', count(*) filter (where rd), 'read5', count(*) filter (where rd and top >= 5)) from m)
  into r;
  return r;
end $$;

do $$ begin
  revoke all on function g_retention(date) from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on function g_retention(date) from anon, authenticated; end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then grant execute on function g_retention(date) to service_role; end if;
end $$;
