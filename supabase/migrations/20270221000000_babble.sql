-- Болтливый Эль, обида в паре.
set search_path = eltar;

alter table chats add column if not exists say_n integer not null default 0;
alter table chat_bonds add column if not exists mad bigint;        -- кто обиделся
alter table chat_bonds add column if not exists mad_at timestamptz;

-- Фразы беседы без авторов: последние 500, только пока болтовня включена.
create table if not exists chat_phrases (
  id bigint generated always as identity primary key,
  peer_id bigint not null references chats (peer_id) on delete cascade, body text not null
);
create unique index if not exists chat_phrases_one_idx on chat_phrases (peer_id, md5(body));
create index if not exists chat_phrases_peer_idx on chat_phrases (peer_id, id desc);
alter table chat_phrases enable row level security;
create or replace function c_phrases(p_peer bigint, p_limit integer)
returns jsonb language sql volatile set search_path = eltar as $$
  select jsonb_build_object('n', (select count(*) from chat_phrases where peer_id = p_peer),
    'l', (select coalesce(jsonb_agg(body), '[]'::jsonb) from (select body from chat_phrases where peer_id = p_peer order by random() limit p_limit) t));
$$;
create or replace function c_phrases_drop(p_peer bigint)
returns integer language plpgsql set search_path = eltar as $$
declare k integer;
begin
  delete from chat_phrases where peer_id = p_peer;
  get diagnostics k = row_count;
  return k;
end $$;

