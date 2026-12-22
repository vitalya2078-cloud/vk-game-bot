-- Готовность к росту: очередь рассылок, лёгкие ночные копии, метки рекламы, награда за беседу, напоминания по страницам.
set search_path = eltar;

-- ---------- очередь рассылок: одна строка - одно сообщение до 100 получателей ----------
create table if not exists outbox (
  id    bigserial primary key,
  text  text not null,
  ids   jsonb not null,
  tries integer not null default 0,
  at    timestamptz not null default now()
);
alter table outbox enable row level security;

create or replace function g_out_add(p_text text, p_ids jsonb, p_size integer, p_tries integer)
returns jsonb language plpgsql set search_path = eltar as $$
declare n integer;
begin
  insert into outbox (text, ids, tries)
    select p_text, jsonb_agg(v order by o), p_tries from jsonb_array_elements(p_ids) with ordinality x(v, o) group by (o - 1) / p_size order by (o - 1) / p_size;
  get diagnostics n = row_count;
  return jsonb_build_object('parts', n);
end $$;

-- Взять часть: строка сразу удаляется, поэтому двух одинаковых сообщений не будет.
create or replace function g_out_take()
returns jsonb language sql set search_path = eltar as $$
  delete from outbox where id = (select id from outbox where at <= now() order by id limit 1 for update skip locked)
  returning jsonb_build_object('text', text, 'ids', ids, 'tries', tries);
$$;

create or replace function g_mark_blocked(p_ids jsonb)
returns jsonb language plpgsql set search_path = eltar as $$
begin
  update players set data = data || '{"nb": true}'::jsonb, version = version + 1
    where id in (select x::bigint from jsonb_array_elements_text(p_ids) x) and not data ? 'nb';
  return jsonb_build_object('ok', true);
end $$;

-- Из этих людей - те, кому можно писать.
create or replace function g_can_write(p_ids jsonb)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(id), '[]'::jsonb) from players
  where id in (select x::bigint from jsonb_array_elements_text(p_ids) x) and not banned and not data ? 'noN' and not data ? 'nb';
$$;

create or replace function g_active_ids(p_days integer)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object('n', count(*), 'ids', coalesce(jsonb_agg(id) filter (where not data ? 'noN' and not data ? 'nb'), '[]'::jsonb))
  from players where not banned and last_seen > now() - make_interval(days => p_days);
$$;

-- Напоминания: по страницам, чтобы дошла очередь до каждого.
create or replace function g_notify_page(p_after bigint, p_limit integer)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(jsonb_build_object('p', to_jsonb(x), 'seen', floor(extract(epoch from x.last_seen) * 1000)) order by x.id), '[]'::jsonb) from (
    select * from players
    where id > p_after and not banned and last_seen > now() - interval '14 days' and not data ? 'noN' and not data ? 'nb'
    order by id limit p_limit
  ) x;
$$;

-- ---------- ночные копии: только то, что изменилось ----------
alter table players_backup add column if not exists h text;
alter table chats_backup add column if not exists h text;
create index if not exists players_backup_id on players_backup (id, day desc);
create index if not exists chats_backup_id on chats_backup (peer_id, day desc);
-- целые таблицы, без которых пропадут вещи, золото и вклад игроков
create table if not exists tables_backup (
  day  date not null,
  tbl  text not null,
  rows jsonb not null,
  primary key (day, tbl)
);
alter table tables_backup enable row level security;

create or replace function g_backup()
returns jsonb language plpgsql set search_path = eltar as $$
declare d date := (now() at time zone 'Europe/Moscow')::date; n integer; c integer; t text;
begin
  delete from players_backup where day = d;
  insert into players_backup (day, id, row, h)
    select d, x.id, x.j, md5(x.j::text) from (select id, to_jsonb(p) j from players p) x
    where md5(x.j::text) is distinct from (select b.h from players_backup b where b.id = x.id order by b.day desc limit 1);
  get diagnostics n = row_count;
  -- старше недели храним одну последнюю копию героя; удалённого героя - 30 дней
  delete from players_backup b where b.day < d - 7
    and (exists (select 1 from players_backup z where z.id = b.id and z.day > b.day and z.day <= d - 7)
      or (b.day < d - 30 and not exists (select 1 from players p where p.id = b.id)));
  delete from chats_backup where day = d;
  insert into chats_backup (day, peer_id, row, h)
    select d, x.peer_id, x.j, md5(x.j::text) from (select peer_id, to_jsonb(q) j from chats q) x
    where md5(x.j::text) is distinct from (select b.h from chats_backup b where b.peer_id = x.peer_id order by b.day desc limit 1);
  get diagnostics c = row_count;
  delete from chats_backup b where b.day < d - 7
    and exists (select 1 from chats_backup z where z.peer_id = b.peer_id and z.day > b.day and z.day <= d - 7);
  delete from tables_backup where day = d or day < d - 7;
  foreach t in array array['guilds', 'market', 'auctions', 'builds', 'build_gifts', 'marriages', 'treasury', 'donors', 'donut_grants', 'promo_codes', 'promo_uses', 'referrals'] loop
    execute format('insert into tables_backup (day, tbl, rows) select $1, %L, coalesce(jsonb_agg(to_jsonb(q)), ''[]''::jsonb) from %I q', t, t) using d;
  end loop;
  return jsonb_build_object('day', d, 'players', n, 'chats', c);
end $$;

-- ---------- метки рекламы: ссылка vk.me/club...?ref=метка ----------
create table if not exists sources (
  player_id bigint primary key,
  src       text not null,
  at        timestamptz not null default now()
);
create index if not exists sources_src on sources (src, at);
alter table sources enable row level security;

