-- Человек в беседе: анкета до 1000 знаков, награды со степенью и сроком, закладки, активность; встреча и прощание по умолчанию.
set search_path = eltar;

create or replace function c_member_set(p_peer bigint, p_user bigint, p_key text, p_value text)
returns jsonb language plpgsql set search_path = eltar as $$
begin
  insert into chat_members (peer_id, user_id) values (p_peer, p_user) on conflict do nothing;
  if p_key = 'nick' then update chat_members set nick = nullif(left(p_value, 30), '') where peer_id = p_peer and user_id = p_user;
  elsif p_key = 'about' then update chat_members set about = nullif(left(p_value, 1000), '') where peer_id = p_peer and user_id = p_user;
  elsif p_key = 'invited_by' then
    update chat_members set invited_by = p_value::bigint where peer_id = p_peer and user_id = p_user and invited_by is null;
  else raise exception 'BAD_KEY';
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- Награда: p_item - добавить; p_remove - снять по номеру (1..) или все (-1). Просроченные убираются здесь же:
-- бот показывает список тоже без них, поэтому номера совпадают.
create or replace function c_award_put(p_peer bigint, p_user bigint, p_item jsonb, p_remove integer, p_now timestamptz)
returns jsonb language plpgsql set search_path = eltar as $$
declare a jsonb;
begin
  insert into chat_members (peer_id, user_id) values (p_peer, p_user) on conflict do nothing;
  perform 1 from chat_members where peer_id = p_peer and user_id = p_user for update;
  select coalesce(jsonb_agg(x order by i), '[]'::jsonb) into a
  from chat_members m, jsonb_array_elements(coalesce(m.awards, '[]'::jsonb)) with ordinality e(x, i)
  where m.peer_id = p_peer and m.user_id = p_user and (not x ? 'un' or (x->>'un')::timestamptz > p_now);
  if p_item is not null then
    if jsonb_array_length(a) >= 20 then raise exception 'LIMIT'; end if;
    a := a || jsonb_build_array(jsonb_strip_nulls(p_item) || jsonb_build_object('at', p_now));
  elsif p_remove = -1 then a := '[]'::jsonb;
  else
    if p_remove < 1 or p_remove > jsonb_array_length(a) then raise exception 'NOT_FOUND'; end if;
    a := a - (p_remove - 1);
  end if;
  update chat_members set awards = a where peer_id = p_peer and user_id = p_user;
  return a;
end $$;

-- Сообщения участника: сегодня, за 7 и 30 дней.
create or replace function c_user_counts(p_peer bigint, p_user bigint)
returns jsonb language sql stable set search_path = eltar as $$
  with t as (select ((now() at time zone 'UTC') + interval '3 hours')::date d)
  select jsonb_build_object(
    'd', coalesce(sum(a.msgs) filter (where a.day = t.d), 0),
    'w', coalesce(sum(a.msgs) filter (where a.day > t.d - 7), 0),
    'm', coalesce(sum(a.msgs), 0))
  from t left join chat_activity a on a.peer_id = p_peer and a.user_id = p_user and a.day > t.d - 30;
$$;

-- ---------- закладки ----------
create table if not exists chat_marks (
  id      bigserial primary key,
  peer_id bigint not null,
  user_id bigint not null,
  n       integer not null,        -- номер в беседе
  title   text not null,
  body    text not null default '',
  att     text,                    -- вложения исходного сообщения: photo1_2,doc3_4
  at      timestamptz not null default now(),
  unique (peer_id, n)
);
create index if not exists chat_marks_user_idx on chat_marks (peer_id, user_id);
alter table chat_marks enable row level security;

create or replace function c_mark_add(p_peer bigint, p_user bigint, p_title text, p_body text, p_att text)
returns integer language plpgsql set search_path = eltar as $$
declare v integer;
begin
  perform pg_advisory_xact_lock(hashtext('mark'), hashtext(p_peer::text));
  if (select count(*) from chat_marks where peer_id = p_peer and user_id = p_user) >= 30 then raise exception 'LIMIT'; end if;
  if (select count(*) from chat_marks where peer_id = p_peer) >= 300 then raise exception 'FULL'; end if;
  select coalesce(max(n), 0) + 1 into v from chat_marks where peer_id = p_peer;
  insert into chat_marks (peer_id, user_id, n, title, body, att) values (p_peer, p_user, v, left(p_title, 60), left(p_body, 2000), nullif(p_att, ''));
  return v;
end $$;
create or replace function c_mark_list(p_peer bigint, p_user bigint, p_off integer, p_limit integer)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object(
    'n', (select count(*) from chat_marks where peer_id = p_peer and (p_user is null or user_id = p_user)),
    'list', coalesce((select jsonb_agg(jsonb_build_object('n', x.n, 'u', x.user_id, 't', x.title) order by x.n desc) from (
      select * from chat_marks where peer_id = p_peer and (p_user is null or user_id = p_user) order by n desc offset p_off limit p_limit) x), '[]'::jsonb));
$$;
create or replace function c_mark_get(p_peer bigint, p_n integer)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object('n', n, 'u', user_id, 't', title, 'b', body, 'att', att, 'at', at) from chat_marks where peer_id = p_peer and n = p_n;
$$;
create or replace function c_mark_del(p_peer bigint, p_n integer, p_user bigint, p_admin boolean)
returns boolean language plpgsql set search_path = eltar as $$
begin
  delete from chat_marks where peer_id = p_peer and n = p_n and (p_admin or user_id = p_user);
  return found;
end $$;

-- ---------- вышедших исключаем по умолчанию, кроме бесед в тихом режиме ----------
alter table chats alter column leave_kick set default true;
update chats set leave_kick = true where not leave_kick and coalesce((ext->>'quiet')::boolean, false) = false;

do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'eltar' and p.proname in ('c_member_set', 'c_award_put', 'c_user_counts', 'c_mark_add', 'c_mark_list', 'c_mark_get', 'c_mark_del')
  loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon, authenticated', f.sig); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f.sig); end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on chat_marks from anon, authenticated; end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select, insert, update, delete on chat_marks to service_role;
    grant usage, select on sequence chat_marks_id_seq to service_role;
  end if;
end $$;

reset search_path;
