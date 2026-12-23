-- Тракт: караваны, осада замка, лавка мастеров, таблица скачек по лигам. Золото ходит только здесь, одной транзакцией.
set search_path = eltar;

-- ---------- караваны ----------
create table if not exists caravans (
  id       bigserial primary key,
  owner    bigint not null,
  route    integer not null,
  value    bigint not null check (value >= 0),  -- сколько получит хозяин (тает от грабежа)
  pay      bigint not null,                     -- плата каждому охраннику, её даёт купеческий дом
  risk     numeric not null,                    -- шанс встретить разбойников без охраны
  fate     numeric not null,                    -- жребий, брошенный при отправке
  guards   jsonb not null default '[]'::jsonb,
  foes     jsonb not null default '[]'::jsonb,  -- кто уже нападал
  robbed   integer not null default 0,
  ends_at  timestamptz not null,
  status   text not null default 'open'         -- open, done
);
create unique index if not exists caravans_owner_idx on caravans (owner) where status = 'open';
create index if not exists caravans_open_idx on caravans (ends_at) where status = 'open';
alter table caravans enable row level security;

-- Отправить: снять цену товара и поставить караван на дорогу.
create or replace function g_cv_send(p_user bigint, p_route integer, p_cost bigint, p_value bigint, p_pay bigint, p_risk numeric, p_fate numeric, p_ends timestamptz)
returns jsonb language plpgsql set search_path = eltar as $$
declare p players; r caravans;
begin
  select * into p from players where id = p_user for update;
  if not found then raise exception 'NO_PLAYER'; end if;
  if p.banned then raise exception 'BANNED'; end if;
  if p.gold < p_cost then raise exception 'NO_GOLD'; end if;
  insert into caravans (owner, route, value, pay, risk, fate, ends_at) values (p_user, p_route, p_value, p_pay, p_risk, p_fate, p_ends)
    on conflict (owner) where status = 'open' do nothing returning * into r;
  if not found then raise exception 'CV_BUSY'; end if;
  update players set gold = gold - p_cost, version = version + 1 where id = p_user;
  return to_jsonb(r);
end $$;

