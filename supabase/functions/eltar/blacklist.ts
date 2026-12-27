// Чёрный список бота: этим людям нельзя добавлять бота в беседы. Ведёт его только владелец.
import { GameError } from "./engine.ts";
import type { Store } from "./store.ts";
import { fmt, type VkApi } from "./vk.ts";

const KEY = "bl", MAX = 300;
export interface Black { id: number; n: string }
export async function blacks(store: Store): Promise<Black[]> {
  const s = await store.kvGet(KEY);
  return s ? JSON.parse(s) as Black[] : [];
}
/** Ссылки, упоминания, id и короткие имена страниц из фразы. */
export function pagesOf(s: string): string[] {
  const l = [...s.matchAll(/\[id(\d+)\||(?:https?:\/\/)?(?:m\.)?vk\.(?:com|ru)\/([A-Za-z0-9_.]+)|@([A-Za-z][A-Za-z0-9_.]+)|(?:^|\s)((?:id)?\d{5,15}|[a-z][a-z0-9_.]{4,31})(?=\s|,|$)/gi)];
  return [...new Set(l.map((m) => (m[1] ?? m[2] ?? m[3] ?? m[4]).replace(/^id(?=\d+$)/i, "").replace(/\.+$/, "")))].slice(0, 20);
}
const line = (x: Black) => `• ${x.n}, https://vk.ru/id${x.id}`;
/** null - фраза не о чёрном списке. ref - автор сообщения, на которое ответили или которое переслали. */
export async function blackText(store: Store, vk: Pick<VkApi, "call">, owner: number, raw: string, ref: number): Promise<string | null> {
  const s = raw.trim().replace(/ё/g, "е");
  const m = s.match(/^(?:(добав(?:ь|ить)|внес(?:и|ти)|занес(?:и|ти)|кинь|кинуть|убери|убрать|удали(?:ть)?|вычеркн(?:и|уть)|покажи|показать|\+|-)\s*)?(?:([^]*?)\s+)?(?:(?:в|из)\s+)?(?:черн(?:ый|ого|ом)\s+спис(?:ок|ка|ке)|чс)(?:\s+бота)?(?=\s|$|[.,:!?])([^]*)$/i);
  if (!m) return null;
  const list = await blacks(store), names = pagesOf(`${m[2] ?? ""} ${m[3]}`), off = /^(?:убер|убра|удал|вычер|-)/i.test(m[1] ?? "");
  if (!names.length && ref > 0) names.push(String(ref));
  if (!names.length) {
    if (m[1] && !/^пока/i.test(m[1])) throw new GameError("Кого? Пришлите ссылку на страницу: «добавить в чс https://vk.ru/id1».");
    return [`⛔ Черный список бота: ${fmt(list.length)}`, "Эти люди не могут добавлять бота в беседы.", ...(list.length ? ["", ...list.map(line)] : []), "", "Добавить: «добавить в чс ССЫЛКА» или «+чс ССЫЛКА»", "Убрать: «убрать из чс ССЫЛКА» или «-чс ССЫЛКА»", "Показать: «чс»"].join("\n");
  }
  const got = await vk.call<{ id: number; first_name?: string; last_name?: string; screen_name?: string }[]>("users.get", { user_ids: names.join(","), fields: "screen_name" });
  const who = [...new Map((got ?? []).filter((x) => x.id > 0).map((x) => [x.id, { id: x.id, n: `${x.first_name ?? ""} ${x.last_name ?? ""}`.trim() || `id${x.id}` }])).values()];
  const known = new Set((got ?? []).flatMap((x) => [String(x.id), (x.screen_name ?? "").toLowerCase()])), lost = names.filter((n) => !known.has(n.toLowerCase()));
  const hit = who.filter((x) => x.id !== owner), ids = new Set(hit.map((x) => x.id));
  const now = off ? list.filter((x) => !ids.has(x.id)) : [...list.filter((x) => !ids.has(x.id)), ...hit];
  if (now.length > MAX) throw new GameError(`В черном списке помещается ${MAX} человек.`);
  if (hit.length) await store.kvSet(KEY, JSON.stringify(now));
  return [
    ...(hit.length ? [off ? "✅ Убраны из черного списка бота:" : "⛔ В черном списке бота:", ...hit.map(line), "", off ? "Снова могут добавлять бота в беседы." : "Добавить бота в беседу не смогут: он сразу выйдет."] : []),
    ...(lost.length ? [...(hit.length ? [""] : []), `❗ ВК не нашел: ${lost.join(", ")}`] : []),
    ...(who.length > hit.length ? ["Себя в список внести нельзя 🙂"] : []),
  ].join("\n").trim();
}
