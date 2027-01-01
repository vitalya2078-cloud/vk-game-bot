-- Платные функции бесед, часть 2 (2.01.2027): копилка беседы. Участники кладут свои 💎 в общую копилку,
-- модераторы тратят её на подъём беседы в «топе бесед» (потом и на Премиум беседы). Из копилки ничего не возвращается.
set search_path = eltar;
alter table chat_paid add column if not exists pot integer not null default 0;
alter table chat_paid drop constraint if exists chat_paid_pot_check;
alter table chat_paid add constraint chat_paid_pot_check check (pot >= 0);

-- Положить p_n 💎 героя в копилку беседы.
create or replace function c_pot_put(p_peer bigint, p_user bigint, p_n integer, p_now timestamptz)
returns jsonb language plpgsql set search_path = eltar as $$
declare p players; v_pot integer;
begin
  if p_n < 1 or p_n > 100000 then raise exception 'BAD_AMOUNT'; end if;
  perform 1 from chats where peer_id = p_peer for update;
  if not found then return '{"ok":false,"reason":"chat"}'::jsonb; end if;
  select * into p from players where id = p_user for update;
  if not found then return '{"ok":false,"reason":"hero"}'::jsonb; end if;
  if p.banned then raise exception 'BANNED'; end if;
  if p.gems < p_n then return jsonb_build_object('ok', false, 'reason', 'gems', 'have', p.gems); end if;
  update players set gems = gems - p_n, version = version + 1 where id = p_user;
  insert into chat_paid (peer_id, pot) values (p_peer, p_n)
    on conflict (peer_id) do update set pot = chat_paid.pot + p_n returning pot into v_pot;
  insert into chat_paid_log (peer_id, user_id, kind, gems, at) values (p_peer, p_user, 'pot', p_n, p_now);
  return jsonb_build_object('ok', true, 'pot', v_pot, 'left', p.gems - p_n);
end $$;

-- Копилка: сколько в ней и последние движения.
create or replace function c_pot_view(p_peer bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object(
    'pot', coalesce((select pot from chat_paid where peer_id = p_peer), 0),
    'log', coalesce((select jsonb_agg(to_jsonb(l) order by l.at desc) from (
      select user_id, kind, gems, at from chat_paid_log where peer_id = p_peer order by at desc limit 6) l), '[]'::jsonb));
$$;

-- Поднять беседу из копилки (права проверяет бот).
create or replace function c_up_pot(p_peer bigint, p_user bigint, p_days integer, p_price integer, p_slots integer, p_now timestamptz)
returns jsonb language plpgsql set search_path = eltar as $$
declare v_cost integer := p_days * p_price; v_pot integer; v_until timestamptz; v_busy integer; v_next timestamptz;
begin
  if p_days < 1 or p_days > 7 or p_price < 1 then raise exception 'BAD_AMOUNT'; end if;
  perform 1 from chats where peer_id = p_peer for update;
  if not found then return '{"ok":false,"reason":"chat"}'::jsonb; end if;
  if (select hidden from chats where peer_id = p_peer) then return '{"ok":false,"reason":"hidden"}'::jsonb; end if;
  select up_until, pot into v_until, v_pot from chat_paid where peer_id = p_peer for update;
  if coalesce(v_pot, 0) < v_cost then return jsonb_build_object('ok', false, 'reason', 'pot', 'have', coalesce(v_pot, 0), 'cost', v_cost); end if;
  if v_until is null or v_until <= p_now then
    select count(*), min(up_until) into v_busy, v_next from chat_paid where up_until > p_now and peer_id <> p_peer;
    if v_busy >= p_slots then return jsonb_build_object('ok', false, 'reason', 'slots', 'free_at', v_next); end if;
  end if;
  update chat_paid set pot = pot - v_cost, up_until = greatest(coalesce(up_until, p_now), p_now) + make_interval(days => p_days)
    where peer_id = p_peer returning up_until, pot into v_until, v_pot;
  insert into chat_paid_log (peer_id, user_id, kind, gems, at) values (p_peer, p_user, 'up_pot', v_cost, p_now);
  return jsonb_build_object('ok', true, 'until', v_until, 'cost', v_cost, 'left', v_pot);
end $$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'eltar' and p.proname in ('c_pot_put', 'c_pot_view', 'c_up_pot') loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon, authenticated', f.sig); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f.sig); end if;
  end loop;
end $$;
reset search_path;
select eltar.mirror();
