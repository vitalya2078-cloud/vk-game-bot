// Новые страницы на входе. Дату регистрации ВК не отдаёт, но номера выдаются по порядку, а часть страниц
// бросают в первый же день. Поэтому у ровесников самые старые «последние заходы» стоят стеной в день создания.
import type { IncomingMessage, View } from "./bot.ts";
import { isTgUser } from "./peers.ts";
import { type ChatModule, humanMinutes } from "./chat.ts";
import { GameError } from "./engine.ts";
import { plural } from "./foes.ts";
import type { Ask } from "./packs.ts";
import type { ChatExt, Store } from "./store.ts";
import { btn, inline, type Payload, type VkApi, daysG } from "./vk.ts";

export const NP_ACT = { t: "сказать админам", m: "мут до решения", k: "исключить" };
/** calls - по 100 соседей в каждом; few - меньше заходов не хватает для оценки; wall - ширина «стены», дней; mute - мут до решения, минут;
 *  known - после стольких сообщений человек уже свой; max - номера выше непонятны */
export const NP = { calls: 25, few: 20, wall: 0.5, mute: 3 * 1440, known: 10, max: 2_000_000_000 };
/** Проверенная точка: номер, когда выдан (секунды), сколько номеров выдают за день. По ней оцениваем тех, кому больше месяца. */
export const LINE: Mark = { id: 1_135_600_000, at: Date.UTC(2026, 10, 26, 12) / 1000 };
export const PER_DAY = 58_600;
export interface Mark { id: number; at: number }

/** Когда соседи по номеру заходили в последний раз, секунды по возрастанию. ВК показывает только заходы за месяц. */
export async function nearSeen(vk: VkApi, id: number): Promise<number[]> {
  const from = Math.max(1, id - NP.calls * 50), get = Array.from({ length: NP.calls }, (_, k) =>
    `API.users.get({"user_ids":"${Array.from({ length: 100 }, (_, i) => from + k * 100 + i).join(",")}","fields":"last_seen"})@.last_seen@.time`);
  const r = await vk.call<unknown>("execute", { code: `return [${get.join(",")}];` }) as { response: (number | null)[][] | null };
  return (r.response ?? []).flat().filter((x): x is number => Number(x) > 0).sort((a, b) => a - b);
}
/** День создания по «стене» самых старых заходов, секунды. null - стены нет: странице больше месяца. */
export function wall(l: number[]): number | null {
  const a = l[0], b = l[Math.max(4, Math.floor(l.length * 0.1))];
  return b - a <= NP.wall * 86_400 ? a : null;
}
/** Оценка по точкам: между соседними по прямой, за краями по обычной скорости. */
export function byLine(id: number, marks: Mark[]): number {
  const l = [LINE, ...marks].sort((x, y) => x.id - y.id), k = l.findIndex((x) => x.id > id), a = l[k - 1], b = l[k];
  if (a && b) return a.at + (b.at - a.at) * (id - a.id) / (b.id - a.id);
  const e = a ?? b ?? l.at(-1)!;
  return e.at + (id - e.id) / PER_DAY * 86_400;
}
const about = (d: number) => (d < 1 ? "меньше дня" : d < 60 ? `около ${d} ${plural(d, "дня", "дней", "дней")}` : `около ${Math.round(d / 30)} мес.`);

export class NewPage {
  readonly id = "np";
  constructor(private c: ChatModule, private st: Store, private vk: VkApi, private now: () => number) {}
  /** Сколько дней странице, примерно. null - не понять. Отдельным полем, чтобы подменить в тестах. */
  days = async (id: number): Promise<number | null> => {
    if (id > NP.max || isTgUser(id)) return null; // у Телеграма номера свои
    const now = this.now() / 1000, age = (at: number) => (now - at) / 86_400;
    if (id < LINE.id - 120 * PER_DAY) return Math.floor(age(byLine(id, []))); // давние: незачем спрашивать ВК
    const l = await nearSeen(this.vk, id);
    if (l.length < NP.few) return null;
    const marks = JSON.parse((await this.st.kvGet("np_marks")) || "[]") as Mark[], at = wall(l);
    if (at === null) return Math.max(30, Math.floor(age(byLine(id, marks))));
    // свежая точка пригодится, когда этим страницам станет больше месяца
    if (!marks.some((x) => Math.abs(x.id - id) < 7 * PER_DAY)) await this.st.kvSet("np_marks", JSON.stringify([...marks, { id, at }].slice(-60)));
    return Math.max(0, Math.floor(age(at)));
  };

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
    return { text: np ? `🆕 Новые страницы: моложе ${daysG(np.d)}, ${NP_ACT[np.a]}.\n\nВозраст примерный. Кого пригласил админ, не проверяю.\nВыключить: «новые страницы выкл».` : "🆕 Новые страницы не проверяю.\n\nВключить: «новые страницы 30 мут». Вместо «мут» можно «кик» или «сказать».", note: true };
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
    if ((p.k !== "y" && p.k !== "n") || !who) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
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
