-- Беседы: символы, график человека, топ бесед за день и месяц, график онлайна, расписание и таймер,
-- лимиты команд, доступ к заметкам по рангу, перенос настроек, кружки.
set search_path = eltar;

-- ---------- символы ----------
alter table chat_activity add column if not exists chars integer not null default 0;

create or replace function c_on_message(p_peer bigint, p_user bigint, p_x jsonb default null) -- p_x: {spark, week, hits, need, who, chars}
returns jsonb language plpgsql set search_path = eltar as $$
declare m chat_members; c chats; h integer; v_sp jsonb; v_bg jsonb; v_ch integer := least(5000, greatest(0, coalesce((p_x->>'chars')::int, 0)));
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
  insert into chat_activity (peer_id, user_id, day, msgs, night, morn, chars)
  values (p_peer, p_user, ((now() at time zone 'UTC') + interval '3 hours')::date, 1, (h < 5)::int, (h between 5 and 8)::int, v_ch)
  on conflict (peer_id, day, user_id) do update set msgs = chat_activity.msgs + 1,
    night = chat_activity.night + excluded.night, morn = chat_activity.morn + excluded.morn, chars = chat_activity.chars + excluded.chars;
  select * into c from chats where peer_id = p_peer;
  if not m.banned and (m.muted_until is null or m.muted_until <= now()) then
    if (p_x->>'spark')::boolean then v_sp := c_spark_msg(p_peer, p_user, now()); end if;
    if jsonb_array_length(coalesce(p_x->'hits', '[]'::jsonb)) > 0 then
      v_bg := c_bingo_hit(p_peer, p_user, (p_x->>'week')::int, array(select x::int from jsonb_array_elements_text(p_x->'hits') x),
        array(select x::int from jsonb_array_elements_text(p_x->'need') x), array(select x::boolean from jsonb_array_elements_text(p_x->'who') x));
    end if;
  end if;
  return jsonb_build_object(
    'muted', m.muted_until is not null and m.muted_until > now(),
    'muted_until', m.muted_until, 'banned', m.banned, 'role', m.role,
    'antilink', c.antilink, 'antimat', c.antimat, 'antiflood', c.antiflood, 'flood_n', m.flood_n,
    'trig', c.trig_n > 0,
    'cext', coalesce(c.ext, '{}'::jsonb),
    'immune', coalesce((m.ext->>'immune')::int, 0),
    'ignore', coalesce((m.ext->>'ignore_until')::timestamptz > now(), false),
    'aw', m.ext->>'aw', 'sp', v_sp, 'bg', v_bg,
    'quiz', exists (select 1 from chat_quiz q where q.peer_id = p_peer and q.winner is null
                    and q.started_at > now() - interval '120 seconds'),
    'captcha', exists (select 1 from chat_captcha k where k.peer_id = p_peer and k.user_id = p_user and k.until > now()));
end $$;

create or replace function c_char_top(p_peer bigint, p_days integer, p_limit integer)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(to_jsonb(x) order by x.n desc), '[]'::jsonb) from (
    select user_id u, sum(chars)::bigint n, sum(msgs)::int m from chat_activity
    where peer_id = p_peer and day > ((now() at time zone 'UTC') + interval '3 hours')::date - p_days
    group by user_id having sum(chars) > 0 order by 2 desc limit p_limit) x;
$$;

-- По дням за последние p_days: сообщения и символы одного человека.
create or replace function c_user_graph(p_peer bigint, p_user bigint, p_days integer)
returns jsonb language sql stable set search_path = eltar as $$
  with t as (select ((now() at time zone 'UTC') + interval '3 hours')::date d)
  select jsonb_agg(jsonb_build_object('day', to_char(g, 'YYYY-MM-DD'), 'msgs', coalesce(a.msgs, 0), 'chars', coalesce(a.chars, 0)) order by g)
  from t, generate_series(t.d - (p_days - 1), t.d, interval '1 day') g
  left join chat_activity a on a.peer_id = p_peer and a.user_id = p_user and a.day = g::date;
$$;

