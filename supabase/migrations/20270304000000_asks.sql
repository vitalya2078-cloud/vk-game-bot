-- Базар: заявки «куплю». Кроны покупателя лежат в заявке, пока вещь не принесут или не выйдет срок.
set search_path = eltar;

create table if not exists purse_asks (
  id    bigserial primary key,
  buyer bigint not null,
  item  text not null,
  price bigint not null check (price > 0),
  until timestamptz not null
);
create index if not exists purse_asks_buyer on purse_asks (buyer);
create index if not exists purse_asks_item on purse_asks (item, price desc);
alter table purse_asks enable row level security;

create or replace function g_bz_ask(p_user bigint, p_item text, p_price bigint, p_until timestamptz, p_max integer, p_now timestamptz)
returns jsonb language plpgsql set search_path = eltar as $$
declare c bigint;
begin
  select cash into c from purse where user_id = p_user for update;
  if (select count(*) from purse_asks where buyer = p_user and until > p_now) >= p_max then return jsonb_build_object('ok', false, 'why', 'max'); end if;
  if p_price < 1 or c is null or c < p_price then return jsonb_build_object('ok', false, 'why', 'cash', 'cash', coalesce(c, 0)); end if;
  update purse set cash = cash - p_price, version = version + 1 where user_id = p_user;
  insert into purse_asks (buyer, item, price, until) values (p_user, p_item, p_price, p_until);
  return jsonb_build_object('ok', true);
end $$;

-- Чужие заявки, дорогие первыми; p_user < 0 - свои; p_item - только на эту вещь.
create or replace function g_bz_asks(p_user bigint, p_item text, p_now timestamptz, p_limit integer, p_offset integer)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(to_jsonb(q)), '[]'::jsonb) from (
    select id, item, price from purse_asks
    where until > p_now and case when p_user < 0 then buyer = -p_user else buyer <> p_user end and (p_item is null or item = p_item)
    order by price desc, id limit p_limit offset p_offset) q;
$$;

-- Принести вещь по заявке: вещь покупателю, кроны без сбора базара тому, кто принёс.
create or replace function g_bz_bring(p_user bigint, p_ask bigint, p_fee numeric, p_now timestamptz)
returns jsonb language plpgsql set search_path = eltar as $$
declare a purse_asks; d jsonb; k integer; pay bigint;
begin
  select * into a from purse_asks where id = p_ask and until > p_now for update;
  if a.id is null then return jsonb_build_object('ok', false, 'why', 'gone'); end if;
  if a.buyer = p_user then return jsonb_build_object('ok', false, 'why', 'own'); end if;
  perform 1 from purse where user_id in (p_user, a.buyer) order by user_id for update;
  select data into d from purse where user_id = p_user;
  k := coalesce((d->'it'->>a.item)::integer, 0);
  if k < 1 then return jsonb_build_object('ok', false, 'why', 'none'); end if;
  pay := a.price - floor(a.price * p_fee)::bigint;
  delete from purse_asks where id = a.id;
  update purse set cash = cash + pay, version = version + 1, data = case when k = 1 then data #- array['it', a.item] else bz_item(data, a.item, -1) end where user_id = p_user;
  update purse set version = version + 1, data = bz_item(data, a.item, 1)
    || jsonb_build_object('sold', coalesce(data->'sold', '[]'::jsonb) || jsonb_build_object('k', a.item, 'n', -a.price)) where user_id = a.buyer;
  return jsonb_build_object('ok', true, 'item', a.item, 'price', a.price, 'pay', pay);
end $$;

-- Кроны вернулись хозяину заявки: снял сам (p_ask) или вышел срок (p_ask = 0).
create or replace function g_bz_unask(p_user bigint, p_ask bigint, p_now timestamptz)
returns bigint language plpgsql set search_path = eltar as $$
declare s bigint;
begin
  if not exists (select 1 from purse_asks where buyer = p_user and (id = p_ask or (p_ask = 0 and until <= p_now))) then return 0; end if;
  with x as (delete from purse_asks where buyer = p_user and (id = p_ask or (p_ask = 0 and until <= p_now)) returning price)
    select coalesce(sum(price), 0) into s from x;
  update purse set cash = cash + s, version = version + 1 where user_id = p_user;
  return s;
end $$;

do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'eltar' and p.proname in ('g_bz_ask', 'g_bz_asks', 'g_bz_bring', 'g_bz_unask') loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon, authenticated', f.sig); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f.sig); end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant all on purse_asks to service_role;
    grant usage, select on sequence purse_asks_id_seq to service_role;
  end if;
end $$;

reset search_path;
