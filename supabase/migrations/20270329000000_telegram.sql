-- Зеркало в Телеграме. Люди и группы Телеграма живут в базе под своими внутренними номерами: номера Телеграма
-- совпадают с номерами страниц ВК и залезают в номера бесед. Люди - с 1 900 000 000, группы - с 50 000 000 000 (peers.ts).
create sequence if not exists eltar.tg_user_seq;
create sequence if not exists eltar.tg_chat_seq;
create table if not exists eltar.tg_ids (
  id bigint primary key,
  tg bigint not null unique,
  chat boolean not null default false,
  name text not null default '',
  login text,
  kb jsonb,
  at timestamptz not null default now()
);
create index if not exists tg_ids_login on eltar.tg_ids (lower(login)) where login is not null;
-- кто в группе: списка участников Телеграм ботам не даёт
create table if not exists eltar.tg_members (
  chat bigint not null, user_id bigint not null, joined timestamptz not null default now(), primary key (chat, user_id)
);
-- данные кнопок длиннее 64 байт
create table if not exists eltar.tg_buttons (k text primary key, p text not null, at date not null default eltar.msk_today());
alter table eltar.tg_ids enable row level security;
alter table eltar.tg_members enable row level security;
alter table eltar.tg_buttons enable row level security;

-- [{tg, chat, name, login}] -> [{tg, id}]; имя пустое - не меняем
create or replace function eltar.t_in(p_list jsonb) returns jsonb
language plpgsql set search_path = eltar as $$
declare x jsonb; r jsonb := '[]'; v bigint; c boolean; n text; l text;
begin
  for x in select * from jsonb_array_elements(p_list) loop
    c := coalesce((x->>'chat')::boolean, false); n := coalesce(x->>'name', ''); l := nullif(x->>'login', '');
    select id into v from tg_ids where tg = (x->>'tg')::bigint;
    if v is null then
      insert into tg_ids (id, tg, chat, name, login)
      values (case when c then 50000000000 + nextval('tg_chat_seq') else 1900000000 + nextval('tg_user_seq') end, (x->>'tg')::bigint, c, n, l)
      on conflict (tg) do update set name = excluded.name returning id into v;
    elsif n <> '' then
      update tg_ids set name = n, login = l where id = v and (name <> n or login is distinct from l);
    end if;
    r := r || jsonb_build_object('tg', (x->>'tg')::bigint, 'id', v);
  end loop;
  return r;
end $$;

create or replace function eltar.t_out(p_ids jsonb) returns jsonb
language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'tg', t.tg, 'name', t.name, 'login', t.login)), '[]'::jsonb)
  from tg_ids t where t.id in (select x::bigint from jsonb_array_elements_text(p_ids) x);
$$;

create or replace function eltar.t_find(p_login text) returns jsonb
language sql stable set search_path = eltar as $$
  select to_jsonb(id) from tg_ids where not chat and lower(login) = lower(p_login) order by at desc limit 1;
$$;

-- группа стала супергруппой: номер в Телеграме новый, беседа прежняя
create or replace function eltar.t_move(p_from bigint, p_to bigint) returns jsonb
language plpgsql set search_path = eltar as $$
declare n int;
begin
  delete from tg_ids t where t.tg = p_to and t.chat and exists (select 1 from tg_ids where tg = p_from) and not exists (select 1 from chat_activity a where a.peer_id = t.id);
  update tg_ids set tg = p_to where tg = p_from and not exists (select 1 from tg_ids where tg = p_to);
  get diagnostics n = row_count;
  return to_jsonb(n);
end $$;

create or replace function eltar.t_kb(p_id bigint, p_kb jsonb) returns jsonb
language sql set search_path = eltar as $$
  update tg_ids set kb = p_kb where id = p_id and kb is distinct from p_kb returning to_jsonb(1);
$$;
create or replace function eltar.t_key(p_id bigint, p_label text) returns jsonb
language sql stable set search_path = eltar as $$
  select kb->p_label from tg_ids where id = p_id;
$$;

create or replace function eltar.t_seen(p_chat bigint, p_user bigint, p_in boolean) returns jsonb
language plpgsql set search_path = eltar as $$
begin
  if p_in then insert into tg_members (chat, user_id) values (p_chat, p_user) on conflict do nothing;
  else delete from tg_members where chat = p_chat and user_id = p_user; end if;
  return to_jsonb(1);
end $$;
create or replace function eltar.t_members(p_chat bigint) returns jsonb
language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', m.user_id, 'at', extract(epoch from m.joined)::bigint) order by m.joined, m.user_id), '[]'::jsonb) from tg_members m where m.chat = p_chat;
$$;

create or replace function eltar.t_btn_put(p_list jsonb) returns jsonb
language sql set search_path = eltar as $$
  with x as (
    insert into tg_buttons (k, p) select distinct on (b->>'k') b->>'k', b->>'p' from jsonb_array_elements(p_list) b
    on conflict (k) do update set at = eltar.msk_today() where tg_buttons.at < eltar.msk_today() returning 1)
  select to_jsonb(count(*)) from x;
$$;
create or replace function eltar.t_btn_get(p_k text) returns jsonb
language sql stable set search_path = eltar as $$ select to_jsonb(p) from tg_buttons where k = p_k; $$;

do $$ declare f text; r text; begin
  foreach f in array array['t_in(jsonb)', 't_out(jsonb)', 't_find(text)', 't_move(bigint,bigint)', 't_kb(bigint,jsonb)', 't_key(bigint,text)', 't_seen(bigint,bigint,boolean)', 't_members(bigint)', 't_btn_put(jsonb)', 't_btn_get(text)'] loop
    execute format('revoke all on function eltar.%s from public', f);
    foreach r in array array['anon', 'authenticated'] loop
      if exists (select 1 from pg_roles where rolname = r) then execute format('revoke all on function eltar.%s from %I', f, r); end if;
    end loop;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function eltar.%s to service_role', f); end if;
  end loop;
end $$;
