-- Управление беседами: участники, репутация, муты, варны, баны, роли, браки, настройки беседы.
-- Файл можно применять повторно. Доступ — только service_role.
-- Всё в отдельной схеме eltar: не пересекается с другими таблицами проекта и не видна в публичном API.
create schema if not exists eltar;
revoke all on schema eltar from public;
set search_path = eltar;

create table if not exists chats (
  peer_id     bigint primary key,
  welcome     text,
  rules       text,
  antilink    boolean not null default false,
  warn_limit  integer not null default 3,
  admins      jsonb not null default '[]'::jsonb, -- кеш администраторов беседы из ВК
  admins_ts   timestamptz,
  bot_admin   boolean not null default false,
  created_at  timestamptz not null default now()
);

create table if not exists chat_members (
  peer_id      bigint not null,
  user_id      bigint not null,
  msgs         integer not null default 0,
  rep          integer not null default 0,
  warns        integer not null default 0,
  muted_until  timestamptz,
  banned       boolean not null default false,
  role         integer not null default 0, -- 0 участник, 1 модератор бота
  first_seen   timestamptz not null default now(),
  last_msg_at  timestamptz,
  primary key (peer_id, user_id)
);
create index if not exists chat_members_rep_idx on chat_members (peer_id, rep desc);
create index if not exists chat_members_msgs_idx on chat_members (peer_id, msgs desc);

create table if not exists rep_log (
  peer_id  bigint not null,
  giver    bigint not null,
  target   bigint not null,
  at       timestamptz not null default now(),
  primary key (peer_id, giver, target)
);

create table if not exists marriages (
  peer_id  bigint not null,
  a        bigint not null,
  b        bigint not null,
  since    timestamptz not null default now(),
  primary key (peer_id, a),
  unique (peer_id, b),
  check (a < b)
);

create table if not exists proposals (
  id          bigserial primary key,
  peer_id     bigint not null,
  from_id     bigint not null,
  to_id       bigint not null,
  status      text not null default 'open' check (status in ('open', 'accepted', 'declined', 'expired')),
  created_at  timestamptz not null default now()
);

alter table chats        enable row level security;
alter table chat_members enable row level security;
alter table rep_log      enable row level security;
alter table marriages    enable row level security;
alter table proposals    enable row level security;

create or replace function c_partner(p_peer bigint, p_user bigint)
returns bigint language sql stable set search_path = eltar as $$
  select case when a = p_user then b else a end from marriages
  where peer_id = p_peer and (a = p_user or b = p_user) limit 1;
$$;

-- Каждое сообщение в беседе: счётчик активности + состояние участника (мут, бан) + настройки беседы.
create or replace function c_on_message(p_peer bigint, p_user bigint)
returns jsonb language plpgsql set search_path = eltar as $$
declare m chat_members; c chats;
begin
  insert into chats (peer_id) values (p_peer) on conflict do nothing;
  insert into chat_members (peer_id, user_id, msgs, last_msg_at) values (p_peer, p_user, 1, now())
  on conflict (peer_id, user_id) do update set msgs = chat_members.msgs + 1, last_msg_at = now()
  returning * into m;
  select * into c from chats where peer_id = p_peer;
  return jsonb_build_object(
    'muted', m.muted_until is not null and m.muted_until > now(),
    'muted_until', m.muted_until, 'banned', m.banned, 'role', m.role,
    'antilink', c.antilink);
end $$;

