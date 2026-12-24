-- Искры за общение, уровни участников, бинго недели; подарки за искры; записки без подписи.
set search_path = eltar;

create table if not exists chat_sparks (
  peer_id bigint not null,
  user_id bigint not null,
  n       bigint not null default 0 check (n >= 0), -- кошелёк
  xp      bigint not null default 0,                -- опыт общения: только растёт
  day     date,
  got     integer not null default 0,               -- начислено за сообщения сегодня
  at      timestamptz not null default now(),
  primary key (peer_id, user_id)
);
create index if not exists chat_sparks_xp_idx on chat_sparks (peer_id, xp desc);
alter table chat_sparks enable row level security;

-- за прежнее общение: опыт по числу сообщений и немного искр на первые подарки
insert into chat_sparks (peer_id, user_id, n, xp, at)
select peer_id, user_id, least(msgs, 100), msgs, now() - interval '1 hour' from chat_members where msgs > 0
on conflict do nothing;

create table if not exists chat_bingo (
  peer_id bigint not null,
  week    integer not null,
  got     jsonb not null default '{}'::jsonb,  -- номер клетки → {"n": сколько, "u": [кто]}
  who     jsonb not null default '[]'::jsonb,  -- кто помогал
  rows    integer[] not null default '{}',     -- закрытые ряды
  primary key (peer_id, week)
);
alter table chat_bingo enable row level security;

-- Искра за сообщение: не чаще раза в минуту и не больше 50 в день.
create or replace function c_spark_msg(p_peer bigint, p_user bigint, p_now timestamptz)
returns jsonb language plpgsql set search_path = eltar as $$
declare r chat_sparks; d date := ((p_now at time zone 'UTC') + interval '3 hours')::date;
begin
  insert into chat_sparks (peer_id, user_id, at) values (p_peer, p_user, p_now - interval '1 hour') on conflict do nothing;
  update chat_sparks set n = n + 1, xp = xp + 1, at = p_now, day = d, got = case when day = d then got + 1 else 1 end
    where peer_id = p_peer and user_id = p_user and at <= p_now - interval '1 minute' and (day is distinct from d or got < 50)
    returning * into r;
  if not found then return null; end if;
  return jsonb_build_object('xp', r.xp, 'was', r.xp - 1);
end $$;

-- Начислить или снять искры. null - не хватает. p_xp - растёт ли опыт.
create or replace function c_spark_add(p_peer bigint, p_user bigint, p_n integer, p_xp integer default 0)
returns bigint language plpgsql set search_path = eltar as $$
declare v bigint;
begin
  insert into chat_sparks (peer_id, user_id, at) values (p_peer, p_user, now() - interval '1 hour') on conflict do nothing;
  update chat_sparks set n = n + p_n, xp = xp + greatest(0, p_xp) where peer_id = p_peer and user_id = p_user and n + p_n >= 0 returning n into v;
  return v;
end $$;

-- Подарки сразу многим: [{"u": кто, "n": сколько}].
create or replace function c_spark_many(p_peer bigint, p_list jsonb)
returns void language sql set search_path = eltar as $$
  insert into chat_sparks (peer_id, user_id, n, at)
  select p_peer, (x->>'u')::bigint, greatest(0, (x->>'n')::int), now() - interval '1 hour' from jsonb_array_elements(p_list) x
  on conflict (peer_id, user_id) do update set n = chat_sparks.n + excluded.n;
$$;

create or replace function c_spark_get(p_peer bigint, p_user bigint, p_day date)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object('n', coalesce(max(s.n), 0), 'xp', coalesce(max(s.xp), 0), 'got', coalesce(max(case when s.day = p_day then s.got else 0 end), 0),
    'place', (select count(*) + 1 from chat_sparks o where o.peer_id = p_peer and o.xp > coalesce(max(s.xp), 0)))
  from chat_sparks s where s.peer_id = p_peer and s.user_id = p_user;
$$;

create or replace function c_spark_top(p_peer bigint, p_limit integer)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(jsonb_build_object('u', user_id, 'xp', xp) order by xp desc), '[]'::jsonb)
  from (select user_id, xp from chat_sparks where peer_id = p_peer and xp > 0 order by xp desc limit p_limit) t;
$$;

