// Переезд с других чат-менеджеров: админ пересылает в личку списки старого бота, мы их разбираем, показываем и переносим.

import { isChat } from "./peers.ts";
import { CHAT_PEER, ChatModule } from "./chat.ts";
import { GameError } from "./engine.ts";
import type { MoveRow, Store } from "./store.ts";
import { btn, inline, type VkApi, tag, daysN } from "./vk.ts";
import type { IncomingMessage, View } from "./bot.ts";

export type MoveKind = "ban" | "warn" | "rank" | "nick" | "rules" | "welcome" | "award";
export interface AwardRow { id: number; aw: { n: string; d: number }[] }
const KIND: Record<MoveKind, { b: string; t: string; one: string }> = {
  ban: { b: "⛔ Баны", t: "⛔ Баны", one: "в бане" }, warn: { b: "⚠ Варны", t: "⚠ Варны", one: "варны" },
  rank: { b: "🎖 Ранги", t: "🎖 Ранги", one: "ранг" }, nick: { b: "🏷 Ники", t: "🏷 Прозвища", one: "" },
  award: { b: "🏅 Награды", t: "🏅 Награды", one: "" },
  rules: { b: "📜 Правила", t: "📜 Правила", one: "" }, welcome: { b: "👋 Привет", t: "👋 Приветствие", one: "" },
};
const TTL = 3_600_000, MAX = 300;
interface State { peer: number; at: number; text?: string; kind?: MoveKind; rows?: MoveRow[]; aw?: AwardRow[]; body?: string }

const ID_RE = /\[id(\d+)\|([^\]]*)\]|vk\.(?:com|ru)\/id(\d+)|@id(\d+)\b/g;
const low = (s: string) => s.toLowerCase().replace(/ё/g, "е");