-- ---------- топ бесед за день, неделю и месяц ----------
drop function if exists c_chat_rating(integer, bigint);
create or replace function c_chat_rating(p_limit integer, p_peer bigint, p_days integer default 7)
returns jsonb language sql stable set search_path = eltar as $$
  with week as (
    select a.peer_id, a.user_id, sum(least(a.msgs, 200))::int msgs
    from chat_activity a
    where a.peer_id >= 2000000000
      and a.day > ((now() at time zone 'UTC') + interval '3 hours')::date - least(31, greatest(1, p_days))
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

-- ---------- график онлайна ----------
create table if not exists chat_online (
  peer_id bigint not null,
  at      timestamptz not null,
  n       integer not null,
  primary key (peer_id, at)
);
alter table chat_online enable row level security;

-- Кого пора замерить: беседа просила график (ext.onl - когда последний раз смотрели), замера за этот час ещё нет.
create or replace function c_online_due(p_now timestamptz, p_limit integer)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(peer_id), '[]'::jsonb) from (
    select c.peer_id from chats c
    where c.ext ? 'onl' and (c.ext->>'onl')::timestamptz > p_now - interval '14 days'
      and not exists (select 1 from chat_online o where o.peer_id = c.peer_id and o.at = date_trunc('hour', p_now))
    order by c.peer_id limit p_limit) x;
$$;
create or replace function c_online_put(p_peer bigint, p_now timestamptz, p_n integer)
returns void language plpgsql set search_path = eltar as $$
begin
  insert into chat_online (peer_id, at, n) values (p_peer, date_trunc('hour', p_now), p_n) on conflict (peer_id, at) do nothing;
  delete from chat_online where peer_id = p_peer and at < p_now - interval '8 days';
end $$;
create or replace function c_online_get(p_peer bigint, p_now timestamptz)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(jsonb_build_object('at', at, 'n', n) order by at), '[]'::jsonb) from chat_online
  where peer_id = p_peer and at > p_now - interval '24 hours' and n >= 0;
$$;

-- ---------- расписание и таймер ----------
create table if not exists chat_jobs (
  id      bigserial primary key,
  peer_id bigint not null,
  user_id bigint not null,
  cmd     text not null,
  every   integer,             -- минут между запусками; пусто - один раз
  next    timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists chat_jobs_next_idx on chat_jobs (next);
create index if not exists chat_jobs_peer_idx on chat_jobs (peer_id);
alter table chat_jobs enable row level security;

create or replace function c_job(p_op text, p_peer bigint, p_x jsonb default '{}'::jsonb)
returns jsonb language plpgsql set search_path = eltar as $$
declare i bigint;
begin
  if p_op = 'add' then
    perform pg_advisory_xact_lock(p_peer);
    if (select count(*) from chat_jobs where peer_id = p_peer) >= 10 then raise exception 'LIMIT'; end if;
    insert into chat_jobs (peer_id, user_id, cmd, every, next)
      values (p_peer, (p_x->>'u')::bigint, left(p_x->>'cmd', 200), (p_x->>'every')::int, (p_x->>'next')::timestamptz) returning id into i;
    return jsonb_build_object('id', i);
  elsif p_op = 'del' then
    delete from chat_jobs where peer_id = p_peer and id = (p_x->>'id')::bigint;
    if not found then raise exception 'NOT_FOUND'; end if;
    return '{"ok":true}'::jsonb;
  end if;
  return (select coalesce(jsonb_agg(to_jsonb(j) order by j.next), '[]'::jsonb) from chat_jobs j where peer_id = p_peer);
end $$;

-- Забрать то, чему пора: разовое удаляется, повторное переносится. Если бот спал, пропущенные запуски не копятся.
create or replace function c_jobs_take(p_now timestamptz, p_limit integer)
returns jsonb language plpgsql set search_path = eltar as $$
declare r jsonb;
begin
  with due as (
    select id from chat_jobs where next <= p_now order by next limit p_limit for update skip locked
  ), moved as (
    update chat_jobs j set next = j.next + make_interval(mins => j.every) * (1 + floor(extract(epoch from p_now - j.next) / (j.every * 60)))
    from due where j.id = due.id and j.every is not null returning j.*
  ), gone as (
    delete from chat_jobs j using due where j.id = due.id and j.every is null returning j.*
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'peer', peer_id, 'u', user_id, 'cmd', cmd)), '[]'::jsonb) into r
  from (select * from moved union all select * from gone) x;
  return r;
end $$;

-- ---------- лимиты команд ----------
create table if not exists chat_uses (
  peer_id bigint not null,
  user_id bigint not null,
  cmd     text not null,
  day     date not null,
  n       integer not null default 0,
  at      timestamptz not null,
  primary key (peer_id, user_id, cmd)
);
alter table chat_uses enable row level security;

