-- Конец сезона: кто сыграл в новом месяце раньше подсчёта, у того очки прошлого лежат в data.sl {i: сезон, n: очки}.
create or replace function eltar.g_season_close(p_sid integer, p_gems jsonb)
returns jsonb language plpgsql set search_path = eltar as $function$
declare r record; n integer := 0; out jsonb := '[]'::jsonb; code text; g integer;
begin
  insert into seasons_closed (sid) values (p_sid) on conflict do nothing;
  if not found then return null; end if;
  for r in select x.id, x.pts from (
      select id, case when sid = p_sid then sp when (data->'sl'->>'i')::int = p_sid then (data->'sl'->>'n')::int else 0 end pts
      from humans where not banned and not ghost(id)) x
    where x.pts > 0 order by x.pts desc, x.id limit jsonb_array_length(p_gems) loop
    n := n + 1;
    code := case when n = 1 then 'c' when n <= 3 then 'p' else 't' end || ':' || p_sid;
    g := (p_gems->>(n - 1))::int;
    update players set gems = gems + g,
      data = jsonb_set(data, '{st}', coalesce(data->'st', '[]'::jsonb) || to_jsonb(code)),
      version = version + 1
    where id = r.id;
    out := out || jsonb_build_object('id', r.id, 'rank', n, 'gems', g, 'sp', r.pts);
  end loop;
  return out;
end $function$;
select eltar.mirror();
