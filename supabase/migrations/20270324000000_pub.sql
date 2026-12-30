-- Таверна и пруд: кто сколько выпил и сколько уточек собрал, счёт у каждой беседы свой.
set search_path = eltar;
create table if not exists chat_fun (
  peer_id bigint not null, user_id bigint not null, kind text not null,
  n bigint not null default 0, best integer not null default 0, x jsonb not null default '{}', at timestamptz,
  primary key (peer_id, user_id, kind)
);
alter table chat_fun enable row level security;
create index if not exists chat_fun_top on chat_fun (peer_id, kind, n desc);
-- p_n: сколько добавить; p_x: какой вид прибавить в коллекцию; p_gap: перерыв в минутах. wait - сколько секунд ещё ждать.
create or replace function c_fun_go(p_peer bigint, p_user bigint, p_kind text, p_n integer, p_x text, p_gap integer, p_now timestamptz)
returns jsonb language plpgsql set search_path = eltar as $$
declare r chat_fun;
begin
  insert into chat_fun (peer_id, user_id, kind) values (p_peer, p_user, p_kind) on conflict do nothing;
  select * into r from chat_fun where peer_id = p_peer and user_id = p_user and kind = p_kind for update;
  if r.at is not null and r.at + make_interval(mins => p_gap) > p_now then
    return jsonb_build_object('wait', ceil(extract(epoch from r.at + make_interval(mins => p_gap) - p_now))::int, 'n', r.n);
  end if;
  update chat_fun set n = n + p_n, best = greatest(best, p_n), at = p_now,
    x = case when p_x is null then x else x || jsonb_build_object(p_x, coalesce((x->>p_x)::int, 0) + p_n) end
    where peer_id = p_peer and user_id = p_user and kind = p_kind returning * into r;
  return jsonb_build_object('wait', 0, 'n', r.n, 'best', r.best, 'x', r.x);
end $$;
create or replace function c_fun_top(p_peer bigint, p_user bigint, p_kind text, p_limit integer)
returns jsonb language sql stable set search_path = eltar as $$
  with t as (select user_id, n, row_number() over (order by n desc, at, user_id) place from chat_fun where peer_id = p_peer and kind = p_kind and n > 0 and not ghost(user_id)),
  me as (select * from chat_fun where peer_id = p_peer and kind = p_kind and user_id = p_user)
  select jsonb_build_object(
    'list', coalesce((select jsonb_agg(jsonb_build_object('u', user_id, 'n', n) order by place) from t where place <= p_limit), '[]'::jsonb),
    'people', (select count(*) from t), 'all', (select coalesce(sum(n), 0) from t),
    'place', (select place from t where user_id = p_user), 'n', coalesce((select n from me), 0), 'best', coalesce((select best from me), 0),
    'x', coalesce((select x from me), '{}'::jsonb), 'at', (select at from me));
$$;
do $$
declare f record;
begin
  for f in select p.oid::regprocedure sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'eltar' and p.proname in ('c_fun_go', 'c_fun_top') loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon, authenticated', f.sig); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f.sig); end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on chat_fun from anon, authenticated'; end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then execute 'grant select, insert, update, delete on chat_fun to service_role'; end if;
end $$;
reset search_path;
