-- Марафон вопросов, срок брака, уровень беседы на витрине.
set search_path = eltar;

create table if not exists chat_mara (
  peer_id bigint not null references chats (peer_id) on delete cascade, user_id bigint not null, day date not null,
  pts integer not null default 0, n integer not null default 0, primary key (peer_id, day, user_id)
);
create index if not exists chat_mara_day_idx on chat_mara (day);
alter table chat_mara enable row level security;
create or replace function c_mara_add(p_peer bigint, p_user bigint, p_day date, p_pts integer)
returns void language sql set search_path = eltar as $$
  insert into chat_mara (peer_id, user_id, day, pts, n) values (p_peer, p_user, p_day, greatest(0, p_pts), 1)
  on conflict (peer_id, day, user_id) do update set pts = chat_mara.pts + excluded.pts, n = chat_mara.n + 1;
$$;
create or replace function c_mara_top(p_peer bigint, p_from date)
returns jsonb language sql stable set search_path = eltar as $$
  with c as (select peer_id, sum(pts) as p from chat_mara where day >= p_from group by peer_id),
    r as (select peer_id, rank() over (order by p desc) as k from c)
  select jsonb_build_object(
    'top', (select coalesce(jsonb_agg(jsonb_build_object('id', user_id, 'pts', pts, 'n', n) order by pts desc, user_id), '[]'::jsonb) from
      (select user_id, sum(pts) as pts, sum(n) as n from chat_mara where peer_id = p_peer and day >= p_from group by user_id order by 2 desc, 1 limit 10) t),
    'place', coalesce((select k from r where peer_id = p_peer), 0), 'of', (select count(*) from r));
$$;

