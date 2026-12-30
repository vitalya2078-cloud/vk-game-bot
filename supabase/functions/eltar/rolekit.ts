// Роли одной командой: «+роль 🎧 Диджей» ответом создаёт роль, даёт права и сразу выдаёт её человеку.
// Готовые роли по темам, готовые наборы прав и отмена. Точные галочки остались в настройках (chat4.ts).
import type { ChatModule, Perms } from "./chat.ts";
import { ACCESS } from "./chat2.ts";
import { GameError } from "./engine.ts";
import { findRole, OWN_ROLES, parseRole, type Role, ROLE_KEYS, roleKeys, ROLES, rolesOf } from "./person.ts";
import type { Store } from "./store.ts";
import { btn, type Button, inline, type Payload } from "./vk.ts";
import type { View } from "./bot.ts";

type Kit = [b: string, n: string, keys: string];
/** Готовые роли: название само подсказывает права. В каждой теме не больше восьми. */
export const KITS: { id: string; b: string; n: string; l: Kit[] }[] = [
  { id: "txt", b: "✏", n: "Тексты", l: [
    ["✏", "Редактор", "text notes trig pin"], ["🖋", "Писарь", "text notes"], ["📚", "Архивариус", "notes pin"], ["📰", "Журналист", "notes pin announce"],
    ["📣", "Глашатай", "call announce"], ["🤖", "Настройщик", "trig notes"], ["🎨", "Оформитель", "rename text pin"], ["📜", "Хранитель", "text pin"],
  ] },
  { id: "fun", b: "🎉", n: "Досуг", l: [
    ["🎤", "Ведущий", "call event award"], ["🎧", "Диджей", "call event"], ["🎲", "Затейник", "event"], ["🎮", "Игромастер", "call event notes"],
    ["🎉", "Тамада", "call event award pin"], ["🎬", "Режиссёр", "event pin"], ["🧩", "Знаток", "event award"], ["🐲", "Воевода", "call event bank"],
  ] },
  { id: "ord", b: "🧹", n: "Порядок", l: [
    ["🧹", "Дежурный", "clean pin"], ["👀", "Смотритель", "clean pin notes"], ["👋", "Встречающий", "text invite"], ["🎓", "Наставник", "notes invite"],
    ["🔗", "Зазывала", "invite call"], ["🌐", "Дипломат", "announce invite"],
  ] },
  { id: "ppl", b: "🏅", n: "Награды", l: [
    ["💰", "Казначей", "bank"], ["🏅", "Судья", "award"], ["🎁", "Даритель", "award bank"], ["🏆", "Распорядитель", "award event call"],
  ] },
  { id: "big", b: "⭐", n: "Помощники", l: [
    ["🤝", "Правая рука", "text notes trig pin call event award invite"], ["⭐", "Заместитель", "text notes trig pin call event award bank invite rename announce clean"],
    ["🛠", "Мастер", "text notes trig pin rename invite"], ["🎪", "Организатор", "call event award pin notes announce"],
  ] },
  { id: "hon", b: "👑", n: "Звания", l: [
    ["👑", "Легенда", ""], ["🌟", "Звезда", ""], ["❤", "Душа компании", ""], ["😂", "Шутник", ""],
    ["🦉", "Полуночник", ""], ["📸", "Фотограф", ""], ["🎵", "Меломан", ""], ["☕", "Старожил", ""],
  ] },
];
/** Готовые наборы прав для роли с любым названием. */
export const SETS: Record<string, [label: string, keys: string]> = {
  no: ["👑 Звание", ""], tx: ["✏ Тексты", "text notes trig pin"], ev: ["🎉 Ивенты", "call event"], aw: ["🏅 Награды", "award"],
  cl: ["🧹 Чистота", "clean pin"], nb: ["👋 Новички", "text notes invite"], an: ["📣 Вести", "call announce pin"], al: ["⭐ Всё сразу", ROLE_KEYS.join(" ")],
};
const WORD: Record<string, string> = {
  text: "правила и приветствие", notes: "заметки", trig: "триггеры", pin: "закреп", call: "созыв", event: "ивенты", award: "награды", bank: "казна", invite: "ссылка", rename: "название", announce: "объявления", clean: "удаление сообщений",
};
const ASK: [RegExp, string][] = [
  [/^(?:текст|правил|привет)/, "text"], [/^замет/, "notes"], [/^(?:триггер|автоответ)/, "trig"], [/^закреп/, "pin"], [/^(?:созыв|сбор)/, "call"], [/^(?:ивент|событи|игр)/, "event"],
  [/^наград/, "award"], [/^казн/, "bank"], [/^(?:ссылк|приглаш)/, "invite"], [/^назван/, "rename"], [/^(?:объявл|вест)/, "announce"], [/^(?:чистк|чистот|удалени)/, "clean"],
];
const split = (s: string) => s.split(" ").filter(Boolean);
const low = (s: string) => s.toLowerCase().replace(/ё/g, "е").trim();
const kitOf = (n: string): Kit | undefined => KITS.flatMap((g) => g.l).find((x) => low(x[1]) === low(n));
export const words = (keys: string[]): string => ROLE_KEYS.filter((k) => keys.includes(k)).map((k) => WORD[k]).join(", ");

