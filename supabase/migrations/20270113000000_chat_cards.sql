-- Карточки беседы: одно живое сообщение на игру, бот держит его внизу чата.
-- Слоты: raid:7, dig:3, party:5, ttt:2, hunt, u:<игрок> (короткий ответ лично игроку, если личка закрыта),
-- dm:<игрок> (игрок сутки может листать меню этой беседы из лички).
set search_path = eltar;

create table if not exists chat_cards (
  peer_id bigint not null,
  slot    text not null,
  cmid    bigint not null,
  body    jsonb not null default '{}',
  stick   boolean not null default false,
  until   timestamptz not null,
  sent_at timestamptz not null,
  primary key (peer_id, slot)
);
create index if not exists chat_cards_until_idx on chat_cards (until);
alter table chat_cards enable row level security;

-- Новая карточка в слоте. Ответ: номера старых сообщений, которые пора удалить (p_solo - все того же вида).
create or replace function c_card_set(
  p_peer bigint, p_slot text, p_cmid bigint, p_body jsonb, p_stick boolean, p_solo boolean, p_until timestamptz, p_now timestamptz
)
returns jsonb language plpgsql set search_path = eltar as $$
declare v_old jsonb;
begin
  perform pg_advisory_xact_lock(hashtextextended('card:' || p_peer, 0));
  delete from chat_cards where until < p_now - interval '2 days';
  with d as (
    delete from chat_cards where peer_id = p_peer
      and (slot = p_slot or (p_solo and split_part(slot, ':', 1) = split_part(p_slot, ':', 1))) returning cmid
  ) select coalesce(jsonb_agg(cmid), '[]'::jsonb) into v_old from d;
  insert into chat_cards (peer_id, slot, cmid, body, stick, until, sent_at)
    values (p_peer, p_slot, p_cmid, p_body, p_stick, p_until, p_now);
  return v_old;
end $$;

create or replace function c_card_get(p_peer bigint, p_slot text, p_now timestamptz)
returns bigint language sql stable set search_path = eltar as $$
  select cmid from chat_cards where peer_id = p_peer and slot = p_slot and until > p_now;
$$;

-- Карточка изменилась: запомнить вид и вернуть номер живого сообщения.
create or replace function c_card_body(p_peer bigint, p_slot text, p_body jsonb, p_until timestamptz)
returns bigint language sql set search_path = eltar as $$
  update chat_cards set body = p_body, until = p_until where peer_id = p_peer and slot = p_slot returning cmid;
$$;

create or replace function c_card_drop(p_peer bigint, p_slot text)
returns bigint language sql set search_path = eltar as $$
  delete from chat_cards where peer_id = p_peer and slot = p_slot returning cmid;
$$;

-- Карточки, которые увело вверх: каждую забирает только один обработчик.
create or replace function c_card_due(p_peer bigint, p_cmid bigint, p_gap integer, p_secs integer, p_now timestamptz)
returns jsonb language sql set search_path = eltar as $$
  with d as (
    update chat_cards set sent_at = p_now where peer_id = p_peer and stick and until > p_now
      and cmid <= p_cmid - p_gap and sent_at <= p_now - make_interval(secs => p_secs)
      returning slot, cmid, body
  ) select coalesce(jsonb_agg(to_jsonb(d)), '[]'::jsonb) from d;
$$;

-- Карточка переехала. Ответ: свежий вид; null - пока отправляли, её закрыли или заменили.
create or replace function c_card_move(p_peer bigint, p_slot text, p_old bigint, p_new bigint)
returns jsonb language sql set search_path = eltar as $$
  update chat_cards set cmid = p_new where peer_id = p_peer and slot = p_slot and cmid = p_old returning body;
$$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'eltar' and p.proname like 'c\_card\_%'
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
