-- Охрана бесед: варны со сроком, общие баны союза, антирейд и перенос списков из старых ботов.
set search_path = eltar;

create table if not exists chat_warns (
  id      bigserial primary key,
  peer_id bigint not null,
  user_id bigint not null,
  by_id   bigint not null default 0,
  reason  text,
  at      timestamptz not null default now(),
  until   timestamptz -- null - без срока
);
create index if not exists chat_warns_user_idx on chat_warns (peer_id, user_id, id);
create index if not exists chat_warns_until_idx on chat_warns (until) where until is not null;

create table if not exists chat_union_bans (
  union_id bigint not null references chat_unions(id) on delete cascade,
  user_id  bigint not null,
  by_id    bigint not null,
  reason   text,
  until    timestamptz,
  at       timestamptz not null default now(),
  primary key (union_id, user_id)
);
alter table chat_unions add column if not exists staff jsonb not null default '[]'::jsonb;

-- Кто вошёл за последнюю минуту и до какого времени вход закрыт.
create table if not exists chat_rush (
  peer_id    bigint primary key,
  joins      jsonb not null default '[]'::jsonb,
  lock_until timestamptz
);
alter table chat_warns enable row level security;
alter table chat_union_bans enable row level security;
alter table chat_rush enable row level security;

-- Счётчик варнов уменьшили (снятие, бан, очистка) - лишние записи уходят, начиная с новых.
create or replace function chat_warns_trim() returns trigger language plpgsql set search_path = eltar as $$
begin
  delete from chat_warns where id in (
    select id from chat_warns where peer_id = new.peer_id and user_id = new.user_id order by id offset new.warns);
  return null;
end $$;
drop trigger if exists chat_warns_trim on chat_members;
create trigger chat_warns_trim after update of warns on chat_members
  for each row when (new.warns < old.warns) execute function chat_warns_trim();

-- Сгоревшие варны. Без беседы - все сразу (расписание).
create or replace function c_warns_expire(p_peer bigint default null, p_user bigint default null)
returns integer language plpgsql set search_path = eltar as $$
declare r record; k integer := 0;
begin
  for r in
    with d as (
      delete from chat_warns where until <= now() and (p_peer is null or (peer_id = p_peer and user_id = p_user))
      returning peer_id, user_id)
    select peer_id, user_id, count(*)::int as n from d group by 1, 2
  loop
    update chat_members set warns = greatest(0, warns - r.n) where peer_id = r.peer_id and user_id = r.user_id;
    k := k + r.n;
  end loop;
  return k;
end $$;

drop function if exists c_warn(bigint, bigint, integer);
-- p_minutes: null - срок из настроек беседы (ext.wmin), 0 - без срока
create or replace function c_warn(p_peer bigint, p_user bigint, p_delta integer, p_by bigint default 0, p_reason text default null, p_minutes integer default null)
returns jsonb language plpgsql set search_path = eltar as $$
declare w integer; lim integer; m integer;
begin
  insert into chats (peer_id) values (p_peer) on conflict do nothing;
  select warn_limit, coalesce(p_minutes, (ext->>'wmin')::integer, 0) into lim, m from chats where peer_id = p_peer;
  perform c_warns_expire(p_peer, p_user);
  insert into chat_members (peer_id, user_id, warns) values (p_peer, p_user, greatest(0, p_delta))
  on conflict (peer_id, user_id) do update set warns = greatest(0, chat_members.warns + p_delta)
  returning warns into w;
  if w >= lim then
    update chat_members set warns = 0 where peer_id = p_peer and user_id = p_user;
    return jsonb_build_object('warns', w, 'limit', lim, 'kick', true);
  end if;
  if p_delta > 0 then
    insert into chat_warns (peer_id, user_id, by_id, reason, until)
    values (p_peer, p_user, p_by, nullif(left(p_reason, 200), ''), case when m > 0 then now() + make_interval(mins => m) end);
  end if;
  return jsonb_build_object('warns', w, 'limit', lim, 'kick', false, 'minutes', m);
