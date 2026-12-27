-- Цитаты: у каждого свой список, готовая картинка хранится рядом с цитатой и второй раз не рисуется.
set search_path = eltar;
alter table chat_quotes add column if not exists pic text;
create index if not exists chat_quotes_who on chat_quotes (who, id desc);

create or replace function c_qt_one(p_id bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select to_jsonb(q) || jsonb_build_object('title', c.title) from chat_quotes q left join chats c on c.peer_id = q.peer_id where q.id = p_id;
$$;
-- Одна цитата из списка по порядку, новые сверху. Беседа или автор могут быть не заданы, но не оба сразу.
create or replace function c_qt_page(p_peer bigint, p_who bigint, p_skip integer)
returns jsonb language sql stable set search_path = eltar as $$
  with l as (select * from chat_quotes where (p_peer is not null or p_who is not null) and (p_peer is null or peer_id = p_peer) and (p_who is null or who = p_who)),
       n as (select count(*)::int as n from l)
  select to_jsonb(q) || jsonb_build_object('title', c.title, 'n', n.n, 'i', case when n.n > 0 then ((p_skip % n.n) + n.n) % n.n else 0 end)
  from n cross join lateral (select * from l order by id desc limit 1 offset case when n.n > 0 then ((p_skip % n.n) + n.n) % n.n else 0 end) q
  left join chats c on c.peer_id = q.peer_id;
$$;
create or replace function c_qt_pic(p_id bigint, p_pic text)
returns void language sql volatile set search_path = eltar as $$
  update chat_quotes set pic = p_pic where id = p_id;
$$;

do $$ declare f text; begin
  foreach f in array array['c_qt_one(bigint)', 'c_qt_page(bigint,bigint,integer)', 'c_qt_pic(bigint,text)'] loop
    execute 'revoke all on function ' || f || ' from public';
    if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on function ' || f || ' from anon, authenticated'; end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute 'grant execute on function ' || f || ' to service_role'; end if;
  end loop;
end $$;
reset search_path;
