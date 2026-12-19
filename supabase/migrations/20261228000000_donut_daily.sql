-- Пропуск Эльтара: выплаты сундуков (каждый платёж - запись; сейчас приходят сразу, механизм умеет и по дням).
-- Файл можно применять повторно. Доступ только у service_role.
create schema if not exists eltar;
set search_path = eltar;

-- выплата: один платёж (или доплата за уровень), раздаётся по дням с даты start
create table if not exists donut_grants (
  id      bigserial primary key,
  vk_id   bigint not null,
  amount  integer not null,
  start   timestamptz not null default now(),
  days    integer not null
);
alter table donut_grants enable row level security;
create index if not exists donut_grants_user on donut_grants (vk_id, id);

drop function if exists g_donut_event(bigint, text, integer, integer, integer, integer);

-- p_grant_days - за сколько дней раздать кристаллы платежа; доплата за уровень раздаётся
-- до конца текущей выплаты (столько дней, сколько ей осталось, но не меньше одного).
create or replace function g_donut_event(p_id bigint, p_kind text, p_amount integer, p_tier integer, p_chest integer, p_days integer, p_grant_days integer)
returns jsonb language plpgsql set search_path = eltar as $$
declare gd integer := p_grant_days;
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
    select greatest(1, least(p_grant_days,
             g.days - ((now() at time zone 'Europe/Moscow')::date - (g.start at time zone 'Europe/Moscow')::date)))
      into gd
      from donut_grants g where g.vk_id = p_id order by g.id desc limit 1;
    gd := coalesce(gd, p_grant_days);
  elsif p_kind = 'cancelled' then
    update donors set cancelled = true, updated_at = now() where vk_id = p_id;
  elsif p_kind = 'expired' then
    update donors set active = false, until = least(coalesce(until, now()), now()), updated_at = now() where vk_id = p_id;
  else
    raise exception 'bad donut kind %', p_kind;
  end if;
  if p_chest > 0 then
    insert into donut_grants (vk_id, amount, days) values (p_id, p_chest, gd);
  end if;
  insert into donut_log (vk_id, kind, amount, tier, chest) values (p_id, p_kind, p_amount, p_tier, p_chest);
  return g_donut_get(p_id);
end $$;

-- подписка вместе с выплатами
create or replace function g_donut_get(p_id bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select to_jsonb(d) || jsonb_build_object('grants', coalesce((
           select jsonb_agg(jsonb_build_object('id', g.id, 'amount', g.amount, 'start', g.start, 'days', g.days) order by g.id)
           from donut_grants g where g.vk_id = d.vk_id), '[]'::jsonb))
  from donors d where vk_id = p_id;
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