create or replace function g_src_set(p_player bigint, p_src text)
returns jsonb language plpgsql set search_path = eltar as $$
begin
  insert into sources (player_id, src) values (p_player, p_src) on conflict do nothing;
  return jsonb_build_object('ok', found);
end $$;

-- came - открыли бота, hero - создали героя, d1n - у скольких следующий день уже прошёл, d1 - вернулись в него
create or replace function g_src_report(p_today date, p_days integer, p_limit integer)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(to_jsonb(x) order by x.came desc, x.src), '[]'::jsonb) from (
    select s.src, count(*) came, count(p.id) hero,
      count(*) filter (where p.level >= 5 or coalesce((p.data->>'rb')::int, 0) > 0) lvl5,
      count(*) filter (where c.d <= p_today - 2) d1n,
      count(*) filter (where c.d <= p_today - 2 and exists (select 1 from visits v where v.player_id = p.id and v.day = c.d + 1)) d1
    from sources s left join players p on p.id = s.player_id
      left join lateral (select (p.created_at at time zone 'Europe/Moscow')::date d) c on true
    where s.at > now() - make_interval(days => p_days)
    group by s.src order by count(*) desc, s.src limit p_limit
  ) x;
$$;

-- ---------- награда за живую беседу ----------
create table if not exists chat_invites (
  peer_id bigint primary key,
  by_id   bigint not null,
  at      timestamptz not null default now(),
  paid_at timestamptz
);
create index if not exists chat_invites_by on chat_invites (by_id, paid_at);
alter table chat_invites enable row level security;
-- герой засчитывается только одной беседе
create table if not exists chat_invite_heroes (
  player_id bigint primary key,
  peer_id   bigint not null
);
alter table chat_invite_heroes enable row level security;

create or replace function g_chat_invite(p_peer bigint, p_by bigint)
returns jsonb language plpgsql set search_path = eltar as $$
begin
  -- бот здесь уже бывал: награды за повторное добавление нет
  if exists (select 1 from chat_activity where peer_id = p_peer) then return jsonb_build_object('ok', false); end if;
  insert into chat_invites (peer_id, by_id) values (p_peer, p_by) on conflict do nothing;
  return jsonb_build_object('ok', found);
end $$;

-- Живая беседа: не меньше p_need чужих героев с уровнем p_level, каждый писал в ней хотя бы p_active разных дней.
create or replace function g_chat_rewards(p_need integer, p_level integer, p_active integer, p_gems integer, p_max integer)
returns jsonb language plpgsql set search_path = eltar as $$
declare c record; ids bigint[]; r jsonb := '[]'::jsonb;
begin
  for c in select i.* from chat_invites i where i.paid_at is null and i.at > now() - interval '60 days' and exists (select 1 from players p where p.id = i.by_id and not p.banned)
           order by i.at for update skip locked loop
    continue when (select count(*) from chat_invites z where z.by_id = c.by_id and z.paid_at > now() - interval '30 days') >= p_max;
    select array_agg(x.user_id) into ids from (
      select a.user_id from chat_activity a join players p on p.id = a.user_id
      where a.peer_id = c.peer_id and a.user_id <> c.by_id and not p.banned and (p.level >= p_level or coalesce((p.data->>'rb')::int, 0) > 0)
        and not exists (select 1 from chat_invite_heroes h where h.player_id = a.user_id)
      group by a.user_id having count(*) filter (where a.msgs > 0) >= p_active
    ) x;
    continue when coalesce(array_length(ids, 1), 0) < p_need;
    insert into chat_invite_heroes (player_id, peer_id) select unnest(ids), c.peer_id;
    update chat_invites set paid_at = now() where peer_id = c.peer_id;
    update players set gems = gems + p_gems, version = version + 1 where id = c.by_id;
    r := r || jsonb_build_object('peer', c.peer_id, 'by', c.by_id, 'heroes', array_length(ids, 1), 'title', (select title from chats where peer_id = c.peer_id));
  end loop;
  return r;
end $$;

create or replace function g_chat_invites_of(p_by bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object('all', count(*), 'paid', count(paid_at)) from chat_invites where by_id = p_by;
$$;

-- отметки событий ВК нужны только против повторов: хватает суток; свои отметки бота (с двоеточием) живут три дня
create or replace function g_cleanup()
returns jsonb language sql set search_path = eltar as $$
  delete from events where created_at < now() - interval '3 days' or (created_at < now() - interval '1 day' and event_id not like '%:%');
  update duels set status = 'expired' where status = 'open'
    and created_at < now() - case when peer_id < 2000000000 then interval '30 minutes' else interval '5 minutes' end;
  delete from duels where created_at < now() - interval '7 days';
  delete from errors where at < now() - interval '30 days';
  delete from market where status <> 'open' and closed_at < now() - interval '30 days';
  select jsonb_build_object('ok', true);
$$;

do $$
declare f record; t text;
begin
  foreach t in array array['outbox', 'tables_backup', 'sources', 'chat_invites', 'chat_invite_heroes'] loop
    execute format('revoke all on table %I from public', t);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on table %I from anon, authenticated', t); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant all on table %I to service_role', t); end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'service_role') then grant usage, select on sequence outbox_id_seq to service_role; end if;
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'eltar' and p.proname in ('g_out_add', 'g_out_take', 'g_mark_blocked', 'g_can_write', 'g_active_ids', 'g_notify_page', 'g_backup', 'g_src_set', 'g_src_report',
             'g_chat_invite', 'g_chat_rewards', 'g_chat_invites_of', 'g_cleanup')
  loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon, authenticated', f.sig); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f.sig); end if;
  end loop;
end $$;

reset search_path;
