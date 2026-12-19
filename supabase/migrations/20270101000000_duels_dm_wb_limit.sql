-- Дуэли в личке (вызов по игровому ID, ответ 30 минут, отмена) и лимит атак по мировому боссу.
set search_path = eltar;

-- ---------- мировой босс: лимит атак одного героя за охоту ----------
create or replace function g_wb_state(p_player bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select to_jsonb(b) || jsonb_build_object(
    'active', b.ended_at is null and b.ends_at > now(),
    'fighters', (select count(*) from world_boss_hits h where h.boss_id = b.id),
    'top', (select coalesce(jsonb_agg(jsonb_build_object('id', t.player_id, 'name', p.name, 'dmg', t.dmg) order by t.dmg desc), '[]'::jsonb)
            from (select * from world_boss_hits h where h.boss_id = b.id order by dmg desc limit 5) t
            join players p on p.id = t.player_id),
    'my_dmg', coalesce((select dmg from world_boss_hits h where h.boss_id = b.id and h.player_id = p_player), 0),
    'my_hits', coalesce((select hits from world_boss_hits h where h.boss_id = b.id and h.player_id = p_player), 0),
    'my_rank', (select count(*) + 1 from world_boss_hits h where h.boss_id = b.id
                and h.dmg > coalesce((select dmg from world_boss_hits m where m.boss_id = b.id and m.player_id = p_player), 0)))
  from (select * from world_boss order by id desc limit 1) b;
$$;

drop function if exists g_wb_hit(bigint, bigint);
-- p_max > 0: не больше p_max атак одного героя по этому боссу
create or replace function g_wb_hit(p_player bigint, p_dmg bigint, p_max integer default 0)
returns jsonb language plpgsql set search_path = eltar as $$
declare b world_boss; dealt bigint; done integer;
begin
  select * into b from world_boss where ended_at is null and ends_at > now() for update;
  if not found then raise exception 'NO_BOSS'; end if;
  if p_max > 0 then
    select hits into done from world_boss_hits where boss_id = b.id and player_id = p_player;
    if coalesce(done, 0) >= p_max then raise exception 'WB_LIMIT'; end if;
  end if;
  dealt := least(b.hp, greatest(1, p_dmg));
  update world_boss set hp = hp - dealt,
    ended_at = case when hp - dealt <= 0 then now() end,
    killed = hp - dealt <= 0,
    killer = case when hp - dealt <= 0 then p_player end
  where id = b.id returning * into b;
  insert into world_boss_hits (boss_id, player_id, dmg, hits) values (b.id, p_player, dealt, 1)
  on conflict (boss_id, player_id) do update set dmg = world_boss_hits.dmg + dealt, hits = world_boss_hits.hits + 1;
  return jsonb_build_object('id', b.id, 'hp', b.hp, 'max_hp', b.max_hp, 'dealt', dealt, 'killed_now', b.killed);
end $$;

-- ---------- дуэли: в беседе вызов живёт 5 минут, в личке 30 ----------
create or replace function g_duel_answer(p_id bigint, p_user bigint, p_accept boolean)
returns jsonb language plpgsql set search_path = eltar as $$
declare d duels; ttl interval;
begin
  select * into d from duels where id = p_id for update;
  if not found then raise exception 'NO_DUEL'; end if;
  if d.target <> p_user then raise exception 'NOT_YOURS'; end if;
  if d.status <> 'open' then raise exception 'CLOSED'; end if;
  ttl := case when d.peer_id < 2000000000 then interval '30 minutes' else interval '5 minutes' end;
  if d.created_at < now() - ttl then
    update duels set status = 'expired' where id = d.id;
    raise exception 'EXPIRED';
  end if;
  update duels set status = case when p_accept then 'accepted' else 'declined' end where id = d.id
  returning * into d;
  return to_jsonb(d);
end $$;

-- Отменить свой открытый вызов.
create or replace function g_duel_cancel(p_id bigint, p_user bigint)
returns jsonb language plpgsql set search_path = eltar as $$
declare d duels;
begin
  select * into d from duels where id = p_id for update;
  if not found then raise exception 'NO_DUEL'; end if;
  if d.challenger <> p_user then raise exception 'NOT_YOURS'; end if;
  if d.status <> 'open' then raise exception 'CLOSED'; end if;
  update duels set status = 'expired' where id = d.id returning * into d;
  return to_jsonb(d);
end $$;

create or replace function g_cleanup()
returns jsonb language sql set search_path = eltar as $$
  delete from events where created_at < now() - interval '3 days';
  update duels set status = 'expired' where status = 'open'
    and created_at < now() - case when peer_id < 2000000000 then interval '30 minutes' else interval '5 minutes' end;
  delete from duels where created_at < now() - interval '7 days';
  delete from errors where at < now() - interval '30 days';
  delete from market where status <> 'open' and closed_at < now() - interval '30 days';
  select jsonb_build_object('ok', true);
$$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p
           join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'eltar' and p.proname in ('g_wb_state', 'g_wb_hit', 'g_duel_answer', 'g_duel_cancel', 'g_cleanup')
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
