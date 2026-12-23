-- Скачки дня: лучшие времена (data.hr.rc = {d: день, best: десятые секунды}), место героя, число ездоков.
set search_path = eltar;

create index if not exists players_race_idx on players ((data #>> '{hr,rc,d}')) where data #>> '{hr,rc,best}' is not null;

create or replace function g_race_top(p_day text, p_id bigint, p_limit integer)
returns jsonb language sql stable set search_path = eltar as $$
  with q as (
    select id, name, (data #>> '{hr,rc,best}')::int t, data #>> '{hr,b}' b
    from players where data #>> '{hr,rc,d}' = p_day and data #>> '{hr,rc,best}' is not null and not banned),
  me as (select t from q where id = p_id)
  select jsonb_build_object(
    'top', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 't', x.t, 'b', x.b) order by x.t, x.id)
                     from (select * from q order by t, id limit least(greatest(p_limit, 1), 50)) x), '[]'::jsonb),
    'rank', case when exists (select 1 from me) then (select count(*) + 1 from q where t < (select t from me)) else 0 end,
    'total', (select count(*) from q));
$$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p
           join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'eltar' and p.proname = 'g_race_top'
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
