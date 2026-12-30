// Люди беседы: кто кого привёл, топы по видам сообщений, уборка за вышедшими, «не трогать меня», совместимость и шутка 18+.
import type { View } from "./bot.ts";
import type { ChatModule } from "./chat.ts";
import { GameError, type Rng } from "./engine.ts";
import { plural } from "./foes.ts";
import { type Ask, MEDALS, type Pack } from "./packs.ts";
import { mskDay } from "./progress.ts";
import { rpFind } from "./rp.ts";
import type { MemberExt, Store } from "./store.ts";
import { btn, fmt, inline, type Payload, tag } from "./vk.ts";

const DAY = 86_400_000;
/** С этого дня считаем голосовые, стикеры, кружки и мат. */
export const KINDS_FROM = "2026-12-24";
const KINDS: Record<string, { t: string; w: RegExp; one: [string, string, string] }> = {
  voice: { t: "🎙 Больше всех голосовых", w: /^(?:голосовых|голосовые|гс|войсов)$/, one: ["голосовое", "голосовых", "голосовых"] },
  stick: { t: "🧸 Больше всех стикеров", w: /^(?:стикеров|стикеры)$/, one: ["стикер", "стикера", "стикеров"] },
  circ: { t: "⭕ Больше всех кружков", w: /^(?:кружков|видеосообщений|видеокружков)$/, one: ["кружок", "кружка", "кружков"] },
  swear: { t: "🤬 Кто крепче выражается", w: /^(?:мата|матов|матершинников|сквернословов)$/, one: ["сообщение", "сообщения", "сообщений"] },
  msgs: { t: "💬 Кто больше писал", w: /^(?:сообщений|сообщения)$/, one: ["сообщение", "сообщения", "сообщений"] },
};
const MONTHS = "январ феврал март апрел ма июн июл август сентябр октябр ноябр декабр".split(" ");
const iso = (y: number, m: number, d: number) => {
  const t = new Date(Date.UTC(y, m - 1, d));
  if (t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) throw new GameError("Такой даты нет. Пример: «топ стикеров 01.12-10.12».");
  return t.toISOString().slice(0, 10);
};
const ru = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;

/** «», «сегодня», «неделя», «12 дней», «декабрь», «05.12», «с 01.12 по 10.12» → дни включительно. null - это не срок. */
export function period(s: string, now: number): { from: string; to: string; label: string } | null {
  const today = mskDay(now), back = (n: number) => mskDay(now - n * DAY), y = Number(today.slice(0, 4));
  const day = s.replace(/^за /, "").trim();
  if (!day || /^(?:все|всё|все время|всё время)$/.test(day)) return { from: "2020-01-01", to: today, label: "за всё время" };
  if (/^(?:день|сегодня|сутки)$/.test(day)) return { from: today, to: today, label: "сегодня" };
  if (day === "вчера") return { from: back(1), to: back(1), label: "вчера" };
  if (/^недел[юя]$/.test(day)) return { from: back(6), to: today, label: "за неделю" };
  if (day === "месяц") return { from: back(29), to: today, label: "за 30 дней" };
  if (day === "год") return { from: back(364), to: today, label: "за год" };
  let r = day.match(/^(\d{1,3})(?: ?(?:д|дн|дня|дней|день))?$/);
  if (r && Number(r[1]) > 0) return { from: back(Number(r[1]) - 1), to: today, label: `за ${r[1]} ${plural(Number(r[1]), "день", "дня", "дней")}` };
  const mi = MONTHS.findIndex((x) => (x === "ма" ? /^ма[йя]$/ : new RegExp(`^${x}[ьяа]?$`)).test(day));
  if (mi >= 0) {
    const yy = mi + 1 > Number(today.slice(5, 7)) ? y - 1 : y;
    return { from: iso(yy, mi + 1, 1), to: new Date(Date.UTC(yy, mi + 1, 0)).toISOString().slice(0, 10), label: `за ${day} ${yy}` };
  }
  r = day.match(/^(?:с |от )?(\d{1,2})\.(\d{1,2})(?:\.(\d{4}|\d{2}))?(?:(?: ?[-–] ?| по | до )(\d{1,2})\.(\d{1,2})(?:\.(\d{4}|\d{2}))?)?$/);
  if (!r) return null;
  // год не назвали - берём ближайший прошедший
  const at = (d: string, m: string, yy?: string) => {
    const x = iso(yy ? Number(yy.length === 2 ? `20${yy}` : yy) : y, Number(m), Number(d));
    return !yy && x > today ? iso(y - 1, Number(m), Number(d)) : x;
  };
  const from = at(r[1], r[2], r[3]);
  let to = /^(?:с|от) /.test(day) ? today : from;
  if (r[4]) {
    // год второй даты не назвали: тот же, а если вышло раньше первой - следующий; в будущее не заглядываем
    const fy = Number(from.slice(0, 4));
    to = r[6] ? at(r[4], r[5], r[6]) : iso(fy, Number(r[5]), Number(r[4]));
    if (!r[6] && to < from) to = iso(fy + 1, Number(r[5]), Number(r[4]));
    if (to > today) to = today;
  }
  if (from > to) throw new GameError("Первая дата должна быть раньше второй.");
  return { from, to, label: from === to ? ru(from) : `с ${ru(from)} по ${ru(to)}` };
}

