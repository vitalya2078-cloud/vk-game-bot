-- Обновление бесед 1.01.2027: «Дорога беседы» (неделя пути по стоянкам) и «Тайное слово дня».
set search_path = eltar;

-- Дорога беседы на неделю week (номер недели с понедельника МСК). steps - шагов за неделю, stop - сколько стоянок пройдено,
-- fork - выбранная развилка до следующей стоянки ('h' луга, 'o' скалы), done - дошли до конца, first - первой из бесед за эту неделю.
create table if not exists chat_road (
  peer_id bigint primary key, week integer not null, stop integer not null default 0, steps integer not null default 0,
  fork text, done boolean not null default false, first boolean not null default false
);
alter table chat_road enable row level security;
-- Шаги человека в дороге беседы за неделю; day и dn - сколько шагов он сделал за день day (дневной предел).
create table if not exists chat_road_walk (
  peer_id bigint not null, week integer not null, user_id bigint not null, steps integer not null default 0,
  day date, dn integer not null default 0, primary key (peer_id, week, user_id)
);
alter table chat_road_walk enable row level security;
-- Тайное слово: кто первым написал слово дня в беседе.
create table if not exists chat_secret (peer_id bigint not null, day date not null, user_id bigint not null, word text not null, primary key (peer_id, day));
alter table chat_secret enable row level security;

-- Засчитанное сообщение в беседе: сундук (как c_chest_msg) и шаг дороги беседы - одним обращением к базе.
-- p_need - сколько всего шагов нужно до каждой стоянки (по возрастанию), p_cap - шагов в день у одного человека.
-- stop в ответе - номер стоянки, до которой дошли этим сообщением (иначе null), fork - развилка, выбранная до неё.
create or replace function c_pulse(p_user bigint, p_peer bigint, p_day date, p_marks jsonb, p_week integer, p_cap integer, p_need jsonb)
returns jsonb language plpgsql set search_path = eltar as $$
declare r chat_chest; d integer; v_drop boolean; rd chat_road; w chat_road_walk; was integer; v_stop integer; v_reached integer; v_fork text;
begin
  if p_user <= 0 or ghost(p_user) then return jsonb_build_object('drop', false, 'n', 0, 'told', 0); end if;
  insert into chat_chest (user_id) values (p_user) on conflict do nothing;
  select * into r from chat_chest where user_id = p_user for update;
  d := case when r.day = p_day then r.dn else 0 end + 1;
  v_drop := p_marks @> to_jsonb(d);
  update chat_chest set day = p_day, dn = d, n = least(n + case when v_drop then 1 else 0 end, 30) where user_id = p_user returning * into r;
  if coalesce(p_peer, 0) > 0 then
    insert into chat_road (peer_id, week) values (p_peer, p_week) on conflict do nothing;
    select * into rd from chat_road where peer_id = p_peer for update;
    if rd.week <> p_week then
      update chat_road set week = p_week, stop = 0, steps = 0, fork = null, done = false, first = false where peer_id = p_peer returning * into rd;
      delete from chat_road_walk where peer_id = p_peer and week < p_week - 4;
    end if;
    if not rd.done then
      insert into chat_road_walk (peer_id, week, user_id) values (p_peer, p_week, p_user) on conflict do nothing;
      select * into w from chat_road_walk where peer_id = p_peer and week = p_week and user_id = p_user for update;
      d := case when w.day = p_day then w.dn else 0 end;
      if d < p_cap then
        update chat_road_walk set day = p_day, dn = d + 1, steps = steps + 1 where peer_id = p_peer and week = p_week and user_id = p_user;
        was := rd.stop;
        select count(*) into v_stop from jsonb_array_elements(p_need) x where (x #>> '{}')::int <= rd.steps + 1;
        if v_stop > was then v_reached := v_stop; v_fork := rd.fork; end if;
        update chat_road set steps = steps + 1, stop = v_stop, done = v_stop >= jsonb_array_length(p_need),
          fork = case when v_stop > was then null else fork end
        where peer_id = p_peer returning * into rd;
      end if;
    end if;
  end if;
  return jsonb_build_object('drop', v_drop, 'n', r.n, 'told', r.told, 'stop', v_reached, 'fork', v_fork, 'steps', coalesce(rd.steps, 0));
end $$;

-- Дорога беседы этой недели: где беседа, развилка, сколько путников и кто шагал больше всех.
create or replace function c_road_view(p_peer bigint, p_week integer, p_top integer)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object(
    'stop', coalesce(r.stop, 0), 'steps', coalesce(r.steps, 0), 'fork', r.fork, 'done', coalesce(r.done, false), 'first', coalesce(r.first, false),
    'walkers', (select count(*) from chat_road_walk w where w.peer_id = p_peer and w.week = p_week and w.steps > 0),
    'top', coalesce((select jsonb_agg(jsonb_build_object('u', x.user_id, 'n', x.steps)) from (
      select user_id, steps from chat_road_walk w where w.peer_id = p_peer and w.week = p_week and w.steps > 0 order by steps desc, user_id limit p_top) x), '[]'::jsonb))
  from (select 1) o left join chat_road r on r.peer_id = p_peer and r.week = p_week;
$$;
-- Шаги одного человека в дороге беседы за неделю.
create or replace function c_road_me(p_peer bigint, p_week integer, p_user bigint)
returns integer language sql stable set search_path = eltar as $$
  select coalesce((select steps from chat_road_walk where peer_id = p_peer and week = p_week and user_id = p_user), 0);
$$;
-- Дороги всех бесед за неделю: скрытые из рейтинга и покинутые не показываем.
create or replace function c_road_list(p_week integer, p_limit integer)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(jsonb_build_object('peer', x.peer_id, 'title', x.title, 'stop', x.stop, 'steps', x.steps, 'done', x.done) order by x.steps desc, x.peer_id), '[]'::jsonb)
  from (
    select r.peer_id, c.title, r.stop, r.steps, r.done from chat_road r join chats c on c.peer_id = r.peer_id
    where r.week = p_week and r.steps > 0 and not coalesce(c.hidden, false) and coalesce(c.ext->>'gone', '') <> 'true'
    order by r.steps desc, r.peer_id limit p_limit
  ) x;
