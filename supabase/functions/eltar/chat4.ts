// Пульт настроек беседы на нижних кнопках в ЛИЧКЕ админа: готовые наборы, разделы (options.ts), тексты, доступ, списки.
// В ВК нижние кнопки беседы общие для всех участников, поэтому в самой беседе им не место: там только игры.
// Кнопка помнит беседу (c), права проверяются на каждое нажатие. Тексты вводятся следующим сообщением в личке.

import { GameError } from "./engine.ts";
import { ChatRow, Store } from "./store.ts";
import { btn, Button, HIDE_KB, Keyboard, persistent } from "./vk.ts";
import type { IncomingMessage, View } from "./bot.ts";
import { ChatModule } from "./chat.ts";
import { ACCESS, RANK_EMOJI } from "./chat2.ts";
import { Opt, optAll, optNow, optOpen, optOn, OPTS, optsOf, PRESETS, SECTIONS, CHECKS, checkMiss } from "./options.ts";
import { findRole, OWN_ROLES, parseRole, ROLE_KEYS, roleKeys, ROLES, rolesOf } from "./person.ts";

const INPUT_MS = 5 * 60_000;
type Color = "secondary" | "positive" | "negative" | "primary";

/** Что ждём следующим сообщением: подсказка и команда, в которую превратится текст. */
const INPUTS: Record<string, { ask: string; cmd: (t: string) => string }> = {
  welcome: { ask: "👋 Напишите следующим сообщением текст приветствия. {имя} заменится на новичка.", cmd: (t) => `приветствие ${t}` },
  bye: { ask: "🚪 Напишите следующим сообщением текст прощания. {имя} заменится на имя, {дней} на срок в беседе.", cmd: (t) => `прощание ${t}` },
  rules: { ask: "📜 Напишите следующим сообщением правила беседы (можно в несколько строк).", cmd: (t) => `правила ${t}` },
  word: { ask: "🚫 Напишите слово, которое нужно запретить. Целым словом: начните с «!» (например, «!кот»).", cmd: (t) => t.startsWith("!") ? `запретить точное слово ${t.slice(1)}` : `запретить слово ${t}` },
  unword: { ask: "✅ Напишите слово, которое снова можно писать.", cmd: (t) => `разрешить слово ${t.replace(/^!/, "")}` },
  off: { ask: "🚫 Напишите команду, которую отключить (например, «рулетка»).", cmd: (t) => `отключить команду ${t}` },
  on: { ask: "✅ Напишите команду, которую снова включить.", cmd: (t) => `включить команду ${t}` },
  alias: { ask: "🔀 Напишите алиас в виде «ку = кто я»: слева новое слово, справа команда.", cmd: (t) => `алиас ${t}` },
  ladder: { ask: "📶 Напишите по слову на каждый варн. Например: «1ч 1д бан».\n\nМожно: срок мута, «нет», «кик», «бан».", cmd: (t) => `лестница ${t}` },
  silent: { ask: "⏳ Раз в сколько дней искать молчунов? Напишите число, например «10».", cmd: (t) => `автокик молчунов ${parseInt(t, 10) || "?"}` },
  age: { ask: "🎙 Сколько часов ждать возраст? Напишите число, например «6».", cmd: (t) => `возраст спрашивать ${parseInt(t, 10) || "?"}` },
};

/** Куда вернуться после ввода: страница пульта. */
const INPUT_PAGE: Record<string, string> = { welcome: "txt", bye: "txt", rules: "txt", ladder: "s:pun", silent: "s:pun", age: "s:door" };
/** Кнопки прежнего пульта: он ещё висит в чьей-то личке. */
const OLD: Record<string, string> = {
  "t:antilink": "links", "t:antimat": "mat", "t:antiflood": "flood", "t:captcha": "captcha", "t:antibots": "bots", "t:leave_kick": "leave", "t:rating": "rating",
  anon: "anon", sR: "raid", sQ: "calm", mail: "mail", "nw:card": "card",
};

/** Команды, доступ к которым меняется прямо с кнопок (по кругу 1 → свой ранг). */
const ACC_KEYS = ["mute", "warn", "kick", "ban", "clean", "pin", "call", "invite", "notes", "trig", "rename", "award"];
const ACC_LABEL: Record<string, string> = {
  mute: "🔇 Мут", warn: "⚠ Варн", kick: "👢 Кик", ban: "⛔ Бан", clean: "🧹 Чистка", pin: "📌 Закреп",
  call: "📣 Созыв", invite: "🔗 Ссылка", notes: "📝 Заметки", trig: "🔁 Триггеры", rename: "✏ Название", award: "🏅 Награды",
};

const ROLE_LABEL: Record<string, string> = {
  text: "Тексты", notes: "Заметки", trig: "Триггеры", pin: "Закреп", call: "Созыв", event: "Ивенты", award: "Награды", bank: "Казна", invite: "Ссылка", rename: "Название", announce: "Объявления", clean: "Чистка",
};

