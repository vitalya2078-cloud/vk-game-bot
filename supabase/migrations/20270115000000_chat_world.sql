-- Казна беседы, связь со всеми беседами бота, общие ивенты союза.
set search_path = eltar;

-- ---------- казна ----------
alter table chats add column if not exists bank_gold bigint not null default 0 check (bank_gold >= 0);
alter table chats add column if not exists bank_herb bigint not null default 0 check (bank_herb >= 0);
alter table chats add column if not exists bank_ore  bigint not null default 0 check (bank_ore >= 0);
create table if not exists chat_bank_log (
  id      bigserial primary key,
  peer_id bigint not null,
  user_id bigint not null default 0,
  kind    text not null, -- put, share, fort, send, got, event
  res     text not null, -- gold, herb, ore
  n       bigint not null,
  other   bigint,        -- другая беседа
  day     date not null,
  at      timestamptz not null
);
create index if not exists chat_bank_log_peer_idx on chat_bank_log (peer_id, id desc);
create index if not exists chat_bank_log_user_idx on chat_bank_log (user_id, day) where kind = 'put';
alter table chat_bank_log enable row level security;

create or replace function c_bank_move(p_peer bigint, p_res text, p_n bigint)
returns boolean language plpgsql set search_path = eltar as $$
begin
  if p_res not in ('gold', 'herb', 'ore') then raise exception 'BAD_KEY'; end if;
  update chats set
      bank_gold = bank_gold + case when p_res = 'gold' then p_n else 0 end,
      bank_herb = bank_herb + case when p_res = 'herb' then p_n else 0 end,
      bank_ore  = bank_ore  + case when p_res = 'ore'  then p_n else 0 end
    where peer_id = p_peer
      and case p_res when 'gold' then bank_gold when 'herb' then bank_herb else bank_ore end + p_n >= 0;
  return found;
end $$;

