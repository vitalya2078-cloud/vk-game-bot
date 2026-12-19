-- Новые возможности: напоминания, арена, сезоны, мировой босс, рынок, приглашения,
-- беседы (викторина, пара дня, активность по дням, антимат, антифлуд, гильдия беседы),
-- журнал ошибок и расширенная статистика админа.
-- Файл можно применять повторно. Всё в схеме eltar, доступ только у service_role.
create schema if not exists eltar;
set search_path = eltar;

-- ---------- игроки: колонки для рейтингов (вычисляются из data) ----------
alter table players add column if not exists arena integer generated always as (coalesce((data->>'ar')::int, 1000)) stored;
alter table players add column if not exists sp integer generated always as (coalesce((data->>'sp')::int, 0)) stored;
alter table players add column if not exists sid integer generated always as (coalesce((data->>'sid')::int, 0)) stored;
create index if not exists players_arena_idx on players (arena desc);
create index if not exists players_season_idx on players (sid, sp desc);
create index if not exists players_seen_idx on players (last_seen desc);

-- текущий сезон: год*12 + месяц (0..11) по Москве
create or replace function g_season_now()
returns integer language sql stable set search_path = eltar as $$
  select (extract(year from (now() at time zone 'UTC') + interval '3 hours')::int * 12
          + extract(month from (now() at time zone 'UTC') + interval '3 hours')::int - 1);
$$;

create or replace function g_top(p_by text, p_limit integer)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', x.id, 'num', x.num, 'name', x.name, 'cls', x.cls, 'level', x.level,
           'gold', x.gold, 'pvp', x.pvp, 'arena', x.arena, 'sp', x.sp, 'title', x.data->>'title')), '[]'::jsonb)
  from (
    select * from players where not banned
      and (p_by <> 'season' or (sid = g_season_now() and sp > 0))
      and (p_by <> 'arena' or data ? 'ar')
    order by case when p_by = 'gold' then gold
                  when p_by = 'pvp' then pvp
                  when p_by = 'arena' then arena
                  when p_by = 'season' then sp
                  else level::bigint * 1000000000 + xp end desc, id
    limit p_limit
  ) x;
$$;

-- Сохранение служебных отметок (напоминания) без изменения last_seen: игрок не «заходил».
create or replace function g_player_mark(p_id bigint, p_version integer, p_data jsonb)
returns jsonb language sql set search_path = eltar as $$
  update players set data = p_data, version = version + 1
  where id = p_id and version = p_version
  returning jsonb_build_object('ok', true);
$$;

-- Кандидаты для напоминаний: заходили за 14 дней, напоминания не выключены.
create or replace function g_notify_candidates(p_limit integer)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from (
    select * from players
    where not banned and last_seen > now() - interval '14 days'
      and not (data ? 'noN') and not (data ? 'nb')
    order by last_seen desc limit p_limit
  ) x;
$$;

-- Активные игроки (для силы мирового босса и рассылки о нём).
create or replace function g_active_players(p_days integer, p_limit integer)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from (
    select * from players
    where not banned and last_seen > now() - make_interval(days => p_days)
    order by last_seen desc limit p_limit
  ) x;
$$;

-- ---------- арена ----------
-- Соперники с близким рейтингом (код выбирает из них случайно).
create or replace function g_arena_pick(p_id bigint, p_rating integer, p_min_level integer, p_limit integer)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from (
    select * from players
    where id <> p_id and not banned and level >= p_min_level and last_seen > now() - interval '30 days'
    order by abs(arena - p_rating), random()
    limit p_limit
  ) x;
$$;

create or replace function g_arena_adjust(p_id bigint, p_delta integer)
returns jsonb language sql set search_path = eltar as $$
  update players set data = jsonb_set(data, '{ar}', to_jsonb(greatest(0, coalesce((data->>'ar')::int, 1000) + p_delta))),
                     version = version + 1
  where id = p_id
  returning jsonb_build_object('arena', arena);
$$;

-- ---------- сезоны ----------
create table if not exists seasons_closed (
  sid        integer primary key,
  closed_at  timestamptz not null default now()
);
alter table seasons_closed enable row level security;

