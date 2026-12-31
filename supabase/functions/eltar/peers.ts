// Чей это номер: беседа или человек. У новых страниц ВК номера длинные, от 200 миллиардов, и это не беседы.
// Люди и группы Телеграма живут под внутренними номерами (tg.ts): в тех же таблицах, но не совпадая с ВК.
export const CHAT_PEER = 2_000_000_000;
export const LONG_ID = 100_000_000_000;
export const TG_USER = 1_900_000_000, TG_USER_END = 1_999_000_000, TG_CHAT = 50_000_000_000;
export const isChat = (peer: number): boolean => peer >= CHAT_PEER && peer < LONG_ID;
export const isTgUser = (id: number): boolean => id >= TG_USER && id < TG_USER_END;
export const isTgChat = (peer: number): boolean => peer >= TG_CHAT && peer < LONG_ID;
export const isTg = (peer: number): boolean => isTgUser(peer) || isTgChat(peer);
