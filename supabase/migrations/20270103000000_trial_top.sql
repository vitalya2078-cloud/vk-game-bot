-- Рейтинг Башни Испытаний: g_top('trial') - по рекорду волн (data.trB).
set search_path = eltar;

create or replace function g_top(p_by text, p_limit integer)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', x.id, 'num', x.num, 'name', x.name, 'cls', x.cls, 'level', x.level,
           'gold', x.gold, 'pvp', x.pvp, 'arena', x.arena, 'sp', x.sp, 'title', x.data->>'title',
           'trb', coalesce((x.data->>'trB')::int, 0))), '[]'::jsonb)
  from (
    select * from players where not banned
      and (p_by <> 'season' or (sid = g_season_now() and sp > 0))
      and (p_by <> 'arena' or data ? 'ar')
      and (p_by <> 'trial' or coalesce((data->>'trB')::int, 0) > 0)
    order by case when p_by = 'gold' then gold
                  when p_by = 'pvp' then pvp
                  when p_by = 'arena' then arena
                  when p_by = 'season' then sp
                  when p_by = 'trial' then coalesce((data->>'trB')::int, 0)::bigint * 1000000000 + level
                  else level::bigint * 1000000000 + xp end desc, id
    limit p_limit
  ) x;
$$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p
           join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'eltar' and p.proname = 'g_top'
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