-- Закрывает сезон один раз: десятке лучших кристаллы и сезонный титул в data.st.
create or replace function g_season_close(p_sid integer, p_gems jsonb)
returns jsonb language plpgsql set search_path = eltar as $$
declare r record; n integer := 0; out jsonb := '[]'::jsonb; code text; g integer;
begin
  insert into seasons_closed (sid) values (p_sid) on conflict do nothing;
  if not found then return null; end if;
  for r in select id, sp from players where not banned and sid = p_sid and sp > 0 order by sp desc, id limit jsonb_array_length(p_gems) loop
    n := n + 1;
    code := case when n = 1 then 'c' when n <= 3 then 'p' else 't' end || ':' || p_sid;
    g := (p_gems->>(n - 1))::int;
    update players set gems = gems + g,
      data = jsonb_set(data, '{st}', coalesce(data->'st', '[]'::jsonb) || to_jsonb(code)),
      version = version + 1
    where id = r.id;
    out := out || jsonb_build_object('id', r.id, 'rank', n, 'gems', g, 'sp', r.sp);
  end loop;
  return out;
end $$;

-- ---------- мировой босс ----------
create table if not exists world_boss (
  id          bigserial primary key,
  key         text not null,
  name        text not null,
  max_hp      bigint not null,
  hp          bigint not null,
  started_at  timestamptz not null default now(),
  ends_at     timestamptz not null,
  ended_at    timestamptz,
  killed      boolean not null default false,
  killer      bigint,
  rewarded    boolean not null default false
);
create unique index if not exists world_boss_active_uq on world_boss ((true)) where ended_at is null;

create table if not exists world_boss_hits (
  boss_id    bigint not null,
  player_id  bigint not null,
  dmg        bigint not null default 0,
  hits       integer not null default 0,
  reward     jsonb,
  claimed    boolean not null default false,
  primary key (boss_id, player_id)
);
create index if not exists world_boss_hits_player_idx on world_boss_hits (player_id) where not claimed;
alter table world_boss enable row level security;
alter table world_boss_hits enable row level security;

-- Состояние: активный босс или последний, плюс пятёрка лучших и вклад игрока.
create or replace function g_wb_state(p_player bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select to_jsonb(b) || jsonb_build_object(
    'active', b.ended_at is null and b.ends_at > now(),
    'fighters', (select count(*) from world_boss_hits h where h.boss_id = b.id),
    'top', (select coalesce(jsonb_agg(jsonb_build_object('id', t.player_id, 'name', p.name, 'dmg', t.dmg) order by t.dmg desc), '[]'::jsonb)
            from (select * from world_boss_hits h where h.boss_id = b.id order by dmg desc limit 5) t
            join players p on p.id = t.player_id),
    'my_dmg', coalesce((select dmg from world_boss_hits h where h.boss_id = b.id and h.player_id = p_player), 0),
    'my_rank', (select count(*) + 1 from world_boss_hits h where h.boss_id = b.id
                and h.dmg > coalesce((select dmg from world_boss_hits m where m.boss_id = b.id and m.player_id = p_player), 0)))
  from (select * from world_boss order by id desc limit 1) b;
$$;

create or replace function g_wb_spawn(p_key text, p_name text, p_hp bigint, p_hours integer, p_pause_hours integer)
returns jsonb language plpgsql set search_path = eltar as $$
declare b world_boss; last_end timestamptz;
begin
  if exists (select 1 from world_boss where ended_at is null) then return null; end if;
  select max(ended_at) into last_end from world_boss;
  if last_end is not null and last_end > now() - make_interval(hours => p_pause_hours) then return null; end if;
  insert into world_boss (key, name, max_hp, hp, ends_at)
  values (p_key, p_name, p_hp, p_hp, now() + make_interval(hours => p_hours))
  returning * into b;
  return to_jsonb(b);
exception when unique_violation then
  return null;
end $$;

-- Удар по боссу: атомарно. killed_now - этот удар добил босса (ровно один такой).
create or replace function g_wb_hit(p_player bigint, p_dmg bigint)
returns jsonb language plpgsql set search_path = eltar as $$
declare b world_boss; dealt bigint;
begin
  select * into b from world_boss where ended_at is null and ends_at > now() for update;
  if not found then raise exception 'NO_BOSS'; end if;
  dealt := least(b.hp, greatest(1, p_dmg));
  update world_boss set hp = hp - dealt,
    ended_at = case when hp - dealt <= 0 then now() end,
    killed = hp - dealt <= 0,
    killer = case when hp - dealt <= 0 then p_player end
  where id = b.id returning * into b;
  insert into world_boss_hits (boss_id, player_id, dmg, hits) values (b.id, p_player, dealt, 1)
  on conflict (boss_id, player_id) do update set dmg = world_boss_hits.dmg + dealt, hits = world_boss_hits.hits + 1;
  return jsonb_build_object('id', b.id, 'hp', b.hp, 'max_hp', b.max_hp, 'dealt', dealt, 'killed_now', b.killed);
end $$;

-- Босс ушёл по времени.
create or replace function g_wb_expire()
returns jsonb language sql set search_path = eltar as $$
  update world_boss set ended_at = now() where ended_at is null and ends_at <= now()
  returning jsonb_build_object('id', id);
$$;

-- Закончившиеся боссы без наград: участники с уровнями (награду считает код).
create or replace function g_wb_unrewarded()
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(to_jsonb(b) || jsonb_build_object(
    'hitters', (select coalesce(jsonb_agg(jsonb_build_object('id', h.player_id, 'dmg', h.dmg, 'level', p.level) order by h.dmg desc), '[]'::jsonb)
                from world_boss_hits h join players p on p.id = h.player_id where h.boss_id = b.id))), '[]'::jsonb)
  from world_boss b where b.ended_at is not null and not b.rewarded;
