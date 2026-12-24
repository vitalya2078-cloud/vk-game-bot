-- Кто привёл, счёт по видам сообщений, вопросы на скорость, родня, полка музыки, общая копилка, перенос наград.
set search_path = eltar;

alter table chat_activity add column if not exists voice integer not null default 0;
alter table chat_activity add column if not exists stick integer not null default 0;
alter table chat_activity add column if not exists circ  integer not null default 0;
alter table chat_activity add column if not exists swear integer not null default 0;
alter table chat_members add column if not exists invited_at timestamptz;
alter table chats add column if not exists qq_n integer not null default 0;

-- ---------------- вопрос на скорость ----------------
create table if not exists chat_quick (
  peer_id bigint primary key references chats (peer_id) on delete cascade,
  q text not null, a text[] not null, at timestamptz not null default now()
);
alter table chat_quick enable row level security;
create or replace function c_quick_put(p_peer bigint, p_q text, p_a jsonb)
returns void language sql set search_path = eltar as $$
  insert into chat_quick (peer_id, q, a) values (p_peer, p_q, array(select jsonb_array_elements_text(p_a)))
  on conflict (peer_id) do update set q = excluded.q, a = excluded.a, at = now();
$$;
-- Верный ответ забирает вопрос: второй раз на него уже не ответить.
create or replace function c_quick_hit(p_peer bigint, p_a text)
returns jsonb language plpgsql set search_path = eltar as $$
declare r chat_quick;
begin
  delete from chat_quick where peer_id = p_peer and p_a = any(a) and at > now() - interval '10 minutes' returning * into r;
  if r.peer_id is null then return null; end if;
  return jsonb_build_object('a', r.a[1], 'secs', greatest(1, round(extract(epoch from now() - r.at)))::int);
end $$;

create or replace function c_on_message(p_peer bigint, p_user bigint, p_x jsonb default null) -- p_x: {spark, week, hits, need, who, chars, k}
returns jsonb language plpgsql set search_path = eltar as $$
declare m chat_members; v_ask boolean := false; k jsonb := coalesce(p_x->'k', '{}'::jsonb); c chats; h integer; v_sp jsonb; v_bg jsonb; v_ch integer := least(5000, greatest(0, coalesce((p_x->>'chars')::int, 0)));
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
  return jsonb_build_object(
    'ask', v_ask, 'quick', exists (select 1 from chat_quick q where q.peer_id = p_peer and q.at > now() - interval '10 minutes'),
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

-- ---------------- топы по видам ----------------
create or replace function c_kind_top(p_peer bigint, p_kind text, p_from date, p_to date, p_limit integer)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', user_id, 'n', n) order by n desc, user_id), '[]'::jsonb) from (
    select a.user_id, sum(case p_kind when 'voice' then a.voice when 'stick' then a.stick when 'circ' then a.circ when 'swear' then a.swear when 'msgs' then a.msgs else 0 end)::int n
    from chat_activity a where a.peer_id = p_peer and a.day between p_from and p_to
    group by a.user_id having sum(case p_kind when 'voice' then a.voice when 'stick' then a.stick when 'circ' then a.circ when 'swear' then a.swear when 'msgs' then a.msgs else 0 end) > 0
    order by n desc, a.user_id limit p_limit) t;
$$;

-- ---------------- кто привёл ----------------
create or replace function c_member_set(p_peer bigint, p_user bigint, p_key text, p_value text)
returns jsonb language plpgsql set search_path = eltar as $$
begin
  insert into chat_members (peer_id, user_id) values (p_peer, p_user) on conflict do nothing;
  if p_key = 'nick' then update chat_members set nick = nullif(left(p_value, 30), '') where peer_id = p_peer and user_id = p_user;
  elsif p_key = 'about' then update chat_members set about = nullif(left(p_value, 1000), '') where peer_id = p_peer and user_id = p_user;
  elsif p_key = 'invited_by' then
    update chat_members set invited_by = p_value::bigint, invited_at = now() where peer_id = p_peer and user_id = p_user and invited_by is null;
  else raise exception 'BAD_KEY';
  end if;
  return jsonb_build_object('ok', true);
end $$;
create or replace function c_inviters(p_peer bigint, p_from timestamptz, p_limit integer)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'n', n, 'here', here) order by n desc, here desc, id), '[]'::jsonb) from (
    select invited_by id, count(*)::int n, count(*) filter (where not ext ? 'left_at' and not banned)::int here
    from chat_members where peer_id = p_peer and invited_by is not null and (p_from is null or invited_at >= p_from)
    group by invited_by order by n desc, here desc, id limit p_limit) t;
