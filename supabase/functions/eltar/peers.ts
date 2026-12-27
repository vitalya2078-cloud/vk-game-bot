// Чей это номер в ВК: беседа или человек. У новых страниц номера длинные, от 200 миллиардов, и это не беседы.
export const CHAT_PEER = 2_000_000_000;
export const LONG_ID = 100_000_000_000;
export const isChat = (peer: number): boolean => peer >= CHAT_PEER && peer < LONG_ID;