/** «созыв, заметки» → права. Наказаний роль не даёт. */
export function parseKeys(s: string): string[] {
  const out = new Set<string>();
  for (const w of low(s).split(/\s*(?:,|;|\n|\s+и\s+)\s*/).filter(Boolean)) {
    if (/^все(?: |$)/.test(w)) return [...ROLE_KEYS];
    if (/^(?:мут|кик|бан|варн|пред|наказан)/.test(w)) throw new GameError("Мут, варн, кик и бан роль не даёт, они идут по рангу: ответом «ранг 1» или «ранг 2».");
    const k = ASK.find(([re]) => re.test(w))?.[1];
    if (!k) throw new GameError(`Не знаю права «${w.slice(0, 30)}». Есть: ${ROLE_KEYS.map((x) => WORD[x]).join(", ")}.`);
    out.add(k);
  }
  return [...out];
}

export class RoleKit {
  constructor(private c: ChatModule, private st: Store) {}
  private b = (label: string, k: string, x: Payload = {} as Payload, color: "positive" | "negative" | "primary" | "secondary" = "secondary"): Button => btn.cb(label, { ...x, a: "rol", k } as Payload, color);

  /** Темы готовых ролей. t - кому выдать сразу. */
  async menu(peer: number, u: number, t: number, c?: number): Promise<View> {
    await this.c.need(peer, u, "ranks");
    const x = { ...(t ? { t } : {}), ...(c ? { c } : {}) } as Payload, g = KITS.map((k) => this.b(`${k.b} ${k.n}`, `g:${k.id}`, x));
    return {
      text: [
        "🎭 Новая роль", "", t ? `Выберите тему, и роль сразу получит ${await this.c.link(t)}.` : "Выберите тему, внутри готовые роли с правами.", "",
        "Или придумайте свою:", "«+роль 🎧 Диджей»", "«+роль Диджей: созыв, заметки»", ...(t ? [] : ["Ответом на сообщение роль сразу достанется человеку."]),
      ].join("\n"),
      kb: inline([g.slice(0, 2), g.slice(2, 4), g.slice(4, 6)]),
    };
  }

  private group(id: string, x: Payload): View {
    const g = KITS.find((k) => k.id === id);
    if (!g) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    const l = g.l.map(([b, n], i) => this.b(`${b} ${n}`, `n:${id}:${i}`, x)), rows: Button[][] = [];
    for (let i = 0; i < l.length; i += 2) rows.push(l.slice(i, i + 2));
    return {
      text: [`${g.b} ${g.n}`, "", ...g.l.flatMap(([b, n, k]) => [`${b} ${n}${k ? `: ${words(split(k))}` : ""}`]), ...(id === "hon" ? ["", "Это звания, прав они не дают."] : [])].join("\n"),
      kb: inline([...rows, [this.b("◀ Темы", "m", x)]]),
    };
  }

  /** «+роль …»: создать, если такой нет, и выдать тому, кому ответили. */
  async add(peer: number, u: number, t: number | null, body: string): Promise<View> {
    if (!body.trim()) return this.menu(peer, u, t && t > 0 ? t : 0);
    const [head, ...rest] = body.split(/[:\n]/), ask = rest.join("\n").trim();
    return this.make(peer, u, t && t > 0 ? t : 0, parseRole(head), ask ? parseKeys(ask) : null);
  }

