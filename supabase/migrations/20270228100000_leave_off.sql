-- Автокик вышедших: для новых бесед выключен, админ включает сам в настройках или словами «автокик вкл».
-- Уже созданные беседы не трогаем: у них остаётся то, что стоит.
set search_path = eltar, public;
alter table chats alter column leave_kick set default false;
