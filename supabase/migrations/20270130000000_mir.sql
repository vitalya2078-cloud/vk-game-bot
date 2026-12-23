-- Мир: выбор недели, награды за головы, битва сообществ, вызов по ссылке, лабиринт дня, питомец и летопись беседы.
set search_path = eltar;

-- ---------- мелкие заметки по игроку (вызов до создания героя, команда из ссылки) ----------
create table if not exists notes (
  k     text not null,
  id    bigint not null,
  state jsonb not null,
  until timestamptz not null,
  primary key (k, id)
);
alter table notes enable row level security;

create or replace function g_note_get(p_k text, p_id bigint, p_now timestamptz)
returns jsonb language sql stable set search_path = eltar as $$
  select state from notes where k = p_k and id = p_id and until > p_now;
$$;
create or replace function g_note_set(p_k text, p_id bigint, p_state jsonb, p_until timestamptz)
returns jsonb language sql set search_path = eltar as $$
  insert into notes (k, id, state, until) values (p_k, p_id, p_state, p_until)
    on conflict (k, id) do update set state = excluded.state, until = excluded.until returning jsonb_build_object('ok', true);
$$;

-- ---------- выбор мира ----------
create table if not exists world_votes (
  week    integer not null,
  user_id bigint not null,
  opt     integer not null check (opt in (0, 1)),
  primary key (week, user_id)
);
alter table world_votes enable row level security;

-- Голос один и навсегда: ok = false, если уже голосовал.
create or replace function g_wv_cast(p_week integer, p_user bigint, p_opt integer)
returns jsonb language plpgsql set search_path = eltar as $$
begin
  insert into world_votes (week, user_id, opt) values (p_week, p_user, p_opt) on conflict do nothing;
  return jsonb_build_object('ok', found);
end $$;
create or replace function g_wv_view(p_week integer, p_user bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object('a', count(*) filter (where opt = 0), 'b', count(*) filter (where opt = 1), 'my', max(opt) filter (where user_id = p_user))
  from world_votes where week = p_week;
$$;

-- ---------- награды за головы ----------
create table if not exists bounties (
  target bigint primary key,
  gold   bigint not null default 0 check (gold >= 0),
  why    integer not null default 0,   -- 0 - игрок, 1 - купцы за грабежи, 2 - гильдия охотников за славу
  calm   timestamptz                   -- до какого времени охота на героя закрыта
);
create index if not exists bounties_open_idx on bounties (gold desc) where gold > 0;
alter table bounties enable row level security;

create or replace function g_bn_add(p_target bigint, p_gold bigint, p_why integer, p_now timestamptz)
returns jsonb language plpgsql set search_path = eltar as $$
declare b bounties;
begin
  if p_gold <= 0 then raise exception 'NO_GOLD'; end if;
  if not exists (select 1 from players where id = p_target and not banned) then raise exception 'NO_PLAYER'; end if;
  insert into bounties (target, gold, why) values (p_target, p_gold, p_why)
    on conflict (target) do update set gold = bounties.gold + excluded.gold, why = greatest(bounties.why * (bounties.gold > 0)::int, excluded.why)
      where bounties.calm is null or bounties.calm <= p_now
    returning * into b;
  if not found then raise exception 'BN_CALM'; end if;
  return to_jsonb(b);
end $$;

create or replace function g_bn_list(p_user bigint, p_lo integer, p_hi integer, p_limit integer)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(to_jsonb(q) order by q.gold desc, q.target), '[]'::jsonb) from (
    select b.target, b.gold, b.why, p.name, p.level, p.cls from bounties b join players p on p.id = b.target
    where b.gold > 0 and b.target <> p_user and p.level between p_lo and p_hi and not p.banned
    order by b.gold desc, b.target limit least(greatest(p_limit, 1), 10)) q;
$$;
create or replace function g_bn_get(p_target bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object('target', target, 'gold', gold, 'why', why) from bounties where target = p_target and gold > 0;
$$;

-- Голову взяли: награда целиком одному охотнику, цель сутки никто не трогает.
create or replace function g_bn_claim(p_user bigint, p_target bigint, p_fee numeric, p_now timestamptz, p_calm integer)
returns jsonb language plpgsql set search_path = eltar as $$
declare b bounties; v bigint;
begin
  select * into b from bounties where target = p_target for update;
  if not found or b.gold <= 0 then raise exception 'BN_GONE'; end if;
  v := b.gold - ceil(b.gold * p_fee)::bigint;
  update bounties set gold = 0, why = 0, calm = p_now + make_interval(hours => p_calm) where target = p_target;
  update players set gold = gold + v, version = version + 1 where id = p_user;
  return jsonb_build_object('gold', v);
end $$;

-- Кого гильдия охотников объявит сама: сильнейшие на арене, кто играл на днях и ещё без награды.
create or replace function g_bn_stars(p_from integer, p_limit integer, p_seen date, p_now timestamptz)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'level', q.level)), '[]'::jsonb) from (
    select p.id, p.level from players p left join bounties b on b.target = p.id
    where p.level >= p_from and not p.banned and coalesce(p.data->>'nl', '') <> 'true' and coalesce(b.gold, 0) = 0 and (b.calm is null or b.calm <= p_now)
      and coalesce((p.data->>'ls')::numeric, 0) >= extract(epoch from p_seen::timestamptz) * 1000
    order by coalesce((p.data->>'ar')::int, 1000) desc, p.level desc, p.id limit p_limit) q;
