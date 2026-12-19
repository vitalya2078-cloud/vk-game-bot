-- Пропуск Эльтара: подписки VK Донат. Файл можно применять повторно. Доступ только у service_role.
create schema if not exists eltar;
set search_path = eltar;

create table if not exists donors (
  vk_id        bigint primary key,
  amount       integer not null default 0,
  tier         integer not null default 0,
  active       boolean not null default false,
  cancelled    boolean not null default false,
  until        timestamptz,
  -- кристаллы всех сундуков за всё время (герою выдаётся разница с уже выданным)
  chest_total  integer not null default 0,
  payments     integer not null default 0,
  -- сумма платежей, ₽
  total        integer not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
alter table donors enable row level security;

create table if not exists donut_log (
  id      bigserial primary key,
  vk_id   bigint not null,
  kind    text not null,
  amount  integer not null default 0,
  tier    integer not null default 0,
  chest   integer not null default 0,
  at      timestamptz not null default now()
);
alter table donut_log enable row level security;
create index if not exists donut_log_user on donut_log (vk_id, at);

create or replace function g_donut_event(p_id bigint, p_kind text, p_amount integer, p_tier integer, p_chest integer, p_days integer)
returns jsonb language plpgsql set search_path = eltar as $$
declare r donors;
begin
  insert into donors (vk_id) values (p_id) on conflict (vk_id) do nothing;
  if p_kind in ('create', 'prolonged') then
    update donors set amount = p_amount, tier = p_tier, active = true, cancelled = false,
           until = greatest(coalesce(until, now()), now()) + make_interval(days => p_days),
           chest_total = chest_total + p_chest, payments = payments + 1, total = total + p_amount, updated_at = now()
    where vk_id = p_id;
  elsif p_kind = 'price_changed' then
    update donors set amount = p_amount, tier = p_tier, active = true,
           until = greatest(coalesce(until, now()), now() + interval '1 day'),
           chest_total = chest_total + p_chest, updated_at = now()
    where vk_id = p_id;
  elsif p_kind = 'cancelled' then
    update donors set cancelled = true, updated_at = now() where vk_id = p_id;
  elsif p_kind = 'expired' then
    update donors set active = false, until = least(coalesce(until, now()), now()), updated_at = now() where vk_id = p_id;
  else
    raise exception 'bad donut kind %', p_kind;
  end if;
  insert into donut_log (vk_id, kind, amount, tier, chest) values (p_id, p_kind, p_amount, p_tier, p_chest);
  select * into r from donors where vk_id = p_id;
  return to_jsonb(r);
end $$;

create or replace function g_donut_get(p_id bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select to_jsonb(d) from donors d where vk_id = p_id;
$$;

-- Сверка со списком донов из ВК (раз в сутки). p_ids - jsonb-массив id.
-- Дон в списке, срок вышел - продлить на сутки (событие продления опоздало);
-- новый дон, о котором не пришло событие, - первый уровень без сундука (сумма неизвестна);
-- не в списке и срок вышел - снять пропуск.
create or replace function g_donut_reconcile(p_ids jsonb)
returns jsonb language plpgsql set search_path = eltar as $$
declare changed bigint[] := '{}';
begin
  create temp table if not exists _dons (id bigint primary key) on commit drop;
  truncate _dons;
  insert into _dons select distinct (x)::bigint from jsonb_array_elements_text(p_ids) x on conflict do nothing;

  with u as (
    update donors d set until = now() + interval '1 day', active = true, updated_at = now()
    where d.vk_id in (select id from _dons) and (not d.active or d.until is null or d.until <= now())
    returning d.vk_id
  ) select changed || coalesce(array_agg(vk_id), '{}') into changed from u;

  with i as (
    insert into donors (vk_id, amount, tier, active, until)
    select id, 0, 1, true, now() + interval '1 day' from _dons
    on conflict (vk_id) do nothing
    returning vk_id
  ) select changed || coalesce(array_agg(vk_id), '{}') into changed from i;

  with o as (
    update donors d set active = false, updated_at = now()
    where d.active and d.until <= now() and d.vk_id not in (select id from _dons)
    returning d.vk_id
  ) select changed || coalesce(array_agg(vk_id), '{}') into changed from o;

  return to_jsonb(changed);
end $$;

-- ---------- права на функции ----------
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