$$;
create or replace function c_brought(p_peer bigint, p_by bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', user_id, 'left', ext ? 'left_at' or banned, 'at', invited_at) order by invited_at desc nulls last, user_id), '[]'::jsonb)
  from (select * from chat_members where peer_id = p_peer and invited_by = p_by order by invited_at desc nulls last, user_id limit 100) t;
$$;

-- Ранги, роли и браки тех, кого в беседе уже нет. p_here - кто сейчас в беседе, p_do - применить.
create or replace function c_gone_fix(p_peer bigint, p_here jsonb, p_kind text, p_do boolean)
returns jsonb language plpgsql set search_path = eltar as $$
declare r jsonb; h bigint[] := array(select x::bigint from jsonb_array_elements_text(p_here) x);
begin
  if cardinality(h) = 0 then raise exception 'EMPTY'; end if;
  if p_kind = 'rank' then
    select coalesce(jsonb_agg(jsonb_build_object('a', user_id, 'n', role) order by role desc, user_id), '[]'::jsonb) into r
    from chat_members where peer_id = p_peer and (role > 0 or ext ? 'rl' or ext ? 'allow') and not user_id = any(h);
    if p_do then
      update chat_members set role = 0, ext = ext - 'rl' - 'allow' where peer_id = p_peer and (role > 0 or ext ? 'rl' or ext ? 'allow') and not user_id = any(h);
    end if;
  elsif p_kind = 'wed' then
    select coalesce(jsonb_agg(jsonb_build_object('a', a, 'b', b) order by a), '[]'::jsonb) into r
    from marriages where peer_id = p_peer and not (a = any(h) and b = any(h));
    if p_do then
      delete from marriages where peer_id = p_peer and not (a = any(h) and b = any(h));
    end if;
  else raise exception 'BAD_KIND';
  end if;
  return r;
end $$;

-- ---------------- родня ----------------
create table if not exists chat_kin (
  peer_id bigint not null references chats (peer_id) on delete cascade,
  child bigint not null, parent bigint not null, at timestamptz not null default now(),
  primary key (peer_id, child, parent), check (child <> parent)
);
create index if not exists chat_kin_parent_idx on chat_kin (peer_id, parent);
alter table chat_kin enable row level security;
create or replace function c_kin(p_peer bigint, p_user bigint)
returns jsonb language sql stable set search_path = eltar as $$
  with k as (select child, parent from chat_kin where peer_id = p_peer),
    par as (select parent id from k where child = p_user), kid as (select child id from k where parent = p_user)
  select jsonb_build_object(
    'par', (select coalesce(jsonb_agg(id order by id), '[]'::jsonb) from par),
    'kid', (select coalesce(jsonb_agg(id order by id), '[]'::jsonb) from kid),
    'gp', (select coalesce(jsonb_agg(distinct k.parent), '[]'::jsonb) from k where k.child in (select id from par)),
    'gk', (select coalesce(jsonb_agg(distinct k.child), '[]'::jsonb) from k where k.parent in (select id from kid)),
    'sib', (select coalesce(jsonb_agg(distinct k.child), '[]'::jsonb) from k where k.parent in (select id from par) and k.child <> p_user));
$$;
create or replace function c_kin_add(p_peer bigint, p_parent bigint, p_child bigint)
returns void language plpgsql set search_path = eltar as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('kin' || p_peer, 0));
  if exists (select 1 from chat_kin where peer_id = p_peer and child = p_child and parent = p_parent) then raise exception 'ALREADY'; end if;
  if exists (select 1 from marriages where peer_id = p_peer and a = least(p_parent, p_child) and b = greatest(p_parent, p_child)) then raise exception 'SPOUSE'; end if;
  if (select count(*) from chat_kin where peer_id = p_peer and child = p_child) >= 2 then raise exception 'TWO'; end if;
  if (select count(*) from chat_kin where peer_id = p_peer and parent = p_parent) >= 10 then raise exception 'MANY'; end if;
  -- ребёнок не может оказаться предком своего родителя
  if exists (with recursive up(id) as (select p_parent union select k.parent from chat_kin k join up on k.child = up.id where k.peer_id = p_peer)
    select 1 from up where id = p_child) then raise exception 'LOOP'; end if;
  insert into chat_kin (peer_id, child, parent) values (p_peer, p_child, p_parent);
end $$;
-- p_parent пуст - ребёнок уходит из семьи совсем. Вернёт, с кем расстались.
create or replace function c_kin_del(p_peer bigint, p_child bigint, p_parent bigint)
returns jsonb language sql set search_path = eltar as $$
  with d as (delete from chat_kin where peer_id = p_peer and child = p_child and (p_parent is null or parent = p_parent) returning parent)
  select coalesce(jsonb_agg(parent), '[]'::jsonb) from d;
