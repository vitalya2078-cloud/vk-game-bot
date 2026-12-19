-- Инструменты бесед: ранги 0-5 и доступ к командам, бан на срок с причиной, списки (баны, муты,
-- старожилы, новички, молчуны), профиль участника (прозвище, о себе, награды, кто пригласил),
-- триггеры-автоответы, заметки, напоминания, опросы и голосование за исключение, антиботы, автокик вышедших.
set search_path = eltar;

alter table chat_members add column if not exists ban_until timestamptz;
alter table chat_members add column if not exists ban_reason text;
alter table chat_members add column if not exists ban_by bigint;
alter table chat_members add column if not exists invited_by bigint;
alter table chat_members add column if not exists nick text;
alter table chat_members add column if not exists about text;
alter table chat_members add column if not exists awards jsonb not null default '[]'::jsonb;

-- старые «модеры» (роль 1) становятся модераторами 2-го ранга
do $$
begin
  if not exists (select 1 from kv where key = 'ranks_v1') then
    update chat_members set role = 2 where role = 1;
    insert into kv (key, value) values ('ranks_v1', 'done');
  end if;
end $$;

alter table chats add column if not exists access jsonb not null default '{}'::jsonb;
alter table chats add column if not exists antibots boolean not null default false;
alter table chats add column if not exists leave_kick boolean not null default false;
alter table chats add column if not exists trig_n integer not null default 0;

create table if not exists chat_triggers (
  peer_id bigint not null, word text not null, answer text not null, by bigint, at timestamptz not null default now(),
  primary key (peer_id, word)
);
create table if not exists chat_notes (
  peer_id bigint not null, name text not null, body text not null, by bigint, at timestamptz not null default now(),
  primary key (peer_id, name)
);
create table if not exists chat_reminders (
  id bigserial primary key, peer_id bigint not null, user_id bigint not null, at timestamptz not null,
  body text not null, sent boolean not null default false, created_at timestamptz not null default now()
);
create index if not exists chat_reminders_due on chat_reminders (at) where not sent;
create table if not exists chat_polls (
  id bigserial primary key, peer_id bigint not null, author bigint not null, kind text not null,
  question text not null, options jsonb not null, votes jsonb not null default '{}'::jsonb,
  target bigint, need integer, closed boolean not null default false, created_at timestamptz not null default now()
);
alter table chat_triggers enable row level security;
alter table chat_notes enable row level security;
alter table chat_reminders enable row level security;
alter table chat_polls enable row level security;

-- Каждое сообщение: + срок бана (истёк - снять), есть ли триггеры.
create or replace function c_on_message(p_peer bigint, p_user bigint)
returns jsonb language plpgsql set search_path = eltar as $$
declare m chat_members; c chats;
begin
  insert into chats (peer_id) values (p_peer) on conflict do nothing;
  insert into chat_members (peer_id, user_id, msgs, last_msg_at, flood_ts, flood_n) values (p_peer, p_user, 1, now(), now(), 1)
  on conflict (peer_id, user_id) do update set msgs = chat_members.msgs + 1, last_msg_at = now(),
    flood_n = case when chat_members.flood_ts > now() - interval '10 seconds' then chat_members.flood_n + 1 else 1 end,
    flood_ts = case when chat_members.flood_ts > now() - interval '10 seconds' then chat_members.flood_ts else now() end
  returning * into m;
  if m.banned and m.ban_until is not null and m.ban_until <= now() then
    update chat_members set banned = false, ban_until = null where peer_id = p_peer and user_id = p_user returning * into m;
  end if;
  insert into chat_activity (peer_id, user_id, day, msgs)
  values (p_peer, p_user, ((now() at time zone 'UTC') + interval '3 hours')::date, 1)
  on conflict (peer_id, day, user_id) do update set msgs = chat_activity.msgs + 1;
  select * into c from chats where peer_id = p_peer;
  return jsonb_build_object(
    'muted', m.muted_until is not null and m.muted_until > now(),
    'muted_until', m.muted_until, 'banned', m.banned, 'role', m.role,
    'antilink', c.antilink, 'antimat', c.antimat, 'antiflood', c.antiflood, 'flood_n', m.flood_n,
    'trig', c.trig_n > 0,
    'quiz', exists (select 1 from chat_quiz q where q.peer_id = p_peer and q.winner is null
                    and q.started_at > now() - interval '120 seconds'),
    'captcha', exists (select 1 from chat_captcha k where k.peer_id = p_peer and k.user_id = p_user and k.until > now()));
