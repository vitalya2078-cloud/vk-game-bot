// Мастер настройки беседы: сразу после добавления бота, в личке админа. Права → режим → первая общая игра, всё кнопками.
// В беседе этого не видно: ВК не умеет показывать сообщение только админам. Кнопка помнит беседу (c).

import { isChat } from "./peers.ts";
import { CHAT_PEER, ChatModule, RIGHTS_PATH } from "./chat.ts";
import { GameError } from "./engine.ts";
import type { ChatExt, ChatRow, Store } from "./store.ts";
import { btn, inline } from "./vk.ts";
import type { View } from "./bot.ts";
import { already, memo, pickRows, rightsText } from "./hello.ts";

type Mode = "ord" | "fun" | "all";
const MODES: Record<Mode, { b: string; t: string; what: string[]; mod: boolean; play: boolean }> = {
  ord: { b: "🛡 Порядок", t: "🛡 Режим «Порядок»", what: ["ссылки, мат и флуд убираю", "чужих ботов не пускаю", "игры по команде «меню»"], mod: true, play: false },
  fun: { b: "🎮 Игры", t: "🎮 Режим «Игры»", what: ["четыре кнопки внизу беседы", "сообщения не удаляю"], mod: false, play: true },
  all: { b: "✨ Всё сразу", t: "✨ Режим «Всё сразу»", what: ["четыре кнопки внизу беседы", "ссылки и флуд убираю", "чужих ботов не пускаю"], mod: true, play: true },
};

/** Беседа уже настроена или хотя бы знакома: второй раз не представляемся. */
const known = (c: ChatRow) => !!(c.ext?.inv || c.ext?.kb || c.rules || c.welcome || c.antilink || c.antimat || c.antiflood || c.antibots || c.captcha);

export class ChatSetup {
  /** Встречать беседы, о добавлении в которые ВК не сообщил. Включает app.ts. */
  auto = false;
  constructor(private d: { store: Store; chat: ChatModule; now: () => number; card: (peer: number, v: View) => Promise<unknown>; dm: (u: number, v: View) => Promise<unknown>; panel: (u: number, peer: number, page?: "set" | "fine") => Promise<View>; fine: (u: number, peer: number) => Promise<View>; say: (peer: number, v: View) => Promise<unknown>; raid: (u: number, peer: number) => Promise<View> }) {}

  private async name(peer: number): Promise<string> {
    const t = (await this.d.store.chat(peer)).title;
    return t ? `беседу «${ChatModule.safeTitle(t)}»` : "беседу";
  }

  // ---------- права: замечаем сами ----------

  /** Беседа на пороге настройки: без прав ждём их, с правами ждать нечего. */
  async start(peer: number, rights: boolean, back = false): Promise<void> {
    const now = this.d.now();
    await this.d.chat.extra.setExt(peer, { su: rights ? { s: "ok" } : { s: "wait", at: now, n: now + 60_000, ...(back ? { back: 1 } : {}) } });
  }
  /** Сообщение в беседе: незнакомую встречаем, а где ждём прав, проверяем их не чаще раза в 20 секунд. */
  async watch(peer: number, ext: ChatExt): Promise<void> {
    if (!ext.su) {
      if (!this.auto) return;
      const c = await this.d.store.chat(peer), rights = await this.d.chat.refreshAdmins(peer);
      await this.start(peer, rights);
      if (!known(c)) await this.d.say(peer, this.d.chat.greeting(false, rights));
      return;
    }
    if (ext.su.s !== "wait" || this.d.now() - (this.looked.get(peer) ?? 0) < 20_000) return;
    this.looked.set(peer, this.d.now());
    await this.d.chat.refreshAdmins(peer);
  }
  private looked = new Map<number, number>();
  /** Раз в минуту: кому пора проверить права. */
  async sweep(): Promise<number> {
    const l = await this.d.store.setupDue(this.d.now());
    for (const peer of l) await this.d.chat.refreshAdmins(peer);
    return l.length;
  }
  /** Права выдали или забрали. */
  async rights(peer: number, on: boolean, was: ChatRow): Promise<void> {
    const su = was.ext?.su;
    if (on) {
      if (su?.s !== "wait" || !(await this.d.store.setupTake(peer))) return;
      await this.d.chat.extra.ext(peer).then((e) => this.d.chat.extra.remember(peer, { ...e, su: { s: "ok" } }));
      await this.d.card(peer, su.back
        ? { text: ["✅ Права администратора восстановлены", "", "Защита и настройки этой беседы снова действуют.", "Можно продолжить точечную настройку: она откроется администратору в личных сообщениях."].join("\n"), kb: inline([pickRows[0]]), card: "su", fresh: true }
        : { text: rightsText().join("\n"), kb: inline(pickRows), card: "su", fresh: true });
      return;
    }
    if (su?.s !== "ok") return;
    await this.start(peer, false, true);
    const inv = was.ext?.inv, text = ["⚠ Права администратора сняты", "", `${was.title ? `Беседа «${ChatModule.safeTitle(was.title)}»: я` : "Я"} больше не могу удалять спам, выдавать мут и исключать.`, "", "Если это вышло случайно, верните права.", RIGHTS_PATH, "Всё включится само."].join("\n");
    for (const id of [...new Set([...(inv && was.admins.includes(inv) ? [inv] : []), ...was.admins])].slice(0, 5)) {
      if (await this.d.dm(id, { text }).then(() => true, () => false)) return;
    }
  }
  /** Кнопки под известием о правах: нажимает админ прямо в беседе. */
  async pick(u: number, peer: number, k: string): Promise<View> {
    if (k === "chk") {
      const on = await this.d.chat.refreshAdmins(peer);
      return { text: "", snack: on ? "✅ Права есть. Повторите команду" : "Прав пока нет: назначьте меня администратором" };
    }
    if (k === "fine") return this.d.panel(u, peer, "fine");
    const m = MODES[k as Mode];
    if (!m) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    await this.d.chat.need(peer, u, "settings");
    await this.press(u, peer, k);
    return {
      text: ["✅ Права администратора получены", "", `Выбран набор «${m.b.replace(/^\S+ /, "")}». Выбор сделан: ${await this.d.chat.link(u)}`, "", "Любую мелочь можно изменить в точечной настройке. Она откроется администратору в личных сообщениях."].join("\n"),
      kb: inline([pickRows[0]]), card: "su", snack: "Готово!",
    };
  }

