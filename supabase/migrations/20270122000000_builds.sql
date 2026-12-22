-- Общая стройка Эльтара: все игроки несут руду, травы и золото; построенное остаётся с именами строителей.
set search_path = eltar;

create table if not exists builds (
  id        serial primary key,
  key       text not null,
  need_ore  bigint not null check (need_ore > 0),
  need_herb bigint not null check (need_herb > 0),
  need_gold bigint not null check (need_gold > 0),
  ore       bigint not null default 0,
  herb      bigint not null default 0,
  gold      bigint not null default 0,
  started_at timestamptz not null default now(),
  done_at   timestamptz
);
-- стройка всегда одна
create unique index if not exists builds_open on builds ((1)) where done_at is null;

create table if not exists build_gifts (
  build_id  integer not null references builds(id) on delete cascade,
  player_id bigint not null,
  ore       bigint not null default 0,
  herb      bigint not null default 0,
  gold      bigint not null default 0,
  claimed   boolean not null default false,
  primary key (build_id, player_id)
);
create index if not exists build_gifts_player on build_gifts (player_id) where not claimed;
alter table builds enable row level security;
alter table build_gifts enable row level security;

-- вклад строителя: средняя доля по трём припасам (0..1)
create or replace function build_share(b builds, g build_gifts)
returns numeric language sql immutable set search_path = eltar as $$
  select round((g.ore::numeric / b.need_ore + g.herb::numeric / b.need_herb + g.gold::numeric / b.need_gold) / 3, 4)
$$;

create or replace function build_people(p_build integer, p_limit integer)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', x.player_id, 'num', x.num, 'name', x.name, 'share', x.share) order by x.share desc, x.player_id), '[]'::jsonb)
  from (select g.player_id, p.num, p.name, build_share(b, g) as share
        from build_gifts g join builds b on b.id = g.build_id join players p on p.id = g.player_id
        where g.build_id = p_build order by 4 desc, 1 limit p_limit) x
$$;

create or replace function g_build_open(p_key text, p_ore bigint, p_herb bigint, p_gold bigint)
returns jsonb language plpgsql set search_path = eltar as $$
begin
  insert into builds (key, need_ore, need_herb, need_gold) values (p_key, p_ore, p_herb, p_gold) on conflict do nothing;
  return jsonb_build_object('ok', found);
end $$;

create or replace function g_build_state(p_player bigint)
returns jsonb language plpgsql stable set search_path = eltar as $$
declare b builds; g build_gifts; r jsonb;
begin
  select * into b from builds where done_at is null;
  if found then
    select * into g from build_gifts where build_id = b.id and player_id = p_player;
    r := to_jsonb(b) || jsonb_build_object(
      'my', jsonb_build_object('ore', coalesce(g.ore, 0), 'herb', coalesce(g.herb, 0), 'gold', coalesce(g.gold, 0)),
      'people', (select count(*) from build_gifts where build_id = b.id), 'top', build_people(b.id, 3));
  end if;
  return jsonb_build_object('cur', r, 'done', (select count(*) from builds where done_at is not null),
    'pend', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'key', x.key, 'share', build_share(x, y),
               'rank', 1 + (select count(*) from build_gifts z where z.build_id = x.id and build_share(x, z) > build_share(x, y))) order by x.id), '[]'::jsonb)
             from build_gifts y join builds x on x.id = y.build_id where y.player_id = p_player and not y.claimed and x.done_at is not null));
end $$;

-- p_cap: какую долю каждого припаса может дать один герой. Возвращает, сколько принято: остальное игра вернёт.
create or replace function g_build_give(p_player bigint, p_kind text, p_amount bigint, p_cap numeric)
returns jsonb language plpgsql set search_path = eltar as $$
declare b builds; g build_gifts; need bigint; have bigint; mine bigint; took bigint;
begin
  if p_kind not in ('ore', 'herb', 'gold') or p_amount <= 0 then raise exception 'BUILD_NONE'; end if;
  select * into b from builds where done_at is null for update;
  if not found then raise exception 'BUILD_NONE'; end if;
  insert into build_gifts (build_id, player_id) values (b.id, p_player) on conflict do nothing;
  select * into g from build_gifts where build_id = b.id and player_id = p_player for update;
  need := case p_kind when 'ore' then b.need_ore when 'herb' then b.need_herb else b.need_gold end;
  have := case p_kind when 'ore' then b.ore when 'herb' then b.herb else b.gold end;
  mine := case p_kind when 'ore' then g.ore when 'herb' then g.herb else g.gold end;
  if have >= need then raise exception 'BUILD_FULL'; end if;
  took := least(p_amount, need - have, ceil(need * p_cap)::bigint - mine);
  if took <= 0 then raise exception 'BUILD_CAP'; end if;
  if p_kind = 'ore' then
    update builds set ore = ore + took where id = b.id;
    update build_gifts set ore = ore + took where build_id = b.id and player_id = p_player;
  elsif p_kind = 'herb' then
    update builds set herb = herb + took where id = b.id;
    update build_gifts set herb = herb + took where build_id = b.id and player_id = p_player;
  else
    update builds set gold = gold + took where id = b.id;
    update build_gifts set gold = gold + took where build_id = b.id and player_id = p_player;
  end if;
  update builds set done_at = now() where id = b.id and ore >= need_ore and herb >= need_herb and gold >= need_gold;
  return jsonb_build_object('id', b.id, 'key', b.key, 'took', took, 'done', found,
    'people', case when found then (select jsonb_agg(player_id) from build_gifts where build_id = b.id) end);
end $$;

create or replace function g_build_claimed(p_player bigint, p_ids jsonb)
returns jsonb language plpgsql set search_path = eltar as $$
begin
  update build_gifts set claimed = true where player_id = p_player and build_id in (select x::integer from jsonb_array_elements_text(p_ids) x);
  return jsonb_build_object('ok', true);
end $$;

create or replace function g_build_list(p_limit integer, p_offset integer)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object('total', (select count(*) from builds where done_at is not null),
    'list', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'key', x.key, 'done_at', x.done_at,
        'people', (select count(*) from build_gifts where build_id = x.id), 'top', build_people(x.id, 5)) order by x.id desc)
      from (select * from builds where done_at is not null order by id desc limit p_limit offset p_offset) x), '[]'::jsonb))
$$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'eltar' and p.proname in ('build_share', 'build_people', 'g_build_open', 'g_build_state', 'g_build_give', 'g_build_claimed', 'g_build_list')
  loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon, authenticated', f.sig); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f.sig); end if;
  end loop;
  revoke all on table builds, build_gifts from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on table builds, build_gifts from anon, authenticated; end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant all on table builds, build_gifts to service_role;
    grant usage, select on sequence builds_id_seq to service_role;
  end if;
end $$;

reset search_path;
