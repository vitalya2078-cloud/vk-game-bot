-- Команды, которых у нас нет: только слово и сколько раз его просили за неделю. Ни людей, ни бесед, ни текста.
set search_path = eltar;

create table if not exists missed (
  word text primary key check (char_length(word) between 2 and 45),
  n integer not null default 1
);
alter table missed enable row level security;

create or replace function g_miss_add(p_word text)
returns jsonb language plpgsql set search_path = eltar as $$
begin
  update missed set n = n + 1 where word = p_word;
  if not found and (select count(*) from missed) < 1000 then
    insert into missed (word) values (p_word) on conflict (word) do update set n = missed.n + 1;
  end if;
  return '{}'::jsonb;
end $$;

create or replace function g_miss_top(p_limit integer)
returns jsonb language sql stable set search_path = eltar as $$
  select coalesce(jsonb_agg(to_jsonb(q)), '[]'::jsonb) from (select word, n from missed order by n desc, word limit p_limit) q;
$$;

create or replace function g_miss_clear()
returns jsonb language plpgsql set search_path = eltar as $$
begin
  delete from missed where true;
  return '{}'::jsonb;
end $$;

do $$ declare f text; begin
  foreach f in array array['g_miss_add(text)', 'g_miss_top(integer)', 'g_miss_clear()'] loop
    execute 'revoke all on function eltar.' || f || ' from public';
    if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on function eltar.' || f || ' from anon, authenticated'; end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute 'grant execute on function eltar.' || f || ' to service_role'; end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'service_role') then grant all on missed to service_role; end if;
end $$;

reset search_path;