end $$;

-- Варны одного (p_user) или у кого они есть.
create or replace function c_warns(p_peer bigint, p_user bigint default null)
returns jsonb language plpgsql set search_path = eltar as $$
begin
  if p_user is null then
    return coalesce((select jsonb_agg(jsonb_build_object('id', user_id, 'n', warns)) from (
      select user_id, warns from chat_members where peer_id = p_peer and warns > 0 order by warns desc, user_id limit 30) t), '[]'::jsonb);
  end if;
  perform c_warns_expire(p_peer, p_user);
  return coalesce((select jsonb_agg(jsonb_build_object('by', by_id, 'why', reason, 'at', at, 'until', until) order by id)
    from chat_warns where peer_id = p_peer and user_id = p_user), '[]'::jsonb);
end $$;

create or replace function c_nicks(p_peer bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', user_id, 'nick', nick) order by nick), '[]'::jsonb)
  from chat_members where peer_id = p_peer and nullif(nick, '') is not null;
$$;

-- ---------- союз ----------
create or replace function c_union_guard(p_peer bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object('id', u.id, 'name', u.name, 'owner', u.owner_peer, 'staff', u.staff,
    'on', (select coalesce(jsonb_agg(x.peer_id), '[]'::jsonb) from chat_union_chats x join chats c on c.peer_id = x.peer_id
           where x.union_id = u.id and c.ext->>'ub' = '1'),
    'bans', (select coalesce(jsonb_agg(jsonb_build_object('id', b.user_id, 'why', b.reason, 'until', b.until) order by b.at desc), '[]'::jsonb)
             from (select * from chat_union_bans where union_id = u.id and (until is null or until > now()) order by at desc limit 30) b))
  from chat_union_chats m join chat_unions u on u.id = m.union_id where m.peer_id = p_peer;
$$;

create or replace function c_union_staff(p_peer bigint, p_user bigint, p_on boolean)
returns jsonb language sql set search_path = eltar as $$
  update chat_unions set staff = (
    select coalesce(jsonb_agg(v), '[]'::jsonb) from (
      select e::bigint as v from jsonb_array_elements_text(staff) e where e::bigint <> p_user
      union all select p_user where p_on limit 20) t)
  where owner_peer = p_peer returning staff;
$$;

create or replace function c_union_ban(p_union bigint, p_user bigint, p_on boolean, p_minutes integer, p_reason text, p_by bigint)
returns jsonb language plpgsql set search_path = eltar as $$
begin
  if p_on then
    insert into chat_union_bans (union_id, user_id, by_id, reason, until)
    values (p_union, p_user, p_by, nullif(left(p_reason, 200), ''), case when p_minutes > 0 then now() + make_interval(mins => p_minutes) end)
    on conflict (union_id, user_id) do update set by_id = excluded.by_id, reason = excluded.reason, until = excluded.until, at = now();
    return jsonb_build_object('ok', true);
  end if;
  delete from chat_union_bans where union_id = p_union and user_id = p_user;
  return jsonb_build_object('ok', found);
end $$;

create or replace function c_union_banned(p_peer bigint, p_user bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object('name', u.name, 'why', b.reason, 'until', b.until)
  from chat_union_chats m join chat_unions u on u.id = m.union_id join chat_union_bans b on b.union_id = u.id
  where m.peer_id = p_peer and b.user_id = p_user and (b.until is null or b.until > now());
$$;

-- ---------- антирейд ----------
create or replace function c_rush_join(p_peer bigint, p_user bigint, p_n integer, p_lock integer)
returns jsonb language plpgsql set search_path = eltar as $$
declare r chat_rush; j jsonb;
begin
  insert into chat_rush (peer_id) values (p_peer) on conflict do nothing;
  select * into r from chat_rush where peer_id = p_peer for update;
  if r.lock_until > now() then return jsonb_build_object('locked', true); end if;
  select coalesce(jsonb_agg(e), '[]'::jsonb) into j from jsonb_array_elements(r.joins) e
    where (e->>'t')::numeric > extract(epoch from now()) - 60 and (e->>'u')::bigint <> p_user;
  j := j || jsonb_build_object('u', p_user, 't', extract(epoch from now()));
  if jsonb_array_length(j) >= p_n then
    update chat_rush set joins = '[]'::jsonb, lock_until = now() + make_interval(mins => p_lock) where peer_id = p_peer;
    return jsonb_build_object('locked', true, 'ids', (select jsonb_agg((e->>'u')::bigint) from jsonb_array_elements(j) e));
  end if;
  update chat_rush set joins = j where peer_id = p_peer;
  return jsonb_build_object('locked', false);
end $$;

create or replace function c_rush_open(p_peer bigint)
returns jsonb language sql set search_path = eltar as $$
  delete from chat_rush where peer_id = p_peer;
  select jsonb_build_object('ok', true);
$$;

-- ---------- переезд ----------
-- p_rows: [{id, n, min, why, nick}]. Чужие данные только дополняют наши: ничего не уменьшаем и не затираем.
create or replace function c_move_apply(p_peer bigint, p_kind text, p_rows jsonb, p_by bigint)
returns integer language plpgsql set search_path = eltar as $$
declare r record; k integer := 0; lim integer; w integer;
begin
  insert into chats (peer_id) values (p_peer) on conflict do nothing;
  select warn_limit into lim from chats where peer_id = p_peer;
  for r in select distinct on ((e->>'id')::bigint) (e->>'id')::bigint as id, coalesce((e->>'n')::integer, 0) as n,
             coalesce((e->>'min')::integer, 0) as mins, e->>'why' as why, e->>'nick' as nick
           from jsonb_array_elements(p_rows) e
  loop
    insert into chat_members (peer_id, user_id) values (p_peer, r.id) on conflict do nothing;
    if p_kind = 'ban' then
      update chat_members set banned = true, ban_until = case when r.mins > 0 then now() + make_interval(mins => r.mins) end,
        ban_reason = nullif(left(r.why, 200), ''), ban_by = p_by where peer_id = p_peer and user_id = r.id and not banned;
    elsif p_kind = 'warn' then
      select warns into w from chat_members where peer_id = p_peer and user_id = r.id;
      update chat_members set warns = least(lim - 1, r.n) where peer_id = p_peer and user_id = r.id and warns < least(lim - 1, r.n);
      if found then
        insert into chat_warns (peer_id, user_id, by_id, reason, until)
        select p_peer, r.id, p_by, nullif(left(r.why, 200), ''), case when r.mins > 0 then now() + make_interval(mins => r.mins) end
        from generate_series(w + 1, least(lim - 1, r.n));
      end if;
    elsif p_kind = 'rank' then
      update chat_members set role = least(4, r.n) where peer_id = p_peer and user_id = r.id and role < least(4, r.n);
    elsif p_kind = 'nick' then
      update chat_members set nick = left(r.nick, 30) where peer_id = p_peer and user_id = r.id and nullif(nick, '') is null;
    else raise exception 'BAD_KIND';
    end if;
    if found then k := k + 1; end if;
  end loop;
  return k;
end $$;

do $$ declare f record; t text; begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'eltar' and p.proname in ('chat_warns_trim', 'c_warns_expire', 'c_warn', 'c_warns', 'c_nicks', 'c_union_guard', 'c_union_staff', 'c_union_ban',
      'c_union_banned', 'c_rush_join', 'c_rush_open', 'c_move_apply')
  loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon, authenticated', f.sig); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f.sig); end if;
  end loop;
  foreach t in array array['chat_warns', 'chat_union_bans', 'chat_rush'] loop
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on %I from anon, authenticated', t); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant select, insert, update, delete on %I to service_role', t); end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'service_role') then grant usage, select on sequence chat_warns_id_seq to service_role; end if;
end $$;

reset search_path;