create or replace function c_member(p_peer bigint, p_user bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object(
    'user_id', p_user,
    'msgs', coalesce(m.msgs, 0), 'rep', coalesce(m.rep, 0), 'warns', coalesce(m.warns, 0),
    'role', coalesce(m.role, 0), 'banned', coalesce(m.banned, false),
    'muted_until', case when m.muted_until > now() then m.muted_until end,
    'first_seen', m.first_seen,
    'partner', c_partner(p_peer, p_user),
    'since', (select since from marriages where peer_id = p_peer and (a = p_user or b = p_user)),
    'rank_msgs', (select count(*) + 1 from chat_members o where o.peer_id = p_peer and o.msgs > coalesce(m.msgs, 0)))
  from (select 1) one
  left join chat_members m on m.peer_id = p_peer and m.user_id = p_user;
$$;

create or replace function c_chat(p_peer bigint)
returns jsonb language plpgsql set search_path = eltar as $$
declare c chats;
begin
  insert into chats (peer_id) values (p_peer) on conflict do nothing;
  select * into c from chats where peer_id = p_peer;
  return to_jsonb(c) || jsonb_build_object('admins_fresh', c.admins_ts is not null and c.admins_ts > now() - interval '10 minutes');
end $$;

create or replace function c_chat_set(p_peer bigint, p_key text, p_value text)
returns jsonb language plpgsql set search_path = eltar as $$
begin
  insert into chats (peer_id) values (p_peer) on conflict do nothing;
  if p_key = 'welcome' then update chats set welcome = nullif(p_value, '') where peer_id = p_peer;
  elsif p_key = 'rules' then update chats set rules = nullif(p_value, '') where peer_id = p_peer;
  elsif p_key = 'antilink' then update chats set antilink = p_value = 'on' where peer_id = p_peer;
  elsif p_key = 'warn_limit' then update chats set warn_limit = greatest(1, least(10, p_value::int)) where peer_id = p_peer;
  else raise exception 'BAD_KEY';
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function c_set_admins(p_peer bigint, p_admins jsonb, p_bot_admin boolean)
returns jsonb language sql set search_path = eltar as $$
  insert into chats (peer_id, admins, admins_ts, bot_admin) values (p_peer, p_admins, now(), p_bot_admin)
  on conflict (peer_id) do update set admins = p_admins, admins_ts = now(), bot_admin = p_bot_admin;
  select jsonb_build_object('ok', true);
$$;

-- Репутация: не себе, один голос одному человеку раз в p_cooldown_min минут.
create or replace function c_rep(p_peer bigint, p_giver bigint, p_target bigint, p_delta integer, p_cooldown_min integer)
returns jsonb language plpgsql set search_path = eltar as $$
declare last timestamptz; r integer;
begin
  if p_giver = p_target then raise exception 'SELF'; end if;
  if p_delta not in (-1, 1) then raise exception 'BAD_AMOUNT'; end if;
  select at into last from rep_log where peer_id = p_peer and giver = p_giver and target = p_target for update;
  if last is not null and last > now() - make_interval(mins => p_cooldown_min) then
    raise exception 'COOLDOWN';
  end if;
  insert into rep_log (peer_id, giver, target, at) values (p_peer, p_giver, p_target, now())
  on conflict (peer_id, giver, target) do update set at = now();
  insert into chat_members (peer_id, user_id, rep) values (p_peer, p_target, p_delta)
  on conflict (peer_id, user_id) do update set rep = chat_members.rep + p_delta
  returning rep into r;
  return jsonb_build_object('rep', r);
end $$;

create or replace function c_top(p_peer bigint, p_by text, p_limit integer)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(jsonb_build_object('user_id', x.user_id, 'rep', x.rep, 'msgs', x.msgs)), '[]'::jsonb)
  from (
    select * from chat_members where peer_id = p_peer and not banned
      and (case when p_by = 'rep' then rep <> 0 else msgs > 0 end)
    order by case when p_by = 'rep' then rep else msgs end desc, user_id
    limit p_limit
  ) x;
$$;

create or replace function c_mute(p_peer bigint, p_user bigint, p_minutes integer)
returns jsonb language plpgsql set search_path = eltar as $$
declare u timestamptz;
begin
  u := case when p_minutes > 0 then now() + make_interval(mins => p_minutes) end;
  insert into chat_members (peer_id, user_id, muted_until) values (p_peer, p_user, u)
  on conflict (peer_id, user_id) do update set muted_until = u;
  return jsonb_build_object('until', u);
end $$;

-- Варн: при достижении лимита беседы — сигнал на исключение, счётчик обнуляется.
create or replace function c_warn(p_peer bigint, p_user bigint, p_delta integer)
returns jsonb language plpgsql set search_path = eltar as $$
declare w integer; lim integer;
begin
  insert into chats (peer_id) values (p_peer) on conflict do nothing;
  select warn_limit into lim from chats where peer_id = p_peer;
  insert into chat_members (peer_id, user_id, warns) values (p_peer, p_user, greatest(0, p_delta))
  on conflict (peer_id, user_id) do update set warns = greatest(0, chat_members.warns + p_delta)
  returning warns into w;
  if w >= lim then
    update chat_members set warns = 0 where peer_id = p_peer and user_id = p_user;
    return jsonb_build_object('warns', w, 'limit', lim, 'kick', true);
  end if;
  return jsonb_build_object('warns', w, 'limit', lim, 'kick', false);
