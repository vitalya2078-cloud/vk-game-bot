-- «Своё дело»: кроны каждому человеку, без героя. Работа, ферма, бизнес, имущество, базар и артель беседы.
set search_path = eltar;

create table if not exists purse (
  user_id bigint primary key,
  cash    bigint not null default 0 check (cash >= 0),
  worth   bigint not null default 0, -- всё нажитое, для топа
  data    jsonb not null default '{}',
  version integer not null default 0,
  at      timestamptz not null default now()
);
create index if not exists purse_worth on purse (worth desc) where worth > 0;
create table if not exists purse_lots (
  id     bigserial primary key,
  seller bigint not null,
  item   text not null,
  price  bigint not null check (price > 0),
  until  timestamptz not null
);
create index if not exists purse_lots_seller on purse_lots (seller);
create index if not exists purse_lots_until on purse_lots (until);
create table if not exists artel (
  peer_id bigint primary key,
  sum     bigint not null default 0,
  week    integer not null default 0,
  n       integer not null default 0,
  done    boolean not null default false
);
create table if not exists artel_users (
  peer_id bigint not null,
  user_id bigint not null,
  given   bigint not null default 0,
  week    integer not null default 0,
  n       integer not null default 0,
  primary key (peer_id, user_id)
);
alter table purse enable row level security;
alter table purse_lots enable row level security;
alter table artel enable row level security;
alter table artel_users enable row level security;

create or replace function g_bz_get(p_user bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object('cash', cash, 'data', data, 'version', version) from purse where user_id = p_user;
$$;

-- Записать; false - кто-то успел раньше, перечитать и повторить. p_lot - заодно выставить вещь на базар.
create or replace function g_bz_save(p_user bigint, p_cash bigint, p_worth bigint, p_data jsonb, p_version integer, p_lot jsonb default null)
returns boolean language plpgsql set search_path = eltar as $$
begin
  if p_version < 0 then
    insert into purse (user_id, cash, worth, data) values (p_user, p_cash, p_worth, p_data) on conflict do nothing;
  else
    update purse set cash = p_cash, worth = p_worth, data = p_data, version = version + 1, at = now() where user_id = p_user and version = p_version;
  end if;
  if not found then return false; end if;
  if p_lot is not null then
    insert into purse_lots (seller, item, price, until) values (p_user, p_lot->>'item', (p_lot->>'price')::bigint, (p_lot->>'until')::timestamptz);
  end if;
  return true;
end $$;

-- Сколько вещей прибавить в узелок.
create or replace function bz_item(p_data jsonb, p_item text, p_n integer)
returns jsonb language sql immutable set search_path = eltar as $$
  select jsonb_set(p_data || jsonb_build_object('it', coalesce(p_data->'it', '{}'::jsonb)), array['it', p_item],
    to_jsonb(coalesce((p_data->'it'->>p_item)::integer, 0) + p_n));
$$;

-- Передать кроны человеку: дневной предел и у того, кто даёт, и у того, кто получает.
create or replace function g_bz_pay(p_from bigint, p_to bigint, p_n bigint, p_fee bigint, p_day text, p_out bigint, p_in bigint, p_shifts integer, p_start bigint)
returns jsonb language plpgsql set search_path = eltar as $$
declare a purse; b purse; sent bigint; got bigint;
begin
  if p_n < 1 or p_from = p_to then return jsonb_build_object('ok', false, 'why', 'bad'); end if;
  insert into purse (user_id, cash) values (p_to, p_start) on conflict do nothing;
  perform 1 from purse where user_id in (p_from, p_to) order by user_id for update;
  select * into a from purse where user_id = p_from;
  select * into b from purse where user_id = p_to;
  if a.user_id is null or coalesce((a.data->>'n')::integer, 0) < p_shifts then return jsonb_build_object('ok', false, 'why', 'new'); end if;
  sent := case when a.data->'out'->>'d' = p_day then (a.data->'out'->>'n')::bigint else 0 end;
  got := case when b.data->'in'->>'d' = p_day then (b.data->'in'->>'n')::bigint else 0 end;
  if sent + p_n > p_out then return jsonb_build_object('ok', false, 'why', 'out', 'left', greatest(0, p_out - sent)); end if;
  if got + p_n > p_in then return jsonb_build_object('ok', false, 'why', 'in', 'left', greatest(0, p_in - got)); end if;
  if a.cash < p_n + p_fee then return jsonb_build_object('ok', false, 'why', 'cash', 'cash', a.cash); end if;
  update purse set cash = cash - p_n - p_fee, worth = greatest(0, worth - p_n - p_fee), version = version + 1, data = data || jsonb_build_object('out', jsonb_build_object('d', p_day, 'n', sent + p_n)) where user_id = p_from;
  update purse set cash = cash + p_n, worth = worth + p_n, version = version + 1, data = data || jsonb_build_object('in', jsonb_build_object('d', p_day, 'n', got + p_n)) where user_id = p_to;
  return jsonb_build_object('ok', true, 'cash', a.cash - p_n - p_fee);
end $$;

create or replace function g_bz_top(p_peer bigint, p_limit integer)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(jsonb_build_object('u', q.user_id, 'w', q.worth) order by q.worth desc, q.user_id), '[]'::jsonb) from (
    select p.user_id, p.worth from purse p where p.worth > 0
      and (p_peer = 0 or exists (select 1 from chat_members m where m.peer_id = p_peer and m.user_id = p.user_id and not m.banned))
    order by p.worth desc, p.user_id limit p_limit) q;
