-- «Топ бесед» за сегодня по Москве: место по числу сообщений, искры беседы за сегодня (на место не влияют), итоги по всем беседам.
-- link - публичная ссылка, которую задал админ беседы («ссылка для топа …», ext.pl).
set search_path = eltar;
create or replace function c_chat_today(p_limit integer)
returns jsonb language sql stable set search_path = eltar as $$
  with d as (select ((now() at time zone 'UTC') + interval '3 hours')::date as today),
  msgs as (
    select a.peer_id, sum(a.msgs)::bigint msgs
    from chat_activity a, d
    where a.peer_id >= 2000000000 and a.day = d.today
    group by a.peer_id
  ), ranked as (
    select m.peer_id, m.msgs, c.title, c.title_ts, c.ext->>'pl' link,
           coalesce((select sum(s.got) from chat_sparks s, d where s.peer_id = m.peer_id and s.day = d.today), 0)::bigint sparks,
           row_number() over (order by m.msgs desc, m.peer_id) place
    from msgs m join chats c on c.peer_id = m.peer_id
    where not c.hidden and m.msgs > 0
  )
  select jsonb_build_object(
    'chats', (select count(*) from ranked),
    'msgs', (select coalesce(sum(msgs), 0) from ranked),
    'list', coalesce((select jsonb_agg(to_jsonb(r) order by r.place) from (select * from ranked order by place limit p_limit) r), '[]'::jsonb)
  );
$$;
reset search_path;
