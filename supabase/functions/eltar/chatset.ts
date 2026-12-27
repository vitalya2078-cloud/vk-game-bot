// Настройки любой беседы словами владельца: «выключи автокик в беседе amore», «поставь настройку Флуд: строго в беседе Тартар».
import type { ChatRow } from "./store.ts";
import { type Opt, optNow, OPTS } from "./options.ts";
import { tidyText } from "./ownwords.ts";

/** Как настройку зовут в разговоре и в журнале, если не так, как в пульте беседы. */
const ALSO: [string, RegExp][] = [
  ["leave", /автокик|вышедш|вышел сам|кто вышел|ушедш/], ["bots", /антибот|чужи\S* бот/], ["links", /антиссыл|^ссылк/], ["mat", /антимат|^мат(?:ы|а)?$/], ["flood", /антифлуд|^флуд/],
  ["captcha", /капч/], ["ai", /нейро|разговор/], ["hot", /18/], ["stk", /стикер/], ["silent", /молчун/], ["quiet", /тихи\S* новичк|молчит с входа/], ["raid", /рейд/], ["newp", /новы\S* страниц/],
  ["lv", /новы\S* уровн|поздравлен/], ["weekly", /итог/], ["say", /болт/], ["quick", /вопрос/], ["age", /возраст/], ["card", /карточк/], ["kb", /кнопки внизу|нижни\S* кноп/], ["memes", /мем/], ["music", /музык/],
  ["anon", /записк/], ["mail", /письм|почт/], ["rep", /репутац/], ["show", /витрин/], ["rating", /рейтинг/], ["dl", /свое дело/], ["bg", /бинго/], ["snow", /снежк/], ["pal", /интерес/], ["rpic", /картинк/],
  ["ladder", /лестниц/], ["warns", /^варн/], ["wdays", /сгора/], ["apl", /возражен|не согласен/], ["calm", /отклик|когда отвечать/], ["term", /срок брака/], ["mara", /марафон/],
];
const bare = (s: string) => tidyText(s).replace(/[«»"]/g, "").replace(/^(?:настройк[уиа]|функци[юия])\s+/, "").trim();
export function optBy(s: string): string | null {
  const t = bare(s), l = Object.entries(OPTS);
  if (t in OPTS) return t;
  return (l.find(([, o]) => bare(o.n) === t) ?? l.find(([, o]) => bare(o.b) === t))?.[0] ?? ALSO.find(([, re]) => re.test(t))?.[0] ?? null;
}
const valBy = (o: Opt, s: string): string | null => {
  const t = bare(s), l = o.v.map(([v, n]) => [v, bare(n)]);
  return (l.find(([v, n]) => v === t || n === t) ?? l.find(([, n]) => t.length > 2 && n.includes(t)))?.[0] ?? null;
};
export type SetPhrase = { chat: string; show: true } | { chat: string; show?: undefined; name: string; id: string | null; v: string | null; off: boolean };
/** null - фраза не о настройке беседы. id или v null - настройка или вариант не узнаны. */
export function setPhrase(raw: string): SetPhrase | null {
  const s = raw.trim().replace(/[.!]+$/, ""), seen = s.match(/^(?:покажи|какие|открой)\s+(?:все\s+)?настройки\s+(?:в\s+)?бесед[ыеу]\s+(.+)$/i);
  if (seen) return { chat: seen[1], show: true };
  const sw = s.match(/^(включи|выключи|отключи)\s+(.+?)\s+(?:в|для)\s+бесед[еыу]\s+(.+)$/i);
  if (sw) {
    const id = optBy(sw[2]), o = id ? OPTS[id] : null, off = !/^вкл/i.test(sw[1]);
    return { chat: sw[3], name: sw[2], id, v: !o || o.always ? null : off ? o.v[0][0] : o.def ?? o.v[1][0], off };
  }
  const st = s.match(/^(?:поставь|измени|смени|поменяй|сделай)\s+настройку\s+(.+?)\s*:\s*(.+?)\s+(?:в|для)\s+бесед[еыу]\s+(.+)$/i);
  if (!st) return null;
  const id = optBy(st[1]);
  return { chat: st[3], name: st[1], id, v: id ? valBy(OPTS[id], st[2]) : null, off: false };
}
export const choices = (id: string) => OPTS[id].v.map(([, n]) => `• ${n}`).join("\n");
/** Для нейросети: что стоит и что можно поставить. */
export const optList = (c: ChatRow) => Object.values(OPTS).map((o) => `${o.n}: сейчас ${optNow(o, c)}; можно: ${o.v.map(([, n]) => n).join(" / ")}`).join("\n");
/** Сообщение бота, о котором говорит хозяин, без строк о людях. */
export const about = (s: string) => s.split("\n").filter((l) => !/^\s*(?:👤|🖋|👉)/u.test(l)).join("\n").replace(/^🧠\s*/u, "").trim().slice(0, 700);