$$;
-- Выбрать развилку перед следующей стоянкой: только один раз и только на той стоянке, где она предложена.
create or replace function c_road_fork(p_peer bigint, p_week integer, p_stop integer, p_fork text)
returns boolean language plpgsql set search_path = eltar as $$
begin
  update chat_road set fork = p_fork where peer_id = p_peer and week = p_week and stop = p_stop and fork is null and not done;
  return found;
end $$;
-- Награда стоянки в казну беседы.
create or replace function c_road_pay(p_peer bigint, p_gold integer, p_ore integer, p_herb integer)
returns void language sql set search_path = eltar as $$
  update chats set bank_gold = bank_gold + p_gold, bank_ore = bank_ore + p_ore, bank_herb = bank_herb + p_herb where peer_id = p_peer;
$$;
-- Конец дороги: первая ли беседа дошла за эту неделю и кто из путников сделал не меньше p_min шагов.
create or replace function c_road_finish(p_peer bigint, p_week integer, p_min integer)
returns jsonb language plpgsql set search_path = eltar as $$
declare v_first boolean := false; ids bigint[];
begin
  if not exists (select 1 from chat_road where week = p_week and first) then
    update chat_road set first = true where peer_id = p_peer and week = p_week and done;
    v_first := found;
  end if;
  select coalesce(array_agg(user_id order by user_id), '{}') into ids from chat_road_walk
  where peer_id = p_peer and week = p_week and steps >= p_min and not ghost(user_id);
  return jsonb_build_object('first', v_first, 'ids', to_jsonb(ids));
end $$;
-- Находки в сундук сразу нескольким людям (сундук держит до 30).
-- p_users - массив номеров JSON.
create or replace function c_chest_add(p_users jsonb, p_n integer)
returns void language sql set search_path = eltar as $$
  insert into chat_chest (user_id, n) select distinct (x #>> '{}')::bigint, least(p_n, 30) from jsonb_array_elements(p_users) x where (x #>> '{}')::bigint > 0
  on conflict (user_id) do update set n = least(chat_chest.n + p_n, 30);
$$;

-- Тайное слово: 1 - этот человек нашёл слово первым, 0 - слово сегодня уже нашли, -1 - не в счёт (создатель, скрытый из топов).
create or replace function c_secret_claim(p_peer bigint, p_day date, p_user bigint, p_word text)
returns integer language plpgsql set search_path = eltar as $$
begin
  if p_user <= 0 or ghost(p_user) then return -1; end if;
  insert into chat_secret (peer_id, day, user_id, word) values (p_peer, p_day, p_user, p_word) on conflict do nothing;
  if found then return 1; end if;
  return 0;
end $$;
create or replace function c_secret_get(p_peer bigint, p_day date)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object('u', user_id, 'word', word) from chat_secret where peer_id = p_peer and day = p_day;
$$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'eltar' and p.proname in ('c_pulse', 'c_road_view', 'c_road_me', 'c_road_list', 'c_road_fork', 'c_road_pay', 'c_road_finish',
                                                       'c_chest_add', 'c_secret_claim', 'c_secret_get') loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon, authenticated', f.sig); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f.sig); end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on chat_road, chat_road_walk, chat_secret from anon, authenticated'; end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then execute 'grant select, insert, update, delete on chat_road, chat_road_walk, chat_secret to service_role'; end if;
end $$;
reset search_path;
select eltar.mirror();
