-- Беседы, часть 3: доп. настройки беседы и участника (jsonb ext), статистика за N дней, очистки,
-- автозаметки, переписка бесед, крестики-нолики.
set search_path = eltar;

-- ext беседы: aliases {алиас: команда}, off [слова], words [{w, x}], rnames {0..4: имя}, linked [id], letters bool, lblock [номер], lts
alter table chats add column if not exists ext jsonb not null default '{}'::jsonb;
-- ext участника: immune, badge, quiet, ignore_until, allow [ключи], deny [ключи], left_at
alter table chat_members add column if not exists ext jsonb not null default '{}'::jsonb;
alter table chat_notes add column if not exists every_min integer;
alter table chat_notes add column if not exists next_at timestamptz;
create index if not exists chat_notes_next_idx on chat_notes (next_at) where next_at is not null;

create table if not exists chat_ttt (
  id         bigserial primary key,
  peer_id    bigint not null,
  x          bigint not null,
  o          bigint not null,
  board      text not null default '.........',
  turn       bigint not null,
  status     text not null default 'wait', -- wait (ждёт согласия), play, done
  winner     bigint,
  updated_at timestamptz not null default now()
);
create index if not exists chat_ttt_peer_idx on chat_ttt (peer_id, status);
alter table chat_ttt enable row level security;

-- Слияние ext: ключи со значением null удаляются.
create or replace function c_chat_ext(p_peer bigint, p_patch jsonb)
returns jsonb language plpgsql set search_path = eltar as $$
declare r jsonb;
begin
  insert into chats (peer_id) values (p_peer) on conflict do nothing;
  update chats set ext = jsonb_strip_nulls(ext || p_patch) where peer_id = p_peer returning ext into r;
  return r;
end $$;

create or replace function c_member_ext(p_peer bigint, p_user bigint, p_patch jsonb)
returns jsonb language plpgsql set search_path = eltar as $$
declare r jsonb;
begin
  insert into chat_members (peer_id, user_id) values (p_peer, p_user) on conflict do nothing;
  update chat_members set ext = jsonb_strip_nulls(ext || p_patch) where peer_id = p_peer and user_id = p_user returning ext into r;
  return r;
end $$;

-- Участник: + ext.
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
    'ext', coalesce(m.ext, '{}'::jsonb),
    'partner', c_partner(p_peer, p_user),
    'since', (select since from marriages where peer_id = p_peer and (a = p_user or b = p_user)),
    'rank_msgs', (select count(*) + 1 from chat_members o where o.peer_id = p_peer and o.msgs > coalesce(m.msgs, 0)))
  from (select 1) one
  left join chat_members m on m.peer_id = p_peer and m.user_id = p_user;
$$;

-- Поток сообщений: + запретные слова беседы и игнор участника.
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
  if m.ext ? 'left_at' then
    update chat_members set ext = ext - 'left_at' where peer_id = p_peer and user_id = p_user returning * into m;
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
    'cext', coalesce(c.ext, '{}'::jsonb),
    'immune', coalesce((m.ext->>'immune')::int, 0),
    'ignore', coalesce((m.ext->>'ignore_until')::timestamptz > now(), false),
    'quiz', exists (select 1 from chat_quiz q where q.peer_id = p_peer and q.winner is null
                    and q.started_at > now() - interval '120 seconds'),
    'captcha', exists (select 1 from chat_captcha k where k.peer_id = p_peer and k.user_id = p_user and k.until > now()));
end $$;

-- Участники с доп. полями (иммунитет, значок, ушедшие и т. п.): kind = ключ ext.
create or replace function c_ext_list(p_peer bigint, p_key text, p_limit integer)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(jsonb_build_object('user_id', x.user_id, 'v', x.ext->p_key, 'role', x.role, 'nick', x.nick) order by x.user_id), '[]'::jsonb)
  from (select * from chat_members where peer_id = p_peer and (
    (p_key = 'nick' and nick is not null) or (p_key <> 'nick' and ext ? p_key)) limit p_limit) x;
$$;

-- Активность участника за N дней: сообщения, место, всего в беседе, дней с сообщениями.
create or replace function c_user_days(p_peer bigint, p_user bigint, p_days integer)
returns jsonb language sql stable set search_path = eltar as $$
  with d as (select user_id, sum(msgs)::int s from chat_activity
             where peer_id = p_peer and day > ((now() at time zone 'UTC') + interval '3 hours')::date - p_days group by user_id)
  select jsonb_build_object(
    'msgs', coalesce((select s from d where user_id = p_user), 0),
    'place', (select count(*) + 1 from d where s > coalesce((select s from d where user_id = p_user), 0)),
    'total', coalesce((select sum(s) from d), 0),
    'days', (select count(distinct day) from chat_activity where peer_id = p_peer and user_id = p_user
             and day > ((now() at time zone 'UTC') + interval '3 hours')::date - p_days));
$$;