$$;

-- Записывает награды (один раз на босса). p_rewards: [{id, reward}]
create or replace function g_wb_set_rewards(p_boss bigint, p_rewards jsonb)
returns jsonb language plpgsql set search_path = eltar as $$
declare x jsonb;
begin
  update world_boss set rewarded = true where id = p_boss and not rewarded;
  if not found then return jsonb_build_object('ok', false); end if;
  for x in select * from jsonb_array_elements(p_rewards) loop
    update world_boss_hits set reward = x->'reward' where boss_id = p_boss and player_id = (x->>'id')::bigint;
  end loop;
  return jsonb_build_object('ok', true);
end $$;

create or replace function g_wb_pending(p_player bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(jsonb_build_object('boss', h.boss_id, 'name', b.name, 'killed', b.killed, 'reward', h.reward) order by h.boss_id), '[]'::jsonb)
  from world_boss_hits h join world_boss b on b.id = h.boss_id
  where h.player_id = p_player and not h.claimed and h.reward is not null;
$$;

create or replace function g_wb_mark_claimed(p_player bigint, p_bosses jsonb)
returns jsonb language sql set search_path = eltar as $$
  update world_boss_hits set claimed = true
  where player_id = p_player and boss_id in (select (x)::bigint from jsonb_array_elements_text(p_bosses) x);
  select jsonb_build_object('ok', true);
$$;

-- ---------- рынок ----------
create table if not exists market (
  id          bigserial primary key,
  seller      bigint not null,
  item        jsonb not null,
  slot        text not null,
  rarity      integer not null,
  price       bigint not null check (price > 0),
  status      text not null default 'open' check (status in ('open', 'sold', 'cancel')),
  buyer       bigint,
  created_at  timestamptz not null default now(),
  closed_at   timestamptz
);
create index if not exists market_open_idx on market (status, slot, created_at desc);
create index if not exists market_seller_idx on market (seller, status);
alter table market enable row level security;