create or replace function g_cv_get(p_id bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select to_jsonb(c) || jsonb_build_object('name', p.name, 'level', p.level) from caravans c join players p on p.id = c.owner where c.id = p_id;
$$;

create or replace function g_cv_mine(p_user bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select to_jsonb(c) from caravans c where owner = p_user and status = 'open';
$$;

-- Чужие караваны на дороге: хозяева близкого уровня, где ещё можно что-то сделать.
create or replace function g_cv_list(p_user bigint, p_lo integer, p_hi integer, p_guards integer, p_robs integer, p_now timestamptz, p_limit integer)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(to_jsonb(q)), '[]'::jsonb) from (
    select c.*, p.name, p.level from caravans c join players p on p.id = c.owner
    where c.status = 'open' and c.ends_at > p_now and c.owner <> p_user and p.level between p_lo and p_hi and not p.banned
      and not c.guards @> to_jsonb(p_user) and not c.foes @> to_jsonb(p_user)
      and (jsonb_array_length(c.guards) < p_guards or c.robbed < p_robs)
    order by random() limit p_limit) q;
$$;

create or replace function g_cv_guard(p_user bigint, p_id bigint, p_max integer, p_now timestamptz)
returns jsonb language plpgsql set search_path = eltar as $$
declare c caravans;
begin
  select * into c from caravans where id = p_id for update;
  if not found or c.status <> 'open' or c.ends_at <= p_now then raise exception 'CV_GONE'; end if;
  if c.owner = p_user or c.guards @> to_jsonb(p_user) or c.foes @> to_jsonb(p_user) then raise exception 'CV_TWICE'; end if;
  if jsonb_array_length(c.guards) >= p_max then raise exception 'CV_FULL'; end if;
  update caravans set guards = guards || to_jsonb(p_user) where id = p_id returning * into c;
  return to_jsonb(c);
end $$;

-- Налёт: один на героя. p_win - бой уже решён правилами игры. Добыча уходит из доли хозяина.
create or replace function g_cv_hit(p_user bigint, p_id bigint, p_win boolean, p_part numeric, p_cap bigint, p_max integer, p_now timestamptz)
returns jsonb language plpgsql set search_path = eltar as $$
declare c caravans; v bigint := 0;
begin
  select * into c from caravans where id = p_id for update;
  if not found or c.status <> 'open' or c.ends_at <= p_now then raise exception 'CV_GONE'; end if;
  if c.owner = p_user or c.guards @> to_jsonb(p_user) or c.foes @> to_jsonb(p_user) then raise exception 'CV_TWICE'; end if;
  if c.robbed >= p_max then raise exception 'CV_GONE'; end if;
  if p_win then
    v := least(p_cap, floor(c.value * p_part)::bigint);
    update players set gold = gold + v, version = version + 1 where id = p_user;
  end if;
  update caravans set foes = foes || to_jsonb(p_user), value = value - v, robbed = robbed + case when p_win then 1 else 0 end where id = p_id returning * into c;
  return to_jsonb(c) || jsonb_build_object('loot', v);
end $$;

-- Дошедшие караваны: заплатить хозяину и охране. Разбойники забирают p_loss, если жребий выпал и охраны мало.
create or replace function g_cv_due(p_loss numeric, p_now timestamptz)
returns jsonb language plpgsql set search_path = eltar as $$
declare c caravans; v_lost bigint; out jsonb := '[]'::jsonb;
begin
  for c in select * from caravans where status = 'open' and ends_at <= p_now order by ends_at limit 50 for update skip locked loop
    v_lost := case when c.fate < c.risk / (1 + jsonb_array_length(c.guards)) then floor(c.value * p_loss)::bigint else 0 end;
    update caravans set status = 'done', value = value - v_lost where id = c.id;
    update players set gold = gold + c.value - v_lost, version = version + 1 where id = c.owner;
    update players set gold = gold + c.pay, version = version + 1 where id in (select x::bigint from jsonb_array_elements_text(c.guards) x) and id <> c.owner;
    out := out || jsonb_build_array(to_jsonb(c) || jsonb_build_object('value', c.value - v_lost, 'lost', v_lost));
  end loop;
  delete from caravans where status = 'done' and ends_at < p_now - interval '7 days';
  return out;
end $$;

-- ---------- осада замка ----------
create table if not exists sieges (
  wk        integer not null,
  guild_id  bigint not null,
  pts       bigint not null default 0,
  n         integer not null default 0,
  at        timestamptz not null default now(),
  primary key (wk, guild_id)
);
alter table sieges enable row level security;
create table if not exists castle (
  id        integer primary key check (id = 1),
  guild_id  bigint,
  since     integer,              -- неделя захвата
  closed    integer not null      -- последняя подведённая неделя
);
alter table castle enable row level security;

create or replace function g_sg_view(p_wk integer, p_guild bigint, p_limit integer)
returns jsonb language sql stable set search_path = eltar as $$
  with s as (select x.guild_id id, g.name, x.pts from sieges x join guilds g on g.id = x.guild_id where x.wk = p_wk)
  select jsonb_build_object(
    'owner', (select jsonb_build_object('id', g.id, 'name', g.name, 'since', c.since) from castle c join guilds g on g.id = c.guild_id),
    'top', coalesce((select jsonb_agg(to_jsonb(q) order by q.pts desc, q.id) from (select * from s order by pts desc, id limit p_limit) q), '[]'::jsonb),
    'my', coalesce((select pts from s where id = p_guild), 0));
$$;

create or replace function g_sg_hit(p_guild bigint, p_wk integer, p_pts integer)
returns jsonb language plpgsql set search_path = eltar as $$
declare v bigint;
begin
  if not exists (select 1 from guilds where id = p_guild) then raise exception 'NO_GUILD'; end if;
  insert into sieges (wk, guild_id, pts, n) values (p_wk, p_guild, p_pts, 1)
    on conflict (wk, guild_id) do update set pts = sieges.pts + p_pts, n = sieges.n + 1, at = now() returning pts into v;
  return jsonb_build_object('pts', v);
end $$;

-- Подвести осаду один раз. null - уже подведена. При равенстве побеждает тот, кто набрал раньше.
create or replace function g_sg_close(p_wk integer, p_gold bigint)
returns jsonb language plpgsql set search_path = eltar as $$
declare v_prev bigint; v_win bigint; v_pts bigint;
begin
  insert into castle (id, closed) values (1, p_wk - 1) on conflict do nothing;
  select guild_id into v_prev from castle where id = 1 and closed < p_wk for update;
  if not found then return null; end if;
  select s.guild_id, s.pts into v_win, v_pts from sieges s join guilds g on g.id = s.guild_id where s.wk = p_wk order by s.pts desc, s.at, s.guild_id limit 1;
  update castle set closed = p_wk, guild_id = coalesce(v_win, guild_id),
    since = case when v_win is not null and v_win is distinct from guild_id then p_wk else since end where id = 1;
  delete from sieges where wk < p_wk - 8;
  if v_win is null then return '{"none":true}'::jsonb; end if;
  update guilds set treasury = treasury + p_gold where id = v_win;
  return jsonb_build_object('id', v_win, 'pts', v_pts, 'held', v_win is not distinct from v_prev,
    'name', (select name from guilds where id = v_win),
    'members', (select coalesce(jsonb_agg(id), '[]'::jsonb) from players where guild_id = v_win and not banned));
end $$;

-- ---------- лавка мастеров ----------
create table if not exists goods_lots (
  id      bigserial primary key,
  seller  bigint not null,
  kind    text not null check (kind in ('wh', 'br', 'ot')),
  qty     integer not null check (qty >= 0),
  price   bigint not null check (price > 0),
  at      timestamptz not null default now()
);
create index if not exists goods_lots_idx on goods_lots (kind, price, id) where qty > 0;
create index if not exists goods_lots_seller_idx on goods_lots (seller) where qty > 0;
alter table goods_lots enable row level security;

create or replace function g_gd_add(p_data jsonb, p_kind text, p_n integer)
returns jsonb language sql immutable set search_path = eltar as $$
  select jsonb_set(p_data, '{gd}', coalesce(p_data->'gd', '{}'::jsonb) || jsonb_build_object(p_kind, coalesce((p_data->'gd'->>p_kind)::int, 0) + p_n));
$$;

create or replace function g_gd_list(p_user bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object(
    'best', coalesce((select jsonb_object_agg(q.kind, jsonb_build_object('price', q.price, 'n', q.n)) from (
      select kind, min(price) price, sum(qty) n from goods_lots where qty > 0 and seller <> p_user group by kind) q), '{}'::jsonb),
    'mine', coalesce((select jsonb_agg(to_jsonb(m) order by m.id) from goods_lots m where qty > 0 and seller = p_user), '[]'::jsonb));
$$;

create or replace function g_gd_put(p_user bigint, p_kind text, p_qty integer, p_price bigint, p_max integer)
returns jsonb language plpgsql set search_path = eltar as $$
declare p players;
begin
  select * into p from players where id = p_user for update;
  if not found then raise exception 'NO_PLAYER'; end if;
  if p.banned then raise exception 'BANNED'; end if;
  if p_qty < 1 or coalesce((p.data->'gd'->>p_kind)::int, 0) < p_qty then raise exception 'GD_NONE'; end if;
  if (select count(*) from goods_lots where seller = p_user and qty > 0) >= p_max then raise exception 'GD_MANY'; end if;
  update players set data = g_gd_add(data, p_kind, -p_qty), version = version + 1 where id = p_user;
  insert into goods_lots (seller, kind, qty, price) values (p_user, p_kind, p_qty, p_price);
  return '{"ok":true}'::jsonb;
end $$;

-- Купить одну штуку по самой низкой цене. p_price - сколько видел покупатель: дороже не спишем.
create or replace function g_gd_buy(p_user bigint, p_kind text, p_price bigint, p_fee numeric)
returns jsonb language plpgsql set search_path = eltar as $$
declare l goods_lots; b players; v bigint;
begin
  select * into l from goods_lots where kind = p_kind and qty > 0 and seller <> p_user order by price, id limit 1 for update;
  if not found then raise exception 'GD_GONE'; end if;
  if l.price > p_price then raise exception 'GD_PRICE'; end if;
  perform 1 from players where id in (p_user, l.seller) order by id for update;
  select * into b from players where id = p_user;
  if not found then raise exception 'NO_PLAYER'; end if;
  if b.banned then raise exception 'BANNED'; end if;
  if b.gold < l.price then raise exception 'NO_GOLD'; end if;
  update goods_lots set qty = qty - 1 where id = l.id;
  update players set gold = gold - l.price, data = g_gd_add(data, p_kind, 1), version = version + 1 where id = p_user;
  v := l.price - floor(l.price * p_fee)::bigint;
  -- проданная работа растит мастерство
  update players set gold = gold + v, version = version + 1,
    data = case when data->'pf' is null then data else jsonb_set(data, '{pf,x}', to_jsonb(coalesce((data->'pf'->>'x')::int, 0) + 1)) end where id = l.seller;
  return jsonb_build_object('price', l.price, 'seller', l.seller, 'pay', v, 'left', l.qty - 1);
end $$;

create or replace function g_gd_back(p_user bigint, p_id bigint)
returns jsonb language plpgsql set search_path = eltar as $$
declare l goods_lots;
begin
  select * into l from goods_lots where id = p_id and seller = p_user and qty > 0 for update;
  if not found then raise exception 'GD_GONE'; end if;
  update goods_lots set qty = 0 where id = p_id;
  update players set data = g_gd_add(data, l.kind, l.qty), version = version + 1 where id = p_user;
  return jsonb_build_object('kind', l.kind, 'qty', l.qty);
end $$;

-- ---------- скачки: лучшие внутри лиги ----------
create or replace function g_race_league(p_day text, p_id bigint, p_l integer, p_limit integer)
returns jsonb language sql stable set search_path = eltar as $$
  with q as (
    select id, name, (data #>> '{hr,rc,best}')::int t, data #>> '{hr,b}' b
    from players where data #>> '{hr,rc,d}' = p_day and data #>> '{hr,rc,best}' is not null and not banned
      and coalesce((data #>> '{lg,l}')::int, 0) = p_l),
  me as (select t from q where id = p_id)
  select jsonb_build_object(
    'top', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 't', x.t, 'b', x.b) order by x.t, x.id)
                     from (select * from q order by t, id limit least(greatest(p_limit, 1), 50)) x), '[]'::jsonb),
    'rank', case when exists (select 1 from me) then (select count(*) + 1 from q where t < (select t from me)) else 0 end,
    'total', (select count(*) from q));
$$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'eltar' and (p.proname like 'g\_cv\_%' or p.proname like 'g\_sg\_%' or p.proname like 'g\_gd\_%' or p.proname = 'g_race_league')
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

-- новые таблицы - в ночную копию
do $$
declare d text;
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'eltar' and p.proname = 'g_backup';
  if d not like '%caravans%' then execute replace(d, '''auctions'',', '''auctions'', ''caravans'', ''sieges'', ''castle'', ''goods_lots'','); end if;
end $$;

reset search_path;
