-- Набег: слабое место ищут вместе. shut - что врага не берёт, chain - верные удары подряд от разных людей.
set search_path = eltar;

alter table chat_raids add column if not exists chain integer not null default 0;
alter table chat_raids add column if not exists last_u bigint;
alter table chat_raids add column if not exists shut jsonb not null default '[]';

-- Здоровье врага растёт с числом тех, кто бил в прошлых набегах, а не всех, кто писал в беседе.
create or replace function c_raid_start(
  p_peer bigint, p_mob integer, p_weak integer, p_base integer, p_per integer, p_minutes integer, p_gap integer, p_now timestamptz
)
returns jsonb language plpgsql set search_path = eltar as $$
declare r chat_raids; v_last timestamptz; v_n integer; v_h numeric;
begin
  insert into chats (peer_id) values (p_peer) on conflict do nothing;
  perform 1 from chats where peer_id = p_peer for update; -- двое нажали сразу - набег один
  update chat_raids set status = 'gone', closed_at = ends_at where peer_id = p_peer and status = 'active' and ends_at <= p_now;
  select * into r from chat_raids where peer_id = p_peer and status = 'active';
  if found then return c_raid_json(r) || '{"started":false}'::jsonb; end if;
  select max(closed_at) into v_last from chat_raids where peer_id = p_peer;
  if v_last + make_interval(mins => p_gap) > p_now then
    return jsonb_build_object('wait', ceil(extract(epoch from v_last + make_interval(mins => p_gap) - p_now))::int);
  end if;
  select least(20, greatest(1, count(distinct user_id))) into v_n from chat_activity
    where peer_id = p_peer and day > (p_now at time zone 'Europe/Moscow')::date - 7;
  select avg(n) into v_h from (
    select (select count(*) from chat_raid_hits h where h.raid_id = x.id) n from chat_raids x
    where x.peer_id = p_peer and x.started_at > p_now - interval '14 days' order by x.id desc limit 3) q;
  -- первый набег - не больше чем на троих; дальше чуть больше обычного состава
  v_n := least(v_n, case when v_h is null then 3 else greatest(1, ceil(v_h)::int + 1) end);
  insert into chat_raids (peer_id, mob, hp, max_hp, weak, shut, started_at, ends_at)
    values (p_peer, p_mob, p_base + p_per * v_n, p_base + p_per * v_n, p_weak, jsonb_build_array((p_weak + 1 + p_mob % 2) % 3), p_now, p_now + make_interval(mins => p_minutes))
    returning * into r;
  return c_raid_json(r) || '{"started":true}'::jsonb;
end $$;

-- Верный удар: полтора урона и ещё +10% за каждое звено цепи (до +50%), слабое место меняется.
-- Промах рвёт цепь, но все видят, что ещё не берёт врага.
create or replace function c_raid_hit(
  p_id bigint, p_peer bigint, p_user bigint, p_dmg integer, p_kind integer, p_cd integer, p_next_weak integer, p_now timestamptz
)
returns jsonb language plpgsql set search_path = eltar as $$
declare r chat_raids; h chat_raid_hits; v_dmg integer; v_good boolean; v_chain integer;
begin
  select * into r from chat_raids where id = p_id and peer_id = p_peer for update;
  if not found then return '{"over":true}'::jsonb; end if;
  if r.status = 'active' and r.ends_at <= p_now then
    update chat_raids set status = 'gone', closed_at = ends_at where id = p_id returning * into r;
  end if;
  if r.status <> 'active' then return c_raid_json(r) || '{"over":true}'::jsonb; end if;
  select * into h from chat_raid_hits where raid_id = p_id and user_id = p_user;
  if found and h.last_at + make_interval(secs => p_cd) > p_now then
    return jsonb_build_object('wait', ceil(extract(epoch from h.last_at + make_interval(secs => p_cd) - p_now))::int);
  end if;
  v_good := p_kind = r.weak;
  v_chain := case when not v_good then 0 when r.last_u is distinct from p_user then r.chain + 1 else r.chain end;
  v_dmg := least(r.hp, greatest(1, case when v_good then round(p_dmg * 1.5 * (1 + 0.1 * least(5, greatest(0, v_chain - 1))))::int else p_dmg end));
  insert into chat_raid_hits as t (raid_id, user_id, dmg, hits, last_at) values (p_id, p_user, v_dmg, 1, p_now)
    on conflict (raid_id, user_id) do update set dmg = t.dmg + excluded.dmg, hits = t.hits + 1, last_at = excluded.last_at;
  update chat_raids set hp = hp - v_dmg, chain = v_chain, last_u = p_user,
      weak = case when v_good then p_next_weak else weak end,
      shut = case when v_good then jsonb_build_array((p_next_weak + 1 + v_dmg % 2) % 3)
        when shut @> to_jsonb(p_kind) then shut else shut || to_jsonb(p_kind) end,
      status = case when hp - v_dmg <= 0 then 'won' else status end,
      closed_at = case when hp - v_dmg <= 0 then p_now else closed_at end
    where id = p_id returning * into r;
  return c_raid_json(r) || jsonb_build_object('dealt', v_dmg, 'good', v_good);
end $$;

reset search_path;
