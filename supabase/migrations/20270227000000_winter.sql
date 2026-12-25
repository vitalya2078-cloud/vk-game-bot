-- Награда за живую беседу, знакомства по анкетам и вопросы игроков помощнику.
set search_path = eltar;

alter table chat_invites add column if not exists alive_at timestamptz;
-- человек засчитывается только одной беседе: одной и той же компанией награду дважды не взять
create table if not exists chat_invite_people (
  user_id bigint primary key,
  peer_id bigint not null
);
alter table chat_invite_people enable row level security;

-- Бота добавили, назначили администратором, и через неделю здесь правда общаются.
create or replace function g_chat_alive(p_people integer, p_days integer, p_msgs integer, p_gems integer, p_max integer)
returns jsonb language plpgsql set search_path = eltar as $$
declare c record; ids bigint[]; r jsonb := '[]'::jsonb;
begin
  for c in select i.*, h.title from chat_invites i join chats h on h.peer_id = i.peer_id
           where i.alive_at is null and i.at < now() - interval '7 days' and i.at > now() - interval '60 days'
             and h.bot_admin and coalesce(h.ext->>'gone', '') <> 'true'
             and exists (select 1 from players p where p.id = i.by_id and not p.banned)
           order by i.at for update of i skip locked loop
    continue when (select count(*) from chat_invites z where z.by_id = c.by_id and z.alive_at > now() - interval '30 days') >= p_max;
    continue when (select coalesce(sum(a.msgs), 0) from chat_activity a where a.peer_id = c.peer_id and a.day > current_date - 7) < p_msgs;
    select array_agg(x.user_id) into ids from (
      select a.user_id from chat_activity a
      where a.peer_id = c.peer_id and a.user_id <> c.by_id and a.user_id > 0 and a.msgs > 0 and a.day > current_date - 7
        and not exists (select 1 from chat_invite_people q where q.user_id = a.user_id)
      group by a.user_id having count(distinct a.day) >= p_days
    ) x;
    continue when coalesce(array_length(ids, 1), 0) < p_people;
    insert into chat_invite_people (user_id, peer_id) select unnest(ids), c.peer_id on conflict do nothing;
    update chat_invites set alive_at = now() where peer_id = c.peer_id;
    update players set gems = gems + p_gems, version = version + 1 where id = c.by_id;
    r := r || jsonb_build_object('peer', c.peer_id, 'by', c.by_id, 'people', array_length(ids, 1), 'title', c.title);
  end loop;
  return r;
end $$;

-- Анкеты тех, кто недавно писал в беседу. Кто попросил себя не показывать, того здесь нет.
create or replace function c_abouts(p_peer bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(jsonb_build_object('u', q.user_id, 't', q.t)), '[]'::jsonb) from (
    select m.user_id, case when m.ext->>'ng' = 'true' then m.about else coalesce(nullif(m.about, ''), g.v->>'about') end t
    from chat_members m left join people g on g.user_id = m.user_id
    where m.peer_id = p_peer and m.last_msg_at > now() - interval '21 days' and coalesce(m.ext->>'pal', '') <> 'false'
    order by m.last_msg_at desc limit 300) q
  where coalesce(q.t, '') <> '';
$$;

-- Вопросы игроков живому человеку
create table if not exists asks (
  id        bigint generated always as identity primary key,
  user_id   bigint not null,
  body      text not null,
  at        timestamptz not null default now(),
  state     text not null default 'open',
  by_id     bigint,
  answer    text,
  done_at   timestamptz
);
create index if not exists asks_open on asks (at) where state = 'open';
create index if not exists asks_user on asks (user_id, at);
alter table asks enable row level security;

create or replace function g_ask_new(p_user bigint, p_body text, p_max integer)
returns bigint language plpgsql set search_path = eltar as $$
declare r bigint;
begin
  perform pg_advisory_xact_lock(hashtext('ask' || p_user));
  if (select count(*) from asks where user_id = p_user and at > now() - interval '24 hours') >= p_max then return null; end if;
  insert into asks (user_id, body) values (p_user, p_body) returning id into r;
  return r;
end $$;

create or replace function g_ask_open(p_limit integer)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object('n', (select count(*) from asks where state = 'open'),
    'list', coalesce((select jsonb_agg(to_jsonb(q)) from (select id, user_id, body, at from asks where state = 'open' order by at limit p_limit) q), '[]'::jsonb));
$$;

create or replace function g_ask_get(p_id bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select to_jsonb(a) from asks a where id = p_id;
$$;

-- Ответить может только один: второй получит null.
create or replace function g_ask_done(p_id bigint, p_by bigint, p_answer text)
returns jsonb language sql set search_path = eltar as $$
  update asks set state = case when p_answer is null then 'closed' else 'done' end, by_id = p_by, answer = p_answer, done_at = now()
  where id = p_id and state = 'open' returning to_jsonb(asks);
$$;

do $$ declare f text; begin
  foreach f in array array['g_chat_alive(integer, integer, integer, integer, integer)', 'c_abouts(bigint)', 'g_ask_new(bigint, text, integer)', 'g_ask_open(integer)', 'g_ask_get(bigint)', 'g_ask_done(bigint, bigint, text)'] loop
    execute 'revoke all on function eltar.' || f || ' from public';
    if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on function eltar.' || f || ' from anon, authenticated'; end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute 'grant execute on function eltar.' || f || ' to service_role'; end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'service_role') then grant all on asks, chat_invite_people to service_role; end if;
end $$;

reset search_path;