-- Выставить вещь: убрать из сумки и создать лот одной транзакцией.
create or replace function g_market_list(p_seller bigint, p_item integer, p_price bigint, p_max_lots integer)
returns jsonb language plpgsql set search_path = eltar as $$
declare p players; it jsonb; lot market;
begin
  select * into p from players where id = p_seller for update;
  if not found then raise exception 'NO_PLAYER'; end if;
  if p.banned then raise exception 'BANNED'; end if;
  select e into it from jsonb_array_elements(p.data->'inv') e where (e->>'id')::int = p_item;
  if it is null then raise exception 'NO_ITEM'; end if;
  if (select count(*) from market where seller = p_seller and status = 'open') >= p_max_lots then raise exception 'TOO_MANY'; end if;
  update players set data = jsonb_set(data, '{inv}', coalesce((
      select jsonb_agg(e) from jsonb_array_elements(data->'inv') e where (e->>'id')::int <> p_item), '[]'::jsonb)),
    version = version + 1
  where id = p_seller;
  insert into market (seller, item, slot, rarity, price) values (p_seller, it, it->>'slot', (it->>'rarity')::int, p_price)
  returning * into lot;
  return to_jsonb(lot);
end $$;

-- Купить: золото покупателя → продавцу (минус комиссия), вещь → в сумку покупателя с новым id.
create or replace function g_market_buy(p_buyer bigint, p_lot bigint, p_inv_max integer, p_fee numeric)
returns jsonb language plpgsql set search_path = eltar as $$
declare lot market; b players; newid integer; it jsonb; pay bigint;
begin
  select * into lot from market where id = p_lot for update;
  if not found or lot.status <> 'open' then raise exception 'SOLD'; end if;
  if lot.seller = p_buyer then raise exception 'SELF_LOT'; end if;
  select * into b from players where id = p_buyer for update;
  if not found then raise exception 'NO_PLAYER'; end if;
  if b.banned then raise exception 'BANNED'; end if;
  if b.gold < lot.price then raise exception 'NO_GOLD'; end if;
  if jsonb_array_length(coalesce(b.data->'inv', '[]'::jsonb)) >= p_inv_max then raise exception 'BAG_FULL'; end if;
  newid := coalesce((b.data->>'nextItemId')::int, 1);
  it := jsonb_set(lot.item, '{id}', to_jsonb(newid));
  update players set gold = gold - lot.price,
    data = jsonb_set(jsonb_set(data, '{inv}', coalesce(data->'inv', '[]'::jsonb) || jsonb_build_array(it)), '{nextItemId}', to_jsonb(newid + 1)),
    version = version + 1
  where id = p_buyer;
  pay := lot.price - floor(lot.price * p_fee)::bigint;
  update players set gold = gold + pay,
    data = jsonb_set(data, '{c}', coalesce(data->'c', '{}'::jsonb) || jsonb_build_object('market', coalesce((data->'c'->>'market')::int, 0) + 1)),
    version = version + 1
  where id = lot.seller;
  update market set status = 'sold', buyer = p_buyer, closed_at = now() where id = p_lot;
  return jsonb_build_object('item', it, 'price', lot.price, 'seller', lot.seller, 'pay', pay);
end $$;

create or replace function g_market_cancel(p_seller bigint, p_lot bigint, p_inv_max integer)
returns jsonb language plpgsql set search_path = eltar as $$
declare lot market; p players; newid integer; it jsonb;
begin
  select * into lot from market where id = p_lot and seller = p_seller for update;
  if not found or lot.status <> 'open' then raise exception 'SOLD'; end if;
  select * into p from players where id = p_seller for update;
  if jsonb_array_length(coalesce(p.data->'inv', '[]'::jsonb)) >= p_inv_max then raise exception 'BAG_FULL'; end if;
  newid := coalesce((p.data->>'nextItemId')::int, 1);
  it := jsonb_set(lot.item, '{id}', to_jsonb(newid));
  update players set data = jsonb_set(jsonb_set(data, '{inv}', coalesce(data->'inv', '[]'::jsonb) || jsonb_build_array(it)), '{nextItemId}', to_jsonb(newid + 1)),
    version = version + 1
  where id = p_seller;
  update market set status = 'cancel', closed_at = now() where id = p_lot;
  return jsonb_build_object('item', it);
end $$;

