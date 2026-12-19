-- История мировых боссов: список охот, подробности по бойцам и наградам, заметки о выданном при получении.
set search_path = eltar;

-- Список охот (новые сверху) и общее число.
create or replace function g_wb_history(p_limit integer, p_offset integer, p_player bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object(
    'total', (select count(*) from world_boss),
    'list', coalesce((select jsonb_agg(x order by (x->>'id')::bigint desc) from (
      select to_jsonb(b) || jsonb_build_object(
        'fighters', (select count(*) from world_boss_hits h where h.boss_id = b.id),
        'hits', (select coalesce(sum(h.hits), 0) from world_boss_hits h where h.boss_id = b.id),
        'killer_name', (select p.name from players p where p.id = b.killer),
        'killer_num', (select p.num from players p where p.id = b.killer),
        'my_rank', (select r from (select h.player_id, rank() over (order by h.dmg desc) r from world_boss_hits h where h.boss_id = b.id) t where t.player_id = p_player)
      ) as x
      from world_boss b order by b.id desc limit p_limit offset p_offset) s), '[]'::jsonb));
$$;

-- Подробности охоты: бойцы по урону (страница), место игрока.
create or replace function g_wb_detail(p_boss bigint, p_player bigint, p_limit integer, p_offset integer)
returns jsonb language sql stable set search_path = eltar as $$
  select to_jsonb(b) || jsonb_build_object(
    'fighters', (select count(*) from world_boss_hits h where h.boss_id = b.id),
    'hits', (select coalesce(sum(h.hits), 0) from world_boss_hits h where h.boss_id = b.id),
    'dmg', (select coalesce(sum(h.dmg), 0) from world_boss_hits h where h.boss_id = b.id),
    'killer_name', (select p.name from players p where p.id = b.killer),
    'killer_num', (select p.num from players p where p.id = b.killer),
    'rows', coalesce((select jsonb_agg(r order by (r->>'place')::int) from (
      select jsonb_build_object('id', t.player_id, 'place', t.place, 'dmg', t.dmg, 'hits', t.hits, 'reward', t.reward, 'claimed', t.claimed,
                                'name', p.name, 'num', p.num, 'cls', p.cls, 'level', p.level) r
      from (select h.*, row_number() over (order by h.dmg desc, h.player_id) place from world_boss_hits h where h.boss_id = b.id) t
      left join players p on p.id = t.player_id
      order by t.place limit p_limit offset p_offset) q), '[]'::jsonb),
    'me', (select jsonb_build_object('place', t.place, 'dmg', t.dmg, 'hits', t.hits, 'reward', t.reward, 'claimed', t.claimed)
           from (select h.*, row_number() over (order by h.dmg desc, h.player_id) place from world_boss_hits h where h.boss_id = b.id) t
           where t.player_id = p_player))
  from world_boss b where b.id = p_boss;
$$;

-- Заметка к награде (что выпало при получении): дописывается в reward.
create or replace function g_wb_note(p_boss bigint, p_player bigint, p_note jsonb)
returns jsonb language sql set search_path = eltar as $$
  update world_boss_hits set reward = coalesce(reward, '{}'::jsonb) || p_note where boss_id = p_boss and player_id = p_player;
  select jsonb_build_object('ok', true);
$$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p
           join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'eltar' and p.proname in ('g_wb_history', 'g_wb_detail', 'g_wb_note')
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
