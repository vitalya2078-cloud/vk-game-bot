-- «+++» под сообщением - сразу три голоса (до пяти); предел дня считает голоса, а не сообщения.
set search_path = eltar;
create or replace function c_rep_vote(p_peer bigint, p_giver bigint, p_target bigint, p_msg bigint, p_delta integer, p_cap integer, p_min integer)
returns jsonb language plpgsql set search_path = eltar as $$
declare v rep_votes; r integer; n integer; d integer := p_delta; st text := 'ok'; day0 timestamptz := date_trunc('day', now() at time zone 'Europe/Moscow') at time zone 'Europe/Moscow';
begin
  if p_giver = p_target then raise exception 'SELF'; end if;
  if p_delta not between -5 and 5 or p_delta = 0 then raise exception 'BAD_AMOUNT'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_peer || ':' || p_giver, 7));
  if p_min > 0 and coalesce((select msgs from chat_members where peer_id = p_peer and user_id = p_giver), 0) < p_min then
    return jsonb_build_object('st', 'new');
  end if;
  select coalesce(sum(abs(delta)), 0) into n from rep_votes where peer_id = p_peer and giver = p_giver and target = p_target and at >= day0;
  select * into v from rep_votes where peer_id = p_peer and giver = p_giver and target = p_target and msg = p_msg;
  if found and sign(v.delta) = sign(p_delta) then return jsonb_build_object('st', 'same'); end if;
  if found then
    d := p_delta - v.delta; st := 'turn';
    update rep_votes set delta = p_delta where peer_id = p_peer and giver = p_giver and target = p_target and msg = p_msg;
  else
    if p_cap > 0 and n >= p_cap then return jsonb_build_object('st', 'cap'); end if;
    if p_cap > 0 and n + abs(d) > p_cap then d := sign(d) * (p_cap - n); end if; -- сколько осталось на сегодня
    insert into rep_votes (peer_id, giver, target, msg, delta) values (p_peer, p_giver, p_target, p_msg, d);
    n := n + abs(d);
  end if;
  insert into chat_members (peer_id, user_id, rep) values (p_peer, p_target, d)
  on conflict (peer_id, user_id) do update set rep = chat_members.rep + d returning rep into r;
  if random() < 0.02 then delete from rep_votes where at < now() - interval '90 days'; end if;
  return jsonb_build_object('st', st, 'rep', r, 'n', n, 'd', d);
end $$;
reset search_path;
