-- Обязательная анкета новичка: беседы с настройкой aq тоже обходим по расписанию.
set search_path = eltar;

create or replace function c_ward_chats()
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(jsonb_build_object('peer', peer_id, 'ext', jsonb_build_object('sl', ext->'sl', 'age', ext->'age', 'aq', ext->'aq')) order by peer_id), '[]'::jsonb)
  from chats where bot_admin and (ext ? 'sl' or ext ? 'age' or ext ? 'aq');
$$;

reset search_path;