$$;
-- Общая кровь по прямой, братья и сёстры.
create or replace function c_kin_near(p_peer bigint, p_a bigint, p_b bigint)
returns boolean language sql stable set search_path = eltar as $$
  with recursive ua(id, d) as (select p_a, 0 union select k.parent, ua.d + 1 from chat_kin k join ua on k.child = ua.id where k.peer_id = p_peer and ua.d < 3),
    ub(id, d) as (select p_b, 0 union select k.parent, ub.d + 1 from chat_kin k join ub on k.child = ub.id where k.peer_id = p_peer and ub.d < 3)
  select exists (select 1 from ua join ub using (id));
$$;

-- ---------------- полка музыки ----------------
-- peer_id 0 - общая полка: туда кладут сами, сообщением в личку.
create table if not exists chat_songs (
  id bigint generated always as identity primary key,
  peer_id bigint not null, att text not null, title text not null, by_id bigint not null, at timestamptz not null default now(),
  unique (peer_id, att)
);
alter table chat_songs enable row level security;
create or replace function c_song_add(p_peer bigint, p_att text, p_title text, p_by bigint, p_max integer)
returns boolean language plpgsql set search_path = eltar as $$
begin
  insert into chat_songs (peer_id, att, title, by_id) values (p_peer, p_att, left(p_title, 120), p_by) on conflict do nothing;
  if not found then return false; end if;
  delete from chat_songs where id in (select id from chat_songs where peer_id = p_peer order by id desc offset p_max);
  return true;
end $$;
create or replace function c_song_get(p_peer bigint, p_skip bigint)
returns jsonb language sql volatile set search_path = eltar as $$
  select jsonb_build_object('id', id, 'peer', peer_id, 'att', att, 'title', title,
    'n', (select count(*) from chat_songs where peer_id = p_peer and p_peer <> 0), 'all', (select count(*) from chat_songs where peer_id = 0))
  from chat_songs where peer_id in (0, p_peer) order by (id = coalesce(p_skip, 0)), random() limit 1;
$$;
create or replace function c_song_del(p_id bigint, p_peer bigint, p_user bigint, p_admin boolean, p_owner boolean)
returns boolean language plpgsql set search_path = eltar as $$
begin
  delete from chat_songs where id = p_id and (p_owner or by_id = p_user or (p_admin and peer_id = p_peer and p_peer <> 0));
  return found;
end $$;

-- ---------------- на проверку владельцу: действия, картинки, витрина ----------------
create table if not exists chat_offers (
  id bigint generated always as identity primary key,
  kind text not null, word text not null, body jsonb not null, peer_id bigint not null, by_id bigint not null,
  state text not null default 'new', at timestamptz not null default now()
);
create unique index if not exists chat_offers_one_idx on chat_offers (kind, word) where kind in ('act', 'show') and state <> 'no';
create index if not exists chat_offers_state_idx on chat_offers (kind, state);
alter table chat_offers enable row level security;
create or replace function c_offer_new(p_kind text, p_word text, p_body jsonb, p_peer bigint, p_by bigint, p_max integer)
returns bigint language plpgsql set search_path = eltar as $$
declare r bigint;
begin
  if p_kind = 'show' then delete from chat_offers where kind = 'show' and word = p_word; end if;
  if (select count(*) from chat_offers where kind = p_kind and by_id = p_by and state = 'new') >= p_max then raise exception 'WAIT'; end if;
  insert into chat_offers (kind, word, body, peer_id, by_id) values (p_kind, p_word, p_body, p_peer, p_by) on conflict do nothing returning id into r;
  if r is null then raise exception 'EXISTS'; end if;
  return r;
end $$;
create or replace function c_offer_set(p_id bigint, p_state text)
returns jsonb language plpgsql set search_path = eltar as $$
declare o chat_offers;
begin
  update chat_offers set state = p_state where id = p_id and state <> p_state returning * into o;
  return case when o.id is null then null else to_jsonb(o) end;
end $$;
create or replace function c_offers(p_kind text, p_state text, p_limit integer)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(to_jsonb(o) order by o.id), '[]'::jsonb) from (select * from chat_offers where kind = p_kind and state = p_state order by id limit p_limit) o;
$$;
create or replace function c_offer_drop(p_kind text, p_word text)
returns boolean language plpgsql set search_path = eltar as $$
begin
  delete from chat_offers where kind = p_kind and word = p_word;
  return found;
