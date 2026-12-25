-- Первая настройка беседы: ждём права администратора и замечаем их сами.
set search_path = eltar;

create index if not exists chats_setup_idx on chats (((ext->'su'->>'n')::bigint)) where ext->'su' ? 'n';

-- Беседы, где бот уже стоит, заново не встречаем; без прав ждём их по сообщениям.
update chats set ext = ext || jsonb_build_object('su', case when bot_admin then '{"s":"ok"}'::jsonb else '{"s":"wait"}'::jsonb end) where not ext ? 'su';

-- Кому пора проверить права. Первые два часа раз в минуту, до суток раз в полчаса, потом только по сообщениям.
create or replace function c_setup_due(p_now bigint)
returns jsonb language sql volatile set search_path = eltar as $$
  with d as (select peer_id from chats where ext->'su' ? 'n' and (ext->'su'->>'n')::bigint <= p_now order by (ext->'su'->>'n')::bigint limit 20 for update skip locked),
    u as (update chats c set ext = case
        when p_now - coalesce((c.ext->'su'->>'at')::bigint, 0) < 7200000 then jsonb_set(c.ext, '{su,n}', to_jsonb(p_now + 50000))
        when p_now - coalesce((c.ext->'su'->>'at')::bigint, 0) < 86400000 then jsonb_set(c.ext, '{su,n}', to_jsonb(p_now + 1800000))
        else c.ext #- '{su,n}' end
      from d where c.peer_id = d.peer_id returning c.peer_id)
  select coalesce(jsonb_agg(peer_id), '[]'::jsonb) from u;
$$;
-- Права появились: сказать об этом должен кто-то один.
create or replace function c_setup_take(p_peer bigint)
returns boolean language plpgsql set search_path = eltar as $$
begin
  update chats set ext = jsonb_set(ext, '{su}', '{"s":"ok"}') where peer_id = p_peer and ext->'su'->>'s' = 'wait';
  return found;
end $$;

do $$ declare f text; begin
  foreach f in array array['c_setup_due(bigint)', 'c_setup_take(bigint)'] loop
    execute 'revoke all on function eltar.' || f || ' from public';
    if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on function eltar.' || f || ' from anon, authenticated'; end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute 'grant execute on function eltar.' || f || ' to service_role'; end if;
  end loop;
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('eltar-remind', '* * * * *', $c$select net.http_get('https://borubfgvjhntepnijxxo.supabase.co/functions/v1/eltar?remind=1', timeout_milliseconds => 30000) where exists (select 1 from eltar.chat_reminders where not sent and at <= now()) or exists (select 1 from eltar.chat_notes where next_at <= now()) or exists (select 1 from eltar.chats where ext->'su' ? 'n' and (ext->'su'->>'n')::bigint <= extract(epoch from now()) * 1000)$c$);
  end if;
end $$;

reset search_path;