-- Бинго: отметить клетки. Закрылся новый ряд - искры всем, кто помогал. null - рядов не прибавилось.
create or replace function c_bingo_hit(p_peer bigint, p_user bigint, p_week integer, p_hits integer[], p_need integer[], p_who boolean[])
returns jsonb language plpgsql set search_path = eltar as $$
declare r chat_bingo; i integer; cell jsonb; k integer; l integer[]; fresh integer[] := '{}'; v_done boolean := false; v_hit boolean := false; v_pay integer; x integer;
  all_rows constant integer[][] := array[[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
begin
  insert into chat_bingo (peer_id, week) values (p_peer, p_week) on conflict do nothing;
  select * into r from chat_bingo where peer_id = p_peer and week = p_week for update;
  foreach i in array p_hits loop
    cell := coalesce(r.got->(i::text), '{"n":0,"u":[]}'::jsonb);
    k := (cell->>'n')::int;
    if k >= p_need[i + 1] or (p_who[i + 1] and cell->'u' @> to_jsonb(p_user)) then continue; end if;
    v_hit := true;
    cell := jsonb_build_object('n', k + 1, 'u', case when cell->'u' @> to_jsonb(p_user) then cell->'u' else cell->'u' || to_jsonb(p_user) end);
    r.got := r.got || jsonb_build_object(i::text, cell);
    if k + 1 >= p_need[i + 1] then v_done := true; end if;
  end loop;
  if not v_hit then return null; end if;
  if not r.who @> to_jsonb(p_user) then r.who := r.who || to_jsonb(p_user); end if;
  if v_done then
    for x in 1..8 loop
      if not x = any(r.rows) then
        l := array[all_rows[x][1], all_rows[x][2], all_rows[x][3]];
        if (select bool_and(coalesce((r.got->(q::text)->>'n')::int, 0) >= p_need[q + 1]) from unnest(l) q) then fresh := fresh || x; end if;
      end if;
    end loop;
    r.rows := r.rows || fresh;
  end if;
  update chat_bingo set got = r.got, who = r.who, rows = r.rows where peer_id = p_peer and week = p_week;
  if cardinality(fresh) = 0 then return null; end if;
  v_pay := 15 * cardinality(fresh) + case when cardinality(r.rows) = 8 then 50 else 0 end;
  perform c_spark_add(p_peer, u::bigint, v_pay, 0) from jsonb_array_elements_text(r.who) u;
  return jsonb_build_object('fresh', cardinality(fresh), 'rows', cardinality(r.rows), 'pay', v_pay, 'who', jsonb_array_length(r.who));
end $$;

create or replace function c_bingo_get(p_peer bigint, p_week integer)
returns jsonb language sql stable set search_path = eltar as $$
  select to_jsonb(b) from chat_bingo b where peer_id = p_peer and week = p_week;
$$;

-- Счётчики сообщений: + искры и бинго. Старые вызовы с двумя параметрами работают как раньше.
drop function if exists c_on_message(bigint, bigint);
create or replace function c_on_message(p_peer bigint, p_user bigint, p_x jsonb default null) -- p_x: {spark, week, hits, need, who}
returns jsonb language plpgsql set search_path = eltar as $$
declare m chat_members; c chats; h integer; v_sp jsonb; v_bg jsonb;
begin
  insert into chats (peer_id) values (p_peer) on conflict do nothing;
  insert into chat_members (peer_id, user_id, msgs, last_msg_at, flood_ts, flood_n) values (p_peer, p_user, 1, now(), now(), 1)
  on conflict (peer_id, user_id) do update set msgs = chat_members.msgs + 1, last_msg_at = now(),
    flood_n = case when chat_members.flood_ts > now() - interval '10 seconds' then chat_members.flood_n + 1 else 1 end,
    flood_ts = case when chat_members.flood_ts > now() - interval '10 seconds' then chat_members.flood_ts else now() end
  returning * into m;
  if m.banned and m.ban_until is not null and m.ban_until <= now() then
    update chat_members set banned = false, ban_until = null where peer_id = p_peer and user_id = p_user returning * into m;
  end if;
  if m.ext ?| array['left_at', 'jn', 'jw'] then
    update chat_members set ext = ext - array['left_at', 'jn', 'jw'] where peer_id = p_peer and user_id = p_user returning * into m;
  end if;
  h := extract(hour from (now() at time zone 'UTC') + interval '3 hours');
  insert into chat_activity (peer_id, user_id, day, msgs, night, morn)
  values (p_peer, p_user, ((now() at time zone 'UTC') + interval '3 hours')::date, 1, (h < 5)::int, (h between 5 and 8)::int)
  on conflict (peer_id, day, user_id) do update set msgs = chat_activity.msgs + 1,
    night = chat_activity.night + excluded.night, morn = chat_activity.morn + excluded.morn;
  select * into c from chats where peer_id = p_peer;
  if not m.banned and (m.muted_until is null or m.muted_until <= now()) then
    if (p_x->>'spark')::boolean then v_sp := c_spark_msg(p_peer, p_user, now()); end if;
    if jsonb_array_length(coalesce(p_x->'hits', '[]'::jsonb)) > 0 then
      v_bg := c_bingo_hit(p_peer, p_user, (p_x->>'week')::int, array(select x::int from jsonb_array_elements_text(p_x->'hits') x),
        array(select x::int from jsonb_array_elements_text(p_x->'need') x), array(select x::boolean from jsonb_array_elements_text(p_x->'who') x));
    end if;
  end if;
  return jsonb_build_object(
    'muted', m.muted_until is not null and m.muted_until > now(),
    'muted_until', m.muted_until, 'banned', m.banned, 'role', m.role,
    'antilink', c.antilink, 'antimat', c.antimat, 'antiflood', c.antiflood, 'flood_n', m.flood_n,
    'trig', c.trig_n > 0,
    'cext', coalesce(c.ext, '{}'::jsonb),
    'immune', coalesce((m.ext->>'immune')::int, 0),
    'ignore', coalesce((m.ext->>'ignore_until')::timestamptz > now(), false),
    'aw', m.ext->>'aw', 'sp', v_sp, 'bg', v_bg,
    'quiz', exists (select 1 from chat_quiz q where q.peer_id = p_peer and q.winner is null
                    and q.started_at > now() - interval '120 seconds'),
    'captcha', exists (select 1 from chat_captcha k where k.peer_id = p_peer and k.user_id = p_user and k.until > now()));
end $$;

-- Подарок: p_pay - auto (искры, если хватает, иначе золото), spark или gold.
drop function if exists c_bond_gift(bigint, bigint, bigint, text, bigint, integer, date);
create or replace function c_bond_gift(p_peer bigint, p_from bigint, p_to bigint, p_gift text, p_cost bigint, p_xp integer, p_day date,
  p_pay text default 'gold', p_sparks integer default 0)
returns jsonb language plpgsql set search_path = eltar as $$
declare v_a bigint := least(p_from, p_to); v_b bigint := greatest(p_from, p_to); r chat_bonds; g bigint; s bigint; v_paid text := 'free';
begin
  if p_from = p_to then raise exception 'SELF'; end if;
  if p_cost < 0 or p_xp < 0 or p_sparks < 0 then raise exception 'BAD'; end if;
  insert into chat_bonds (peer_id, a, b) values (p_peer, v_a, v_b) on conflict do nothing;
  select * into r from chat_bonds where peer_id = p_peer and a = v_a and b = v_b for update;
  if p_cost = 0 then
    if (case when p_from = v_a then r.da else r.db end) = p_day then return '{"ok":false,"reason":"day"}'::jsonb; end if;
  else
    if p_pay <> 'gold' and p_sparks > 0 and c_spark_add(p_peer, p_from, -p_sparks, 0) is not null then v_paid := 'spark'; end if;
    if v_paid = 'free' and p_pay <> 'spark' then
      update players set gold = gold - p_cost, version = version + 1 where id = p_from and gold >= p_cost and not banned;
      if found then v_paid := 'gold'; end if;
    end if;
    if v_paid = 'free' then
      select gold into g from players where id = p_from;
      select n into s from chat_sparks where peer_id = p_peer and user_id = p_from;
      return jsonb_build_object('ok', false, 'reason', case when g is null then 'hero' else 'gold' end, 'gold', g, 'sparks', coalesce(s, 0));
    end if;
  end if;
  update chat_bonds set xp = xp + p_xp, at = now(),
    da = case when p_cost = 0 and p_from = v_a then p_day else da end,
    db = case when p_cost = 0 and p_from = v_b then p_day else db end
  where peer_id = p_peer and a = v_a and b = v_b;
  insert into chat_gifts (peer_id, user_id, gift) values (p_peer, p_to, p_gift)
  on conflict (peer_id, user_id, gift) do update set n = chat_gifts.n + 1;
  return jsonb_build_object('ok', true, 'was', r.xp, 'xp', r.xp + p_xp, 'love', r.love, 'paid', v_paid);
end $$;

-- Беседы человека, где админ разрешил записки без подписи.
create or replace function c_whisper_chats(p_user bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(jsonb_build_object('peer', peer_id, 'title', title)), '[]'::jsonb) from (
    select c.peer_id, c.title from chat_members m join chats c on c.peer_id = m.peer_id
    where m.user_id = p_user and (c.ext->>'anon')::boolean is true and not m.banned and m.last_msg_at is not null and m.ext->>'left_at' is null
    order by m.last_msg_at desc limit 8) t;
$$;

do $$ declare f record; t text; begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'eltar' and p.proname in ('c_on_message', 'c_bond_gift', 'c_whisper_chats', 'c_spark_msg', 'c_spark_add', 'c_spark_get', 'c_spark_many', 'c_spark_top', 'c_bingo_hit', 'c_bingo_get')
  loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon, authenticated', f.sig); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f.sig); end if;
  end loop;
  foreach t in array array['chat_sparks', 'chat_bingo'] loop
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on %I from anon, authenticated', t); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant select, insert, update, delete on %I to service_role', t); end if;
  end loop;
end $$;

reset search_path;
