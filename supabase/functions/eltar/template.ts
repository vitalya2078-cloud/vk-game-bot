// Шаблоны настроек: сохранить, как настроена беседа, и поставить то же в другой. По частям, с просмотром и отменой.
// Не переносим никогда: правила (их каждая беседа пишет сама), людей, ранги, варны, баны и статистику.

import type { View } from "./bot.ts";
import { ChatModule, type Perms } from "./chat.ts";
import { ACCESS, plain } from "./chat2.ts";
import { GameError } from "./engine.ts";
import { plural } from "./foes.ts";
import { optNow, OPTS } from "./options.ts";
import { OWN_ROLES, ROLES } from "./person.ts";
import { isChat } from "./peers.ts";
import { type ChatExt, type ChatRow, DbError, type Store } from "./store.ts";
import { btn, type Button, inline, type Payload } from "./vk.ts";

export const TPL = { max: 5, name: 24, copyMs: 3_600_000, lines: 24 };
type Part = "d" | "p" | "f" | "t" | "r";
export const PARTS: Record<Part, { b: string; what: string }> = {
  d: { b: "🛡 Защита", what: "защита и вход новичков" },
  p: { b: "⚖ Наказания", what: "наказания" },
  f: { b: "💬 Общение", what: "общение, игры и РП" },
  t: { b: "📝 Тексты", what: "приветствие, прощание, заметки и автоответы" },
  r: { b: "🔐 Доступ", what: "доступ к командам, свои роли, лимиты и имя бота" },
};
const ALL = Object.keys(PARTS) as Part[];

const COLS = {
  antilink: "d", antimat: "d", antiflood: "d", captcha: "d", antibots: "d", leave_kick: "d", warn_limit: "p", welcome: "t", access: "r",
} as const satisfies Partial<Record<keyof ChatRow, Part>>;
/** Каждая настройка беседы: в какой она части. 0 - не переносим: это люди, идущие игры, служебные отметки или решение самой беседы. */
export const EXT: Record<keyof ChatExt, Part | 0> = {
  words: "d", lb: "d", fl: "d", raid: "d", np: "d", nk: "d", card: "d", age: "d", sl: "d", aq: "d",
  act: "p", ld: "p", apl: "p", wmin: "p", dw: "p",
  letters: "f", weekly: "f", qd: "f", bdg: "f", say: "f", snow: "f", pal: "f", mra: "f", mt: "f", qq: "f", mus: "f", mem: "f", stk: "f", rpic: "f", rp18: "f",
  rpall: "f", rpnk: "f", rpb: "f", loose: "f", anon: "f", lv: "f", bg: "f", dl: "f", ai: "f", rep: "f", kbAll: "f", kbNo: "f",
  hi: "t", bye: "t", bt: "t",
  aliases: "r", off: "r", rnames: "r", roles: "r", ro: "r", lim: "r", pfx: "r", nm: "r",
  shut: 0, lq: 0, linked: 0, lblock: 0, lts: 0, inp: 0, wg: 0, fg: 0, vq: 0, cr: 0, pg: 0, kb: 0, fd: 0, own: 0, sc: 0, mr: 0, show: 0, nt: 0, inv: 0, su: 0,
  ait: 0, ub: 0, quiet: 0, told: 0, hh: 0, gone: 0, onl: 0,
};
export interface Snap {
  cols: Record<string, unknown>; ext: Record<string, unknown>;
  notes: { name: string; body: string; rank: number }[]; trig: { word: string; answer: string }[]; jobs: number;
}
type State = Pick<Snap, "notes" | "trig" | "jobs"> & { mods: number };
interface Row { id: number; name: string; v: Snap; code: string | null; mine: boolean }

export function snap(c: ChatRow, s: Pick<Snap, "notes" | "trig" | "jobs">): Snap {
  const x = (c.ext ?? {}) as Record<string, unknown>, r = c as unknown as Record<string, unknown>;
  return {
    cols: Object.fromEntries(Object.keys(COLS).map((k) => [k, r[k] ?? (k === "access" ? {} : k === "welcome" ? null : false)])),
    ext: Object.fromEntries(Object.entries(EXT).filter(([, p]) => p).map(([k]) => [k, x[k] ?? null])),
    notes: s.notes.map(({ name, body, rank }) => ({ name, body, rank })), trig: s.trig, jobs: s.jobs,
  };
}

