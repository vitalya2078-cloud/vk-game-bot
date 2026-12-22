-- Игра в браузере: разовые ключи входа и сессии. В базе только SHA-256: по копии базы войти нельзя.
set search_path = eltar;

create table if not exists web_keys (
  hash   text primary key,
  player bigint not null,
  until  timestamptz not null
);
create index if not exists web_keys_player on web_keys (player);
-- без ссылки на players: войти и создать героя может и новичок
create table if not exists web_sessions (
  hash       text primary key,
  player     bigint not null,
  created_at timestamptz not null default now(),
  last_at    timestamptz not null default now(),
  until      timestamptz not null
);
create index if not exists web_sessions_player on web_sessions (player, last_at desc);
alter table web_keys enable row level security;
alter table web_sessions enable row level security;

-- Новый ключ: прежние неиспользованные ссылки игрока гаснут.
create or replace function g_web_key(p_player bigint, p_hash text, p_minutes integer)
returns jsonb language plpgsql set search_path = eltar as $$
begin
  delete from web_keys where player = p_player;
  insert into web_keys (hash, player, until) values (p_hash, p_player, now() + make_interval(mins => p_minutes));
  return jsonb_build_object('ok', true);
end $$;

-- Ключ → сессия. Ключ удаляется той же командой, что и читается: из двух одновременных входов пройдёт один.
create or replace function g_web_login(p_key text, p_hash text, p_days integer, p_max integer)
returns jsonb language plpgsql set search_path = eltar as $$
declare k web_keys;
begin
  delete from web_keys where hash = p_key returning * into k;
  if not found or k.until <= now() then return null; end if;
  perform pg_advisory_xact_lock(hashtext('eltar_web'), hashtext(k.player::text));
  insert into web_sessions (hash, player, until) values (p_hash, k.player, now() + make_interval(days => p_days));
  delete from web_sessions where player = k.player and hash <> p_hash
    and (until <= now() or hash not in (select s.hash from web_sessions s where s.player = k.player and s.hash <> p_hash order by s.last_at desc limit p_max - 1));
  return jsonb_build_object('player', k.player);
end $$;

-- Чья сессия. Отметку о заходе пишем не чаще раза в час.
create or replace function g_web_auth(p_hash text)
returns jsonb language plpgsql set search_path = eltar as $$
declare s web_sessions;
begin
  select * into s from web_sessions where hash = p_hash and until > now();
  if not found then return null; end if;
  if s.last_at < now() - interval '1 hour' then update web_sessions set last_at = now() where hash = p_hash; end if;
  return jsonb_build_object('player', s.player, 'banned', coalesce((select p.banned from players p where p.id = s.player), false));
end $$;

create or replace function g_web_logout(p_hash text)
returns jsonb language sql set search_path = eltar as $$
  delete from web_sessions where hash = p_hash;
  select jsonb_build_object('ok', true);
$$;

-- Выйти везде: и сессии, и невскрытая ссылка.
create or replace function g_web_logout_all(p_player bigint)
returns jsonb language plpgsql set search_path = eltar as $$
declare n integer;
begin
  delete from web_keys where player = p_player;
  delete from web_sessions where player = p_player;
  get diagnostics n = row_count;
  return jsonb_build_object('n', n);
end $$;

-- Всё для state одним запросом: он идёт с каждым нажатием.
create or replace function g_web_state(p_player bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object(
    'p', g_player_get(p_player),
    'guild', (select g.name from players p join guilds g on g.id = p.guild_id where p.id = p_player),
    'wb', (select jsonb_build_object('active', b.ended_at is null and b.ends_at > now(),
             'my_hits', coalesce((select h.hits from world_boss_hits h where h.boss_id = b.id and h.player_id = p_player), 0))
           from (select * from world_boss order by id desc limit 1) b),
    'auto', (select jsonb_build_object('unit', case when limit_mode = 'count' then 'fights' else 'min' end,
               'left', greatest(0, case when limit_mode = 'count' then fight_limit - coalesce((stats->>'fights')::int, 0) else ceil(extract(epoch from ends_at - now()) / 60)::int end))
             from auto_battle_runs where player_id = p_player and status = 'active'),
    'pend', (select coalesce(jsonb_agg(h.boss_id), '[]'::jsonb) from world_boss_hits h where h.player_id = p_player and not h.claimed and h.reward is not null),
    'build', (select coalesce(jsonb_agg(y.build_id), '[]'::jsonb) from build_gifts y join builds x on x.id = y.build_id
              where y.player_id = p_player and not y.claimed and x.done_at is not null));
$$;

-- то же, что в 20270124, и просроченные входы с сайта
create or replace function g_cleanup()
returns jsonb language sql set search_path = eltar as $$
  delete from events where created_at < now() - interval '3 days' or (created_at < now() - interval '1 day' and event_id not like '%:%');
  update duels set status = 'expired' where status = 'open'
    and created_at < now() - case when peer_id < 2000000000 then interval '30 minutes' else interval '5 minutes' end;
  delete from duels where created_at < now() - interval '7 days';
  delete from errors where at < now() - interval '30 days';
  delete from market where status <> 'open' and closed_at < now() - interval '30 days';
  delete from web_keys where until <= now();
  delete from web_sessions where until <= now();
  select jsonb_build_object('ok', true);
$$;

do $$
declare f record; t text;
begin
  foreach t in array array['web_keys', 'web_sessions'] loop
    execute format('revoke all on table %I from public', t);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on table %I from anon, authenticated', t); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant all on table %I to service_role', t); end if;
  end loop;
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'eltar' and p.proname in ('g_web_key', 'g_web_login', 'g_web_auth', 'g_web_logout', 'g_web_logout_all', 'g_web_state', 'g_cleanup')
  loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon, authenticated', f.sig); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f.sig); end if;
  end loop;
end $$;

reset search_path;
