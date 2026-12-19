-- Перевод золота между игроками (комиссия) и фонд владельца бота, куда комиссия приходит.
-- Файл можно применять повторно. Доступ только у service_role.
create schema if not exists eltar;
set search_path = eltar;

create table if not exists gold_sends (
  id       bigserial primary key,
  from_id  bigint not null,
  to_id    bigint not null,
  amount   bigint not null,
  fee      bigint not null,
  at       timestamptz not null default now()
);
alter table gold_sends enable row level security;
create index if not exists gold_sends_from on gold_sends (from_id, at);

-- фонд владельца: одна строка
create table if not exists treasury (
  id    integer primary key default 1 check (id = 1),
  gold  bigint not null default 0 check (gold >= 0)
);
alter table treasury enable row level security;
insert into treasury (id, gold) values (1, 0) on conflict (id) do nothing;

-- kind: fee (комиссия), withdraw (владелец себе), give (владелец игроку)
create table if not exists treasury_log (
  id      bigserial primary key,
  kind    text not null,
  amount  bigint not null,
  player  bigint,
  at      timestamptz not null default now()
);
alter table treasury_log enable row level security;
create index if not exists treasury_log_at on treasury_log (at);

-- Сколько золота игрок перевёл сегодня (день по Москве).
create or replace function g_gold_sent_today(p_from bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object('sent', coalesce(sum(amount), 0)) from gold_sends
  where from_id = p_from and (at at time zone 'Europe/Moscow')::date = (now() at time zone 'Europe/Moscow')::date;
$$;

-- Перевод одним действием: списать сумму и комиссию, зачислить сумму, комиссию - в фонд.
-- Лимит дня проверяется здесь же, под блокировкой отправителя.
create or replace function g_gold_send(p_from bigint, p_to bigint, p_amount bigint, p_fee bigint, p_limit bigint)
returns jsonb language plpgsql set search_path = eltar as $$
declare f players; sent bigint;
begin
  if p_amount <= 0 or p_fee < 0 or p_from = p_to then return jsonb_build_object('ok', false, 'reason', 'bad'); end if;
  perform 1 from players where id in (p_from, p_to) order by id for update;
  select * into f from players where id = p_from;
  if not found then return jsonb_build_object('ok', false, 'reason', 'nofrom'); end if;
  if not exists (select 1 from players where id = p_to) then return jsonb_build_object('ok', false, 'reason', 'noto'); end if;
  select coalesce(sum(amount), 0) into sent from gold_sends
  where from_id = p_from and (at at time zone 'Europe/Moscow')::date = (now() at time zone 'Europe/Moscow')::date;
  if sent + p_amount > p_limit then
    return jsonb_build_object('ok', false, 'reason', 'limit', 'left', greatest(0, p_limit - sent));
  end if;
  if f.gold < p_amount + p_fee then return jsonb_build_object('ok', false, 'reason', 'gold', 'gold', f.gold); end if;
  update players set gold = gold - p_amount - p_fee, version = version + 1 where id = p_from;
  update players set gold = gold + p_amount, version = version + 1 where id = p_to;
  update treasury set gold = gold + p_fee where id = 1;
  insert into gold_sends (from_id, to_id, amount, fee) values (p_from, p_to, p_amount, p_fee);
  if p_fee > 0 then insert into treasury_log (kind, amount, player) values ('fee', p_fee, p_from); end if;
  return jsonb_build_object('ok', true, 'left', p_limit - sent - p_amount);
end $$;

-- Состояние фонда.
create or replace function g_treasury_get()
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object(
    'gold', (select gold from treasury where id = 1),
    'fee_today', (select coalesce(sum(amount), 0) from treasury_log where kind = 'fee'
                   and (at at time zone 'Europe/Moscow')::date = (now() at time zone 'Europe/Moscow')::date),
    'fee_total', (select coalesce(sum(amount), 0) from treasury_log where kind = 'fee'),
    'sends_today', (select count(*) from gold_sends
                   where (at at time zone 'Europe/Moscow')::date = (now() at time zone 'Europe/Moscow')::date),
    'log', (select coalesce(jsonb_agg(jsonb_build_object('kind', l.kind, 'amount', l.amount, 'player', l.player, 'name', p.name, 'at', l.at) order by l.id desc), '[]'::jsonb)
            from (select * from treasury_log order by id desc limit 8) l left join players p on p.id = l.player)
  );
$$;

-- Выплата из фонда герою (владельцу или другому игроку).
create or replace function g_treasury_pay(p_to bigint, p_amount bigint, p_kind text)
returns jsonb language plpgsql set search_path = eltar as $$
declare t bigint;
begin
  if p_amount <= 0 or p_kind not in ('withdraw', 'give') then return jsonb_build_object('ok', false, 'reason', 'bad'); end if;
  select gold into t from treasury where id = 1 for update;
  if t < p_amount then return jsonb_build_object('ok', false, 'reason', 'treasury', 'gold', t); end if;
  update players set gold = gold + p_amount, version = version + 1 where id = p_to;
  if not found then return jsonb_build_object('ok', false, 'reason', 'noto'); end if;
  update treasury set gold = gold - p_amount where id = 1;
  insert into treasury_log (kind, amount, player) values (p_kind, p_amount, p_to);
  return jsonb_build_object('ok', true, 'gold', t - p_amount);
end $$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p
           join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'eltar' and (p.proname like 'g\_gold\_%' or p.proname like 'g\_treasury\_%')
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
