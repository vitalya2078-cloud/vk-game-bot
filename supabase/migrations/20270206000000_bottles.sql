-- Письма в бутылке (анонимные, с жалобами) и обмен цветами.
set search_path = eltar;

create table if not exists bottles (
  id        bigserial primary key,
  author    bigint not null,
  body      text not null,
  at        timestamptz not null default now(),
  reader    bigint,
  read_at   timestamptz,
  passed    bigint[] not null default '{}',
  answer    text,
  answer_at timestamptz
);
create index if not exists bottles_free on bottles (at) where reader is null;
create index if not exists bottles_author on bottles (author, at);
create index if not exists bottles_reader on bottles (reader, read_at);
create table if not exists bottle_bad (
  id        bigserial primary key,
  bottle_id bigint not null,
  by_id     bigint not null,
  who_id    bigint not null,
  body      text not null,
  at        timestamptz not null default now(),
  state     text not null default 'open' check (state in ('open', 'ok', 'stop')),
  unique (bottle_id, by_id)
);
create index if not exists bottle_bad_who on bottle_bad (who_id, at);
create table if not exists bottle_stop (player_id bigint primary key, until timestamptz not null);
create table if not exists flower_swaps (
  player_id bigint primary key references players(id) on delete cascade,
  give      text not null,
  want      text not null,
  at        timestamptz not null default now()
);
alter table bottles enable row level security;
alter table bottle_bad enable row level security;
alter table bottle_stop enable row level security;
alter table flower_swaps enable row level security;

-- Молчит ли отправитель: запрет владельца или две свежие жалобы от разных людей.
create or replace function g_bt_muted(p_player bigint, p_now timestamptz)
returns boolean language sql stable set search_path = eltar as $$
  select exists (select 1 from bottle_stop where player_id = p_player and until > p_now)
    or (select count(distinct by_id) from bottle_bad where who_id = p_player and state = 'open' and at > p_now - interval '7 days') >= 2;
$$;

-- Подходит ли письмо читателю: чужое, не просроченное, без ссор и жалоб.
create or replace function g_bt_fits(b bottles, p_player bigint, p_now timestamptz)
returns boolean language sql stable set search_path = eltar as $$
  select b.author <> p_player and b.at > p_now - interval '14 days' and not (p_player = any(b.passed))
    and exists (select 1 from players a where a.id = b.author and not a.banned and not coalesce(a.data->'blk', '[]'::jsonb) @> to_jsonb(p_player))
    and not exists (select 1 from players m where m.id = p_player and coalesce(m.data->'blk', '[]'::jsonb) @> to_jsonb(b.author))
    and not exists (select 1 from bottle_bad x where (x.by_id = p_player and x.who_id = b.author) or (x.by_id = b.author and x.who_id = p_player))
    and not g_bt_muted(b.author, p_now);
$$;

create or replace function g_bt_info(p_player bigint, p_now timestamptz)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object(
    'sea', (select count(*) from bottles b where b.reader is null and g_bt_fits(b, p_player, p_now)),
    'mine', (select count(*) from bottles where author = p_player and answer is null and at > p_now - interval '14 days'),
    'id', (select id from bottles where reader = p_player and answer is null and read_at > p_now - interval '3 days' order by read_at desc limit 1));
$$;

create or replace function g_bt_send(p_player bigint, p_body text, p_max integer, p_now timestamptz)
returns void language plpgsql set search_path = eltar as $$
declare d timestamptz := date_trunc('day', p_now + interval '3 hours', 'UTC') - interval '3 hours';
begin
  perform 1 from players where id = p_player and not banned for update;
  if not found then raise exception 'NO_PLAYER'; end if;
  if g_bt_muted(p_player, p_now) then raise exception 'BT_STOP'; end if;
  if (select count(*) from bottles where author = p_player and at >= d) >= p_max then raise exception 'BT_DAY'; end if;
  delete from bottles where at < p_now - interval '45 days';
  insert into bottles (author, body, at) values (p_player, p_body, p_now);
