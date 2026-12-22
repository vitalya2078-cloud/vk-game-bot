-- Аукцион со ставками и семья. Вещи и золото ходят только здесь, одной транзакцией.
set search_path = eltar;

create table if not exists auctions (
  id       bigserial primary key,
  seller   bigint not null,
  item     jsonb not null,
  start    bigint not null check (start > 0),
  buyout   bigint not null,
  bid      bigint,           -- текущая ставка: золото уже снято с bidder
  bidder   bigint,
  ends_at  timestamptz not null,
  status   text not null default 'open' -- open, sold (ждёт победителя), back (ждёт продавца), done
);
create index if not exists auctions_open_idx on auctions (ends_at) where status = 'open';
create index if not exists auctions_seller_idx on auctions (seller) where status <> 'done';
create index if not exists auctions_bidder_idx on auctions (bidder) where status <> 'done';
alter table auctions enable row level security;

create or replace function g_auc_new(p_seller bigint, p_item integer, p_start bigint, p_buyout bigint, p_max integer, p_ends timestamptz)
returns jsonb language plpgsql set search_path = eltar as $$
declare p players; it jsonb; r auctions;
begin
  select * into p from players where id = p_seller for update;
  if not found then raise exception 'NO_PLAYER'; end if;
  if p.banned then raise exception 'BANNED'; end if;
  select e into it from jsonb_array_elements(p.data->'inv') e where (e->>'id')::int = p_item;
  if it is null then raise exception 'NO_ITEM'; end if;
  if (select count(*) from auctions where seller = p_seller and status in ('open', 'back')) >= p_max then raise exception 'AUC_MANY'; end if;
  update players set data = jsonb_set(data, '{inv}', coalesce((
      select jsonb_agg(e) from jsonb_array_elements(data->'inv') e where (e->>'id')::int <> p_item), '[]'::jsonb)),
    version = version + 1 where id = p_seller;
  insert into auctions (seller, item, start, buyout, ends_at) values (p_seller, it, p_start, greatest(p_buyout, p_start), p_ends) returning * into r;
  return to_jsonb(r);
end $$;

-- Закрыть лот: деньги продавцу (без комиссии) или вещь ждёт возврата.
create or replace function g_auc_close(p_id bigint, p_fee numeric)
returns auctions language plpgsql set search_path = eltar as $$
declare r auctions;
begin
  update auctions set status = case when bidder is null then 'back' else 'sold' end where id = p_id and status = 'open' returning * into r;
  if r.status = 'sold' then
    update players set gold = gold + r.bid - floor(r.bid * p_fee)::bigint,
      data = jsonb_set(data, '{c}', coalesce(data->'c', '{}'::jsonb) || jsonb_build_object('market', coalesce((data->'c'->>'market')::int, 0) + 1)),
      version = version + 1 where id = r.seller;
  end if;
  return r;
end $$;

-- Ставка: снять золото, вернуть прежнему. Ставка в последние минуты продлевает торги. prev - кого перебили.
create or replace function g_auc_bid(p_user bigint, p_id bigint, p_n bigint, p_step numeric, p_fee numeric, p_extend interval, p_now timestamptz)
returns jsonb language plpgsql set search_path = eltar as $$
declare r auctions; b players; v_min bigint; v_n bigint; v_prev bigint;
begin
  select * into r from auctions where id = p_id for update;
  if not found or r.status <> 'open' or r.ends_at <= p_now then raise exception 'SOLD'; end if;
  if r.seller = p_user then raise exception 'SELF_LOT'; end if;
  v_n := least(p_n, r.buyout);
  if r.bidder = p_user and v_n < r.buyout then return '{"ok":false,"reason":"mine"}'::jsonb; end if;
  v_min := least(r.buyout, case when r.bid is null then r.start else ceil(r.bid * (1 + p_step))::bigint end);
  if v_n < v_min then return jsonb_build_object('ok', false, 'reason', 'low', 'min', v_min); end if;
  perform 1 from players where id in (p_user, r.bidder, r.seller) order by id for update;
  v_prev := r.bidder;
  if v_prev is not null then update players set gold = gold + r.bid, version = version + 1 where id = v_prev; end if;
  select * into b from players where id = p_user;
  if not found then raise exception 'NO_PLAYER'; end if;
  if b.banned then raise exception 'BANNED'; end if;
  if b.gold < v_n then raise exception 'NO_GOLD'; end if; -- откатит и возврат
  update players set gold = gold - v_n, version = version + 1 where id = p_user;
  update auctions set bid = v_n, bidder = p_user, ends_at = greatest(ends_at, p_now + p_extend) where id = p_id returning * into r;
  if v_n >= r.buyout then r := g_auc_close(p_id, p_fee); end if;
  return to_jsonb(r) || jsonb_build_object('ok', true, 'prev', nullif(v_prev, p_user));
end $$;

