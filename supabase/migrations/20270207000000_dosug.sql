-- Досуг: личные записи без героя, письма себе, партии по ссылке; беседам - звания, серия, цитаты, поздравления.
set search_path = eltar;

create table if not exists me (
  user_id  bigint primary key,
  data     jsonb not null default '{}',
  version  integer not null default 0,
  tale     boolean not null default false, -- присылать сказку вечером
  tale_day date,
  at       timestamptz not null default now()
);
create index if not exists me_tale on me (tale_day) where tale;
create table if not exists letters_self (
  id      bigserial primary key,
  user_id bigint not null,
  body    text not null,
  at      timestamptz not null default now(),
  due     timestamptz not null,
  sent    boolean not null default false
);
create index if not exists letters_self_due on letters_self (due) where not sent;
create index if not exists letters_self_user on letters_self (user_id) where not sent;
create table if not exists link_games (
  code    text primary key,
  a       bigint not null,
  b       bigint,
  state   jsonb not null,
  version integer not null default 0,
  done    boolean not null default false,
  at      timestamptz not null default now()
);
create index if not exists link_games_a on link_games (a, at desc) where not done;
create index if not exists link_games_b on link_games (b, at desc) where not done;
create table if not exists chat_quotes (
  id      bigserial primary key,
  peer_id bigint not null,
  who     bigint not null,
  by_id   bigint not null,
  body    text not null,
  at      timestamptz not null default now(),
  unique (peer_id, who, body)
);
create index if not exists chat_quotes_peer on chat_quotes (peer_id, id desc);
alter table me enable row level security;
alter table letters_self enable row level security;
alter table link_games enable row level security;
alter table chat_quotes enable row level security;
alter table chat_activity add column if not exists night integer not null default 0;
alter table chat_activity add column if not exists morn integer not null default 0;

-- прежняя функция плюс счёт ночных и утренних сообщений
create or replace function c_on_message(p_peer bigint, p_user bigint)
returns jsonb language plpgsql set search_path = eltar as $$
declare m chat_members; c chats; h integer;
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
  if m.ext ?| array['left_at', 'jn', 'jw'] then
    update chat_members set ext = ext - array['left_at', 'jn', 'jw'] where peer_id = p_peer and user_id = p_user returning * into m;
  end if;
  h := extract(hour from (now() at time zone 'UTC') + interval '3 hours');
  insert into chat_activity (peer_id, user_id, day, msgs, night, morn)
  values (p_peer, p_user, ((now() at time zone 'UTC') + interval '3 hours')::date, 1, (h < 5)::int, (h between 5 and 8)::int)
  on conflict (peer_id, day, user_id) do update set msgs = chat_activity.msgs + 1,
    night = chat_activity.night + excluded.night, morn = chat_activity.morn + excluded.morn;
  select * into c from chats where peer_id = p_peer;
  return jsonb_build_object(
    'muted', m.muted_until is not null and m.muted_until > now(),
    'muted_until', m.muted_until, 'banned', m.banned, 'role', m.role,
    'antilink', c.antilink, 'antimat', c.antimat, 'antiflood', c.antiflood, 'flood_n', m.flood_n,
    'trig', c.trig_n > 0,
    'cext', coalesce(c.ext, '{}'::jsonb),
    'immune', coalesce((m.ext->>'immune')::int, 0),
    'ignore', coalesce((m.ext->>'ignore_until')::timestamptz > now(), false),
    'aw', m.ext->>'aw',
    'quiz', exists (select 1 from chat_quiz q where q.peer_id = p_peer and q.winner is null
                    and q.started_at > now() - interval '120 seconds'),
    'captcha', exists (select 1 from chat_captcha k where k.peer_id = p_peer and k.user_id = p_user and k.until > now()));
end $$;

