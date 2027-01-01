-- Первая награда за беседу (1.01.2027, выбор владельца «Награда за беседу»): через пару дней после добавления бота,
-- когда в беседе писали несколько разных людей (героем быть не нужно). Прежние награды (неделя, герои) не меняются.
set search_path = eltar;
alter table chat_invites add column if not exists start_at timestamptz;
-- человек засчитывается одной беседе: одна и та же компания не приносит награду за каждую новую беседу
create table if not exists chat_start_people (
  user_id bigint primary key,
  peer_id bigint not null
);
alter table chat_start_people enable row level security;

create or replace function g_chat_start(p_people integer, p_days integer, p_msgs integer, p_gems integer, p_max integer)
returns jsonb language plpgsql set search_path = eltar as $$
declare c record; ids bigint[]; d0 date; r jsonb := '[]'::jsonb;
begin
  for c in select i.*, h.title from chat_invites i join chats h on h.peer_id = i.peer_id
           where i.start_at is null and i.at > now() - interval '60 days' and coalesce(h.ext->>'gone', '') <> 'true'
             and exists (select 1 from players p where p.id = i.by_id and not p.banned)
           order by i.at for update of i skip locked loop
    continue when (select count(*) from chat_invites z where z.by_id = c.by_id and z.start_at > now() - interval '30 days') >= p_max;
    d0 := (c.at at time zone 'Europe/Moscow')::date;
    continue when (select coalesce(sum(a.msgs), 0) from chat_activity a where a.peer_id = c.peer_id and a.day >= d0 and a.user_id <> c.by_id) < p_msgs;
    select array_agg(x.user_id) into ids from (
      select a.user_id from chat_activity a
      where a.peer_id = c.peer_id and a.user_id <> c.by_id and a.user_id > 0 and a.msgs > 0 and a.day >= d0
        and not exists (select 1 from chat_start_people q where q.user_id = a.user_id)
      group by a.user_id having count(distinct a.day) >= p_days
    ) x;
    continue when coalesce(array_length(ids, 1), 0) < p_people;
    insert into chat_start_people (user_id, peer_id) select unnest(ids), c.peer_id on conflict do nothing;
    update chat_invites set start_at = now() where peer_id = c.peer_id;
    update players set gems = gems + p_gems, version = version + 1 where id = c.by_id;
    r := r || jsonb_build_object('peer', c.peer_id, 'by', c.by_id, 'people', array_length(ids, 1), 'title', c.title);
  end loop;
  return r;
end $$;

do $$
declare f record;
begin
  execute 'revoke all on table chat_start_people from public';
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on table chat_start_people from anon, authenticated'; end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then execute 'grant all on table chat_start_people to service_role'; end if;
  for f in select p.oid::regprocedure sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'eltar' and p.proname in ('g_chat_start') loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon, authenticated', f.sig); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f.sig); end if;
  end loop;
end $$;
reset search_path;
select eltar.mirror();