-- ---------------- уровень беседы ----------------
create or replace function c_chat_lvl(p_peer bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object('all', (select coalesce(sum(msgs), 0) from chat_members where peer_id = p_peer),
    'people', count(distinct user_id), 'msgs', coalesce(sum(msgs), 0)) from chat_activity where peer_id = p_peer and day > current_date - 7;
$$;
-- Случайная беседа: живые выпадают чаще, но шанс есть у каждой.
create or replace function c_show_pick(p_peer bigint, p_skip bigint)
returns jsonb language sql volatile set search_path = eltar as $$
  with l as (
    select o.id, o.peer_id, o.body, count(distinct a.user_id) as people, sum(a.msgs) as msgs
    from chat_offers o join chats c on c.peer_id = o.peer_id join chat_activity a on a.peer_id = o.peer_id and a.day > current_date - 7
    where o.kind = 'show' and o.state = 'ok' and o.peer_id <> p_peer and c.bot_admin and not c.ext ? 'gone'
    group by o.id, o.peer_id, o.body)
  select jsonb_build_object('id', id, 'peer', peer_id, 'title', body->>'title', 'about', body->>'about', 'people', people, 'msgs', msgs,
    'all', (select coalesce(sum(m.msgs), 0) from chat_members m where m.peer_id = l.peer_id))
  from l order by (id = coalesce(p_skip, 0)), power(random(), 1.0 / (1 + ln(1 + people) + ln(1 + msgs))) desc limit 1;
$$;

-- ---------------- срок брака ----------------
alter table marriages add column if not exists until timestamptz;  -- null - навсегда
alter table marriages add column if not exists warned boolean not null default false;
create index if not exists marriages_until_idx on marriages (until) where until is not null;
-- Закончившиеся по сроку: 30 дней их можно вернуть вместе с очагом.
create table if not exists marriage_past (
  peer_id bigint not null, a bigint not null, b bigint not null, body jsonb not null, at timestamptz not null default now(), primary key (peer_id, a, b)
);
alter table marriage_past enable row level security;
create or replace function c_wed_new() returns trigger language plpgsql set search_path = eltar as $$
declare d integer;
begin
  if new.until is null then
    select (ext->>'mt')::int into d from chats where peer_id = new.peer_id;
    if d > 0 then new.until := now() + make_interval(days => d); end if;
  end if;
  return new;
end $$;
drop trigger if exists marriages_until on marriages;
create trigger marriages_until before insert on marriages for each row execute function c_wed_new();

create or replace function c_wed_term(p_peer bigint, p_days integer)
returns void language sql set search_path = eltar as $$
  update marriages set warned = false, until = case when p_days > 0 then now() + make_interval(days => p_days) end where peer_id = p_peer;
$$;
create or replace function c_wed_ext(p_peer bigint, p_user bigint, p_cost integer)
returns jsonb language plpgsql set search_path = eltar as $$
declare m marriages; o marriage_past; d integer; v timestamptz; v_n bigint;
begin
  select coalesce((ext->>'mt')::int, 0) into d from chats where peer_id = p_peer for update;
  select * into m from marriages where peer_id = p_peer and p_user in (a, b) for update;
  if found then
    if m.until is null or coalesce(d, 0) = 0 then return '{"ok":false,"reason":"free"}'::jsonb; end if;
    v := greatest(m.until, now()) + make_interval(days => d);
    if v > now() + interval '366 days' then return jsonb_build_object('ok', false, 'reason', 'max', 'until', m.until); end if;
  else
    select * into o from marriage_past where peer_id = p_peer and p_user in (a, b) and at > now() - interval '30 days'
      and c_partner(p_peer, a) is null and c_partner(p_peer, b) is null order by at desc limit 1 for update;
    if not found then return '{"ok":false,"reason":"none"}'::jsonb; end if;
    v := now() + make_interval(days => greatest(coalesce(d, 0), 30));
  end if;
  if c_spark_add(p_peer, p_user, -p_cost, 0) is null then
    select n into v_n from chat_sparks where peer_id = p_peer and user_id = p_user;
    return jsonb_build_object('ok', false, 'reason', 'poor', 'n', coalesce(v_n, 0));
  end if;
  if o.peer_id is not null then
    insert into marriages select (jsonb_populate_record(null::marriages, o.body || jsonb_build_object('until', v, 'warned', false))).* returning * into m;
    delete from marriage_past where peer_id = o.peer_id and a = o.a and b = o.b;
  else
    update marriages set until = v, warned = false where peer_id = m.peer_id and a = m.a and b = m.b;
  end if;
  return jsonb_build_object('ok', true, 'until', v, 'a', m.a, 'b', m.b, 'back', o.peer_id is not null);
end $$;
-- Кому напомнить за три дня и чей срок вышел. Без напоминания брак не кончается.
create or replace function c_wed_due(p_now timestamptz)
returns jsonb language plpgsql set search_path = eltar as $$
declare w jsonb; e jsonb;
begin
  with x as (select peer_id, a, b from marriages where until <= p_now and warned order by until limit 20 for update),
    d as (delete from marriages m using x where m.peer_id = x.peer_id and m.a = x.a and m.b = x.b returning m.*),
    i as (insert into marriage_past (peer_id, a, b, body, at) select peer_id, a, b, to_jsonb(d), p_now from d
      on conflict (peer_id, a, b) do update set body = excluded.body, at = excluded.at returning peer_id, a, b)
  select coalesce(jsonb_agg(jsonb_build_object('peer', peer_id, 'a', a, 'b', b, 'end', true)), '[]'::jsonb) into e from i;
  with x as (select peer_id, a, b from marriages where until <= p_now + interval '3 days' and not warned order by until limit 20 for update),
    u as (update marriages m set warned = true, until = greatest(m.until, p_now + interval '3 days') from x where m.peer_id = x.peer_id and m.a = x.a and m.b = x.b returning m.peer_id, m.a, m.b)
  select coalesce(jsonb_agg(jsonb_build_object('peer', peer_id, 'a', a, 'b', b, 'end', false)), '[]'::jsonb) into w from u;
  delete from marriage_past where at < p_now - interval '30 days';
  return e || w;
end $$;

create or replace function c_marriages(p_peer bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(jsonb_build_object('a', a, 'b', b, 'since', since, 'until', until) order by since), '[]'::jsonb)
  from marriages where peer_id = p_peer;
$$;

do $$ declare f record; t text; begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'eltar' and p.proname in ('c_mara_add', 'c_mara_top', 'c_chat_lvl', 'c_show_pick', 'c_wed_new', 'c_wed_term', 'c_wed_ext', 'c_wed_due', 'c_marriages')
  loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon, authenticated', f.sig); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f.sig); end if;
  end loop;
  foreach t in array array['chat_mara', 'marriage_past'] loop
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on %I from anon, authenticated', t); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant select, insert, update, delete on %I to service_role', t); end if;
  end loop;
end $$;

reset search_path;
