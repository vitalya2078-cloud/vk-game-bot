-- Вход админа через VK ID (ключ пользователя для управления сообществом).
-- Ключи хранятся только здесь; схема eltar закрыта от публичного API.
create schema if not exists eltar;
set search_path = eltar;

create table if not exists oauth_pending (
  state       text primary key,
  verifier    text not null,
  scope       text not null,
  created_at  timestamptz not null default now()
);

create table if not exists user_tokens (
  user_id          bigint primary key,
  access_token     text not null,
  refresh_token    text not null,
  device_id        text not null,
  scope            text,
  expires_at       timestamptz not null,
  refreshing_until timestamptz,
  updated_at       timestamptz not null default now()
);

alter table oauth_pending enable row level security;
alter table user_tokens   enable row level security;

create or replace function g_oauth_put(p_state text, p_verifier text, p_scope text)
returns jsonb language sql set search_path = eltar as $$
  delete from oauth_pending where created_at < now() - interval '15 minutes';
  insert into oauth_pending (state, verifier, scope) values (p_state, p_verifier, p_scope);
  select jsonb_build_object('ok', true);
$$;

-- Одноразово забрать verifier по state (не старше 15 минут).
create or replace function g_oauth_take(p_state text)
returns jsonb language sql set search_path = eltar as $$
  delete from oauth_pending where state = p_state and created_at > now() - interval '15 minutes'
  returning jsonb_build_object('verifier', verifier, 'scope', scope);
$$;

create or replace function g_token_save(p_user bigint, p_access text, p_refresh text, p_device text, p_scope text, p_expires_in integer)
returns jsonb language sql set search_path = eltar as $$
  insert into user_tokens (user_id, access_token, refresh_token, device_id, scope, expires_at)
  values (p_user, p_access, p_refresh, p_device, p_scope, now() + make_interval(secs => p_expires_in))
  on conflict (user_id) do update set access_token = p_access, refresh_token = p_refresh, device_id = p_device,
    scope = coalesce(p_scope, user_tokens.scope), expires_at = now() + make_interval(secs => p_expires_in),
    refreshing_until = null, updated_at = now();
  select jsonb_build_object('ok', true);
$$;

-- Последний сохранённый ключ; need_refresh — истекает в ближайшие 5 минут.
create or replace function g_token_get()
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object('user_id', user_id, 'access_token', access_token, 'refresh_token', refresh_token,
    'device_id', device_id, 'scope', scope, 'need_refresh', expires_at < now() + interval '5 minutes')
  from user_tokens order by updated_at desc limit 1;
$$;

-- Захватить право обновить ключ (refresh-токен одноразовый — обновлять должен кто-то один).
create or replace function g_token_claim(p_user bigint)
returns jsonb language sql set search_path = eltar as $$
  update user_tokens set refreshing_until = now() + interval '30 seconds'
  where user_id = p_user and (refreshing_until is null or refreshing_until < now())
  returning jsonb_build_object('refresh_token', refresh_token, 'device_id', device_id);
$$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p
           join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'eltar' and p.proname in ('g_oauth_put', 'g_oauth_take', 'g_token_save', 'g_token_get', 'g_token_claim')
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