/** Одно и то же число для пары, в каком порядке её ни назови. */
export function pairScore(a: number, b: number): number {
  let h = 2166136261;
  for (const c of `${Math.min(a, b)}:${Math.max(a, b)}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  h ^= h >>> 15;
  h = Math.imul(h, 0x85ebca6b);
  return ((h ^ (h >>> 13)) >>> 0) % 101;
}
const BANDS: [number, string[]][] = [
  [90, ["Летописец отложил перо: тут и так всё ясно.", "Такое записывают золотыми чернилами."]],
  [70, ["Из одного котла есть можно, и даже добавку делить.", "В дальнюю дорогу лучше ехать именно так, вдвоём."]],
  [45, ["Чай вместе пить весело, а ремонт лучше не начинать.", "Общий язык есть, осталось договориться, кто молчит первым."]],
  [20, ["Как кот и утренний будильник: рядом, но без восторга.", "Встречаться лучше на нейтральной земле и с печеньем."]],
  [0, ["Звёзды попросили их в это не впутывать.", "Зато спорить вам будет о чём до самой старости."]],
];

/** Шутка про размер: свои слова, без подробностей. */
const UP = ["Летописец приложил линейку и уважительно кивнул.", "Соседи по беседе начали оглядываться.", "Кузнец говорит, что такого в мастерской ещё не видел.", "Пришлось брать линейку подлиннее."];
const DOWN = ["На улице зима, бывает.", "Летописец сделал вид, что не заметил.", "Рецепт оказался от другого зелья.", "Ничего, главное, чтобы человек был хороший."];
const SAME = ["Ни туда ни сюда. Стабильность!", "Зелье просто оказалось вкусным."];
const JOKE_H = 4;

export class Guests implements Pack {
  readonly id = "gst";
  constructor(private c: ChatModule, private st: Store, private rng: Rng, private now: () => number) {}

  async command(x: Ask): Promise<View | null> {
    if (!x.inChat) return null;
    const { t, peer, u } = x, to = x.to && x.to > 0 ? x.to : null;
    // --- кто привёл ---
    if (/^кто (?:пригласил|привел|позвал)(?: меня)?$/.test(t)) return this.who(peer, to ?? u);
    if (/^(?:кого (?:я )?(?:пригласил|привел|позвал)|мои приглашенные|приглашенные)$/.test(t)) return this.brought(peer, to ?? u);
    let r = t.match(/^топ (?:зазывал|приглашений|приглашений в беседу|пригласивших)(?: (.+))?$/);
    if (r) return this.inviters(peer, r[1] ?? "");
    // --- топы по видам ---
    r = t.match(/^топ (\S+)(?: (.+))?$/) ?? t.match(/^(актив) (.+)$/);
    if (r) {
      const word = r[1], k = word === "актив" ? "msgs" : Object.keys(KINDS).find((x) => KINDS[x].w.test(word));
      // «актив неделя» и «актив 30» отвечает прежняя команда: здесь только даты
      if (k && !(word === "актив" && !/\d\.\d|вчера|^[а-я]+[ья]$/.test(r[2])) && !(word === "актив" && /^(?:день|сегодня|недел[юя])$/.test(r[2]))) {
        const p = period(r[2] ?? "", this.now());
        if (p) return this.kind(peer, k, p);
        if (word !== "актив") throw new GameError(`Не понял срок. Можно так: «топ ${word} неделя», «топ ${word} 01.12-10.12», «топ ${word} декабрь».`);
      }
    }
    // --- уборка за вышедшими ---
    if (/^(?:снять ранги|снять модеров|снять роли) (?:с )?вышедших$/.test(t)) return this.gone(peer, u, "rank", false);
    if (/^развести вышедших$/.test(t)) return this.gone(peer, u, "wed", false);
    // --- не трогать ---
    if (/^(?:мои запреты|кого не трогать|не трогать список)$/.test(t)) return this.fenceList(peer, u);
    r = t.match(/^(не трогать|не трогайте|не трожь|можно трогать|трогайте) меня(?: (.+))?$/);
    if (r) return this.fence(peer, u, !/^(?:можно|трогайте)/.test(r[1]), r[2] ?? "", to && to !== u ? to : null);
    if (/^(?:кто меня закрыл|кто запретил меня|у кого я в запретах)$/.test(t)) {
      const l = (await this.st.extList(peer, "nt", 200)).filter((x) => x.v?.u?.includes(u)).map((x) => x.user_id), n = await this.c.names(l);
      return { text: l.length ? ["🙅 Вас просили не трогать лично:", "", ...l.slice(0, 25).map((x) => `• ${tag(n, x)}`), "", "Обижаться не стоит: у каждого свои причины."].join("\n") : "🤗 Лично вам никто ничего не запрещал.", note: true };
    }
    // --- совместимость ---
    if (/^(?:совместимость|насколько мы подходим|подходим ли мы)$/.test(t)) {
      const ids = [...new Set([...(x.m.text ?? "").matchAll(/\[id(\d+)\|/g)].map((y) => Number(y[1])))].slice(0, 2);
      const [a, b] = ids.length === 2 ? ids : [u, to ?? 0];
      if (!b || a === b) throw new GameError("С кем сравнить? Ответьте на сообщение человека: «совместимость». Или назовите двоих: «совместимость @один @два».");
      const n = pairScore(a, b), l = BANDS.find(([m]) => n >= m)![1], full = Math.round(n / 10);
      return { text: [`💞 ${await this.c.link(a)} и ${await this.c.link(b)}`, "", `${"❤".repeat(full)}${"🤍".repeat(10 - full)} ${n}%`, "", l[(a + b) % l.length]].join("\n"), plain: true };
    }
    // --- шутка 18+ ---
    r = t.match(/^(улучшить|мой|сбросить|топ) (член|членов)$/) ?? t.match(/^(обрезание)$/);
    if (r) return this.joke(peer, u, r[1]);
    r = t.match(/^(увеличить|моя|сбросить|убрать|удалить|топ) (?:грудь|груди|сиськи|сисек)$/);
    if (r) return this.bust(peer, u, r[1]);
    return null;
  }

  async press(u: number, peer: number, p: Payload): Promise<View> {
    if (p.k === "rank" || p.k === "wed") return this.gone(peer, u, p.k, true);
    throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
  }

  // ---------------- кто привёл ----------------

  private async who(peer: number, who: number): Promise<View> {
    const m = await this.st.chatMember(peer, who), l = await this.st.brought(peer, who), name = await this.c.link(who, "acc");
    return {
      text: [
        m.invited_by ? `🤝 ${name} в беседу позвал участник ${await this.c.link(m.invited_by)}.` : `🤝 Кто позвал ${name}, не знаю: человек вошёл по ссылке или до меня.`,
        ...(l.length ? ["", `Приглашений от этого участника: ${l.length}`, "Список: «кого пригласил» ответом"] : []),
      ].join("\n"), note: true,
    };
  }
  private async brought(peer: number, who: number): Promise<View> {
    const l = await this.st.brought(peer, who), n = await this.c.names(l.map((x) => x.id)), here = l.filter((x) => !x.left).length;
    if (!l.length) return { text: `🤝 ${await this.c.link(who)}: приглашённых пока нет.`, note: true };
    return {
      text: [`🤝 ${await this.c.link(who)}: приглашённых ${l.length}, в беседе ${here}`, "",
        ...l.slice(0, 25).map((x) => `${x.left ? "🚪" : "•"} ${tag(n, x.id)}${x.at ? `, ${ru(mskDay(Date.parse(x.at)))}` : ""}`), ...(l.length > 25 ? [`и ещё ${l.length - 25}`] : []), ...(here < l.length ? ["", "🚪 уже не с нами"] : [])].join("\n"), note: true,
    };
  }
  private async inviters(peer: number, s: string): Promise<View> {
    const p = period(s, this.now());
    if (!p) throw new GameError("Не понял срок. Можно так: «топ зазывал неделя», «топ зазывал месяц».");
    const l = await this.st.inviters(peer, s && p.from > "2020-01-01" ? new Date(Date.parse(`${p.from}T00:00:00+03:00`)).toISOString() : null, 10), n = await this.c.names(l.map((x) => x.id));
    return {
      text: l.length ? [`🤝 Кто зовёт друзей, ${p.label}`, "", ...l.map((x, i) => `${MEDALS(i)} ${tag(n, x.id)}: ${x.n}${x.here < x.n ? `, остались ${x.here}` : ""}`)].join("\n")
        : `🤝 ${p.label[0].toUpperCase()}${p.label.slice(1)} никого не приглашали. Считаю тех, кого добавили в беседу сами участники, а не ссылка.`,
      priv: true,
    };
  }

  // ---------------- топы ----------------

  private async kind(peer: number, k: string, p: { from: string; to: string; label: string }): Promise<View> {
    const l = await this.st.kindTop(peer, k, p.from, p.to, 10), n = await this.c.names(l.map((x) => x.id)), x = KINDS[k];
    const early = k !== "msgs" && p.from < KINDS_FROM ? ["", `Веду этот счёт с ${ru(KINDS_FROM)}.`] : [];
    return {
      text: [`${x.t}, ${p.label}`, "", ...(l.length ? l.map((r, i) => `${MEDALS(i)} ${tag(n, r.id)}: ${fmt(r.n)} ${plural(r.n, ...x.one)}`) : ["Пока никого."]), ...early].join("\n"), priv: true,
    };
  }

  // ---------------- вышедшие ----------------

  private async gone(peer: number, u: number, kind: "rank" | "wed", go: boolean): Promise<View> {
    await this.c.need(peer, u, kind === "rank" ? "ranks" : "clean");
    const here = await this.c.tools.members(peer).then((l) => l.filter((x) => x.id > 0).map((x) => x.id)).catch(() => []);
    if (!here.length) throw new GameError("Чтобы видеть, кто в беседе, мне нужны права администратора.");
    const l = await this.st.goneFix(peer, here, kind, go), n = await this.c.names(l.flatMap((x) => [x.a, x.b ?? 0]));
    if (!l.length) return { text: kind === "rank" ? "🎖 У вышедших рангов и ролей нет." : "💍 Все пары на месте, разводить некого." };
    const rows = l.slice(0, 20).map((x) => kind === "rank" ? `• ${tag(n, x.a)}${x.n ? `, ранг ${x.n}` : ", роль"}` : `• ${tag(n, x.a)} и ${tag(n, x.b!)}`), more = l.length > 20 ? [`и ещё ${l.length - 20}`] : [];
    if (go) {
      this.c.log(peer, u, 0, kind === "rank" ? "unmoder" : "clean", kind === "rank" ? `вышедшие: ${l.length}` : `браки вышедших: ${l.length}`);
      return { text: [kind === "rank" ? `🎖 Ранги и роли вышедших сняты: ${l.length}` : `💔 Браки с вышедшими закончены: ${l.length}`, "", ...rows, ...more].join("\n") };
    }
    return {
      text: [kind === "rank" ? "🎖 Вышли, а ранг или роль остались:" : "💍 Кого-то из пары уже нет в беседе:", "", ...rows, ...more, "", kind === "rank" ? "Снять у всех?" : "Развести? Вернуть брак потом нельзя, только заключить новый."].join("\n"),
      kb: inline([[btn.cb(kind === "rank" ? "🎖 Снять" : "💔 Развести", { a: "pk", m: this.id, k: kind }, "negative")]]), note: true,
    };
  }

  // ---------------- не трогать ----------------

  private async fence(peer: number, u: number, no: boolean, what: string, who: number | null): Promise<View> {
    const cur = { ...((await this.st.chatMember(peer, u)).ext?.nt ?? {}) } as NonNullable<MemberExt["nt"]>;
    let line: string;
    if (who) {
      const l = (cur.u ?? []).filter((x) => x !== who);
      cur.u = no ? [...l, who].slice(-50) : l;
      line = no ? `${await this.c.link(who)} больше не сможет обнимать, цитировать и награждать вас` : `${await this.c.link(who)} снова может вас обнимать`;
    } else if (what) {
      const w = /^наград/.test(what) ? "награды" : /^цитат/.test(what) ? "цитаты" : await this.act(peer, what.replace(/^рп /, ""));
      if (!w) throw new GameError("Такого действия не знаю. Примеры: «не трогать меня укусить», «не трогать меня цитаты», «не трогать меня награды».");
      const l = (cur.w ?? []).filter((x) => x !== w);
      cur.w = no ? [...l, w].slice(-50) : l;
      line = no ? `«${w}»: на вас это больше не сработает` : `«${w}»: снова можно`;
    } else {
      if (no) cur.all = 1; else { delete cur.all; delete cur.u; delete cur.w; }
      line = no ? "РП-действия, цитаты и награды вас больше не касаются" : "Все запреты сняты, вас снова можно обнять";
    }
    const empty = !cur.all && !cur.u?.length && !cur.w?.length;
    await this.st.memberExt(peer, u, { nt: empty ? null : cur });
    if (!empty && !(await this.c.extra.ext(peer)).nt) await this.c.extra.setExt(peer, { nt: true });
    return { text: [`${no ? "🙅" : "🤗"} ${line}.`, "", ...(no ? ["Вернуть: «можно трогать меня».", "Посмотреть: «мои запреты»."] : cur.all ? ["Но общий запрет ещё стоит. Снять: «можно трогать меня»."] : [])].join("\n").trim(), note: true };
  }
  private async act(peer: number, w: string): Promise<string | null> {
    const hit = rpFind(w, true);
    if (hit && !hit.rest) return hit.act.words[0].toLowerCase().replace(/ё/g, "е");
    return (await this.st.rpList(peer)).find((r) => r.word === w)?.word ?? null;
  }
  private async fenceList(peer: number, u: number): Promise<View> {
    const nt = (await this.st.chatMember(peer, u)).ext?.nt, n = await this.c.names(nt?.u ?? []);
    return {
      text: [
        "🙅 Ваши запреты", "",
        ...(nt?.all ? ["Вас не трогает никто: ни РП, ни цитаты, ни награды."] : []), ...(nt?.u?.length ? ["Кому нельзя:", ...nt.u.map((x) => `• ${tag(n, x)}`)] : []), ...(nt?.w?.length ? ["Что нельзя:", ...nt.w.map((x) => `• ${x}`)] : []),
        ...(nt ? ["", "Снять всё: «можно трогать меня»"] : ["Пока ни одного."]),
        "", "Как запретить:", "• «не трогать меня»: никому и ничего", "• то же ответом: одному человеку", "• «не трогать меня укусить»: одно действие", "• «не трогать меня цитаты» или «награды»",
      ].join("\n"), priv: true,
    };
  }

  // ---------------- шутка 18+ ----------------

  private async joke(peer: number, u: number, op: string): Promise<View> {
    if ((await this.c.extra.ext(peer)).rp18 === false) return { text: "🔞 Шутки 18+ в этой беседе выключены.", note: true };
    if (op === "топ") {
      const l = (await this.st.extList(peer, "pn", 200)).map((x) => ({ id: x.user_id, n: Number(x.v?.n ?? 0) })).sort((a, b) => b.n - a.n).slice(0, 10), n = await this.c.names(l.map((x) => x.id));
      return { text: ["📏 Линейка беседы", "", ...(l.length ? l.map((x, i) => `${MEDALS(i)} ${tag(n, x.id)}: ${x.n} см`) : ["Пока никто не мерился. «улучшить член» начнёт счёт."])].join("\n"), note: true };
    }
    const e = (await this.st.chatMember(peer, u)).ext ?? {};
    if (e.no18) return { text: "🙅 Вы просили не звать вас в шутки 18+. Вернуться: «рп 18 со мной».", note: true };
    if (op === "сбросить") {
      await this.st.memberExt(peer, u, { pn: null });
      return { text: "📏 Забыли, начинаем с чистого листа. В «топ членов» вас больше нет.", note: true };
    }
    const cur = e.pn;
    if (op === "обрезание") {
      if (!cur?.n) return { text: "✂ Обрезать нечего. Начать: «улучшить член».", note: true };
      await this.st.memberExt(peer, u, { pn: { n: 0, at: cur.at } }); // время прошлого зелья остаётся, иначе это обход ожидания
      return { text: `✂ ${await this.c.link(u)} решается на обрезание. Было ${cur.n} см, стало 0.\n\nЛетописец снял шляпу и записал дату.`, plain: true };
    }
    if (op === "мой") return { text: cur ? `📏 ${await this.c.link(u)}: ${cur.n} см. Летописец мерил сам и больше не хочет.` : "📏 Ещё не мерили. Начать: «улучшить член».", note: true };
    const wait = cur ? cur.at + JOKE_H * 3_600_000 - this.now() : 0;
    if (wait > 0) return { text: `📏 Зелье ещё действует. Следующая попытка через ${wait > 3_600_000 ? `${Math.ceil(wait / 3_600_000)} ч` : `${Math.ceil(wait / 60_000)} мин`}.`, note: true };
    const roll = this.rng(), r = this.rng(), d = roll < 0.6 ? 1 + Math.floor(r * 5) : roll < 0.65 ? 8 + Math.floor(r * 5) : roll < 0.75 ? 0 : -(1 + Math.floor(r * 4));
    const was = cur?.n ?? 10, n = Math.max(0, was + d), l = n > was ? UP : n < was ? DOWN : SAME;
    await this.st.memberExt(peer, u, { pn: { n, at: this.now() } });
    return {
      text: [`📏 ${await this.c.link(u)} пьёт подозрительное зелье роста.`, "", `${n > was ? `Плюс ${n - was}` : n < was ? `Минус ${was - n}` : "Без перемен"}, теперь ${n} см. ${l[Math.floor(this.rng() * l.length)]}`, "", `Повторить можно через ${JOKE_H} ч. Кто впереди: «топ членов».`].join("\n"), plain: true,
    };
  }

  /** Вторая шутка 18+: каждый участвует только сам. */
  private async bust(peer: number, u: number, op: string): Promise<View> {
    if ((await this.c.extra.ext(peer)).rp18 === false) return { text: "🔞 Шутки 18+ в этой беседе выключены.", note: true };
    if (op === "топ") {
      const l = (await this.st.extList(peer, "br", 200)).map((x) => ({ id: x.user_id, n: Number(x.v?.n ?? 0) })).sort((a, b) => b.n - a.n).slice(0, 10), n = await this.c.names(l.map((x) => x.id));
      return { text: ["🍈 Топ груди", "", ...(l.length ? l.map((x, i) => `${MEDALS(i)} ${tag(n, x.id)}: ${x.n} размер`) : ["Пока пусто. «увеличить грудь» начнёт счёт."])].join("\n"), note: true };
    }
    const e = (await this.st.chatMember(peer, u)).ext ?? {}, cur = e.br;
    if (e.no18) return { text: "🙅 Вы просили не звать вас в шутки 18+. Вернуться: «рп 18 со мной».", note: true };
    if (op === "моя") return { text: cur ? `🍈 ${await this.c.link(u)}: ${cur.n} размер.` : "🍈 Ещё не считали. Начать: «увеличить грудь».", note: true };
    if (/^(?:сбросить|убрать|удалить)$/.test(op)) {
      await this.st.memberExt(peer, u, { br: null });
      return { text: "🍈 Забыли. В «топ груди» вас больше нет.", note: true };
    }
    const wait = cur ? cur.at + JOKE_H * 3_600_000 - this.now() : 0;
    if (wait > 0) return { text: `🍈 Зелье ещё действует. Следующая попытка через ${wait > 3_600_000 ? `${Math.ceil(wait / 3_600_000)} ч` : `${Math.ceil(wait / 60_000)} мин`}.`, note: true };
    const roll = this.rng(), was = cur?.n ?? 1, n = Math.max(0, was + (roll < 0.6 ? 1 : roll < 0.65 ? 3 : roll < 0.8 ? 0 : -1));
    await this.st.memberExt(peer, u, { br: { n, at: this.now() } });
    return {
      text: `🍈 ${await this.c.link(u)} пьёт пышное зелье.\n\n${n > was ? "Подействовало! " : n < was ? "Кажется, флакон перепутали. " : "Ничего не изменилось. "}Теперь ${n} размер.\n\nПовторить можно через ${JOKE_H} ч. Кто впереди: «топ груди».`, plain: true,
    };
  }
}