const ownNames = (c: ChatRow) => Object.values(c.ext?.ro ?? {}).map((r) => r.n).join(", ");

export class ChatPanel {
  /** Сообщение в саму беседу: только им меняются её нижние кнопки. */
  say: (peer: number, v: View) => Promise<unknown> = () => Promise.resolve();
  /** Итог настройки: новый заменяет прошлый. */
  post: (peer: number, v: View) => Promise<unknown> = (peer, v) => this.say(peer, v);

  constructor(private c: ChatModule, private store: Store) {}

  /** Кнопка пульта ли это (в беседе такие остались только на старой клавиатуре). */
  static isKey(key: string): boolean {
    return ["set", "fine", "txt", "acc", "more", "main", "w+", "w-", "mail", "kb", "anon", "sR", "sQ", "rl", "pr", "ch"].includes(key) || /^(cf|re|rd|t|in|del|show|a|l|nw|kb|rl|rk|s|o|v|p):/.test(key);
  }

  /** Записать в кнопки, какой беседой они управляют. */
  private bind(v: View, peer: number): View {
    const kb = v.kb as Keyboard | undefined;
    for (const b of kb?.buttons.flat() ?? []) {
      const a = b.action as { payload?: string };
      if (a.payload) a.payload = JSON.stringify({ ...JSON.parse(a.payload), c: peer });
    }
    return v;
  }

  /** Что из настроек касается всех участников: по строке на каждую. */
  private async state(peer: number): Promise<Record<string, string>> {
    const c = await this.store.chat(peer);
    return {
      ...Object.fromEntries(Object.entries(OPTS).filter(([k]) => k !== "kb").map(([k, o]) => [k, `${o.e} ${o.n}: ${optNow(o, c)}`])), // о кнопках внизу беседа уже узнала
      rules: c.rules ? "📜 Обновились правила: «Эль, правила»" : "📜 Правил больше нет",
      hi: c.ext?.hi === false ? "👋 Новичков больше не встречаю" : "👋 Встречаю новичков",
      bye: c.ext?.bye === false ? "🚪 С вышедшими больше не прощаюсь" : "🚪 Прощаюсь с теми, кто вышел",
      rulesText: c.rules ?? "",
      roles: `🎭 Свои роли: ${ownNames(c) || "нет"}`,
    };
  }

  /** Пульт открыли: запоминаем, как было, чтобы в конце рассказать беседе только о переменах. */
  async begin(u: number, peer: number): Promise<void> {
    await this.store.kvSet(`panel0:${u}`, JSON.stringify({ peer, was: await this.state(peer) }));
  }

  /** Настройка закончена: в беседу уходит один итог. true - было о чём сказать. */
  private async report(u: number, peer: number): Promise<boolean> {
    const raw = await this.store.kvGet(`panel0:${u}`);
    if (!raw) return false;
    await this.store.kvSet(`panel0:${u}`, "");
    const x = JSON.parse(raw) as { peer: number; was: Record<string, string> };
    if (x.peer !== peer) return false;
    await this.c.need(peer, u, "settings");
    const now = await this.state(peer), c = await this.store.chat(peer);
    const lines = Object.keys(now).filter((k) => k !== "rulesText" && (now[k] !== x.was[k] || (k === "rules" && now.rulesText !== x.was.rulesText)) && !(k === "roles" && x.was.roles === undefined)).map((k) => OPTS[k] ? `${OPTS[k].e} ${OPTS[k].n}: ${optOpen(k, c)}` : now[k]);
    if (!lines.length) return false;
    await this.post(peer, { text: ["⚙ Настройки беседы обновлены", "", ...lines, "", "━━━━━━━━━━━━", "📋 Всё, что сейчас настроено", ...this.list(c)].join("\n"), card: "opts", fresh: true });
    return true;
  }

  private list(c: ChatRow): string[] {
    const own = ownNames(c), off = c.ext?.off?.length ?? 0, words = c.ext?.words?.length ?? 0;
    return [
      ...optAll(c), "", "📝 Тексты и доступ", `📜 Правила: ${c.rules ? "есть, «Эль, правила»" : "не заданы"}`, `👋 Приветствие: ${c.ext?.hi === false ? "выключено" : c.welcome ? "своё" : "обычное"}`,
      `🚪 Прощание: ${c.ext?.bye === false ? "выключено" : c.ext?.bt ? "своё" : "обычное"}`, ...(words ? [`🚫 Запретных слов: ${words}`] : []), ...(off ? [`⛔ Отключённых команд: ${off}`] : []), ...(own ? [`🎭 Свои роли: ${own}`] : []),
    ];
  }
  /** «все настройки»: то же самое в любой момент. */
  async all(peer: number): Promise<string> {
    return ["📋 Настройки беседы", ...this.list(await this.store.chat(peer)), "", "Меняют админы: «Эль, настройки»."].join("\n");
  }

