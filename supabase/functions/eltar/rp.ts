// РП-действия беседы: «рп обнять» ответом, пересылкой или с @упоминанием. Тексты - rptext.ts.
import type { IncomingMessage, View } from "./bot.ts";
import type { ChatModule, NameCase } from "./chat.ts";
import type { Rng } from "./engine.ts";
import { GameError } from "./engine.ts";
import { closest } from "./nav.ts";
import { btn, inline } from "./vk.ts";
import { RP_GROUPS, RP_HOT } from "./rptext.ts";

export interface RpAct { words: string[]; emoji: string; to: string[]; solo: string[]; group: string }
const key = (s: string) => s.toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ").trim();

const parse = (group: string, rows: string): RpAct[] => rows.trim().split("\n").map((l) => {
  const [w, emoji, ...t] = l.split("|");
  return { words: w.split("/"), emoji, to: t.filter((x) => x.includes("#")), solo: t.filter((x) => !x.includes("#")), group };
});
const index = (l: RpAct[]) => new Map<string, RpAct>(l.flatMap((a) => a.words.map((w) => [key(w), a] as [string, RpAct])));
export const RP_LIST: RpAct[] = RP_GROUPS.flatMap(([group, , , rows]) => parse(group, rows));
/** Раздел 18+: виден и работает только там, где его включили. Его слова важнее обычных: «раздеть» станет другим. */
export const RP_HOT_LIST: RpAct[] = parse("hot", RP_HOT);
const BY_WORD = index(RP_LIST), HOT_WORD = index(RP_HOT_LIST);
/** Слова, которые работают и без «рп»: они были раньше. */
export const RP_BARE = new Set(["обнять", "поцеловать", "погладить", "ударить", "укусить", "пнуть", "похвалить", "пожать", "угостить", "вызвать"]);
const OFF_18 = "🔞 Раздел 18+ в этой беседе выключен. Администратор может включить: «рп 18 вкл».";
const MAX_TARGETS = 5, MAX_WORDS = 160;
const CASES: Record<string, NameCase> = { "": "acc", g: "gen", d: "dat", i: "ins", p: "abl" };
const SELF: Record<string, string> = { "": "себя", g: "себя", d: "себе", i: "собой", p: "себе" };
const ALL: Record<string, string> = { "": "всю беседу", g: "всей беседы", d: "всей беседе", i: "всей беседой", p: "всей беседе" };
const BOT: Record<string, string> = { "": "Летописца", g: "Летописца", d: "Летописцу", i: "Летописцем", p: "Летописце" };
const join = (l: string[]) => l.length < 2 ? l[0] ?? "" : `${l.slice(0, -1).join(", ")} и ${l[l.length - 1]}`;

/** Самое длинное название действия в начале строки. */
export function rpFind(s: string, hot = false): { act: RpAct; rest: string } | null {
  const w = s.trim().split(/\s+/);
  for (let n = Math.min(4, w.length); n > 0; n--) {
    const k = key(w.slice(0, n).join(" ")).replace(/[.,!?:;]+$/, "");
    const act = (hot ? HOT_WORD.get(k) : undefined) ?? BY_WORD.get(k);
    if (act) return { act, rest: w.slice(n).join(" ") };
  }
  return null;
}

