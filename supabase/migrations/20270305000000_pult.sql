-- Пульт владельца: прочитать и поправить одну величину вне героя, прибавить или поставить величину всем сразу.
-- Кто владелец, проверяет бот; здесь только белый список таблиц и столбцов.
set search_path = eltar;

create or replace function g_own_row(p_kind text, p_a bigint, p_b bigint)
returns jsonb language plpgsql stable set search_path = eltar as $$
begin
  return case p_kind
    when 'guild' then (select to_jsonb(g) from guilds g where id = p_a)
    when 'purse' then (select to_jsonb(p) - 'data' from purse p where user_id = p_a)
    when 'member' then (select to_jsonb(m) from chat_members m where peer_id = p_a and user_id = p_b)
    when 'spark' then (select to_jsonb(s) from chat_sparks s where peer_id = p_a and user_id = p_b)
    when 'chat' then (select to_jsonb(c) - 'ext' - 'admins' from chats c where peer_id = p_a)
    when 'boss' then (select to_jsonb(w) from world_boss w where ended_at is null order by id desc limit 1)
    when 'chats' then (select coalesce(jsonb_agg(jsonb_build_object('id', peer_id, 't', coalesce(title, '')) order by peer_id), '[]') from (select peer_id, title from chats order by peer_id limit 500) q)
    when 'guilds' then (select coalesce(jsonb_agg(jsonb_build_object('id', id, 't', name) order by id), '[]') from (select id, name from guilds order by id limit 500) q)
    when 'people' then (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'num', num, 't', name, 'l', level)), '[]') from (select id, num, name, level from humans order by last_seen desc nulls last limit 6 offset greatest(p_a, 0)) q)
    else null end;
end $$;

-- Возвращает прежнее значение: {"old": ...}; null - нет такой строки. Величину вне списка менять нельзя.
create or replace function g_own_set(p_kind text, p_a bigint, p_b bigint, p_col text, p_val text)
returns jsonb language plpgsql set search_path = eltar as $$
declare t text; w text; ty text; r jsonb; old jsonb; ver text := '';
begin
  if not (p_kind || '.' || p_col = any (array[
    'guild.name', 'guild.treasury', 'guild.level', 'guild.mode', 'guild.wp', 'purse.cash',
    'member.msgs', 'member.rep', 'member.warns', 'member.nick', 'member.about', 'spark.n', 'spark.xp',
    'chat.welcome', 'chat.rules', 'chat.warn_limit', 'chat.fort_xp', 'chat.raids_won', 'chat.bank_gold', 'chat.bank_herb', 'chat.bank_ore',
    'boss.hp', 'boss.max_hp', 'hero.cls'])) then raise exception 'BAD_COL'; end if;
  t := case p_kind when 'guild' then 'guilds' when 'purse' then 'purse' when 'member' then 'chat_members' when 'spark' then 'chat_sparks'
    when 'chat' then 'chats' when 'boss' then 'world_boss' else 'players' end;
  w := case p_kind when 'purse' then 'user_id = $1' when 'member' then 'peer_id = $1 and user_id = $2' when 'spark' then 'peer_id = $1 and user_id = $2'
    when 'chat' then 'peer_id = $1' when 'boss' then 'ended_at is null' else 'id = $1' end;
  if p_kind in ('purse', 'hero') then ver := ', version = version + 1'; end if;
  select format_type(a.atttypid, a.atttypmod) into ty from pg_attribute a where a.attrelid = ('eltar.' || t)::regclass and a.attname = p_col and not a.attisdropped;
  execute format('select to_jsonb(x) from (select %I as v from %I where %s and ($2 is not null or true) limit 1 for update) x', p_col, t, w) into r using p_a, p_b;
  if r is null then return null; end if;
  old := r -> 'v';
  execute format('update %I set %I = $3::%s%s where %s and ($2 is not null or true)', t, p_col, ty, ver, w) using p_a, p_b, p_val;
  return jsonb_build_object('old', old);
end $$;

-- Всем живым игрокам: прибавить (p_set = false) или поставить. p_path - «gold» или «data.mats.ore»; p_init - раздел данных, если его ещё нет.
create or replace function g_own_all(p_path text, p_val numeric, p_set boolean, p_init jsonb, p_max numeric)
returns integer language plpgsql set search_path = eltar as $$
declare n integer; a text[] := string_to_array(p_path, '.');
begin
  if a[1] <> 'data' then
    if not (p_path = any (array['gold', 'gems', 'level', 'xp', 'pvp'])) then raise exception 'BAD_COL'; end if;
    execute format('update players p set %1$I = least($3, greatest(0, case when $2 then 0 else p.%1$I end + $1)), version = p.version + 1
      from humans h where h.id = p.id and not p.banned', p_path) using p_val, p_set, p_max;
  else
    a := a[2:];
    if array_length(a, 1) not between 1 and 2 then raise exception 'BAD_COL'; end if;
    update players p set version = p.version + 1, data = jsonb_set(q.d, a,
      to_jsonb(least(p_max, greatest(0, case when p_set then 0 else coalesce((q.d #>> a)::numeric, 0) end + p_val))), true)
    from (select h.id, case when array_length(a, 1) = 1 or jsonb_typeof(h.data -> a[1]) = 'object' then h.data else h.data || coalesce(p_init, jsonb_build_object(a[1], '{}'::jsonb)) end as d
          from humans h where not h.banned) q
    where q.id = p.id;
  end if;
  get diagnostics n = row_count;
  return n;
end $$;

do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'eltar' and p.proname in ('g_own_row', 'g_own_set', 'g_own_all') loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon, authenticated', f.sig); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f.sig); end if;
  end loop;
end $$;

reset search_path;