  private setInput(u: number, v: { peer: number; k: string; at: number; r?: string } | null): Promise<unknown> {
    return this.store.kvSet(`panel:${u}`, v ? JSON.stringify(v) : "");
  }

  private async getInput(u: number): Promise<{ peer: number; k: string; at: number; i?: number; r?: string } | null> {
    const raw = await this.store.kvGet(`panel:${u}`);
    return raw ? JSON.parse(raw) : null;
  }

  private k(label: string, key: string, color: Color = "secondary"): Button {
    return btn.cb(label, { a: "ck", k: key }, color);
  }

  private back(to: "set" | "fine" | "main" = "set"): Button[] {
    const done = this.k("✅ Готово", "main", "primary");
    return to === "main" ? [done] : [this.k("⬅ Назад", to), done];
  }

  // ---------- пульты ----------

  /** Точная настройка: все разделы. */
  private fineKb(): Keyboard {
    const x = (k: string) => this.k(SECTIONS[k].b, `s:${k}`);
    return persistent([
      [x("def"), x("pun")],
      [x("door"), x("fun")],
      [x("rp"), x("live")],
      [this.k("🔐 Доступ", "acc"), this.k("🧰 Ещё", "more")],
      this.back(),
    ]);
  }

  /** Первый экран: три пути, от быстрого к подробному. */
  private startKb(): Keyboard {
    return persistent([
      [this.k("⚡ Готовый набор", "pr", "positive")],
      [this.k("🩺 Проверка", "ch"), this.k("📝 Тексты", "txt")],
      [this.k("🎛 Точная настройка", "fine")],
      this.back("main"),
    ]);
  }

  /** Раздел: по кнопке на настройку. */
  private secKb(s: string, c: ChatRow): Keyboard {
    const b = optsOf(s).map(([id, o]) => this.k(`${o.always ? o.e : optOn(o, c) ? "✅" : "❌"} ${o.b}`, `o:${id}`, !o.always && optOn(o, c) ? "positive" : "secondary"));
    const rows: Button[][] = [];
    for (let i = 0; i < b.length; i += 2) rows.push(b.slice(i, i + 2));
    if (b.length > 8 && b.length % 2) rows.at(-1)!.push(...this.back("fine")); // нижних рядов не больше пяти
    else rows.push(this.back("fine"));
    return persistent(rows);
  }

  /** Настройка с несколькими вариантами: что это и из чего выбрать. */
  private optPage(id: string, c: ChatRow, note = ""): View {
    const o = OPTS[id], rows: Button[][] = [];
    const b = o.v.map(([v, l], i) => this.k(`${o.is(c, v) ? "✅ " : ""}${o.plain ? l : i + 1}`, `v:${id}:${v}`, o.is(c, v) ? "positive" : "secondary"));
    for (let i = 0; i < b.length; i += 3) rows.push(b.slice(i, i + 3));
    const known = o.v.some(([v]) => o.is(c, v));
    return {
      text: [...(note ? [note, ""] : []), `${o.e} ${o.n}`, "", o.why, "", ...(o.more?.(c) ?? []), ...(o.plain ? [] : o.v.map(([v, l], i) => `${i + 1}\ufe0f\u20e3 ${l}${o.is(c, v) ? " ✅" : ""}`)), ...(known || o.more ? [] : ["", `Сейчас: ${optNow(o, c)}`])].join("\n"),
      kb: persistent([...rows, ...(o.own ? [[this.k("✏ Свой вариант", `in:${o.own}`)]] : []), [this.k("⬅ Назад", `s:${o.s}`), this.k("✅ Готово", "main", "primary")]]),
    };
  }

  /** Применить вариант; отмеченный второй раз не трогаем. */
  async setOpt(u: number, peer: number, id: string, v: string): Promise<ChatRow> {
    await OPTS[id].set({ peer, u, c: await this.store.chat(peer), chat: this.c, store: this.store, say: this.say }, v);
    return this.store.chat(peer);
  }

  /** Включить или выключить одним нажатием. */
  private async flip(u: number, peer: number, id: string): Promise<View> {
    const o = OPTS[id], c0 = await this.store.chat(peer), c = await this.setOpt(u, peer, id, optOn(o, c0) ? o.v[0][0] : o.def ?? o.v[1][0]);
    return { text: this.done(o, c), kb: this.secKb(o.s, c) };
  }
  private done(o: Opt, c: ChatRow): string {
    const need = !c.bot_admin && ["def", "pun", "door"].includes(o.s);
    return `${o.e} ${o.n}: ${optNow(o, c)}${need ? "\n\n⚠ Сработает, когда назначите меня администратором беседы." : ""}`;
  }

