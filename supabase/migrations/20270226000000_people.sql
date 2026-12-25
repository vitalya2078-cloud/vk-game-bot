-- Общая анкета: одна на все беседы. Показываем её, только если человек сам попросил (v не пусто).
set search_path = eltar;

create table if not exists people (
  user_id bigint primary key,
  v       jsonb,                      -- about, nick, motto, bd (ММ-ДД), by (год)
  plus    integer not null default 0, -- добавка к общему числу сообщений; топы и уровни бесед её не видят
  at      timestamptz not null default now()
);
alter table people enable row level security;

create or replace function c_person(p_user bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select v from people where user_id = p_user;
$$;
create or replace function c_person_set(p_user bigint, p_v jsonb)
returns void language sql set search_path = eltar as $$
  insert into people (user_id, v) values (p_user, nullif(p_v, 'null'::jsonb)) on conflict (user_id) do update set v = excluded.v, at = now();
$$;
-- Что человек уже рассказывал о себе: общая анкета, а без неё последняя из других бесед. Видит только он сам.
create or replace function c_saved(p_user bigint, p_peer bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce((select v from people where user_id = p_user),
    (select jsonb_strip_nulls(jsonb_build_object('about', about, 'nick', nick, 'motto', ext->'motto', 'bd', ext->'bd', 'by', ext->'by'))
       from chat_members where user_id = p_user and peer_id <> p_peer and coalesce(about, '') <> '' order by last_msg_at desc nulls last limit 1));
$$;
create or replace function c_newcomer(p_user bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object(
    'all', (select coalesce(sum(msgs), 0) from chat_members where user_id = p_user) + coalesce((select plus from people where user_id = p_user), 0),
    'month', (select coalesce(sum(msgs), 0) from chat_activity where user_id = p_user and day > current_date - 30));
$$;

do $$ declare f text; begin
  foreach f in array array['c_person(bigint)', 'c_person_set(bigint, jsonb)', 'c_newcomer(bigint)', 'c_saved(bigint, bigint)'] loop
    execute 'revoke all on function eltar.' || f || ' from public';
    if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on function eltar.' || f || ' from anon, authenticated'; end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute 'grant execute on function eltar.' || f || ' to service_role'; end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'service_role') then grant all on people to service_role; end if;
end $$;

reset search_path;
