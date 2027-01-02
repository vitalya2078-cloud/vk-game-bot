-- Пять новинок (2.01.2027): приветы в беседе с искрами, смена класса игроком за кристаллы, питомец беседы растёт от разговоров
-- и игр и грустит, когда беседа молчит. Рывок до 5 уровня и карточка Лиги бесед обходятся без базы.
set search_path = eltar;

-- ---------- привет дня (greet.ts) ----------
create table if not exists chat_hello (
  peer_id bigint not null,
  user_id bigint not null,
  day     date not null,
  primary key (peer_id, user_id)
);
alter table chat_hello enable row level security;

-- Первый привет человека в беседе за день: -1 - сегодня уже был; иначе искры через общий дневной предел игр (c_spark_win).
create or replace function c_hello(p_peer bigint, p_user bigint, p_day date, p_n integer, p_cap integer)
returns integer language plpgsql set search_path = eltar as $$
begin
  if p_user <= 0 or p_peer <= 0 or ghost(p_user) then return -1; end if;
  insert into chat_hello (peer_id, user_id, day) values (p_peer, p_user, p_day)
    on conflict (peer_id, user_id) do update set day = excluded.day where chat_hello.day < excluded.day;
  if not found then return -1; end if;
  return c_spark_win(p_peer, p_user, p_n, p_day, p_cap);
end $$;

-- ---------- смена класса за кристаллы (classswap.ts) ----------
-- Кристаллы и класс меняются вместе; заново - умения (sk), легенда (lw), путь пробуждения - первый путь нового класса.
create or replace function g_class_buy(p_id bigint, p_cls text, p_price integer, p_aw text, p_at bigint)
returns jsonb language plpgsql set search_path = eltar as $$
declare p players;
begin
  if p_price < 0 then raise exception 'BAD_AMOUNT'; end if;
  select * into p from players where id = p_id for update;
  if not found then return '{"ok":false,"reason":"hero"}'::jsonb; end if;
  if p.banned then raise exception 'BANNED'; end if;
  if p.cls = p_cls then return '{"ok":false,"reason":"same"}'::jsonb; end if;
  if coalesce(jsonb_typeof(p.data->'battle'), 'null') <> 'null' then return '{"ok":false,"reason":"battle"}'::jsonb; end if;
  if p.gems < p_price then return jsonb_build_object('ok', false, 'reason', 'gems', 'have', p.gems); end if;
  update players set cls = p_cls, gems = gems - p_price, version = version + 1,
    data = (data - 'sk' - 'lw')
      || case when data ? 'aw' and p_aw <> '' then jsonb_build_object('aw', p_aw) else '{}'::jsonb end
      || jsonb_build_object('ccl', jsonb_build_object('t', p_at, 'f', p.cls, 'n', coalesce((data #>> '{ccl,n}')::int, 0) + 1))
  where id = p_id returning * into p;
  return jsonb_build_object('ok', true, 'p', to_jsonb(p));
end $$;

-- ---------- питомец беседы (chatpet.ts) ----------
-- mx - очки роста от разговоров и игр (бот переводит их в опыт по 10 за единицу), md/mn - счёт сообщений за день, seen - последнее.
alter table chat_pets add column if not exists mx integer not null default 0;
alter table chat_pets add column if not exists md date;
alter table chat_pets add column if not exists mn integer not null default 0;
alter table chat_pets add column if not exists seen timestamptz;

-- Засчитанное сообщение: сундук, шаг дороги беседы (если p_road) и рост питомца одним обращением. Замена c_pulse.
create or replace function c_pulse_pet(p_user bigint, p_peer bigint, p_day date, p_marks jsonb, p_week integer, p_cap integer, p_need jsonb, p_road boolean, p_pcap integer, p_now timestamptz)
returns jsonb language plpgsql set search_path = eltar as $$
declare r chat_chest; d integer; v_drop boolean; rd chat_road; w chat_road_walk; was integer; v_stop integer; v_reached integer; v_fork text;
  v_seen timestamptz; v_lvl integer; v_state jsonb; v_pet jsonb;
begin
  if p_user <= 0 or ghost(p_user) then return jsonb_build_object('drop', false, 'n', 0, 'told', 0); end if;
  insert into chat_chest (user_id) values (p_user) on conflict do nothing;
  select * into r from chat_chest where user_id = p_user for update;
  d := case when r.day = p_day then r.dn else 0 end + 1;
  v_drop := p_marks @> to_jsonb(d);
  update chat_chest set day = p_day, dn = d, n = least(n + case when v_drop then 1 else 0 end, 30) where user_id = p_user returning * into r;
  if coalesce(p_peer, 0) > 0 and p_road then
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
  -- питомец растёт только в беседе, где его уже завели (открыли «питомец»)
  if coalesce(p_peer, 0) > 0 then
    select seen into v_seen from chat_pets where peer_id = p_peer for update;
    if found then
      update chat_pets set seen = p_now, md = p_day, mn = case when md = p_day then mn else 0 end + 1,
        mx = mx + case when (case when md = p_day then mn else 0 end) < p_pcap then 1 else 0 end
      where peer_id = p_peer returning lvl, state into v_lvl, v_state;
      if v_seen is not null and v_seen < p_now - interval '1 day' then
        v_pet := jsonb_build_object('gap', extract(epoch from p_now - v_seen)::bigint, 'lvl', v_lvl, 'n', v_state->>'n', 'k', v_state->>'k');
      end if;
    end if;
  end if;
  return jsonb_build_object('drop', v_drop, 'n', r.n, 'told', r.told, 'stop', v_reached, 'fork', v_fork, 'steps', coalesce(rd.steps, 0), 'pet', v_pet);
end $$;

-- Искры за победу в игре беседы (как было) и +3 очка роста питомцу этой беседы, если искры дали.
create or replace function c_spark_win(p_peer bigint, p_user bigint, p_n integer, p_day date, p_cap integer)
returns integer language plpgsql set search_path = eltar as $$
declare r chat_sparks; g integer;
begin
  insert into chat_sparks (peer_id, user_id, at) values (p_peer, p_user, now() - interval '1 hour') on conflict do nothing;
  select * into r from chat_sparks where peer_id = p_peer and user_id = p_user for update;
  g := greatest(0, least(p_n, p_cap - case when r.wday = p_day then r.wn else 0 end));
  if g > 0 then
    update chat_sparks set n = n + g, wn = case when wday = p_day then wn else 0 end + g, wday = p_day where peer_id = p_peer and user_id = p_user;
    update chat_pets set mx = mx + 3 where peer_id = p_peer;
  end if;
  return g;
end $$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'eltar' and p.proname in ('c_hello', 'g_class_buy', 'c_pulse_pet', 'c_spark_win') loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon, authenticated', f.sig); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f.sig); end if;
  end loop;
end $$;
reset search_path;
select eltar.mirror();
