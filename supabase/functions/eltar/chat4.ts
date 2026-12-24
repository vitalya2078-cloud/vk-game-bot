// Пульт настроек беседы на нижних кнопках в ЛИЧКЕ админа: защита, тексты, доступ к командам, списки и почта.
// В ВК нижние кнопки беседы общие для всех участников, поэтому в самой беседе им не место: там только игры.
// Кнопка помнит беседу (c), права проверяются на каждое нажатие. Тексты вводятся следующим сообщением в личке.

import { GameError } from "./engine.ts";
import { ChatRow, Store } from "./store.ts";
import { btn, Button, HIDE_KB, Keyboard, persistent } from "./vk.ts";
import type { IncomingMessage, View } from "./bot.ts";
import { ChatModule } from "./chat.ts";
import { ACCESS, RANK_EMOJI } from "./chat2.ts";
import { ROLE_KEYS, roleKeys, ROLES } from "./person.ts";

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

export class ChatPanel {
  /** Сообщение в саму беседу: только им меняются её нижние кнопки. */
  say: (peer: number, v: View) => Promise<unknown> = () => Promise.resolve();

  constructor(private c: ChatModule, private store: Store) {}

  /** Кнопка пульта ли это (в беседе такие остались только на старой клавиатуре). */
  static isKey(key: string): boolean {
    return ["set", "txt", "acc", "more", "main", "w+", "w-", "mail", "kb", "anon", "sR", "sQ", "rl"].includes(key) || /^(t|in|del|show|a|l|nw|kb|rl|rk):/.test(key);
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
    const c = await this.store.chat(peer), nk = c.ext?.nk, on = (x: boolean | undefined, yes: string, no: string) => (x ? yes : no);
    return {
      antilink: on(c.antilink, "🔗 Ссылки удаляю", "🔗 Ссылки снова можно"),
      antimat: on(c.antimat, "🤬 Мат удаляю", "🤬 За мат больше не удаляю"),
      antiflood: on(c.antiflood, "🌊 За флуд даю мут", "🌊 Флуд больше не ловлю"),
      captcha: on(c.captcha, "🤖 Новички проходят проверку кнопкой", "🤖 Проверки новичков больше нет"),
      antibots: on(c.antibots, "🚷 Чужих ботов не пускаю", "🚷 Чужих ботов больше не трогаю"),
      leave_kick: on(c.leave_kick, "🚪 Кто вышел сам, вернётся по приглашению", "🚪 Вышедшие могут вернуться сами"),
      warn: `⚠ Предупреждений до исключения: ${c.warn_limit}`,
      rules: c.rules ? "📜 Обновились правила: «Эль, правила»" : "📜 Правил больше нет",
      hi: c.ext?.hi === false ? "👋 Новичков больше не встречаю" : "👋 Встречаю новичков",
      bye: c.ext?.bye === false ? "🚪 С вышедшими больше не прощаюсь" : "🚪 Прощаюсь с теми, кто вышел",
      rulesText: c.rules ?? "",
      nk: nk ? `⏳ Новичкам нужно написать за ${nk.d} дн.` : "⏳ Срока для тихих новичков больше нет",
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
    const now = await this.state(peer);
    const lines = Object.keys(now).filter((k) => k !== "rulesText" && (now[k] !== x.was[k] || (k === "rules" && now.rulesText !== x.was.rulesText))).map((k) => now[k]);
    if (!lines.length) return false;
    await this.say(peer, { text: ["⚙ Настройки беседы обновлены", "", ...lines].join("\n") });
    return true;
  }

  private setInput(u: number, v: { peer: number; k: string; at: number } | null): Promise<unknown> {
    return this.store.kvSet(`panel:${u}`, v ? JSON.stringify(v) : "");
  }

  private async getInput(u: number): Promise<{ peer: number; k: string; at: number } | null> {
    const raw = await this.store.kvGet(`panel:${u}`);
    return raw ? JSON.parse(raw) : null;
  }

  private k(label: string, key: string, color: Color = "secondary"): Button {
    return btn.cb(label, { a: "ck", k: key }, color);
  }

  private tg(label: string, key: string, on?: boolean): Button {
    return this.k(`${on ? "✅" : "❌"} ${label}`, `t:${key}`, on ? "positive" : "secondary");
  }

  private back(to = "set"): Button[] {
    return to === "set"
      ? [this.k("⬅ Назад", "set"), this.k("✅ Готово", "main", "primary")]
      : [this.k("✅ Готово", "main", "primary")];
  }

  // ---------- пульты ----------

  private mainKb(c: ChatRow): Keyboard {
    return persistent([
      [this.tg("Ссылки", "antilink", c.antilink), this.tg("Мат", "antimat", c.antimat), this.tg("Флуд", "antiflood", c.antiflood)],
      [this.tg("Капча", "captcha", c.captcha), this.tg("Боты", "antibots", c.antibots), this.tg("Выход", "leave_kick", c.leave_kick)],
      [this.tg("Рейтинг", "rating", !c.hidden), this.k(`⚠ ${c.warn_limit} −`, "w-"), this.k(`⚠ ${c.warn_limit} +`, "w+")],
      [this.k("📝 Тексты", "txt", "primary"), this.k("🔐 Доступ", "acc", "primary"), this.k("🧰 Ещё", "more", "primary")],
      [this.k("⌨ Кнопки", "kb"), this.tg("Записки", "anon", c.ext?.anon), this.k("✅ Готово", "main", "primary")],
    ]);
  }

  private txtKb(c: ChatRow): Keyboard {
    return persistent([
      [this.k(`👋 ${c.ext?.hi !== false ? "✅" : "❌"}`, "show:welcome"), this.k("✏ Приветствие", "in:welcome", "positive"), this.k("🗑", "del:welcome", "negative")],
      [this.k(`📜 ${c.rules ? "✅" : "❌"}`, "show:rules"), this.k("✏ Правила", "in:rules", "positive"), this.k("🗑", "del:rules", "negative")],
      [this.k(`🚪 ${c.ext?.bye !== false ? "✅" : "❌"}`, "show:bye"), this.k("✏ Прощание", "in:bye", "positive"), this.k("🗑", "del:bye", "negative")],
      [this.k(this.c.news.buttons(c).quiet, "nw:quiet", c.ext?.nk ? "positive" : "secondary"), this.k(`${c.ext?.raid ? "✅" : "❌"} Антирейд`, "sR", c.ext?.raid ? "positive" : "secondary"), this.k(`${c.ext?.quiet ? "✅" : "❌"} Тихо`, "sQ", c.ext?.quiet ? "positive" : "secondary")],
      [btn.cb("🚚 Переезд", { a: "mv", k: "go" }), ...this.back()],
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
    return persistent([...rows, [this.k("🎭 Роли", "rl"), ...this.back()]]);
  }

  /** Роли: что входит в каждую. Наказаний среди прав нет. */
  private async rolePage(peer: number, id: string, note = ""): Promise<View> {
    const own = (await this.store.chat(peer)).ext?.roles, r = ROLES[id];
    if (!r) {
      return {
        text: ["🎭 Роли беседы", "", ...Object.entries(ROLES).flatMap(([k, x]) => [`${x.b} ${x.n}`, ...roleKeys(k, own).map((y) => `      ${ACCESS[y]?.what ?? y}`), ""]), "Назначают в беседе ответом: «роль редактор».", "Нажмите роль, чтобы поменять её права."].join("\n"),
        kb: persistent([Object.entries(ROLES).map(([k, x]) => this.k(`${x.b} ${x.n}`, `rl:${k}`)), [this.k("⬅ Назад", "acc"), this.k("✅ Готово", "main", "primary")]]),
      };
    }
    const has = roleKeys(id, own), rows: Button[][] = [];
    for (let i = 0; i < ROLE_KEYS.length; i += 3) rows.push(ROLE_KEYS.slice(i, i + 3).map((k) => this.k(`${has.includes(k) ? "✅" : "❌"} ${ROLE_LABEL[k]}`, `rk:${id}:${k}`, has.includes(k) ? "positive" : "secondary")));
    return { text: note || `${r.b} ${r.n}\n\n✅ может, ❌ не может. Нажмите, чтобы поменять.`, kb: persistent([...rows, [this.k("⬅ Назад", "rl"), this.k("✅ Готово", "main", "primary")]]) };
  }

  private moreKb(c: ChatRow): Keyboard {
    const ext = c.ext ?? {};
    return persistent([
      [this.k("📋 Журнал", "l:журнал"), this.k("⛔ Баны", "l:банлист"), this.k("🔇 Муты", "l:мутлист")],
      [this.k(`🚫 Слова ${ext.words?.length ?? 0}`, "l:запреты"), this.k("➕ Слово", "in:word", "negative"), this.k("➖ Слово", "in:unword", "positive")],
      [this.k(`⛔ Команды ${ext.off?.length ?? 0}`, "l:отключенные команды"), this.k("➕ Откл.", "in:off", "negative"), this.k("➖ Вкл.", "in:on", "positive")],
      [this.k(`🔀 Алиасы ${Object.keys(ext.aliases ?? {}).length}`, "l:алиасы"), this.k("➕ Алиас", "in:alias", "positive"), this.tg("Почта", "mail", ext.letters !== false)],
      [this.k("🔔 В личку", "l:привязать"), this.k("🔕 Не в личку", "l:отвязать"), this.k("🛡 Состав", "l:состав")],
      this.back(),
    ]);
  }

  /** Короткий ответ на нажатие: только итог и обновлённые кнопки страницы. */
  private async short(peer: number, page: string, note: string): Promise<View> {
    const c = await this.store.chat(peer);
    const kb = page === "txt" ? this.txtKb(c) : page === "acc" ? await this.accKb(c) : page === "more" ? this.moreKb(c) : this.mainKb(c);
    return { text: note, kb };
  }

  private async page(peer: number, u: number, page: string, note = ""): Promise<View> {
    const c = await this.store.chat(peer);
    const head = note ? `${note}\n\n` : "";
    if (page === "txt") {
      return {
        text: `${head}📝 Тексты беседы\n\n👋 Приветствие: ${c.ext?.hi === false ? "выключено" : c.welcome ? "своё" : "обычное"}\n🚪 Прощание: ${c.ext?.bye === false ? "выключено" : c.ext?.bt ? "своё" : "обычное"}\n📜 Правила: ${c.rules ? "заданы" : "нет"}\n\n✏ прислать свой текст, 🗑 выключить, ❌ включить снова.\n\n🚚 Переезд: перенести баны, варны и ранги из старого бота\n🚨 Антирейд: закрыть вход, если за минуту вошла толпа\n🤫 Тихо: не отвечать без «Эль», пока рядом другой бот`,
        kb: this.txtKb(c),
      };
    }
    if (page === "acc") {
      const acc = c.access ?? {};
      return {
        text: [
          `${head}🔐 Доступ к командам`,
          "Число на кнопке - с какого ранга доступна команда. Нажатие: +1 по кругу (до вашего ранга).",
          "",
          ...ACC_KEYS.map((key) => {
            const n = acc[key] ?? ACCESS[key].d;
            return `${RANK_EMOJI[n]} ${n} - ${ACCESS[key].what}`;
          }),
          "",
          "Остальное: «доступ кик 3». Ранги: «ранги».",
        ].join("\n"),
        kb: await this.accKb(c),
      };
    }
    if (page === "more") {
      return {
        text: `${head}🧰 Ещё настройки\n\nСписки, запретные слова, отключённые команды, алиасы, почта между беседами и привязка событий модерации к личке.`,
        kb: this.moreKb(c),
      };
    }
    const v = await this.c.settingsView(peer, u);
    const title = c.title ? `«${ChatModule.safeTitle(c.title)}»\n\n` : "";
    return { text: `${head}${title}${v.text}\n\nНажимайте кнопки внизу: ✅ включено, ❌ выключено.\nВ беседе этого никто не видит. Закончите: «✅ Готово», и туда уйдёт одно сообщение с итогом.`, kb: this.mainKb(c) };
  }

  // ---------- нажатия ----------

  /** Нажатие кнопки пульта. exit - выйти: вернуть игровую клавиатуру должен бот. */
  async press(u: number, peer: number, key: string): Promise<View & { exit?: boolean }> {
    if (key === "main") {
      await this.setInput(u, null);
      const told = await this.report(u, peer).catch((e) => (console.error("panel report", e), false));
      return { text: told ? "✅ Готово. Итог отправил в беседу." : "🏠 Настройки закрыты.", kb: HIDE_KB, exit: true };
    }
    if (!ChatPanel.isKey(key)) throw new GameError("Кнопка устарела.");
    return this.bind(await this.act(u, peer, key), peer);
  }

  private async act(u: number, peer: number, key: string): Promise<View> {
    const m = { from_id: u, peer_id: peer } as IncomingMessage;
    const me = await this.c.perms(peer, u);
    await this.c.need(peer, u, "settings");
    const c0 = await this.store.chat(peer);

    // любая другая кнопка отменяет ожидание текста
    if (!key.startsWith("in:") && (await this.getInput(u))) await this.setInput(u, null);
    if (key === "set" || key === "txt" || key === "acc" || key === "more") return this.page(peer, u, key);
    if (key === "w+" || key === "w-" || key.startsWith("t:")) {
      const r = await this.c.settingsToggle(u, peer, key.startsWith("t:") ? key.slice(2) : key);
      const names: Record<string, string> = {
        antilink: "Антиссылки", antimat: "Антимат", antiflood: "Антифлуд", captcha: "Капча", antibots: "Антиботы",
        leave_kick: "Автокик вышедших", rating: "Рейтинг бесед", "w+": "Варны", "w-": "Варны",
      };
      const kk = key.startsWith("t:") ? key.slice(2) : key;
      return this.short(peer, "set", `⚙ ${names[kk] ?? "Настройка"}: ${(r.snack ?? "готово").toLowerCase()}`);
    }
    if (key === "kb") {
      return {
        text: "⌨ Кнопки внизу беседы\n\n🎮 Четыре: набег, досуг, РП и меню\n🎲 Все: полный набор игр, занимает пол-экрана\n🚫 Убрать: игры останутся по командам\n\nВ беседу придёт одно короткое сообщение: без него ВК кнопки не меняет.",
        kb: persistent([[this.k("🎮 Четыре", "kb:four", "positive"), this.k("🎲 Все", "kb:all")], [this.k("🚫 Убрать", "kb:off", "negative")], this.back()]),
      };
    }
    if (key.startsWith("kb:")) {
      const mode = key.slice(3);
      if (mode !== "four" && mode !== "all" && mode !== "off") throw new GameError("Кнопка устарела.");
      await this.say(peer, await this.c.setBottom(peer, mode));
      return this.short(peer, "set", `⌨ Кнопки беседы: ${{ four: "четыре", all: "все", off: "убраны" }[mode]}.`);
    }
    if (key === "anon") {
      const on = !(await this.c.extra.ext(peer)).anon;
      await this.c.extra.setExt(peer, { anon: on ? true : null });
      return this.short(peer, "set", on ? "💌 Записки без подписи включены: участники пишут их мне в личку, а я передаю в беседу без имени. По жалобе записка исчезает." : "💌 Записки без подписи выключены.");
    }
    if (key === "sR" || key === "sQ") {
      const t = key === "sR" ? `антирейд ${c0.ext?.raid ? "выкл" : "вкл"}` : `тихий режим ${c0.ext?.quiet ? "выкл" : "вкл"}`;
      return this.short(peer, "txt", (await this.c.shield.command({ ...m, text: t }, t))?.text ?? "Готово.");
    }
    if (key === "mail") {
      const on = (await this.c.extra.ext(peer)).letters === false;
      const r = await this.c.command({ ...m, text: `почта ${on ? "вкл" : "выкл"}` }, `почта ${on ? "вкл" : "выкл"}`);
      return this.short(peer, "more", r?.text ?? "Готово.");
    }
    if (key.startsWith("nw:")) return this.short(peer, "txt", await this.c.news.press(peer, key.slice(3)));
    if (key === "rl" || key.startsWith("rl:")) return this.rolePage(peer, key.slice(3));
    if (key.startsWith("rk:")) {
      const [, id, k] = key.split(":");
      if (!ROLES[id] || !ROLE_KEYS.includes(k)) throw new GameError("Кнопка устарела.");
      await this.c.need(peer, u, "ranks");
      if ((c0.access?.[k] ?? ACCESS[k].d) > me.rank) throw new GameError("Это право выше вашего ранга.");
      const has = new Set(roleKeys(id, c0.ext?.roles)), on = !has.has(k);
      if (on) has.add(k); else has.delete(k);
      await this.c.extra.setExt(peer, { roles: { ...(c0.ext?.roles ?? {}), [id]: [...has] } });
      this.c.log(peer, u, 0, "access", `${ROLES[id].n}: ${on ? "+" : "-"} ${ACCESS[k].name}`);
      return this.rolePage(peer, id, `${ROLES[id].b} ${ROLES[id].n} ${on ? "теперь может" : "больше не может"}: ${ACCESS[k].what}`);
    }
    if (key.startsWith("show:")) {
      const what = key.slice(5);
      if (what === "rules") return this.short(peer, "txt", c0.rules ? `📜 Правила:\n\n${c0.rules}` : "📜 Правила: пока не заданы.");
      const hi = what === "welcome", off = (hi ? c0.ext?.hi : c0.ext?.bye) === false, t = hi ? c0.welcome : c0.ext?.bt;
      if (off) return this.short(peer, "txt", await this.c.news.setText(peer, hi ? "hi" : "bye", "вкл"));
      return this.short(peer, "txt", `${hi ? "👋 Приветствие" : "🚪 Прощание"}: ${t ? `свой текст\n\n${t}` : "обычный текст"}`);
    }
    if (key.startsWith("del:")) {
      const what = key.slice(4);
      if (what === "rules") {
        await this.store.chatSet(peer, "rules", "");
        return this.short(peer, "txt", "🗑 Правила убраны.");
      }
      return this.short(peer, "txt", await this.c.news.setText(peer, what === "welcome" ? "hi" : "bye", "выкл"));
    }
    if (key.startsWith("in:")) {
      const what = key.slice(3);
      const inp = INPUTS[what];
      if (!inp) throw new GameError("Кнопка устарела.");
      await this.setInput(u, { peer, k: what, at: Date.now() });
      return {
        text: `${inp.ask}\nЖду 5 минут. Передумали: «отмена».`,
        kb: persistent([[this.k("✖ Отмена", "set", "negative")]]),
      };
    }
    if (key.startsWith("a:")) {
      const acKey = key.slice(2);
      if (!ACCESS[acKey]) throw new GameError("Кнопка устарела.");
      await this.c.need(peer, u, "ranks");
      const c = await this.store.chat(peer);
      const acc = c.access ?? {};
      const cur = acc[acKey] ?? ACCESS[acKey].d;
      const top = Math.min(5, me.rank);
      const next = cur + 1 > top ? 1 : cur + 1;
      await this.store.chatSet(peer, "access", JSON.stringify({ ...acc, [acKey]: next }));
      this.c.log(peer, u, 0, "access", `${ACCESS[acKey].name}: ${next}`);
      return this.short(peer, "acc", `🔐 ${ACCESS[acKey].what}: с ранга ${next}`);
    }
    if (key.startsWith("l:")) {
      const cmd = key.slice(2);
      const r = await this.c.command({ ...m, text: cmd }, cmd);
      const c = await this.store.chat(peer);
      return { text: r?.text || "Готово.", kb: this.moreKb(c) };
    }
    throw new GameError("Кнопка устарела.");
  }

  /** Текст в личке, которого ждёт пульт после «✏ Приветствие», «➕ Слово» и т. п. null - не ждём. */
  async input(u: number, raw: string): Promise<View | null> {
    const inp = await this.getInput(u);
    if (!inp) return null;
    await this.setInput(u, null);
    if (Date.now() - inp.at > INPUT_MS) return null;
    const peer = inp.peer;
    const page = ["welcome", "bye", "rules"].includes(inp.k) ? "txt" : "more";
    const text = raw.trim();
    const done = async (note: string) => this.bind(await this.short(peer, page, note), peer);
    if (!text || /^(отмена|отменить|стоп)$/i.test(text)) return done("✖ Отменено.");
    const spec = INPUTS[inp.k];
    if (!spec) return null;
    const cmd = spec.cmd(text);
    try {
      const r = await this.c.command({ from_id: u, peer_id: peer, text: cmd } as IncomingMessage, cmd);
      return done(r?.text ?? "Готово.");
    } catch (e) {
      if (e instanceof GameError) return done(`⚠ ${e.message}`);
      throw e;
    }
  }
}
