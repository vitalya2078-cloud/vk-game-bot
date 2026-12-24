-- Репутация: один голос человека за одно сообщение, без ожидания. Передумал - голос меняется.
set search_path = eltar;

create table if not exists rep_votes (
  peer_id bigint not null, giver bigint not null, target bigint not null, msg bigint not null,
  delta smallint not null, at timestamptz not null default now(),
  primary key (peer_id, giver, target, msg)
);
create index if not exists rep_votes_at_idx on rep_votes (at);
alter table rep_votes enable row level security;

-- p_cap - сколько голосов в день от одного одному засчитать, p_min - сколько своих сообщений нужно; 0 - без ограничения.
create or replace function c_rep_vote(p_peer bigint, p_giver bigint, p_target bigint, p_msg bigint, p_delta integer, p_cap integer, p_min integer)
returns jsonb language plpgsql set search_path = eltar as $$
declare v rep_votes; r integer; n integer; d integer := p_delta; st text := 'ok'; day0 timestamptz := date_trunc('day', now() at time zone 'Europe/Moscow') at time zone 'Europe/Moscow';
begin
  if p_giver = p_target then raise exception 'SELF'; end if;
  if p_delta not in (-1, 1) then raise exception 'BAD_AMOUNT'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_peer || ':' || p_giver, 7));
  if p_min > 0 and coalesce((select msgs from chat_members where peer_id = p_peer and user_id = p_giver), 0) < p_min then
    return jsonb_build_object('st', 'new');
  end if;
  select count(*) into n from rep_votes where peer_id = p_peer and giver = p_giver and target = p_target and at >= day0;
  select * into v from rep_votes where peer_id = p_peer and giver = p_giver and target = p_target and msg = p_msg;
  if found and v.delta = p_delta then return jsonb_build_object('st', 'same'); end if;
  if found then
    d := 2 * p_delta; st := 'turn';
    update rep_votes set delta = p_delta where peer_id = p_peer and giver = p_giver and target = p_target and msg = p_msg;
  else
    if p_cap > 0 and n >= p_cap then return jsonb_build_object('st', 'cap'); end if;
    insert into rep_votes (peer_id, giver, target, msg, delta) values (p_peer, p_giver, p_target, p_msg, p_delta);
    n := n + 1;
  end if;
  insert into chat_members (peer_id, user_id, rep) values (p_peer, p_target, d)
  on conflict (peer_id, user_id) do update set rep = chat_members.rep + d returning rep into r;
  if random() < 0.02 then delete from rep_votes where at < now() - interval '90 days'; end if;
  return jsonb_build_object('st', st, 'rep', r, 'n', n);
end $$;

-- Своя репутация и роли переезжают вместе с остальными настройками.
create or replace function c_chat_copy(p_from bigint, p_to bigint)
returns jsonb language plpgsql set search_path = eltar as $$
declare s chats; v_n integer; v_t integer;
  keys text[] := array['rep','roles','ro','np','say','qq','mus','mem','rpic','aliases','off','words','rnames','letters','weekly','rp18','rpall','rpnk','kbAll','anon','lv','bg','raid','wmin','lim','lb','pfx','nm','card','qd','pg','bdg','act','fl','ld','apl','age','sl','rpb'];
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

do $$ declare f text; begin
  foreach f in array array['c_rep_vote(bigint, bigint, bigint, bigint, integer, integer, integer)', 'c_chat_copy(bigint, bigint)'] loop
    execute 'revoke all on function eltar.' || f || ' from public';
    if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on function eltar.' || f || ' from anon, authenticated'; end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute 'grant execute on function eltar.' || f || ' to service_role'; end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on table eltar.rep_votes from anon, authenticated; end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then grant all on table eltar.rep_votes to service_role; end if;
end $$;

reset search_path;
