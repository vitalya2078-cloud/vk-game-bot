-- Создатель бота прокачан без честной игры: его нет ни в одном топе, рейтинге, итогах и среди соперников, место никому не занимает.
-- Кто скрыт, записано в ghosts. Функции ниже прежние, добавлено только условие ghost().
set search_path = eltar;

create table if not exists ghosts (id bigint primary key);
alter table ghosts enable row level security;
create or replace function ghost(p_id bigint) returns boolean language sql stable parallel safe
as $$ select exists (select 1 from eltar.ghosts g where g.id = p_id) $$;

create or replace function g_top(p_by text, p_limit integer)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'eltar'
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', x.id, 'num', x.num, 'name', x.name, 'cls', x.cls, 'level', x.level,
           'gold', x.gold, 'pvp', x.pvp, 'arena', x.arena, 'sp', x.sp, 'title', x.data->>'title',
           'trb', coalesce((x.data->>'trB')::int, 0))), '[]'::jsonb)
  from (
    select * from players where not banned and not ghost(id)
      and (p_by <> 'season' or (sid = g_season_now() and sp > 0))
      and (p_by <> 'arena' or data ? 'ar')
      and (p_by <> 'trial' or coalesce((data->>'trB')::int, 0) > 0)
    order by case when p_by = 'gold' then gold
                  when p_by = 'pvp' then pvp
                  when p_by = 'arena' then arena
                  when p_by = 'season' then sp
                  when p_by = 'trial' then coalesce((data->>'trB')::int, 0)::bigint * 1000000000 + level
                  else level::bigint * 1000000000 + xp end desc, id
    limit p_limit
  ) x;
$function$;

create or replace function g_rank(p_id bigint)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'eltar'
AS $function$
  select jsonb_build_object('rank', case when ghost(p_id) then 0 else 1 end * (1 + (
    select count(*) from players o, players me
    where me.id = p_id and not o.banned and not ghost(o.id)
      and (o.level > me.level or (o.level = me.level and o.xp > me.xp)))));
$function$;

create or replace function g_week_top(p_week integer, p_limit integer)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'eltar'
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object('name', x.name, 'level', x.level, 'n', x.n) order by x.n desc, x.level desc, x.id), '[]'::jsonb)
  from (
    select id, name, level, coalesce((data->>'kills')::bigint, 0) - coalesce((data->'wk'->'c'->>'kills')::bigint, 0) as n
    from humans
    where not banned and not ghost(id) and (data->'wk'->>'i')::int = p_week
      and coalesce((data->>'kills')::bigint, 0) > coalesce((data->'wk'->'c'->>'kills')::bigint, 0)
    order by n desc, level desc, id limit least(greatest(p_limit, 1), 10)
  ) x;
$function$;

create or replace function g_war_top(p_epoch integer, p_side integer, p_limit integer)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'eltar'
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object('name', name, 'p', p) order by p desc), '[]'::jsonb) from (
    select name, (data->'fc'->>'p')::bigint as p from humans
    where not banned and not ghost(id) and (data->'fc'->>'k')::int = p_side and (data->'fc'->>'e')::int = p_epoch and (data->'fc'->>'p')::bigint > 0
    order by 2 desc limit p_limit) q;
$function$;

