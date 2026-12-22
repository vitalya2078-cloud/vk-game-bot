-- Клад дракона: общий призовой фонд игорного дома (в eltar.kv «jackpot»).
set search_path = eltar;

/** Пополнить клад на p_add; p_share > 0 - забрать эту долю. Меньше p_base клад не бывает. */
create or replace function g_jackpot(p_add bigint, p_share numeric, p_base bigint)
returns jsonb language plpgsql set search_path = eltar as $$
declare v bigint; w bigint := 0;
begin
  insert into kv (key, value) values ('jackpot', p_base::text) on conflict (key) do nothing;
  select value::bigint into v from kv where key = 'jackpot' for update;
  v := v + greatest(p_add, 0);
  if p_share > 0 then
    w := floor(v * least(p_share, 1))::bigint;
    v := greatest(v - w, p_base);
  end if;
  update kv set value = v::text, updated_at = now() where key = 'jackpot';
  return jsonb_build_object('pool', v, 'won', w);
end $$;

do $$
begin
  revoke all on function g_jackpot(bigint, numeric, bigint) from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function g_jackpot(bigint, numeric, bigint) from anon, authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function g_jackpot(bigint, numeric, bigint) to service_role;
  end if;
end $$;
