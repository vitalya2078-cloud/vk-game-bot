-- Промокоды: создаёт владелец, каждый герой вводит код один раз.
set search_path = eltar;

create table if not exists promo_codes (
  code       text primary key,
  gold       bigint not null default 0 check (gold >= 0),
  gems       integer not null default 0 check (gems >= 0),
  max_uses   integer not null,
  used       integer not null default 0,
  until      timestamptz not null,
  created_at timestamptz not null
);
create table if not exists promo_uses (
  code    text not null references promo_codes(code) on delete cascade,
  user_id bigint not null,
  at      timestamptz not null,
  primary key (code, user_id)
);
alter table promo_codes enable row level security;
alter table promo_uses enable row level security;

create or replace function g_promo_create(p_code text, p_gold bigint, p_gems integer, p_max integer, p_until timestamptz, p_now timestamptz)
returns boolean language plpgsql set search_path = eltar as $$
begin
  insert into promo_codes (code, gold, gems, max_uses, until, created_at) values (p_code, p_gold, p_gems, p_max, p_until, p_now) on conflict do nothing;
  return found;
end $$;

create or replace function g_promo_list(p_limit integer)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]'::jsonb) from (select * from promo_codes order by created_at desc limit p_limit) x;
$$;

-- Закрыть код: новые активации не принимаются, история остаётся.
create or replace function g_promo_stop(p_code text, p_now timestamptz)
returns boolean language plpgsql set search_path = eltar as $$
begin
  update promo_codes set until = p_now where code = p_code and until > p_now;
  return found;
end $$;

create or replace function g_promo_use(p_code text, p_user bigint, p_now timestamptz)
returns jsonb language plpgsql set search_path = eltar as $$
declare c promo_codes;
begin
  select * into c from promo_codes where code = p_code for update;
  if not found then raise exception 'PROMO_NONE'; end if;
  if exists (select 1 from promo_uses where code = p_code and user_id = p_user) then raise exception 'PROMO_USED'; end if;
  if c.until <= p_now or c.used >= c.max_uses then raise exception 'PROMO_OVER'; end if;
  update players set gold = gold + c.gold, gems = gems + c.gems, version = version + 1 where id = p_user and not banned;
  if not found then raise exception 'NO_PLAYER'; end if;
  insert into promo_uses (code, user_id, at) values (p_code, p_user, p_now);
  update promo_codes set used = used + 1 where code = p_code;
  return jsonb_build_object('gold', c.gold, 'gems', c.gems);
end $$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'eltar' and p.proname like 'g\_promo\_%'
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
