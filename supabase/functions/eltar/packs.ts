// Общее для новых команд беседы: каждый модуль сам смотрит, его ли это слово. chat.ts знает только этот вид.
import type { IncomingMessage, View } from "./bot.ts";
import type { Payload } from "./vk.ts";

export interface Ask {
  m: IncomingMessage; peer: number; u: number; inChat: boolean;
  /** текст без упоминаний: строчными и как написан */
  t: string; raw: string;
  /** кому: ответ, пересылка или упоминание */
  to: number | null;
}
export interface Pack {
  /** имя модуля в кнопках: { a: "pk", m: id } */
  id: string;
  command(x: Ask): Promise<View | null>;
  press?(u: number, peer: number, p: Payload): Promise<View>;
}

const LINKS = /\[(?:id|club|public)\d+\|[^\]]*\]|(?:https?:\/\/)?vk\.(?:com|ru)\/id\d+/g;
export function ask(m: IncomingMessage, text: string, inChat: boolean, to: number | null): Ask {
  const raw = text.replace(LINKS, " ").replace(/[^\S\n]+/g, " ").trim();
  return { m, peer: m.peer_id, u: m.from_id, inChat, to, raw, t: raw.toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ").replace(/[.!?]+$/, "").trim() };
}
export const MEDALS = (i: number) => ["🥇", "🥈", "🥉"][i] ?? `${i + 1}.`;
