-- Песни: номер сообщения (вложение чужой песни ВК может не показать, тогда пересылаем само сообщение), список полки для страниц и поиска.
set search_path = eltar;
alter table chat_songs add column if not exists cmid bigint;
drop function if exists c_song_add(bigint, text, text, bigint, integer);
create or replace function c_song_add(p_peer bigint, p_att text, p_title text, p_by bigint, p_max integer, p_cmid bigint default null)
returns boolean language plpgsql set search_path = eltar as $$
begin
  insert into chat_songs (peer_id, att, title, by_id, cmid) values (p_peer, p_att, left(p_title, 120), p_by, p_cmid) on conflict do nothing;
  if not found then return false; end if;
  delete from chat_songs where id in (select id from chat_songs where peer_id = p_peer order by id desc offset p_max);
  return true;
end $$;
create or replace function c_song_list(p_peer bigint, p_off integer, p_limit integer)
returns jsonb language sql stable set search_path = eltar as $$
  select jsonb_build_object('n', (select count(*) from chat_songs where peer_id = p_peer), 'list', coalesce((
    select jsonb_agg(jsonb_build_object('id', x.id, 'att', x.att, 'title', x.title, 'cmid', x.cmid) order by x.id desc)
    from (select * from chat_songs where peer_id = p_peer order by id desc offset greatest(0, p_off) limit p_limit) x), '[]'::jsonb));
$$;
create or replace function c_song_get(p_peer bigint, p_skip bigint)
returns jsonb language sql volatile set search_path = eltar as $$
  select jsonb_build_object('id', id, 'peer', peer_id, 'att', att, 'title', title, 'cmid', cmid,
    'n', (select count(*) from chat_songs where peer_id = p_peer and p_peer <> 0), 'all', (select count(*) from chat_songs where peer_id = 0))
  from chat_songs where peer_id in (0, p_peer) order by (id = coalesce(p_skip, 0)), random() limit 1;
$$;
do $$
declare f record;
begin
  for f in select p.oid::regprocedure sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'eltar' and p.proname in ('c_song_add', 'c_song_list') loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon, authenticated', f.sig); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f.sig); end if;
  end loop;
end $$;
-- эта песня пришла до номеров каталога
update chat_songs set att = 'audio-2001960160_154960160' where att = 'audio608884117_456240115';
reset search_path;
