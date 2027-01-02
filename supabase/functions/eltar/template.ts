// Шаблоны настроек: сохранить, как настроена беседа, и поставить то же в другой. По частям, с просмотром и отменой.
// Не переносим никогда: правила (их каждая беседа пишет сама), людей, ранги, варны, баны и статистику.

import type { View } from "./bot.ts";
import { ChatModule, type Perms } from "./chat.ts";
import { ACCESS, plain } from "./chat2.ts";
import { GameError } from "./engine.ts";
import { plural } from "./foes.ts";
import { LISTEN, optNow, OPTS } from "./options.ts";
import { OWN_ROLES, ROLES } from "./person.ts";
import { isChat } from "./peers.ts";
import { type ChatExt, type ChatRow, DbError, type Store } from "./store.ts";
import { btn, type Button, inline, type Payload } from "./vk.ts";

export const TPL = { max: 5, name: 24, copyMs: 3_600_000, lines: 24, page: 6 };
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
  words: "d", lb: "d", fl: "d", raid: "d", np: "d", il: "d", nk: "d", card: "d", age: "d", aq: "d",
  act: "p", ld: "p", apl: "p", wmin: "p", dw: "p", sl: "p",
  letters: "f", weekly: "f", qd: "f", bdg: "f", say: "f", snow: "f", pal: "f", mra: "f", mt: "f", qq: "f", mus: "f", mem: "f", stk: "f", rpic: "f", rp18: "f",
  rpall: "f", rpnk: "f", rpb: "f", loose: "f", anon: "f", lv: "f", bg: "f", dl: "f", ai: "f", rep: "f", kbAll: "f", kbNo: "f",
  hi: "t", bye: "t", bt: "t",
  aliases: "r", off: "r", rnames: "r", roles: "r", ro: "r", lim: "r", pfx: "r", nm: "r",
  shut: 0, lq: 0, linked: 0, lblock: 0, lts: 0, inp: 0, wg: 0, fg: 0, vq: 0, cr: 0, pg: 0, kb: 0, fd: 0, own: 0, sc: 0, mr: 0, show: 0, nt: 0, inv: 0, su: 0,
  ait: 0, ub: 0, quiet: 0, told: 0, hh: 0, gone: 0, onl: 0, pl: 0, vqt: 0, gh: 0,
};
const size = (x: unknown) => Array.isArray(x) ? x.length : Object.keys((x ?? {}) as object).length;
const sorted = (x: unknown): unknown => x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a < b ? -1 : 1).map(([k, y]) => [k, sorted(y)])) : x;
const eq = (a: unknown, b: unknown) => JSON.stringify(sorted(a ?? null)) === JSON.stringify(sorted(b ?? null));
type Line = (a: ChatRow, b: ChatRow) => string;
const count = (k: keyof ChatExt): Line => (a, b) => size(a.ext?.[k]) === size(b.ext?.[k]) ? `${size(b.ext?.[k])}, другие` : `${size(a.ext?.[k])} → ${size(b.ext?.[k])}`;
const own = (f: (c: ChatRow) => [boolean, string | null | undefined]): Line => (a, b) => {
  const w = ([on, t]: [boolean, string | null | undefined]) => !on ? "выключено" : t ? "своё" : "обычное", x = w(f(a)), y = w(f(b));
  return `${x} → ${x === y ? "другое" : y}`;
};
const value = (k: "pfx" | "nm"): Line => (a, b) => `${a.ext?.[k] || "нет"} → ${b.ext?.[k] || "нет"}`;
const flag = (k: "qd" | "bdg", def: boolean): Line => (a, b) => { const w = (c: ChatRow) => (c.ext?.[k] ?? def) ? "есть" : "нет"; return `${w(a)} → ${w(b)}`; };
/**
 * Одна настройка, которую можно взять или оставить. k - что она меняет в беседе («act.l» - одно поле внутри), o - её страницы в пульте.
 * Связанное между собой (порог флуда и мут за него, лестница и число варнов) идёт вместе: по отдельности оно не работает.
 */
