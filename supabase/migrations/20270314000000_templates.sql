-- Шаблоны настроек беседы: до 5 на человека, перенос по частям, отмена в течение суток.
set search_path = eltar;
create table if not exists chat_templates (
  id bigserial primary key, user_id bigint not null, name text not null, v jsonb not null, code text unique, at timestamptz not null default now()
);
create unique index if not exists chat_templates_name on chat_templates (user_id, lower(name));
alter table chat_templates enable row level security;
create table if not exists chat_tpl_undo (peer_id bigint primary key, v jsonb not null, at timestamptz not null);
alter table chat_tpl_undo enable row level security;

create or replace function c_tpl(p_user bigint, p_op text, p_x jsonb default '{}'::jsonb)
returns jsonb language plpgsql set search_path = eltar as $$
declare t chat_templates;
begin
  if p_op = 'save' then
    perform pg_advisory_xact_lock(p_user);
    update chat_templates set v = p_x -> 'v', name = p_x ->> 'name', at = now() where user_id = p_user and lower(name) = lower(p_x ->> 'name') returning * into t;
    if found then return jsonb_build_object('id', t.id, 'upd', true); end if;
    if (select count(*) from chat_templates where user_id = p_user) >= 5 then raise exception 'LIMIT'; end if;
    insert into chat_templates (user_id, name, v) values (p_user, p_x ->> 'name', p_x -> 'v') returning * into t;
    return jsonb_build_object('id', t.id, 'upd', false);
  elsif p_op = 'list' then
    return coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'at', at) order by id) from chat_templates where user_id = p_user), '[]'::jsonb);
  elsif p_op = 'get' then
    select * into t from chat_templates where user_id = p_user and id = (p_x ->> 'id')::bigint;
  elsif p_op = 'code' then
    select * into t from chat_templates where code = p_x ->> 'code';
  elsif p_op = 'share' then
    update chat_templates set code = coalesce(code, p_x ->> 'code') where user_id = p_user and id = (p_x ->> 'id')::bigint returning * into t;
  elsif p_op = 'drop' then
    delete from chat_templates where user_id = p_user and id = (p_x ->> 'id')::bigint returning * into t;
  else raise exception 'BAD_OP'; end if;
  if t.id is null then return null; end if;
  return jsonb_build_object('id', t.id, 'name', t.name, 'v', t.v, 'code', t.code, 'mine', t.user_id = p_user);
end $$;

-- что ещё есть в беседе, кроме её строки: заметки, автоответы, расписание, модераторы
create or replace function c_tpl_state(p_peer bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object(
    'notes', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'body', body, 'rank', rank) order by name) from chat_notes where peer_id = p_peer), '[]'::jsonb),
    'trig', coalesce((select jsonb_agg(jsonb_build_object('word', word, 'answer', answer) order by word) from chat_triggers where peer_id = p_peer), '[]'::jsonb),
    'jobs', (select count(*) from chat_jobs where peer_id = p_peer),
    'mods', (select count(*) from chat_members where peer_id = p_peer and role >= 1));
$$;

create or replace function c_tpl_put(p_peer bigint, p_cols jsonb, p_ext jsonb)
returns void language plpgsql set search_path = eltar as $$
begin
  update chats set
    welcome = case when p_cols ? 'welcome' then p_cols ->> 'welcome' else welcome end,
    antilink = coalesce((p_cols ->> 'antilink')::boolean, antilink), antimat = coalesce((p_cols ->> 'antimat')::boolean, antimat),
    antiflood = coalesce((p_cols ->> 'antiflood')::boolean, antiflood), captcha = coalesce((p_cols ->> 'captcha')::boolean, captcha),
    antibots = coalesce((p_cols ->> 'antibots')::boolean, antibots), leave_kick = coalesce((p_cols ->> 'leave_kick')::boolean, leave_kick),
    warn_limit = coalesce((p_cols ->> 'warn_limit')::integer, warn_limit), access = coalesce(p_cols -> 'access', access),
    ext = jsonb_strip_nulls(ext || p_ext)
  where peer_id = p_peer;
