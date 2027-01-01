-- Платные функции бесед, часть 1 (1.01.2027, выбор владельца «Все три»): подъём беседы в «топе бесед» за кристаллы.
-- Беседа с ссылкой стоит в блоке «⭐ Рекомендуем» над рейтингом. Платит любой герой своими 💎, одновременно до p_slots бесед.
set search_path = eltar;
create table if not exists chat_paid (
  peer_id bigint primary key,
  up_until timestamptz
);
alter table chat_paid enable row level security;
create table if not exists chat_paid_log (
  id bigserial primary key,
  peer_id bigint not null,
  user_id bigint not null,
  kind text not null,
  gems integer not null,
  at timestamptz not null default now()
);
create index if not exists chat_paid_log_peer on chat_paid_log (peer_id, at desc);
alter table chat_paid_log enable row level security;

-- Поднять беседу на p_days суток: списать p_days * p_price 💎 у героя, продлить подъём. Свободных мест нет - отказ.
create or replace function c_up_buy(p_peer bigint, p_user bigint, p_days integer, p_price integer, p_slots integer, p_now timestamptz)
returns jsonb language plpgsql set search_path = eltar as $$
declare p players; v_cost integer := p_days * p_price; v_until timestamptz; v_busy integer; v_next timestamptz;
begin
  if p_days < 1 or p_days > 7 or p_price < 1 then raise exception 'BAD_AMOUNT'; end if;
  perform 1 from chats where peer_id = p_peer for update;
  if not found then return '{"ok":false,"reason":"chat"}'::jsonb; end if;
  if (select hidden from chats where peer_id = p_peer) then return '{"ok":false,"reason":"hidden"}'::jsonb; end if;
  select * into p from players where id = p_user for update;
  if not found then return '{"ok":false,"reason":"hero"}'::jsonb; end if;
  if p.banned then raise exception 'BANNED'; end if;
  select up_until into v_until from chat_paid where peer_id = p_peer for update;
  if v_until is null or v_until <= p_now then
    select count(*), min(up_until) into v_busy, v_next from chat_paid where up_until > p_now and peer_id <> p_peer;
    if v_busy >= p_slots then return jsonb_build_object('ok', false, 'reason', 'slots', 'free_at', v_next); end if;
  end if;
  if p.gems < v_cost then return jsonb_build_object('ok', false, 'reason', 'gems', 'have', p.gems, 'cost', v_cost); end if;
  update players set gems = gems - v_cost, version = version + 1 where id = p_user;
  insert into chat_paid (peer_id, up_until) values (p_peer, p_now + make_interval(days => p_days))
    on conflict (peer_id) do update set up_until = greatest(coalesce(chat_paid.up_until, p_now), p_now) + make_interval(days => p_days)
    returning up_until into v_until;
  insert into chat_paid_log (peer_id, user_id, kind, gems, at) values (p_peer, p_user, 'up', v_cost, p_now);
  return jsonb_build_object('ok', true, 'until', v_until, 'cost', v_cost, 'left', p.gems - v_cost);
end $$;

-- Поднятые сейчас беседы (не скрытые), по сроку подъёма.
create or replace function c_up_list(p_now timestamptz)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(jsonb_build_object('peer_id', c.peer_id, 'title', c.title, 'title_ts', c.title_ts, 'link', c.ext->>'pl', 'until', u.up_until)
    order by u.up_until, c.peer_id), '[]'::jsonb)
  from chat_paid u join chats c on c.peer_id = u.peer_id
  where u.up_until > p_now and not c.hidden;
$$;

create or replace function c_up_get(p_peer bigint)
returns timestamptz language sql stable set search_path = eltar as $$
  select up_until from chat_paid where peer_id = p_peer;
$$;

do $$
declare f record; t text;
begin
  foreach t in array array['chat_paid', 'chat_paid_log'] loop
    execute format('revoke all on table %I from public', t);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on table %I from anon, authenticated', t); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant all on table %I to service_role', t); end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'service_role') then execute 'grant usage on sequence chat_paid_log_id_seq to service_role'; end if;
  for f in select p.oid::regprocedure sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'eltar' and p.proname in ('c_up_buy', 'c_up_list', 'c_up_get') loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon, authenticated', f.sig); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f.sig); end if;
  end loop;
end $$;
reset search_path;
select eltar.mirror();
