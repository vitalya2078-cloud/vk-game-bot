-- Телеграм живёт в своём мире: схема eltar_tg устроена как eltar, а люди, герои, беседы, топы и золото в ней свои.
-- Функция сверяет устройство eltar_tg с eltar и доводит его: таблицы, столбцы, ключи, функции, триггеры. Данные не переносит,
-- кроме картинок бота (media). Её зовут в конце каждой новой миграции: select eltar.mirror();
create or replace function eltar.mirror() returns text
language plpgsql set search_path = pg_catalog set check_function_bodies = off as $$
declare a oid := 'eltar'::regnamespace; b oid; r record; d text; n int := 0;
begin
  create schema if not exists eltar_tg;
  b := 'eltar_tg'::regnamespace;
  create or replace function eltar_tg.re(t text) returns text language sql immutable set search_path = pg_catalog
    as 'select regexp_replace(t, ''\meltar\M(?!-)'', ''eltar_tg'', ''g'')';

  for r in select c.relname from pg_class c where c.relnamespace = a and c.relkind = 'S'
    and not exists (select 1 from pg_depend x where x.objid = c.oid and x.deptype = 'i') loop
    execute format('create sequence if not exists eltar_tg.%I', r.relname);
  end loop;

  for r in select c.oid, c.relname from pg_class c where c.relnamespace = a and c.relkind = 'r'
    and not exists (select 1 from pg_class z where z.relnamespace = b and z.relname = c.relname and z.relkind = 'r') loop
    execute format('create table eltar_tg.%1$I (like eltar.%1$I including all)', r.relname); n := n + 1;
  end loop;
  for r in select c.relname from pg_class c where c.relnamespace = b and c.relkind = 'r' and not c.relrowsecurity loop
    execute format('alter table eltar_tg.%I enable row level security', r.relname);
  end loop;

  -- столбцы уже созданных таблиц
  for r in select c.relname, x.attname, format_type(x.atttypid, x.atttypmod) ty, x.attnotnull nn, x.attgenerated::text g, eltar_tg.re(pg_get_expr(f.adbin, f.adrelid)) def,
      y.attname has, format_type(y.atttypid, y.atttypmod) ty2, y.attnotnull nn2
    from pg_class c join pg_attribute x on x.attrelid = c.oid and x.attnum > 0 and not x.attisdropped
    left join pg_attrdef f on f.adrelid = c.oid and f.adnum = x.attnum
    left join pg_class q on q.relnamespace = b and q.relname = c.relname and q.relkind = 'r'
    left join pg_attribute y on y.attrelid = q.oid and y.attname = x.attname and not y.attisdropped
    where c.relnamespace = a and c.relkind = 'r' order by c.relname, x.attnum loop
    if r.has is null then
      execute format('alter table eltar_tg.%I add column %I %s%s%s', r.relname, r.attname, r.ty,
        case when r.def is null then '' when r.g <> '' then ' generated always as (' || r.def || ') stored' else ' default ' || r.def end, case when r.nn then ' not null' else '' end);
      n := n + 1;
    else
      if r.ty <> r.ty2 then execute format('alter table eltar_tg.%I alter column %2$I type %3$s using %2$I::%3$s', r.relname, r.attname, r.ty); end if;
      if r.nn <> r.nn2 then execute format('alter table eltar_tg.%I alter column %I %s not null', r.relname, r.attname, case when r.nn then 'set' else 'drop' end); end if;
    end if;
  end loop;
  for r in select c.relname, y.attname from pg_class c join pg_attribute y on y.attrelid = c.oid and y.attnum > 0 and not y.attisdropped
    where c.relnamespace = b and c.relkind = 'r' and exists (select 1 from pg_class z where z.relnamespace = a and z.relname = c.relname)
      and not exists (select 1 from pg_attribute x join pg_class z on z.oid = x.attrelid where z.relnamespace = a and z.relname = c.relname and x.attname = y.attname and not x.attisdropped) loop
    execute format('alter table eltar_tg.%I drop column %I cascade', r.relname, r.attname);
  end loop;

  for r in select c.relname, eltar_tg.re(pg_get_viewdef(c.oid)) def from pg_class c where c.relnamespace = a and c.relkind = 'v' loop
    execute format('create or replace view eltar_tg.%I as %s', r.relname, r.def);
  end loop;

  -- функции: лишние убрать, новые и изменённые поставить
  for r in select p.oid::regprocedure f from pg_proc p where p.pronamespace = b and p.proname <> 're'
    and not exists (select 1 from pg_proc q where q.pronamespace = a and q.proname = p.proname and eltar_tg.re(pg_get_function_identity_arguments(q.oid)) = pg_get_function_identity_arguments(p.oid)) loop
    execute format('drop function %s cascade', r.f);
  end loop;
  for r in select eltar_tg.re(pg_get_functiondef(q.oid)) def, p.oid::regprocedure f, pg_get_functiondef(p.oid) old
    from pg_proc q left join pg_proc p on p.pronamespace = b and p.proname = q.proname and pg_get_function_identity_arguments(p.oid) = eltar_tg.re(pg_get_function_identity_arguments(q.oid))
    where q.pronamespace = a and q.proname <> 'mirror' loop
    continue when r.def = r.old;
    begin
      execute r.def;
    exception when invalid_function_definition then
      execute format('drop function %s cascade', r.f);
      execute r.def;
    end;
    n := n + 1;
  end loop;

  -- значения по умолчанию: свои счётчики и свои функции
  for r in select c.relname, x.attname, eltar_tg.re(pg_get_expr(f.adbin, f.adrelid)) def, pg_get_expr(g.adbin, g.adrelid) old
    from pg_class c join pg_attribute x on x.attrelid = c.oid and x.attnum > 0 and not x.attisdropped and x.attgenerated = ''
    left join pg_attrdef f on f.adrelid = c.oid and f.adnum = x.attnum
    join pg_class q on q.relnamespace = b and q.relname = c.relname and q.relkind = 'r'
    join pg_attribute y on y.attrelid = q.oid and y.attname = x.attname and y.attidentity = ''
    left join pg_attrdef g on g.adrelid = q.oid and g.adnum = y.attnum
    where c.relnamespace = a and c.relkind = 'r' loop
    continue when r.def is not distinct from r.old;
    execute format('alter table eltar_tg.%I alter column %I %s', r.relname, r.attname, coalesce('set default ' || r.def, 'drop default'));
  end loop;

  -- ограничения (сначала уникальные ключи, потом ссылки) и индексы
  for r in select z.relname, k.conname from pg_constraint k join pg_class z on z.oid = k.conrelid
    where k.connamespace = b and k.contype in ('c', 'f', 'u', 'p') and exists (select 1 from pg_class o where o.relnamespace = a and o.relname = z.relname)
      and not exists (select 1 from pg_constraint q join pg_class o on o.oid = q.conrelid where q.connamespace = a and o.relname = z.relname and eltar_tg.re(pg_get_constraintdef(q.oid)) = pg_get_constraintdef(k.oid))
    order by k.contype = 'f' desc loop
    execute format('alter table eltar_tg.%I drop constraint if exists %I cascade', r.relname, r.conname);
  end loop;
  for r in select z.relname, k.conname, eltar_tg.re(pg_get_constraintdef(k.oid)) def from pg_constraint k join pg_class z on z.oid = k.conrelid
    where k.connamespace = a and k.contype in ('c', 'f', 'u', 'p')
      and not exists (select 1 from pg_constraint q join pg_class o on o.oid = q.conrelid where q.connamespace = b and o.relname = z.relname and pg_get_constraintdef(q.oid) = eltar_tg.re(pg_get_constraintdef(k.oid)))
    order by k.contype = 'f' loop
    execute format('alter table eltar_tg.%I add constraint %I %s', r.relname, r.conname, r.def);
  end loop;
  for r in select c.relname, eltar_tg.re(pg_get_indexdef(i.indexrelid)) def from pg_index i join pg_class c on c.oid = i.indexrelid join pg_class t on t.oid = i.indrelid
    where c.relnamespace = a and not exists (select 1 from pg_constraint k where k.conindid = i.indexrelid and k.contype in ('p', 'u'))
      and not exists (select 1 from pg_index j join pg_class z on z.oid = j.indexrelid where z.relnamespace = b
        and regexp_replace(pg_get_indexdef(j.indexrelid), ' INDEX \S+ ON ', ' ON ') = regexp_replace(eltar_tg.re(pg_get_indexdef(i.indexrelid)), ' INDEX \S+ ON ', ' ON ')) loop
    execute r.def;
  end loop;

  for r in select c.relname, t.tgname from pg_trigger t join pg_class c on c.oid = t.tgrelid where c.relnamespace = b and not t.tgisinternal loop
    execute format('drop trigger %I on eltar_tg.%I', r.tgname, r.relname);
  end loop;
  for r in select eltar_tg.re(pg_get_triggerdef(t.oid)) def from pg_trigger t join pg_class c on c.oid = t.tgrelid where c.relnamespace = a and not t.tgisinternal loop
    execute r.def;
  end loop;

  revoke all on all functions in schema eltar_tg from public;
  revoke all on all tables in schema eltar_tg from public;
  for r in select rolname from pg_roles where rolname in ('anon', 'authenticated') loop
    execute format('revoke all on all functions in schema eltar_tg from %1$I; revoke all on all tables in schema eltar_tg from %1$I', r.rolname);
  end loop;

  -- картинки бота общие: это оформление, а не данные людей
  delete from eltar_tg.media;
  insert into eltar_tg.media select * from eltar.media;
  return 'обновлено: ' || n;
end $$;
do $$ declare r text; begin
  revoke all on function eltar.mirror() from public;
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then execute format('revoke all on function eltar.mirror() from %I', r); end if;
  end loop;
end $$;
select eltar.mirror();
-- стартовые строки мира: ничьи земли и пустая казна
insert into eltar_tg.kv (key, value) values ('ranks_v1', 'done') on conflict do nothing;
insert into eltar_tg.treasury (id, gold) values (1, 0) on conflict do nothing;
insert into eltar_tg.chat_lands (land, hp, max_hp) select land, max_hp, max_hp from eltar.chat_lands on conflict do nothing;
insert into eltar_tg.war_lands (land, owner) select land, land % 3 from eltar.war_lands on conflict do nothing;