/** Что именно записать в беседу c: только выбранные части и только то, на что у человека есть права. */
export function patch(v: Snap, c: ChatRow, parts: string, rank: number, can: (k: string) => boolean, now: number) {
  const cols: Record<string, unknown> = {}, ext: Record<string, any> = {};
  for (const [k, p] of Object.entries(COLS)) if (parts.includes(p) && k in v.cols) cols[k] = v.cols[k];
  for (const [k, p] of Object.entries(EXT)) if (p && parts.includes(p) && k in v.ext) ext[k] = structuredClone(v.ext[k]);
  // отсчёт дней начинаем с нуля: иначе молчуны и новички вылетели бы в ту же минуту
  const at = new Date(now).toISOString();
  for (const k of ["nk", "sl", "aq"]) {
    if (!ext[k]) continue;
    const { at: _a, w: _w, ...rest } = ext[k], cur = (c.ext as any)?.[k];
    const { at: _b, w: _c, ...has } = cur ?? {};
    ext[k] = cur && JSON.stringify(sorted(has)) === JSON.stringify(sorted(rest)) ? cur : { ...rest, at };
  }
  if (cols.access) cols.access = Object.fromEntries(Object.entries(cols.access as Record<string, number>).filter(([k]) => ACCESS[k]).map(([k, n]) => [k, Math.min(n, rank)]));
  if ("ro" in ext) {
    // свои роли беседы не трогаем: их уже носят люди. Одноимённая роль получает права из шаблона
    const ro: Record<string, { b: string; n: string }> = { ...(c.ext?.ro ?? {}) }, roles: Record<string, string[]> = { ...(c.ext?.roles ?? {}) }, from = (ext.roles ?? {}) as Record<string, string[]>;
    const put = (id: string, l?: string[]) => { if (l) roles[id] = l.filter((k) => ACCESS[k] && can(k)); else delete roles[id]; };
    for (const id of Object.keys(ROLES)) put(id, from[id]);
    for (const [id, r] of Object.entries((ext.ro ?? {}) as typeof ro)) {
      const same = ROLES[id] ? id : Object.keys(ro).find((k) => ro[k].n.toLowerCase() === r.n.toLowerCase());
      if (!same && Object.keys(ro).filter((k) => !ROLES[k]).length >= OWN_ROLES) continue;
      const to = same ?? id;
      ro[to] = r;
      if (!ROLES[id]) put(to, from[id]);
    }
    ext.ro = Object.keys(ro).length ? ro : null;
    ext.roles = Object.keys(roles).length ? roles : null;
  }
  return { cols, ext, notes: parts.includes("t") ? v.notes : [], trig: parts.includes("t") ? v.trig : [] };
}
const sorted = (x: unknown): unknown => x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a < b ? -1 : 1).map(([k, y]) => [k, sorted(y)])) : x;
const eq = (a: unknown, b: unknown) => JSON.stringify(sorted(a ?? null)) === JSON.stringify(sorted(b ?? null));

/** Чем беседа a отличается от b, словами. */
export function diff(a: ChatRow, b: ChatRow): string[] {
  const out = Object.values(OPTS).filter((o) => optNow(o, a) !== optNow(o, b)).map((o) => `${o.e} ${o.n}: ${optNow(o, a)} → ${optNow(o, b)}`);
  const size = (x: unknown) => Array.isArray(x) ? x.length : Object.keys((x ?? {}) as object).length;
  const n = (k: keyof ChatExt, l: string) => { if (!eq(a.ext?.[k], b.ext?.[k])) out.push(`${l}: ${size(a.ext?.[k])} → ${size(b.ext?.[k])}`); };
  const text = (l: string, x: [boolean, string | null | undefined], y: [boolean, string | null | undefined]) => {
    const w = ([on, t]: typeof x) => !on ? "выключено" : t ? "своё" : "обычное";
    if (!eq([x[0], x[1] || null], [y[0], y[1] || null])) out.push(`${l}: ${w(x)} → ${w(x) === w(y) ? "другое" : w(y)}`);
  };
  n("words", "🚫 Запретные слова");
  text("👋 Приветствие", [a.ext?.hi !== false, a.welcome], [b.ext?.hi !== false, b.welcome]);
  text("🚪 Прощание", [a.ext?.bye !== false, a.ext?.bt], [b.ext?.bye !== false, b.ext?.bt]);
  if (!eq(a.access ?? {}, b.access ?? {})) out.push("🔐 Доступ к командам: как в шаблоне");
  if (!eq(a.ext?.ro, b.ext?.ro) || !eq(a.ext?.roles, b.ext?.roles)) out.push(`🎭 Свои роли: ${size(a.ext?.ro)} → ${size(b.ext?.ro)}${size(a.ext?.ro) === size(b.ext?.ro) ? ", меняются права" : ""}`);
  n("rnames", "🏷 Свои названия рангов");
  n("off", "⛔ Отключённые команды");
  n("aliases", "🔀 Алиасы");
  n("lim", "⏳ Лимиты команд");
  for (const [k, l] of [["pfx", "✳ Префикс"], ["nm", "🤖 Имя бота"]] as const) if (!eq(a.ext?.[k], b.ext?.[k])) out.push(`${l}: ${a.ext?.[k] || "нет"} → ${b.ext?.[k] || "нет"}`);
  return out;
}

