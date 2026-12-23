-- Распорядок ботов: из тех, кто сейчас на ногах, берём дольше всех не показывавшихся.
set search_path = eltar;

create or replace function g_npc_pick(p_ids jsonb, p_limit integer)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(to_jsonb(q)), '[]'::jsonb) from (
    select * from players where is_npc(id) and id in (select value::bigint from jsonb_array_elements_text(p_ids)) order by last_seen, id limit p_limit) q;
$$;

do $$ begin
  revoke all on function g_npc_pick(jsonb, integer) from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on function g_npc_pick(jsonb, integer) from anon, authenticated; end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then grant execute on function g_npc_pick(jsonb, integer) to service_role; end if;
end $$;

reset search_path;
