-- Ночная копия: кроме героев - беседы целиком (казна, застава, настройки), 7 дней.
set search_path = eltar;

create table if not exists chats_backup (
  day     date not null,
  peer_id bigint not null,
  row     jsonb not null,
  primary key (day, peer_id)
);
alter table chats_backup enable row level security;

create or replace function g_backup()
returns jsonb language plpgsql set search_path = eltar as $$
declare d date := ((now() at time zone 'UTC') + interval '3 hours')::date; n integer; c integer;
begin
  delete from players_backup where day = d or day < d - 7;
  insert into players_backup (day, id, row) select d, id, to_jsonb(p) from players p;
  get diagnostics n = row_count;
  delete from chats_backup where day = d or day < d - 7;
  insert into chats_backup (day, peer_id, row) select d, peer_id, to_jsonb(x) from chats x;
  get diagnostics c = row_count;
  return jsonb_build_object('day', d, 'players', n, 'chats', c);
end $$;

-- первая копия бесед сразу, не дожидаясь ночи
insert into chats_backup (day, peer_id, row)
  select ((now() at time zone 'UTC') + interval '3 hours')::date, peer_id, to_jsonb(x) from chats x on conflict do nothing;
