-- Игры беседы: здоровье врага в набеге по числу пришедших, итог набега по времени, список идущих игр.
-- Прежние c_raid_start и c_raid_hit остаются: с ними работает версия бота, которая стоит до выкладки.
set search_path = eltar;

-- grows - здоровье прибывает с каждым новым защитником (у набегов прежней версии нет)
alter table chat_raids add column if not exists grows boolean not null default false;
create index if not exists chat_raids_due_idx on chat_raids (ends_at) where status = 'active';

-- Зависшие с прошлого: старше суток закрываем без сообщений.
update chat_raids set status = 'gone', closed_at = ends_at where status = 'active' and ends_at < now() - interval '1 day';

-- Закрыть набеги, у которых вышло время. Каждый достаётся только одному вызову: итог и утешение выдаются один раз.
-- old - время вышло больше суток назад, писать об этом уже поздно.
create or replace function c_raid_close(p_now timestamptz, p_peer bigint default null)
returns jsonb language plpgsql set search_path = eltar as $$
declare r chat_raids; v jsonb := '[]'::jsonb;
begin
  for r in
    update chat_raids set status = 'gone', closed_at = ends_at where status = 'active' and id in (
      select id from chat_raids where status = 'active' and ends_at <= p_now and (p_peer is null or peer_id = p_peer)
      order by ends_at limit 20 for update skip locked) returning *
  loop
    v := v || jsonb_build_array(c_raid_json(r) || jsonb_build_object('old', r.ends_at < p_now - interval '1 day'));
  end loop;
  return v;
end $$;

-- Начать набег или вернуть идущий. {wait: секунд} - заставе нужен отдых. Просроченный сначала закрывают через c_raid_close.
create or replace function c_raid_open(
  p_peer bigint, p_mob integer, p_weak integer, p_hp integer, p_minutes integer, p_gap integer, p_now timestamptz
)
returns jsonb language plpgsql set search_path = eltar as $$
declare r chat_raids; v_last timestamptz;
begin
  insert into chats (peer_id) values (p_peer) on conflict do nothing;
  perform 1 from chats where peer_id = p_peer for update; -- двое нажали сразу - набег один
  select * into r from chat_raids where peer_id = p_peer and status = 'active';
  if found then return c_raid_json(r) || '{"started":false}'::jsonb; end if;
  select max(closed_at) into v_last from chat_raids where peer_id = p_peer;
  if v_last + make_interval(mins => p_gap) > p_now then
    return jsonb_build_object('wait', ceil(extract(epoch from v_last + make_interval(mins => p_gap) - p_now))::int);
  end if;
  insert into chat_raids (peer_id, mob, hp, max_hp, weak, shut, started_at, ends_at, grows)
    values (p_peer, p_mob, p_hp, p_hp, p_weak, jsonb_build_array((p_weak + 1 + p_mob % 2) % 3), p_now, p_now + make_interval(mins => p_minutes), true)
    returning * into r;
  return c_raid_json(r) || '{"started":true}'::jsonb;
end $$;

-- Удар. Новый защитник добавляет врагу здоровья: первый p_first, остальные p_more, не больше p_cap человек
-- и не в последние p_late секунд. {over} - набег окончен, {closed} - закрыл именно этот вызов.
create or replace function c_raid_strike(
  p_id bigint, p_peer bigint, p_user bigint, p_dmg integer, p_kind integer, p_cd integer, p_next_weak integer,
  p_first integer, p_more integer, p_cap integer, p_late integer, p_now timestamptz
)
returns jsonb language plpgsql set search_path = eltar as $$
declare r chat_raids; h chat_raid_hits; v_dmg integer; v_good boolean; v_chain integer; v_n integer; v_grew integer := 0;
begin
  select * into r from chat_raids where id = p_id and peer_id = p_peer for update;
  if not found then return '{"over":true}'::jsonb; end if;
  if r.status = 'active' and r.ends_at <= p_now then
    update chat_raids set status = 'gone', closed_at = ends_at where id = p_id returning * into r;
    return c_raid_json(r) || '{"over":true,"closed":true}'::jsonb;
  end if;
  if r.status <> 'active' then return c_raid_json(r) || '{"over":true}'::jsonb; end if;
  select * into h from chat_raid_hits where raid_id = p_id and user_id = p_user;
  if found then
    if h.last_at + make_interval(secs => p_cd) > p_now then
      return jsonb_build_object('wait', ceil(extract(epoch from h.last_at + make_interval(secs => p_cd) - p_now))::int);
    end if;
  elsif r.grows and r.ends_at > p_now + make_interval(secs => p_late) then
    select count(*) into v_n from chat_raid_hits where raid_id = p_id;
    v_grew := greatest(0, case when v_n = 0 then p_first when v_n < p_cap then p_more else 0 end);
  end if;
  v_good := p_kind = r.weak;
  v_chain := case when not v_good then 0 when r.last_u is distinct from p_user then r.chain + 1 else r.chain end;
  v_dmg := least(r.hp + v_grew, greatest(1, case when v_good then round(p_dmg * 1.5 * (1 + 0.1 * least(5, greatest(0, v_chain - 1))))::int else p_dmg end));
  insert into chat_raid_hits as t (raid_id, user_id, dmg, hits, last_at) values (p_id, p_user, v_dmg, 1, p_now)
    on conflict (raid_id, user_id) do update set dmg = t.dmg + excluded.dmg, hits = t.hits + 1, last_at = excluded.last_at;
  update chat_raids set hp = hp + v_grew - v_dmg, max_hp = max_hp + v_grew, chain = v_chain, last_u = p_user,
      weak = case when v_good then p_next_weak else weak end,
      shut = case when v_good then jsonb_build_array((p_next_weak + 1 + v_dmg % 2) % 3)
        when shut @> to_jsonb(p_kind) then shut else shut || to_jsonb(p_kind) end,
      status = case when hp + v_grew - v_dmg <= 0 then 'won' else status end,
      closed_at = case when hp + v_grew - v_dmg <= 0 then p_now else closed_at end
    where id = p_id returning * into r;
  return c_raid_json(r) || jsonb_build_object('dealt', v_dmg, 'good', v_good, 'grew', v_grew);
end $$;

-- Идущие игры беседы, новые первыми: чтобы «Эль, стоп» знал, что останавливать.
create or replace function c_tbl_list(p_peer bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(to_jsonb(t) order by t.id desc), '[]'::jsonb) from chat_tables t where peer_id = p_peer and status = 'active';
$$;

-- Просроченные игры одного вида: викторина закрывается каждую минуту, а не раз в десять.
create or replace function c_tbl_late(p_kind text, p_now timestamptz)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from (
    select * from chat_tables where status = 'active' and kind = p_kind and until <= p_now order by until limit 30) t;
$$;

-- Очки репутации за верный ответ.
create or replace function c_rep_give(p_peer bigint, p_user bigint, p_n integer)
returns void language sql set search_path = eltar as $$
  update chat_members set rep = rep + p_n where peer_id = p_peer and user_id = p_user;
$$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'eltar' and p.proname in ('c_raid_close', 'c_raid_open', 'c_raid_strike', 'c_tbl_list', 'c_tbl_late', 'c_rep_give')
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