const cut = (s: string, n: number) => [...s].length > n ? [...s].slice(0, n - 1).join("") + "…" : s;
const CODE = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

export class Templates {
  constructor(private c: ChatModule, private st: Store) {}
  private b = (label: string, k: string, peer: number, x: Record<string, unknown> = {}, color: "positive" | "negative" | "primary" | "secondary" = "secondary"): Button =>
    btn.cb(label, { ...x, a: "tpl", k, c: peer } as Payload, color);
  private op = <T>(u: number, op: string, x: Record<string, unknown> = {}): Promise<T> => this.st.tpl<T>("c_tpl", { p_user: u, p_op: op, p_x: x });
  private state = (peer: number): Promise<State> => this.st.tpl<State>("c_tpl_state", { p_peer: peer });
  private mine = (u: number) => this.op<{ id: number; name: string }[]>(u, "list");
  private async snapOf(peer: number): Promise<Snap> { return snap(await this.st.chat(peer), await this.state(peer)); }

  /** «+шаблон Строгий». Без имени - название беседы. */
  async save(peer: number, u: number, name: string): Promise<View> {
    await this.c.need(peer, u, "settings");
    const c = await this.st.chat(peer), n = plain(name, TPL.name) || plain(c.title ?? "", TPL.name) || "Моя беседа";
    const r = await this.op<{ id: number; upd: boolean }>(u, "save", { name: n, v: snap(c, await this.state(peer)) }).catch((e) => {
      throw e instanceof DbError && e.code === "LIMIT" ? new GameError(`Шаблонов может быть до ${TPL.max}. Удалите лишний: «мои шаблоны».`) : e;
    });
    return {
      text: [
        `📋 Шаблон «${n}» ${r.upd ? "обновлён" : "сохранён"}`, "", "Внутри:", ...ALL.map((k) => `• ${PARTS[k].what}`), "",
        "Правила и участники в шаблон не входят.", "", "Поставить в другой беседе, где вы админ:", `«Эль, шаблон ${n}»`,
      ].join("\n"), kb: inline([[this.b("📋 Мои шаблоны", "l", peer), this.b("🔗 Код", "s", peer, { s: `t${r.id}` })]]), priv: true,
    };
  }

  async list(peer: number, u: number): Promise<View> {
    const l = await this.mine(u), rows: Button[][] = [];
    for (const t of l) {
      const x = this.b(`📋 ${cut(t.name, 24)}`, "p", peer, { s: `t${t.id}` }), last = rows.at(-1);
      if (last?.length === 1 && t.name.length <= 9 && (last as any).short) last.push(x);
      else rows.push(Object.assign([x], { short: t.name.length <= 9 }));
    }
    return {
      text: l.length
        ? ["📋 Ваши шаблоны", "", ...l.map((t) => `• ${t.name}`), "", "Нажмите на шаблон: покажу, что изменится в этой беседе, и только потом поставлю."].join("\n")
        : "📋 Шаблонов пока нет.\n\nНастройте беседу и сохраните всё одним нажатием, а потом поставьте то же в другой.\n\nКоманда: «+шаблон Строгий».",
      kb: inline([...rows.map((r) => [...r]), [this.b("➕ Сохранить эту беседу", "n", peer, {}, "positive")]]), priv: true,
    };
  }