create or replace function g_market_page(p_slot text, p_offset integer, p_limit integer)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object(
    'total', (select count(*) from market where status = 'open' and (p_slot is null or slot = p_slot)),
    'lots', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'seller', m.seller, 'name', p.name, 'item', m.item, 'price', m.price)
                                       order by m.created_at desc), '[]'::jsonb)
             from (select * from market where status = 'open' and (p_slot is null or slot = p_slot)
                   order by created_at desc offset p_offset limit p_limit) m
             join players p on p.id = m.seller));
$$;

create or replace function g_market_lot(p_lot bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select to_jsonb(m) || jsonb_build_object('name', p.name) from market m join players p on p.id = m.seller where m.id = p_lot;
$$;

create or replace function g_market_mine(p_seller bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'item', item, 'price', price) order by created_at desc), '[]'::jsonb)
  from market where seller = p_seller and status = 'open';
$$;

-- ---------- приглашения ----------
create table if not exists referrals (
  invitee     bigint primary key,
  inviter     bigint not null,
  rewarded    boolean not null default false,
  created_at  timestamptz not null default now(),
  check (invitee <> inviter)
);
alter table referrals enable row level security;

create or replace function g_ref_set(p_invitee bigint, p_inviter bigint)
returns jsonb language plpgsql set search_path = eltar as $$
begin
  if p_invitee = p_inviter then raise exception 'SELF'; end if;
  if not exists (select 1 from players where id = p_inviter) then raise exception 'NO_PLAYER'; end if;
  insert into referrals (invitee, inviter) values (p_invitee, p_inviter) on conflict do nothing;
  return jsonb_build_object('ok', found);
end $$;

create or replace function g_ref_get(p_invitee bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select to_jsonb(r) from referrals r where invitee = p_invitee;
$$;

-- Награда обоим, один раз. Возвращает пригласившего или null.
create or replace function g_ref_reward(p_invitee bigint, p_gems integer)
returns jsonb language plpgsql set search_path = eltar as $$
declare inv bigint;
begin
  update referrals set rewarded = true where invitee = p_invitee and not rewarded returning inviter into inv;
  if inv is null then return null; end if;
  update players set gems = gems + p_gems, version = version + 1 where id in (inv, p_invitee);
  return jsonb_build_object('inviter', inv);
end $$;

create or replace function g_ref_count(p_inviter bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object('all', count(*), 'rewarded', count(*) filter (where rewarded)) from referrals where inviter = p_inviter;
$$;

-- ---------- гильдия беседы ----------
alter table guilds add column if not exists peer_id bigint;
create unique index if not exists guilds_peer_uq on guilds (peer_id) where peer_id is not null;

create or replace function g_guild_bind(p_leader bigint, p_peer bigint)
returns jsonb language plpgsql set search_path = eltar as $$
declare g guilds;
begin
  select g2.* into g from guilds g2 join players p on p.guild_id = g2.id where p.id = p_leader for update of g2;
  if not found then raise exception 'NO_GUILD'; end if;
  if g.leader <> p_leader then raise exception 'NOT_LEADER'; end if;
  update guilds set peer_id = null where peer_id = p_peer and id <> g.id;
  update guilds set peer_id = p_peer where id = g.id returning * into g;
  return to_jsonb(g);
end $$;

create or replace function g_guild_by_peer(p_peer bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select to_jsonb(g) from guilds g where peer_id = p_peer;
$$;

-- ---------- журнал ошибок ----------
create table if not exists errors (
  id     bigserial primary key,
  at     timestamptz not null default now(),
  place  text not null,
  msg    text not null
);
alter table errors enable row level security;

create or replace function g_log_error(p_place text, p_msg text)
returns jsonb language sql set search_path = eltar as $$
  insert into errors (place, msg) values (left(p_place, 60), left(p_msg, 1000));
  select jsonb_build_object('ok', true);
$$;

create or replace function g_errors(p_limit integer)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(jsonb_build_object('at', at, 'place', place, 'msg', msg) order by id desc), '[]'::jsonb)
  from (select * from errors order by id desc limit p_limit) e;
$$;

create or replace function g_cleanup()
returns jsonb language sql set search_path = eltar as $$
  delete from events where created_at < now() - interval '3 days';
  update duels set status = 'expired' where status = 'open' and created_at < now() - interval '5 minutes';
  delete from duels where created_at < now() - interval '7 days';
  delete from errors where at < now() - interval '30 days';
  delete from market where status <> 'open' and closed_at < now() - interval '30 days';
  select jsonb_build_object('ok', true);
$$;

-- ---------- админ ----------
create or replace function g_stats()
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object(
    'players', (select count(*) from players),
    'active_day', (select count(*) from players where last_seen > now() - interval '1 day'),
    'active_week', (select count(*) from players where last_seen > now() - interval '7 days'),
    'active_month', (select count(*) from players where last_seen > now() - interval '30 days'),
    'new_day', (select count(*) from players where created_at > now() - interval '1 day'),
    'new_week', (select count(*) from players where created_at > now() - interval '7 days'),
    -- удержание: из пришедших 2-9 дней назад сколько заходили спустя сутки и больше
    'ret_base', (select count(*) from players where created_at between now() - interval '9 days' and now() - interval '2 days'),
    'ret_d1', (select count(*) from players where created_at between now() - interval '9 days' and now() - interval '2 days'
                and last_seen > created_at + interval '20 hours'),
    'guilds', (select count(*) from guilds),
    'gold_total', (select coalesce(sum(gold), 0) from players),
    'max_level', (select coalesce(max(level), 0) from players),
    'lots', (select count(*) from market where status = 'open'),
    'errors_day', (select count(*) from errors where at > now() - interval '1 day'),
    'referrals', (select count(*) from referrals));
$$;

create or replace function g_find(p_q text, p_limit integer)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'num', num, 'name', name, 'level', level, 'cls', cls, 'banned', banned,
                                               'seen', last_seen) order by level desc), '[]'::jsonb)
  from (select * from players where name ilike '%' || replace(replace(p_q, '%', ''), '_', '') || '%' order by level desc limit p_limit) x;
