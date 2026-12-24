// Летописец в комментариях группы. Отвечает, когда к нему обратились («Эль, …», «/…», @упоминание, ответ на слова группы)
// или спросили, как начать. В чужой разговор не лезет. Норма: WALL.day ответов человеку в день.
import { BALL, norm } from "./chat2.ts";
import { GameError, type Player, type Rng } from "./engine.ts";
import { SWEAR_RE } from "./meta.ts";
import { CLASSES } from "./content.ts";
import { find } from "./nav.ts";
import { fortune } from "./quiz.ts";
import type { Store } from "./store.ts";
import type { VkApi } from "./vk.ts";

export const WALL = { day: 20, gapSec: 5, max: 700 };
export const WALL_OFF = "wall_off";
const BOT = "vk.me/eltarhroniks", BOOK = "eltar.gitverse.site/kniga", RP = "eltar.gitverse.site/rp";

export interface WallComment { id?: number; from_id?: number; post_id?: number; owner_id?: number; post_owner_id?: number; text?: string; reply_to_user?: number; reply_to_comment?: number }
export interface WallCtx {
  store: Store; vk: VkApi; rng: Rng; now: () => number; groupId: () => Promise<number>;
  link(id: number): Promise<string>; rp(text: string, from: number, to: number): Promise<string | null>; report(text: string): Promise<void>;
}

const START = [
  `Напишите боту «начать»: ${BOT}. Выберете класс, и первый бой уже через минуту. Скачивать ничего не нужно, играть можно бесплатно.`,
  `Всё в сообщениях: ${BOT}. Слово «начать», класс, имя, и вы в пути. Ставить ничего не надо, это бесплатно.`,
];
const HELLO = ["Здравствуйте! Перо наготове.", "И вам доброго пути!", "Рад видеть у костра.", "Приветствую! Таверна открыта."];
const THANKS = ["Всегда рад.", "Обращайтесь, чернил хватит.", "Пустяки, для этого и живу.", "Записал в летопись: добрый человек."];
const BYE = ["Лёгкой дороги!", "До встречи у ворот.", "Берегите себя в пути."];
const LOST = [
  "Тут я не подскажу. Напишите «Эль, помощь», покажу, что умею в комментариях.",
  "Не понял вопроса, простите. Попробуйте одним словом: «Эль, рыбалка» или «Эль, помощь».",
];
const HELP = [
  "Вот что я умею прямо здесь:", "",
  "Эль, герой: кто вы в Эльтаре", "Эль, топ: сильнейшие", "Эль, предсказание: что сулит день",
  "Эль, монетка, кубик, выбери чай или кофе", "Эль, шар мне повезёт?",
  "рп обнять: ответом на чей-то комментарий", "Эль, где рыбалка: подскажу раздел", "",
  `Играть: ${BOT}`, `Все команды: ${BOOK}`,
];

export class Wall {
  constructor(private c: WallCtx) {}

  private any<T>(x: T[]): T { return x[Math.floor(this.c.rng() * x.length)]; }

  /** Событие wall_reply_new. true - ответили. */
  async on(x: WallComment): Promise<boolean> {
    const u = Number(x.from_id), post = Number(x.post_id), id = Number(x.id), gid = await this.c.groupId();
    if (!(u > 0) || !gid || !(post > 0) || !(id > 0) || Number(x.owner_id ?? x.post_owner_id) !== -gid) return false; // себе и чужим группам не отвечаем
    const ask = this.call(String(x.text ?? ""), gid, Number(x.reply_to_user));
    if (!ask || (await this.c.store.kvGet(WALL_OFF))) return false;
    const me = await this.c.store.getPlayer(u);
    if (me?.banned) return false;
    const to = Number(x.reply_to_user) > 0 ? Number(x.reply_to_user) : 0;
    const out = await this.answer(u, me, ask, to);
    if (!out) return false;
    const now = this.c.now(), day = new Date(now + 3 * 3_600_000).toISOString().slice(0, 10);
    if (!(await this.c.store.claimEvent(`wall:${u}:${Math.floor(now / 1000 / WALL.gapSec)}`)) || !(await this.c.store.wallTake(u, day, WALL.day))) return false;
    await this.c.vk.call("wall.createComment", {
      owner_id: -gid, post_id: post, from_group: gid, reply_to_comment: id, guid: `eltar-${id}`,
      message: (out.plain ? out.t : `${await this.c.link(u)}, ${out.t.includes("\n") ? out.t : out.t[0].toLowerCase() + out.t.slice(1)}`).slice(0, WALL.max),
    });
    return true;
  }

