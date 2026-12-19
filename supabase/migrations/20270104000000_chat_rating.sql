-- Рейтинг бесед: очки за 7 дней по Москве.
-- Очки = сообщения (не больше 200 от одного участника в день) + 50 за каждого активного участника
--        + 100 за каждого активного участника с героем игры. В рейтинге беседы, где писали хотя бы двое.
-- Название беседы берётся из ВК и хранится здесь; беседа может скрыться из рейтинга (настройки).
set search_path = eltar;

alter table chats add column if not exists title text;
alter table chats add column if not exists title_ts timestamptz;
alter table chats add column if not exists hidden boolean not null default false;

create or replace function c_chat_set(p_peer bigint, p_key text, p_value text)
returns jsonb language plpgsql set search_path = eltar as $$
begin
  insert into chats (peer_id) values (p_peer) on conflict do nothing;
  if p_key = 'welcome' then update chats set welcome = nullif(p_value, '') where peer_id = p_peer;
  elsif p_key = 'rules' then update chats set rules = nullif(p_value, '') where peer_id = p_peer;
  elsif p_key = 'antilink' then update chats set antilink = p_value = 'on' where peer_id = p_peer;
  elsif p_key = 'antimat' then update chats set antimat = p_value = 'on' where peer_id = p_peer;
  elsif p_key = 'antiflood' then update chats set antiflood = p_value = 'on' where peer_id = p_peer;
  elsif p_key = 'captcha' then update chats set captcha = p_value = 'on' where peer_id = p_peer;
  elsif p_key = 'hidden' then update chats set hidden = p_value = 'on' where peer_id = p_peer;
  elsif p_key = 'warn_limit' then update chats set warn_limit = greatest(1, least(10, p_value::int)) where peer_id = p_peer;
  else raise exception 'BAD_KEY';
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- Сохранить название беседы из ВК (пустое - не трогать прежнее, только отметить время).
create or replace function c_chat_titles(p_rows jsonb)
returns jsonb language sql set search_path = eltar as $$
  update chats c set title = coalesce(nullif(left(r->>'title', 100), ''), c.title), title_ts = now()
  from jsonb_array_elements(p_rows) r
  where c.peer_id = (r->>'peer_id')::bigint;
  select jsonb_build_object('ok', true);
$$;

-- Рейтинг: список (без скрытых), место и очки беседы p_peer (если она в рейтинге), число бесед.
create or replace function c_chat_rating(p_limit integer, p_peer bigint)
returns jsonb language sql stable set search_path = eltar as $$
  with week as (
    select a.peer_id, a.user_id, sum(least(a.msgs, 200))::int msgs
    from chat_activity a
    where a.peer_id >= 2000000000
      and a.day > ((now() at time zone 'UTC') + interval '3 hours')::date - 7
    group by a.peer_id, a.user_id
  ), agg as (
    select w.peer_id, sum(w.msgs)::int msgs, count(*)::int active,
           count(p.id)::int heroes
    from week w left join players p on p.id = w.user_id and not p.banned
    group by w.peer_id
  ), ranked as (
    select g.*, c.title, c.title_ts, (g.msgs + 50 * g.active + 100 * g.heroes)::int score,
           row_number() over (order by g.msgs + 50 * g.active + 100 * g.heroes desc, g.peer_id) place
    from agg g join chats c on c.peer_id = g.peer_id
    where not c.hidden and g.active >= 2
  )
  select jsonb_build_object(
    'total', (select count(*) from ranked),
    'list', coalesce((select jsonb_agg(to_jsonb(r) order by r.place) from (select * from ranked order by place limit p_limit) r), '[]'::jsonb),
    'me', (select to_jsonb(r) from ranked r where r.peer_id = p_peer),
    'hidden', coalesce((select hidden from chats where peer_id = p_peer), false)
  );
$$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p
           join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'eltar' and p.proname in ('c_chat_set', 'c_chat_titles', 'c_chat_rating')
  loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke all on function %s from anon, authenticated', f.sig);
    end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then
      execute format('grant execute on function %s to service_role', f.sig);
    end if;
  end loop;
end $$;

reset search_path;
