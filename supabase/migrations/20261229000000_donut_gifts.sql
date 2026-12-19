-- Пропуск Эльтара: учёт выданного по аккаунту ВК (а не по герою) и подарки друзьям.
-- Файл можно применять повторно. Доступ только у service_role.
create schema if not exists eltar;
set search_path = eltar;

-- последняя выплата, уже выданная какому-либо герою этого аккаунта:
-- новый герой на том же аккаунте не получит прошлые платежи повторно
alter table donors add column if not exists credited bigint not null default 0;

create or replace function g_donut_credit(p_id bigint, p_grant bigint)
returns jsonb language sql set search_path = eltar as $$
  update donors set credited = greatest(credited, p_grant), updated_at = now() where vk_id = p_id
  returning jsonb_build_object('credited', credited);
$$;

-- подарки друзьям: kind = 'gift' (подарок дня) или 'gems' (кристаллы со своего счёта)
create table if not exists donut_gifts (
  id        bigserial primary key,
  from_id   bigint not null,
  to_id     bigint not null,
  kind      text not null,
  gems      integer not null default 0,
  at        timestamptz not null default now()
);
alter table donut_gifts enable row level security;
create index if not exists donut_gifts_from on donut_gifts (from_id, at);

create or replace function g_donut_gift_log(p_from bigint, p_to bigint, p_kind text, p_gems integer)
returns jsonb language sql set search_path = eltar as $$
  insert into donut_gifts (from_id, to_id, kind, gems) values (p_from, p_to, p_kind, p_gems)
  returning jsonb_build_object('id', id);
$$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p
           join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'eltar' and p.proname like 'g\_donut\_%'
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
