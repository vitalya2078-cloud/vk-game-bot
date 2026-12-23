-- РП-действия: свои команды бесед и счётчики «кто кого сколько раз».
set search_path = eltar;

create table if not exists chat_rp (
  id bigint generated always as identity primary key,
  peer_id bigint not null references chats (peer_id) on delete cascade,
  word text not null, emoji text not null, body text not null,
  hot boolean not null default false, off boolean not null default false,
  author bigint not null, bad bigint[] not null default '{}', at timestamptz not null default now(),
  unique (peer_id, word)
);
create table if not exists chat_rp_n (
  peer_id bigint not null references chats (peer_id) on delete cascade,
  a bigint not null, b bigint not null, act text not null,
  n integer not null default 0, wk date not null, wn integer not null default 0, at timestamptz not null default now(),
  primary key (peer_id, a, b, act)
);
create index if not exists chat_rp_n_week on chat_rp_n (peer_id, wk);
create index if not exists chat_rp_n_at on chat_rp_n (at);
alter table chat_rp enable row level security;
alter table chat_rp_n enable row level security;

create or replace function c_rp_week() returns date language sql stable set search_path = eltar as $$
  select date_trunc('week', now() at time zone 'Europe/Moscow')::date;
$$;

create or replace function c_rp_add(p_peer bigint, p_word text, p_emoji text, p_body text, p_hot boolean, p_author bigint, p_max integer)
returns text language plpgsql set search_path = eltar as $$
begin
  insert into chats (peer_id) values (p_peer) on conflict do nothing;
  perform 1 from chats where peer_id = p_peer for update;
  if exists (select 1 from chat_rp where peer_id = p_peer and word = p_word) then return 'dup'; end if;
  if (select count(*) from chat_rp where peer_id = p_peer) >= p_max then return 'full'; end if;
  insert into chat_rp (peer_id, word, emoji, body, hot, author) values (p_peer, p_word, p_emoji, p_body, p_hot, p_author);
  return 'ok';
end $$;

create or replace function c_rp_list(p_peer bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'word', word, 'emoji', emoji, 'body', body, 'hot', hot, 'off', off, 'author', author) order by word), '[]'::jsonb)
  from chat_rp where peer_id = p_peer;
$$;

create or replace function c_rp_del(p_peer bigint, p_word text)
returns boolean language plpgsql set search_path = eltar as $$
begin
  delete from chat_rp where peer_id = p_peer and word = p_word;
  if not found then return false; end if;
  delete from chat_rp_n where peer_id = p_peer and act = p_word;
  return true;
end $$;

-- владелец бота убирает команду по жалобе
create or replace function c_rp_del_id(p_id bigint)
returns text language plpgsql set search_path = eltar as $$
declare r chat_rp;
begin
  select * into r from chat_rp where id = p_id;
  if r.id is null then return null; end if;
  perform c_rp_del(r.peer_id, r.word);
  return r.word;
end $$;

-- жалоба: одна от человека, после третьей команда скрыта
create or replace function c_rp_bad(p_peer bigint, p_word text, p_user bigint)
returns jsonb language plpgsql set search_path = eltar as $$
declare r chat_rp;
begin
  select * into r from chat_rp where peer_id = p_peer and word = p_word for update;
  if r.id is null then return null; end if;
  if p_user = any (r.bad) then return jsonb_build_object('again', true); end if;
  update chat_rp set bad = bad || p_user, off = off or cardinality(bad) >= 2 where id = r.id returning * into r;
  return jsonb_build_object('id', r.id, 'word', r.word, 'body', r.body, 'author', r.author, 'n', cardinality(r.bad), 'off', r.off);
end $$;