  /** Проверка: чего не хватает, и кнопка, которая это сразу включает. */
  private async check(peer: number, note = ""): Promise<View> {
    let c = await this.store.chat(peer);
    if (!c.bot_admin) { await this.c.refreshAdmins(peer).catch((e) => console.error("check", e)); c = await this.store.chat(peer); }
    const miss = checkMiss(c), all = CHECKS.length + 2, ok = all - miss.length - (c.bot_admin ? 0 : 1) - (c.rules ? 0 : 1);
    const lines = [
      ...(c.bot_admin ? [] : ["❗ Я не администратор беседы", "      без этого не могу удалять, мутить и исключать", "      участники беседы → моё имя → «Назначить администратором»"]),
      ...miss.flatMap((id) => [`❗ ${OPTS[id].n}: ${optNow(OPTS[id], c)}`, `      ${OPTS[id].why}`]),
      ...(c.rules ? [] : ["❗ Правила не написаны", "      новичку нечего прочитать, а спорить с модератором проще"]),
    ];
    const b = [...miss.map((id) => this.k(`✅ ${OPTS[id].b}`, `cf:${id}`, "positive")), ...(c.rules ? [] : [this.k("✏ Правила", "in:rules", "positive")]), ...(c.bot_admin ? [] : [this.k("🔄 Права выдал", "ch")])];
    const rows: Button[][] = [];
    for (let i = 0; i < b.length; i += 3) rows.push(b.slice(i, i + 3));
    return {
      text: [...(note ? [note, ""] : []), `🩺 Проверка беседы: ${ok} из ${all}`, "", ...(lines.length ? [...lines, "", "Кнопка внизу сразу включает нужное."] : ["Всё главное настроено, беседа под присмотром."]), "", "По желанию: капча, возраст новичка, чистка молчунов, новые страницы. Они в разделах «Вход», «Наказания» и «Защита»."].join("\n"),
      kb: persistent([...rows, ...(miss.length > 1 ? [[this.k("✨ Включить всё сразу", "cf:all", "primary")]] : []), this.back()]),
    };
  }

  private presets(): View {
    return {
      text: ["⚡ Готовые наборы", "", "Одно нажатие, и беседа настроена. Потом любую мелочь поменяете в разделах.", "", ...Object.values(PRESETS).flatMap((p) => [p.b, ...p.what.map((w) => `      ${w}`), ""]), "Тексты, баны, ранги и запретные слова не меняются.", "", "📋 Мои шаблоны: сохранить настройки этой беседы и поставить их в другой."].join("\n"),
      kb: persistent([...[["ord", "fun"], ["talk", "all"]].map((r) => r.map((k) => this.k(PRESETS[k].b, `p:${k}`))), [btn.cb("📋 Мои шаблоны", { a: "tpl", k: "l" }, "primary")], this.back()]),
    };
  }

  private txtKb(c: ChatRow): Keyboard {
    return persistent([
      [this.k(`👋 ${c.ext?.hi !== false ? "✅" : "❌"}`, "show:welcome"), this.k("✏ Приветствие", "in:welcome", "positive"), this.k("🗑", "del:welcome", "negative")],
      [this.k(`📜 ${c.rules ? "✅" : "❌"}`, "show:rules"), this.k("✏ Правила", "in:rules", "positive"), this.k("🗑", "del:rules", "negative")],
      [this.k(`🚪 ${c.ext?.bye !== false ? "✅" : "❌"}`, "show:bye"), this.k("✏ Прощание", "in:bye", "positive"), this.k("🗑", "del:bye", "negative")],
      this.back(),
    ]);
  }

  private async accKb(c: ChatRow): Promise<Keyboard> {
    const acc = c.access ?? {};
    const rows: Button[][] = [];
    for (let i = 0; i < ACC_KEYS.length; i += 3) {
      rows.push(ACC_KEYS.slice(i, i + 3).map((key) => {
        const n = acc[key] ?? ACCESS[key].d;
        return this.k(`${ACC_LABEL[key]}: ${n}`, `a:${key}`, acc[key] !== undefined && acc[key] !== ACCESS[key].d ? "primary" : "secondary");
      }));
    }
    return persistent([...rows, [this.k("🎭 Роли", "rl"), ...this.back("fine")]]);
  }