  /** Что спросили. null - это не нам. named - обратились прямо. */
  private call(raw: string, gid: number, replyTo: number): { t: string; raw: string; named: boolean } | null {
    let s = raw.trim(), named = replyTo === -gid;
    const own = new RegExp(`\\[(?:club|public)${gid}\\|[^\\]]*\\]\\s*[,:]?\\s*`, "gi");
    if (own.test(s)) [s, named] = [s.replace(own, " ").trim(), true];
    s = s.replace(/^\[id\d+\|[^\]]*\]\s*[,:]?\s*/, ""); // ВК сам подставляет имя того, кому отвечают
    const m = s.match(/^(?:(?:эль|летописец)(?=[\s,!.?]|$)[\s,!.?]*|\/)([\s\S]*)$/i);
    if (m) [s, named] = [m[1].trim(), true];
    s = s.replace(/\[(?:id|club|public)\d+\|([^\]]*)\]/g, "$1").trim();
    const t = norm(s).replace(/[!.?,…)(:]+$/g, "").trim();
    if (named) return { t, raw: s, named };
    if (/^рп \S/.test(t)) return { t, raw: s, named };
    return s.length < 160 && HOW.test(t) ? { t: "начать", raw: s, named } : null;
  }

  private async answer(u: number, me: Player | null, q: { t: string; raw: string; named: boolean }, to: number): Promise<{ t: string; plain?: boolean } | null> {
    const { t, raw } = q, w = t.split(" ")[0], rest = raw.split(/\s+/).slice(1).join(" ").replace(/\?+$/, "").trim();
    if (SWEAR_RE.test(raw)) return null; // на брань молчим
    if (!t || /^(помощь|команды|что (ты )?умеешь|help|меню)$/.test(t)) return { t: HELP.join("\n") };
    if (w === "рп") {
      const act = t.slice(3).trim();
      if (!act) return { t: `ответьте на чей-нибудь комментарий и напишите «рп обнять». Все действия: ${RP}` };
      try {
        const line = await this.c.rp(raw.split(/\s+/).slice(1).join(" "), u, to);
        return line ? { t: line, plain: true } : q.named ? { t: `здесь такого действия нет. Список: ${RP}` } : null;
      } catch (e) {
        if (e instanceof GameError) return { t: "кого? Ответьте на его комментарий этими же словами." };
        throw e;
      }
    }
    if (/^(начать|старт|как (начать|играть)|играть|хочу играть|ссылка|бот)$/.test(t) || HOW.test(t)) {
      return { t: me ? `ваш герой ${me.name} уже ждёт: ${BOT}. Напишите «меню», если кнопки пропали.` : this.any(START) };
    }
    if (BUG.test(t)) {
      await this.c.report(`💬 Жалоба в комментариях\n\n${await this.c.link(u)}: ${raw.slice(0, 500)}`).catch((e) => console.error("wall report", e));
      return { t: "спасибо, что сказали. Передал хозяину, он посмотрит." };
    }
    if (/^(герой|профиль|кто я|мой герой)$/.test(t)) {
      return { t: me ? `${CLASSES[me.cls].emoji} ${me.name}, ${CLASSES[me.cls].name.toLowerCase()}, ${me.level} уровень.` : `вашего имени в летописи ещё нет. Исправим? Напишите «начать»: ${BOT}` };
    }
    if (/^(топ|рейтинг|кто (самый )?сильн\S*)$/.test(t)) {
      const top = await this.c.store.top("level", 5);
      return top.length ? { t: ["вот кого сейчас воспевают в тавернах:", "", ...top.map((p, i) => `${i + 1}. ${p.name}, ${p.level} уровень`)].join("\n") } : null;
    }
    if (/^(предсказание|печенька|гадание|что меня ждет)$/.test(t)) return { t: `🥠 ${fortune(u, Math.floor((this.c.now() + 3 * 3_600_000) / 86_400_000)).t}` };
    if (/^монетк/.test(w)) return { t: this.c.rng() < 0.5 ? "🪙 орёл!" : "🪙 решка!" };
    if (w === "кубик") return { t: `🎲 выпало ${1 + Math.floor(this.c.rng() * 6)}.` };
    if (w === "шар" && rest) return { t: `🔮 ${this.any(BALL)}` };
    if (w === "шанс" && rest) return { t: `🎲 ${Math.floor(this.c.rng() * 101)}%. Звёзды точнее не говорят.` };
    if (w === "выбери") {
      const v = rest.split(/\s+или\s+|\s*,\s*/i).map((s) => s.trim()).filter(Boolean);
      return { t: v.length > 1 ? `я за «${this.any(v).slice(0, 80)}».` : "из чего выбирать? «Эль, выбери чай или кофе»." };
    }
    if (/^(привет|здравствуй|здаров|добр(ый|ое|ой) |хай|ку$)/.test(t)) return { t: this.any(HELLO) };
    if (/^(спасибо|спс|благодар|молодец|умница|красав|хорош)/.test(t)) return { t: this.any(THANKS) };
    if (/^(пока|до свидания|спокойной ночи|доброй ночи)/.test(t)) return { t: this.any(BYE) };
    if (/промокод/.test(t)) return { t: "новые промокоды появляются здесь, на стене. Вводить так: «промокод СЛОВО» в сообщениях боту." };
    const hit = t.length <= 120 ? find(raw, 1, true)[0] : undefined;
    if (hit) return { t: `это «${hit.b.replace(/^[^\p{L}]+/u, "")}»: ${hit.t}. Напишите боту: ${hit.b.replace(/^[^\p{L}]+/u, "").toLowerCase()}\n${BOT}` };
    return q.raw.length > 200 ? null : { t: this.any(LOST) };
  }
}

/** Вопросы новичка: на них отвечаем и без обращения. */
const HOW = /^(?:а |и |подскажите,? |скажите,? |люди,? )?(?:как (?:начать|играть|в (?:это|нее|него) играть|зайти|скачать|вступить в игру|туда попасть)|где (?:играть|скачать|начать|бот|ссылка)|что за (?:игра|бот)|что это за (?:игра|бот)|это бесплатно|игра бесплатная|сколько стоит(?: игра)?|с чего начать)(?: |$)/;
const BUG = /не работает|сломал|не приш(?:ел|ла|ло|ли)|пропал|ошибк|(?:^| )баг|забаг|завис|не отвечает|верните|не могу (?:зайти|войти|начать|открыть)|списал/;
