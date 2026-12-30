-- Сообщения беседы по дням для карточки «Стата»: без тех, кто скрыт из топов, чтобы числа сходились со списком.
create or replace function eltar.c_open_days(p_peer bigint, p_days integer)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(jsonb_build_object('day', d::date, 'msgs', coalesce(a.msgs, 0)) order by d), '[]'::jsonb)
  from generate_series((msk_today() - (p_days - 1))::timestamp, msk_today()::timestamp, interval '1 day') d
  left join (select day, sum(msgs)::int msgs from chat_activity where peer_id = p_peer and not ghost(user_id) group by day) a on a.day = d::date;
$$;
revoke all on function eltar.c_open_days(bigint, integer) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function eltar.c_open_days(bigint, integer) from anon, authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function eltar.c_open_days(bigint, integer) to service_role';
  end if;
end $$;
