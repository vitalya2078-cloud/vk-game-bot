-- Список первопроходцев: скрытых героев (ghosts) не показываем, места остальных прежние.
create or replace function eltar.g_pioneers()
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(jsonb_build_object('rank', x.rank, 'id', x.player_id, 'name', p.name) order by x.rank), '[]'::jsonb)
  from pioneers x join players p on p.id = x.player_id where not ghost(x.player_id);
$$;