  /** «шаблон Строгий» или «шаблон КОД». */
  async open(peer: number, u: number, name: string): Promise<View> {
    if (!name.trim()) return this.list(peer, u);
    const t = await this.find(u, name), code = name.trim().toUpperCase();
    if (t) return this.preview(peer, u, `t${t.id}`);
    if (/^[2-9A-HJ-NP-Z]{8}$/.test(code)) return this.preview(peer, u, `c${code}`);
    throw new GameError(`Шаблона «${plain(name, TPL.name)}» у вас нет. Все ваши: «мои шаблоны».`);
  }
  private async find(u: number, name: string) {
    const n = plain(name, TPL.name).toLowerCase();
    return (await this.mine(u)).find((x) => x.name.toLowerCase() === n);
  }
  async drop(peer: number, u: number, name: string): Promise<View> {
    const t = name.trim() ? await this.find(u, name) : null;
    if (!t) return name.trim() ? Promise.reject(new GameError(`Шаблона «${plain(name, TPL.name)}» у вас нет. Все ваши: «мои шаблоны».`)) : this.list(peer, u);
    return this.ask(peer, t.id, t.name);
  }
  private ask(peer: number, id: number, name: string): View {
    return {
      text: `🗑 Удалить шаблон «${name}»?\n\nБеседы, где он уже стоит, не изменятся. Код для других админов перестанет работать.`,
      kb: inline([[this.b("🗑 Удалить", "D", peer, { s: `t${id}` }, "negative"), this.b("◀ Оставить", "l", peer)]]), priv: true,
    };
  }

