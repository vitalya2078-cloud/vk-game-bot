// Ссылка на вход в «топе бесед» по умолчанию (решение владельца 1.01.2027): бот один раз предупреждает беседу,
// что через сутки в топе появится ссылка-приглашение, и админ может её выключить («ссылка для топа выкл»).
// Через сутки, если не выключили, бот сам берёт ссылку (нужны его права админа беседы) и ставит её в ext.pl.
// Не ушло предупреждение или не вышло взять ссылку - ставим ext.plx и больше не пробуем: админ может включить сам («ссылка для топа вкл»).
import { publicLink } from "./chat.ts";
import type { Store } from "./store.ts";
import type { VkApi } from "./vk.ts";

export const TOPLINK = { wait: 24 * 3_600_000, perTick: 30, tries: 3 };

export const TOPLINK_WARN = [
  "🔗 Через сутки в «топе бесед» у этой беседы появится ссылка на вход: название станет ссылкой, ниже будет «Перейти к беседе».",
  "Так беседу легче найти новым людям. Если ссылка не нужна, админ беседы пишет: «ссылка для топа выкл».",
].join("\n");

/** Один проход расписания: кого предупредить, кому уже поставить ссылку. say - сообщение в беседу, false - не ушло. */
export async function topLinkTick(st: Store, vk: VkApi, now: number, say: (peer: number, text: string) => Promise<boolean>): Promise<{ warned: number; set: number; failed: number }> {
  const r = { warned: 0, set: 0, failed: 0 };
  for (const x of await st.plDue(TOPLINK.perTick)) {
    if (!x.pla) {
      // не дошло предупреждение (бота исключили, нет прав) - без него ссылку не ставим и больше не пробуем
      if (await say(x.peer, TOPLINK_WARN).catch(() => false)) {
        await st.chatExt(x.peer, { pla: now });
        r.warned++;
      } else {
        // связь могла пропасть на минуту: три попытки, потом больше не пробуем
        const n = (x.plf ?? 0) + 1;
        await st.chatExt(x.peer, n >= TOPLINK.tries ? { plx: true, plf: n } : { plf: n });
        r.failed++;
      }
      continue;
    }
    if (now - x.pla < TOPLINK.wait) continue;
    const link = await vk.call<{ link: string }>("messages.getInviteLink", { peer_id: x.peer, reset: 0 }).then((v) => String(v?.link ?? "")).catch(() => "");
    if (publicLink(link)) {
      await st.chatExt(x.peer, { pl: link });
      r.set++;
    } else {
      await st.chatExt(x.peer, { plx: true });
      r.failed++;
    }
  }
  return r;
}