end $$;

-- Участник: + профиль и бан.
create or replace function c_member(p_peer bigint, p_user bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object(
    'user_id', p_user,
    'msgs', coalesce(m.msgs, 0), 'rep', coalesce(m.rep, 0), 'warns', coalesce(m.warns, 0),
    'role', coalesce(m.role, 0),
    'banned', coalesce(m.banned, false) and (m.ban_until is null or m.ban_until > now()),
    'ban_until', m.ban_until, 'ban_reason', m.ban_reason, 'ban_by', m.ban_by,
    'muted_until', case when m.muted_until > now() then m.muted_until end,
    'first_seen', m.first_seen, 'last_msg_at', m.last_msg_at,
    'invited_by', m.invited_by, 'nick', m.nick, 'about', m.about, 'awards', coalesce(m.awards, '[]'::jsonb),
    'partner', c_partner(p_peer, p_user),
    'since', (select since from marriages where peer_id = p_peer and (a = p_user or b = p_user)),
    'rank_msgs', (select count(*) + 1 from chat_members o where o.peer_id = p_peer and o.msgs > coalesce(m.msgs, 0)))
  from (select 1) one
  left join chat_members m on m.peer_id = p_peer and m.user_id = p_user;
$$;

create or replace function c_moders(p_peer bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(user_id order by role desc, user_id), '[]'::jsonb) from chat_members where peer_id = p_peer and role >= 1;
$$;

-- Бан: на срок (минуты, 0 - навсегда) с причиной и тем, кто забанил.
create or replace function c_ban_set(p_peer bigint, p_user bigint, p_banned boolean, p_minutes integer, p_reason text, p_by bigint)
returns jsonb language sql set search_path = eltar as $$
  insert into chat_members (peer_id, user_id, banned, ban_until, ban_reason, ban_by)
  values (p_peer, p_user, p_banned,
          case when p_banned and p_minutes > 0 then now() + make_interval(mins => p_minutes) end,
          case when p_banned then nullif(left(p_reason, 200), '') end, case when p_banned then p_by end)
  on conflict (peer_id, user_id) do update set banned = excluded.banned, ban_until = excluded.ban_until,
    ban_reason = excluded.ban_reason, ban_by = excluded.ban_by, warns = 0;
  select jsonb_build_object('ok', true);
$$;

create or replace function c_amnesty(p_peer bigint)
returns jsonb language sql set search_path = eltar as $$
  with x as (
    update chat_members set banned = false, ban_until = null, ban_reason = null, ban_by = null
    where peer_id = p_peer and banned returning 1
  ) select jsonb_build_object('n', (select count(*) from x));
$$;

-- Поля профиля: прозвище, о себе, кто пригласил (только первый раз).
create or replace function c_member_set(p_peer bigint, p_user bigint, p_key text, p_value text)
returns jsonb language plpgsql set search_path = eltar as $$
begin
  insert into chat_members (peer_id, user_id) values (p_peer, p_user) on conflict do nothing;
  if p_key = 'nick' then update chat_members set nick = nullif(left(p_value, 30), '') where peer_id = p_peer and user_id = p_user;
  elsif p_key = 'about' then update chat_members set about = nullif(left(p_value, 300), '') where peer_id = p_peer and user_id = p_user;
  elsif p_key = 'invited_by' then
    update chat_members set invited_by = p_value::bigint where peer_id = p_peer and user_id = p_user and invited_by is null;
  else raise exception 'BAD_KEY';
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- Награды: добавить (p_remove = 0) или снять по номеру (1..).
create or replace function c_award(p_peer bigint, p_user bigint, p_name text, p_remove integer)
returns jsonb language plpgsql set search_path = eltar as $$
declare a jsonb;
begin
  insert into chat_members (peer_id, user_id) values (p_peer, p_user) on conflict do nothing;
  select awards into a from chat_members where peer_id = p_peer and user_id = p_user for update;
  if p_remove > 0 then
    if p_remove > jsonb_array_length(a) then raise exception 'NOT_FOUND'; end if;
    a := a - (p_remove - 1);
  else
    if jsonb_array_length(a) >= 20 then raise exception 'LIMIT'; end if;
    a := a || jsonb_build_array(jsonb_build_object('n', left(p_name, 40), 'at', now()));
  end if;
  update chat_members set awards = a where peer_id = p_peer and user_id = p_user;
  return a;
end $$;

-- Списки участников беседы.
create or replace function c_list(p_peer bigint, p_kind text, p_days integer, p_limit integer)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'user_id', x.user_id, 'role', x.role, 'msgs', x.msgs, 'first_seen', x.first_seen, 'last_msg_at', x.last_msg_at,
    'ban_until', x.ban_until, 'ban_reason', x.ban_reason, 'ban_by', x.ban_by, 'muted_until', x.muted_until)), '[]'::jsonb)
  from (
    select * from chat_members m where m.peer_id = p_peer and (
      (p_kind = 'banned' and m.banned and (m.ban_until is null or m.ban_until > now()))
      or (p_kind = 'muted' and m.muted_until > now())
      or (p_kind = 'staff' and m.role >= 1)
      or (p_kind in ('old', 'new', 'all') and not m.banned)
      or (p_kind = 'silent' and not m.banned and (m.last_msg_at is null or m.last_msg_at < now() - make_interval(days => p_days)))
    )
    order by
      case when p_kind = 'old' then extract(epoch from m.first_seen) end asc,
      case when p_kind = 'new' then extract(epoch from m.first_seen) end desc,
      case when p_kind = 'staff' then m.role end desc,
      case when p_kind = 'silent' then extract(epoch from coalesce(m.last_msg_at, 'epoch'::timestamptz)) end asc,
      m.user_id
    limit p_limit
  ) x;