-- b = 0: само по себе, вся беседа или бот
create or replace function c_rp_hit(p_peer bigint, p_a bigint, p_b jsonb, p_act text)
returns integer language plpgsql set search_path = eltar as $$
declare w date := c_rp_week(); r integer;
begin
  insert into chats (peer_id) values (p_peer) on conflict do nothing;
  with u as (
    insert into chat_rp_n (peer_id, a, b, act, n, wk, wn)
    select p_peer, p_a, x, p_act, 1, w, 1 from (select distinct v::bigint as x from jsonb_array_elements_text(p_b) v) q order by x
    on conflict (peer_id, a, b, act) do update set n = chat_rp_n.n + 1, at = now(),
      wn = case when chat_rp_n.wk = excluded.wk then chat_rp_n.wn + 1 else 1 end, wk = excluded.wk
    returning n)
  select max(n) into r from u;
  if random() < 0.002 then perform c_rp_clean(); end if;
  return r;
end $$;

create or replace function c_rp_top(p_peer bigint)
returns jsonb language sql stable set search_path = eltar as $$
  with w as (select * from chat_rp_n where peer_id = p_peer and wk = c_rp_week())
  select jsonb_build_object(
    'n', (select coalesce(sum(wn), 0) from w),
    'acts', (select coalesce(jsonb_agg(q order by q.n desc, q.act), '[]'::jsonb) from (select act, sum(wn)::int as n from w group by act order by 2 desc, 1 limit 15) q),
    'who', (select coalesce(jsonb_agg(q order by q.n desc, q.id), '[]'::jsonb) from (select a as id, sum(wn)::int as n from w group by a order by 2 desc, 1 limit 5) q),
    'got', (select coalesce(jsonb_agg(q order by q.n desc, q.id), '[]'::jsonb) from (select b as id, sum(wn)::int as n from w where b > 0 and b <> a group by b order by 2 desc, 1 limit 5) q),
    'pairs', (select coalesce(jsonb_agg(q order by q.n desc, q.a), '[]'::jsonb) from (select least(a, b) as a, greatest(a, b) as b, sum(wn)::int as n from w where b > 0 and b <> a group by 1, 2 order by 3 desc, 1 limit 5) q));
$$;

create or replace function c_rp_mine(p_peer bigint, p_u bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object(
    'did', (select coalesce(sum(n), 0) from chat_rp_n where peer_id = p_peer and a = p_u),
    'got', (select coalesce(sum(n), 0) from chat_rp_n where peer_id = p_peer and b = p_u and a <> p_u),
    'fav', (select coalesce(jsonb_agg(q order by q.n desc, q.act), '[]'::jsonb) from (select act, sum(n)::int as n from chat_rp_n where peer_id = p_peer and a = p_u group by act order by 2 desc, 1 limit 10) q),
    'last', (select coalesce(jsonb_agg(q.act order by q.at desc), '[]'::jsonb) from (select act, max(at) as at from chat_rp_n where peer_id = p_peer and a = p_u group by act order by 2 desc limit 10) q));
$$;

create or replace function c_rp_pair(p_peer bigint, p_a bigint, p_b bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(jsonb_build_object('a', a, 'act', act, 'n', n) order by n desc, act), '[]'::jsonb)
  from chat_rp_n where peer_id = p_peer and ((a = p_a and b = p_b) or (a = p_b and b = p_a));
$$;

-- редкие старые счётчики не копим
create or replace function c_rp_clean() returns integer language plpgsql set search_path = eltar as $$
declare r integer;
begin
  delete from chat_rp_n where at < now() - interval '120 days' and n < 5;
  get diagnostics r = row_count;
  return r;
end $$;

do $$ declare f record; t text; begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'eltar' and p.proname like 'c\_rp\_%'
  loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon, authenticated', f.sig); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f.sig); end if;
  end loop;
  foreach t in array array['chat_rp', 'chat_rp_n'] loop
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on %I from anon, authenticated', t); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant select, insert, update, delete on %I to service_role', t); end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'service_role') then grant usage, select on all sequences in schema eltar to service_role; end if;
end $$;

reset search_path;