end $$;
-- Случайная беседа с витрины: живая, бот в ней админ, не та, откуда спросили.
create or replace function c_show_pick(p_peer bigint, p_skip bigint)
returns jsonb language sql volatile set search_path = eltar as $$
  select jsonb_build_object('id', o.id, 'peer', o.peer_id, 'title', o.body->>'title', 'about', o.body->>'about',
    'people', (select count(distinct a.user_id) from chat_activity a where a.peer_id = o.peer_id and a.day > current_date - 7),
    'msgs', (select coalesce(sum(a.msgs), 0) from chat_activity a where a.peer_id = o.peer_id and a.day > current_date - 7))
  from chat_offers o join chats c on c.peer_id = o.peer_id
  where o.kind = 'show' and o.state = 'ok' and o.peer_id <> p_peer and c.bot_admin and not c.ext ? 'gone'
    and exists (select 1 from chat_activity a where a.peer_id = o.peer_id and a.day > current_date - 7)
  order by (o.id = coalesce(p_skip, 0)), random() limit 1;
$$;

-- ---------------- перенос наград ----------------
-- p_rows: [{id, aw: [{n, d}]}]; mv - метка переноса, по ней его можно отменить целиком.
create or replace function c_award_move(p_peer bigint, p_rows jsonb, p_by bigint, p_mark text)
returns integer language plpgsql set search_path = eltar as $$
declare r record; cur jsonb; x jsonb; k integer := 0;
begin
  insert into chats (peer_id) values (p_peer) on conflict do nothing;
  for r in select (e->>'id')::bigint id, e->'aw' aw from jsonb_array_elements(p_rows) e loop
    insert into chat_members (peer_id, user_id) values (p_peer, r.id) on conflict do nothing;
    select coalesce(awards, '[]'::jsonb) into cur from chat_members where peer_id = p_peer and user_id = r.id for update;
    for x in select v from jsonb_array_elements(r.aw) v loop
      exit when jsonb_array_length(cur) >= 20;
      continue when exists (select 1 from jsonb_array_elements(cur) c where lower(c->>'n') = lower(x->>'n'));
      cur := cur || jsonb_build_array(jsonb_build_object('n', left(x->>'n', 40), 'd', least(8, greatest(1, coalesce((x->>'d')::int, 1))), 'by', p_by, 'at', now(), 'mv', p_mark));
      k := k + 1;
    end loop;
    update chat_members set awards = cur where peer_id = p_peer and user_id = r.id;
  end loop;
  return k;
end $$;
create or replace function c_award_unmove(p_peer bigint, p_mark text)
returns integer language plpgsql set search_path = eltar as $$
declare k integer;
begin
  select count(*) into k from chat_members m, jsonb_array_elements(coalesce(m.awards, '[]'::jsonb)) x where m.peer_id = p_peer and x->>'mv' = p_mark;
  update chat_members m set awards = (select coalesce(jsonb_agg(x order by i), '[]'::jsonb) from jsonb_array_elements(m.awards) with ordinality e(x, i) where x->>'mv' is distinct from p_mark)
  where m.peer_id = p_peer and m.awards @> jsonb_build_array(jsonb_build_object('mv', p_mark));
  return k;
end $$;

-- Перенос настроек знает о новых.
create or replace function c_chat_copy(p_from bigint, p_to bigint)
returns jsonb language plpgsql set search_path = eltar as $$
declare s chats; v_n integer; v_t integer;
  keys text[] := array['qq','mus','mem','rpic','aliases','off','words','rnames','letters','weekly','rp18','rpall','rpnk','kbAll','anon','lv','bg','raid','wmin','lim','lb','pfx','nm','card','qd','pg','bdg','act','fl','ld','apl','age','sl','rpb'];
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

do $$ declare f record; t text; begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'eltar' and p.proname in ('c_on_message', 'c_chat_copy', 'c_member_set', 'c_quick_put', 'c_quick_hit', 'c_kind_top', 'c_inviters', 'c_brought', 'c_gone_fix',
      'c_kin', 'c_kin_add', 'c_kin_del', 'c_kin_near', 'c_song_add', 'c_song_get', 'c_song_del', 'c_offer_new', 'c_offer_set', 'c_offers', 'c_offer_drop', 'c_show_pick', 'c_award_move', 'c_award_unmove')
  loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon, authenticated', f.sig); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f.sig); end if;
  end loop;
  foreach t in array array['chat_quick', 'chat_kin', 'chat_songs', 'chat_offers'] loop
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on %I from anon, authenticated', t); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant select, insert, update, delete on %I to service_role', t); end if;
  end loop;
end $$;

reset search_path;