end $$;

create or replace function c_tpl_apply(p_peer bigint, p_cols jsonb, p_ext jsonb, p_notes jsonb, p_trig jsonb, p_by bigint, p_now timestamptz)
returns jsonb language plpgsql set search_path = eltar as $$
declare c chats; v_n text[]; v_t text[];
begin
  insert into chats (peer_id) values (p_peer) on conflict do nothing;
  select * into c from chats where peer_id = p_peer for update;
  with a as (insert into chat_notes (peer_id, name, body, by, rank)
    select p_peer, x ->> 'name', x ->> 'body', p_by, coalesce((x ->> 'rank')::integer, 0) from jsonb_array_elements(p_notes) x
      where not exists (select 1 from chat_notes n where n.peer_id = p_peer and n.name = x ->> 'name')
      limit greatest(0, 100 - (select count(*) from chat_notes where peer_id = p_peer))
    on conflict do nothing returning name) select coalesce(array_agg(name), '{}') into v_n from a;
  with a as (insert into chat_triggers (peer_id, word, answer, by)
    select p_peer, x ->> 'word', x ->> 'answer', p_by from jsonb_array_elements(p_trig) x
      where not exists (select 1 from chat_triggers n where n.peer_id = p_peer and n.word = x ->> 'word')
      limit greatest(0, 100 - (select count(*) from chat_triggers where peer_id = p_peer))
    on conflict do nothing returning word) select coalesce(array_agg(word), '{}') into v_t from a;
  insert into chat_tpl_undo (peer_id, v, at) values (p_peer, jsonb_build_object(
    'cols', (select coalesce(jsonb_object_agg(k, to_jsonb(c) -> k), '{}'::jsonb) from jsonb_object_keys(p_cols) k),
    'ext', (select coalesce(jsonb_object_agg(k, c.ext -> k), '{}'::jsonb) from jsonb_object_keys(p_ext) k),
    'notes', to_jsonb(v_n), 'trig', to_jsonb(v_t)), p_now)
  on conflict (peer_id) do update set v = excluded.v, at = excluded.at;
  perform c_tpl_put(p_peer, p_cols, p_ext);
  update chats set trig_n = (select count(*) from chat_triggers where peer_id = p_peer) where peer_id = p_peer;
  return jsonb_build_object('notes', cardinality(v_n), 'trig', cardinality(v_t));
end $$;

create or replace function c_tpl_undo(p_peer bigint, p_at timestamptz, p_now timestamptz)
returns boolean language plpgsql set search_path = eltar as $$
declare u chat_tpl_undo;
begin
  delete from chat_tpl_undo where peer_id = p_peer and at = p_at and at > p_now - interval '1 day' returning * into u;
  if not found then return false; end if;
  perform c_tpl_put(p_peer, u.v -> 'cols', u.v -> 'ext');
  delete from chat_notes where peer_id = p_peer and name in (select jsonb_array_elements_text(u.v -> 'notes'));
  delete from chat_triggers where peer_id = p_peer and word in (select jsonb_array_elements_text(u.v -> 'trig'));
  update chats set trig_n = (select count(*) from chat_triggers where peer_id = p_peer) where peer_id = p_peer;
  return true;
end $$;

do $$ declare f text; begin
  foreach f in array array['c_tpl(bigint,text,jsonb)', 'c_tpl_state(bigint)', 'c_tpl_put(bigint,jsonb,jsonb)', 'c_tpl_apply(bigint,jsonb,jsonb,jsonb,jsonb,bigint,timestamptz)', 'c_tpl_undo(bigint,timestamptz,timestamptz)'] loop
    execute 'revoke all on function ' || f || ' from public';
    if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on function ' || f || ' from anon, authenticated'; end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute 'grant execute on function ' || f || ' to service_role'; end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant all on chat_templates, chat_tpl_undo to service_role; grant usage, select on sequence chat_templates_id_seq to service_role;
  end if;
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on chat_templates, chat_tpl_undo from anon, authenticated; end if;
end $$;
reset search_path;
