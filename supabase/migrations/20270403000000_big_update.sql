-- Большое обновление 1.01.2027: счётчик разделов в личке, сундук в беседе, Лига бесед, фонари, выдача титула.
set search_path = eltar;

-- Сколько раз за день нажимали каждый раздел в личке. Без людей: только день, код кнопки и число.
create table if not exists dm_uses (day date not null, a text not null, n integer not null default 0, primary key (day, a));
alter table dm_uses enable row level security;
-- p_list: [{day, a, n}] - бот копит нажатия в памяти и присылает пачкой.
create or replace function g_dm_use(p_list jsonb)
returns void language sql set search_path = eltar as $$
  insert into dm_uses (day, a, n)
  select (x->>'day')::date, left(x->>'a', 12), sum((x->>'n')::int) from jsonb_array_elements(p_list) x group by 1, 2
  on conflict (day, a) do update set n = dm_uses.n + excluded.n;
$$;

-- Сундук: за жизнь в беседах человеку падают находки. n - лежат и ждут героя, got - уже забраны,
-- dn - засчитанных сообщений за день day, told - при каком n Эль последний раз сказал о сундуке.
create table if not exists chat_chest (
  user_id bigint primary key, n integer not null default 0, got integer not null default 0,
  day date, dn integer not null default 0, told integer not null default 0
);
alter table chat_chest enable row level security;
-- p_marks: на каком по счёту сообщении за день падает находка, массив JSON (например [10,30,60]).
create or replace function c_chest_msg(p_user bigint, p_day date, p_marks jsonb)
returns jsonb language plpgsql set search_path = eltar as $$
declare r chat_chest; d integer; v_drop boolean;
begin
  if p_user <= 0 or ghost(p_user) then return jsonb_build_object('drop', false, 'n', 0, 'told', 0); end if;
  insert into chat_chest (user_id) values (p_user) on conflict do nothing;
  select * into r from chat_chest where user_id = p_user for update;
  d := case when r.day = p_day then r.dn else 0 end + 1;
  v_drop := p_marks @> to_jsonb(d);
  -- больше 30 находок сундук не держит: копить годами смысла нет
  update chat_chest set day = p_day, dn = d, n = least(n + case when v_drop then 1 else 0 end, 30) where user_id = p_user returning * into r;
  return jsonb_build_object('drop', v_drop, 'n', r.n, 'told', r.told);
end $$;
-- Забрать всё из сундука: сколько находок было.
create or replace function c_chest_take(p_user bigint)
returns integer language plpgsql set search_path = eltar as $$
declare k integer;
begin
  select n into k from chat_chest where user_id = p_user for update;
  if coalesce(k, 0) <= 0 then return 0; end if;
  update chat_chest set got = got + k, n = 0, told = 0 where user_id = p_user;
  return k;
end $$;
create or replace function c_chest_told(p_user bigint, p_n integer)
returns void language sql set search_path = eltar as $$
  update chat_chest set told = p_n where user_id = p_user;
$$;
create or replace function c_chest_get(p_user bigint)
returns integer language sql stable set search_path = eltar as $$
  select coalesce((select n from chat_chest where user_id = p_user), 0);
$$;

-- Лига бесед: очки беседы за дни p_from..p_to = сообщения тех, кто писал в ней хотя бы 2 разных дня (накрутка одним днём не идёт).
-- В Лиге беседы, где таких людей хотя бы 3: вдвоём сообщения не накрутить. Скрытые из рейтинга и покинутые беседы не участвуют, создатель не считается.
create or replace function c_league(p_from date, p_to date, p_limit integer)
returns jsonb language sql stable set search_path = eltar as $$
  with w as (
    select peer_id, user_id, count(distinct day) d, sum(msgs) m from chat_activity
    where day between p_from and p_to and user_id > 0 and msgs > 0 and not ghost(user_id) group by 1, 2
  ), s as (
    select peer_id, sum(m) filter (where d >= 2) score, count(*) filter (where d >= 2) people from w group by 1
  )
  select coalesce(jsonb_agg(jsonb_build_object('peer', x.peer_id, 'title', x.title, 'score', x.score, 'people', x.people) order by x.score desc, x.peer_id), '[]'::jsonb)
  from (
    select s.peer_id, c.title, s.score, s.people from s join chats c on c.peer_id = s.peer_id
    where coalesce(s.score, 0) > 0 and s.people >= 3 and not coalesce(c.hidden, false) and coalesce(c.ext->>'gone', '') <> 'true'
    order by s.score desc, s.peer_id limit p_limit
  ) x;