-- Забрать вещь: победителю или продавцу, у которого не купили.
create or replace function g_auc_take(p_user bigint, p_id bigint, p_inv_max integer)
returns jsonb language plpgsql set search_path = eltar as $$
declare r auctions; p players; newid integer; it jsonb;
begin
  select * into r from auctions where id = p_id for update;
  if not found or not ((r.status = 'sold' and r.bidder = p_user) or (r.status = 'back' and r.seller = p_user)) then raise exception 'SOLD'; end if;
  select * into p from players where id = p_user for update;
  if jsonb_array_length(coalesce(p.data->'inv', '[]'::jsonb)) >= p_inv_max then raise exception 'BAG_FULL'; end if;
  newid := coalesce((p.data->>'nextItemId')::int, 1);
  it := jsonb_set(r.item, '{id}', to_jsonb(newid));
  update players set data = jsonb_set(jsonb_set(data, '{inv}', coalesce(data->'inv', '[]'::jsonb) || jsonb_build_array(it)), '{nextItemId}', to_jsonb(newid + 1)),
    version = version + 1 where id = p_user;
  update auctions set status = 'done' where id = p_id;
  return jsonb_build_object('item', it);
end $$;

-- Торги, время которых вышло.
create or replace function g_auc_due(p_fee numeric, p_now timestamptz)
returns jsonb language plpgsql set search_path = eltar as $$
declare x record; out jsonb := '[]'::jsonb;
begin
  for x in select id from auctions where status = 'open' and ends_at <= p_now order by ends_at limit 50 for update skip locked loop
    out := out || jsonb_build_array(to_jsonb(g_auc_close(x.id, p_fee)));
  end loop;
  return out;
end $$;

create or replace function g_auc_page(p_offset integer, p_limit integer, p_now timestamptz)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object(
    'total', (select count(*) from auctions where status = 'open' and ends_at > p_now),
    'lots', (select coalesce(jsonb_agg(to_jsonb(q) order by q.ends_at, q.id), '[]'::jsonb) from (
      select * from auctions where status = 'open' and ends_at > p_now order by ends_at, id offset p_offset limit p_limit) q));
$$;

create or replace function g_auc_get(p_id bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select to_jsonb(a) || jsonb_build_object('name', p.name) from auctions a left join players p on p.id = a.seller where a.id = p_id;
$$;

create or replace function g_auc_mine(p_user bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(to_jsonb(a) order by a.status = 'open', a.ends_at), '[]'::jsonb) from (
    select * from auctions where (seller = p_user and status in ('open', 'back')) or (bidder = p_user and status in ('open', 'sold')) order by ends_at limit 20) a;
$$;

-- ---------- семья: брак из беседы становится общим очагом ----------
alter table marriages add column if not exists fx integer not null default 0; -- тепло очага
alter table marriages add column if not exists da date;                       -- когда заботился a
alter table marriages add column if not exists db date;
alter table marriages add column if not exists kid jsonb;                     -- {"n": имя, "at": когда появился}

create or replace function g_fam_get(p_user bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select to_jsonb(m) from marriages m where a = p_user or b = p_user order by fx desc, since limit 1;
$$;

-- Забота раз в день. both - сегодня заботились оба, награда за это одна на день.
create or replace function g_fam_care(p_user bigint, p_day date)
returns jsonb language plpgsql set search_path = eltar as $$
declare m marriages; v_both boolean;
begin
  select * into m from marriages where a = p_user or b = p_user order by fx desc, since limit 1 for update;
  if not found then return null; end if;
  if (case when m.a = p_user then m.da else m.db end) = p_day then return to_jsonb(m) || '{"done":true}'::jsonb; end if;
  v_both := coalesce((case when m.a = p_user then m.db else m.da end) = p_day, false);
  update marriages set fx = fx + case when v_both then 3 else 1 end,
    da = case when a = p_user then p_day else da end, db = case when b = p_user then p_day else db end
    where peer_id = m.peer_id and a = m.a returning * into m;
  return to_jsonb(m) || jsonb_build_object('both', v_both);
end $$;

create or replace function g_fam_kid(p_user bigint, p_name text, p_fx integer, p_now timestamptz)
returns jsonb language plpgsql set search_path = eltar as $$
declare m marriages;
begin
  select * into m from marriages where a = p_user or b = p_user order by fx desc, since limit 1 for update;
  if not found then return '{"ok":false,"reason":"none"}'::jsonb; end if;
  if m.fx < p_fx then return '{"ok":false,"reason":"level"}'::jsonb; end if;
  update marriages set kid = jsonb_build_object('n', p_name, 'at', coalesce(m.kid->>'at', p_now::text)) where peer_id = m.peer_id and a = m.a returning * into m;
  return to_jsonb(m) || '{"ok":true}'::jsonb;
end $$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'eltar' and (p.proname like 'g\_auc\_%' or p.proname like 'g\_fam\_%')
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