$$;

-- ---------- беседы ----------
alter table chats add column if not exists antimat boolean not null default false;
alter table chats add column if not exists antiflood boolean not null default false;
alter table chat_members add column if not exists flood_ts timestamptz;
alter table chat_members add column if not exists flood_n integer not null default 0;

create table if not exists chat_activity (
  peer_id  bigint not null,
  user_id  bigint not null,
  day      date not null,
  msgs     integer not null default 0,
  primary key (peer_id, day, user_id)
);
create table if not exists chat_quiz (
  peer_id     bigint primary key,
  q           integer not null,
  answers     jsonb not null,
  started_at  timestamptz not null default now(),
  winner      bigint
);
create table if not exists chat_daily (
  peer_id  bigint not null,
  day      date not null,
  kind     text not null,
  users    jsonb not null,
  primary key (peer_id, day, kind)
);
alter table chat_activity enable row level security;
alter table chat_quiz enable row level security;
alter table chat_daily enable row level security;

-- Каждое сообщение: счётчики (всего и за день), флуд-окно 10 секунд, состояние участника и беседы.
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
  insert into chat_activity (peer_id, user_id, day, msgs)
  values (p_peer, p_user, ((now() at time zone 'UTC') + interval '3 hours')::date, 1)
  on conflict (peer_id, day, user_id) do update set msgs = chat_activity.msgs + 1;
  select * into c from chats where peer_id = p_peer;
  return jsonb_build_object(
    'muted', m.muted_until is not null and m.muted_until > now(),
    'muted_until', m.muted_until, 'banned', m.banned, 'role', m.role,
    'antilink', c.antilink, 'antimat', c.antimat, 'antiflood', c.antiflood, 'flood_n', m.flood_n,
    'quiz', exists (select 1 from chat_quiz q where q.peer_id = p_peer and q.winner is null
                    and q.started_at > now() - interval '120 seconds'));
end $$;

