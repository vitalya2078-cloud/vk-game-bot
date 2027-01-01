// Запись на стену ровно один раз: след попыток в kv, повтор при сбое, письмо хозяину, если не выходит.
import { gif } from "./posts.ts";

export interface WallVk { call<T>(method: string, params: Record<string, unknown>): Promise<T> }
export interface WallKv { kvGet(k: string): Promise<string | null | undefined>; kvSet(k: string, v: string): Promise<unknown>; logError(place: string, msg: string): Promise<unknown> }
export interface WallDeps { vk: WallVk; kv: WallKv; gid: () => Promise<number>; peer: () => Promise<number>; /** письмо хозяину */ tell: (t: string) => Promise<unknown>; get?: typeof fetch }
export interface WallPost { text: string; /** имя гифки без .gif */ pic: string | null; /** запомнить, что вышло */ done?: () => Promise<unknown> }

export const TRIES = 12;
/** С какой попытки пишем без гифки и на какой зовём хозяина. */
const BARE = 7, CALL = 3;

/** key - след в kv: «try N» - были неудачи, «send» - ушёл в ВК, а ответа нет (мог и выйти, не повторяем), «id N» - вышел. */
export async function wallOnce(d: WallDeps, key: string, name: string, make: () => Promise<WallPost>): Promise<string> {
  const was = (await d.kv.kvGet(key)) ?? "", tries = was.startsWith("try ") ? Number(was.slice(4)) : 0, n = tries + 1;
  if ((was && !tries) || tries >= TRIES) return "";
  await d.kv.kvSet(key, `try ${n}`);
  let sent = false;
  try {
    const p = await make(), [id, who] = [await d.gid(), await d.peer()];
    const doc = p.pic && n < BARE ? await gif(d.vk, `${p.pic}.gif`, who, d.get ?? fetch) : undefined;
    await d.kv.kvSet(key, "send");
    sent = true;
    const r = await d.vk.call<{ post_id: number }>("wall.post", { owner_id: -id, from_group: 1, message: p.text, attachments: doc, guid: `eltar-${key}` });
    await d.kv.kvSet(key, `id ${r.post_id}`);
    await p.done?.();
    return `пост «${name}»: vk.com/wall-${id}_${r.post_id}`;
  } catch (e) {
    const msg = (e as Error).message, no = (await d.kv.kvGet(key).catch(() => "")) ?? "";
    if (no.startsWith("id ")) { // запись вышла, не сохранилась только память о ней
      await d.kv.logError("пост в группу", `«${name}» вышел, но не записан: ${msg}`);
      return `пост «${name}»: вышел, память не сохранена - ${msg}`;
    }
    // ВК прямо отказал (есть код ошибки): записи точно нет, можно пробовать снова
    const again = !sent || !!(e as { code?: number }).code;
    if (again) await d.kv.kvSet(key, `try ${n}`);
    if (!again || n === 1 || n >= TRIES) await d.kv.logError("пост в группу", `«${name}», попытка ${n}: ${msg}`);
    if (!again || n === CALL) {
      await d.tell([`⚠ Пост в группу не вышел: ${name}`, "", `Ответ: ${msg.slice(0, 300)}`, "", again ? "Пробую дальше каждые 10 минут, сегодня ещё до полутора часов." : "ВК не подтвердил запись. Посмотрите на стене: если её нет, сегодня поста не будет."].join("\n")).catch((x) => console.error("wall tell", x));
    }
    return `пост «${name}»: ошибка - ${msg}`;
  }
}