/** Что это за список: по заголовку до первого человека, а если там пусто - по словам в тексте. */
export function moveKind(text: string): MoveKind | null {
  const l = low(text), i = l.search(/\[id\d+\||vk\.(?:com|ru)\/id\d+|@id\d+/), people = i >= 0;
  const head = l.split("\n").find((x) => x.trim()) ?? "";
  const pick = (s: string): MoveKind | null =>
    /наград|медал|достижен/.test(s) ? "award" : /бан|забанен|черн\S* спис|\bчс\b|автокик/.test(s) ? "ban" : /варн|пред(?:ы|ов|упрежд)/.test(s) ? "warn"
      : /модер|админ|статус|ранг|создател|владел|персонал/.test(s) ? "rank" : /(?:^|[^\p{L}])ник(?:и|ов|нейм)?(?![\p{L}])|прозвищ/u.test(s) ? "nick" : null;
  if (people) return pick(l.slice(0, i)) ?? pick(l);
  if (/правил/.test(head)) return "rules";
  if (/приветств/.test(head)) return "welcome";
  return null;
}

/** Награды: люди по порядку, под каждым его строки. Степень берём из слов, римских цифр или значков, если они есть. */
export function awardRows(text: string): { rows: AwardRow[]; lost: number } {
  const rows = new Map<number, AwardRow["aw"]>(), ROMAN: Record<string, number> = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8 };
  let cur = 0, lost = 0;
  for (const line of text.split("\n")) {
    const l = low(line).trim();
    if (!l) continue;
    const hit = [...line.matchAll(ID_RE)][0], who = hit ? Number(hit[1] ?? hit[3] ?? hit[4]) : 0;
    // «наградил [id…]», «вручил [id…]» - это тот, кто дал
    const giver = who && /(?:наградил\S*|вручил\S*|выдал\S*|от кого|\bот|кем)\s*[:-]?\s*$/i.test(low(line.slice(0, hit!.index)));
    if (who && !giver) { cur = who; if (!rows.has(cur)) rows.set(cur, []); }
    const own = (who ? line.slice(giver ? 0 : hit!.index! + hit![0].length, giver ? hit!.index : undefined) : line).trim();
    if (!cur || (who && !giver && !/^[\s:|,-]*[«"“]/.test(own))) continue; // заголовок с именем
    const quoted = own.match(/[«"“]([^»"”]{1,80})[»"”]/)?.[1];
    if (!quoted && !/^\s*(?:\d{1,3}\s*[.)]|[-•▫*]|\p{Extended_Pictographic}|\d{1,3}\ufe0f?\u20e3)/u.test(own)) continue;
    const deg = low(own).match(/(?:степен[ьи]|уров\S*|ранг\S*)\s*[:-]?\s*([1-8]|viii|vii|vi|iv|v|iii|ii|i)(?![\p{L}\d])/u) ?? low(own).match(/(?<![\p{L}\d])([1-8]|viii|vii|vi|iv|v|iii|ii|i)(?:-?[йя]?)\s*(?:степен|уров)/u);
    const name = (quoted ?? own.replace(/^\s*\d{1,3}\s*[.)]\s*/, "").replace(/\s*[|(].*$/, "").replace(/\d{1,2}\.\d{1,2}\.\d{2,4}.*$/, ""))
      .replace(/[^\p{L}\p{N} .,!?+%'-]/gu, " ").replace(/\s+/g, " ").replace(/^[\s.,-]+|[\s,-]+$/g, "").slice(0, 40).trim();
    if (!/\p{L}/u.test(name)) { lost++; continue; }
    const l2 = rows.get(cur)!;
    if (l2.length < 20 && !l2.some((x) => low(x.n) === low(name))) l2.push({ n: name, d: deg ? Number(deg[1]) || ROMAN[deg[1]] || 1 : 1 });
  }
  return { rows: [...rows].filter(([, a]) => a.length).map(([id, aw]) => ({ id, aw })), lost };
}

/** Срок в минутах: «до 25.12.2026», «2 дня», «навсегда» - 0. Уже прошёл - null. */
function until(s: string, now: number): number | null {
  const d = s.match(/(\d{1,2})\.(\d{1,2})\.(\d{2,4})(?:[^\d]{1,4}(\d{1,2}):(\d{2}))?/);
  if (d && /(?:^|\s|\()(?:до|по|истекает|окончание|снимется|закончится)\D{0,12}\d{1,2}\.\d{1,2}\./.test(s)) {
    const y = Number(d[3]) + (d[3].length === 2 ? 2000 : 0);
    const t = Date.UTC(y, Number(d[2]) - 1, Number(d[1]), Number(d[4] ?? 23) - 3, Number(d[5] ?? 59));
    return t > now ? Math.ceil((t - now) / 60_000) : null;
  }
  const r = s.match(/(?:остал\S*|еще|на|через|истекает)\D{0,6}(\d{1,4})\s*(мин|час|ч\b|дн|ден|дня|день|нед|мес|год)/);
  if (!r) return 0;
  const k = { мин: 1, час: 60, ч: 60, дн: 1440, ден: 1440, дня: 1440, день: 1440, нед: 10080, мес: 43200, год: 525600 }[r[2]] ?? 1440;
  return Number(r[1]) * k;
}

/** Звание словами или числом. Чужие лестницы разной длины приводит к нашей moveRows. */
function rankOf(line: string): number | null {
  const l = low(line);
  const n = l.match(/(?:статус|ранг|модер\S*|уров\S*|звезд\S*)\s*[-:№(]?\s*(\d{1,2})(?!\d)/) ?? l.match(/^\W{0,6}(\d{1,2})\s*(?:статус|ранг|уров|звезд|\()/);
  if (n) return Number(n[1]);
  const st = (line.match(/[⭐★🌟]/gu) ?? []).length;
  if (st) return st;
  return /создател|владел/.test(l) ? 99 : /гл\S* админ|старш\S* админ/.test(l) ? 4 : /админ/.test(l) ? 4 : /старш/.test(l) ? 3 : /модер/.test(l) ? 2 : /помощ|младш/.test(l) ? 1 : null;
}

/** Разобрать список: кусок одного человека - от его имени до следующего. */
export function moveRows(kind: MoveKind, text: string, now: number): { rows: MoveRow[]; lost: number } {
  const lines = text.split("\n"), rows = new Map<number, MoveRow>();
  let group: number | null = null, cur: MoveRow | null = null, note = "", lost = 0;
  const close = () => {
    if (!cur) return;
    const s = low(note);
    if (kind === "ban" || kind === "warn") {
      const t = until(s, now);
      const why = note.match(/причина\s*[:-]?\s*([^\n]+)/i)?.[1] ?? "";
      if (t === null) { cur = null; return; } // срок уже вышел
      cur.min = t;
      if (why && !/не указана|отсутствует|^нет$/i.test(why.trim())) cur.why = why.trim().slice(0, 200);
    }
    if (kind === "warn") cur.n = Number(s.match(/(\d{1,2})\s*(?:\/|из)\s*\d{1,2}/)?.[1] ?? s.match(/(\d{1,2})\s*(?:варн|пред)/)?.[1] ?? s.match(/(?:варн\S*|пред\S*)\s*[:-]?\s*(\d{1,2})(?![\d.])/)?.[1] ?? s.match(/^\s*[-:|(]\s*(\d{1,2})(?![\d.])/)?.[1] ?? 1);
    if (kind === "rank") cur.n = rankOf(note) ?? group ?? 0;
    if (kind === "nick") cur.nick = note.split("\n")[0].replace(/^[\s\-:|()"«»>=→]+|[\s"«»()]+$/g, "").slice(0, 30);
    const ok = kind === "rank" ? cur.n! > 0 : kind === "warn" ? cur.n! > 0 : kind === "nick" ? !!cur.nick : true;
    if (ok && !rows.has(cur.id)) rows.set(cur.id, cur);
    else if (!ok) lost++;
    cur = null;
  };
  for (const line of lines) {
    const hits = [...line.matchAll(ID_RE)];
    if (!hits.length) {
      if (kind === "rank" && (rankOf(line) !== null)) { close(); group = rankOf(line); } else if (cur) note += `\n${line}`;
      continue;
    }
    // «забанил [id…]», «выдал [id…]» - это модератор, а не наказанный
    const byWho = /(?:забанил|выдал|назначил|модератор|админ\S*|кто|от)\s*[:-]?\s*$/i;
    hits.forEach((h, i) => {
      const before = line.slice(i ? hits[i - 1].index! + hits[i - 1][0].length : 0, h.index), after = line.slice(h.index! + h[0].length, hits[i + 1]?.index ?? line.length);
      if (cur && (kind === "ban" || kind === "warn") && byWho.test(before)) { note += after; return; }
      close();
      cur = { id: Number(h[1] ?? h[3] ?? h[4]) };
      // ранг пишут и перед именем: «⭐⭐ Имя», «2. Имя» - это номер строки
      note = kind === "rank" && rankOf(before) !== null ? `${before} ${after}` : after;
    });
  }
  close();
  const list = [...rows.values()];
  if (kind === "rank") {
    // у нас 4 ранга; у других бывает 5 и 10 ступеней
    const top = Math.max(0, ...list.map((x) => x.n!).filter((x) => x < 99));
    for (const x of list) x.n = x.n === 99 ? 4 : top > 5 ? Math.max(1, Math.round(x.n! * 4 / 10)) : Math.min(4, x.n!);
  }
  return { rows: list, lost };
}

export class Moving {
  constructor(private d: { store: Store; chat: ChatModule; vk: VkApi; now: () => number }) {}

  private key = (u: number) => `mv:${u}`;
  private save = (u: number, st: State | null) => this.d.store.kvSet(this.key(u), st ? JSON.stringify(st) : "");
  private async load(u: number): Promise<State | null> {
    const raw = await this.d.store.kvGet(this.key(u)), st = raw ? JSON.parse(raw) as State : null;
    return st && this.d.now() - st.at < TTL ? st : null;
  }

  /** Переносит только администратор беседы: списки меняют ранги и баны. */
  private async allow(peer: number, u: number): Promise<void> {
    if (!isChat(peer)) throw new GameError("Это настройка беседы.");
    await this.d.chat.need(peer, u, "settings");
    const pr = await this.d.chat.perms(peer, u);
    if (!pr.vkAdmin || pr.rank < 4) throw new GameError("Переезд проводит администратор беседы.");
  }

  /** Другие боты в беседе: по списку участников. */
  private async others(peer: number): Promise<string[]> {
    const r = await this.d.vk.call<{ items?: { member_id: number }[]; groups?: { id: number; name: string }[] }>("messages.getConversationMembers", { peer_id: peer }).catch(() => null);
    const me = await this.d.chat.groupId();
    const ids = (r?.items ?? []).map((x) => -Number(x.member_id)).filter((x) => x > 0 && x !== me);
    return ids.map((id) => ChatModule.safeTitle(r?.groups?.find((g) => Number(g.id) === id)?.name ?? `club${id}`));
  }

  async start(peer: number, u: number): Promise<View> {
    await this.allow(peer, u);
    await this.save(u, { peer, at: this.d.now() });
    const bots = await this.others(peer), quiet = !!(await this.d.chat.extra.ext(peer)).quiet;
    return {
      text: [
        `🚚 Переезд беседы «${ChatModule.safeTitle((await this.d.store.chat(peer)).title)}»`, "",
        ...(bots.length ? ["Другие боты в беседе:", ...bots.map((x) => `• ${x}`), ""] : []),
        "1. В беседе попросите старого бота показать список: баны, варны, модераторов, ники, награды, правила.",
        "2. Перешлите его ответ сюда, по одному сообщению.",
        "3. Я покажу, что понял, и перенесу после вашего «да».", "",
        "Копировать текст не нужно: в копии пропадают ссылки на людей.", "",
        quiet ? "🤫 Тихий режим включён: пока два бота рядом, я отвечаю только на «Эль, …» и кнопки." : "Пока старый бот в беседе, включите тихий режим, чтобы не отвечать вдвоём.",
      ].join("\n"),
      kb: inline([[quiet ? btn.cb("🔔 Включить полностью", { a: "mv", k: "loud", c: peer }, "positive") : btn.cb("🤫 Тихий режим", { a: "mv", k: "quiet", c: peer })], [btn.cb("✅ Закончить", { a: "mv", k: "end", c: peer })]]),
    };
  }

  /** Сообщение в личку: пересланный список. null - не наше. */
  async input(m: IncomingMessage, raw: string): Promise<View | null> {
    const fwd = [...(m.fwd_messages ?? []), ...(m.reply_message ? [m.reply_message] : [])].map((x) => (x as { text?: string }).text ?? "").filter(Boolean);
    const own = /\[id\d+\||vk\.(?:com|ru)\/id\d+/.test(raw);
    if (!fwd.length && !own) return null;
    const u = m.from_id, st = await this.load(u);
    if (!st) return null;
    const text = (fwd.length ? fwd : [raw]).join("\n");
    const kind = moveKind(text);
    if (!kind) {
      await this.save(u, { peer: st.peer, at: this.d.now(), text: text.slice(0, 12_000) });
      const b = (k: MoveKind) => btn.cb(KIND[k].b, { a: "mv", k: `as:${k}`, c: st.peer });
      return { text: "🚚 Не понял, что это за список. Подскажите:", kb: inline([[b("ban"), b("warn")], [b("rank"), b("nick")], [b("rules"), b("welcome")], [b("award")]]) };
    }
    return this.preview(u, st.peer, kind, text);
  }

  private async preview(u: number, peer: number, kind: MoveKind, text: string): Promise<View> {
    await this.allow(peer, u);
    const yes = inline([[btn.cb("✅ Перенести", { a: "mv", k: "yes", c: peer }, "positive"), btn.cb("❌ Не то", { a: "mv", k: "no", c: peer })]]);
    if (kind === "rules" || kind === "welcome") {
      const lines = text.trim().split("\n");
      if (lines.length > 1 && lines[0].length < 40 && /правил|приветств/i.test(lines[0])) lines.shift();
      const body = lines.join("\n").trim().slice(0, kind === "rules" ? 2000 : 1000);
      if (!body) throw new GameError("В этом сообщении пусто. Перешлите другое.");
      await this.save(u, { peer, at: this.d.now(), kind, body });
      return { text: `🚚 ${KIND[kind].t}. Будет так:\n\n${body}${kind === "welcome" ? "\n\nИмя новичка у нас пишется {имя}. Если у старого бота было иначе, поправьте потом в настройках." : ""}`, kb: yes };
    }
    if (kind === "award") {
      const { rows, lost } = awardRows(text), n = await this.d.chat.names(rows.slice(0, 10).map((x) => x.id));
      await this.save(u, { peer, at: this.d.now(), ...(rows.length ? { kind, aw: rows.slice(0, MAX) } : {}) });
      if (!rows.length) return { text: "🚚 Наград не вижу. Перешлите сам ответ старого бота со списком наград: в нём должна остаться ссылка на человека." };
      const all = rows.reduce((s, x) => s + x.aw.length, 0);
      return {
        text: [`🚚 🏅 Награды: ${all}, человек: ${rows.length}`, "", ...rows.slice(0, 10).flatMap((x) => [`${tag(n, x.id)}:`, ...x.aw.slice(0, 6).map((a) => `      ${a.n}${a.d > 1 ? `, степень ${a.d}` : ""}`), ...(x.aw.length > 6 ? [`      и ещё ${x.aw.length - 6}`] : [])]),
          ...(rows.length > 10 ? [`и ещё ${rows.length - 10} чел.`] : []), ...(lost ? ["", `Не разобрал строк: ${lost}.`] : []), "", "Одинаковые названия второй раз не добавлю. После переноса будет кнопка отмены."].join("\n"), kb: yes,
      };
    }
    const { rows: all, lost } = moveRows(kind, text, this.d.now());
    const admins = new Set((await this.d.store.chat(peer)).admins);
    let rows = all.filter((x) => (kind === "nick" || !admins.has(x.id)) && x.id > 0).slice(0, MAX);
    let inside = 0;
    if (kind === "ban") {
      // кто сейчас в беседе, тому бан не ставим: список мог устареть
      const now = await this.d.chat.tools.members(peer).then((l) => new Set(l.map((x) => x.id))).catch(() => new Set<number>());
      inside = rows.filter((x) => now.has(x.id)).length;
      rows = rows.filter((x) => !now.has(x.id));
    }
    const notes = [
      ...(all.length > rows.length + inside ? ["Администраторов беседы пропускаю: их права задаёт ВК."] : []),
      ...(inside ? [`Пропускаю тех, кто сейчас в беседе: ${inside}.`] : []), ...(lost ? [`Не разобрал строк: ${lost}.`] : []),
    ];
    if (!rows.length) {
      await this.save(u, { peer, at: this.d.now() });
      return { text: ["🚚 Переносить некого.", ...(notes.length ? notes : ["В сообщении нет ссылок на людей или сроки уже вышли. Перешлите сам ответ старого бота."])].join("\n") };
    }
    await this.save(u, { peer, at: this.d.now(), kind, rows });
    const n = await this.d.chat.names(rows.slice(0, 15).map((x) => x.id));
    const c = await this.d.store.chat(peer);
    const tail = (x: MoveRow) => kind === "ban" ? (x.min ? `, ещё ${daysN(Math.ceil(x.min / 1440))}` : ", навсегда") : kind === "warn" ? `: ${Math.min(x.n!, c.warn_limit - 1)}` : kind === "rank" ? `: ранг ${x.n}` : `: ${x.nick}`;
    return {
      text: [`🚚 ${KIND[kind].t}, человек: ${rows.length}`, "", ...rows.slice(0, 15).map((x) => `• ${tag(n, x.id)}${tail(x)}`), ...(rows.length > 15 ? [`и ещё ${rows.length - 15}`] : []), ...(notes.length ? ["", ...notes] : []), "", "Всё верно?"].join("\n"),
      kb: yes,
    };
  }

  async press(u: number, peer: number, k: string): Promise<View> {
    await this.allow(peer, u);
    if (k === "go") return this.start(peer, u);
    if (k === "quiet" || k === "loud") {
      await this.d.chat.extra.setExt(peer, { quiet: k === "quiet" || null });
      const left = k === "loud" ? await this.others(peer) : [];
      return {
        text: k === "quiet"
          ? "🤫 Тихий режим включён. Жду списки старого бота: перешлите их сюда."
          : ["🔔 Готово, теперь беседу веду я: сам встречаю новичков, а команды понимаю даже без имени.", ...(left.length ? ["", "Ещё в беседе:", ...left.map((x) => `• ${x}`), "Уберите их в списке участников, иначе будем отвечать вдвоём."] : [])].join("\n"),
        snack: "Готово!",
      };
    }
    if (k === "end") {
      await this.save(u, null);
      const quiet = !!(await this.d.chat.extra.ext(peer)).quiet;
      return {
        text: ["✅ Переезд закончен. Вернуться к нему можно командой «переезд» в беседе.", "", "Не спешите убирать старого бота: посмотрите пару дней, всё ли на месте.",
          ...(quiet ? ["", "🤫 Пока я в тихом режиме. Уберёте старого бота, нажмите кнопку, и беседу поведу я."] : [])].join("\n"),
        ...(quiet ? { kb: inline([[btn.cb("🔔 Включить полностью", { a: "mv", k: "loud", c: peer }, "positive")]]) } : {}),
      };
    }
    if (/^un:\w{1,20}$/.test(k)) {
      const n = await this.d.store.awardUnmove(peer, k.slice(3));
      if (n) this.d.chat.log(peer, u, 0, "moving", `отменены награды: ${n}`);
      return { text: n ? `↩ Вернул как было: снял перенесённых наград ${n}.` : "↩ Уже отменено." };
    }
    const st = await this.load(u);
    if (!st || st.peer !== peer) throw new GameError("Эта кнопка уже не работает. Начните заново: «переезд» в беседе.");
    if (k === "no") {
      await this.save(u, { peer, at: this.d.now() });
      return { text: "Не переношу. Можно переслать другое сообщение." };
    }
    if (k.startsWith("as:")) {
      const kind = k.slice(3) as MoveKind;
      if (!KIND[kind] || !st.text) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
      return this.preview(u, peer, kind, st.text);
    }
    if (k !== "yes" || !st.kind) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    await this.save(u, { peer, at: this.d.now() });
    if (st.kind === "award") {
      const mark = this.d.now().toString(36), n = await this.d.store.awardMove(peer, st.aw ?? [], u, mark);
      this.d.chat.log(peer, u, 0, "moving", KIND.award.t);
      return {
        text: n ? `✅ Награды: перенёс ${n}.\n\nПосмотреть: «награды» ответом человеку. Если что-то не так, отмените.` : "✅ Все эти награды у нас уже есть.",
        kb: inline([[...(n ? [btn.cb("↩ Отменить", { a: "mv", k: `un:${mark}`, c: peer }, "negative")] : []), btn.cb("✅ Закончить", { a: "mv", k: "end", c: peer })]]), snack: "Перенёс",
      };
    }
    let done = "";
    if (st.body) {
      await this.d.store.chatSet(peer, st.kind as "rules" | "welcome", st.body);
      done = `✅ ${KIND[st.kind].t.replace(/^\S+ /, "")}: перенёс.`;
    } else {
      const n = await this.d.store.moveApply(peer, st.kind, st.rows ?? [], u);
      done = `✅ ${KIND[st.kind].t.replace(/^\S+ /, "")}: перенёс ${n}.${n < (st.rows?.length ?? 0) ? " Остальные уже были у нас." : ""}`;
    }
    this.d.chat.log(peer, u, 0, "moving", KIND[st.kind].t);
    return { text: `${done}\n\nПересылайте следующий список или закончите.`, kb: inline([[btn.cb("✅ Закончить", { a: "mv", k: "end", c: peer })]]), snack: "Перенёс" };
  }
}
