-- Как звать людей в беседе: прозвище этой беседы, а если его нет - из общей анкеты.
set search_path = eltar;
create or replace function c_callnames(p_peer bigint) returns jsonb
language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', x.user_id, 'nick', x.n)), '[]'::jsonb) from (
    select m.user_id, coalesce(nullif(m.nick, ''), case when coalesce(m.ext ->> 'ng', '') <> 'true' then nullif(p.v ->> 'nick', '') end) n
    from chat_members m left join people p on p.user_id = m.user_id where m.peer_id = p_peer) x
  where x.n is not null;
$$;
do $$ begin
  revoke all on function c_callnames(bigint) from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on function c_callnames(bigint) from anon, authenticated; end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then grant execute on function c_callnames(bigint) to service_role; end if;
end $$;
reset search_path;