$$;

-- ---------- битва сообществ ----------
create table if not exists clubs (
  id   bigint primary key,      -- номер сообщества ВК
  name text not null,
  by   bigint not null,
  at   timestamptz not null default now()
);
create table if not exists club_pts (
  week    integer not null,
  user_id bigint not null,
  club    bigint not null,
  pts     integer not null default 0,
  n       integer not null default 0,
  primary key (week, user_id)
);
create index if not exists club_pts_club_idx on club_pts (week, club, pts desc);
alter table clubs enable row level security;
alter table club_pts enable row level security;

create or replace function g_cl_open(p_id bigint, p_name text, p_by bigint)
returns jsonb language sql set search_path = eltar as $$
  insert into clubs (id, name, by) values (p_id, p_name, p_by) on conflict (id) do update set name = excluded.name returning to_jsonb(clubs);
$$;
-- Встать в строй: до первого боя недели команду можно сменить.
create or replace function g_cl_join(p_week integer, p_user bigint, p_club bigint)
returns jsonb language plpgsql set search_path = eltar as $$
declare r club_pts;
begin
  if not exists (select 1 from clubs where id = p_club) then raise exception 'CL_NONE'; end if;
  insert into club_pts (week, user_id, club) values (p_week, p_user, p_club)
    on conflict (week, user_id) do update set club = excluded.club where club_pts.n = 0 or club_pts.club = excluded.club returning * into r;
  if not found then raise exception 'CL_LOCK'; end if;
  return to_jsonb(r);
end $$;

-- Счёт команды: сумма лучших p_best бойцов, чтобы число подписчиков не решало всё.
create or replace function g_cl_table(p_week integer, p_best integer, p_club bigint, p_limit integer)
returns jsonb language sql stable set search_path = eltar as $$
  with r as (select club, pts, n, row_number() over (partition by club order by pts desc, user_id) k from club_pts where week = p_week),
  s as (select club, sum(pts) filter (where k <= p_best) pts, count(*) filter (where n > 0) men, count(*) filter (where n >= 3) strong from r group by club),
  t as (select s.*, c.name, row_number() over (order by s.pts desc, s.men desc, s.club) rank from s join clubs c on c.id = s.club)
  select jsonb_build_object(
    'top', coalesce((select jsonb_agg(to_jsonb(q) order by q.rank) from (select * from t order by rank limit least(greatest(p_limit, 1), 20)) q), '[]'::jsonb),
    'my', (select to_jsonb(t) from t where club = p_club),
    'best', coalesce((select jsonb_agg(jsonb_build_object('name', p.name, 'pts', b.pts) order by b.pts desc) from
      (select user_id, pts from club_pts where week = p_week and club = p_club and pts > 0 order by pts desc, user_id limit 3) b join players p on p.id = b.user_id), '[]'::jsonb),
    'strong', (select count(*) from t where strong > 0),
    'total', (select count(*) from t));
$$;

-- Соперник из чужой команды, ближе всех по уровню среди случайных.
create or replace function g_cl_foe(p_week integer, p_club bigint, p_level integer)
returns jsonb language sql volatile set search_path = eltar as $$
  select jsonb_build_object('id', q.user_id, 'club', q.name) from (
    select s.user_id, c.name, p.level from (
      select user_id, club from club_pts where week >= p_week - 1 and week <= p_week and club <> p_club order by random() limit 30) s
    join players p on p.id = s.user_id and not p.banned join clubs c on c.id = s.club) q
  order by abs(q.level - p_level) limit 1;
$$;
create or replace function g_cl_hit(p_week integer, p_user bigint, p_pts integer)
returns jsonb language plpgsql set search_path = eltar as $$
declare r club_pts;
begin
  update club_pts set pts = pts + p_pts, n = n + 1 where week = p_week and user_id = p_user returning * into r;
  if not found then raise exception 'CL_NONE'; end if;
  return to_jsonb(r);