create or replace function g_season_close(p_sid integer, p_gems jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'eltar'
AS $function$
declare r record; n integer := 0; out jsonb := '[]'::jsonb; code text; g integer;
begin
  insert into seasons_closed (sid) values (p_sid) on conflict do nothing;
  if not found then return null; end if;
  for r in select id, sp from humans where not banned and not ghost(id) and sid = p_sid and sp > 0 order by sp desc, id limit jsonb_array_length(p_gems) loop
    n := n + 1;
    code := case when n = 1 then 'c' when n <= 3 then 'p' else 't' end || ':' || p_sid;
    g := (p_gems->>(n - 1))::int;
    update players set gems = gems + g,
      data = jsonb_set(data, '{st}', coalesce(data->'st', '[]'::jsonb) || to_jsonb(code)),
      version = version + 1
    where id = r.id;
    out := out || jsonb_build_object('id', r.id, 'rank', n, 'gems', g, 'sp', r.sp);
  end loop;
  return out;
end $function$;

create or replace function g_arena_pick(p_id bigint, p_rating integer, p_min_level integer, p_limit integer)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'eltar'
AS $function$
  select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from (
    select * from players
    where id <> p_id and not banned and not ghost(id) and level >= p_min_level and last_seen > now() - interval '30 days'
    order by abs(arena - p_rating), random()
    limit p_limit
  ) x;
$function$;

create or replace function g_war_foes(p_id bigint, p_level integer, p_side integer, p_limit integer)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'eltar'
AS $function$
  select coalesce(jsonb_agg(to_jsonb(q)), '[]'::jsonb) from (
    select * from players where id <> p_id and not banned and not ghost(id) and level >= 5
      and (case when is_npc(id) then id % 3 = p_side else (data->'fc'->>'k')::int = p_side end)
    order by abs(level - p_level), last_seen desc limit p_limit) q;
$function$;

create or replace function g_mz_top(p_day text, p_id bigint, p_limit integer)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'eltar'
AS $function$
  with q as (
    select id, name, (data #>> '{mz,s}')::int s, data #>> '{mz,e}' e from players
    where data #>> '{mz,d}' = p_day and data #>> '{mz,e}' is not null and not banned and not ghost(id)),
  me as (select s from q where id = p_id)
  select jsonb_build_object(
    'top', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 's', x.s) order by x.s desc, x.id)
                     from (select * from q order by s desc, id limit least(greatest(p_limit, 1), 50)) x), '[]'::jsonb),
    'rank', case when exists (select 1 from me) then (select count(*) + 1 from q where s > (select s from me)) else 0 end,
    'total', (select count(*) from q));
$function$;

create or replace function g_race_top(p_day text, p_id bigint, p_limit integer)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'eltar'
AS $function$
  with q as (
    select id, name, (data #>> '{hr,rc,best}')::int t, data #>> '{hr,b}' b
    from players where data #>> '{hr,rc,d}' = p_day and data #>> '{hr,rc,best}' is not null and not banned and not ghost(id)),
  me as (select t from q where id = p_id)
  select jsonb_build_object(
    'top', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 't', x.t, 'b', x.b) order by x.t, x.id)
                     from (select * from q order by t, id limit least(greatest(p_limit, 1), 50)) x), '[]'::jsonb),
    'rank', case when exists (select 1 from me) then (select count(*) + 1 from q where t < (select t from me)) else 0 end,
    'total', (select count(*) from q));
$function$;

create or replace function g_race_league(p_day text, p_id bigint, p_l integer, p_limit integer)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'eltar'
AS $function$
  with q as (
    select id, name, (data #>> '{hr,rc,best}')::int t, data #>> '{hr,b}' b
    from players where data #>> '{hr,rc,d}' = p_day and data #>> '{hr,rc,best}' is not null and not banned and not ghost(id)
      and coalesce((data #>> '{lg,l}')::int, 0) = p_l),
  me as (select t from q where id = p_id)
  select jsonb_build_object(
    'top', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 't', x.t, 'b', x.b) order by x.t, x.id)
                     from (select * from q order by t, id limit least(greatest(p_limit, 1), 50)) x), '[]'::jsonb),
    'rank', case when exists (select 1 from me) then (select count(*) + 1 from q where t < (select t from me)) else 0 end,
    'total', (select count(*) from q));
$function$;