  /** Роли: что входит в каждую. Наказаний среди прав нет. */
  private async rolePage(peer: number, id: string, note = "", edit = false): Promise<View> {
    const ext = (await this.store.chat(peer)).ext, own = ext?.roles, all = rolesOf(ext), r = all[id], mine = Object.keys(all).filter((k) => !ROLES[k]);
    if (!r) {
      const line = (k: string, i = 0) => [`${i ? `${i}. ` : ""}${all[k].b} ${all[k].n}`, ...(roleKeys(k, own).map((y) => `      ${ACCESS[y]?.what ?? y}`)), ...(roleKeys(k, own).length ? [] : ["      прав нет, просто звание"]), ""];
      const nums = mine.map((k, i) => this.k(`${i + 1}`, `rl:${k}`));
      return {
        text: [...(note ? [note, ""] : []), "🎭 Роли беседы", "", ...Object.keys(ROLES).flatMap((k) => line(k)), ...(mine.length ? ["Свои:", "", ...mine.flatMap((k, i) => line(k, i + 1))] : []), "Выдать в беседе ответом: «роль редактор».", `Нажмите роль${mine.length ? " или номер своей" : ""}, чтобы поменять права.`].join("\n"),
        kb: persistent([Object.keys(ROLES).map((k) => this.k(all[k].n.length > 8 ? all[k].b : all[k].n, `rl:${k}`)), ...(nums.length ? [nums.slice(0, 5)] : []), ...(nums.length > 5 ? [nums.slice(5)] : []),
          ...(mine.length < OWN_ROLES ? [[this.k("➕ Новая роль", "in:role", "positive")]] : []), [this.k("⬅ Назад", "acc"), this.k("✅ Готово", "main", "primary")]]),
      };
    }
    if (edit) {
      return {
        text: note || `${r.b} ${r.n}\n\n${ROLES[id] ? "Обычную роль можно назвать по-своему." : "Удалите роль, и она пропадёт у всех, кому её дали."}`,
        kb: persistent([[this.k("✏ Название и значок", `in:role:${id}`, "positive")], [ROLES[id] ? this.k("↩ Обычное имя", `rd:${id}`) : this.k("🗑 Удалить роль", `rd:${id}`, "negative")], [this.k("⬅ Назад", `rl:${id}`), this.k("✅ Готово", "main", "primary")]]),
      };
    }
    const has = roleKeys(id, own), rows: Button[][] = [];
    for (let i = 0; i < ROLE_KEYS.length; i += 3) rows.push(ROLE_KEYS.slice(i, i + 3).map((k) => this.k(`${has.includes(k) ? "✅" : "❌"} ${ROLE_LABEL[k]}`, `rk:${id}:${k}`, has.includes(k) ? "positive" : "secondary")));
    return { text: note || `${r.b} ${r.n}\n\n✅ может, ❌ не может. Нажмите, чтобы поменять.`, kb: persistent([...rows, [this.k("⬅", "rl"), this.k("✏ Имя", `re:${id}`), this.k("✅ Готово", "main", "primary")]]) };
  }

  /** Новая роль или новое имя: права отмечают кнопками на следующем экране. */
  private async saveRole(u: number, peer: number, id: string, text: string): Promise<View> {
    await this.c.need(peer, u, "ranks");
    const x = (await this.store.chat(peer)).ext, all = rolesOf(x), r = parseRole(text), same = findRole(all, r.n);
    if (same && same !== id) throw new GameError(`Роль «${all[same].n}» уже есть.`);
    if (id && !all[id]) throw new GameError("Такой роли уже нет.");
    if (!id && Object.keys(all).filter((k) => !ROLES[k]).length >= OWN_ROLES) throw new GameError(`Своих ролей может быть до ${OWN_ROLES}. Удалите лишнюю.`);
    const key = id || `c${Date.now().toString(36)}`; // номер не повторяется: старая роль не вернётся людям под новым именем
    await this.c.extra.setExt(peer, { ro: { ...(x?.ro ?? {}), [key]: r } });
    this.c.log(peer, u, 0, "access", `роль «${r.n}»: ${id ? "новое имя" : "создана"}`);
    return this.rolePage(peer, key, id ? `✅ Теперь это ${r.b} ${r.n}.` : `✅ Роль ${r.b} ${r.n} создана.\n\nОтметьте, что ей можно. Выдать в беседе: ответом «роль ${r.n.toLowerCase()}».`);
  }

  private moreKb(c: ChatRow, u: number): Keyboard {
    const ext = c.ext ?? {}, dm = !!ext.linked?.includes(u);
    return persistent([
      [this.k("📋 Журнал", "l:журнал"), this.k("⛔ Баны", "l:банлист"), this.k("🔇 Муты", "l:мутлист")],
      [this.k(`🚫 Слова ${ext.words?.length ?? 0}`, "l:запреты"), this.k("➕ Слово", "in:word", "negative"), this.k("➖ Слово", "in:unword", "positive")],
      [this.k(`⛔ Команды ${ext.off?.length ?? 0}`, "l:отключенные команды"), this.k("➕ Откл.", "in:off", "negative"), this.k("➖ Вкл.", "in:on", "positive")],
      [this.k(`🔀 Алиасы ${Object.keys(ext.aliases ?? {}).length}`, "l:алиасы"), this.k("➕ Алиас", "in:alias", "positive"), btn.cb("🚚 Переезд", { a: "mv", k: "go" })],
      [this.k(`${dm ? "✅" : "❌"} Личка`, dm ? "l:отвязать" : "l:привязать", dm ? "positive" : "secondary"), ...this.back("fine")],
    ]);
  }

  /** Короткий ответ на нажатие: только итог и обновлённые кнопки страницы. */
  private async short(peer: number, u: number, page: string, note: string): Promise<View> {
    const c = await this.store.chat(peer);
    const kb = page === "txt" ? this.txtKb(c) : page === "acc" ? await this.accKb(c) : page === "more" ? this.moreKb(c, u) : page.startsWith("s:") ? this.secKb(page.slice(2), c) : page === "fine" ? this.fineKb() : this.startKb();
    return { text: note, kb };
  }

