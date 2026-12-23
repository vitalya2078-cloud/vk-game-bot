-- Сага: позвать, когда выйдет глава, и сводка владельцу.
set search_path = eltar;
alter table me add column if not exists ring timestamptz;
create index if not exists me_ring on me (ring) where ring is not null;
create or replace function g_me_ring(p_user bigint, p_at timestamptz)
returns void language sql set search_path = eltar as $$ update me set ring = p_at where user_id = p_user; $$;
-- Кого пора звать: сразу снимаем отметку, чтобы не позвать дважды.
create or replace function g_me_rings(p_now timestamptz, p_limit integer)
returns jsonb language sql set search_path = eltar as $$
  with x as (update me set ring = null where user_id in (
    select user_id from me where ring <= p_now order by ring limit p_limit for update skip locked) returning user_id)
  select coalesce(jsonb_agg(user_id), '[]'::jsonb) from x;
$$;
create or replace function g_me_saga()
returns jsonb language sql stable set search_path = eltar as $$
  with s as (select data->'sg' as g, at from me where data ? 'sg')
  select jsonb_build_object(
    'all', (select count(*) from s),
    'fin', (select count(*) from s where jsonb_array_length(g->'ends') > 0),
    'ch', (select coalesce(jsonb_object_agg(k, n), '{}'::jsonb) from (select k, count(*) n from s, jsonb_object_keys(g->'sv') k group by k) q),
    'stop', (select coalesce(jsonb_agg(jsonb_build_object('at', a, 'n', n) order by n desc), '[]'::jsonb) from (select g->>'at' a, count(*) n from s where at < now() - interval '2 days' and jsonb_array_length(g->'ends') = 0 group by 1 order by 2 desc limit 5) q),
    'ends', (select coalesce(jsonb_object_agg(e, n), '{}'::jsonb) from (select e, count(*) n from s, jsonb_array_elements_text(g->'ends') e group by e) q));
$$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'eltar' and p.proname in ('g_me_ring', 'g_me_rings', 'g_me_saga')
  loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon, authenticated', f.sig); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f.sig); end if;
  end loop;
end $$;
reset search_path;