create or replace function c_bank_view(p_peer bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object('gold', bank_gold, 'herb', bank_herb, 'ore', bank_ore, 'log', coalesce((
    select jsonb_agg(to_jsonb(l) order by l.id desc) from (select * from chat_bank_log where peer_id = p_peer order by id desc limit 5) l), '[]'::jsonb))
  from chats where peer_id = p_peer;
$$;

-- Герой кладёт своё в казну. p_limit - сколько этого ресурса в день.
create or replace function c_bank_put(p_peer bigint, p_user bigint, p_res text, p_n bigint, p_limit bigint, p_day date, p_now timestamptz)
returns jsonb language plpgsql set search_path = eltar as $$
declare p players; v_have bigint; v_today bigint;
begin
  if p_n <= 0 or p_res not in ('gold', 'herb', 'ore') then raise exception 'BAD_AMOUNT'; end if;
  perform 1 from chats where peer_id = p_peer for update; -- порядок блокировок как в раздаче: беседа, потом герои
  select * into p from players where id = p_user for update;
  if not found or p.banned then raise exception 'BANNED'; end if;
  v_have := case when p_res = 'gold' then p.gold else coalesce((p.data->'mats'->>p_res)::bigint, 0) end;
  if v_have < p_n then return jsonb_build_object('ok', false, 'reason', 'have', 'have', v_have); end if;
  select coalesce(sum(n), 0) into v_today from chat_bank_log where user_id = p_user and day = p_day and kind = 'put' and res = p_res;
  if v_today + p_n > p_limit then return jsonb_build_object('ok', false, 'reason', 'limit', 'left', greatest(0, p_limit - v_today)); end if;
  if p_res = 'gold' then
    update players set gold = gold - p_n, version = version + 1 where id = p_user;
  else
    update players set data = jsonb_set(data, array['mats', p_res], to_jsonb(v_have - p_n)), version = version + 1 where id = p_user;
  end if;
  if not c_bank_move(p_peer, p_res, p_n) then raise exception 'BAD_KEY'; end if;
  insert into chat_bank_log (peer_id, user_id, kind, res, n, day, at) values (p_peer, p_user, 'put', p_res, p_n, p_day, p_now);
  return jsonb_build_object('ok', true, 'left', p_limit - v_today - p_n);
end $$;

-- Раздать поровну героям, которые писали в беседе за неделю.
create or replace function c_bank_share(p_peer bigint, p_user bigint, p_res text, p_n bigint, p_min integer, p_level integer, p_day date, p_now timestamptz)
returns jsonb language plpgsql set search_path = eltar as $$
declare v_ids bigint[]; v_each bigint;
begin
  if p_n <= 0 or p_res not in ('gold', 'herb', 'ore') then raise exception 'BAD_AMOUNT'; end if;
  perform 1 from chats where peer_id = p_peer for update;
  select array_agg(id order by id) into v_ids from (
    select p.id from players p where not p.banned and p.level >= p_level and exists (
      select 1 from chat_activity a where a.peer_id = p_peer and a.user_id = p.id and a.day > p_day - 7)
    order by p.id limit 50) q;
  if coalesce(array_length(v_ids, 1), 0) < p_min then
    return jsonb_build_object('ok', false, 'reason', 'few', 'heroes', coalesce(array_length(v_ids, 1), 0));
  end if;
  v_each := p_n / array_length(v_ids, 1);
  if v_each < 1 then return jsonb_build_object('ok', false, 'reason', 'small', 'heroes', array_length(v_ids, 1)); end if;
  if not c_bank_move(p_peer, p_res, -v_each * array_length(v_ids, 1)) then return '{"ok":false,"reason":"bank"}'::jsonb; end if;
  perform 1 from players where id = any(v_ids) order by id for update;
  if p_res = 'gold' then
    update players set gold = gold + v_each, version = version + 1 where id = any(v_ids);
  else
    update players set data = jsonb_set(data, array['mats', p_res], to_jsonb(coalesce((data->'mats'->>p_res)::bigint, 0) + v_each)), version = version + 1
      where id = any(v_ids);
  end if;
  insert into chat_bank_log (peer_id, user_id, kind, res, n, day, at)
    values (p_peer, p_user, 'share', p_res, v_each * array_length(v_ids, 1), p_day, p_now);
  return jsonb_build_object('ok', true, 'each', v_each, 'heroes', array_length(v_ids, 1));
end $$;

-- Из казны в казну другой беседы.
create or replace function c_bank_send(p_from bigint, p_to bigint, p_user bigint, p_res text, p_n bigint, p_day date, p_now timestamptz)
returns boolean language plpgsql set search_path = eltar as $$
begin
  if p_n <= 0 or p_from = p_to then raise exception 'BAD_AMOUNT'; end if;
  perform 1 from chats where peer_id in (p_from, p_to) order by peer_id for update;
  if not exists (select 1 from chats where peer_id = p_to) then return false; end if;
  if not c_bank_move(p_from, p_res, -p_n) then return false; end if;
  perform c_bank_move(p_to, p_res, p_n);
  insert into chat_bank_log (peer_id, user_id, kind, res, n, other, day, at)
    values (p_from, p_user, 'send', p_res, p_n, p_to, p_day, p_now), (p_to, p_user, 'got', p_res, p_n, p_from, p_day, p_now);
  return true;
end $$;

-- Золото казны в заставу: p_rate золота = 1 опыт. В состязании союза не считается.
create or replace function c_bank_fort(p_peer bigint, p_user bigint, p_xp integer, p_rate integer, p_day date, p_now timestamptz)
returns integer language plpgsql set search_path = eltar as $$
declare v_xp integer;
begin
  if p_xp <= 0 then raise exception 'BAD_AMOUNT'; end if;
  if not c_bank_move(p_peer, 'gold', -p_xp::bigint * p_rate) then return null; end if;
  insert into chat_bank_log (peer_id, user_id, kind, res, n, day, at) values (p_peer, p_user, 'fort', 'gold', p_xp::bigint * p_rate, p_day, p_now);
  update chats set fort_xp = fort_xp + p_xp where peer_id = p_peer returning fort_xp into v_xp;
  return v_xp;
end $$;

create or replace function c_bank_event(p_peer bigint, p_n bigint, p_day date, p_now timestamptz)
returns boolean language plpgsql set search_path = eltar as $$
begin
  if p_n <= 0 or not c_bank_move(p_peer, 'gold', p_n) then return false; end if;
  insert into chat_bank_log (peer_id, kind, res, n, day, at) values (p_peer, 'event', 'gold', p_n, p_day, p_now);
  return true;
end $$;

-- ---------- все беседы бота ----------
-- Почта открыта, пока её не закрыли («почта выкл»); общий эфир - пока не выключили («мир выкл»).
create or replace function c_world_chat(p_peer bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object('peer_id', c.peer_id, 'title', c.title, 'title_ts', c.title_ts, 'link', null,
    'antimat', coalesce(c.antimat, false), 'words', coalesce(c.ext->'words', '[]'::jsonb), 'block', coalesce(c.ext->'lblock', '[]'::jsonb),
    'open', coalesce((c.ext->>'letters')::boolean, true), 'air', coalesce((c.ext->>'world')::boolean, true))
  from chats c where c.peer_id = p_peer;
$$;

-- Живые беседы: писали за две недели. p_air - только с включённым общим эфиром (скрытые из рейтинга - тоже), иначе - справочник.
create or replace function c_world_list(p_air boolean, p_limit integer, p_day date)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(c_world_chat(q.peer_id) order by q.msgs desc, q.peer_id), '[]'::jsonb) from (
    select c.peer_id, sum(a.msgs) msgs from chats c join chat_activity a on a.peer_id = c.peer_id and a.day > p_day - 14
    where case when p_air then coalesce((c.ext->>'world')::boolean, true)
      else coalesce((c.ext->>'letters')::boolean, true) and not c.hidden end
    group by c.peer_id order by 2 desc, 1 limit p_limit) q;
$$;

-- Копии и ответы теперь и вне союза.
alter table chat_union_copies alter column union_id drop not null;
create or replace function c_union_source(p_peer bigint, p_cmid bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object('peer', k.src_peer, 'cmid', k.src_cmid, 'user', k.src_user, 'union', k.union_id)
  from chat_union_copies k
  left join chat_union_chats a on a.peer_id = k.peer_id and a.union_id = k.union_id
  left join chat_union_chats b on b.peer_id = k.src_peer and b.union_id = k.union_id
  where k.peer_id = p_peer and k.cmid = p_cmid and (k.union_id is null or (a.peer_id is not null and b.peer_id is not null));
$$;

-- ---------- ивенты союза ----------
create table if not exists chat_uevents (
  id         bigserial primary key,
  union_id   bigint not null references chat_unions(id) on delete cascade,
  kind       text not null, -- raid (нашествие), race (состязание)
  mob        integer not null default 0,
  hp         integer not null default 0,
  max_hp     integer not null default 0,
  weak       integer not null default 0,
  status     text not null default 'active', -- active, won, gone
  started_at timestamptz not null,
  ends_at    timestamptz not null
);
create unique index if not exists chat_uevents_active_idx on chat_uevents (union_id) where status = 'active';
create table if not exists chat_uevent_hits (
  event_id bigint not null references chat_uevents(id) on delete cascade,
  user_id  bigint not null,
  peer_id  bigint not null,
  dmg      integer not null default 0,
  hits     integer not null default 0,
  last_at  timestamptz not null,
  primary key (event_id, user_id)
);
create table if not exists chat_uevent_points (
  event_id bigint not null references chat_uevents(id) on delete cascade,
  peer_id  bigint not null,
  pts      integer not null default 0,
  primary key (event_id, peer_id)
);
alter table chat_uevents enable row level security;
alter table chat_uevent_hits enable row level security;
alter table chat_uevent_points enable row level security;

create or replace function c_uev_json(e chat_uevents)
returns jsonb language sql stable set search_path = eltar as $$
  select to_jsonb(e) || jsonb_build_object(
    'name', (select name from chat_unions where id = e.union_id),
    'chats', coalesce((select jsonb_agg(jsonb_build_object('peer_id', x.peer_id, 'title', c.title, 'title_ts', c.title_ts,
        'pts', coalesce(s.pts, 0)) order by coalesce(s.pts, 0) desc, x.joined_at, x.peer_id)
      from chat_union_chats x left join chats c on c.peer_id = x.peer_id
      left join chat_uevent_points s on s.event_id = e.id and s.peer_id = x.peer_id where x.union_id = e.union_id), '[]'::jsonb),
    'hits', coalesce((select jsonb_agg(jsonb_build_object('u', h.user_id, 'peer', h.peer_id, 'dmg', h.dmg) order by h.dmg desc, h.user_id)
      from chat_uevent_hits h where h.event_id = e.id), '[]'::jsonb));
$$;

create or replace function c_uev_get(p_peer bigint, p_now timestamptz)
returns jsonb language sql stable set search_path = eltar as $$
  select c_uev_json(e) from chat_uevents e join chat_union_chats m on m.union_id = e.union_id
  where m.peer_id = p_peer and e.status = 'active' and e.ends_at > p_now;
$$;

-- {few} - одна беседа, {busy} - ивент уже идёт, {wait: секунд} - такой был недавно.
create or replace function c_uev_start(
  p_peer bigint, p_kind text, p_mob integer, p_weak integer, p_base integer, p_per integer, p_minutes integer, p_gap integer, p_now timestamptz
)
returns jsonb language plpgsql set search_path = eltar as $$
declare v_union bigint; e chat_uevents; v_last timestamptz; v_n integer;
begin
  if p_kind not in ('raid', 'race') then raise exception 'BAD_KEY'; end if;
  select union_id into v_union from chat_union_chats where peer_id = p_peer;
  if not found then raise exception 'NO_UNION'; end if;
  perform 1 from chat_unions where id = v_union for update;
  if (select count(*) from chat_union_chats where union_id = v_union) < 2 then return '{"few":true}'::jsonb; end if;
  if exists (select 1 from chat_uevents where union_id = v_union and status = 'active') then return '{"busy":true}'::jsonb; end if;
  select max(started_at) into v_last from chat_uevents where union_id = v_union and kind = p_kind;
  if v_last + make_interval(mins => p_gap) > p_now then
    return jsonb_build_object('wait', ceil(extract(epoch from v_last + make_interval(mins => p_gap) - p_now))::int);
  end if;
  select least(60, greatest(2, count(distinct a.user_id))) into v_n from chat_activity a join chat_union_chats x on x.peer_id = a.peer_id
    where x.union_id = v_union and a.day > (p_now at time zone 'Europe/Moscow')::date - 7;
  insert into chat_uevents (union_id, kind, mob, weak, hp, max_hp, started_at, ends_at)
    values (v_union, p_kind, p_mob, p_weak, p_base + p_per * v_n, p_base + p_per * v_n, p_now, p_now + make_interval(mins => p_minutes))
    returning * into e;
  return c_uev_json(e);
end $$;

create or replace function c_uev_hit(
  p_id bigint, p_peer bigint, p_user bigint, p_dmg integer, p_kind integer, p_cd integer, p_next_weak integer, p_now timestamptz
)
returns jsonb language plpgsql set search_path = eltar as $$
declare e chat_uevents; h chat_uevent_hits; v_dmg integer; v_good boolean;
begin
  select * into e from chat_uevents where id = p_id and kind = 'raid' for update;
  if not found or not exists (select 1 from chat_union_chats where peer_id = p_peer and union_id = e.union_id)
    or e.status <> 'active' or e.ends_at <= p_now then return '{"over":true}'::jsonb; end if;
  select * into h from chat_uevent_hits where event_id = p_id and user_id = p_user;
  if found and h.last_at + make_interval(secs => p_cd) > p_now then
    return jsonb_build_object('wait', ceil(extract(epoch from h.last_at + make_interval(secs => p_cd) - p_now))::int);
  end if;
  v_good := p_kind = e.weak;
  v_dmg := least(e.hp, greatest(1, case when v_good then round(p_dmg * 1.5)::int else p_dmg end));
  insert into chat_uevent_hits as t (event_id, user_id, peer_id, dmg, hits, last_at) values (p_id, p_user, p_peer, v_dmg, 1, p_now)
    on conflict (event_id, user_id) do update set dmg = t.dmg + excluded.dmg, hits = t.hits + 1, last_at = excluded.last_at;
  insert into chat_uevent_points as t (event_id, peer_id, pts) values (p_id, p_peer, v_dmg)
    on conflict (event_id, peer_id) do update set pts = t.pts + excluded.pts;
  update chat_uevents set hp = hp - v_dmg, weak = p_next_weak, status = case when hp - v_dmg <= 0 then 'won' else status end
    where id = p_id returning * into e;
  return c_uev_json(e) || jsonb_build_object('dealt', v_dmg, 'good', v_good);
end $$;

-- Закончившиеся по времени: каждый отдаётся один раз.
create or replace function c_uev_due(p_now timestamptz)
returns jsonb language plpgsql set search_path = eltar as $$
declare v jsonb;
begin
  with d as (
    update chat_uevents e set status = 'gone' where e.id in (
      select id from chat_uevents where status = 'active' and ends_at <= p_now order by id limit 20 for update skip locked) returning e.*
  ) select coalesce(jsonb_agg(c_uev_json(d::chat_uevents)), '[]'::jsonb) into v from d;
  return v;
end $$;

-- Опыт заставы за общие дела; он же - очки в состязании союза.
-- Прежняя c_fort_add без p_now остаётся: ею пользуется работающая версия до выкладки новой.
create or replace function c_fort_add(p_peer bigint, p_xp integer, p_won integer, p_now timestamptz)
returns integer language plpgsql set search_path = eltar as $$
declare v_xp integer;
begin
  update chats set fort_xp = fort_xp + p_xp, raids_won = raids_won + p_won where peer_id = p_peer returning fort_xp into v_xp;
  insert into chat_uevent_points as t (event_id, peer_id, pts)
    select e.id, p_peer, p_xp from chat_uevents e join chat_union_chats m on m.union_id = e.union_id
      where m.peer_id = p_peer and e.kind = 'race' and e.status = 'active' and e.ends_at > p_now and p_xp > 0
    on conflict (event_id, peer_id) do update set pts = t.pts + excluded.pts;
  return v_xp;
end $$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'eltar' and (p.proname like 'c\_bank\_%' or p.proname like 'c\_world\_%' or p.proname like 'c\_uev\_%' or p.proname like 'c\_union\_%' or p.proname = 'c_fort_add')
  loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke all on function %s from anon, authenticated', f.sig);
    end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then
      execute format('grant execute on function %s to service_role', f.sig);
    end if;
  end loop;
end $$;