-- Очистки: bans, mutes, warns, nicks, badges, ranks, immune, ignore, perms.
create or replace function c_clear(p_peer bigint, p_kind text, p_below integer)
returns integer language plpgsql set search_path = eltar as $$
declare n integer;
begin
  if p_kind = 'bans' then update chat_members set banned = false, ban_until = null where peer_id = p_peer and banned;
  elsif p_kind = 'mutes' then update chat_members set muted_until = null where peer_id = p_peer and muted_until > now();
  elsif p_kind = 'warns' then update chat_members set warns = 0 where peer_id = p_peer and warns > 0;
  elsif p_kind = 'nicks' then update chat_members set nick = null where peer_id = p_peer and nick is not null and role < p_below;
  elsif p_kind = 'ranks' then update chat_members set role = 0 where peer_id = p_peer and role between 1 and p_below - 1;
  elsif p_kind in ('badge', 'immune', 'ignore_until') then
    update chat_members set ext = ext - p_kind where peer_id = p_peer and ext ? p_kind and role < p_below;
  elsif p_kind = 'perms' then
    update chat_members set ext = ext - 'allow' - 'deny' where peer_id = p_peer and (ext ? 'allow' or ext ? 'deny');
  else raise exception 'BAD_KEY';
  end if;
  get diagnostics n = row_count;
  return n;
end $$;

-- Автозаметки: заметка сама приходит в беседу каждые every_min минут (0 - выключить).
create or replace function c_autonote(p_peer bigint, p_name text, p_every integer)
returns jsonb language plpgsql set search_path = eltar as $$
begin
  if p_every > 0 and (select count(*) from chat_notes where peer_id = p_peer and every_min is not null and name <> p_name) >= 5 then
    raise exception 'LIMIT';
  end if;
  update chat_notes set every_min = nullif(p_every, 0),
    next_at = case when p_every > 0 then now() + make_interval(mins => p_every) end
  where peer_id = p_peer and name = p_name;
  if not found then raise exception 'NOT_FOUND'; end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function c_autonote_due(p_limit integer)
returns jsonb language sql set search_path = eltar as $$
  with x as (
    update chat_notes set next_at = now() + make_interval(mins => every_min)
    where (peer_id, name) in (select peer_id, name from chat_notes where next_at <= now() order by next_at limit p_limit for update skip locked)
    returning peer_id, name, body
  ) select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from x;
$$;

-- Кого пригласил участник (по записи бота).
create or replace function c_invited(p_peer bigint, p_by bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(user_id), '[]'::jsonb) from (
    select user_id from chat_members where peer_id = p_peer and invited_by = p_by order by user_id limit 100) t;
$$;

-- Беседы с включённой перепиской.
create or replace function c_letter_chats(p_limit integer)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(jsonb_build_object('peer_id', peer_id, 'title', title) order by peer_id), '[]'::jsonb)
  from (select peer_id, title from chats where (ext->>'letters')::boolean is true order by peer_id limit p_limit) t;
$$;

-- Крестики-нолики: создать (с ожиданием согласия), ход, сдача.
create or replace function c_ttt(p_op text, p_peer bigint, p_id bigint, p_user bigint, p_other bigint, p_cell integer)
returns jsonb language plpgsql set search_path = eltar as $$
declare g chat_ttt; mark text; b text; lines int[][] := array[[1,2,3],[4,5,6],[7,8,9],[1,4,7],[2,5,8],[3,6,9],[1,5,9],[3,5,7]]; i int;
begin
  if p_op = 'new' then
    update chat_ttt set status = 'done' where peer_id = p_peer and status <> 'done' and updated_at < now() - interval '30 minutes';
    if exists (select 1 from chat_ttt where peer_id = p_peer and status <> 'done' and (p_user in (x, o) or p_other in (x, o))) then
      raise exception 'BUSY';
    end if;
    insert into chat_ttt (peer_id, x, o, turn) values (p_peer, p_user, p_other, p_user) returning * into g;
    return to_jsonb(g);
  end if;
  select * into g from chat_ttt where id = p_id and peer_id = p_peer for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if g.status = 'done' then raise exception 'DONE'; end if;
  if p_op = 'accept' then
    if g.status <> 'wait' then raise exception 'STARTED'; end if;
    if p_user <> g.o then raise exception 'NOT_YOU'; end if;
    update chat_ttt set status = 'play', updated_at = now() where id = g.id returning * into g;
  elsif p_op = 'quit' then
    if p_user not in (g.x, g.o) then raise exception 'NOT_YOU'; end if;
    update chat_ttt set status = 'done', winner = case when g.status = 'play' then (case when p_user = g.x then g.o else g.x end) end,
      updated_at = now() where id = g.id returning * into g;
  elsif p_op = 'move' then
    if g.status <> 'play' then raise exception 'WAIT'; end if;
    if p_user <> g.turn then raise exception 'NOT_TURN'; end if;
    if p_cell < 1 or p_cell > 9 or substr(g.board, p_cell, 1) <> '.' then raise exception 'BUSY_CELL'; end if;
    mark := case when p_user = g.x then 'x' else 'o' end;
    b := overlay(g.board placing mark from p_cell for 1);
    g.board := b;
    for i in 1..8 loop
      if substr(b, lines[i][1], 1) = mark and substr(b, lines[i][2], 1) = mark and substr(b, lines[i][3], 1) = mark then
        g.status := 'done'; g.winner := p_user;
      end if;
    end loop;
    if g.status <> 'done' and position('.' in b) = 0 then g.status := 'done'; end if;
    update chat_ttt set board = b, status = g.status, winner = g.winner,
      turn = case when p_user = g.x then g.o else g.x end, updated_at = now()
    where id = g.id returning * into g;
  else raise exception 'BAD_KEY';
  end if;
  return to_jsonb(g);
end $$;

-- Доступ к функциям - только сервисной роли (функция бота).
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'eltar' and p.proname in (
      'c_chat_ext', 'c_member_ext', 'c_member', 'c_on_message', 'c_ext_list', 'c_user_days', 'c_clear', 'c_invited',
      'c_autonote', 'c_autonote_due', 'c_letter_chats', 'c_ttt')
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