end $$;

create or replace function c_ban(p_peer bigint, p_user bigint, p_banned boolean)
returns jsonb language sql set search_path = eltar as $$
  insert into chat_members (peer_id, user_id, banned) values (p_peer, p_user, p_banned)
  on conflict (peer_id, user_id) do update set banned = p_banned, warns = 0;
  select jsonb_build_object('ok', true);
$$;

create or replace function c_role(p_peer bigint, p_user bigint, p_role integer)
returns jsonb language sql set search_path = eltar as $$
  insert into chat_members (peer_id, user_id, role) values (p_peer, p_user, p_role)
  on conflict (peer_id, user_id) do update set role = p_role;
  select jsonb_build_object('ok', true);
$$;

create or replace function c_moders(p_peer bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(user_id), '[]'::jsonb) from chat_members where peer_id = p_peer and role >= 1;
$$;

-- ---------- браки ----------

create or replace function c_propose(p_peer bigint, p_from bigint, p_to bigint)
returns jsonb language plpgsql set search_path = eltar as $$
declare pr proposals;
begin
  if p_from = p_to then raise exception 'SELF'; end if;
  if c_partner(p_peer, p_from) is not null then raise exception 'MARRIED_SELF'; end if;
  if c_partner(p_peer, p_to) is not null then raise exception 'MARRIED_TARGET'; end if;
  update proposals set status = 'expired' where peer_id = p_peer and from_id = p_from and status = 'open';
  insert into proposals (peer_id, from_id, to_id) values (p_peer, p_from, p_to) returning * into pr;
  return to_jsonb(pr);
end $$;

create or replace function c_propose_answer(p_id bigint, p_user bigint, p_accept boolean)
returns jsonb language plpgsql set search_path = eltar as $$
declare pr proposals;
begin
  select * into pr from proposals where id = p_id for update;
  if not found then raise exception 'NO_PROPOSAL'; end if;
  if pr.to_id <> p_user then raise exception 'NOT_YOURS'; end if;
  if pr.status <> 'open' then raise exception 'CLOSED'; end if;
  if pr.created_at < now() - interval '10 minutes' then
    update proposals set status = 'expired' where id = pr.id;
    raise exception 'EXPIRED';
  end if;
  if not p_accept then
    update proposals set status = 'declined' where id = pr.id;
    return to_jsonb(pr) || jsonb_build_object('status', 'declined');
  end if;
  -- блокируем пары, чтобы два одновременных «да» не дали двух браков
  perform pg_advisory_xact_lock(pr.peer_id);
  if c_partner(pr.peer_id, pr.from_id) is not null then raise exception 'MARRIED_SELF'; end if;
  if c_partner(pr.peer_id, pr.to_id) is not null then raise exception 'MARRIED_TARGET'; end if;
  insert into marriages (peer_id, a, b) values (pr.peer_id, least(pr.from_id, pr.to_id), greatest(pr.from_id, pr.to_id));
  update proposals set status = 'accepted' where id = pr.id;
  return to_jsonb(pr) || jsonb_build_object('status', 'accepted');
end $$;

create or replace function c_divorce(p_peer bigint, p_user bigint)
returns jsonb language plpgsql set search_path = eltar as $$
declare partner bigint; days integer;
begin
  partner := c_partner(p_peer, p_user);
  if partner is null then raise exception 'NOT_MARRIED'; end if;
  select extract(day from now() - since)::int into days from marriages
  where peer_id = p_peer and a = least(p_user, partner) and b = greatest(p_user, partner);
  delete from marriages where peer_id = p_peer and a = least(p_user, partner) and b = greatest(p_user, partner);
  return jsonb_build_object('partner', partner, 'days', days);
end $$;

create or replace function c_marriages(p_peer bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(jsonb_build_object('a', a, 'b', b, 'since', since) order by since), '[]'::jsonb)
  from marriages where peer_id = p_peer;
$$;

-- Случайный активный участник за последние 30 дней (для «кто …»).
create or replace function c_random_member(p_peer bigint)
returns jsonb language sql volatile set search_path = eltar as $$
  select jsonb_build_object('user_id', user_id) from chat_members
  where peer_id = p_peer and not banned and last_msg_at > now() - interval '30 days'
  order by random() limit 1;
$$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p
           join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'eltar' and p.proname like 'c\_%'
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

reset search_path;