-- p_max - раз в день, p_gap - минут между вызовами (0 - без этого ограничения). 0 - можно, -1 - на сегодня всё, иначе сколько минут ждать.
create or replace function c_use(p_peer bigint, p_user bigint, p_cmd text, p_max integer, p_gap integer, p_day date, p_now timestamptz)
returns integer language plpgsql set search_path = eltar as $$
declare r chat_uses;
begin
  insert into chat_uses (peer_id, user_id, cmd, day, n, at) values (p_peer, p_user, p_cmd, p_day, 0, p_now - interval '100 days') on conflict do nothing;
  select * into r from chat_uses where peer_id = p_peer and user_id = p_user and cmd = p_cmd for update;
  if r.day <> p_day then r.n := 0; end if;
  if p_max > 0 and r.n >= p_max then return -1; end if;
  if p_gap > 0 and r.at > p_now - make_interval(mins => p_gap) then
    return greatest(1, ceil(extract(epoch from r.at + make_interval(mins => p_gap) - p_now) / 60)::int);
  end if;
  update chat_uses set n = r.n + 1, day = p_day, at = p_now where peer_id = p_peer and user_id = p_user and cmd = p_cmd;
  return 0;
end $$;

-- ---------- заметки по рангу ----------
alter table chat_notes add column if not exists rank integer not null default 0;
create or replace function c_note_rank(p_peer bigint, p_name text, p_rank integer)
returns void language plpgsql set search_path = eltar as $$
begin
  update chat_notes set rank = greatest(0, least(5, p_rank)) where peer_id = p_peer and name = p_name;
  if not found then raise exception 'NOT_FOUND'; end if;
end $$;
create or replace function c_note_ranks(p_peer bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_object_agg(name, rank), '{}'::jsonb) from chat_notes where peer_id = p_peer and rank > 0;
$$;

-- ---------- перенос настроек ----------
create or replace function c_chat_copy(p_from bigint, p_to bigint)
returns jsonb language plpgsql set search_path = eltar as $$
declare s chats; v_n integer; v_t integer;
  keys text[] := array['aliases','off','words','rnames','letters','weekly','rp18','rpall','rpnk','kbAll','anon','lv','bg','raid','wmin','lim','lb','pfx','nm','card','qd','pg','bdg'];
begin
  if p_from = p_to then raise exception 'SELF'; end if;
  select * into s from chats where peer_id = p_from;
  if not found then raise exception 'NOT_FOUND'; end if;
  insert into chats (peer_id) values (p_to) on conflict do nothing;
  update chats set welcome = s.welcome, rules = s.rules, antilink = s.antilink, antimat = s.antimat, antiflood = s.antiflood, captcha = s.captcha,
    antibots = s.antibots, leave_kick = s.leave_kick, access = s.access, warn_limit = s.warn_limit,
    ext = (ext - keys) || (select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) from jsonb_each(s.ext) e(k, v) where k = any(keys))
  where peer_id = p_to;
  insert into chat_notes (peer_id, name, body, by, rank)
    select p_to, name, body, by, rank from chat_notes where peer_id = p_from order by name
      limit greatest(0, 100 - (select count(*) from chat_notes where peer_id = p_to))
    on conflict (peer_id, name) do nothing;
  get diagnostics v_n = row_count;
  insert into chat_triggers (peer_id, word, answer, by)
    select p_to, word, answer, by from chat_triggers where peer_id = p_from order by word
      limit greatest(0, 100 - (select count(*) from chat_triggers where peer_id = p_to))
    on conflict do nothing;
  get diagnostics v_t = row_count;
  update chats set trig_n = (select count(*) from chat_triggers where peer_id = p_to) where peer_id = p_to;
  return jsonb_build_object('notes', v_n, 'trig', v_t);
end $$;

-- ---------- кружки ----------
create table if not exists chat_circles (
  id      bigserial primary key,
  peer_id bigint not null,
  name    text not null,
  owner   bigint not null,
  created_at timestamptz not null default now()
);
create unique index if not exists chat_circles_name_idx on chat_circles (peer_id, lower(name));
create table if not exists chat_circle_members (
  peer_id   bigint not null,
  user_id   bigint not null,
  circle_id bigint not null references chat_circles(id) on delete cascade,
  at        timestamptz not null default now(),
  primary key (peer_id, user_id)
);
create index if not exists chat_circle_members_idx on chat_circle_members (circle_id);
alter table chat_circles enable row level security;
alter table chat_circle_members enable row level security;

