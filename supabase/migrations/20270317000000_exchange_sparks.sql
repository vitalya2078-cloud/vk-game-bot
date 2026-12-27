-- Биржа без героя: искры беседы за кроны. Искры живут в своей беседе, поэтому заявка помнит, из какой она (peer_id).
-- Бирж две: общая на все беседы (mk = 0) и своя у каждой беседы (mk = её номер). Заявки разных бирж не встречаются.
set search_path = eltar;

do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'eltar' and table_name = 'ex_orders' and column_name = 'peer_id') then
    -- прежние заявки были на кристаллы: вернуть всё хозяевам
    update players p set gems = gems + x.n, version = version + 1 from (select user_id, sum(n) as n from ex_orders where side = 's' group by user_id) x where p.id = x.user_id;
    update purse p set cash = cash + x.n, version = version + 1 from (select user_id, sum(n::bigint * price) as n from ex_orders where side = 'b' group by user_id) x where p.user_id = x.user_id;
    delete from ex_orders;
    delete from ex_trades; -- цены в кристаллах с искрами не сравнить
    alter table ex_orders add column peer_id bigint not null, add column mk bigint not null default 0;
    alter table ex_trades add column mk bigint not null default 0;
  end if;
end $$;
drop trigger if exists ex_gone on players;
drop function if exists ex_gone();
drop index if exists ex_orders_book;
create index if not exists ex_orders_market on ex_orders (mk, side, price, id);
create index if not exists ex_trades_market on ex_trades (mk, id desc);
drop function if exists g_ex_book(integer);
drop function if exists g_ex_put(bigint, text, integer, integer, boolean, date, integer, integer, integer, bigint, integer);

-- Стакан: одинаковая цена одной строкой. last - прошлая сделка.
create or replace function g_ex_book(p_limit integer, p_mk bigint default 0)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object(
    's', (select coalesce(jsonb_agg(jsonb_build_object('p', q.price, 'n', q.n) order by q.price), '[]'::jsonb)
          from (select price, sum(n) as n from ex_orders where side = 's' and mk = p_mk group by price order by price limit p_limit) q),
    'b', (select coalesce(jsonb_agg(jsonb_build_object('p', q.price, 'n', q.n) order by q.price desc), '[]'::jsonb)
          from (select price, sum(n) as n from ex_orders where side = 'b' and mk = p_mk group by price order by price desc limit p_limit) q),
    'last', (select jsonb_build_object('p', price, 'n', n, 'at', at) from ex_trades where mk = p_mk order by id desc limit 1));
$$;

-- Моё: заявки, сделки и сколько сегодня уже куплено и продано.
create or replace function g_ex_mine(p_user bigint, p_day date, p_limit integer)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object(
    'o', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 's', side, 'p', price, 'n', n, 'mk', mk) order by id), '[]'::jsonb) from ex_orders where user_id = p_user),
    't', (select coalesce(jsonb_agg(jsonb_build_object('s', case when q.seller = p_user then 's' else 'b' end, 'p', q.price, 'n', q.n, 'at', q.at, 'mk', q.mk) order by q.id desc), '[]'::jsonb)
          from (select * from ex_trades where seller = p_user or buyer = p_user order by id desc limit p_limit) q),
    'sold', (select coalesce(sum(n), 0) from ex_trades where seller = p_user and day = p_day),
    'got', (select coalesce(sum(n), 0) from ex_trades where buyer = p_user and day = p_day));
$$;

