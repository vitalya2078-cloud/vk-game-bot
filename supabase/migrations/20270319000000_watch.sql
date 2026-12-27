-- Чего нам не хватает: на какие команды в беседах отвечают другие боты. Кто и где писал, не храним: только команда и обезличенный ответ.
set search_path = eltar;
create table if not exists bot_watch (
  bot   bigint not null,
  cmd   text not null,              -- с «~»: бот написал сам, дальше начало текста
  n     integer not null default 1, -- сколько раз встретилась
  ok    integer not null default 0, -- сколько раз ответили и мы
  reply text not null default '',
  btn   text not null default '',
  at    timestamptz not null default now(),
  primary key (bot, cmd)
);
alter table bot_watch enable row level security;

-- Беседы и последнее известное сообщение: с него начинаем смотреть.
create or replace function g_watch_start() returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_object_agg(c.peer_id, coalesce((select max(k.cmid) from chat_cards k where k.peer_id = c.peer_id), 0)), '{}'::jsonb) from chats c;
$$;
create or replace function g_watch_add(p_list jsonb) returns void language sql set search_path = eltar as $$
  insert into bot_watch as w (bot, cmd, n, ok, reply, btn)
    select (x->>'bot')::bigint, left(x->>'cmd', 80), (x->>'n')::int, (x->>'ok')::int, left(x->>'reply', 400), left(x->>'btn', 200) from jsonb_array_elements(p_list) x
    where (select count(*) from bot_watch) < 5000
  on conflict (bot, cmd) do update set n = w.n + excluded.n, ok = w.ok + excluded.ok, at = now(), btn = case when w.btn = '' then excluded.btn else w.btn end;
$$;
create or replace function g_watch_list() returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(jsonb_build_object('bot', bot, 'cmd', cmd, 'n', n, 'ok', ok, 'reply', reply, 'btn', btn) order by n desc, cmd), '[]'::jsonb) from bot_watch;
$$;
create or replace function g_watch_clear() returns void language sql set search_path = eltar as $$ delete from bot_watch where true; $$;

do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'eltar' and p.proname in ('g_watch_start', 'g_watch_add', 'g_watch_list', 'g_watch_clear') loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon, authenticated', f.sig); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f.sig); end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'service_role') then grant all on bot_watch to service_role; end if;
end $$;
reset search_path;
