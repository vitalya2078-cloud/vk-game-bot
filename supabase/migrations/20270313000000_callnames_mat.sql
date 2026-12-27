-- К прозвищам - включён ли в беседе антимат: с ним грубое прозвище не показываем.
set search_path = eltar;
create or replace function c_callnames(p_peer bigint) returns jsonb
language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', x.user_id, 'nick', x.n, 'm', x.m)), '[]'::jsonb) from (
    select m.user_id, coalesce(c.antimat, false) m,
      coalesce(nullif(m.nick, ''), case when coalesce(m.ext ->> 'ng', '') <> 'true' then nullif(p.v ->> 'nick', '') end) n
    from chat_members m left join chats c on c.peer_id = m.peer_id left join people p on p.user_id = m.user_id where m.peer_id = p_peer) x
  where x.n is not null;
$$;
reset search_path;