  /** «скопировать настройки»: разовый перенос по коду на час, шаблон не занимает место. */
  async copyFrom(peer: number, u: number): Promise<View> {
    await this.c.need(peer, u, "settings");
    const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 900_000 + 100_000);
    await this.st.kvSet(`cpy:${u}`, JSON.stringify({ c: code, p: peer, at: this.c.clock(), v: await this.snapOf(peer) }));
    return {
      text: `📋 Настройки готовы к переносу.\n\nВ другой беседе, где вы тоже администратор, напишите в течение часа:\n«Эль, вставить настройки ${code}»\n\nПравила и участники не переносятся.\n\nНужно насовсем? Сохраните шаблон: «+шаблон Строгий».`,
      priv: true,
    };
  }
  private async copied(u: number): Promise<{ c: string; at: number; v: Snap } | null> {
    const s = JSON.parse((await this.st.kvGet(`cpy:${u}`)) || "null");
    return s?.v && this.c.clock() - s.at <= TPL.copyMs ? s : null;
  }
  async copyTo(peer: number, u: number, code: string): Promise<View> {
    await this.c.need(peer, u, "settings");
    if (!code || (await this.copied(u))?.c !== code) throw new GameError("Код не подошёл или устарел. В исходной беседе напишите «скопировать настройки» и возьмите новый.");
    return this.preview(peer, u, "k");
  }

  private async load(u: number, s: string): Promise<Row> {
    let r: Row | null = null;
    if (s === "k") {
      const x = await this.copied(u);
      r = x && { id: 0, name: "из другой беседы", v: x.v, code: null, mine: false };
    } else if (/^t\d{1,15}$/.test(s)) r = await this.op<Row | null>(u, "get", { id: Number(s.slice(1)) });
    else if (/^c[2-9A-HJ-NP-Z]{8}$/.test(s)) {
      r = await this.op<Row | null>(u, "code", { code: s.slice(1) });
      if (r && !r.mine) r = { ...r, v: { ...r.v, notes: [], trig: [] } }; // заметки и автоответы чужой беседы не показываем
    }
    if (!r) throw new GameError(s === "k" ? "Код устарел. В исходной беседе напишите «скопировать настройки» и возьмите новый." : "Такого шаблона уже нет.");
    return r;
  }

  private async plan(peer: number, u: number, s: string, parts: string) {
    const me = await this.c.need(peer, u, "settings"), t = await this.load(u, s), c = await this.st.chat(peer);
    const can = (k: string) => (me.access[k] ?? ACCESS[k]?.d ?? 2) <= me.rank, deny = !can("ranks");
    const on = ALL.filter((k) => parts.includes(k) && !(k === "r" && deny)).join("");
    const p = patch(t.v, c, on, me.rank, can, this.c.clock());
    const next = { ...c, ...p.cols, ext: { ...(c.ext ?? {}), ...p.ext } } as ChatRow;
    // кнопки внизу появляются сообщением, поэтому отметку о них ставим сами
    if (on.includes("f") && !p.ext.kbNo) next.ext = { ...next.ext, kb: c.ext?.kb ?? 1 };
    const cur = await this.state(peer), has = new Set(cur.notes.map((x) => x.name)), hasT = new Set(cur.trig.map((x) => x.word));
    const notes = p.notes.filter((x) => !has.has(x.name)), trig = p.trig.filter((x) => !hasT.has(x.word));
    const lines = [...diff(c, next), ...(notes.length ? [`📝 Заметки: добавлю ${notes.length}`] : []), ...(trig.length ? [`💬 Автоответы: добавлю ${trig.length}`] : [])];
    return { me, t, c, on, deny, p: { ...p, notes, trig }, next, lines, cur };
  }

  private async preview(peer: number, u: number, s: string, parts = "dpftr"): Promise<View> {
    const { t, on, deny, lines } = await this.plan(peer, u, s, parts), own = /^t/.test(s);
    const part = (k: Part) => this.b(`${on.includes(k) ? "✅" : "⬜"} ${PARTS[k].b.replace(/^\S+ /, "")}`, "p", peer, { s, g: on.includes(k) ? on.replace(k, "") : on + k });
    return {
      text: [
        `📋 Шаблон «${t.name}»`, "",
        ...(lines.length ? ["Что изменится в этой беседе:", "", ...lines.slice(0, TPL.lines), ...(lines.length > TPL.lines ? [`…и ещё ${lines.length - TPL.lines}`] : [])] : [on ? "Здесь уже всё так же, менять нечего." : "Отметьте, что поставить."]),
        "", "Не изменятся: правила, участники, их ранги и наказания.", ...(deny ? ["Доступ и роли меняет тот, кто выдаёт ранги."] : []), "", "Кнопками ниже выберите, что ставить.",
      ].join("\n"),
      kb: inline([
        [part("d"), part("p")], [part("f"), part("t")], ...(deny ? [] : [[part("r")]]),
        ...(lines.length ? [[this.b("✅ Применить", "a", peer, { s, g: on }, "positive")]] : []),
        ...(own ? [[this.b("🔗 Код", "s", peer, { s }), this.b("🗑", "d", peer, { s }), this.b("◀ Назад", "l", peer)]] : []),
      ]), priv: true,
    };
  }

  /** Чего в беседе не хватает. Что уже есть, не предлагаем. */
  private missing(peer: number, c: ChatRow, cur: State, jobs: number): { lines: string[]; kb: Button[] } {
    const ck = (l: string, k: string) => btn.cb(l, { a: "ck", k, c: peer }, "positive"), lines: string[] = [], kb: Button[] = [];
    if (!c.rules) lines.push("📜 Правила: не заданы, у каждой беседы они свои"), kb.push(ck("✏ Правила", "in:rules"));
    if (!c.welcome && c.ext?.hi !== false) lines.push("👋 Приветствие: обычное, можно своё"), kb.push(ck("✏ Приветствие", "in:welcome"));
    if (!c.ext?.bt && c.ext?.bye !== false) lines.push("🚪 Прощание: обычное, можно своё"), kb.push(ck("✏ Прощание", "in:bye"));
    if (!cur.mods) lines.push("👮 Модераторы: никого нет, назначить ответом «повысить 1»");
    if (jobs && !cur.jobs) lines.push(`🗓 Расписание: в шаблоне было ${jobs} ${plural(jobs, "дело", "дела", "дел")}, здесь пусто. Например: «расписание 19:00 викторина»`);
    if (!c.bot_admin) lines.push("⚠ Бот не админ беседы: без этого он не удаляет и не исключает");
    return { lines, kb };
  }

  private bottom = async (peer: number, a: ChatRow, b: ChatRow) => {
    if (optNow(OPTS.kb, a) === optNow(OPTS.kb, b)) return;
    const v = await this.c.setBottom(peer, b.ext?.kbNo || !b.ext?.kb ? "off" : b.ext.kbAll ? "all" : "four");
    await this.c.say(peer, v.text, false, v.kb).catch((e) => console.error("tpl kb", e));
  };

  private async apply(peer: number, u: number, s: string, parts: string): Promise<View> {
    const { t, c, p, next, lines, cur } = await this.plan(peer, u, s, parts);
    if (!lines.length) throw new GameError("Здесь уже всё так же, менять нечего.");
    const now = this.c.clock();
    const r = await this.st.tpl<{ notes: number; trig: number }>("c_tpl_apply", {
      p_peer: peer, p_cols: p.cols, p_ext: p.ext, p_notes: p.notes, p_trig: p.trig, p_by: u, p_now: new Date(now).toISOString(),
    });
    await this.c.extra.setExt(peer, {}); // память о беседе обновится
    await this.bottom(peer, c, next);
    if (s === "k") await this.st.kvSet(`cpy:${u}`, "");
    this.c.log(peer, u, 0, "copy", `шаблон «${t.name}»`);
    const m = this.missing(peer, await this.st.chat(peer), cur, t.v.jobs), rows: Button[][] = [];
    for (let i = 0; i < m.kb.length; i += 2) rows.push(m.kb.slice(i, i + 2));
    return {
      text: [
        `✅ Шаблон «${t.name}» поставлен`, "", `Изменено: ${lines.length}`, ...(r.notes ? [`📝 Заметок добавлено: ${r.notes}`] : []), ...(r.trig ? [`💬 Автоответов добавлено: ${r.trig}`] : []), "",
        ...(m.lines.length ? ["Не перенеслось и в этой беседе ещё пусто:", "", ...m.lines, "", ...(m.kb.length ? ["Заполнить можно прямо сейчас, кнопками ниже."] : [])] : ["Остальное в беседе уже заполнено."]),
        "Вернуть как было можно в течение суток.",
      ].join("\n"),
      kb: inline([...rows, [this.b("↩ Вернуть как было", "u", peer, { n: now }, "negative")]]), priv: true,
    };
  }

  async press(u: number, peer: number, p: Payload): Promise<View> {
    if (!isChat(peer)) throw new GameError("Шаблоны открываются из беседы: «Эль, мои шаблоны».");
    const k = String(p.k ?? ""), s = String(p.s ?? ""), g = String(p.g ?? "dpftr");
    await this.c.need(peer, u, "settings");
    if (k === "l") return this.list(peer, u);
    if (k === "n") return this.save(peer, u, "");
    if (k === "p") return this.preview(peer, u, s, g);
    if (k === "a") return this.apply(peer, u, s, g);
    if (k === "u") {
      const was = await this.st.chat(peer);
      if (!(await this.st.tpl<boolean>("c_tpl_undo", { p_peer: peer, p_at: new Date(Number(p.n) || 0).toISOString(), p_now: new Date(this.c.clock()).toISOString() }))) throw new GameError("Вернуть уже нельзя: прошли сутки или настройки вернули раньше.");
      await this.c.extra.setExt(peer, {});
      await this.bottom(peer, was, await this.st.chat(peer));
      this.c.log(peer, u, 0, "copy", "шаблон отменён");
      return { text: "↩ Готово, настройки беседы снова такие, как до шаблона.", kb: inline([[this.b("📋 Мои шаблоны", "l", peer)]]), priv: true };
    }
    const id = /^t\d{1,15}$/.test(s) ? Number(s.slice(1)) : 0;
    if (k === "s") {
      const code = [...crypto.getRandomValues(new Uint8Array(8))].map((x) => CODE[x % CODE.length]).join("");
      const t = await this.op<Row | null>(u, "share", { id, code });
      if (!t) throw new GameError("Такого шаблона уже нет.");
      return {
        text: [
          `🔗 Код шаблона «${t.name}»:`, t.code, "", "Другой админ напишет в своей беседе:", `«Эль, шаблон ${t.code}»`, "",
          "По коду передаются настройки, приветствие, прощание, запретные слова, доступ и роли. Заметки и автоответы не передаются.", "Код работает, пока жив шаблон.",
        ].join("\n"), kb: inline([[this.b("◀ Назад", "p", peer, { s })]]), priv: true,
      };
    }
    if (k === "d") return this.ask(peer, id, (await this.load(u, s)).name);
    if (k === "D") {
      const t = await this.op<Row | null>(u, "drop", { id });
      if (!t) throw new GameError("Такого шаблона уже нет.");
      return { text: `🗑 Шаблон «${t.name}» удалён.`, kb: inline([[this.b("📋 Мои шаблоны", "l", peer)]]), priv: true };
    }
    throw new GameError("Кнопка устарела.");
  }
}