/** Список действий: вкладки по настроению. Кнопок десять, поэтому 🔞 встаёт на место открытой вкладки. */
export function rpView(tab: string, hot = false): View {
  const isHot = hot && tab === "hot";
  const cur = isHot ? null : RP_GROUPS.find(([k]) => k === tab) ?? RP_GROUPS[0];
  const b = RP_GROUPS.map(([k, l]) => k === cur?.[0] ? (hot ? btn.cb("🔞 18+", { a: "rpl", t: "hot" }, "negative") : btn.cb(l, { a: "rpl", t: k }, "primary")) : btn.cb(l, { a: "rpl", t: k }));
  const line = (a: RpAct) => `${a.emoji} ${a.words.filter((w, i) => a.words.findIndex((x) => key(x) === key(w)) === i).slice(0, 2).join(", ")}`;
  return {
    text: [
      `🎭 РП-действия: ${RP_LIST.length + (hot ? RP_HOT_LIST.length : 0)}`,
      "Ответьте на сообщение или перешлите его: «рп обнять»", "",
      cur ? cur[2] : "🔞 Только для взрослых", ...(cur ? RP_LIST.filter((a) => a.group === cur[0]) : RP_HOT_LIST).map(line), "",
      ...(cur ? [
        "Можно добавить слова: «рп обнять с праздником!»",
        "«рп обнять всех» - всю беседу",
        "«рп случайно» - пусть решит судьба",
      ] : [
        "«рп 18 случайно» - пусть решит судьба",
        "Не хотите таких шуток о себе: «рп 18 без меня»",
      ]),
    ].join("\n"),
    kb: inline([0, 2, 4, 6, 8].map((i) => b.slice(i, i + 2))),
  };
}

export class RolePlay {
  constructor(private c: ChatModule, private rng: Rng, private groupId: () => Promise<number>) {}