create or replace function g_wb_detail(p_boss bigint, p_player bigint, p_limit integer, p_offset integer)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'eltar'
AS $function$
  select to_jsonb(b) || jsonb_build_object(
    'fighters', (select count(*) from world_boss_hits h where h.boss_id = b.id and not ghost(h.player_id)),
    'hits', (select coalesce(sum(h.hits), 0) from world_boss_hits h where h.boss_id = b.id and not ghost(h.player_id)),
    'dmg', (select coalesce(sum(h.dmg), 0) from world_boss_hits h where h.boss_id = b.id and not ghost(h.player_id)),
    'killer_name', (select p.name from players p where p.id = b.killer and not ghost(p.id)),
    'killer_num', (select p.num from players p where p.id = b.killer and not ghost(p.id)),
    'rows', coalesce((select jsonb_agg(r order by (r->>'place')::int) from (
      select jsonb_build_object('id', t.player_id, 'place', t.place, 'dmg', t.dmg, 'hits', t.hits, 'reward', t.reward, 'claimed', t.claimed,
                                'name', p.name, 'num', p.num, 'cls', p.cls, 'level', p.level) r
      from (select h.*, row_number() over (order by h.dmg desc, h.player_id) place from world_boss_hits h where h.boss_id = b.id and not ghost(h.player_id)) t
      left join players p on p.id = t.player_id
      order by t.place limit p_limit offset p_offset) q), '[]'::jsonb),
    'me', (select jsonb_build_object('place', t.place, 'dmg', t.dmg, 'hits', t.hits, 'reward', t.reward, 'claimed', t.claimed)
           from (select h.*, row_number() over (order by h.dmg desc, h.player_id) place from world_boss_hits h where h.boss_id = b.id and not ghost(h.player_id)) t
           where t.player_id = p_player))
  from world_boss b where b.id = p_boss;
$function$;

create or replace function g_wb_history(p_limit integer, p_offset integer, p_player bigint)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'eltar'
AS $function$
  select jsonb_build_object(
    'total', (select count(*) from world_boss),
    'list', coalesce((select jsonb_agg(x order by (x->>'id')::bigint desc) from (
      select to_jsonb(b) || jsonb_build_object(
        'fighters', (select count(*) from world_boss_hits h where h.boss_id = b.id and not ghost(h.player_id)),
        'hits', (select coalesce(sum(h.hits), 0) from world_boss_hits h where h.boss_id = b.id and not ghost(h.player_id)),
        'killer_name', (select p.name from players p where p.id = b.killer and not ghost(p.id)),
        'killer_num', (select p.num from players p where p.id = b.killer and not ghost(p.id)),
        'my_rank', (select r from (select h.player_id, rank() over (order by h.dmg desc) r from world_boss_hits h where h.boss_id = b.id and not ghost(h.player_id)) t where t.player_id = p_player)
      ) as x
      from world_boss b order by b.id desc limit p_limit offset p_offset) s), '[]'::jsonb));
$function$;

create or replace function g_wb_state(p_player bigint)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'eltar'
AS $function$
  select to_jsonb(b) || jsonb_build_object(
    'active', b.ended_at is null and b.ends_at > now(),
    'fighters', (select count(*) from world_boss_hits h where h.boss_id = b.id and not ghost(h.player_id)),
    'top', (select coalesce(jsonb_agg(jsonb_build_object('id', t.player_id, 'name', p.name, 'dmg', t.dmg) order by t.dmg desc), '[]'::jsonb)
            from (select * from world_boss_hits h where h.boss_id = b.id and not ghost(h.player_id) order by dmg desc limit 5) t
            join players p on p.id = t.player_id),
    'my_dmg', coalesce((select dmg from world_boss_hits h where h.boss_id = b.id and h.player_id = p_player), 0),
    'my_hits', coalesce((select hits from world_boss_hits h where h.boss_id = b.id and h.player_id = p_player), 0),
    'my_rank', (select count(*) + 1 from world_boss_hits h where h.boss_id = b.id and not ghost(h.player_id)
                and h.dmg > coalesce((select dmg from world_boss_hits m where m.boss_id = b.id and m.player_id = p_player), 0)))
  from (select * from world_boss order by id desc limit 1) b;
$function$;