-- Заявка: сначала сводим со встречными (лучшая цена, потом кто раньше), остаток ложится в стакан.
-- p_now_only - только сразу: чего нет по этой цене, то не ждём.
create or replace function g_ex_put(p_user bigint, p_peer bigint, p_mk bigint, p_side text, p_price integer, p_n integer, p_now_only boolean, p_day date, p_cap integer, p_max integer, p_start bigint, p_seen integer default null)
returns jsonb language plpgsql set search_path = eltar as $$
declare h bigint; o record; k integer; rest integer := p_n; paid bigint := 0; c bigint; used integer; ids bigint[]; fills jsonb := '[]'::jsonb; nid bigint; need bigint;
begin
  if p_side not in ('s', 'b') or p_n < 1 or p_price < 1 or p_mk not in (0, p_peer) then return jsonb_build_object('ok', false, 'why', 'bad'); end if;
  perform pg_advisory_xact_lock(hashtext('eltar.exchange')); -- сделки идут строго по одной
  -- чужие заявки по подходящей цене
  select array_agg(distinct user_id) into ids from ex_orders
    where mk = p_mk and side <> p_side and user_id <> p_user and case when p_side = 'b' then price <= p_price else price >= p_price end;
  ids := coalesce(ids, '{}') || p_user;
  insert into purse (user_id, cash) select x, p_start from unnest(ids) x order by x on conflict do nothing;
  perform 1 from purse where user_id = any (ids) order by user_id for update;
  insert into chat_sparks (peer_id, user_id, at) values (p_peer, p_user, now() - interval '1 hour') on conflict do nothing;
  select n into h from chat_sparks where peer_id = p_peer and user_id = p_user for update;
  if exists (select 1 from ex_orders where mk = p_mk and side <> p_side and user_id = p_user and case when p_side = 'b' then price <= p_price else price >= p_price end) then
    return jsonb_build_object('ok', false, 'why', 'self');
  end if;
  select coalesce(sum(n), 0) into used from ex_trades where day = p_day and case when p_side = 's' then seller = p_user else buyer = p_user end;
  used := used + (select coalesce(sum(n), 0) from ex_orders where user_id = p_user and side = p_side);
  if p_seen is not null and used <> p_seen then return jsonb_build_object('ok', false, 'why', 'none'); end if; -- вторая кнопка подряд: заявка уже принята
  if used + p_n > p_cap then return jsonb_build_object('ok', false, 'why', 'cap', 'left', greatest(0, p_cap - used)); end if;
  if not p_now_only and (select count(*) from ex_orders where user_id = p_user) >= p_max then return jsonb_build_object('ok', false, 'why', 'max'); end if;
  select cash into c from purse where user_id = p_user;
  if p_side = 's' and h < p_n then return jsonb_build_object('ok', false, 'why', 'sparks', 'have', h); end if;
  need := p_price::bigint * p_n;
  if p_side = 'b' and p_now_only then -- сразу по стакану: дешёвые заявки идут первыми, поэтому нужно меньше
    select coalesce(sum(least(q.n, greatest(0, p_n - q.was))::bigint * q.price), 0) into need from (
      select x.price, x.n, coalesce(sum(x.n) over (order by x.price, x.id rows between unbounded preceding and 1 preceding), 0) as was
      from ex_orders x where x.mk = p_mk and x.side = 's' and x.price <= p_price) q;
  end if;
  if p_side = 'b' and c < need then return jsonb_build_object('ok', false, 'why', 'cash', 'have', c, 'need', need); end if;

  for o in select x.* from ex_orders x
           where x.mk = p_mk and x.side <> p_side and case when p_side = 'b' then x.price <= p_price else x.price >= p_price end
           order by case when p_side = 'b' then x.price else -x.price end, x.id loop
    exit when rest = 0;
    k := least(rest, o.n);
    if k = o.n then delete from ex_orders where id = o.id; else update ex_orders set n = n - k where id = o.id; end if;
    if p_side = 'b' then -- искры уже лежали в его заявке
      update purse set cash = cash + o.price::bigint * k, worth = worth + o.price::bigint * k, version = version + 1 where user_id = o.user_id;
      insert into ex_trades (seller, buyer, price, n, day, mk) values (o.user_id, p_user, o.price, k, p_day, p_mk);
    else -- кроны уже лежали в его заявке
      insert into chat_sparks as t (peer_id, user_id, n, at) values (o.peer_id, o.user_id, k, now() - interval '1 hour')
        on conflict (peer_id, user_id) do update set n = t.n + k; -- в ту беседу, где он оставил заявку
      insert into ex_trades (seller, buyer, price, n, day, mk) values (p_user, o.user_id, o.price, k, p_day, p_mk);
    end if;
    rest := rest - k;
    paid := paid + o.price::bigint * k;
    fills := fills || jsonb_build_object('u', o.user_id, 'p', o.price, 'n', k, 'left', o.n - k);
  end loop;

  if p_now_only and rest = p_n then return jsonb_build_object('ok', false, 'why', 'none'); end if;
  if rest > 0 and not p_now_only then
    insert into ex_orders (user_id, peer_id, mk, side, price, n) values (p_user, p_peer, p_mk, p_side, p_price, rest) returning id into nid;
  end if;
  k := case when p_now_only then p_n - rest else p_n end; -- сколько отдано: в сделки и в стакан
  if p_side = 's' then
    update chat_sparks set n = n - k where peer_id = p_peer and user_id = p_user;
    if paid > 0 then update purse set cash = cash + paid, worth = worth + paid, version = version + 1 where user_id = p_user; end if;
  else
    paid := paid + case when nid is null then 0 else rest::bigint * p_price end;
    update purse set cash = cash - paid, worth = greatest(0, worth - paid), version = version + 1 where user_id = p_user;
    if p_n > rest then update chat_sparks set n = n + (p_n - rest) where peer_id = p_peer and user_id = p_user; end if;
    paid := paid - case when nid is null then 0 else rest::bigint * p_price end;
  end if;
  return jsonb_build_object('ok', true, 'done', p_n - rest, 'sum', paid, 'rest', case when nid is null then 0 else rest end, 'id', nid, 'fills', fills);
end $$;

-- Снять свою заявку: что в ней осталось, возвращается.
create or replace function g_ex_off(p_user bigint, p_id bigint)
returns jsonb language plpgsql set search_path = eltar as $$
declare o ex_orders;
begin
  perform pg_advisory_xact_lock(hashtext('eltar.exchange'));
  delete from ex_orders where id = p_id and user_id = p_user returning * into o;
  if o.id is null then return jsonb_build_object('ok', false); end if;
  if o.side = 's' then update chat_sparks set n = n + o.n where peer_id = o.peer_id and user_id = p_user;
  else update purse set cash = cash + o.price::bigint * o.n, worth = worth + o.price::bigint * o.n, version = version + 1 where user_id = p_user; end if;
  return jsonb_build_object('ok', true, 'peer', o.peer_id, 's', o.side, 'p', o.price, 'n', o.n);
end $$;

do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'eltar' and p.proname in ('g_ex_book', 'g_ex_mine', 'g_ex_put', 'g_ex_off') loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon, authenticated', f.sig); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f.sig); end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant all on ex_orders, ex_trades to service_role;
    grant usage, select on sequence ex_orders_id_seq, ex_trades_id_seq to service_role;
  end if;
end $$;

reset search_path;
