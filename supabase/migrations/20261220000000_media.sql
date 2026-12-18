-- Картинки, загруженные в ВК (карусели, таверна): ключ → photo id. Заполняет GET ?setup=1.
create schema if not exists eltar;
set search_path = eltar;

create table if not exists media (
  key         text primary key,
  photo       text not null,          -- owner_id_id
  access_key  text,
  updated_at  timestamptz not null default now()
);
alter table media enable row level security;

create or replace function g_media_list()
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_object_agg(key, jsonb_build_object('p', photo, 'k', access_key)), '{}'::jsonb) from media;
$$;

create or replace function g_media_set(p_key text, p_photo text, p_access_key text)
returns jsonb language sql set search_path = eltar as $$
  insert into media (key, photo, access_key) values (p_key, p_photo, p_access_key)
  on conflict (key) do update set photo = p_photo, access_key = p_access_key, updated_at = now();
  select jsonb_build_object('ok', true);
$$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p
           join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'eltar' and p.proname in ('g_media_list', 'g_media_set')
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

reset search_path;