export interface Item { id: string; p: Part; k: string[]; o?: string[]; e?: string; b?: string; n?: string; line?: Line }
const opt = (p: Part, l: [string, string, ...string[]][]): Item[] => l.map(([o, k, ...more]) => ({ id: o.split(" ")[0], p, k: k.split(" "), o: o.split(" "), ...(more[0] ? { b: more[0] } : {}) }));
export const ITEMS: Item[] = [
  ...opt("d", [["links", "antilink lb"], ["mat", "antimat"], ["flood flmin", "antiflood fl"], ["bots", "antibots"]]),
  { id: "words", p: "d", k: ["words"], e: "🚫", b: "Слова", n: "Запретные слова", line: count("words") },
  ...opt("d", [["newp", "np"], ["raid", "raid"], ["invn", "il"], ["captcha", "captcha"], ["age agev agek", "age"], ["intro", "aq"], ["quiet", "nk"], ["card", "card"], ["leave", "leave_kick"]]),
  ...opt("p", [["warns ladder", "warn_limit ld"], ["wdays", "wmin"], ["actl", "act.l"], ["actm", "act.m"], ["actw", "act.w"], ["dw", "dw"], ["apl", "apl"], ["silent", "sl"]]),
  ...opt("f", [["kb", "kbAll kbNo"], ["calm", "loose"], ["weekly", "weekly"], ["lv", "lv"], ["bg", "bg"], ["anon", "anon"], ["mail", "letters"], ["rep", "rep"], ["ai", "ai"], ["dl", "dl"], ["quick", "qq"], ["say", "say"],
    ["mara", "mra"], ["pal", "pal"], ["music", "mus"], ["memes", "mem"], ["rpic", "rpic"], ["hot", "rp18"], ["bare", "rpb"], ["rpkb", "rpnk", "Кнопки РП"], ["rpall", "rpall"], ["term", "mt"], ["snow", "snow"], ["stk", "stk"]]),
  { id: "qd", p: "f", k: ["qd"], e: "🌅", b: "Вопр. дня", n: "Вопрос дня", line: flag("qd", false) },
  { id: "bdg", p: "f", k: ["bdg"], e: "🎂", b: "Рождения", n: "Поздравления с днём рождения", line: flag("bdg", true) },
  { id: "hi", p: "t", k: ["welcome", "hi"], e: "👋", b: "Встреча", n: "Приветствие", line: own((c) => [c.ext?.hi !== false, c.welcome]) },
  { id: "bye", p: "t", k: ["bye", "bt"], e: "🚪", b: "Прощание", n: "Прощание", line: own((c) => [c.ext?.bye !== false, c.ext?.bt]) },
  { id: "notes", p: "t", k: [], e: "📝", b: "Заметки", n: "Заметки" },
  { id: "trig", p: "t", k: [], e: "💬", b: "Ответы", n: "Автоответы" },
  {
    id: "acc", p: "r", k: ["access"], e: "🔐", b: "Команды", n: "Доступ к командам",
    line: (a, b) => {
      const l = Object.keys(ACCESS).filter((k) => (a.access?.[k] ?? ACCESS[k].d) !== (b.access?.[k] ?? ACCESS[k].d)).map((k) => `${ACCESS[k].name} ${a.access?.[k] ?? ACCESS[k].d} → ${b.access?.[k] ?? ACCESS[k].d}`);
      return l.length ? l.slice(0, 4).join(", ") + (l.length > 4 ? ` и ещё ${l.length - 4}` : "") : "как в шаблоне";
    },
  },
  { id: "ro", p: "r", k: ["ro", "roles"], e: "🎭", b: "Роли", n: "Свои роли", line: (a, b) => size(a.ext?.ro) === size(b.ext?.ro) ? "меняются права или значки" : `${size(a.ext?.ro)} → ${size(b.ext?.ro)}` },
  { id: "rn", p: "r", k: ["rnames"], e: "🏷", b: "Ранги", n: "Свои названия рангов", line: count("rnames") },
  { id: "off", p: "r", k: ["off"], e: "⛔", b: "Запреты", n: "Отключённые команды", line: count("off") },
  { id: "al", p: "r", k: ["aliases"], e: "🔀", b: "Алиасы", n: "Алиасы", line: count("aliases") },
  { id: "lim", p: "r", k: ["lim"], e: "⏳", b: "Лимиты", n: "Лимиты команд", line: count("lim") },
  { id: "pfx", p: "r", k: ["pfx"], e: "✳", b: "Префикс", n: "Префикс", line: value("pfx") },
  { id: "nm", p: "r", k: ["nm"], e: "🤖", b: "Имя бота", n: "Имя бота", line: value("nm") },
];
const short = (x: Item) => x.b ?? OPTS[x.o![0]].b;
const get = (c: ChatRow, k: string): unknown => { const [a, b] = k.split("."), v = a in COLS ? (c as any)[a] : (c.ext as any)?.[a]; return b ? v?.[b] : v; };
const bare = (v: unknown) => v === "" || (v && typeof v === "object" && !size(v)) ? null : v;
/** Что изменит настройка: строки для просмотра. Пусто - в беседе уже так. */
export function change(x: Item, a: ChatRow, b: ChatRow): string[] {
  const same = x.k.every((k) => eq(bare(get(a, k)), bare(get(b, k))));
  if (x.line) return same ? [] : [`${x.e} ${x.n}: ${x.line(a, b)}`];
  const l = (x.o ?? []).map((o) => OPTS[o]).filter((o) => optNow(o, a) !== optNow(o, b)).map((o) => `${o.e} ${o.n}: ${optNow(o, a)} → ${optNow(o, b)}`);
  if (x.id === "say" && a.ext?.say && !b.ext?.say) l.push("      запомненные фразы сотру, их не вернуть");
  return l.length || same || !x.k.length ? l : [`${OPTS[x.o![0]].e} ${OPTS[x.o![0]].n}: другое, как в шаблоне`];
}