create or replace function g_wb_unrewarded()
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'eltar'
AS $function$
  select coalesce(jsonb_agg(to_jsonb(b) || jsonb_build_object(
    'hitters', (select coalesce(jsonb_agg(jsonb_build_object('id', h.player_id, 'dmg', h.dmg, 'level', p.level) order by h.dmg desc), '[]'::jsonb)
                from world_boss_hits h join players p on p.id = h.player_id where h.boss_id = b.id and not ghost(h.player_id)))), '[]'::jsonb)
  from world_boss b where b.ended_at is not null and not b.rewarded;
$function$;

create or replace function g_stats()
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'eltar'
AS $function$
  select jsonb_build_object(
    'players', (select count(*) from humans),
    'active_day', (select count(*) from humans where last_seen > now() - interval '1 day'),
    'active_week', (select count(*) from humans where last_seen > now() - interval '7 days'),
    'active_month', (select count(*) from humans where last_seen > now() - interval '30 days'),
    'new_day', (select count(*) from humans where created_at > now() - interval '1 day'),
    'new_week', (select count(*) from humans where created_at > now() - interval '7 days'),
    -- удержание: из пришедших 2-9 дней назад сколько заходили спустя сутки и больше
    'ret_base', (select count(*) from humans where created_at between now() - interval '9 days' and now() - interval '2 days'),
    'ret_d1', (select count(*) from humans where created_at between now() - interval '9 days' and now() - interval '2 days'
                and last_seen > created_at + interval '20 hours'),
    'guilds', (select count(*) from guilds),
    'gold_total', (select coalesce(sum(gold), 0) from humans where not ghost(id)),
    'max_level', (select coalesce(max(level), 0) from humans where not ghost(id)),
    'lots', (select count(*) from market where status = 'open'),
    'errors_day', (select count(*) from errors where at > now() - interval '1 day'),
    'referrals', (select count(*) from referrals));
$function$;

create or replace function g_daily_report()
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'eltar'
AS $function$
  select jsonb_build_object(
    'players', (select count(*) from humans),
    'new_day', (select count(*) from humans where created_at > now() - interval '1 day'),
    'active_day', (select count(*) from humans where last_seen > now() - interval '1 day'),
    'active_week', (select count(*) from humans where last_seen > now() - interval '7 days'),
    'donors', (select count(*) from donors where active and until > now()),
    'pays_day', (select count(*) from donut_log where kind in ('create', 'prolonged') and at > now() - interval '1 day'),
    'rub_day', (select coalesce(sum(amount), 0) from donut_log where kind in ('create', 'prolonged') and at > now() - interval '1 day'),
    'cancel_day', (select count(*) from donut_log where kind = 'cancelled' and at > now() - interval '1 day'),
    'refs_day', (select count(*) from referrals where created_at > now() - interval '1 day'),
    'treasury', (select coalesce(gold, 0) from treasury where id = 1),
    'errors_day', (select count(*) from errors where at > now() - interval '1 day'),
    'top', (select jsonb_build_object('name', name, 'level', level, 'num', num) from humans where not banned and not ghost(id) order by level desc, xp desc limit 1),
    'newbies', (select coalesce(jsonb_agg(jsonb_build_object('name', name, 'num', num, 'level', level) order by created_at desc), '[]'::jsonb)
                from (select * from humans where created_at > now() - interval '1 day' order by created_at desc limit 5) x)
  );
$function$;

create or replace function g_guild_top(p_limit integer)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'eltar'
AS $function$
  select coalesce(jsonb_agg(x order by (x->>'level')::int desc, (x->>'power')::int desc), '[]'::jsonb)
  from (
    select jsonb_build_object('id', g.id, 'name', g.name, 'level', g.level,
             'members', count(p.id), 'power', coalesce(sum(p.level) filter (where not ghost(p.id)), 0)) x
    from guilds g left join players p on p.guild_id = g.id
    group by g.id
    order by g.level desc, coalesce(sum(p.level) filter (where not ghost(p.id)), 0) desc
    limit p_limit
  ) s;