create or replace function g_me_get(p_user bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object('data', data, 'version', version, 'tale', tale) from me where user_id = p_user;
$$;
-- Записать; false - кто-то успел раньше, перечитать и повторить.
create or replace function g_me_save(p_user bigint, p_data jsonb, p_version integer, p_tale boolean)
returns boolean language plpgsql set search_path = eltar as $$
begin
  if p_version < 0 then
    insert into me (user_id, data, tale) values (p_user, p_data, p_tale) on conflict do nothing;
  else
    update me set data = p_data, tale = p_tale, version = version + 1, at = now() where user_id = p_user and version = p_version;
  end if;
  return found;
end $$;
-- Кому пора сказку: сразу отмечаем, чтобы не прислать дважды.
create or replace function g_me_tales(p_day date, p_limit integer)
returns jsonb language sql set search_path = eltar as $$
  with x as (update me set tale_day = p_day where user_id in (
    select user_id from me where tale and tale_day is distinct from p_day order by user_id limit p_limit for update skip locked) returning user_id)
  select coalesce(jsonb_agg(user_id), '[]'::jsonb) from x;
$$;

create or replace function g_ls_add(p_user bigint, p_body text, p_due timestamptz, p_max integer)
returns integer language plpgsql set search_path = eltar as $$
declare n integer;
begin
  perform pg_advisory_xact_lock(hashtext('ls'), hashtext(p_user::text));
  select count(*) into n from letters_self where user_id = p_user and not sent;
  if n >= p_max then raise exception 'LS_MAX'; end if;
  insert into letters_self (user_id, body, due) values (p_user, p_body, p_due);
  return n + 1;
end $$;
create or replace function g_ls_info(p_user bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object('n', count(*), 'next', min(due)) from letters_self where user_id = p_user and not sent;
$$;
create or replace function g_ls_due(p_now timestamptz, p_limit integer)
returns jsonb language sql set search_path = eltar as $$
  with x as (update letters_self set sent = true where id in (
    select id from letters_self where not sent and due <= p_now order by due limit p_limit for update skip locked) returning user_id, body, at)
  select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from x;
$$;

create or replace function g_lg_new(p_code text, p_a bigint, p_state jsonb, p_max integer)
returns void language plpgsql set search_path = eltar as $$
begin
  delete from link_games where at < now() - interval '30 days';
  delete from link_games where code in (select code from link_games where a = p_a and not done order by at desc offset greatest(p_max - 1, 0));
  insert into link_games (code, a, state) values (p_code, p_a, p_state);
end $$;
create or replace function g_lg_get(p_code text)
returns jsonb language sql stable set search_path = eltar as $$ select to_jsonb(g) from link_games g where code = p_code; $$;
create or replace function g_lg_save(p_code text, p_version integer, p_b bigint, p_state jsonb, p_done boolean)
returns boolean language plpgsql set search_path = eltar as $$
begin
  update link_games set state = p_state, b = p_b, done = p_done, version = version + 1, at = now() where code = p_code and version = p_version and not done;
  return found;
end $$;
create or replace function g_lg_mine(p_user bigint, p_limit integer)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(to_jsonb(q)), '[]'::jsonb) from (
    select * from link_games where not done and (a = p_user or b = p_user) order by at desc limit p_limit) q;
$$;

create or replace function c_qt_add(p_peer bigint, p_who bigint, p_by bigint, p_body text, p_max integer)
returns bigint language plpgsql set search_path = eltar as $$
declare r bigint;
begin
  insert into chat_quotes (peer_id, who, by_id, body) values (p_peer, p_who, p_by, p_body) on conflict do nothing returning id into r;
  delete from chat_quotes where peer_id = p_peer and id in (select id from chat_quotes where peer_id = p_peer order by id desc offset p_max);
  return r;
end $$;
create or replace function c_qt_get(p_peer bigint, p_who bigint)
returns jsonb language sql volatile set search_path = eltar as $$
  select to_jsonb(q) || jsonb_build_object('n', (select count(*) from chat_quotes where peer_id = p_peer))
  from chat_quotes q where peer_id = p_peer and (p_who is null or who = p_who) order by random() limit 1;
$$;
-- Убрать может тот, чьи слова, тот, кто записал, или админ беседы.
create or replace function c_qt_del(p_peer bigint, p_id bigint, p_user bigint, p_admin boolean)
returns boolean language plpgsql set search_path = eltar as $$
begin
  delete from chat_quotes where peer_id = p_peer and id = p_id and (p_admin or p_user in (who, by_id));
  return found;
end $$;

-- Звания за неделю: по первому в каждом деле.
create or replace function c_titles(p_peer bigint, p_from date, p_to date)
returns jsonb language sql stable set search_path = eltar as $$
  with a as (select user_id, sum(msgs)::int m, sum(night)::int n, sum(morn)::int o, count(*)::int d from chat_activity
    where peer_id = p_peer and day >= p_from and day < p_to group by 1)
  select jsonb_build_object(
    'msgs', (select jsonb_build_object('u', user_id, 'n', m) from a order by m desc, user_id limit 1),
    'night', (select jsonb_build_object('u', user_id, 'n', n) from a where n >= 5 order by n desc, user_id limit 1),
    'morn', (select jsonb_build_object('u', user_id, 'n', o) from a where o >= 5 order by o desc, user_id limit 1),
    'days', (select jsonb_build_object('u', user_id, 'n', d) from a where d >= 2 order by d desc, m desc, user_id limit 1),
    'quote', (select jsonb_build_object('u', who, 'n', count(*)) from chat_quotes where peer_id = p_peer
      and (at at time zone 'Europe/Moscow')::date >= p_from and (at at time zone 'Europe/Moscow')::date < p_to group by who order by count(*) desc, who limit 1));
$$;
-- Сколько дней подряд писали хотя бы двое. Сегодня ещё не кончилось, поэтому серию не рвёт.
create or replace function c_streak(p_peer bigint, p_day date)
returns jsonb language sql stable set search_path = eltar as $$
  with d as (select day from chat_activity where peer_id = p_peer and day <= p_day group by day having count(*) >= 2),
  g as (select day, day - (row_number() over (order by day))::int as k from d),
  s as (select count(*)::int n, max(day) e from g group by k)
  select jsonb_build_object('now', coalesce((select n from s where e >= p_day - 1 order by e desc limit 1), 0),
    'best', coalesce((select max(n) from s), 0), 'today', (select count(*) from chat_activity where peer_id = p_peer and day = p_day));
$$;
create or replace function c_bd_due(p_md text, p_limit integer)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(to_jsonb(q)), '[]'::jsonb) from (
    select m.peer_id, jsonb_agg(m.user_id order by m.user_id) as ids from chat_members m join chats c on c.peer_id = m.peer_id
    where m.ext->>'bd' = p_md and not (m.ext ? 'left_at') and not m.banned and coalesce((c.ext->>'bdg')::boolean, true)
      and exists (select 1 from chat_activity a where a.peer_id = m.peer_id and a.day > current_date - 30)
    group by m.peer_id order by m.peer_id limit p_limit) q;
$$;
create or replace function c_qd_due(p_limit integer)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(peer_id), '[]'::jsonb) from (select peer_id from chats where coalesce((ext->>'qd')::boolean, false) order by peer_id limit p_limit) q;
$$;
create or replace function c_seen(p_peer bigint, p_user bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object('msgs', msgs, 'first', first_seen) from chat_members where peer_id = p_peer and user_id = p_user;
$$;

do $$ declare f record; t text; begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'eltar' and (p.proname like 'g\_me\_%' or p.proname like 'g\_ls\_%' or p.proname like 'g\_lg\_%' or p.proname like 'c\_qt\_%'
      or p.proname in ('c_on_message', 'c_titles', 'c_streak', 'c_bd_due', 'c_qd_due', 'c_seen'))
  loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon, authenticated', f.sig); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f.sig); end if;
  end loop;
  foreach t in array array['me', 'letters_self', 'link_games', 'chat_quotes'] loop
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on %I from anon, authenticated', t); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant select, insert, update, delete on %I to service_role', t); end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'service_role') then grant usage, select on all sequences in schema eltar to service_role; end if;
end $$;

reset search_path;