// Что человек снял, едет в кнопке: по биту на настройку. h - отпечаток списка, чтобы кнопка прошлой версии не сняла чужое.
const HASH = [...ITEMS.map((x) => x.id).join()].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 46_656, 7).toString(36);
const pack = (skip: Set<string>): string => ITEMS.reduce((a, x, i) => skip.has(x.id) ? a | (1n << BigInt(i)) : a, 0n).toString(36);
function unpack(s: string): Set<string> {
  let n = 0n;
  for (const c of s.slice(0, 20)) { const d = parseInt(c, 36); if (Number.isNaN(d)) return new Set(); n = n * 36n + BigInt(d); }
  return new Set(ITEMS.filter((_, i) => n >> BigInt(i) & 1n).map((x) => x.id));
}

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

/** Что именно записать в беседу c: только выбранные настройки и только то, на что у человека есть права. */
export function patch(v: Snap, c: ChatRow, on: (id: string) => boolean, rank: number, can: (k: string) => boolean, now: number) {
  const cols: Record<string, unknown> = {}, ext: Record<string, any> = {};
  for (const x of ITEMS) {
    if (!on(x.id)) continue;
    for (const k of x.k) {
      const [a, b] = k.split(".");
      if (a in COLS) { if (a in v.cols) cols[a] = v.cols[a]; continue; }
      if (!(a in v.ext)) continue;
      if (!b) { ext[a] = structuredClone(v.ext[a]); continue; }
      const cur = { ...(ext[a] ?? (c.ext as any)?.[a] ?? {}) }, val = (v.ext[a] as any)?.[b];
      if (val === undefined) delete cur[b]; else cur[b] = val;
      ext[a] = Object.keys(cur).length ? cur : null;
    }
  }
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
  return { cols, ext, notes: on("notes") ? v.notes : [], trig: on("trig") ? v.trig : [] };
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

  /** Что изменится. skip - что человек снял; rows - все отличия шаблона от беседы, и снятые тоже. */
  private async plan(peer: number, u: number, s: string, skip: Set<string>) {
    const me = await this.c.need(peer, u, "settings"), t = await this.load(u, s), c = await this.st.chat(peer);
    const can = (k: string) => (me.access[k] ?? ACCESS[k]?.d ?? 2) <= me.rank, deny = !can("ranks"), cur = await this.state(peer);
    const has = new Set(cur.notes.map((x) => x.name)), hasT = new Set(cur.trig.map((x) => x.word)), now = this.c.clock();
    const notes = t.v.notes.filter((x) => !has.has(x.name)), trig = t.v.trig.filter((x) => !hasT.has(x.word));
    const make = (on: (id: string) => boolean) => {
      const p = patch({ ...t.v, notes, trig }, c, on, me.rank, can, now), next = { ...c, ...p.cols, ext: { ...(c.ext ?? {}), ...p.ext } } as ChatRow;
      // кнопки внизу появляются сообщением, поэтому отметку о них ставим сами
      if (on("kb") && !p.ext.kbNo) next.ext = { ...next.ext, kb: c.ext?.kb ?? 1 };
      return { p, next };
    };
    const allow = (id: string) => !(deny && ITEMS.find((x) => x.id === id)?.p === "r"), full = make(allow).next;
    const rows = ITEMS.filter((x) => allow(x.id)).map((x) => ({
      x, on: !skip.has(x.id),
      l: x.id === "notes" ? (notes.length ? [`📝 Заметки: добавлю ${notes.length}`] : []) : x.id === "trig" ? (trig.length ? [`💬 Автоответы: добавлю ${trig.length}`] : []) : change(x, c, full),
    })).filter((r) => r.l.length);
    const pick = new Set(rows.filter((r) => r.on).map((r) => r.x.id));
    return { t, c, deny, cur, rows, ...make((id) => pick.has(id)) };
  }

  private async preview(peer: number, u: number, s: string, skip = new Set<string>()): Promise<View> {
    const { t, deny, rows } = await this.plan(peer, u, s, skip), mine = /^t/.test(s), h = HASH;
    const on = rows.filter((r) => r.on), off = rows.filter((r) => !r.on), lines = on.flatMap((r) => r.l);
    const parts = ALL.map((k) => ({ k, l: rows.filter((r) => r.x.p === k) })).filter((p) => p.l.length).map(({ k, l }) => {
      const n = l.filter((r) => r.on).length, next = new Set(skip);
      for (const r of l) if (n) next.add(r.x.id); else next.delete(r.x.id);
      return this.b(`${n === l.length ? "✅" : n ? "➖" : "⬜"} ${PARTS[k].b.replace(/^\S+ /, "")}`, "p", peer, { s, x: pack(next), h });
    });
    if (rows.length > 1) parts.push(this.b("🎛 Точечно", "i", peer, { s, x: pack(skip), h }, "primary"));
    const kb: Button[][] = [];
    for (let i = 0; i < parts.length; i += 2) kb.push(parts.slice(i, i + 2));
    return {
      text: [
        `📋 Шаблон «${t.name}»`, "",
        ...(!rows.length ? ["Здесь уже всё так же, менять нечего."] : lines.length
          ? ["Что изменится в этой беседе:", "", ...lines.slice(0, TPL.lines), ...(lines.length > TPL.lines ? [`…и ещё ${lines.length - TPL.lines}, весь список в «🎛 Точечно»`] : [])] : ["Всё снято. Отметьте, что поставить."]),
        ...(off.length ? ["", `▫ Не ставлю: ${off.map((r) => short(r.x).toLowerCase()).join(", ")}`] : []),
        "", "Не изменятся: правила, участники, их ранги и наказания.", ...(deny ? ["Доступ и роли меняет тот, кто выдаёт ранги."] : []),
        ...(rows.length > 1 ? ["", "Снимайте целыми разделами или по одному: «🎛 Точечно»."] : []),
      ].join("\n"),
      kb: inline([
        ...kb, ...(on.length ? [[this.b("✅ Применить", "a", peer, { s, x: pack(skip), h }, "positive")]] : []),
        ...(mine ? [[this.b("🔗 Код", "s", peer, { s }), this.b("🗑", "d", peer, { s }), this.b("◀ Назад", "l", peer)]] : []),
      ]), priv: true,
    };
  }

  /** Каждая настройка отдельной кнопкой. Показываем только то, что отличается. */
  private async pick(peer: number, u: number, s: string, skip: Set<string>, page: number): Promise<View> {
    const { t, rows } = await this.plan(peer, u, s, skip), n = Math.max(1, Math.ceil(rows.length / TPL.page)), i = Math.max(0, Math.min(n - 1, page || 0)), h = HASH, x = pack(skip);
    if (!rows.length) return this.preview(peer, u, s, skip);
    const l = rows.slice(i * TPL.page, (i + 1) * TPL.page), kb: Button[][] = [];
    const bs = l.map((r) => {
      const next = new Set(skip);
      if (r.on) next.add(r.x.id); else next.delete(r.x.id);
      return this.b(`${r.on ? "✅" : "⬜"} ${short(r.x)}`, "i", peer, { s, x: pack(next), h, i }, r.on ? "positive" : "secondary");
    });
    for (let j = 0; j < bs.length; j += 2) kb.push(bs.slice(j, j + 2));
    if (n > 1) kb.push([this.b("◀", "i", peer, { s, x, h, i: (i + n - 1) % n }), this.b("▶", "i", peer, { s, x, h, i: (i + 1) % n })]);
    return {
      text: [
        `🎛 «${t.name}»: что ставить`, `Отмечено ${rows.filter((r) => r.on).length} из ${rows.length}${n > 1 ? `, страница ${i + 1} из ${n}` : ""}`, "",
        ...l.flatMap((r) => [`${r.on ? "✅" : "⬜"} ${r.l[0]}`, ...r.l.slice(1).map((y) => `      ${y.trim()}`)]), "", "Нажмите на настройку, чтобы снять или вернуть галочку.",
      ].join("\n"),
      kb: inline([...kb, [this.b("✅ К итогу", "p", peer, { s, x, h }, "primary")]]), priv: true,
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

  /** Что должно случиться вместе с настройкой, как если бы её поменяли в пульте. */
  private effects = async (peer: number, a: ChatRow, b: ChatRow) => {
    if (optNow(OPTS.kb, a) !== optNow(OPTS.kb, b)) {
      const v = await this.c.setBottom(peer, b.ext?.kbNo || !b.ext?.kb ? "off" : b.ext.kbAll ? "all" : "four");
      await this.c.say(peer, v.text, false, v.kb);
    }
    if ((a.ext?.mt ?? 0) !== (b.ext?.mt ?? 0)) await this.st.wedTerm(peer, b.ext?.mt ?? 0);
    if (a.ext?.say && !b.ext?.say) await this.st.phrasesDrop(peer);
    if (!a.ext?.say && b.ext?.say) await this.c.say(peer, LISTEN);
  };

  private async apply(peer: number, u: number, s: string, skip: Set<string>): Promise<View> {
    const { t, c, p, next, rows: all, cur } = await this.plan(peer, u, s, skip), n = all.filter((r) => r.on).length, off = all.filter((r) => !r.on);
    if (!n) throw new GameError("Здесь уже всё так же, менять нечего.");
    const now = this.c.clock();
    const r = await this.st.tpl<{ notes: number; trig: number }>("c_tpl_apply", {
      p_peer: peer, p_cols: p.cols, p_ext: p.ext, p_notes: p.notes, p_trig: p.trig, p_by: u, p_now: new Date(now).toISOString(),
    });
    await this.c.extra.setExt(peer, {}); // память о беседе обновится
    await this.effects(peer, c, next).catch((e) => console.error("tpl effects", e));
    if (s === "k" && !off.length) await this.st.kvSet(`cpy:${u}`, "");
    this.c.log(peer, u, 0, "copy", `шаблон «${t.name}»`);
    const m = this.missing(peer, await this.st.chat(peer), cur, t.v.jobs), rows: Button[][] = [];
    for (let i = 0; i < m.kb.length; i += 2) rows.push(m.kb.slice(i, i + 2));
    return {
      text: [
        `✅ Шаблон «${t.name}» поставлен`, "", `Изменено настроек: ${n}`, ...(r.notes ? [`📝 Заметок добавлено: ${r.notes}`] : []), ...(r.trig ? [`💬 Автоответов добавлено: ${r.trig}`] : []), "",
        ...(off.length ? [`▫ Оставлено как было: ${off.map((r) => short(r.x).toLowerCase()).join(", ")}`, "Передумаете: откройте шаблон ещё раз, покажу только это.", ""] : []),
        ...(m.lines.length ? ["Не перенеслось и в этой беседе ещё пусто:", "", ...m.lines, "", ...(m.kb.length ? ["Заполнить можно прямо сейчас, кнопками ниже."] : [])] : ["Остальное в беседе уже заполнено."]),
        "Вернуть как было можно в течение суток.",
      ].join("\n"),
      kb: inline([...rows, [this.b("↩ Вернуть как было", "u", peer, { n: now }, "negative")]]), priv: true,
    };
  }

  async press(u: number, peer: number, p: Payload): Promise<View> {
    if (!isChat(peer)) throw new GameError("Шаблоны открываются из беседы: «Эль, мои шаблоны».");
    const k = String(p.k ?? ""), s = String(p.s ?? ""), skip = unpack(String(p.x ?? "0"));
    await this.c.need(peer, u, "settings");
    if (k === "l") return this.list(peer, u);
    if (k === "n") return this.save(peer, u, "");
    if (p.g || p.h && p.h !== HASH) throw new GameError("Эта кнопка уже не работает. Откройте шаблон ещё раз: «мои шаблоны».");
    if (k === "p") return this.preview(peer, u, s, skip);
    if (k === "i") return this.pick(peer, u, s, skip, Number(p.i));
    if (k === "a") return this.apply(peer, u, s, skip);
    if (k === "u") {
      const was = await this.st.chat(peer);
      if (!(await this.st.tpl<boolean>("c_tpl_undo", { p_peer: peer, p_at: new Date(Number(p.n) || 0).toISOString(), p_now: new Date(this.c.clock()).toISOString() }))) throw new GameError("Вернуть уже нельзя: прошли сутки или настройки вернули раньше.");
      await this.c.extra.setExt(peer, {});
      await this.effects(peer, was, await this.st.chat(peer)).catch((e) => console.error("tpl effects", e));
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
    throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
  }
}
