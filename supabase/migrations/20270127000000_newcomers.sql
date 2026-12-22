-- Новички беседы: срок на первое сообщение (ext.nk = {d, at}), карточка при входе, анкета.
-- В ext участника: jn - когда вошёл и ещё молчит, jw - когда предупредили, aw - до какого времени ждём анкету.
set search_path = eltar;

create index if not exists chat_members_jn_idx on chat_members (peer_id) where ext ? 'jn';

-- Поток сообщений: первое слово снимает отметку новичка; + ждём ли анкету.
create or replace function c_on_message(p_peer bigint, p_user bigint)
returns jsonb language plpgsql set search_path = eltar as $$
declare m chat_members; c chats;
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
  insert into chat_activity (peer_id, user_id, day, msgs)
  values (p_peer, p_user, ((now() at time zone 'UTC') + interval '3 hours')::date, 1)
  on conflict (peer_id, day, user_id) do update set msgs = chat_activity.msgs + 1;
  select * into c from chats where peer_id = p_peer;
  return jsonb_build_object(
    'muted', m.muted_until is not null and m.muted_until > now(),
    'muted_until', m.muted_until, 'banned', m.banned, 'role', m.role,
    'antilink', c.antilink, 'antimat', c.antimat, 'antiflood', c.antiflood, 'flood_n', m.flood_n,
    'trig', c.trig_n > 0,
    'cext', coalesce(c.ext, '{}'::jsonb),
    'immune', coalesce((m.ext->>'immune')::int, 0),
    'ignore', coalesce((m.ext->>'ignore_until')::timestamptz > now(), false),
    'aw', m.ext->>'aw',
    'quiz', exists (select 1 from chat_quiz q where q.peer_id = p_peer and q.winner is null
                    and q.started_at > now() - interval '120 seconds'),
    'captcha', exists (select 1 from chat_captcha k where k.peer_id = p_peer and k.user_id = p_user and k.until > now()));
end $$;

-- Сколько человек писал в беседах бота: всего и за 30 дней.
create or replace function c_newcomer(p_user bigint)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object(
    'all', (select coalesce(sum(msgs), 0) from chat_members where user_id = p_user),
    'month', (select coalesce(sum(msgs), 0) from chat_activity where user_id = p_user and day > current_date - 30));
$$;
create index if not exists chat_members_user_idx on chat_members (user_id);
create index if not exists chat_activity_user_idx on chat_activity (user_id, day);

-- Кого пора предупредить (за сутки, при сроке в день - за 12 часов) или исключить (предупреждён и время вышло).
-- Срок считаем от входа, но не раньше включения настройки.
create or replace function c_newbies_due(p_now timestamptz)
returns jsonb language sql stable set search_path = eltar as $$
  with q as (
    select m.peer_id, m.user_id, (c.ext->'nk'->>'d')::int d,
      greatest((m.ext->>'jn')::timestamptz, (c.ext->'nk'->>'at')::timestamptz) t0, (m.ext->>'jw')::timestamptz jw
    from chat_members m join chats c using (peer_id)
    where m.ext ? 'jn' and c.ext ? 'nk' and c.bot_admin and not m.banned and not m.ext ? 'left_at'),
  r as (select *, t0 + make_interval(days => d) till, case when d > 1 then interval '24 hours' else interval '12 hours' end lead from q)
  select coalesce(jsonb_agg(jsonb_build_object('peer_id', peer_id, 'user_id', user_id, 'd', d, 'warned', jw is not null)), '[]'::jsonb)
  from (select * from r where (jw is null and p_now >= till - lead) or (jw is not null and p_now >= till and p_now >= jw + lead - interval '15 minutes')
        order by till limit 50) x;
$$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'eltar' and p.proname in ('c_on_message', 'c_newcomer', 'c_newbies_due')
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

reset search_path;