end $$;

-- Выловить: сперва недочитанное, потом самое старое подходящее. null - море пусто.
create or replace function g_bt_take(p_player bigint, p_max integer, p_now timestamptz)
returns jsonb language plpgsql set search_path = eltar as $$
declare b bottles; d timestamptz := date_trunc('day', p_now + interval '3 hours', 'UTC') - interval '3 hours';
begin
  perform 1 from players where id = p_player for update;
  -- брошенные без ответа возвращаются в море
  update bottles set reader = null, read_at = null, passed = passed || reader
    where reader is not null and answer is null and read_at <= p_now - interval '3 days'
      and not exists (select 1 from bottle_bad x where x.bottle_id = bottles.id);
  select * into b from bottles where reader = p_player and answer is null and not exists (select 1 from bottle_bad x where x.bottle_id = bottles.id) order by read_at desc limit 1;
  if found then return jsonb_build_object('id', b.id, 'body', b.body); end if;
  if (select count(*) from bottles where (reader = p_player or p_player = any(passed)) and read_at >= d) >= p_max then raise exception 'BT_READ'; end if;
  select * into b from bottles x where x.reader is null and g_bt_fits(x, p_player, p_now) order by x.at limit 1 for update skip locked;
  if not found then return null; end if;
  update bottles set reader = p_player, read_at = p_now where id = b.id;
  return jsonb_build_object('id', b.id, 'body', b.body);
end $$;

-- Отпустить дальше: read_at остаётся, чтобы дневная норма чтения считалась честно.
create or replace function g_bt_pass(p_player bigint, p_id bigint)
returns boolean language plpgsql set search_path = eltar as $$
begin
  update bottles set reader = null, passed = passed || p_player where id = p_id and reader = p_player and answer is null;
  return found;
end $$;

create or replace function g_bt_answer(p_player bigint, p_id bigint, p_body text, p_now timestamptz)
returns bigint language plpgsql set search_path = eltar as $$
declare a bigint;
begin
  if g_bt_muted(p_player, p_now) then raise exception 'BT_STOP'; end if;
  update bottles set answer = p_body, answer_at = p_now where id = p_id and reader = p_player and answer is null
    and not exists (select 1 from bottle_bad x where x.bottle_id = p_id) returning author into a;
  if a is null then raise exception 'BT_GONE'; end if;
  return a;
end $$;

create or replace function g_bt_bad(p_player bigint, p_id bigint, p_now timestamptz)
returns boolean language plpgsql set search_path = eltar as $$
declare b bottles;
begin
  select * into b from bottles where id = p_id;
  if b.id is null then raise exception 'BT_GONE'; end if;
  if b.reader = p_player then
    insert into bottle_bad (bottle_id, by_id, who_id, body, at) values (b.id, p_player, b.author, b.body, p_now) on conflict do nothing;
  elsif b.author = p_player and b.answer is not null then
    insert into bottle_bad (bottle_id, by_id, who_id, body, at) values (b.id, p_player, b.reader, b.answer, p_now) on conflict do nothing;
  else raise exception 'BT_GONE'; end if;
  return found;
end $$;

create or replace function g_bt_court(p_limit integer)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object('n', (select count(*) from bottle_bad where state = 'open'), 'list', coalesce((select jsonb_agg(to_jsonb(q)) from (
    select x.id, x.body, p.num, coalesce(p.name, '?') as name, (select count(*) from bottle_bad y where y.who_id = x.who_id) as total
    from bottle_bad x left join players p on p.id = x.who_id where x.state = 'open' order by x.at limit p_limit) q), '[]'::jsonb));
$$;
create or replace function g_bt_judge(p_id bigint, p_until timestamptz)
returns boolean language plpgsql set search_path = eltar as $$
declare w bigint;
begin
  update bottle_bad set state = case when p_until is null then 'ok' else 'stop' end where id = p_id and state = 'open' returning who_id into w;
  if w is null then return false; end if;
  if p_until is not null then
    insert into bottle_stop values (w, p_until) on conflict (player_id) do update set until = greatest(bottle_stop.until, excluded.until);
  end if;
  return true;