  private can = (me: Perms, k: string) => (me.access[k] ?? ACCESS[k]?.d ?? 2) <= me.rank;

  private async make(peer: number, u: number, t: number, r: { b: string; n: string }, ask: string[] | null, c?: number): Promise<View> {
    const me = await this.c.need(peer, u, "ranks");
    if (t && t !== u && (await this.c.perms(peer, t)).rank >= me.rank) throw new GameError("Роли выдают тем, чей ранг ниже вашего.");
    const x = (await this.st.chat(peer)).ext, all = rolesOf(x), was = findRole(all, r.n), kit = kitOf(r.n);
    if (ask?.some((k) => !this.can(me, k))) throw new GameError(`Выше вашего ранга: ${words(ask.filter((k) => !this.can(me, k)))}.`);
    let id = was;
    if (!id) {
      if (Object.keys(all).filter((k) => !ROLES[k]).length >= OWN_ROLES) throw new GameError(`Своих ролей может быть до ${OWN_ROLES}. Уберите лишнюю: «-роль название».`);
      id = `c${Date.now().toString(36)}`;
      const keys = (ask ?? split(kit?.[2] ?? "")).filter((k) => this.can(me, k));
      await this.c.extra.setExt(peer, { ro: { ...(x?.ro ?? {}), [id]: { b: r.b === "🎭" && kit ? kit[0] : r.b, n: r.n } }, ...(keys.length ? { roles: { ...(x?.roles ?? {}), [id]: keys } } : {}) });
      this.c.log(peer, u, 0, "access", `роль «${r.n}»: создана`);
    } else if (ask) {
      await this.c.extra.setExt(peer, { roles: { ...(x?.roles ?? {}), [id]: ask } });
      this.c.log(peer, u, 0, "access", `${all[id].n}: ${words(ask)}`);
    }
    let had = false;
    if (t) {
      had = !!(await this.st.chatMember(peer, t)).ext?.rl?.includes(id);
      if (!had) await this.c.person.setRole(peer, u, t, r.n, true); // проверит права роли и запишет в журнал
    }
    const choose = !was && !ask && !kit; // своё название: сразу предложим наборы прав
    return this.card(peer, id, { ...(t ? { t } : {}), ...(was ? {} : { f: 1 }), ...(c ? { c } : {}) } as Payload,
      was ? (ask ? "Права роли обновлены" : t ? (had ? "Эта роль уже выдана" : "Роль выдана") : "Такая роль уже есть") : t ? "Роль создана и выдана" : "Роль создана", choose);
  }

  /** Итог и кнопки. pick - показать наборы прав. */
  private async card(peer: number, id: string, p: Payload, head: string, pick: boolean): Promise<View> {
    const ext = (await this.st.chat(peer)).ext, r: Role | undefined = rolesOf(ext)[id];
    if (!r) throw new GameError("Такой роли уже нет.");
    const x = { ...p, r: id } as Payload, keys = roleKeys(id, ext?.roles), who = Number(p.t) || 0;
    const undo = p.f ? [this.b("↩ Отменить", "un", x, "negative")] : who ? [this.b("↩ Забрать", "un", x, "negative")] : [];
    const sets = Object.entries(SETS).map(([k, [l, ks]]) => this.b(l, `s:${k}`, x, words(split(ks)) === words(keys) ? "positive" : "secondary"));
    return {
      text: [
        `🎭 ${head}`, "", `${r.b} ${r.n}${who ? `: ${await this.c.link(who)}` : ""}`, keys.length ? `Может: ${words(keys)}` : "Прав не даёт, это звание", "",
        ...(pick ? ["Что роль сможет? Выберите набор.", "Любые права словами:", `«+роль ${r.n}: созыв, заметки»`] : [`Выдать ещё кому-то: ответом «роль ${r.n.toLowerCase()}».`]),
      ].join("\n"),
      kb: inline(pick
        ? [sets.slice(0, 2), sets.slice(2, 4), sets.slice(4, 6), sets.slice(6, 8), [...undo, this.b("✅ Готово", "ok", x, "primary")]]
        : [[this.b("🔧 Права", "pk", x), ...undo]]),
    };
  }