-- add: {u, name}; join: {u, id}; leave: {u}; kick: {u, who}; drop: {id}. Глава уходит - кружок ведёт следующий, последний уходит - кружка нет.
create or replace function c_circle(p_peer bigint, p_op text, p_x jsonb)
returns jsonb language plpgsql set search_path = eltar as $$
declare u bigint := (p_x->>'u')::bigint; c chat_circles; v bigint;
begin
  perform pg_advisory_xact_lock(p_peer);
  if p_op = 'add' then
    if exists (select 1 from chat_circle_members where peer_id = p_peer and user_id = u) then raise exception 'BUSY'; end if;
    if (select count(*) from chat_circles where peer_id = p_peer) >= 20 then raise exception 'LIMIT'; end if;
    if exists (select 1 from chat_circles where peer_id = p_peer and lower(name) = lower(p_x->>'name')) then raise exception 'TAKEN'; end if;
    insert into chat_circles (peer_id, name, owner) values (p_peer, left(p_x->>'name', 24), u) returning * into c;
    insert into chat_circle_members (peer_id, user_id, circle_id) values (p_peer, u, c.id);
  elsif p_op = 'join' then
    if exists (select 1 from chat_circle_members where peer_id = p_peer and user_id = u) then raise exception 'BUSY'; end if;
    select * into c from chat_circles where peer_id = p_peer and id = (p_x->>'id')::bigint;
    if not found then raise exception 'NOT_FOUND'; end if;
    if (select count(*) from chat_circle_members where circle_id = c.id) >= 30 then raise exception 'LIMIT'; end if;
    insert into chat_circle_members (peer_id, user_id, circle_id) values (p_peer, u, c.id);
  elsif p_op in ('leave', 'kick') then
    v := case when p_op = 'kick' then (p_x->>'who')::bigint else u end;
    select x.* into c from chat_circles x join chat_circle_members m on m.circle_id = x.id where m.peer_id = p_peer and m.user_id = v;
    if not found then raise exception 'NOT_FOUND'; end if;
    if p_op = 'kick' and (c.owner <> u or v = u) then raise exception 'NOT_FOUND'; end if;
    delete from chat_circle_members where peer_id = p_peer and user_id = v;
    if c.owner = v then
      select user_id into v from chat_circle_members where circle_id = c.id order by at, user_id limit 1;
      if v is null then delete from chat_circles where id = c.id; else update chat_circles set owner = v where id = c.id; end if;
    end if;
  elsif p_op = 'drop' then
    delete from chat_circles where peer_id = p_peer and id = (p_x->>'id')::bigint returning * into c;
    if not found then raise exception 'NOT_FOUND'; end if;
  else raise exception 'BAD_KEY';
  end if;
  return to_jsonb(c);
end $$;

-- Кружки беседы: сколько людей и сообщений за 7 дней.
create or replace function c_circles(p_peer bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(to_jsonb(x) order by x.msgs desc, x.id), '[]'::jsonb) from (
    select c.id, c.name, c.owner, count(m.user_id)::int n, coalesce(sum(a.s), 0)::int msgs from chat_circles c
    join chat_circle_members m on m.circle_id = c.id
    left join lateral (select sum(msgs) s from chat_activity a where a.peer_id = p_peer and a.user_id = m.user_id
      and a.day > ((now() at time zone 'UTC') + interval '3 hours')::date - 7) a on true
    where c.peer_id = p_peer group by c.id) x;
$$;
create or replace function c_circle_of(p_peer bigint, p_user bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select to_jsonb(c) || jsonb_build_object('who', (select jsonb_agg(user_id order by at, user_id) from chat_circle_members where circle_id = c.id))
  from chat_circles c join chat_circle_members m on m.circle_id = c.id where m.peer_id = p_peer and m.user_id = p_user;
$$;

do $$ declare f record; t text; begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'eltar' and p.proname in ('c_on_message', 'c_char_top', 'c_user_graph', 'c_chat_rating', 'c_online_due', 'c_online_put', 'c_online_get',
      'c_job', 'c_jobs_take', 'c_use', 'c_note_rank', 'c_note_ranks', 'c_chat_copy', 'c_circle', 'c_circles', 'c_circle_of')
  loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon, authenticated', f.sig); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f.sig); end if;
  end loop;
  foreach t in array array['chat_online', 'chat_jobs', 'chat_uses', 'chat_circles', 'chat_circle_members'] loop
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on %I from anon, authenticated', t); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant select, insert, update, delete on %I to service_role', t); end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant usage, select on sequence chat_jobs_id_seq, chat_circles_id_seq to service_role;
  end if;
end $$;

reset search_path;