end $$;

-- ---------- обмен цветами: цветок уходит из сада, когда выставлен ----------
create or replace function g_fl_add(p_player bigint, p_key text, p_n integer)
returns void language plpgsql set search_path = eltar as $$
declare g jsonb;
begin
  select coalesce(data->'grd', '{"b":[],"f":{},"s":{}}'::jsonb) into g from players where id = p_player;
  if coalesce((g->'f'->>p_key)::int, 0) + p_n < 0 then raise exception 'FL_NONE'; end if;
  g := jsonb_set(g, array['f', p_key], to_jsonb(coalesce((g->'f'->>p_key)::int, 0) + p_n));
  if p_n > 0 then g := jsonb_set(g, array['s', p_key], '1'::jsonb); end if;
  update players set data = jsonb_set(data, '{grd}', g), version = version + 1 where id = p_player;
end $$;
create or replace function g_sw_put(p_player bigint, p_give text, p_want text, p_now timestamptz)
returns void language plpgsql set search_path = eltar as $$
begin
  perform 1 from players where id = p_player for update;
  if not found then raise exception 'NO_PLAYER'; end if;
  if exists (select 1 from flower_swaps where player_id = p_player) then raise exception 'SW_HAVE'; end if;
  perform g_fl_add(p_player, p_give, -1);
  insert into flower_swaps (player_id, give, want, at) values (p_player, p_give, p_want, p_now);
end $$;
create or replace function g_sw_back(p_player bigint)
returns text language plpgsql set search_path = eltar as $$
declare k text;
begin
  perform 1 from players where id = p_player for update;
  delete from flower_swaps where player_id = p_player returning give into k;
  if k is null then raise exception 'SW_GONE'; end if;
  perform g_fl_add(p_player, k, 1);
  return k;
end $$;
create or replace function g_sw_take(p_player bigint, p_owner bigint, p_give text, p_want text)
returns void language plpgsql set search_path = eltar as $$
begin
  if p_player = p_owner then raise exception 'SW_SELF'; end if;
  perform 1 from players where id in (p_player, p_owner) order by id for update;
  if exists (select 1 from players where id = p_player and banned) then raise exception 'SW_GONE'; end if;
  delete from flower_swaps where player_id = p_owner and give = p_give and want = p_want;
  if not found then raise exception 'SW_GONE'; end if;
  perform g_fl_add(p_player, p_want, -1);
  perform g_fl_add(p_player, p_give, 1);
  perform g_fl_add(p_owner, p_want, 1);
end $$;
create or replace function g_sw_list(p_player bigint, p_limit integer, p_from timestamptz)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object('mine', (select jsonb_build_object('give', give, 'want', want) from flower_swaps where player_id = p_player),
    'list', coalesce((select jsonb_agg(to_jsonb(q)) from (
      select s.player_id, s.give, s.want, p.name, p.num, coalesce((m.data->'grd'->'f'->>s.want)::int, 0) > 0 as can
      from flower_swaps s join players p on p.id = s.player_id left join players m on m.id = p_player
      where s.player_id <> p_player and not p.banned and s.at > p_from
      order by coalesce((m.data->'grd'->'f'->>s.want)::int, 0) > 0 desc, s.at limit p_limit) q), '[]'::jsonb));
$$;

do $$ declare f record; t text; begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'eltar' and (p.proname like 'g\_bt\_%' or p.proname like 'g\_sw\_%' or p.proname = 'g_fl_add')
  loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon, authenticated', f.sig); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f.sig); end if;
  end loop;
  foreach t in array array['bottles', 'bottle_bad', 'bottle_stop', 'flower_swaps'] loop
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on %I from anon, authenticated', t); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant select, insert, update, delete on %I to service_role', t); end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'service_role') then grant usage, select on all sequences in schema eltar to service_role; end if;
end $$;

reset search_path;
