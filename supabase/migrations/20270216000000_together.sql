-- Одно целое: искры за победы в играх беседы и общая шкала отношений для РП, свадеб и заботы.
set search_path = eltar;

alter table chat_sparks add column if not exists wn integer not null default 0; -- сколько искр за игры сегодня
alter table chat_sparks add column if not exists wday date;
alter table chat_bonds add column if not exists an integer not null default 0;  -- сколько привязанности за дела сегодня
alter table chat_bonds add column if not exists aday date;

-- Искры за победу: не больше p_cap в день. Возвращает, сколько дали.
create or replace function c_spark_win(p_peer bigint, p_user bigint, p_n integer, p_day date, p_cap integer)
returns integer language plpgsql set search_path = eltar as $$
declare r chat_sparks; g integer;
begin
  insert into chat_sparks (peer_id, user_id, at) values (p_peer, p_user, now() - interval '1 hour') on conflict do nothing;
  select * into r from chat_sparks where peer_id = p_peer and user_id = p_user for update;
  g := greatest(0, least(p_n, p_cap - case when r.wday = p_day then r.wn else 0 end));
  if g > 0 then
    update chat_sparks set n = n + g, wn = case when wday = p_day then wn else 0 end + g, wday = p_day where peer_id = p_peer and user_id = p_user;
  end if;
  return g;
end $$;

-- Привязанность двоих за общее дело: не больше p_cap в день на пару.
create or replace function c_bond_act(p_peer bigint, p_u bigint, p_v bigint, p_xp integer, p_day date, p_cap integer)
returns integer language plpgsql set search_path = eltar as $$
declare r chat_bonds; g integer; x bigint := least(p_u, p_v); y bigint := greatest(p_u, p_v);
begin
  if p_u = p_v or x <= 0 then return 0; end if;
  insert into chat_bonds (peer_id, a, b) values (p_peer, x, y) on conflict do nothing;
  select * into r from chat_bonds where peer_id = p_peer and a = x and b = y for update;
  g := greatest(0, least(p_xp, p_cap - case when r.aday = p_day then r.an else 0 end));
  if g > 0 then
    update chat_bonds set xp = xp + g, an = case when aday = p_day then an else 0 end + g, aday = p_day, at = now() where peer_id = p_peer and a = x and b = y;
  end if;
  return g;
end $$;

do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'eltar' and p.proname in ('c_spark_win', 'c_bond_act')
  loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon, authenticated', f.sig); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f.sig); end if;
  end loop;
end $$;

reset search_path;
