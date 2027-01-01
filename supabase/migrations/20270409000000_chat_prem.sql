-- Платные функции бесед, часть 3 (2.01.2027): Премиум беседы на 30 дней за 150 💎 (свои или из копилки).
-- Даёт знак беседы в «топе бесед», каждый день золото в казну и продление из копилки, если в ней хватает.
set search_path = eltar;
alter table chat_paid add column if not exists prem_until timestamptz;
alter table chat_paid add column if not exists mark text;
alter table chat_paid add column if not exists gold_day date;

-- Купить или продлить Премиум: из копилки (p_pot) или своими 💎. Права на копилку проверяет бот.
create or replace function c_prem_buy(p_peer bigint, p_user bigint, p_price integer, p_days integer, p_pot boolean, p_now timestamptz)
returns jsonb language plpgsql set search_path = eltar as $$
declare p players; v_pot integer; v_until timestamptz; v_left integer;
begin
  if p_price < 1 or p_days < 1 then raise exception 'BAD_AMOUNT'; end if;
  perform 1 from chats where peer_id = p_peer for update;
  if not found then return '{"ok":false,"reason":"chat"}'::jsonb; end if;
  insert into chat_paid (peer_id) values (p_peer) on conflict do nothing;
  select pot into v_pot from chat_paid where peer_id = p_peer for update;
  if p_pot then
    if v_pot < p_price then return jsonb_build_object('ok', false, 'reason', 'pot', 'have', v_pot); end if;
    update chat_paid set pot = pot - p_price where peer_id = p_peer returning pot into v_left;
  else
    select * into p from players where id = p_user for update;
    if not found then return '{"ok":false,"reason":"hero"}'::jsonb; end if;
    if p.banned then raise exception 'BANNED'; end if;
    if p.gems < p_price then return jsonb_build_object('ok', false, 'reason', 'gems', 'have', p.gems); end if;
    update players set gems = gems - p_price, version = version + 1 where id = p_user;
    v_left := p.gems - p_price;
  end if;
  update chat_paid set prem_until = greatest(coalesce(prem_until, p_now), p_now) + make_interval(days => p_days)
    where peer_id = p_peer returning prem_until into v_until;
  insert into chat_paid_log (peer_id, user_id, kind, gems, at) values (p_peer, p_user, case when p_pot then 'prem_pot' else 'prem' end, p_price, p_now);
  return jsonb_build_object('ok', true, 'until', v_until, 'left', v_left);
end $$;

create or replace function c_prem_get(p_peer bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object('until', prem_until, 'mark', mark, 'pot', pot) from chat_paid where peer_id = p_peer;
$$;

create or replace function c_prem_mark(p_peer bigint, p_mark text)
returns void language sql set search_path = eltar as $$
  insert into chat_paid (peer_id, mark) values (p_peer, p_mark) on conflict (peer_id) do update set mark = excluded.mark;
$$;

-- Беседы с Премиумом сейчас и их знак.
create or replace function c_prem_list(p_now timestamptz)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(jsonb_build_object('peer_id', peer_id, 'mark', mark)), '[]'::jsonb) from chat_paid where prem_until > p_now;
$$;

-- Раз в день: продлить из копилки кончившийся Премиум, если в копилке хватает, и положить золото в казну беседам с Премиумом.
create or replace function c_prem_tick(p_price integer, p_days integer, p_gold bigint, p_day date, p_now timestamptz)
returns jsonb language plpgsql set search_path = eltar as $$
declare c record; renewed bigint[] := '{}'; paid integer := 0;
begin
  for c in select q.peer_id from chat_paid q join chats h on h.peer_id = q.peer_id
           where q.prem_until is not null and q.prem_until <= p_now and q.prem_until > p_now - interval '7 days' and q.pot >= p_price
             and coalesce(h.ext->>'gone', '') <> 'true'
           order by q.peer_id for update of q skip locked loop
    update chat_paid set pot = pot - p_price, prem_until = p_now + make_interval(days => p_days) where peer_id = c.peer_id;
    insert into chat_paid_log (peer_id, user_id, kind, gems, at) values (c.peer_id, 0, 'prem_auto', p_price, p_now);
    renewed := renewed || c.peer_id;
  end loop;
  for c in select q.peer_id from chat_paid q join chats h on h.peer_id = q.peer_id
           where q.prem_until > p_now and (q.gold_day is null or q.gold_day < p_day) and coalesce(h.ext->>'gone', '') <> 'true'
           order by q.peer_id for update of q skip locked loop
    update chat_paid set gold_day = p_day where peer_id = c.peer_id;
    perform c_bank_move(c.peer_id, 'gold', p_gold);
    insert into chat_bank_log (peer_id, user_id, kind, res, n, day, at) values (c.peer_id, 0, 'prem', 'gold', p_gold, p_day, p_now);
    paid := paid + 1;
  end loop;
  return jsonb_build_object('renewed', to_jsonb(renewed), 'paid', paid);
end $$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'eltar' and p.proname in ('c_prem_buy', 'c_prem_get', 'c_prem_mark', 'c_prem_list', 'c_prem_tick') loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon, authenticated', f.sig); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f.sig); end if;
  end loop;
end $$;
reset search_path;
select eltar.mirror();