$function$;

create or replace function g_bz_top(p_peer bigint, p_limit integer)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'eltar'
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object('u', q.user_id, 'w', q.worth) order by q.worth desc, q.user_id), '[]'::jsonb) from (
    select p.user_id, p.worth from purse p where p.worth > 0 and not ghost(p.user_id)
      and (p_peer = 0 or exists (select 1 from chat_members m where m.peer_id = p_peer and m.user_id = p.user_id and not m.banned))
    order by p.worth desc, p.user_id limit p_limit) q;
$function$;

create or replace function g_cl_table(p_week integer, p_best integer, p_club bigint, p_limit integer)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'eltar'
AS $function$
  with r as (select club, pts, n, row_number() over (partition by club order by pts desc, user_id) k from club_pts where week = p_week and not ghost(user_id)),
  s as (select club, sum(pts) filter (where k <= p_best) pts, count(*) filter (where n > 0) men, count(*) filter (where n >= 3) strong from r group by club),
  t as (select s.*, c.name, row_number() over (order by s.pts desc, s.men desc, s.club) rank from s join clubs c on c.id = s.club)
  select jsonb_build_object(
    'top', coalesce((select jsonb_agg(to_jsonb(q) order by q.rank) from (select * from t order by rank limit least(greatest(p_limit, 1), 20)) q), '[]'::jsonb),
    'my', (select to_jsonb(t) from t where club = p_club),
    'best', coalesce((select jsonb_agg(jsonb_build_object('name', p.name, 'pts', b.pts) order by b.pts desc) from
      (select user_id, pts from club_pts where week = p_week and club = p_club and pts > 0 and not ghost(user_id) order by pts desc, user_id limit 3) b join players p on p.id = b.user_id), '[]'::jsonb),
    'strong', (select count(*) from t where strong > 0),
    'total', (select count(*) from t));
$function$;

create or replace function build_people(p_build integer, p_limit integer)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'eltar'
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object('id', x.player_id, 'num', x.num, 'name', x.name, 'share', x.share) order by x.share desc, x.player_id), '[]'::jsonb)
  from (select g.player_id, p.num, p.name, build_share(b, g) as share
        from build_gifts g join builds b on b.id = g.build_id join players p on p.id = g.player_id
        where g.build_id = p_build and not ghost(g.player_id) order by 4 desc, 1 limit p_limit) x
$function$;

create or replace function c_top(p_peer bigint, p_by text, p_limit integer)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'eltar'
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object('user_id', x.user_id, 'rep', x.rep, 'msgs', x.msgs)), '[]'::jsonb)
  from (
    select * from chat_members where peer_id = p_peer and not banned and not ghost(user_id)
      and (case when p_by = 'rep' then rep <> 0 else msgs > 0 end)
    order by case when p_by = 'rep' then rep else msgs end desc, user_id
    limit p_limit
  ) x;
$function$;

create or replace function c_top_period(p_peer bigint, p_days integer, p_limit integer)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'eltar'
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object('user_id', x.user_id, 'msgs', x.msgs) order by x.msgs desc), '[]'::jsonb)
  from (
    select user_id, sum(msgs)::int msgs from chat_activity
    where peer_id = p_peer and day > ((now() at time zone 'UTC') + interval '3 hours')::date - p_days and not ghost(user_id)
    group by user_id order by sum(msgs) desc, user_id limit p_limit
  ) x;
$function$;

create or replace function c_char_top(p_peer bigint, p_days integer, p_limit integer)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'eltar'
AS $function$
  select coalesce(jsonb_agg(to_jsonb(x) order by x.n desc), '[]'::jsonb) from (
    select user_id u, sum(chars)::bigint n, sum(msgs)::int m from chat_activity
    where peer_id = p_peer and day > ((now() at time zone 'UTC') + interval '3 hours')::date - p_days and not ghost(user_id)
    group by user_id having sum(chars) > 0 order by 2 desc limit p_limit) x;