$$;

-- Триггеры (автоответы на точную фразу): set / del / get / list.
create or replace function c_trigger(p_peer bigint, p_op text, p_word text, p_answer text, p_by bigint)
returns jsonb language plpgsql set search_path = eltar as $$
declare r jsonb;
begin
  if p_op = 'get' then
    return (select jsonb_build_object('answer', answer) from chat_triggers where peer_id = p_peer and word = p_word);
  elsif p_op = 'list' then
    return (select coalesce(jsonb_agg(jsonb_build_object('word', word, 'answer', answer) order by word), '[]'::jsonb)
            from chat_triggers where peer_id = p_peer);
  elsif p_op = 'set' then
    if (select count(*) from chat_triggers where peer_id = p_peer and word <> p_word) >= 50 then raise exception 'LIMIT'; end if;
    insert into chat_triggers (peer_id, word, answer, by) values (p_peer, left(p_word, 100), left(p_answer, 1000), p_by)
    on conflict (peer_id, word) do update set answer = excluded.answer, by = excluded.by, at = now();
  elsif p_op = 'del' then
    delete from chat_triggers where peer_id = p_peer and word = p_word;
    if not found then raise exception 'NOT_FOUND'; end if;
  else raise exception 'BAD_KEY';
  end if;
  insert into chats (peer_id) values (p_peer) on conflict do nothing;
  update chats set trig_n = (select count(*) from chat_triggers where peer_id = p_peer) where peer_id = p_peer;
  return jsonb_build_object('ok', true);
end $$;

-- Заметки: set / del / get / list.
create or replace function c_note(p_peer bigint, p_op text, p_name text, p_body text, p_by bigint)
returns jsonb language plpgsql set search_path = eltar as $$
begin
  if p_op = 'get' then
    return (select jsonb_build_object('name', name, 'body', body, 'by', by, 'at', at) from chat_notes where peer_id = p_peer and name = p_name);
  elsif p_op = 'list' then
    return (select coalesce(jsonb_agg(name order by name), '[]'::jsonb) from chat_notes where peer_id = p_peer);
  elsif p_op = 'set' then
    if (select count(*) from chat_notes where peer_id = p_peer and name <> p_name) >= 100 then raise exception 'LIMIT'; end if;
    insert into chat_notes (peer_id, name, body, by) values (p_peer, left(p_name, 40), left(p_body, 3000), p_by)
    on conflict (peer_id, name) do update set body = excluded.body, by = excluded.by, at = now();
  elsif p_op = 'del' then
    delete from chat_notes where peer_id = p_peer and name = p_name;
    if not found then raise exception 'NOT_FOUND'; end if;
  else raise exception 'BAD_KEY';
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- Напоминания: не больше 20 ждущих у участника в беседе.
create or replace function c_remind_add(p_peer bigint, p_user bigint, p_at timestamptz, p_body text)
returns jsonb language plpgsql set search_path = eltar as $$
declare i bigint;
begin
  if (select count(*) from chat_reminders where peer_id = p_peer and user_id = p_user and not sent) >= 20 then raise exception 'LIMIT'; end if;
  insert into chat_reminders (peer_id, user_id, at, body) values (p_peer, p_user, p_at, left(p_body, 500)) returning id into i;
  return jsonb_build_object('id', i);