  private async page(peer: number, u: number, page: string): Promise<View> {
    const c = await this.store.chat(peer);
    if (page === "txt") {
      return {
        text: `📝 Тексты беседы\n\n👋 Приветствие: ${c.ext?.hi === false ? "выключено" : c.welcome ? "своё" : "обычное"}\n🚪 Прощание: ${c.ext?.bye === false ? "выключено" : c.ext?.bt ? "своё" : "обычное"}\n📜 Правила: ${c.rules ? "заданы" : "нет"}\n\n✏ прислать свой текст, 🗑 выключить, ❌ включить снова.`,
        kb: this.txtKb(c),
      };
    }
    if (page === "acc") {
      const acc = c.access ?? {};
      return {
        text: [
          `🔐 Доступ к командам`,
          "Число на кнопке: с какого ранга доступна команда. Нажатие: +1 по кругу (до вашего ранга).",
          "",
          ...ACC_KEYS.map((key) => {
            const n = acc[key] ?? ACCESS[key].d;
            return `${RANK_EMOJI[n]} ${n}: ${ACCESS[key].what}`;
          }),
          "",
          "Остальное: «доступ кик 3». Ранги: «ранги».",
        ].join("\n"),
        kb: await this.accKb(c),
      };
    }
    if (page === "more") {
      return {
        text: `🧰 Ещё настройки\n\nСписки, запретные слова, отключённые команды и алиасы.\n\n🚚 Переезд: перенести баны, варны и ранги из старого бота\n🔔 Личка: присылать вам каждое наказание\n🛡 Кто в составе: «Эль, состав» в беседе`,
        kb: this.moreKb(c, u),
      };
    }
    const x = SECTIONS[page.slice(2)];
    if (page.startsWith("s:") && x) {
      return {
        text: [x.t, "", x.about, "", ...optsOf(page.slice(2)).map(([, o]) => `${o.e} ${o.n}: ${optNow(o, c)}`), "", "Нажмите кнопку, чтобы поменять."].join("\n"),
        kb: this.secKb(page.slice(2), c),
      };
    }
    const on = (k: string) => optsOf(k).filter(([, o]) => !o.always && optOn(o, c)), name = c.title ? ` «${ChatModule.safeTitle(c.title)}»` : "";
    if (page === "fine") {
      const brief = (k: string) => on(k).map(([, o]) => o.b.toLowerCase()).join(", ") || "всё выключено";
      return {
        text: [`🎛 Точная настройка беседы${name}`, "", ...Object.keys(SECTIONS).flatMap((k) => [SECTIONS[k].t, `      ${brief(k)}`]), "", "🔐 Доступ: кому какие команды", "🧰 Ещё: журнал, баны, запретные слова, алиасы"].join("\n"),
        kb: this.fineKb(),
      };
    }
    const miss = checkMiss(c).length + (c.rules ? 0 : 1);
    return {
      text: [
        `⚙ Настройки беседы${name}`, "",
        ...(c.bot_admin ? [] : ["⚠ Я не администратор беседы: удалять и исключать пока не смогу.", ""]),
        "⚡ Готовый набор", "      всё нужное одним нажатием, начните с него", "",
        "🩺 Проверка", miss ? `      есть что добавить: ${miss}` : "      всё важное уже включено", "",
        "🎛 Точная настройка", "      каждая мелочь по разделам", "",
        "В беседе этого никто не видит. Закончите: «✅ Готово», и туда уйдёт одно сообщение с итогом.",
      ].join("\n"),
      kb: this.startKb(),
    };
  }

  // ---------- нажатия ----------

  /** Нажатие кнопки пульта. exit - выйти: вернуть игровую клавиатуру должен бот. */
  async press(u: number, peer: number, key: string): Promise<View & { exit?: boolean }> {
    if (key === "main") {
      await this.setInput(u, null);
      const told = await this.report(u, peer).catch((e) => (console.error("panel report", e), false));
      return { text: told ? "✅ Готово. Итог отправил в беседу." : "🏠 Настройки закрыты.", kb: HIDE_KB, exit: true };
    }
    if (!ChatPanel.isKey(key)) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    return this.bind(await this.act(u, peer, key), peer);
  }