$function$;

create or replace function c_kind_top(p_peer bigint, p_kind text, p_from date, p_to date, p_limit integer)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'eltar'
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object('id', user_id, 'n', n) order by n desc, user_id), '[]'::jsonb) from (
    select a.user_id, sum(case p_kind when 'voice' then a.voice when 'stick' then a.stick when 'circ' then a.circ when 'swear' then a.swear when 'msgs' then a.msgs else 0 end)::int n
    from chat_activity a where a.peer_id = p_peer and a.day between p_from and p_to and not ghost(a.user_id)
    group by a.user_id having sum(case p_kind when 'voice' then a.voice when 'stick' then a.stick when 'circ' then a.circ when 'swear' then a.swear when 'msgs' then a.msgs else 0 end) > 0
    order by n desc, a.user_id limit p_limit) t;
$function$;

create or replace function c_spark_top(p_peer bigint, p_limit integer)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'eltar'
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object('u', user_id, 'xp', xp) order by xp desc), '[]'::jsonb)
  from (select user_id, xp from chat_sparks where peer_id = p_peer and xp > 0 and not ghost(user_id) order by xp desc limit p_limit) t;
$function$;

create or replace function c_mara_top(p_peer bigint, p_from date)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'eltar'
AS $function$
  with c as (select peer_id, sum(pts) as p from chat_mara where day >= p_from group by peer_id),
    r as (select peer_id, rank() over (order by p desc) as k from c)
  select jsonb_build_object(
    'top', (select coalesce(jsonb_agg(jsonb_build_object('id', user_id, 'pts', pts, 'n', n) order by pts desc, user_id), '[]'::jsonb) from
      (select user_id, sum(pts) as pts, sum(n) as n from chat_mara where peer_id = p_peer and day >= p_from and not ghost(user_id) group by user_id order by 2 desc, 1 limit 10) t),
    'place', coalesce((select k from r where peer_id = p_peer), 0), 'of', (select count(*) from r));
$function$;

create or replace function c_inviters(p_peer bigint, p_from timestamp with time zone, p_limit integer)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'eltar'
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'n', n, 'here', here) order by n desc, here desc, id), '[]'::jsonb) from (
    select invited_by id, count(*)::int n, count(*) filter (where not ext ? 'left_at' and not banned)::int here
    from chat_members where peer_id = p_peer and invited_by is not null and not ghost(invited_by) and (p_from is null or invited_at >= p_from)
    group by invited_by order by n desc, here desc, id limit p_limit) t;
$function$;

create or replace function c_fort_top(p_peer bigint, p_now timestamp with time zone)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'eltar'
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object('u', x.user_id, 'dmg', x.dmg) order by x.dmg desc, x.user_id), '[]'::jsonb)
  from (select h.user_id, sum(h.dmg)::int dmg from chat_raid_hits h join chat_raids r on r.id = h.raid_id
    where r.peer_id = p_peer and r.started_at > p_now - interval '7 days' and not ghost(h.user_id)
    group by h.user_id order by 2 desc, 1 limit 5) x;
$function$;

create or replace function c_artel(p_peer bigint, p_user bigint, p_week integer)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'eltar'
AS $function$
  select jsonb_build_object('sum', coalesce(a.sum, 0), 'n', case when a.week = p_week then a.n else 0 end, 'done', coalesce(a.week = p_week and a.done, false),
    'mine', coalesce(u.given, 0), 'my', case when u.week = p_week then u.n else 0 end,
    'who', (select count(*) from artel_users x where x.peer_id = p_peer and x.week = p_week and x.n > 0),
    'top', (select coalesce(jsonb_agg(jsonb_build_object('u', t.user_id, 'n', t.given) order by t.given desc), '[]'::jsonb)
            from (select user_id, given from artel_users where peer_id = p_peer and given > 0 and not ghost(user_id) order by given desc limit 3) t))
  from (select 1) one left join artel a on a.peer_id = p_peer left join artel_users u on u.peer_id = p_peer and u.user_id = p_user;