end $$;

create or replace function c_remind_list(p_peer bigint, p_user bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'at', at, 'body', body) order by at), '[]'::jsonb)
  from chat_reminders where peer_id = p_peer and user_id = p_user and not sent;
$$;

create or replace function c_remind_del(p_peer bigint, p_user bigint, p_id bigint)
returns jsonb language plpgsql set search_path = eltar as $$
begin
  delete from chat_reminders where id = p_id and peer_id = p_peer and user_id = p_user and not sent;
  if not found then raise exception 'NOT_FOUND'; end if;
  return jsonb_build_object('ok', true);
end $$;

-- Пора напомнить: забрать и отметить отправленными (одним запросом, без двойной отправки).
create or replace function c_remind_due(p_limit integer)
returns jsonb language sql set search_path = eltar as $$
  with x as (
    update chat_reminders set sent = true
    where id in (select id from chat_reminders where not sent and at <= now() order by at limit p_limit for update skip locked)
    returning id, peer_id, user_id, at, body
  ) select coalesce(jsonb_agg(to_jsonb(x) order by x.at), '[]'::jsonb) from x;
$$;

-- Опросы и голосования за исключение.
create or replace function c_poll_create(p_peer bigint, p_author bigint, p_kind text, p_question text, p_options jsonb, p_target bigint, p_need integer)
returns jsonb language plpgsql set search_path = eltar as $$
declare r chat_polls;
begin
  if p_kind = 'kick' and exists (select 1 from chat_polls where peer_id = p_peer and kind = 'kick' and target = p_target
                                 and not closed and created_at > now() - interval '1 hour') then
    raise exception 'EXISTS';
  end if;
  insert into chat_polls (peer_id, author, kind, question, options, target, need)
  values (p_peer, p_author, p_kind, left(p_question, 300), p_options, p_target, p_need) returning * into r;
  return to_jsonb(r);
end $$;

-- Голос: номер варианта (с нуля). Повторный голос за тот же вариант снимает голос.
create or replace function c_poll_vote(p_id bigint, p_user bigint, p_opt integer)
returns jsonb language plpgsql set search_path = eltar as $$
declare r chat_polls; k text := p_user::text;
begin
  select * into r from chat_polls where id = p_id for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if r.closed then raise exception 'CLOSED'; end if;
  if r.kind = 'kick' and r.created_at < now() - interval '1 hour' then
    update chat_polls set closed = true where id = p_id;
    raise exception 'CLOSED';
  end if;
  if p_opt < 0 or p_opt >= jsonb_array_length(r.options) then raise exception 'BAD_KEY'; end if;
  if (r.votes->>k)::int = p_opt then
    update chat_polls set votes = votes - k where id = p_id returning * into r;
  else
    update chat_polls set votes = votes || jsonb_build_object(k, p_opt) where id = p_id returning * into r;
  end if;
  return to_jsonb(r);
end $$;

create or replace function c_poll_close(p_id bigint)
returns jsonb language sql set search_path = eltar as $$
  update chat_polls set closed = true where id = p_id returning to_jsonb(chat_polls.*);
$$;

create or replace function c_poll_get(p_id bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select to_jsonb(p) from chat_polls p where id = p_id;
$$;

-- Настройки: + доступ к командам (jsonb), антиботы, автокик вышедших.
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
  elsif p_key = 'antibots' then update chats set antibots = p_value = 'on' where peer_id = p_peer;
  elsif p_key = 'leave_kick' then update chats set leave_kick = p_value = 'on' where peer_id = p_peer;
  elsif p_key = 'access' then update chats set access = p_value::jsonb where peer_id = p_peer;
  elsif p_key = 'warn_limit' then update chats set warn_limit = greatest(1, least(10, p_value::int)) where peer_id = p_peer;
  else raise exception 'BAD_KEY';
  end if;
  return jsonb_build_object('ok', true);
end $$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p
           join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'eltar' and p.proname in (
             'c_on_message', 'c_member', 'c_moders', 'c_ban_set', 'c_amnesty', 'c_member_set', 'c_award', 'c_list',
             'c_trigger', 'c_note', 'c_remind_add', 'c_remind_list', 'c_remind_del', 'c_remind_due',
             'c_poll_create', 'c_poll_vote', 'c_poll_close', 'c_poll_get', 'c_chat_set')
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