create or replace function c_chat_set(p_peer bigint, p_key text, p_value text)
returns jsonb language plpgsql set search_path = eltar as $$
begin
  insert into chats (peer_id) values (p_peer) on conflict do nothing;
  if p_key = 'welcome' then update chats set welcome = nullif(p_value, '') where peer_id = p_peer;
  elsif p_key = 'rules' then update chats set rules = nullif(p_value, '') where peer_id = p_peer;
  elsif p_key = 'antilink' then update chats set antilink = p_value = 'on' where peer_id = p_peer;
  elsif p_key = 'antimat' then update chats set antimat = p_value = 'on' where peer_id = p_peer;
  elsif p_key = 'antiflood' then update chats set antiflood = p_value = 'on' where peer_id = p_peer;
  elsif p_key = 'warn_limit' then update chats set warn_limit = greatest(1, least(10, p_value::int)) where peer_id = p_peer;
  else raise exception 'BAD_KEY';
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- Активность за последние p_days дней (по Москве, включая сегодня).
create or replace function c_top_period(p_peer bigint, p_days integer, p_limit integer)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(jsonb_build_object('user_id', x.user_id, 'msgs', x.msgs) order by x.msgs desc), '[]'::jsonb)
  from (
    select user_id, sum(msgs)::int msgs from chat_activity
    where peer_id = p_peer and day > ((now() at time zone 'UTC') + interval '3 hours')::date - p_days
    group by user_id order by sum(msgs) desc, user_id limit p_limit
  ) x;
$$;

-- Викторина: новый вопрос. Возвращает прошлый вопрос, если на него никто не ответил.
create or replace function c_quiz_start(p_peer bigint, p_q integer, p_answers jsonb, p_seconds integer)
returns jsonb language plpgsql set search_path = eltar as $$
declare old chat_quiz; had boolean;
begin
  select * into old from chat_quiz where peer_id = p_peer for update;
  had := found;
  if had and old.winner is null and old.started_at > now() - make_interval(secs => p_seconds) then
    raise exception 'QUIZ_ACTIVE';
  end if;
  insert into chat_quiz (peer_id, q, answers, started_at, winner) values (p_peer, p_q, p_answers, now(), null)
  on conflict (peer_id) do update set q = p_q, answers = p_answers, started_at = now(), winner = null;
  return jsonb_build_object('prev_q', case when had and old.winner is null then old.q end);
end $$;

-- Ответ: первый правильный побеждает (атомарно).
create or replace function c_quiz_answer(p_peer bigint, p_user bigint, p_text text, p_seconds integer)
returns jsonb language plpgsql set search_path = eltar as $$
declare z chat_quiz;
begin
  select * into z from chat_quiz where peer_id = p_peer and winner is null
    and started_at > now() - make_interval(secs => p_seconds) for update;
  if not found then return null; end if;
  if not exists (select 1 from jsonb_array_elements_text(z.answers) a where a = p_text) then return null; end if;
  update chat_quiz set winner = p_user where peer_id = p_peer;
  update chat_members set rep = rep + 1 where peer_id = p_peer and user_id = p_user;
  return jsonb_build_object('q', z.q, 'secs', extract(epoch from now() - z.started_at)::int);
end $$;

-- «Пара дня», «герой дня»: выбор один раз в день на беседу.
create or replace function c_daily_pick(p_peer bigint, p_kind text, p_count integer)
returns jsonb language plpgsql set search_path = eltar as $$
declare d date := ((now() at time zone 'UTC') + interval '3 hours')::date; u jsonb;
begin
  select users into u from chat_daily where peer_id = p_peer and day = d and kind = p_kind;
  if found then return u; end if;
  select coalesce(jsonb_agg(user_id), '[]'::jsonb) into u from (
    select user_id from chat_members
    where peer_id = p_peer and not banned and user_id > 0 and last_msg_at > now() - interval '7 days'
    order by random() limit p_count) x;
  if jsonb_array_length(u) < p_count then return u; end if;
  insert into chat_daily (peer_id, day, kind, users) values (p_peer, d, p_kind, u) on conflict do nothing;
  select users into u from chat_daily where peer_id = p_peer and day = d and kind = p_kind;
  return u;
end $$;

-- ---------- права на функции ----------
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p
           join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'eltar' and (p.proname like 'g\_%' or p.proname like 'c\_%')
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