  private async act(u: number, peer: number, key: string): Promise<View> {
    const m = { from_id: u, peer_id: peer } as IncomingMessage;
    const me = await this.c.perms(peer, u);
    await this.c.need(peer, u, "settings");
    const c0 = await this.store.chat(peer);

    // любая другая кнопка отменяет ожидание текста
    if (!key.startsWith("in:") && (await this.getInput(u))) await this.setInput(u, null);
    if (["set", "fine", "txt", "acc", "more"].includes(key) || SECTIONS[key.slice(2)] && key.startsWith("s:")) return this.page(peer, u, key);
    if (key === "pr") return this.presets();
    if (key === "ch") return this.check(peer);
    if (key.startsWith("cf:")) {
      const id = key.slice(3), l = id === "all" ? checkMiss(c0) : CHECKS.includes(id) ? [id] : [];
      if (!l.length && id !== "all") throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
      for (const x of l) if (!optOn(OPTS[x], await this.store.chat(peer))) await this.setOpt(u, peer, x, OPTS[x].def!);
      return this.check(peer, l.length ? `✅ Включено: ${l.map((x) => OPTS[x].n.toLowerCase()).join(", ")}` : "");
    }
    if (key.startsWith("p:")) {
      const p = PRESETS[key.slice(2)];
      if (!p) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
      let c = c0;
      for (const [id, v] of Object.entries(p.set)) if (!OPTS[id].is(c, v)) c = await this.setOpt(u, peer, id, v);
      return this.short(peer, u, "set", [`${p.b}: включено`, "", ...p.what.map((w) => `• ${w}`), "", "Поправить мелочи: «🎛 Точная настройка».", "Всё верно: «✅ Готово».", ...(c.bot_admin ? [] : ["", "⚠ Удалять и исключать смогу, когда назначите меня администратором."])].join("\n"));
    }
    if (OLD[key]) return this.flip(u, peer, OLD[key]);
    if (key.startsWith("o:")) {
      const id = key.slice(2), o = OPTS[id];
      if (!o) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
      return o.v.length > 2 || o.always ? this.optPage(id, c0) : this.flip(u, peer, id);
    }
    if (key.startsWith("v:")) {
      const [, id, v] = key.split(":"), o = OPTS[id];
      if (!o?.v.some(([x]) => x === v)) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
      const c = o.is(c0, v) && !o.many ? c0 : await this.setOpt(u, peer, id, v);
      return o.many ? this.optPage(id, c) : { text: this.done(o, c), kb: this.secKb(o.s, c) };
    }
    if (key === "w+" || key === "w-") return this.short(peer, u, "s:pun", `⚙ ${(await this.c.settingsToggle(u, peer, key)).snack}`);
    if (key === "kb") return this.optPage("kb", c0);
    if (key.startsWith("kb:")) {
      if (!["four", "all", "off"].includes(key.slice(3))) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
      const c = await this.setOpt(u, peer, "kb", key.slice(3));
      return { text: this.done(OPTS.kb, c), kb: this.secKb("fun", c) };
    }
    if (key.startsWith("nw:")) return this.short(peer, u, "s:door", await this.c.news.press(peer, key.slice(3)));
    if (key === "rl" || key.startsWith("rl:")) return this.rolePage(peer, key.slice(3));
    if (key.startsWith("re:")) return this.rolePage(peer, key.slice(3), "", true);
    if (key.startsWith("rd:")) {
      const id = key.slice(3).replace(/!$/, ""), r = rolesOf(c0.ext)[id];
      if (!r) return this.rolePage(peer, "");
      await this.c.need(peer, u, "ranks");
      if (!ROLES[id] && !key.endsWith("!")) {
        return { text: `🗑 Удалить роль «${r.n}»? Она пропадёт у всех, кому её дали.`, kb: persistent([[this.k("🗑 Да, удалить", `rd:${id}!`, "negative")], [this.k("⬅ Назад", `re:${id}`)]]) };
      }
      const ro = { ...(c0.ext?.ro ?? {}) }, roles = { ...(c0.ext?.roles ?? {}) };
      delete ro[id];
      if (!ROLES[id]) delete roles[id];
      await this.c.extra.setExt(peer, { ro: Object.keys(ro).length ? ro : null, roles: Object.keys(roles).length ? roles : null });
      this.c.log(peer, u, 0, "access", `роль «${r.n}»: ${ROLES[id] ? "обычное имя" : "удалена"}`);
      return this.rolePage(peer, ROLES[id] ? id : "", ROLES[id] ? "" : `🗑 Роль «${r.n}» удалена.`);
    }
    if (key.startsWith("rk:")) {
      const [, id, k] = key.split(":");
      const R = rolesOf(c0.ext)[id];
      if (!R || !ROLE_KEYS.includes(k)) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
      await this.c.need(peer, u, "ranks");
      if ((c0.access?.[k] ?? ACCESS[k].d) > me.rank) throw new GameError("Это право выше вашего ранга.");
      const has = new Set(roleKeys(id, c0.ext?.roles)), on = !has.has(k);
      if (on) has.add(k); else has.delete(k);
      await this.c.extra.setExt(peer, { roles: { ...(c0.ext?.roles ?? {}), [id]: [...has] } });
      this.c.log(peer, u, 0, "access", `${R.n}: ${on ? "+" : "-"} ${ACCESS[k].name}`);
      return this.rolePage(peer, id, `${R.b} ${R.n} ${on ? "теперь может" : "больше не может"}: ${ACCESS[k].what}`);
    }
    if (key.startsWith("show:")) {
      const what = key.slice(5);
      if (what === "rules") return this.short(peer, u, "txt", c0.rules ? `📜 Правила:\n\n${c0.rules}` : "📜 Правила: пока не заданы.");
      const hi = what === "welcome", off = (hi ? c0.ext?.hi : c0.ext?.bye) === false, t = hi ? c0.welcome : c0.ext?.bt;
      if (off) return this.short(peer, u, "txt", await this.c.news.setText(peer, hi ? "hi" : "bye", "вкл"));
      return this.short(peer, u, "txt", `${hi ? "👋 Приветствие" : "🚪 Прощание"}: ${t ? `свой текст\n\n${t}` : "обычный текст"}`);
    }
    if (key.startsWith("del:")) {
      const what = key.slice(4);
      if (what === "rules") {
        await this.store.chatSet(peer, "rules", "");
        return this.short(peer, u, "txt", "🗑 Правила убраны.");
      }
      return this.short(peer, u, "txt", await this.c.news.setText(peer, what === "welcome" ? "hi" : "bye", "выкл"));
    }
    if (key.startsWith("in:")) {
      const what = key.slice(3);
      if (what.startsWith("role")) {
        const id = what.slice(5);
        await this.c.need(peer, u, "ranks");
        if (id && !rolesOf(c0.ext)[id]) throw new GameError("Такой роли уже нет.");
        await this.setInput(u, { peer, k: "role", r: id, at: Date.now() });
        return { text: "🎭 Напишите название следующим сообщением. Можно со значком впереди:\n🎧 Диджей\n\nЖду 5 минут. Передумали: «отмена».", kb: persistent([[this.k("✖ Отмена", id ? `rl:${id}` : "rl", "negative")]]) };
      }
      const inp = INPUTS[what];
      if (!inp) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
      await this.setInput(u, { peer, k: what, at: Date.now() });
      return {
        text: `${inp.ask}\nЖду 5 минут. Передумали: «отмена».`,
        kb: persistent([[this.k("✖ Отмена", "set", "negative")]]),
      };
    }
    if (key.startsWith("a:")) {
      const acKey = key.slice(2);
      if (!ACCESS[acKey]) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
      await this.c.need(peer, u, "ranks");
      const c = await this.store.chat(peer);
      const acc = c.access ?? {};
      const cur = acc[acKey] ?? ACCESS[acKey].d;
      const top = Math.min(5, me.rank);
      const next = cur + 1 > top ? 1 : cur + 1;
      await this.store.chatSet(peer, "access", JSON.stringify({ ...acc, [acKey]: next }));
      this.c.log(peer, u, 0, "access", `${ACCESS[acKey].name}: ${next}`);
      return this.short(peer, u, "acc", `🔐 ${ACCESS[acKey].what}: с ранга ${next}`);
    }
    if (key.startsWith("l:")) {
      const cmd = key.slice(2);
      const r = await this.c.command({ ...m, text: cmd }, cmd);
      const c = await this.store.chat(peer);
      return { text: r?.text || "Готово.", kb: this.moreKb(c, u) };
    }
    throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
  }

