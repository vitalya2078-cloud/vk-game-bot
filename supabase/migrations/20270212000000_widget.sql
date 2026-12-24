-- Виджет группы: лучшие живые игроки недели по победам (от отметки «начало недели» в data.wk).
set search_path = eltar;

create or replace function g_week_top(p_week integer, p_limit integer) returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(jsonb_build_object('name', x.name, 'level', x.level, 'n', x.n) order by x.n desc, x.level desc, x.id), '[]'::jsonb)
  from (
    select id, name, level, coalesce((data->>'kills')::bigint, 0) - coalesce((data->'wk'->'c'->>'kills')::bigint, 0) as n
    from humans
    where not banned and (data->'wk'->>'i')::int = p_week
      and coalesce((data->>'kills')::bigint, 0) > coalesce((data->'wk'->'c'->>'kills')::bigint, 0)
    order by n desc, level desc, id limit least(greatest(p_limit, 1), 10)
  ) x;
$$;

do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'eltar' and p.proname = 'g_week_top'
  loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon, authenticated', f.sig); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f.sig); end if;
  end loop;
end $$;

reset search_path;