  /** Шаг 1: права. */
  async first(peer: number, admin: boolean): Promise<View> {
    const on = already(await this.d.store.chat(peer));
    if (admin) return this.modes(peer, "✅ Права администратора есть.", on);
    return {
      text: [
        `⚙ Настроим ${await this.name(peer)} за минуту`, "",
        ...on, "Шаг 1 из 3. Права", "",
        "Чтобы убирать спам и видеть, кто в беседе админ, мне нужны права администратора:",
        RIGHTS_PATH, "Как только выдадите, я сам напишу об этом в беседе.", "",
        "Для одних игр права не нужны.",
      ].join("\n"),
      kb: inline([[btn.cb("✅ Готово, проверить", { a: "cw", k: "chk", c: peer }, "positive")], [btn.cb("🎮 Только игры", { a: "cw", k: "fun", c: peer }), this.memoBtn(peer)]]),
    };
  }

  private memoBtn = (peer: number) => btn.cb("📘 Памятка", { a: "cw", k: "mem", c: peer });

  private async modes(peer: number, top: string, on: string[] = []): Promise<View> {
    return {
      text: [
        `⚙ Настраиваем ${await this.name(peer)}`, "", top, "", ...on, "Шаг 2 из 3. Чем мне заняться?", "",
        ...(Object.values(MODES)).flatMap((m) => [m.b, ...m.what.map((w) => `      ${w}`), ""]),
        "Любую мелочь потом можно поменять: напишите в беседе «Эль, настройки».",
      ].join("\n"),
      kb: inline([(["ord", "fun"] as const).map((k) => btn.cb(MODES[k].b, { a: "cw", k, c: peer })), [btn.cb(MODES.all.b, { a: "cw", k: "all", c: peer }, "positive"), this.memoBtn(peer)], [btn.cb("⚙ Точечная настройка", { a: "cw", k: "fine", c: peer }, "primary")]]),
    };
  }

  /** Настраивает админ. Пока у бота нет прав, ВК не говорит, кто админ: тогда игры может включить тот, кто добавил бота. */
  private async allow(peer: number, u: number, games: boolean): Promise<void> {
    try {
      await this.d.chat.need(peer, u, "settings");
    } catch (e) {
      const c = await this.d.store.chat(peer);
      if (!games || c.bot_admin || c.ext?.inv !== u) throw e;
    }
  }

  async press(u: number, peer: number, k: string): Promise<View> {
    if (!isChat(peer)) throw new GameError("Это настройка беседы.");
    if (k === "mem") return memo(peer);
    if (k === "fine") return this.d.fine(u, peer);
    if (k === "chk" || k === "start") {
      const admin = await this.d.chat.refreshAdmins(peer);
      if (!admin && k === "chk") return { text: "", snack: "Прав пока нет: назначьте меня администратором" };
      await this.allow(peer, u, true); // ссылку с номером беседы может открыть кто угодно
      return this.first(peer, admin);
    }
    if (k === "raid" || k === "nokb") {
      await this.allow(peer, u, true);
      const v = k === "raid" ? await this.d.raid(u, peer) : await this.d.chat.setBottom(peer, "off");
      if (!v.text) return v;
      if (k === "nokb") await this.d.say(peer, v);
      return { text: k === "raid" ? "👹 Набег начался. Загляните в беседу и зовите остальных!" : "⌨ Кнопки внизу беседы убраны. Вернуть: напишите там «Эль, кнопки».", fresh: true };
    }
    const m = MODES[k as Mode];
    if (!m) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    await this.allow(peer, u, k === "fun");
    const on = (x: boolean) => (x ? "on" : "off");
    for (const [key, v] of [["antilink", m.mod], ["antiflood", m.mod], ["antibots", m.mod], ["antimat", k === "ord"]] as const) await this.d.store.chatSet(peer, key, on(v));
    const admin = m.mod ? (await this.d.chat.perms(peer, u)).botAdmin : true;
    // беседа видит только готовый результат, вместе с ним меняются нижние кнопки
    const kb = await this.d.chat.setBottom(peer, m.play ? "four" : "off");
    await this.d.say(peer, { ...kb, text: ["✅ Беседа настроена", "", ...m.what.map((w) => `• ${w}`), "", "Все команды: «Эль, помощь»"].join("\n") }).catch((e) => console.error("setup kb", e));
    return {
      text: [
        `${m.t} включён`, "", ...m.what.map((w) => `• ${w}`),
        ...(admin ? [] : ["", "⚠ Удалять сообщения смогу, когда назначите меня администратором."]),
        "", "Шаг 3 из 3. Проверим вместе?", "Набег: враг у ворот, бьют все участники. Герой для этого не нужен.",
        "", "Переходите с другого бота? Напишите в беседе «Эль, переезд».",
      ].join("\n"),
      kb: inline([[btn.cb("👹 Начать набег", { a: "cw", k: "raid", c: peer }, "negative")], [this.memoBtn(peer), ...(m.play ? [btn.cb("🚫 Убрать", { a: "cw", k: "nokb", c: peer })] : [])]]),
      snack: "Готово!",
    };
  }
}
