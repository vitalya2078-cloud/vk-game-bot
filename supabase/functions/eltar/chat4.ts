// Пульт настроек беседы на нижних кнопках (постоянная клавиатура): защита, тексты, доступ к командам,
// списки и почта. Каждое нажатие - новое сообщение с обновлёнными кнопками, состояние видно прямо на кнопках.
// Тексты (приветствие, правила, запретное слово, алиас, отключённая команда) вводятся следующим сообщением.
//
// Нижние кнопки в ВК общие для всей беседы: открыть пульт может только модерация, а «⬅ Назад»
// (вернуть обычные кнопки) - любой участник.

import { GameError } from "./engine.ts";
import { ChatRow, Store } from "./store.ts";
import { btn, Button, Keyboard, persistent } from "./vk.ts";
import type { IncomingMessage, View } from "./bot.ts";
import { ChatModule } from "./chat.ts";
import { ACCESS, RANK_EMOJI } from "./chat2.ts";

const INPUT_MS = 5 * 60_000;
type Color = "secondary" | "positive" | "negative" | "primary";

/** Что ждём следующим сообщением: подсказка и команда, в которую превратится текст. */
const INPUTS: Record<string, { ask: string; cmd: (t: string) => string }> = {
  welcome: { ask: "👋 Напишите следующим сообщением текст приветствия. {имя} заменится на новичка.", cmd: (t) => `приветствие ${t}` },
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

export class ChatPanel {
  constructor(private c: ChatModule, private store: Store) {}

  private k(label: string, key: string, color: Color = "secondary"): Button {
    return btn.cb(label, { a: "ck", k: key }, color);
  }

  private tg(label: string, key: string, on?: boolean): Button {
    return this.k(`${on ? "✅" : "❌"} ${label}`, `t:${key}`, on ? "positive" : "secondary");
  }

  private back(to = "set"): Button[] {
    return to === "set"
      ? [this.k("⬅ Назад", "set"), this.k("🏠 Выйти", "main", "primary")]
      : [this.k("🏠 Выйти из настроек", "main", "primary")];
  }

  // ---------- пульты ----------

  private mainKb(c: ChatRow): Keyboard {
    return persistent([
      [this.tg("Ссылки", "antilink", c.antilink), this.tg("Мат", "antimat", c.antimat), this.tg("Флуд", "antiflood", c.antiflood)],
      [this.tg("Капча", "captcha", c.captcha), this.tg("Боты", "antibots", c.antibots), this.tg("Выход", "leave_kick", c.leave_kick)],
      [this.tg("Рейтинг", "rating", !c.hidden), this.k(`⚠ ${c.warn_limit} −`, "w-"), this.k(`⚠ ${c.warn_limit} +`, "w+")],
      [this.k("📝 Тексты", "txt", "primary"), this.k("🔐 Доступ", "acc", "primary"), this.k("🧰 Ещё", "more", "primary")],
      this.back("main"),
    ]);
  }

  private txtKb(c: ChatRow): Keyboard {
    return persistent([
      [this.k(`👋 ${c.welcome ? "✅" : "❌"}`, "show:welcome"), this.k("✏ Приветствие", "in:welcome", "positive"), this.k("🗑", "del:welcome", "negative")],
      [this.k(`📜 ${c.rules ? "✅" : "❌"}`, "show:rules"), this.k("✏ Правила", "in:rules", "positive"), this.k("🗑", "del:rules", "negative")],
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
    return persistent([...rows, this.back()]);
  }

  private moreKb(c: ChatRow): Keyboard {
    const ext = c.ext ?? {};
    return persistent([
      [this.k("📋 Журнал", "l:журнал"), this.k("⛔ Баны", "l:банлист"), this.k("🔇 Муты", "l:мутлист")],
      [this.k(`🚫 Слова ${ext.words?.length ?? 0}`, "l:запреты"), this.k("➕ Слово", "in:word", "negative"), this.k("➖ Слово", "in:unword", "positive")],
      [this.k(`⛔ Команды ${ext.off?.length ?? 0}`, "l:отключенные команды"), this.k("➕ Откл.", "in:off", "negative"), this.k("➖ Вкл.", "in:on", "positive")],
      [this.k(`🔀 Алиасы ${Object.keys(ext.aliases ?? {}).length}`, "l:алиасы"), this.k("➕ Алиас", "in:alias", "positive"), this.tg("Почта", "mail", !!ext.letters)],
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
        text: `${head}📝 Тексты беседы\n\n👋 Приветствие: ${c.welcome ? "задано" : "нет"}\n📜 Правила: ${c.rules ? "заданы" : "нет"}\n\n«✏ Задать» - и следующим сообщением пришлите текст.`,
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
    return { text: `${head}${v.text}\n\nНажимайте кнопки внизу: ✅ включено, ❌ выключено.`, kb: this.mainKb(c) };
  }

  // ---------- нажатия ----------

  /** Нажатие нижней кнопки пульта. null - это не кнопка пульта. */
  async press(m: IncomingMessage, key: string): Promise<View | null> {
    const peer = m.peer_id, u = m.from_id;
    if (key === "main") {
      await this.c.extra.setInput(peer, null);
      return { text: "🏠 Обычные кнопки беседы.", kb: ChatModule.bottomKeyboard() };
    }
    const isPanel = key === "set" || key === "txt" || key === "acc" || key === "more" || /^(t|in|del|show|a|l):/.test(key) || key === "w+" || key === "w-" || key === "mail";
    if (!isPanel) return null;
    const me = await this.c.perms(peer, u);
    try {
      await this.c.need(peer, u, "settings");
    } catch (e) {
      // чужие нажатия пульт не ломают: подсказываем и не меняем кнопки
      if (key === "set") throw new GameError("Настройки беседы - для модерации.");
      throw new GameError("Настройки меняет модерация. Вернуть обычные кнопки: «🏠 Выйти».");
    }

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
    if (key === "mail") {
      const on = !(await this.c.extra.ext(peer)).letters;
      const r = await this.c.command({ ...m, text: `почта ${on ? "вкл" : "выкл"}` }, `почта ${on ? "вкл" : "выкл"}`);
      return this.short(peer, "more", r?.text ?? "Готово.");
    }
    if (key.startsWith("show:")) {
      const c = await this.store.chat(peer);
      const what = key.slice(5);
      const t = what === "welcome" ? c.welcome : c.rules;
      return this.short(peer, "txt", t ? `${what === "welcome" ? "👋 Приветствие" : "📜 Правила"}:\n\n${t}` : `${what === "welcome" ? "👋 Приветствие" : "📜 Правила"}: пока не задано.`);
    }
    if (key.startsWith("del:")) {
      const what = key.slice(4) === "welcome" ? "welcome" : "rules";
      await this.store.chatSet(peer, what, "");
      return this.short(peer, "txt", what === "welcome" ? "🗑 Приветствие убрано." : "🗑 Правила убраны.");
    }
    if (!key.startsWith("in:") && (await this.c.extra.ext(peer)).inp) await this.c.extra.setInput(peer, null);
    if (key.startsWith("in:")) {
      const what = key.slice(3);
      const inp = INPUTS[what];
      if (!inp) throw new GameError("Кнопка устарела.");
      await this.c.extra.setInput(peer, { u, k: what, at: Date.now() });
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
    return null;
  }

  /** Текст, которого пульт ждёт после «✏ Задать», «➕ Запретить» и т. п. null - не ждём. */
  async input(m: IncomingMessage, raw: string): Promise<View | null> {
    const peer = m.peer_id, u = m.from_id;
    const inp = (await this.c.extra.ext(peer)).inp;
    if (!inp || inp.u !== u) return null;
    if (Date.now() - inp.at > INPUT_MS) {
      await this.c.extra.setInput(peer, null);
      return null;
    }
    await this.c.extra.setInput(peer, null);
    const page = inp.k === "welcome" || inp.k === "rules" ? "txt" : "more";
    const text = raw.trim();
    if (!text || /^(отмена|отменить|стоп)$/i.test(text)) return this.short(peer, page, "✖ Отменено.");
    const spec = INPUTS[inp.k];
    if (!spec) return null;
    const cmd = spec.cmd(text);
    try {
      const r = await this.c.command({ ...m, text: cmd }, cmd);
      return this.short(peer, page, r?.text ?? "Готово.");
    } catch (e) {
      if (e instanceof GameError) return this.short(peer, page, `⚠ ${e.message}`);
      throw e;
    }
  }
}
