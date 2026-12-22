-- Учёт золота для утренней сводки: сколько за сутки появилось и сколько потрачено.
-- Считает триггер, поэтому попадает всё: и бот, и функции базы. Кошелёк и вклад в банке - одно целое.
-- Перевод между героями (одна транзакция) взаимно гасится: в «потрачено» остаётся только комиссия.
set search_path = eltar;

create table if not exists gold_flow (
  hour   timestamptz primary key,
  made   bigint not null default 0,
  spent  bigint not null default 0
);
alter table gold_flow enable row level security;

create table if not exists gold_flow_by (
  hour       timestamptz not null,
  player_id  bigint not null,
  made       bigint not null default 0,
  spent      bigint not null default 0,
  primary key (hour, player_id)
);
alter table gold_flow_by enable row level security;

create or replace function gold_flow_track() returns trigger
language plpgsql set search_path = eltar as $$
declare
  h timestamptz := date_trunc('hour', now());
  d bigint;
  n bigint; -- итог транзакции до этого изменения
begin
  d := new.gold + coalesce((new.data->'bnk'->>'g')::numeric, 0)::bigint;
  if tg_op = 'UPDATE' then
    d := d - old.gold - coalesce((old.data->'bnk'->>'g')::numeric, 0)::bigint;
  end if;
  if d = 0 then return null; end if;
  n := coalesce(nullif(current_setting('eltar.gold_tx', true), ''), '0')::bigint;
  perform set_config('eltar.gold_tx', (n + d)::text, true);
  insert into gold_flow as f (hour, made, spent)
    values (h, greatest(n + d, 0) - greatest(n, 0), greatest(-n - d, 0) - greatest(-n, 0))
    on conflict (hour) do update set made = f.made + excluded.made, spent = f.spent + excluded.spent;
  insert into gold_flow_by as f (hour, player_id, made, spent)
    values (h, new.id, greatest(d, 0), greatest(-d, 0))
    on conflict (hour, player_id) do update set made = f.made + excluded.made, spent = f.spent + excluded.spent;
  return null;
exception when others then
  -- учёт не должен мешать игре
  raise warning 'gold_flow: %', sqlerrm;
  return null;
end $$;

drop trigger if exists gold_flow_ins on players;
create trigger gold_flow_ins after insert on players for each row execute function gold_flow_track();
drop trigger if exists gold_flow_upd on players;
create trigger gold_flow_upd after update of gold, data on players for each row
  when (old.gold is distinct from new.gold or old.data->'bnk' is distinct from new.data->'bnk')
  execute function gold_flow_track();

-- Последние сутки: появилось, потрачено, всего у героев, кто больше всех заработал.
create or replace function g_gold_report() returns jsonb
language plpgsql set search_path = eltar as $$
declare r jsonb;
begin
  delete from gold_flow_by where hour < now() - interval '30 days';
  delete from gold_flow where hour < now() - interval '180 days';
  select jsonb_build_object(
    'made', coalesce((select sum(made) from gold_flow where hour > now() - interval '24 hours'), 0),
    'spent', coalesce((select sum(spent) from gold_flow where hour > now() - interval '24 hours'), 0),
    'total', coalesce((select sum(gold + coalesce((data->'bnk'->>'g')::numeric, 0)) from players where not banned), 0)::bigint,
    'week_made', coalesce((select sum(made) from gold_flow where hour > now() - interval '7 days'), 0),
    'week_spent', coalesce((select sum(spent) from gold_flow where hour > now() - interval '7 days'), 0),
    'hours', coalesce((select extract(epoch from now() - min(hour)) / 3600 from gold_flow), 0)::int,
    -- 72 задания дня - примерный дневной доход обычного героя
    'stock', (select round((percentile_cont(0.5) within group (
        order by (gold + coalesce((data->'bnk'->>'g')::numeric, 0))::float8 / (72 * (60 + 20 * level))))::numeric, 1)
      from players where not banned and level >= 10 and coalesce(data->>'nl', '') <> 'true'),
    'top', coalesce((
      select jsonb_agg(jsonb_build_object('name', t.name, 'num', t.num, 'level', t.level, 'made', t.made, 'spent', t.spent, 'nl', t.nl) order by t.made desc)
      from (
        select p.name, p.num, p.level, coalesce(p.data->>'nl', '') = 'true' as nl, sum(f.made)::bigint as made, sum(f.spent)::bigint as spent
        from gold_flow_by f join players p on p.id = f.player_id
        where f.hour > now() - interval '24 hours'
        group by p.id having sum(f.made) > 0 order by sum(f.made) desc limit 3
      ) t), '[]'::jsonb)
  ) into r;
  return r;
end $$;

-- Ставка дуэли: проигравший отдаёт p_amount, победитель получает без p_fee, p_fee сгорает.
-- Запись в gold_sends: проигранное идёт в дневной лимит переводов.
create or replace function g_duel_pay(p_from bigint, p_to bigint, p_amount bigint, p_fee bigint)
returns jsonb language plpgsql set search_path = eltar as $$
declare f players;
begin
  if p_amount <= 0 or p_fee < 0 or p_fee > p_amount or p_from = p_to then return jsonb_build_object('ok', false); end if;
  perform 1 from players where id in (p_from, p_to) order by id for update;
  select * into f from players where id = p_from;
  if not found or f.gold < p_amount then return jsonb_build_object('ok', false); end if;
  if not exists (select 1 from players where id = p_to) then return jsonb_build_object('ok', false); end if;
  update players set gold = gold - p_amount, version = version + 1 where id = p_from;
  update players set gold = gold + p_amount - p_fee, version = version + 1 where id = p_to;
  insert into gold_sends (from_id, to_id, amount, fee) values (p_from, p_to, p_amount, 0);
  return jsonb_build_object('ok', true);
end $$;

do $$
begin
  revoke all on function g_duel_pay(bigint, bigint, bigint, bigint) from public;
  revoke all on table gold_flow, gold_flow_by from public;
  revoke all on function gold_flow_track() from public;
  revoke all on function g_gold_report() from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on table gold_flow, gold_flow_by from anon, authenticated;
    revoke all on function gold_flow_track() from anon, authenticated;
    revoke all on function g_duel_pay(bigint, bigint, bigint, bigint) from anon, authenticated;
    revoke all on function g_gold_report() from anon, authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant all on table gold_flow, gold_flow_by to service_role;
    grant execute on function gold_flow_track() to service_role;
    grant execute on function g_duel_pay(bigint, bigint, bigint, bigint) to service_role;
    grant execute on function g_gold_report() to service_role;
  end if;
end $$;