$function$;

create or replace function c_hunt_add(p_peer bigint, p_day date, p_user bigint, p_prey text, p_kg integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'eltar'
AS $function$
begin
  if p_prey <> '' then
    insert into chat_hunts as t (peer_id, day, user_id, prey, kg) values (p_peer, p_day, p_user, p_prey, p_kg)
      on conflict (peer_id, day, user_id) do update set prey = excluded.prey, kg = excluded.kg where excluded.kg > t.kg;
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('u', x.user_id, 'prey', x.prey, 'kg', x.kg) order by x.kg desc, x.user_id)
    from (select * from chat_hunts where peer_id = p_peer and day = p_day and not ghost(user_id) order by kg desc, user_id limit 5) x), '[]'::jsonb);
end $function$;

create or replace function c_hunt_prize(p_peer bigint, p_day date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'eltar'
AS $function$
declare v_day date; v_n integer;
begin
  select max(day) into v_day from chat_hunts where peer_id = p_peer and day < p_day;
  if v_day is null then return null; end if;
  insert into chat_hunt_days (peer_id, day) values (p_peer, v_day) on conflict do nothing;
  if not found then return null; end if;
  select count(*) into v_n from chat_hunts where peer_id = p_peer and day = v_day;
  if v_n < 2 then return null; end if;
  return (select jsonb_build_object('u', user_id, 'prey', prey, 'kg', kg) from chat_hunts
    where peer_id = p_peer and day = v_day and not ghost(user_id) order by kg desc, user_id limit 1);
end $function$;

create or replace function c_titles(p_peer bigint, p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'eltar'
AS $function$
  with a as (select user_id, sum(msgs)::int m, sum(night)::int n, sum(morn)::int o, count(*)::int d from chat_activity
    where peer_id = p_peer and day >= p_from and day < p_to and not ghost(user_id) group by 1)
  select jsonb_build_object(
    'msgs', (select jsonb_build_object('u', user_id, 'n', m) from a order by m desc, user_id limit 1),
    'night', (select jsonb_build_object('u', user_id, 'n', n) from a where n >= 5 order by n desc, user_id limit 1),
    'morn', (select jsonb_build_object('u', user_id, 'n', o) from a where o >= 5 order by o desc, user_id limit 1),
    'days', (select jsonb_build_object('u', user_id, 'n', d) from a where d >= 2 order by d desc, m desc, user_id limit 1),
    'quote', (select jsonb_build_object('u', who, 'n', count(*)) from chat_quotes where peer_id = p_peer
      and (at at time zone 'Europe/Moscow')::date >= p_from and (at at time zone 'Europe/Moscow')::date < p_to and not ghost(who) group by who order by count(*) desc, who limit 1));
$function$;

create or replace function c_week_report(p_peer bigint, p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'eltar'
AS $function$
  select jsonb_build_object(
    'msgs', coalesce((select sum(msgs) from chat_activity where peer_id = p_peer and day >= p_from and day < p_to), 0),
    'prev', coalesce((select sum(msgs) from chat_activity where peer_id = p_peer and day >= p_from - 7 and day < p_from), 0),
    'users', (select count(distinct user_id) from chat_activity where peer_id = p_peer and day >= p_from and day < p_to),
    'top', coalesce((select jsonb_agg(jsonb_build_object('u', q.user_id, 'n', q.n) order by q.n desc, q.user_id) from (
      select user_id, sum(msgs)::int n from chat_activity where peer_id = p_peer and day >= p_from and day < p_to and not ghost(user_id) group by 1 order by 2 desc, 1 limit 3) q), '[]'::jsonb),
    'raids', (select count(*) from chat_raids where peer_id = p_peer and status = 'won' and (closed_at at time zone 'Europe/Moscow')::date >= p_from and (closed_at at time zone 'Europe/Moscow')::date < p_to),
    'digs', (select count(*) from chat_digs where peer_id = p_peer and status = 'done' and (closed_at at time zone 'Europe/Moscow')::date >= p_from and (closed_at at time zone 'Europe/Moscow')::date < p_to),
    'def', (select jsonb_build_object('u', h.user_id, 'n', sum(h.dmg)) from chat_raid_hits h join chat_raids r on r.id = h.raid_id
      where r.peer_id = p_peer and (r.started_at at time zone 'Europe/Moscow')::date >= p_from and (r.started_at at time zone 'Europe/Moscow')::date < p_to and not ghost(h.user_id) group by h.user_id order by sum(h.dmg) desc, h.user_id limit 1),
    'hunt', (select jsonb_build_object('u', user_id, 'prey', prey, 'kg', kg) from chat_hunts
      where peer_id = p_peer and day >= p_from and day < p_to and not ghost(user_id) order by kg desc, user_id limit 1),
    'lands', (select count(*) from chat_lands where peer_id = p_peer),
    'fort', coalesce((select fort_xp from chats where peer_id = p_peer), 0));
$function$;

create or replace function c_week_saga(p_peer bigint, p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'eltar'
AS $function$
  select jsonb_build_object(
    'quiet', coalesce((select jsonb_agg(q.user_id) from (
      select a.user_id from chat_activity a where a.peer_id = p_peer and a.day >= p_from - 7 and a.day < p_from and not ghost(a.user_id)
        and not exists (select 1 from chat_activity b where b.peer_id = p_peer and b.user_id = a.user_id and b.day >= p_from and b.day < p_to)
      group by a.user_id order by sum(a.msgs) desc, a.user_id limit 2) q), '[]'::jsonb),
    'loud', (select jsonb_build_object('day', day, 'n', sum(msgs)) from chat_activity where peer_id = p_peer and day >= p_from and day < p_to group by day order by sum(msgs) desc, day limit 1),
    'races', coalesce((select jsonb_agg(t.state) from (select state from chat_tables where peer_id = p_peer and kind = 'race' and status = 'done'
      and (until at time zone 'Europe/Moscow')::date >= p_from and (until at time zone 'Europe/Moscow')::date < p_to order by id desc limit 30) t), '[]'::jsonb));
$function$;

create or replace function c_rp_top(p_peer bigint)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'eltar'
AS $function$
  with w as (select * from chat_rp_n where peer_id = p_peer and wk = c_rp_week())
  select jsonb_build_object(
    'n', (select coalesce(sum(wn), 0) from w),
    'acts', (select coalesce(jsonb_agg(q order by q.n desc, q.act), '[]'::jsonb) from (select act, sum(wn)::int as n from w group by act order by 2 desc, 1 limit 15) q),
    'who', (select coalesce(jsonb_agg(q order by q.n desc, q.id), '[]'::jsonb) from (select a as id, sum(wn)::int as n from w where not ghost(a) group by a order by 2 desc, 1 limit 5) q),
    'got', (select coalesce(jsonb_agg(q order by q.n desc, q.id), '[]'::jsonb) from (select b as id, sum(wn)::int as n from w where b > 0 and b <> a and not ghost(b) group by b order by 2 desc, 1 limit 5) q),
    'pairs', (select coalesce(jsonb_agg(q order by q.n desc, q.a), '[]'::jsonb) from (select least(a, b) as a, greatest(a, b) as b, sum(wn)::int as n from w where b > 0 and b <> a and not ghost(a) and not ghost(b) group by 1, 2 order by 3 desc, 1 limit 5) q));
$function$;

do $$ begin
  revoke all on table ghosts from public;
  revoke all on function ghost(bigint) from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on table ghosts from anon, authenticated;
    revoke all on function ghost(bigint) from anon, authenticated;
    grant select, insert, delete on table ghosts to service_role;
    grant execute on function ghost(bigint) to service_role;
  end if;
end $$;
reset search_path;
