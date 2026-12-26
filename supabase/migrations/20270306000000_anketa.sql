-- Анкета: к счётчикам участника добавлены голосовые за месяц.
set search_path = eltar;

create or replace function c_user_counts(p_peer bigint, p_user bigint)
returns jsonb language sql stable set search_path = eltar as $$
  with t as (select ((now() at time zone 'UTC') + interval '3 hours')::date d)
  select jsonb_build_object(
    'd', coalesce(sum(a.msgs) filter (where a.day = t.d), 0),
    'w', coalesce(sum(a.msgs) filter (where a.day > t.d - 7), 0),
    'm', coalesce(sum(a.msgs), 0),
    'v', coalesce(sum(a.voice), 0))
  from t left join chat_activity a on a.peer_id = p_peer and a.user_id = p_user and a.day > t.d - 30;
$$;

do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'eltar' and p.proname = 'c_user_counts' loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon, authenticated', f.sig); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f.sig); end if;
  end loop;
end $$;

reset search_path;