end $$;
create or replace function g_cl_mine(p_week integer, p_user bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select to_jsonb(r) || jsonb_build_object('name', c.name) from club_pts r join clubs c on c.id = r.club where r.week = p_week and r.user_id = p_user;
$$;

-- ---------- лабиринт дня ----------
create or replace function g_mz_top(p_day text, p_id bigint, p_limit integer)
returns jsonb language sql stable set search_path = eltar as $$
  with q as (
    select id, name, (data #>> '{mz,s}')::int s, data #>> '{mz,e}' e from players
    where data #>> '{mz,d}' = p_day and data #>> '{mz,e}' is not null and not banned),
  me as (select s from q where id = p_id)
  select jsonb_build_object(
    'top', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 's', x.s) order by x.s desc, x.id)
                     from (select * from q order by s desc, id limit least(greatest(p_limit, 1), 50)) x), '[]'::jsonb),
    'rank', case when exists (select 1 from me) then (select count(*) + 1 from q where s > (select s from me)) else 0 end,
    'total', (select count(*) from q));
$$;

-- ---------- питомец беседы ----------
create table if not exists chat_pets (
  peer_id bigint primary key,
  lvl     integer not null default 1,
  xp      integer not null default 0,
  state   jsonb not null,
  version integer not null default 1
);
create index if not exists chat_pets_lvl_idx on chat_pets (lvl);
alter table chat_pets enable row level security;

create or replace function c_pet_get(p_peer bigint, p_state jsonb)
returns jsonb language plpgsql set search_path = eltar as $$
declare r chat_pets;
begin
  insert into chat_pets (peer_id, state) values (p_peer, p_state) on conflict do nothing;
  select * into r from chat_pets where peer_id = p_peer;
  return to_jsonb(r);
end $$;
create or replace function c_pet_save(p_peer bigint, p_version integer, p_state jsonb, p_lvl integer, p_xp integer)
returns jsonb language plpgsql set search_path = eltar as $$
begin
  update chat_pets set state = p_state, lvl = p_lvl, xp = p_xp, version = version + 1 where peer_id = p_peer and version = p_version;
  return to_jsonb(found);
end $$;
-- Соперник: питомец другой беседы близкого уровня.
create or replace function c_pet_foe(p_peer bigint, p_lvl integer)
returns jsonb language sql volatile set search_path = eltar as $$
  select to_jsonb(q) from (select * from chat_pets where peer_id <> p_peer and xp > 0 and lvl between p_lvl - 3 and p_lvl + 3 order by random() limit 1) q;
$$;
create or replace function c_pet_top(p_peer bigint, p_limit integer)
returns jsonb language sql stable set search_path = eltar as $$
  with t as (select peer_id, lvl, xp, state->>'n' n, state->>'k' k, row_number() over (order by xp desc, peer_id) rank from chat_pets where xp > 0)
  select jsonb_build_object('top', coalesce((select jsonb_agg(to_jsonb(q) order by q.rank) from (select * from t order by rank limit p_limit) q), '[]'::jsonb),
    'rank', coalesce((select rank from t where peer_id = p_peer), 0), 'total', (select count(*) from t));
$$;

-- ---------- летопись беседы ----------
-- quiet - кто болтал неделю назад, а в эту пропал; loud - самый говорливый день; races - законченные забеги недели.
create or replace function c_week_saga(p_peer bigint, p_from date, p_to date)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object(
    'quiet', coalesce((select jsonb_agg(q.user_id) from (
      select a.user_id from chat_activity a where a.peer_id = p_peer and a.day >= p_from - 7 and a.day < p_from
        and not exists (select 1 from chat_activity b where b.peer_id = p_peer and b.user_id = a.user_id and b.day >= p_from and b.day < p_to)
      group by a.user_id order by sum(a.msgs) desc, a.user_id limit 2) q), '[]'::jsonb),
    'loud', (select jsonb_build_object('day', day, 'n', sum(msgs)) from chat_activity where peer_id = p_peer and day >= p_from and day < p_to group by day order by sum(msgs) desc, day limit 1),
    'races', coalesce((select jsonb_agg(t.state) from (select state from chat_tables where peer_id = p_peer and kind = 'race' and status = 'done'
      and (until at time zone 'Europe/Moscow')::date >= p_from and (until at time zone 'Europe/Moscow')::date < p_to order by id desc limit 30) t), '[]'::jsonb));
$$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'eltar' and (p.proname like 'g\_note\_%' or p.proname like 'g\_wv\_%' or p.proname like 'g\_bn\_%' or p.proname like 'g\_cl\_%' or p.proname like 'c\_pet\_%' or p.proname in ('g_mz_top', 'c_week_saga'))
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

-- новые таблицы - в ночную копию
do $$
declare d text;
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'eltar' and p.proname = 'g_backup';
  if d not like '%chat_pets%' then execute replace(d, '''auctions'',', '''auctions'', ''world_votes'', ''bounties'', ''clubs'', ''club_pts'', ''chat_pets'','); end if;
end $$;

reset search_path;
