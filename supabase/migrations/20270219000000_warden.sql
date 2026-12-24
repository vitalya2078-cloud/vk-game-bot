-- Порядок без ручной работы: обжалование наказаний, беседы с расписанием уборки, награда года.
set search_path = eltar;

create table if not exists chat_appeals (
  id      bigserial primary key,
  peer_id bigint not null,
  user_id bigint not null,
  by_id   bigint not null default 0,      -- кто наказал, 0 - бот
  kind    text not null,                  -- mute, warn, kick, ban
  why     text not null default '',
  body    text,                           -- объяснение наказанного
  state   text not null default 'new',    -- new, sent, done
  ok      boolean,
  done_by bigint,
  at      timestamptz not null default now()
);
create index if not exists chat_appeals_at_idx on chat_appeals (at);
create index if not exists chat_appeals_peer_idx on chat_appeals (peer_id, user_id);
alter table chat_appeals enable row level security;

create or replace function c_apl_new(p_peer bigint, p_user bigint, p_by bigint, p_kind text, p_why text)
returns bigint language plpgsql set search_path = eltar as $$
declare r bigint;
begin
  delete from chat_appeals where at < now() - interval '30 days';
  insert into chat_appeals (peer_id, user_id, by_id, kind, why) values (p_peer, p_user, p_by, p_kind, left(coalesce(p_why, ''), 200)) returning id into r;
  return r;
end $$;
create or replace function c_apl_get(p_id bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select to_jsonb(a) from chat_appeals a where id = p_id and at > now() - interval '7 days';
$$;
-- Объяснение принимаем один раз, решение тоже: второе нажатие вернёт null.
create or replace function c_apl_send(p_id bigint, p_user bigint, p_body text)
returns jsonb language plpgsql set search_path = eltar as $$
declare a chat_appeals;
begin
  update chat_appeals set state = 'sent', body = left(p_body, 1000) where id = p_id and user_id = p_user and state = 'new' and at > now() - interval '7 days' returning * into a;
  return case when a.id is null then null else to_jsonb(a) end;
end $$;
create or replace function c_apl_done(p_id bigint, p_by bigint, p_ok boolean)
returns jsonb language plpgsql set search_path = eltar as $$
declare a chat_appeals;
begin
  update chat_appeals set state = 'done', ok = p_ok, done_by = p_by where id = p_id and state = 'sent' returning * into a;
  return case when a.id is null then null else to_jsonb(a) end;
end $$;

-- Беседы, где настроены чистка молчунов (sl) или возраст голосом (age).
create or replace function c_ward_chats()
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(jsonb_build_object('peer', peer_id, 'ext', jsonb_build_object('sl', ext->'sl', 'age', ext->'age')) order by peer_id), '[]'::jsonb)
  from chats where bot_admin and (ext ? 'sl' or ext ? 'age');
$$;

-- Самая частая награда беседы за срок.
create or replace function c_award_top(p_peer bigint, p_from timestamptz)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object('n', x->>'n', 'c', count(*)) from chat_members m, jsonb_array_elements(coalesce(m.awards, '[]'::jsonb)) x
  where m.peer_id = p_peer and (x->>'at')::timestamptz >= p_from group by x->>'n' order by count(*) desc, x->>'n' limit 1;
$$;

-- Перенос настроек знает о новых.
create or replace function c_chat_copy(p_from bigint, p_to bigint)
returns jsonb language plpgsql set search_path = eltar as $$
declare s chats; v_n integer; v_t integer;
  keys text[] := array['aliases','off','words','rnames','letters','weekly','rp18','rpall','rpnk','kbAll','anon','lv','bg','raid','wmin','lim','lb','pfx','nm','card','qd','pg','bdg','act','fl','ld','apl','age','sl','rpb'];
begin
  if p_from = p_to then raise exception 'SELF'; end if;
  select * into s from chats where peer_id = p_from;
  if not found then raise exception 'NOT_FOUND'; end if;
  insert into chats (peer_id) values (p_to) on conflict do nothing;
  update chats set welcome = s.welcome, rules = s.rules, antilink = s.antilink, antimat = s.antimat, antiflood = s.antiflood, captcha = s.captcha,
    antibots = s.antibots, leave_kick = s.leave_kick, access = s.access, warn_limit = s.warn_limit,
    ext = (ext - keys) || (select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) from jsonb_each(s.ext) e(k, v) where k = any(keys))
  where peer_id = p_to;
  insert into chat_notes (peer_id, name, body, by, rank)
    select p_to, name, body, by, rank from chat_notes where peer_id = p_from order by name
      limit greatest(0, 100 - (select count(*) from chat_notes where peer_id = p_to))
    on conflict (peer_id, name) do nothing;
  get diagnostics v_n = row_count;
  insert into chat_triggers (peer_id, word, answer, by)
    select p_to, word, answer, by from chat_triggers where peer_id = p_from order by word
      limit greatest(0, 100 - (select count(*) from chat_triggers where peer_id = p_to))
    on conflict do nothing;
  get diagnostics v_t = row_count;
  update chats set trig_n = (select count(*) from chat_triggers where peer_id = p_to) where peer_id = p_to;
  return jsonb_build_object('notes', v_n, 'trig', v_t);
end $$;

do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'eltar' and p.proname in ('c_apl_new', 'c_apl_get', 'c_apl_send', 'c_apl_done', 'c_ward_chats', 'c_award_top')
  loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon, authenticated', f.sig); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f.sig); end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on chat_appeals from anon, authenticated; end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select, insert, update, delete on chat_appeals to service_role;
    grant usage, select on sequence chat_appeals_id_seq to service_role;
  end if;
end $$;

reset search_path;
