-- Окна «за 7 и 30 дней» считались по дню UTC, а сообщения записаны по московскому: с полуночи до трёх ночи попадал лишний день.
set search_path = eltar;
create or replace function msk_today() returns date language sql stable set search_path = eltar as $$
  select ((now() at time zone 'UTC') + interval '3 hours')::date;
$$;
do $$
declare f record;
begin
  for f in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'eltar' and p.proname in ('c_chat_lvl', 'c_newcomer', 'c_show_pick', 'c_bd_due', 'g_chat_alive') and p.prosrc ~* 'current_date' loop
    execute regexp_replace(pg_get_functiondef(f.oid), '\mcurrent_date\M', 'eltar.msk_today()', 'gi'); -- права при замене остаются
  end loop;
  execute 'revoke all on function msk_today() from public';
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on function msk_today() from anon, authenticated'; end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then execute 'grant execute on function msk_today() to service_role'; end if;
end $$;
alter table war_lands alter column since set default eltar.msk_today();
reset search_path;