$$;

create or replace function g_bz_place(p_user bigint)
returns integer language sql stable set search_path = eltar as $$
  select 1 + (select count(*)::integer from purse where worth > coalesce((select worth from purse where user_id = p_user), 0));
$$;

-- Базар: чужие лоты, дешёвые первыми; p_user < 0 - лоты самого человека.
create or replace function g_bz_lots(p_user bigint, p_now timestamptz, p_limit integer, p_offset integer)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(to_jsonb(q)), '[]'::jsonb) from (
    select id, seller, item, price from purse_lots
    where until > p_now and case when p_user < 0 then seller = -p_user else seller <> p_user end
    order by price, id limit p_limit offset p_offset) q;
$$;

create or replace function g_bz_buy(p_user bigint, p_lot bigint, p_fee numeric, p_now timestamptz)
returns jsonb language plpgsql set search_path = eltar as $$
declare l purse_lots; c bigint; pay bigint;
begin
  select * into l from purse_lots where id = p_lot and until > p_now for update;
  if l.id is null then return jsonb_build_object('ok', false, 'why', 'gone'); end if;
  if l.seller = p_user then return jsonb_build_object('ok', false, 'why', 'own'); end if;
  perform 1 from purse where user_id in (p_user, l.seller) order by user_id for update;
  select cash into c from purse where user_id = p_user;
  if c is null or c < l.price then return jsonb_build_object('ok', false, 'why', 'cash', 'cash', coalesce(c, 0), 'price', l.price); end if;
  pay := l.price - floor(l.price * p_fee)::bigint;
  delete from purse_lots where id = l.id;
  update purse set cash = cash - l.price, version = version + 1, data = bz_item(data, l.item, 1) where user_id = p_user;
  update purse set cash = cash + pay, version = version + 1,
    data = data || jsonb_build_object('sold', coalesce(data->'sold', '[]'::jsonb) || jsonb_build_object('k', l.item, 'n', pay)) where user_id = l.seller;
  return jsonb_build_object('ok', true, 'item', l.item, 'price', l.price, 'seller', l.seller);
end $$;

-- Вещь вернулась хозяину: снял сам (p_lot) или вышел срок (p_lot = 0).
create or replace function g_bz_back(p_user bigint, p_lot bigint, p_now timestamptz)
returns integer language plpgsql set search_path = eltar as $$
declare r record; k integer := 0;
begin
  if not exists (select 1 from purse_lots where seller = p_user and (id = p_lot or (p_lot = 0 and until <= p_now))) then return 0; end if;
  perform 1 from purse_lots where seller = p_user and (id = p_lot or (p_lot = 0 and until <= p_now)) order by id for update;
  perform 1 from purse where user_id = p_user for update;
  for r in delete from purse_lots where seller = p_user and (id = p_lot or (p_lot = 0 and until <= p_now)) returning item loop
    update purse set data = bz_item(data, r.item, 1), version = version + 1 where user_id = p_user;
    k := k + 1;
  end loop;
  return k;