create or replace function c_on_message(p_peer bigint, p_user bigint, p_x jsonb default null) -- p_x: {spark, week, hits, need, who, chars, k, ph}
returns jsonb language plpgsql set search_path = eltar as $$
declare m chat_members; v_ask boolean := false; v_say boolean := false; v_ph text := nullif(left(p_x->>'ph', 160), ''); k jsonb := coalesce(p_x->'k', '{}'::jsonb); c chats; h integer; v_sp jsonb; v_bg jsonb; v_ch integer := least(5000, greatest(0, coalesce((p_x->>'chars')::int, 0)));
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
  insert into chat_activity (peer_id, user_id, day, msgs, night, morn, chars, voice, stick, circ, swear)
  values (p_peer, p_user, ((now() at time zone 'UTC') + interval '3 hours')::date, 1, (h < 5)::int, (h between 5 and 8)::int, v_ch,
    coalesce((k->>'v')::int, 0), coalesce((k->>'s')::int, 0), coalesce((k->>'o')::int, 0), coalesce((k->>'m')::int, 0))
  on conflict (peer_id, day, user_id) do update set msgs = chat_activity.msgs + 1,
    night = chat_activity.night + excluded.night, morn = chat_activity.morn + excluded.morn, chars = chat_activity.chars + excluded.chars,
    voice = chat_activity.voice + excluded.voice, stick = chat_activity.stick + excluded.stick, circ = chat_activity.circ + excluded.circ, swear = chat_activity.swear + excluded.swear;
  select * into c from chats where peer_id = p_peer;
  if not m.banned and (m.muted_until is null or m.muted_until <= now()) then
    if (p_x->>'spark')::boolean then v_sp := c_spark_msg(p_peer, p_user, now()); end if;
    if jsonb_array_length(coalesce(p_x->'hits', '[]'::jsonb)) > 0 then
      v_bg := c_bingo_hit(p_peer, p_user, (p_x->>'week')::int, array(select x::int from jsonb_array_elements_text(p_x->'hits') x),
        array(select x::int from jsonb_array_elements_text(p_x->'need') x), array(select x::boolean from jsonb_array_elements_text(p_x->'who') x));
    end if;
  end if;
  -- вопрос на скорость: раз в столько сообщений, сколько выбрал админ; команды и кнопки не считаем
  if c.ext ? 'qq' and (p_x->>'spark')::boolean then
    update chats set qq_n = case when qq_n + 1 >= (c.ext->>'qq')::int then 0 else qq_n + 1 end where peer_id = p_peer returning qq_n = 0 into v_ask;
  end if;
  -- болтливый Эль: запоминаем фразу без автора, последние 500, и считаем, не пора ли сказать самому
  if c.ext ? 'say' and (p_x->>'spark')::boolean and not m.banned and (m.muted_until is null or m.muted_until <= now()) then
    if v_ph is not null and not coalesce((m.ext->>'hush')::boolean, false) then
      insert into chat_phrases (peer_id, body) values (p_peer, v_ph) on conflict do nothing;
      delete from chat_phrases where peer_id = p_peer and id <= (select id from chat_phrases where peer_id = p_peer order by id desc offset 500 limit 1);
    end if;
    update chats set say_n = case when say_n + 1 >= (c.ext->>'say')::int then 0 else say_n + 1 end where peer_id = p_peer returning say_n = 0 into v_say;
  end if;
  return jsonb_build_object(
    'say', v_say, 'ask', v_ask, 'quick', exists (select 1 from chat_quick q where q.peer_id = p_peer and q.at > now() - interval '10 minutes'),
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

create or replace function c_chat_copy(p_from bigint, p_to bigint)
returns jsonb language plpgsql set search_path = eltar as $$
declare s chats; v_n integer; v_t integer;
  keys text[] := array['say','qq','mus','mem','rpic','aliases','off','words','rnames','letters','weekly','rp18','rpall','rpnk','kbAll','anon','lv','bg','raid','wmin','lim','lb','pfx','nm','card','qd','pg','bdg','act','fl','ld','apl','age','sl','rpb'];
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

-- ---------------- обида ----------------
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
  update chat_bonds set xp = xp + p_xp, at = now(), mad = null, mad_at = null, -- подарок мирит
    da = case when p_cost = 0 and p_from = v_a then p_day else da end,
    db = case when p_cost = 0 and p_from = v_b then p_day else db end
  where peer_id = p_peer and a = v_a and b = v_b;
  insert into chat_gifts (peer_id, user_id, gift) values (p_peer, p_to, p_gift)
  on conflict (peer_id, user_id, gift) do update set n = chat_gifts.n + 1;
  return jsonb_build_object('ok', true, 'was', r.xp, 'xp', r.xp + p_xp, 'love', r.love, 'mad', r.mad is not null and r.mad_at > now() - interval '3 days', 'paid', v_paid);
end $$;

create or replace function c_bond_act(p_peer bigint, p_u bigint, p_v bigint, p_xp integer, p_day date, p_cap integer)
returns integer language plpgsql set search_path = eltar as $$
declare r chat_bonds; g integer; x bigint := least(p_u, p_v); y bigint := greatest(p_u, p_v);
begin
  if p_u = p_v or x <= 0 then return 0; end if;
  insert into chat_bonds (peer_id, a, b) values (p_peer, x, y) on conflict do nothing;
  select * into r from chat_bonds where peer_id = p_peer and a = x and b = y for update;
  if r.mad is not null and r.mad_at > now() - interval '3 days' then return 0; end if; -- пока обида висит, ближе не станут
  g := greatest(0, least(p_xp, p_cap - case when r.aday = p_day then r.an else 0 end));
  if g > 0 then
    update chat_bonds set xp = xp + g, an = case when aday = p_day then an else 0 end + g, aday = p_day, at = now() where peer_id = p_peer and a = x and b = y;
  end if;
  return g;
end $$;

-- p_on: обидеться или помириться. Вернёт, изменилось ли что-то.
create or replace function c_bond_mad(p_peer bigint, p_u bigint, p_v bigint, p_on boolean)
returns boolean language plpgsql set search_path = eltar as $$
declare r chat_bonds; x bigint := least(p_u, p_v); y bigint := greatest(p_u, p_v); live boolean;
begin
  insert into chat_bonds (peer_id, a, b) values (p_peer, x, y) on conflict do nothing;
  select * into r from chat_bonds where peer_id = p_peer and a = x and b = y for update;
  live := r.mad is not null and r.mad_at > now() - interval '3 days';
  if live = p_on then return false; end if;
  update chat_bonds set mad = case when p_on then p_u end, mad_at = case when p_on then now() end where peer_id = p_peer and a = x and b = y;
  return true;
end $$;

do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'eltar' and p.proname in ('c_on_message', 'c_chat_copy', 'c_bond_gift', 'c_bond_act', 'c_bond_mad', 'c_phrases', 'c_phrases_drop')
  loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon, authenticated', f.sig); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f.sig); end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on chat_phrases from anon, authenticated; end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then grant select, insert, update, delete on chat_phrases to service_role; end if;
end $$;

reset search_path;
