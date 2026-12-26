-- Закрытый код: выпуск кладёт файлы сюда, отсюда их берёт сборка функции. Наружу таблица не видна.
set search_path = eltar;

create table if not exists code (path text primary key, text text not null, sha text not null, at timestamptz not null default now());
alter table code enable row level security;

create or replace function g_code(p_path text)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object('text', (select c.text from code c where c.path = p_path));
$$;

do $$ begin
  revoke all on table code from public;
  revoke all on function g_code(text) from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on table code from anon, authenticated;
    revoke all on function g_code(text) from anon, authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function g_code(text) to service_role;
  end if;
  -- картинки и шрифты: читать может каждый (их скачивают ВК и бот), писать - только служебный ключ
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'buckets') then
    insert into storage.buckets (id, name, public, file_size_limit) values ('eltar-media', 'eltar-media', true, 15728640) on conflict (id) do nothing;
  end if;
end $$;

reset search_path;