end $$;

-- Артель беседы: общий вклад навсегда, заказ - на неделю.
create or replace function c_artel(p_peer bigint, p_user bigint, p_week integer)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object('sum', coalesce(a.sum, 0), 'n', case when a.week = p_week then a.n else 0 end, 'done', coalesce(a.week = p_week and a.done, false),
    'mine', coalesce(u.given, 0), 'my', case when u.week = p_week then u.n else 0 end,
    'who', (select count(*) from artel_users x where x.peer_id = p_peer and x.week = p_week and x.n > 0),
    'top', (select coalesce(jsonb_agg(jsonb_build_object('u', t.user_id, 'n', t.given) order by t.given desc), '[]'::jsonb)
            from (select user_id, given from artel_users where peer_id = p_peer and given > 0 order by given desc limit 3) t))
  from (select 1) one left join artel a on a.peer_id = p_peer left join artel_users u on u.peer_id = p_peer and u.user_id = p_user;
$$;

create or replace function c_artel_give(p_peer bigint, p_user bigint, p_n bigint)
returns jsonb language plpgsql set search_path = eltar as $$
declare c bigint; s bigint;
begin
  if p_n < 1 then return jsonb_build_object('ok', false, 'cash', 0); end if;
  update purse set cash = cash - p_n, worth = greatest(0, worth - p_n), version = version + 1 where user_id = p_user and cash >= p_n returning cash into c;
  if not found then return jsonb_build_object('ok', false, 'cash', coalesce((select cash from purse where user_id = p_user), 0)); end if;
  insert into artel (peer_id, sum) values (p_peer, p_n) on conflict (peer_id) do update set sum = artel.sum + p_n returning sum into s;
  insert into artel_users (peer_id, user_id, given) values (p_peer, p_user, p_n) on conflict (peer_id, user_id) do update set given = artel_users.given + p_n;
  return jsonb_build_object('ok', true, 'cash', c, 'sum', s);
end $$;

-- Смена в беседе идёт в заказ недели. Последняя смена платит всем, кто отработал хотя бы p_min.
create or replace function c_artel_shift(p_peer bigint, p_user bigint, p_week integer, p_goal integer, p_pay bigint, p_min integer)
returns jsonb language plpgsql set search_path = eltar as $$
declare a artel; w integer := 0;
begin
  insert into artel (peer_id, week) values (p_peer, p_week) on conflict do nothing;
  select * into a from artel where peer_id = p_peer for update;
  if a.week <> p_week then a.week := p_week; a.n := 0; a.done := false; end if;
  if a.done then
    update artel set week = a.week, n = a.n, done = true where peer_id = p_peer;
    return jsonb_build_object('n', a.n, 'fresh', false, 'who', 0);
  end if;
  a.n := a.n + 1;
  insert into artel_users (peer_id, user_id, week, n) values (p_peer, p_user, p_week, 1)
    on conflict (peer_id, user_id) do update set n = case when artel_users.week = p_week then artel_users.n + 1 else 1 end, week = p_week;
  if a.n >= p_goal then
    a.done := true;
    perform 1 from purse where user_id in (select user_id from artel_users where peer_id = p_peer and week = p_week and n >= p_min) order by user_id for update;
    update purse set cash = cash + p_pay, worth = worth + p_pay, version = version + 1
      where user_id in (select user_id from artel_users where peer_id = p_peer and week = p_week and n >= p_min);
    get diagnostics w = row_count;
  end if;
  update artel set week = a.week, n = a.n, done = a.done where peer_id = p_peer;
  return jsonb_build_object('n', a.n, 'fresh', a.done, 'who', w);
end $$;

do $$ declare f record; t text; begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'eltar' and (p.proname like 'g\_bz\_%' or p.proname like 'c\_artel%' or p.proname = 'bz_item') loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon, authenticated', f.sig); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f.sig); end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant all on purse, purse_lots, artel, artel_users to service_role;
    grant usage, select on sequence purse_lots_id_seq to service_role;
  end if;
end $$;

reset search_path;
