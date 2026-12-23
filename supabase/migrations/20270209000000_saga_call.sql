-- Сага: когда выходит глава, зовём всех, кто начал читать. Один раз на главу.
set search_path = eltar;
create or replace function g_me_saga_call(p_ch integer, p_at timestamptz)
returns integer language plpgsql set search_path = eltar as $$
declare n integer;
begin
  insert into kv (key, value) values ('saga_call_' || p_ch, '1') on conflict do nothing;
  if not found then return 0; end if;
  update me set ring = p_at where data ? 'sg' and data->'sg'->>'q' is null
    and not exists (select 1 from players p where p.id = me.user_id and (p.banned or p.data->>'noN' is not null or p.data->>'nb' is not null));
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function g_me_saga_call(integer, timestamptz) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on function eltar.g_me_saga_call(integer, timestamptz) from anon, authenticated; end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then grant execute on function eltar.g_me_saga_call(integer, timestamptz) to service_role; end if;
end $$;
reset search_path;
