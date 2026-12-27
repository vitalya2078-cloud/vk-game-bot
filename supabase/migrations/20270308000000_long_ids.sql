-- Длинные номера страниц ВК (от 200 миллиардов) - это люди, а не беседы: у вызова в личке живёт 30 минут и у них.
set search_path = eltar;

create or replace function is_chat(p_peer bigint) returns boolean language sql immutable parallel safe set search_path = eltar
as $$ select p_peer >= 2000000000 and p_peer < 100000000000 $$;

create or replace function g_cleanup() returns jsonb language sql set search_path = eltar as $$
  delete from events where created_at < now() - interval '3 days' or (created_at < now() - interval '1 day' and event_id not like '%:%');
  update duels set status = 'expired' where status = 'open'
    and created_at < now() - case when is_chat(peer_id) then interval '5 minutes' else interval '30 minutes' end;
  delete from duels where created_at < now() - interval '7 days';
  delete from errors where at < now() - interval '30 days';
  delete from market where status <> 'open' and closed_at < now() - interval '30 days';
  delete from web_keys where until <= now();
  delete from web_sessions where until <= now();
  select jsonb_build_object('ok', true);
$$;

create or replace function g_duel_answer(p_id bigint, p_user bigint, p_accept boolean) returns jsonb language plpgsql set search_path = eltar as $$
declare d duels; ttl interval;
begin
  select * into d from duels where id = p_id for update;
  if not found then raise exception 'NO_DUEL'; end if;
  if d.target <> p_user then raise exception 'NOT_YOURS'; end if;
  if d.status <> 'open' then raise exception 'CLOSED'; end if;
  ttl := case when is_chat(d.peer_id) then interval '5 minutes' else interval '30 minutes' end;
  if d.created_at < now() - ttl then
    update duels set status = 'expired' where id = d.id;
    raise exception 'EXPIRED';
  end if;
  update duels set status = case when p_accept then 'accepted' else 'declined' end where id = d.id
  returning * into d;
  return to_jsonb(d);
end $$;

revoke all on function is_chat(bigint) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function is_chat(bigint) from anon, authenticated;
    grant execute on function is_chat(bigint) to service_role;
  end if;
end $$;
reset search_path;
