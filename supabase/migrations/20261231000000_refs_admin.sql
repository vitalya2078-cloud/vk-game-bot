-- Рефералы трёх уровней, админ-команды (номер героя, рассылка), утренняя сводка владельцу.
set search_path = eltar;

-- Приглашение без циклов: пригласивший не может быть ниже приглашённого в его же цепочке.
create or replace function g_ref_set(p_invitee bigint, p_inviter bigint)
returns jsonb language plpgsql set search_path = eltar as $$
declare cur bigint := p_inviter; i integer := 0;
begin
  if p_invitee = p_inviter then raise exception 'SELF'; end if;
  if not exists (select 1 from players where id = p_inviter) then raise exception 'NO_PLAYER'; end if;
  while cur is not null and i < 100 loop
    if cur = p_invitee then raise exception 'CYCLE'; end if;
    select inviter into cur from referrals where invitee = cur;
    i := i + 1;
  end loop;
  insert into referrals (invitee, inviter) values (p_invitee, p_inviter) on conflict do nothing;
  return jsonb_build_object('ok', found);
end $$;

-- Цепочка пригласивших: [1-й уровень, 2-й, 3-й].
create or replace function g_ref_chain(p_invitee bigint)
returns jsonb language plpgsql stable set search_path = eltar as $$
declare cur bigint := p_invitee; nxt bigint; out jsonb := '[]'::jsonb; i integer := 0;
begin
  while i < 3 loop
    select inviter into nxt from referrals where invitee = cur;
    exit when nxt is null or nxt = p_invitee or out @> to_jsonb(nxt);
    out := out || to_jsonb(nxt);
    cur := nxt;
    i := i + 1;
  end loop;
  return out;
end $$;

-- Сеть приглашённых по уровням: всего и дошедших до награды.
create or replace function g_ref_tree(p_inviter bigint)
returns jsonb language sql stable set search_path = eltar as $$
  with recursive t(id, lvl, rewarded, path) as (
    select invitee, 1, rewarded, array[p_inviter, invitee] from referrals where inviter = p_inviter
    union all
    select r.invitee, t.lvl + 1, r.rewarded, t.path || r.invitee
    from referrals r join t on r.inviter = t.id
    where t.lvl < 3 and not r.invitee = any(t.path)
  )
  select coalesce(jsonb_agg(jsonb_build_object('lvl', lvl, 'all', n, 'rewarded', rw) order by lvl), '[]'::jsonb)
  from (select lvl, count(*) n, count(*) filter (where rewarded) rw from t group by lvl) x;
$$;

-- Номер героя (админ): только свободный.
create or replace function g_admin_num(p_id bigint, p_num bigint)
returns jsonb language plpgsql set search_path = eltar as $$
declare old bigint;
begin
  if p_num < 1 then raise exception 'BAD_NUM'; end if;
  select num into old from players where id = p_id for update;
  if not found then return null; end if;
  if exists (select 1 from players where num = p_num and id <> p_id) then raise exception 'NUM_TAKEN'; end if;
  update players set num = p_num, version = version + 1 where id = p_id;
  return jsonb_build_object('old', old, 'num', p_num);
end $$;

-- Кому слать рассылку: все герои, кроме заблокированных и закрывших сообщения.
create or replace function g_broadcast_ids()
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(id order by last_seen desc), '[]'::jsonb)
  from players where not banned and coalesce((data->>'nb')::boolean, false) = false;
$$;

-- Утренняя сводка за последние сутки.
create or replace function g_daily_report()
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object(
    'players', (select count(*) from players),
    'new_day', (select count(*) from players where created_at > now() - interval '1 day'),
    'active_day', (select count(*) from players where last_seen > now() - interval '1 day'),
    'active_week', (select count(*) from players where last_seen > now() - interval '7 days'),
    'donors', (select count(*) from donors where active and until > now()),
    'pays_day', (select count(*) from donut_log where kind in ('create', 'prolonged') and at > now() - interval '1 day'),
    'rub_day', (select coalesce(sum(amount), 0) from donut_log where kind in ('create', 'prolonged') and at > now() - interval '1 day'),
    'cancel_day', (select count(*) from donut_log where kind = 'cancelled' and at > now() - interval '1 day'),
    'refs_day', (select count(*) from referrals where created_at > now() - interval '1 day'),
    'treasury', (select coalesce(gold, 0) from treasury where id = 1),
    'errors_day', (select count(*) from errors where at > now() - interval '1 day'),
    'top', (select jsonb_build_object('name', name, 'level', level, 'num', num) from players where not banned order by level desc, xp desc limit 1),
    'newbies', (select coalesce(jsonb_agg(jsonb_build_object('name', name, 'num', num, 'level', level) order by created_at desc), '[]'::jsonb)
                from (select * from players where created_at > now() - interval '1 day' order by created_at desc limit 5) x)
  );
$$;

-- права: только сервисная роль (как у остальных функций бота)
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p
           join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'eltar' and p.proname in ('g_ref_set', 'g_ref_chain', 'g_ref_tree', 'g_admin_num', 'g_broadcast_ids', 'g_daily_report')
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
