// Новые страницы на входе. Дату регистрации ВК не отдаёт, но номера выдаются по порядку:
// смотрим, когда поставили первые фото соседи по номеру. Раньше регистрации фото не поставить.
import type { IncomingMessage, View } from "./bot.ts";
import { type ChatModule, humanMinutes } from "./chat.ts";
import { GameError } from "./engine.ts";
import { plural } from "./foes.ts";
import type { Ask } from "./packs.ts";
import type { ChatExt, Store } from "./store.ts";
import { btn, inline, type Payload, type VkApi } from "./vk.ts";

const DAY = 86_400_000;
/** near - сколько соседей с каждой стороны; few - меньше фото не хватает для оценки; mute - мут до решения, минут; known - после стольких сообщений человек уже свой */
export const NP_ACT = { t: "сказать админам", m: "мут до решения", k: "исключить" };
export const NP = { near: 250, few: 8, mute: 3 * 1440, known: 10 };

/** Когда поставили фото соседи по номеру, секунды по возрастанию. own - фото самого человека. */
export async function nearDates(vk: VkApi, id: number): Promise<{ l: number[]; own: number }> {
  const ids = [id, ...Array.from({ length: NP.near }, (_, i) => [id - i - 1, id + i + 1]).flat()].filter((x) => x > 0);
  const r = await vk.call<{ response: (number | null)[] | null; errors: unknown[] }>("execute", {
    code: `var r=API.users.get({"user_ids":"${ids.join(",")}","fields":"crop_photo"});return {"i":r@.id,"d":r@.crop_photo@.photo@.date};`,
  }) as { response: { i: number[]; d: (number | null)[] } | null };
  const i = r.response?.i ?? [], d = r.response?.d ?? [];
  return { l: d.filter((x): x is number => Number(x) > 0).sort((a, b) => a - b), own: Number(d[i.indexOf(id)] ?? 0) };
}
/** Сколько дней странице, примерно. null - не понять. */
export function pageDays(x: { l: number[]; own: number }, now: number): number | null {
  if (x.l.length < NP.few) return null;
  const at = x.own ? Math.min(x.l[Math.floor(x.l.length * 0.02)], x.own) : x.l[Math.floor(x.l.length * 0.02)];
  return Math.max(0, Math.floor((now - at * 1000) / DAY));
}
const about = (d: number) => (d < 1 ? "меньше дня" : d < 60 ? `около ${d} ${plural(d, "дня", "дней", "дней")}` : `около ${Math.round(d / 30)} мес.`);

export class NewPage {
  readonly id = "np";
  constructor(private c: ChatModule, private st: Store, private vk: VkApi, private now: () => number) {}
  /** отдельно, чтобы подменить в тестах */
  days = async (id: number): Promise<number | null> => pageDays(await nearDates(this.vk, id), this.now());

  async command(x: Ask): Promise<View | null> {
    if (!x.inChat) return null;
    const r = x.t.match(/^новые страницы(?: (выкл|\d{1,3})(?: (?:дней |дня |день )?(мут|кик|исключать|сказать))?)?$/);
    if (!r) return null;
    await this.c.need(x.peer, x.u, "settings");
    if (r[1]) {
      const d = r[1] === "выкл" ? 0 : Number(r[1]), a = r[2] === "сказать" ? "t" : r[2] === "кик" || r[2] === "исключать" ? "k" : "m";
      if (r[1] !== "выкл" && (d < 1 || d > 365)) throw new GameError("Срок от 1 до 365 дней: «новые страницы 30 мут».");
      await this.c.extra.setExt(x.peer, { np: d ? { d, a } : null });
    }
    const np = (await this.c.extra.ext(x.peer)).np;
    return { text: np ? `🆕 Новые страницы: моложе ${np.d} дн., ${NP_ACT[np.a]}.\n\nВозраст примерный. Кого пригласил админ, не проверяю.\nВыключить: «новые страницы выкл».` : "🆕 Новые страницы не проверяю.\n\nВключить: «новые страницы 30 мут». Вместо «мут» можно «кик» или «сказать».", note: true };
  }
  private kb = (who: number) => inline([[btn.cb("✅ Пустить", { a: "pk", m: this.id, k: "y", i: who }, "positive"), btn.cb("👢 Исключить", { a: "pk", m: this.id, k: "n", i: who }, "negative")]]);

  /** null - пусть входит как обычно. */
  async join(m: IncomingMessage, who: number, ext: ChatExt | undefined): Promise<View | null> {
    const np = ext?.np, peer = m.peer_id;
    if (!np) return null;
    // кого позвал админ, того не проверяем
    if (m.from_id !== who && (await this.c.perms(peer, m.from_id)).rank >= 1) {
      await this.st.memberExt(peer, who, { npk: true });
      return null;
    }
    const me = await this.st.chatMember(peer, who);
    if (me.ext?.npk || me.msgs >= NP.known || (await this.c.perms(peer, who)).rank >= 1) return null;
    const d = await this.days(who).catch((e) => (console.error("newpage", e), null)), name = await this.c.link(who);
    if (d === null) {
      await this.tell(peer, `🆕 Вошёл новый участник: ${name}\n\nВозраст страницы понять не удалось. Посмотрите сами.`);
      return null;
    }
    if (d >= np.d) return null;
    this.c.log(peer, 0, who, "newpage", about(d));
    if (np.a === "t") {
      await this.tell(peer, `🆕 Вошёл новый участник: ${name}\n\nСтраница совсем новая, ей ${about(d)}. Оценка примерная.`);
      return null;
    }
    if (np.a === "k") {
      const ok = await this.c.kick(peer, who).then(() => true).catch(() => false);
      return { text: ok ? `🆕 ${name}: странице ${about(d)}, таких сюда не пускаем.\n\nЕсли это ошибка, админ может пригласить человека обратно.` : `🆕 ${name}: странице ${about(d)}. Исключить не вышло: сделайте меня администратором беседы.`, fresh: true };
    }
    await this.st.mute(peer, who, NP.mute);
    return { text: `🆕 ${name}, ваша страница совсем новая, поэтому писать пока нельзя. Админ посмотрит и откроет чат.\n\nСтранице ${about(d)}, оценка примерная. Без решения мут снимется сам через ${humanMinutes(NP.mute)}.`, kb: this.kb(who), fresh: true };
  }
  /** Только админам, в личку. */
  private async tell(peer: number, text: string): Promise<void> {
    await this.c.warden.toAdmins(peer, () => ({ text }));
  }
  async press(u: number, peer: number, p: Payload): Promise<View> {
    const who = Number(p.i);
    if ((p.k !== "y" && p.k !== "n") || !who) throw new GameError("Кнопка устарела.");
    await this.c.need(peer, u, "kick");
    if ((await this.st.chatMember(peer, who)).ext?.npk) return { text: "", snack: "Здесь уже решили" };
    if (p.k === "n") {
      const ok = await this.c.kick(peer, who).then(() => true).catch(() => false);
      this.c.log(peer, u, who, "kick", "новая страница");
      return { text: ok ? `👢 ${await this.c.link(who)}: админ решил не пускать новую страницу.` : "Исключить не вышло: сделайте меня администратором беседы." };
    }
    await this.st.memberExt(peer, who, { npk: true });
    await this.st.mute(peer, who, 0);
    this.c.log(peer, u, who, "unmute", "новая страница");
    // теперь обычная встреча, как у всех
    const hi = await this.c.meet(peer, who, who), ok = `✅ ${await this.c.link(who)}, админ открыл вам чат.`;
    return hi?.text ? { ...hi, text: `${ok}\n\n${hi.text}`, fresh: true } : { text: ok };
  }
}
