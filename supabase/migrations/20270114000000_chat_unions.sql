-- Союз бесед: общий эфир, объявления, пересылка и ответы между беседами. Беседа состоит только в одном союзе.
set search_path = eltar;

create table if not exists chat_unions (
  id         bigserial primary key,
  name       text not null,
  owner_peer bigint not null,
  code       text,
  code_until timestamptz,
  created_at timestamptz not null
);
create unique index if not exists chat_unions_code_idx on chat_unions (code) where code is not null;
create table if not exists chat_union_chats (
  peer_id   bigint primary key,
  union_id  bigint not null references chat_unions(id) on delete cascade,
  air       boolean not null default true, -- принимать эфир
  link      text,                          -- приглашение для участников союза
  joined_at timestamptz not null
);
create index if not exists chat_union_chats_idx on chat_union_chats (union_id, joined_at);
-- Копии в других беседах: чтобы «ответ …» вернулся к исходному сообщению.
create table if not exists chat_union_copies (
  peer_id  bigint not null,
  cmid     bigint not null,
  union_id bigint not null references chat_unions(id) on delete cascade,
  src_peer bigint not null,
  src_cmid bigint not null,
  src_user bigint not null,
  at       timestamptz not null,
  primary key (peer_id, cmid)
);
create index if not exists chat_union_copies_at_idx on chat_union_copies (at);
alter table chat_unions enable row level security;
alter table chat_union_chats enable row level security;
alter table chat_union_copies enable row level security;

create or replace function c_union_info(p_peer bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object('id', u.id, 'name', u.name, 'owner', u.owner_peer, 'chats', (
    select jsonb_agg(jsonb_build_object('peer_id', x.peer_id, 'air', x.air, 'link', x.link, 'title', c.title, 'title_ts', c.title_ts,
      'antimat', coalesce(c.antimat, false), 'words', coalesce(c.ext->'words', '[]'::jsonb)) order by x.joined_at, x.peer_id)
    from chat_union_chats x left join chats c on c.peer_id = x.peer_id where x.union_id = u.id))
  from chat_union_chats m join chat_unions u on u.id = m.union_id where m.peer_id = p_peer;
$$;

create or replace function c_union_create(p_peer bigint, p_name text, p_now timestamptz)
returns jsonb language plpgsql set search_path = eltar as $$
declare v_id bigint;
begin
  if exists (select 1 from chat_union_chats where peer_id = p_peer) then raise exception 'IN_UNION'; end if;
  insert into chat_unions (name, owner_peer, created_at) values (p_name, p_peer, p_now) returning id into v_id;
  insert into chat_union_chats (peer_id, union_id, joined_at) values (p_peer, v_id, p_now);
  return c_union_info(p_peer);
exception when unique_violation then raise exception 'IN_UNION';
end $$;

-- Одноразовый код приглашения, выдаёт только главная беседа.
create or replace function c_union_code(p_peer bigint, p_code text, p_until timestamptz)
returns text language plpgsql set search_path = eltar as $$
begin
  update chat_unions set code = p_code, code_until = p_until where owner_peer = p_peer;
  if not found then raise exception 'UNION_OWNER'; end if;
  return p_code;
end $$;

create or replace function c_union_join(p_peer bigint, p_code text, p_max integer, p_now timestamptz)
returns jsonb language plpgsql set search_path = eltar as $$
declare u chat_unions;
begin
  if exists (select 1 from chat_union_chats where peer_id = p_peer) then raise exception 'IN_UNION'; end if;
  select * into u from chat_unions where code = p_code and code_until > p_now for update;
  if not found then raise exception 'UNION_CODE'; end if;
  if (select count(*) from chat_union_chats where union_id = u.id) >= p_max then raise exception 'UNION_FULL'; end if;
  insert into chat_union_chats (peer_id, union_id, joined_at) values (p_peer, u.id, p_now);
  update chat_unions set code = null, code_until = null where id = u.id;
  return c_union_info(p_peer);
exception when unique_violation then raise exception 'IN_UNION';
end $$;

-- Беседа выходит (или её исключает главная). Главная ушла - старшей становится следующая, последняя ушла - союза нет.
create or replace function c_union_leave(p_peer bigint)
returns jsonb language plpgsql set search_path = eltar as $$
declare v_id bigint; v_next bigint;
begin
  select union_id into v_id from chat_union_chats where peer_id = p_peer;
  if not found then raise exception 'NO_UNION'; end if;
  perform 1 from chat_unions where id = v_id for update;
  delete from chat_union_chats where peer_id = p_peer and union_id = v_id;
  delete from chat_union_copies where union_id = v_id and (peer_id = p_peer or src_peer = p_peer);
  select peer_id into v_next from chat_union_chats where union_id = v_id order by joined_at, peer_id limit 1;
  if v_next is null then
    delete from chat_unions where id = v_id;
  else
    update chat_unions set owner_peer = v_next, code = null, code_until = null where id = v_id and owner_peer = p_peer;
  end if;
  return jsonb_build_object('next', v_next);
end $$;

create or replace function c_union_set(p_peer bigint, p_key text, p_value text)
returns boolean language plpgsql set search_path = eltar as $$
begin
  if p_key = 'air' then update chat_union_chats set air = p_value = '1' where peer_id = p_peer;
  elsif p_key = 'link' then update chat_union_chats set link = nullif(p_value, '') where peer_id = p_peer;
  elsif p_key = 'name' then
    update chat_unions set name = p_value where owner_peer = p_peer;
    if not found then raise exception 'UNION_OWNER'; end if;
    return true;
  else raise exception 'BAD_KEY'; end if;
  if not found then raise exception 'NO_UNION'; end if;
  return true;
end $$;

create or replace function c_union_copy(
  p_union bigint, p_peer bigint, p_cmid bigint, p_src_peer bigint, p_src_cmid bigint, p_src_user bigint, p_now timestamptz
)
returns boolean language plpgsql set search_path = eltar as $$
begin
  delete from chat_union_copies where at < p_now - interval '7 days';
  insert into chat_union_copies (peer_id, cmid, union_id, src_peer, src_cmid, src_user, at)
    values (p_peer, p_cmid, p_union, p_src_peer, p_src_cmid, p_src_user, p_now) on conflict do nothing;
  return true;
end $$;

-- Откуда копия. Обе беседы должны до сих пор быть в этом союзе.
create or replace function c_union_source(p_peer bigint, p_cmid bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object('peer', k.src_peer, 'cmid', k.src_cmid, 'user', k.src_user, 'union', k.union_id)
  from chat_union_copies k
  join chat_union_chats a on a.peer_id = k.peer_id and a.union_id = k.union_id
  join chat_union_chats b on b.peer_id = k.src_peer and b.union_id = k.union_id
  where k.peer_id = p_peer and k.cmid = p_cmid;
$$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'eltar' and p.proname like 'c\_union\_%'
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
