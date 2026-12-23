-- Раскол: карта войны трёх сторон, счёт эпохи и решения глав, рейды в беседах.
set search_path = eltar;

create table if not exists war_lands (land integer primary key, owner integer not null check (owner between 0 and 2), since date not null default current_date);
create table if not exists war_pts (day date not null, land integer not null, side integer not null, pts bigint not null default 0, primary key (day, land, side));
create table if not exists war_days (day date primary key, epoch integer not null, closed_at timestamptz not null default now());
create table if not exists war_score (epoch integer not null, side integer not null, pts bigint not null default 0, primary key (epoch, side));
create table if not exists epoch_votes (epoch integer not null, land integer not null, opt integer not null check (opt in (1, 2)), n bigint not null default 0, primary key (epoch, land, opt));
alter table war_lands enable row level security;
alter table war_pts enable row level security;
alter table war_days enable row level security;
alter table war_score enable row level security;
alter table epoch_votes enable row level security;
insert into war_lands (land, owner) select i, i % 3 from generate_series(0, 11) i on conflict do nothing;

alter table parties drop constraint if exists parties_kind_check;
alter table parties add constraint parties_kind_check check (kind in ('dungeon', 'tour', 'raid'));

create or replace function g_war_state(p_day date, p_epoch integer)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object(
    'owner', (select jsonb_agg(owner order by land) from war_lands),
    'pts', coalesce((select jsonb_agg(jsonb_build_array(land, side, pts)) from war_pts where day = p_day), '[]'::jsonb),
    'score', coalesce((select jsonb_agg(jsonb_build_array(side, pts)) from war_score where epoch = p_epoch), '[]'::jsonb),
    'closed', exists (select 1 from war_days where day = p_day));
$$;

create or replace function g_war_add(p_day date, p_land integer, p_side integer, p_pts integer)
returns jsonb language plpgsql set search_path = eltar as $$
begin
  if p_land not between 0 and 11 or p_side not between 0 and 2 or p_pts <= 0 then return jsonb_build_object('ok', false); end if;
  insert into war_pts as w (day, land, side, pts) values (p_day, p_land, p_side, p_pts)
    on conflict (day, land, side) do update set pts = w.pts + excluded.pts;
  return jsonb_build_object('ok', true);
end $$;

-- День закрывается один раз: новые хозяева и очко эпохи за каждую землю.
create or replace function g_war_close(p_day date, p_epoch integer, p_owner jsonb)
returns jsonb language plpgsql set search_path = eltar as $$
begin
  insert into war_days (day, epoch) values (p_day, p_epoch) on conflict do nothing;
  if not found then return jsonb_build_object('ok', false); end if;
  update war_lands l set owner = (p_owner->>l.land)::int, since = case when l.owner = (p_owner->>l.land)::int then l.since else p_day end;
  insert into war_score as s (epoch, side, pts) select p_epoch, owner, count(*) from war_lands group by owner
    on conflict (epoch, side) do update set pts = s.pts + excluded.pts;
  return jsonb_build_object('ok', true);
end $$;

-- Соперники той стороны, ближайшие по уровню: и люди, и боты.
create or replace function g_war_foes(p_id bigint, p_level integer, p_side integer, p_limit integer)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(to_jsonb(q)), '[]'::jsonb) from (
    select * from players where id <> p_id and not banned and level >= 5
      and (case when is_npc(id) then id % 3 = p_side else (data->'fc'->>'k')::int = p_side end)
    order by abs(level - p_level), last_seen desc limit p_limit) q;
$$;

create or replace function g_npc_near(p_level integer, p_limit integer)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(to_jsonb(q) order by random()), '[]'::jsonb) from (select * from players where is_npc(id) order by abs(level - p_level), id limit p_limit) q;
$$;

create or replace function g_war_top(p_epoch integer, p_side integer, p_limit integer)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(jsonb_build_object('name', name, 'p', p) order by p desc), '[]'::jsonb) from (
    select name, (data->'fc'->>'p')::bigint as p from humans
    where not banned and (data->'fc'->>'k')::int = p_side and (data->'fc'->>'e')::int = p_epoch and (data->'fc'->>'p')::bigint > 0
    order by 2 desc limit p_limit) q;
$$;

create or replace function g_epoch_vote(p_epoch integer, p_land integer, p_opt integer)
returns jsonb language plpgsql set search_path = eltar as $$
begin
  insert into epoch_votes as v (epoch, land, opt, n) values (p_epoch, p_land, p_opt, 1) on conflict (epoch, land, opt) do update set n = v.n + 1;
  return jsonb_build_object('ok', true);
end $$;

create or replace function g_epoch_view(p_epoch integer)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object(
    'votes', jsonb_build_array(coalesce((select sum(n) from epoch_votes where epoch = p_epoch and opt = 1), 0), coalesce((select sum(n) from epoch_votes where epoch = p_epoch and opt = 2), 0)),
    'score', coalesce((select jsonb_agg(jsonb_build_array(side, pts)) from war_score where epoch = p_epoch), '[]'::jsonb));
$$;

do $$
declare f record; d text;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'eltar' and (p.proname like 'g\_war\_%' or p.proname like 'g\_epoch\_%' or p.proname = 'g_npc_near')
  loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon, authenticated', f.sig); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f.sig); end if;
  end loop;
  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'eltar' and p.proname = 'g_backup';
  if d not like '%war_lands%' then execute replace(d, '''auctions'',', '''auctions'', ''war_lands'', ''war_score'', ''epoch_votes'','); end if;
end $$;

reset search_path;
