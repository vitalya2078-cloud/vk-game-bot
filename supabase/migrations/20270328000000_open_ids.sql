-- Из списка людей остаются те, кого можно показывать в топах (без скрытых): для очков викторины.
create or replace function eltar.g_open_ids(p_ids jsonb)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(x::bigint), '[]'::jsonb) from jsonb_array_elements_text(p_ids) x where not ghost(x::bigint);
$$;
revoke all on function eltar.g_open_ids(jsonb) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function eltar.g_open_ids(jsonb) from anon, authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function eltar.g_open_ids(jsonb) to service_role';
  end if;
end $$;
