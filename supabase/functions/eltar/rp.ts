// РП-действия беседы: «рп обнять» ответом, пересылкой или с @упоминанием. Тексты - rptext.ts.
import type { IncomingMessage, View } from "./bot.ts";
import type { ChatModule, NameCase } from "./chat.ts";
import type { Rng } from "./engine.ts";
import { GameError } from "./engine.ts";
import { closest } from "./nav.ts";
import { btn, inline } from "./vk.ts";
import { RP_GROUPS } from "./rptext.ts";

export interface RpAct { words: string[]; emoji: string; to: string[]; solo: string[]; group: string }
const key = (s: string) => s.toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ").trim();

export const RP_LIST: RpAct[] = RP_GROUPS.flatMap(([group, , , rows]) => rows.trim().split("\n").map((l) => {
  const [w, emoji, ...t] = l.split("|");
  return { words: w.split("/"), emoji, to: t.filter((x) => x.includes("#")), solo: t.filter((x) => !x.includes("#")), group };
}));
const BY_WORD = new Map<string, RpAct>(RP_LIST.flatMap((a) => a.words.map((w) => [key(w), a] as [string, RpAct])));
/** Слова, которые работают и без «рп»: они были раньше. */
export const RP_BARE = new Set(["обнять", "поцеловать", "погладить", "ударить", "укусить", "пнуть", "похвалить", "пожать", "угостить", "вызвать"]);
const MAX_TARGETS = 5, MAX_WORDS = 160;
const CASES: Record<string, NameCase> = { "": "acc", g: "gen", d: "dat", i: "ins", p: "abl" };
const SELF: Record<string, string> = { "": "себя", g: "себя", d: "себе", i: "собой", p: "себе" };
const ALL: Record<string, string> = { "": "всю беседу", g: "всей беседы", d: "всей беседе", i: "всей беседой", p: "всей беседе" };
const BOT: Record<string, string> = { "": "Летописца", g: "Летописца", d: "Летописцу", i: "Летописцем", p: "Летописце" };
const join = (l: string[]) => l.length < 2 ? l[0] ?? "" : `${l.slice(0, -1).join(", ")} и ${l[l.length - 1]}`;

/** Самое длинное название действия в начале строки. */
export function rpFind(s: string): { act: RpAct; rest: string } | null {
  const w = s.trim().split(/\s+/);
  for (let n = Math.min(4, w.length); n > 0; n--) {
    const act = BY_WORD.get(key(w.slice(0, n).join(" ")).replace(/[.,!?:;]+$/, ""));
    if (act) return { act, rest: w.slice(n).join(" ") };
  }
  return null;
}

/** Список действий: вкладки по настроению. */
export function rpView(tab: string): View {
  const cur = RP_GROUPS.find(([k]) => k === tab) ?? RP_GROUPS[0];
  const b = RP_GROUPS.map(([k, l]) => btn.cb(l, { a: "rpl", t: k }, k === cur[0] ? "primary" : "secondary"));
  return {
    text: [
      `🎭 РП-действия: ${RP_LIST.length}`,
      "Ответьте на сообщение или перешлите его: «рп обнять»", "",
      cur[2], ...RP_LIST.filter((a) => a.group === cur[0]).map((a) => `${a.emoji} ${a.words.filter((w, i) => a.words.findIndex((x) => key(x) === key(w)) === i).slice(0, 2).join(", ")}`), "",
      "Можно добавить слова: «рп обнять с праздником!»",
      "«рп обнять всех» - всю беседу",
      "«рп случайно» - пусть решит судьба",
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
    if (/^рп(?: (?:команды|действия|список|помощь))?$/.test(low)) return rpView("warm");
    if (!inChat) return { text: "🎭 РП-действия работают в беседах. Добавьте меня к друзьям и напишите там «рп»." };
    // упоминания и ссылки - это адресат, а не слова
    const body = text.replace(/\[(?:id|club|public)\d+\|[^\]]*\]/g, " ").replace(/(?:https?:\/\/)?vk\.(?:com|ru)\/id\d+/g, " ").replace(/\s+/g, " ").trim();
    const said = bare ? body : body.split(" ").slice(1).join(" ");
    const ids = this.targets(m, text);
    if (bare && !ids.length && body.includes(" ")) return null; // просто разговор
    const luck = /^(?:случайно|случайное|рандом)(?: |$)/.test(key(said));
    let hit = rpFind(said);
    if (luck) {
      const pool = RP_LIST.filter((a) => ids.length ? a.to.length : a.solo.length);
      hit = { act: pool[Math.floor(this.rng() * pool.length)], rest: said.split(" ").slice(1).join(" ") };
    }
    if (!hit) {
      const near = closest(key(said).split(" ")[0] ?? "", BY_WORD.keys());
      return { text: near ? `🎭 Такого действия нет. Может быть, «рп ${near}»?\nВесь список: «рп».` : "🎭 Такого действия нет. Весь список: «рп».", note: true };
    }
    const { act } = hit;
    const off = (await this.c.extra.ext(m.peer_id)).off ?? [];
    if (act.words.some((w) => off.includes(`рп ${key(w)}`))) return luck || !bare ? { text: "🎭 Это действие в беседе отключили.", note: true } : { text: "" };
    let extra = hit.rest, all = false;
    if (!ids.length && /^(?:всех|всем|всеми)(?=$|[\s,.!])/i.test(extra)) [all, extra] = [true, extra.replace(/^\S+\s*/, "")];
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

  private async list(ids: number[], me: number, c: string): Promise<string> {
    const gid = ids.some((x) => x < 0) ? await this.groupId().catch(() => 0) : 0;
    const n = await this.c.names(ids.filter((x) => x > 0 && x !== me), CASES[c]);
    return join(ids.map((x) => x === me ? SELF[c] : x > 0 ? `[id${x}|${(n.get(x) ?? `id${x}`).replace(/[\[\]|]/g, "")}]` : -x === gid ? BOT[c] : `[club${-x}|сообщество]`));
  }
}