  /** «-роль …»: ответом забрать у человека, без ответа удалить совсем. */
  async drop(peer: number, u: number, t: number | null, name: string): Promise<View> {
    if (t && t > 0) return this.c.person.setRole(peer, u, t, name, false);
    await this.c.need(peer, u, "ranks");
    const all = rolesOf((await this.st.chat(peer)).ext), id = name ? findRole(all, name) : null, mine = Object.keys(all).filter((k) => !ROLES[k]);
    if (!id) throw new GameError(mine.length ? `Какую? «-роль ${all[mine[0]].n.toLowerCase()}». Свои роли: ${mine.map((k) => all[k].n.toLowerCase()).join(", ")}.` : "Своих ролей в беседе пока нет. Создать: «+роль».");
    if (ROLES[id]) throw new GameError("Обычные роли не удаляются, их можно просто не выдавать. Забрать у человека: ответом «-роль».");
    return { text: `🗑 Удалить роль «${all[id].n}»?\n\nОна пропадёт у всех, кому её дали.`, kb: inline([[this.b("🗑 Удалить", "rm", { r: id } as Payload, "negative"), this.b("◀ Оставить", "ok", { r: id } as Payload)]]) };
  }

  private async remove(peer: number, u: number, id: string): Promise<string> {
    const x = (await this.st.chat(peer)).ext, r = rolesOf(x)[id], ro = { ...(x?.ro ?? {}) }, roles = { ...(x?.roles ?? {}) };
    if (!r || ROLES[id]) throw new GameError("Такой роли уже нет.");
    delete ro[id];
    delete roles[id];
    await this.c.extra.setExt(peer, { ro: Object.keys(ro).length ? ro : null, roles: Object.keys(roles).length ? roles : null });
    this.c.log(peer, u, 0, "access", `роль «${r.n}»: удалена`);
    return r.n;
  }

  async press(peer: number, u: number, p: Payload): Promise<View> {
    const me = await this.c.need(peer, u, "ranks"), [k, a, i] = String(p.k ?? "").split(":"), id = String(p.r ?? "");
    const x = { ...(p.t ? { t: p.t } : {}), ...(p.f ? { f: p.f } : {}), ...(p.c ? { c: p.c } : {}) } as Payload;
    if (k === "m") return this.menu(peer, u, Number(p.t) || 0, Number(p.c) || undefined);
    if (k === "g") return this.group(a, x);
    if (k === "n") {
      const y = KITS.find((g) => g.id === a)?.l[Number(i)];
      if (!y) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
      return this.make(peer, u, Number(p.t) || 0, { b: y[0], n: y[1] }, null, Number(p.c) || undefined);
    }
    if (k === "rm") return { text: `🗑 Роль «${await this.remove(peer, u, id)}» удалена.` };
    const ext = (await this.st.chat(peer)).ext, r = rolesOf(ext)[id];
    if (!r) throw new GameError("Такой роли уже нет.");
    if (k === "pk") return this.card(peer, id, x, "Права роли", true);
    if (k === "ok") return this.card(peer, id, x, "Роль готова", false);
    if (k === "s") {
      if (!SETS[a]) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
      const want = split(SETS[a][1]), keys = want.filter((y) => this.can(me, y));
      if (want.length && !keys.length) throw new GameError("Эти права выше вашего ранга.");
      await this.c.extra.setExt(peer, { roles: { ...(ext?.roles ?? {}), [id]: keys } });
      this.c.log(peer, u, 0, "access", `${r.n}: ${words(keys) || "без прав"}`);
      return this.card(peer, id, x, "Роль готова", false);
    }
    if (k === "un") {
      // старую кнопку «Отменить» могли забыть: роль уже раздали другим
      if (p.f && Date.now() - parseInt(id.slice(1), 36) > 15 * 60_000) throw new GameError(`Роль уже в деле. Удалить её: «-роль ${r.n.toLowerCase()}».`);
      if (p.f) return { text: `↩ Отменено. Роли «${await this.remove(peer, u, id)}» больше нет.` };
      return this.c.person.setRole(peer, u, Number(p.t), r.n, false);
    }
    throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
  }
}