  /** Текст в личке, которого ждёт пульт после «✏ Приветствие», «➕ Слово» и т. п. null - не ждём. */
  async input(u: number, raw: string): Promise<View | null> {
    const inp = await this.getInput(u);
    if (!inp) return null;
    await this.setInput(u, null);
    if (inp.k === "apl") return this.c.warden.explain(u, inp, raw);
    if (Date.now() - inp.at > INPUT_MS) return null;
    const peer = inp.peer;
    const page = INPUT_PAGE[inp.k] ?? "more";
    const text = raw.trim();
    const done = async (note: string) => this.bind(await this.short(peer, u, page, note), peer);
    if (!text || /^(отмена|отменить|стоп)$/i.test(text)) return done("✖ Отменено.");
    if (inp.k === "role") {
      return this.bind(await this.saveRole(u, peer, inp.r ?? "", text).catch((e) => {
        if (e instanceof GameError) return this.rolePage(peer, inp.r ?? "", `⚠ ${e.message}`);
        throw e;
      }), peer);
    }
    const spec = INPUTS[inp.k];
    if (!spec) return null;
    const cmd = spec.cmd(text);
    try {
      const r = await this.c.command({ from_id: u, peer_id: peer, text: cmd } as IncomingMessage, cmd);
      const v = await done(r?.text ?? "Готово."), undo = (r?.kb as Keyboard | undefined)?.buttons ?? [], kb = v.kb as Keyboard | undefined;
      if (page === "txt" && kb && undo.length && kb.buttons.length < 5) kb.buttons.unshift(...undo); // «Вернуть прежние»
      return v;
    } catch (e) {
      if (e instanceof GameError) return done(`⚠ ${e.message}`);
      throw e;
    }
  }
}