$$;
-- Казна беседы: награда победителю Лиги.
create or replace function c_league_pay(p_peer bigint, p_gold integer)
returns void language sql set search_path = eltar as $$
  update chats set bank_gold = bank_gold + p_gold where peer_id = p_peer;
$$;

-- Фонари: кто помогал зажигать. days - в скольких днях человек был среди зажигавших, last - последний такой день.
create table if not exists lamp_days (user_id bigint primary key, days integer not null default 0, last date);
alter table lamp_days enable row level security;
-- Отметить зажигавших за день p_day: писали в беседах не меньше p_min сообщений или заходили в игру в личке.
-- Повторный вызов за тот же день людей не удваивает. Возвращает, сколько человек зажигало в этот день.
create or replace function g_lamp_day(p_day date, p_min integer)
returns integer language plpgsql set search_path = eltar as $$
declare k integer;
begin
  with who as (
    select user_id from chat_activity where day = p_day and user_id > 0 group by user_id having sum(msgs) >= p_min
    union select player_id from visits where day = p_day
  ), ok as (select user_id from who where not ghost(user_id) and (user_id < 1999000000 or user_id >= 2000000000))
  insert into lamp_days (user_id, days, last) select user_id, 1, p_day from ok
  on conflict (user_id) do update set days = lamp_days.days + 1, last = p_day where lamp_days.last is distinct from p_day;
  select count(*) into k from lamp_days where last = p_day;
  return k;
end $$;
create or replace function g_lamp_me(p_user bigint)
returns integer language sql stable set search_path = eltar as $$
  select coalesce((select days from lamp_days where user_id = p_user), 0);
$$;
-- Героям, кто зажигал не меньше p_need дней, - титул p_code. Возвращает, кому выдан впервые.
create or replace function g_lamp_titles(p_need integer, p_code text)
returns bigint[] language plpgsql set search_path = eltar as $$
declare ids bigint[];
begin
  with t as (
    update players p set data = jsonb_set(p.data, '{xt}', coalesce(p.data->'xt', '[]'::jsonb) || to_jsonb(p_code)), version = p.version + 1
    from lamp_days l where l.user_id = p.id and l.days >= p_need and not p.banned
      and not coalesce(p.data->'xt', '[]'::jsonb) ? p_code
    returning p.id
  ) select coalesce(array_agg(id), '{}') into ids from t;
  return ids;
end $$;

-- Титул одному герою (Вестник за ожившую беседу). true - выдан впервые.
create or replace function g_title_add(p_id bigint, p_code text)
returns boolean language plpgsql set search_path = eltar as $$
begin
  update players set data = jsonb_set(data, '{xt}', coalesce(data->'xt', '[]'::jsonb) || to_jsonb(p_code)), version = version + 1
  where id = p_id and not coalesce(data->'xt', '[]'::jsonb) ? p_code;
  return found;
end $$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'eltar' and p.proname in ('g_dm_use', 'c_chest_msg', 'c_chest_take', 'c_chest_told', 'c_chest_get', 'c_league', 'c_league_pay',
                                                       'g_lamp_day', 'g_lamp_me', 'g_lamp_titles', 'g_title_add') loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon, authenticated', f.sig); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f.sig); end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on dm_uses, chat_chest, lamp_days from anon, authenticated'; end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then execute 'grant select, insert, update, delete on dm_uses, chat_chest, lamp_days to service_role'; end if;
end $$;
reset search_path;
select eltar.mirror();
