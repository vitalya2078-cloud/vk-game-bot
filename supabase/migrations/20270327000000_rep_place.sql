-- Место человека по репутации в беседе (порядок тот же, что в «топ реп») и сколько плюсов и минусов он получил за неделю.
create or replace function eltar.c_rep_place(p_peer bigint, p_user bigint)
returns jsonb language sql stable set search_path = eltar as $$
  with t as (
    select user_id, row_number() over (order by rep desc, user_id) n, count(*) over () k
    from chat_members where peer_id = p_peer and not banned and rep <> 0 and not ghost(user_id)
  )
  select jsonb_build_object(
    'place', (select n from t where user_id = p_user), 'of', (select k from t where user_id = p_user),
    'week', (select coalesce(sum(delta), 0) from rep_votes where peer_id = p_peer and target = p_user and at > now() - interval '7 days'));
$$;
revoke all on function eltar.c_rep_place(bigint, bigint) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function eltar.c_rep_place(bigint, bigint) from anon, authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function eltar.c_rep_place(bigint, bigint) to service_role';
  end if;
end $$;
