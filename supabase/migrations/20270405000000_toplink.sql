-- Ссылка на вход в «топе бесед» по умолчанию (1.01.2027, решение владельца): бот предупреждает беседу и через сутки
-- ставит ссылку-приглашение сам, если админ не написал «ссылка для топа выкл». ext.pla - когда предупредил (мс), ext.plo - выключено админом.
set search_path = eltar;
-- Беседы, где ссылки нет и админ её не выключал: скрытые из рейтинга и покинутые не берём.
create or replace function c_pl_due(p_limit integer)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(jsonb_build_object('peer', peer_id, 'pla', ext->'pla', 'plf', ext->'plf') order by peer_id), '[]'::jsonb)
  from (
    select peer_id, ext from chats
    where coalesce(ext->>'pl', '') = '' and coalesce(ext->>'plo', '') <> 'true' and coalesce(ext->>'plx', '') <> 'true'
      and coalesce(ext->>'gone', '') <> 'true' and not coalesce(hidden, false)
    order by peer_id limit p_limit
  ) x;
$$;
do $$
declare f record;
begin
  for f in select p.oid::regprocedure sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'eltar' and p.proname in ('c_pl_due') loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon, authenticated', f.sig); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f.sig); end if;
  end loop;
end $$;
reset search_path;
select eltar.mirror();
