-- Подарок месяца за сезон: p_gift {min: порог очков, kind: potions|energy|herb|ore|gold, n: сколько} (золото - за каждый уровень).
drop function if exists eltar.g_season_close(integer, jsonb);
create or replace function eltar.g_season_close(p_sid integer, p_gems jsonb, p_gift jsonb default null)
returns jsonb language plpgsql set search_path = eltar as $function$
declare r record; n integer := 0; out jsonb := '[]'::jsonb; code text; g integer; add integer; k text := p_gift->>'kind'; way text[];
begin
  insert into seasons_closed (sid) values (p_sid) on conflict do nothing;
  if not found then return null; end if;
  way := case k when 'potions' then '{potions,small}' when 'energy' then '{energy}' when 'herb' then '{mats,herb}' when 'ore' then '{mats,ore}' end::text[];
  for r in select x.id, x.pts from (
      select id, case when sid = p_sid then sp when (data->'sl'->>'i')::int = p_sid then (data->'sl'->>'n')::int else 0 end pts
      from humans where not banned and not ghost(id)) x
    where x.pts > 0 order by x.pts desc, x.id limit jsonb_array_length(p_gems) loop
    n := n + 1;
    code := case when n = 1 then 'c' when n <= 3 then 'p' else 't' end || ':' || p_sid;
    g := (p_gems->>(n - 1))::int;
    add := case when k is not null and r.pts >= (p_gift->>'min')::int then (p_gift->>'n')::int else 0 end;
    update players set gems = gems + g,
      gold = gold + case when k = 'gold' then add * level else 0 end,
      data = jsonb_set(case when add > 0 and way is not null then jsonb_set(data, way, to_jsonb(coalesce((data#>>way)::numeric, 0) + add)) else data end,
        '{st}', coalesce(data->'st', '[]'::jsonb) || to_jsonb(code)),
      version = version + 1
    where id = r.id returning case when k = 'gold' then add * level else add end into add;
    out := out || jsonb_build_object('id', r.id, 'rank', n, 'gems', g, 'sp', r.pts, 'gift', add);
  end loop;
  return out;
end $function$;
do $$ declare r text; begin
  revoke all on function eltar.g_season_close(integer, jsonb, jsonb) from public;
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then execute format('revoke all on function eltar.g_season_close(integer, jsonb, jsonb) from %I', r); end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'service_role') then grant execute on function eltar.g_season_close(integer, jsonb, jsonb) to service_role; end if;
end $$;
select eltar.mirror();
