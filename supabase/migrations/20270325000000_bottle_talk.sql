-- Письмо в бутылке: автор может ответить на ответ, и переписка идёт дальше, по-прежнему без имён.
set search_path = eltar;

-- prev - на чей ответ это письмо. Такие не плавают в море и не считаются в дневную норму.
alter table bottles add column if not exists prev bigint;
create unique index if not exists bottles_prev on bottles (prev) where prev is not null;

create or replace function g_bt_fits(b bottles, p_player bigint, p_now timestamptz)
returns boolean language sql stable set search_path = eltar as $$
  select b.prev is null and b.author <> p_player and b.at > p_now - interval '14 days' and not (p_player = any(b.passed))
    and exists (select 1 from players a where a.id = b.author and not a.banned and not coalesce(a.data->'blk', '[]'::jsonb) @> to_jsonb(p_player))
    and not exists (select 1 from players m where m.id = p_player and coalesce(m.data->'blk', '[]'::jsonb) @> to_jsonb(b.author))
    and not exists (select 1 from bottle_bad x where (x.by_id = p_player and x.who_id = b.author) or (x.by_id = b.author and x.who_id = p_player))
    and not g_bt_muted(b.author, p_now);
$$;

create or replace function g_bt_send(p_player bigint, p_body text, p_max integer, p_now timestamptz)
returns void language plpgsql set search_path = eltar as $$
declare d timestamptz := date_trunc('day', p_now + interval '3 hours', 'UTC') - interval '3 hours';
begin
  perform 1 from players where id = p_player and not banned for update;
  if not found then raise exception 'NO_PLAYER'; end if;
  if g_bt_muted(p_player, p_now) then raise exception 'BT_STOP'; end if;
  if (select count(*) from bottles where author = p_player and prev is null and at >= d) >= p_max then raise exception 'BT_DAY'; end if;
  delete from bottles where at < p_now - interval '45 days';
  insert into bottles (author, body, at) values (p_player, p_body, p_now);
end $$;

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
  if (select count(*) from bottles where (reader = p_player or p_player = any(passed)) and prev is null and read_at >= d) >= p_max then raise exception 'BT_READ'; end if;
  select * into b from bottles x where x.reader is null and g_bt_fits(x, p_player, p_now) order by x.at limit 1 for update skip locked;
  if not found then return null; end if;
  update bottles set reader = p_player, read_at = p_now where id = b.id;
  return jsonb_build_object('id', b.id, 'body', b.body);
end $$;

-- Ответ автора тому, кто выловил его письмо. Один на каждый ответ.
create or replace function g_bt_reply(p_player bigint, p_id bigint, p_body text, p_now timestamptz)
returns jsonb language plpgsql set search_path = eltar as $$
declare b bottles; n bigint;
begin
  if g_bt_muted(p_player, p_now) then raise exception 'BT_STOP'; end if;
  select * into b from bottles where id = p_id and author = p_player and answer is not null and reader is not null for update;
  if not found or exists (select 1 from bottle_bad x where x.bottle_id = p_id) or exists (select 1 from bottles y where y.prev = p_id)
    or exists (select 1 from players r where r.id = b.reader and (r.banned or coalesce(r.data->'blk', '[]'::jsonb) @> to_jsonb(p_player))) then
    raise exception 'BT_GONE';
  end if;
  insert into bottles (author, body, at, reader, read_at, prev) values (p_player, p_body, p_now, b.reader, p_now, b.id) returning id into n;
  return jsonb_build_object('id', n, 'to', b.reader);
end $$;
revoke all on function g_bt_reply(bigint, bigint, text, timestamptz) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function eltar.g_bt_reply(bigint, bigint, text, timestamptz) from anon, authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function eltar.g_bt_reply(bigint, bigint, text, timestamptz) to service_role';
  end if;
end $$;

-- back - последний ответ на моё письмо, на который я ещё не ответил
create or replace function g_bt_info(p_player bigint, p_now timestamptz)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object(
    'sea', (select count(*) from bottles b where b.reader is null and g_bt_fits(b, p_player, p_now)),
    'mine', (select count(*) from bottles where author = p_player and prev is null and answer is null and at > p_now - interval '14 days'),
    'id', (select id from bottles where reader = p_player and answer is null and read_at > p_now - interval '3 days' order by read_at desc limit 1),
    'back', (select b.id from bottles b where b.author = p_player and b.answer is not null and b.answer_at > p_now - interval '14 days'
      and not exists (select 1 from bottles y where y.prev = b.id) and not exists (select 1 from bottle_bad x where x.bottle_id = b.id) order by b.answer_at desc limit 1),
    'said', (select b.answer from bottles b where b.author = p_player and b.answer is not null and b.answer_at > p_now - interval '14 days'
      and not exists (select 1 from bottles y where y.prev = b.id) and not exists (select 1 from bottle_bad x where x.bottle_id = b.id) order by b.answer_at desc limit 1));
$$;
reset search_path;
