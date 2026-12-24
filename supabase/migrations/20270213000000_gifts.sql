-- Подарки и отношения в беседах: привязанность двоих, полка подарков, «встречаться».
set search_path = eltar;

create table if not exists chat_bonds (
  peer_id bigint not null,
  a       bigint not null,
  b       bigint not null,
  xp      bigint not null default 0,
  love    timestamptz,                -- с какого дня встречаются; пусто - дружба
  da      date,                       -- когда a дарил бесплатный подарок
  db      date,
  at      timestamptz not null default now(),
  primary key (peer_id, a, b),
  check (a < b)
);
create index if not exists chat_bonds_b_idx on chat_bonds (peer_id, b);
create index if not exists chat_bonds_top_idx on chat_bonds (peer_id, xp desc);
alter table chat_bonds enable row level security;

create table if not exists chat_gifts (
  peer_id bigint not null,
  user_id bigint not null,
  gift    text not null,
  n       integer not null default 1,
  primary key (peer_id, user_id, gift)
);
alter table chat_gifts enable row level security;

-- Подарок: золото снимается и привязанность растёт одной транзакцией. Бесплатный - раз в день каждому.
create or replace function c_bond_gift(p_peer bigint, p_from bigint, p_to bigint, p_gift text, p_cost bigint, p_xp integer, p_day date)
returns jsonb language plpgsql set search_path = eltar as $$
declare v_a bigint := least(p_from, p_to); v_b bigint := greatest(p_from, p_to); r chat_bonds; g bigint;
begin
  if p_from = p_to then raise exception 'SELF'; end if;
  if p_cost < 0 or p_xp < 0 then raise exception 'BAD'; end if;
  insert into chat_bonds (peer_id, a, b) values (p_peer, v_a, v_b) on conflict do nothing;
  select * into r from chat_bonds where peer_id = p_peer and a = v_a and b = v_b for update;
  if p_cost = 0 then
    if (case when p_from = v_a then r.da else r.db end) = p_day then return '{"ok":false,"reason":"day"}'::jsonb; end if;
  else
    update players set gold = gold - p_cost, version = version + 1 where id = p_from and gold >= p_cost and not banned;
    if not found then
      select gold into g from players where id = p_from;
      return jsonb_build_object('ok', false, 'reason', case when g is null then 'hero' else 'gold' end, 'gold', g);
    end if;
  end if;
  update chat_bonds set xp = xp + p_xp, at = now(),
    da = case when p_cost = 0 and p_from = v_a then p_day else da end,
    db = case when p_cost = 0 and p_from = v_b then p_day else db end
  where peer_id = p_peer and a = v_a and b = v_b;
  insert into chat_gifts (peer_id, user_id, gift) values (p_peer, p_to, p_gift)
  on conflict (peer_id, user_id, gift) do update set n = chat_gifts.n + 1;
  return jsonb_build_object('ok', true, 'was', r.xp, 'xp', r.xp + p_xp, 'love', r.love);
end $$;

create or replace function c_bond_get(p_peer bigint, p_u bigint, p_v bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select to_jsonb(x) from chat_bonds x where peer_id = p_peer and a = least(p_u, p_v) and b = greatest(p_u, p_v);
$$;

create or replace function c_bond_list(p_peer bigint, p_user bigint, p_limit integer)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(to_jsonb(x) order by x.love is null, x.xp desc), '[]'::jsonb) from (
    select * from chat_bonds where peer_id = p_peer and (xp > 0 or love is not null) and (p_user is null or a = p_user or b = p_user)
    order by case when p_user is null then null else love is null end, xp desc limit p_limit) x;
$$;

create or replace function c_gift_shelf(p_peer bigint, p_user bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_object_agg(gift, n), '{}'::jsonb) from chat_gifts where peer_id = p_peer and user_id = p_user;
$$;

-- С кем человек встречается в этой беседе.
create or replace function c_love_of(p_peer bigint, p_user bigint)
returns bigint language sql stable set search_path = eltar as $$
  select case when a = p_user then b else a end from chat_bonds where peer_id = p_peer and love is not null and (a = p_user or b = p_user) limit 1;
$$;

-- Встречаться: у каждого одна пара на беседу, женатые - только со своими. p_wed - свадьба: прежние встречи заканчиваются.
create or replace function c_love_on(p_peer bigint, p_u bigint, p_v bigint, p_wed boolean)
returns jsonb language plpgsql set search_path = eltar as $$
declare v_u bigint; v_v bigint;
begin
  if p_u = p_v then raise exception 'SELF'; end if;
  perform pg_advisory_xact_lock(p_peer);
  if p_wed then
    update chat_bonds set love = null where peer_id = p_peer and love is not null
      and (a in (p_u, p_v) or b in (p_u, p_v)) and not (a = least(p_u, p_v) and b = greatest(p_u, p_v));
  else
    v_u := coalesce(c_partner(p_peer, p_u), c_love_of(p_peer, p_u));
    v_v := coalesce(c_partner(p_peer, p_v), c_love_of(p_peer, p_v));
    if v_u is not null then return jsonb_build_object('ok', false, 'who', p_u, 'with', v_u); end if;
    if v_v is not null then return jsonb_build_object('ok', false, 'who', p_v, 'with', v_v); end if;
  end if;
  insert into chat_bonds (peer_id, a, b, love) values (p_peer, least(p_u, p_v), greatest(p_u, p_v), now())
  on conflict (peer_id, a, b) do update set love = coalesce(chat_bonds.love, now());
  return '{"ok":true}'::jsonb;
end $$;

-- Расстаться. Привязанность остаётся. null - не с кем.
create or replace function c_love_off(p_peer bigint, p_user bigint)
returns jsonb language plpgsql set search_path = eltar as $$
declare r chat_bonds;
begin
  select * into r from chat_bonds where peer_id = p_peer and love is not null and (a = p_user or b = p_user) limit 1 for update;
  if not found then return null; end if;
  update chat_bonds set love = null where peer_id = p_peer and a = r.a and b = r.b;
  return jsonb_build_object('partner', case when r.a = p_user then r.b else r.a end, 'since', r.love);
end $$;

do $$ declare f record; t text; begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'eltar' and p.proname in ('c_bond_gift', 'c_bond_get', 'c_bond_list', 'c_gift_shelf', 'c_love_of', 'c_love_on', 'c_love_off')
  loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon, authenticated', f.sig); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f.sig); end if;
  end loop;
  foreach t in array array['chat_bonds', 'chat_gifts'] loop
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on %I from anon, authenticated', t); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant select, insert, update, delete on %I to service_role', t); end if;
  end loop;
end $$;

reset search_path;
