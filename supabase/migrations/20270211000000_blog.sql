-- Блог на сайте: просмотры и оценки. Ответы в комментариях группы: норма на человека в день.
set search_path = eltar;

create table if not exists blog_posts (slug text primary key check (slug ~ '^[a-z0-9-]{2,40}$'), at timestamptz not null default now());
-- who - случайный код браузера, ip - отпечаток с солью на день: сам адрес не храним
create table if not exists blog_seen (
  slug text not null references blog_posts (slug) on delete cascade,
  who text not null, v smallint not null default 0 check (v in (-1, 0, 1)), ip text, at timestamptz not null default now(),
  primary key (slug, who)
);
create index if not exists blog_seen_ip on blog_seen (ip, at);
create table if not exists wall_said (u bigint not null, d date not null, n integer not null default 0, primary key (u, d));
alter table blog_posts enable row level security;
alter table blog_seen enable row level security;
alter table wall_said enable row level security;

create or replace function g_blog(p_slugs jsonb, p_who text) returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_object_agg(p.slug, jsonb_build_object('s', x.s, 'l', x.l, 'd', x.d, 'me', x.me)), '{}'::jsonb)
  from blog_posts p cross join lateral (
    select count(*) s, count(*) filter (where v = 1) l, count(*) filter (where v = -1) d, coalesce(max(v) filter (where who = p_who), 0) me
    from blog_seen b where b.slug = p.slug) x
  where p.slug in (select jsonb_array_elements_text(p_slugs));
$$;

-- просмотр (p_v null) или оценка: 1, -1, 0 - снять. Новых читателей с одного адреса в сутки не больше p_max
create or replace function g_blog_see(p_slug text, p_who text, p_ip text, p_v integer, p_max integer) returns boolean language plpgsql set search_path = eltar as $$
begin
  if not exists (select 1 from blog_posts where slug = p_slug) then return false; end if;
  if exists (select 1 from blog_seen where slug = p_slug and who = p_who) then
    if p_v is not null then update blog_seen set v = p_v where slug = p_slug and who = p_who and v <> p_v; end if;
    return true;
  end if;
  if (select count(*) from blog_seen where ip = p_ip and slug = p_slug and at > now() - interval '1 day') >= p_max then return false; end if;
  insert into blog_seen (slug, who, v, ip) values (p_slug, p_who, coalesce(p_v, 0), p_ip) on conflict (slug, who) do nothing;
  update blog_seen set ip = null where ip is not null and at < now() - interval '2 days';
  return true;
end $$;

-- можно ли ещё ответить человеку сегодня
create or replace function g_wall_take(p_u bigint, p_d date, p_max integer) returns boolean language plpgsql set search_path = eltar as $$
declare r integer;
begin
  insert into wall_said (u, d, n) values (p_u, p_d, 1) on conflict (u, d) do update set n = wall_said.n + 1 where wall_said.n < p_max returning n into r;
  if r = 1 then delete from wall_said where d < p_d - 2; end if;
  return r is not null;
end $$;

insert into blog_posts (slug) values ('sayt'), ('saga'), ('rp-deystviya'), ('bez-drak'), ('noviy-bereg'), ('yarmarka') on conflict do nothing;

do $$ declare f record; t text; begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'eltar' and p.proname in ('g_blog', 'g_blog_see', 'g_wall_take')
  loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon, authenticated', f.sig); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f.sig); end if;
  end loop;
  foreach t in array array['blog_posts', 'blog_seen', 'wall_said'] loop
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on %I from anon, authenticated', t); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant select, insert, update, delete on %I to service_role', t); end if;
  end loop;
end $$;

reset search_path;
