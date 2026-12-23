-- Герои-боты: номера 1 999 000 000 и выше. Живут в общей таблице героев, но в отчётах, рассылках и призах их нет.
set search_path = eltar;

create or replace function is_npc(p_id bigint) returns boolean language sql immutable parallel safe as $$ select p_id >= 1999000000 and p_id < 2000000000 $$;
create or replace view humans as select * from players where id < 1999000000 or id >= 2000000000;

create or replace function g_npc_count()
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object('n', (select count(*) from players where is_npc(id)),
    'cv', (select count(*) from caravans where status = 'open' and is_npc(owner)),
    'lots', (select count(*) from market where status = 'open' and is_npc(seller)));
$$;

-- Поселить бота; гильдию создаёт первый из её людей.
create or replace function g_npc_put(p_id bigint, p_num integer, p_name text, p_cls text, p_level integer, p_gold bigint, p_pvp integer, p_data jsonb, p_guild text)
returns jsonb language plpgsql set search_path = eltar as $$
declare g bigint; n integer;
begin
  insert into players (id, num, name, cls, level, gold, pvp, data) values (p_id, p_num, p_name, p_cls, p_level, p_gold, p_pvp, p_data) on conflict do nothing;
  if not found then return jsonb_build_object('ok', false); end if;
  if p_guild is not null then
    select id into g from guilds where lower(name) = lower(p_guild);
    if g is null then
      insert into guilds (name, leader, level) values (p_guild, p_id, 1 + (p_id % 3)::int) on conflict do nothing returning id into g;
    end if;
    select count(*) into n from players where guild_id = g;
    if n < 9 and exists (select 1 from guilds where id = g and is_npc(leader)) then update players set guild_id = g where id = p_id; end if;
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- Кто дольше всех не показывался.
create or replace function g_npc_next(p_limit integer)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(to_jsonb(q)), '[]'::jsonb) from (select * from players where is_npc(id) order by last_seen, id limit p_limit) q;
$$;

-- Залежавшиеся лоты ботов уходят с рынка.
create or replace function g_npc_lots(p_days integer)
returns jsonb language plpgsql set search_path = eltar as $$
declare n integer;
begin
  update market set status = 'cancel', closed_at = now() where status = 'open' and is_npc(seller) and created_at < now() - make_interval(days => p_days);
  get diagnostics n = row_count;
  return jsonb_build_object('n', n);
end $$;

-- Отчёты, рассылки, призы сезона, силы мировых и гильдейских боссов считаем только по людям.
do $$
declare f record; d text;
begin
  for f in select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'eltar' and p.proname in
    ('g_active_ids', 'g_active_players', 'g_broadcast_ids', 'g_notify_candidates', 'g_notify_page', 'g_daily_report', 'g_gold_report', 'g_retention', 'g_season_close', 'g_stats', 'g_gboss_hit', 'g_gboss_state', 'g_backup')
  loop
    d := pg_get_functiondef(f.oid);
    d := regexp_replace(d, '\m(from|join) players\M', '\1 humans', 'g');
    execute replace(d, 'group by p.id having', 'group by p.id, p.name, p.num, p.level, p.data having');
  end loop;
  -- золото ботов в учёт не идёт
  select pg_get_functiondef('eltar.gold_flow_track()'::regprocedure) into d;
  execute replace(d, E'begin\n  d := new.gold', E'begin\n  if is_npc(new.id) then return null; end if;\n  d := new.gold');
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'eltar' and (p.proname like 'g\_npc\_%' or p.proname = 'is_npc')
  loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke all on function %s from anon, authenticated', f.sig);
      revoke all on humans from anon, authenticated;
    end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f.sig); end if;
  end loop;
end $$;
revoke all on humans from public;

reset search_path;
