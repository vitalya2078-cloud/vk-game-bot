// Одно нажатие - один запрос к ВК. Сообществу разрешено около 20 запросов в секунду на всех игроков, поэтому ответ на кнопку,
// проверка «не ушло ли сообщение наверх» и сам экран уходят одной программой execute.

import { VkApi, VkError } from "./vk.ts";

type Params = Record<string, unknown>;
export interface Tap {
  peer: number;
  /** messages.sendMessageEventAnswer */
  answer: Params;
  /** сообщения перед экраном */
  leads: Params[];
  /** экран новым сообщением и правкой прежнего; edit = null - только новым */
  send: Params; edit: Params | null;
  /** сообщение, которое правим: если под ним появились новые, экран переезжает вниз, а оно исчезает */
  cmid: number;
  /** это сообщение убрать после отправки нового */
  drop: number;
}
export interface TapResult { how: "edit" | "send"; ok: boolean; cmid: number; error?: VkError }

/** Параметры - строками, как в обычном запросе: клавиатура внутри - это JSON. */
export function script(m: string, p: Params): string {
  const s: Record<string, string> = {};
  for (const [k, v] of Object.entries(p)) if (v !== undefined && v !== null) s[k] = typeof v === "object" ? JSON.stringify(v) : String(v);
  return `API.${m}(${JSON.stringify(s)})`;
}

/**
 * Условия в VKScript - только сравнения: `a && b` и `!a` от не-булевых значений обрывают программу.
 * Всё, что может оборваться, стоит до первого действия или срабатывает, только когда отправка не удалась: повтор не задвоит экран.
 */
export function tapCode(t: Tap): string {
  const send = [
    `r=${script("messages.send", t.send)};`,
    ...(t.drop ? [`if(r[0].conversation_message_id>0){${script("messages.delete", { peer_id: t.peer, cmids: t.drop, delete_for_all: 1 })};}`] : []),
  ].join("");
  const leads = t.leads.map((x) => `${script("messages.send", x)};`).join("");
  const answer = `${script("messages.sendMessageEventAnswer", t.answer)};`;
  if (!t.edit) return `var r=0;${answer}${leads}${send}return ["send",r];`;
  return `var r=0;var l=0;var c=${script("messages.getConversationsById", { peer_ids: t.peer })};` +
    `l=c.items[0].last_conversation_message_id;var low=false;if(l>${Math.floor(t.cmid)}){low=true;}` +
    `${answer}${leads}if(low==true){${send}return ["send",r];}` +
    `r=${script("messages.edit", t.edit)};return ["edit",r];`;
}

/** null - ВК не принял программу и ничего не сделал: действуем по-старому, отдельными запросами. */
export async function tap(vk: VkApi, t: Tap): Promise<TapResult | null> {
  if (vk.other?.(t.peer)) return null;
  if (vk.clean) t = { ...t, leads: t.leads.map(vk.clean), send: vk.clean(t.send), edit: t.edit && vk.clean(t.edit) };
  const code = tapCode(t);
  if (code.length > 60_000) return null;
  try {
    const r = await vk.call<{ response: [string, unknown]; errors: { method: string; error_code: number; error_msg: string }[] }>("execute", { code });
    const how = r.response[0] === "edit" ? "edit" : "send", x = Array.isArray(r.response[1]) ? r.response[1][0] : r.response[1];
    for (const e of r.errors) if (e.method !== `messages.${how}`) console.error("tap", e.method, e.error_code, e.error_msg);
    const bad = x?.error ? { error_code: Number(x.error.code), error_msg: String(x.error.description) } : r.errors.filter((e) => e.method === `messages.${how}`).at(-1);
    return { how, ok: !!x && !x.error, cmid: Number(x?.conversation_message_id ?? 0), ...(x && !x.error ? {} : { error: new VkError(bad?.error_code ?? 0, bad?.error_msg ?? "нет ответа") }) };
  } catch (e) {
    // ошибка самой программы - ничего не выполнено; оборванная связь - неизвестно, поэтому не повторяем
    // ВК перегружен даже после повторов: четыре отдельных запроса сделали бы только хуже
    if (e instanceof VkError && e.code > 0 && e.code !== 6) return console.error("tap", e), null;
    throw e;
  }
}