  /** Кому: ответ, все пересланные (до пяти) или упоминания. */
  private targets(m: IncomingMessage, text: string): number[] {
    const ids = m.reply_message?.from_id ? [m.reply_message.from_id]
      : m.fwd_messages?.length ? m.fwd_messages.map((x) => x.from_id)
      : [...text.matchAll(/\[(id|club|public)(\d+)\||vk\.(?:com|ru)\/id(\d+)/g)].map((x) => x[3] ? Number(x[3]) : Number(x[2]) * (x[1] === "id" ? 1 : -1));
    return [...new Set(ids.filter((x) => !!x))].slice(0, MAX_TARGETS);
  }

  /** null - это не РП. */
  async command(m: IncomingMessage, text: string, inChat: boolean): Promise<View | null> {
    const low = key(text), first = low.split(" ")[0];
    const bare = RP_BARE.has(first);
    if (first !== "рп" && !bare) return null;
    if (!inChat) return { text: "🎭 РП-действия работают в беседах. Добавьте меня к друзьям и напишите там «рп»." };
    const hot = !!(await this.c.extra.ext(m.peer_id)).rp18;
    if (/^рп(?: (?:команды|действия|список|помощь))?$/.test(low)) return rpView("warm", hot);
    if (/^рп (?:18\+?|пошлое|пошлые)(?: (?:вкл|выкл|включить|выключить|без меня|со мной))?$/.test(low)) return this.adult(m, low, hot);
    // упоминания и ссылки - это адресат, а не слова
    const body = text.replace(/\[(?:id|club|public)\d+\|[^\]]*\]/g, " ").replace(/(?:https?:\/\/)?vk\.(?:com|ru)\/id\d+/g, " ").replace(/\s+/g, " ").trim();
    const tail = bare ? body : body.split(" ").slice(1).join(" ");
    const said = tail.replace(/^18\+?\s+/, ""), only = said !== tail; // «рп 18 случайно»
    if (only && !hot) return { text: OFF_18, note: true };
    const ids = this.targets(m, text);
    if (bare && !ids.length && body.includes(" ")) return null; // просто разговор
    const luck = /^(?:случайно|случайное|рандом)(?: |$)/.test(key(said));
    let hit = rpFind(said, hot);
    if (luck) {
      const pool = (only ? RP_HOT_LIST : RP_LIST).filter((a) => ids.length ? a.to.length : a.solo.length);
      hit = { act: pool[Math.floor(this.rng() * pool.length)], rest: said.split(" ").slice(1).join(" ") };
    }
    if (!hit && rpFind(said, true)) return { text: OFF_18, note: true };
    if (!hit) {
      const near = closest(key(said).split(" ")[0] ?? "", hot ? [...BY_WORD.keys(), ...HOT_WORD.keys()] : BY_WORD.keys());
      return { text: near ? `🎭 Такого действия нет. Может быть, «рп ${near}»?\nВесь список: «рп».` : "🎭 Такого действия нет. Весь список: «рп».", note: true };
    }
    const { act } = hit;
    const off = (await this.c.extra.ext(m.peer_id)).off ?? [];
    if (act.words.some((w) => off.includes(`рп ${key(w)}`))) return luck || !bare ? { text: "🎭 Это действие в беседе отключили.", note: true } : { text: "" };
    let extra = hit.rest, all = false;
    if (!ids.length && /^(?:всех|всем|всеми)(?=$|[\s,.!])/i.test(extra)) [all, extra] = [true, extra.replace(/^\S+\s*/, "")];
    if (act.group === "hot") {
      if (all) throw new GameError("Со всей беседой сразу? Выберите кого-то одного 😏");
      for (const id of ids) {
        if (id > 0 && id !== m.from_id && (await this.c.extra.no18(m.peer_id, id))) return { text: `🙅 ${await this.c.link(id)} не участвует в шутках 18+.`, note: true };
      }
    }
    // слова автора: без упоминаний всей беседы и разметки ВК
    extra = extra.replace(/[@*]/g, "").replace(/[\[\]|]/g, "").replace(/^[\s,.:;-]+/, "").trim().slice(0, MAX_WORDS);
    const aimed = ids.length > 0 || all;
    const pool = aimed ? (act.to.length ? act.to : act.solo) : act.solo;
    if (!pool.length) throw new GameError(`Кого? Ответьте на сообщение или перешлите его: «рп ${act.words[0]}».`);
    const t = pool[Math.floor(this.rng() * pool.length)];
    const who: Record<string, string> = {};
    if (aimed) for (const [, c] of t.matchAll(/#([gdip]?)(?![a-z])/g)) who[c] ??= all ? ALL[c] : await this.list(ids, m.from_id, c);
    const me = await this.c.link(m.from_id);
    const line = t.replace(/@|#([gdip]?)(?![a-z])/g, (x, c) => x === "@" ? me : who[c ?? ""]);
    return { text: `${act.emoji} ${line}${extra ? `\n💬 «${extra}»` : ""}`, plain: true };
  }

  /** «рп 18»: список, включение администратором, отказ участника. */
  private async adult(m: IncomingMessage, low: string, hot: boolean): Promise<View> {
    if (/(без меня|со мной)$/.test(low)) {
      const no = low.endsWith("без меня");
      await this.c.extra.set18(m.peer_id, m.from_id, no);
      return { text: no ? "🙅 Хорошо, действия 18+ на вас больше не сработают. Вернуть: «рп 18 со мной»." : "🔞 Вы снова участвуете в шутках 18+.", note: true };
    }
    if (/вкл|выкл/.test(low)) {
      const on = !/выкл/.test(low);
      await this.c.need(m.peer_id, m.from_id, "settings");
      await this.c.extra.setExt(m.peer_id, { rp18: on || null });
      return { text: on ? "🔞 Раздел 18+ включён. Включайте его, только если в беседе одни взрослые.\n\nСписок: «рп 18»\nНе участвовать: «рп 18 без меня»\nВыключить: «рп 18 выкл»" : "🔞 Раздел 18+ выключен." };
    }
    return hot ? rpView("hot", true) : { text: OFF_18, note: true };
  }

  private async list(ids: number[], me: number, c: string): Promise<string> {
    const gid = ids.some((x) => x < 0) ? await this.groupId().catch(() => 0) : 0;
    const n = await this.c.names(ids.filter((x) => x > 0 && x !== me), CASES[c]);
    return join(ids.map((x) => x === me ? SELF[c] : x > 0 ? `[id${x}|${(n.get(x) ?? `id${x}`).replace(/[\[\]|]/g, "")}]` : -x === gid ? BOT[c] : `[club${-x}|сообщество]`));
  }
}
