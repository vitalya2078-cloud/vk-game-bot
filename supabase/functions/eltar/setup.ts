// Мастер настройки беседы: сразу после добавления бота. Права → режим → первая общая игра, всё кнопками.

import type { ChatModule } from "./chat.ts";
import { CHAT_PEER } from "./chat.ts";
import { GameError } from "./engine.ts";
import type { Store } from "./store.ts";
import { btn, HIDE_KB, inline } from "./vk.ts";
import type { View } from "./bot.ts";

type Mode = "ord" | "fun" | "all";
const MODES: Record<Mode, { b: string; t: string; what: string[]; mod: boolean; play: boolean }> = {
  ord: { b: "🛡 Порядок", t: "🛡 Режим «Порядок»", what: ["ссылки, мат и флуд убираю", "чужих ботов не пускаю", "игры по команде «меню»"], mod: true, play: false },
  fun: { b: "🎮 Игры", t: "🎮 Режим «Игры»", what: ["игры внизу экрана", "сообщения не удаляю"], mod: false, play: true },
  all: { b: "✨ Всё сразу", t: "✨ Режим «Всё сразу»", what: ["игры внизу экрана", "ссылки и флуд убираю", "чужих ботов не пускаю"], mod: true, play: true },
};

export class ChatSetup {
  constructor(private d: { store: Store; chat: ChatModule; keyboard: () => View["kb"]; say: (peer: number, v: View) => Promise<unknown> }) {}

  /** Шаг 1: права. Кнопки жмёт только админ беседы. */
  first(admin: boolean): View {
    return admin ? this.modes("✅ Права администратора есть.") : {
      text: [
        "⚙ Настроим беседу за минуту (кнопки для админов)", "",
        "Шаг 1 из 3. Права", "",
        "Чтобы убирать спам, мне нужны права администратора:",
        "Настройки беседы → Участники → Летописец → Назначить администратором.", "",
        "Для одних игр права не нужны.",
      ].join("\n"),
      kb: inline([[btn.cb("✅ Готово, проверить", { a: "cw", k: "chk" }, "positive")], [btn.cb("🎮 Только игры", { a: "cw", k: "fun" })]]),
    };
  }

  private modes(top: string): View {
    return {
      text: [
        top, "", "Шаг 2 из 3. Чем мне заняться?", "",
        ...(Object.values(MODES)).flatMap((m) => [m.b, ...m.what.map((w) => `      ${w}`), ""]),
        "Любую мелочь потом можно поменять: «Эль, настройки».",
      ].join("\n"),
      kb: inline([(["ord", "fun"] as const).map((k) => btn.cb(MODES[k].b, { a: "cw", k })), [btn.cb(MODES.all.b, { a: "cw", k: "all" }, "positive")]]),
    };
  }

  async press(u: number, peer: number, k: string): Promise<View> {
    if (peer < CHAT_PEER) throw new GameError("Это настройка беседы.");
    if (k === "chk" || k === "start") {
      const admin = await this.d.chat.refreshAdmins(peer);
      await this.d.chat.need(peer, u, "settings");
      if (!admin && k === "chk") return { text: "", snack: "Прав пока нет: назначьте меня администратором" };
      return this.first(admin);
    }
    const m = MODES[k as Mode];
    if (!m) throw new GameError("Кнопка устарела.");
    await this.d.chat.need(peer, u, "settings");
    const on = (x: boolean) => (x ? "on" : "off");
    for (const [key, v] of [["antilink", m.mod], ["antiflood", m.mod], ["antibots", m.mod], ["antimat", k === "ord"]] as const) await this.d.store.chatSet(peer, key, on(v));
    const admin = m.mod ? (await this.d.chat.perms(peer, u)).botAdmin : true;
    await this.d.say(peer, m.play ? { text: "🎮 Игры беседы теперь внизу экрана.", kb: this.d.keyboard() } : { text: "⌨ Кнопки игр внизу убраны. Вернуть: «Эль, кнопки».", kb: HIDE_KB })
      .catch((e) => console.error("setup kb", e));
    return {
      text: [
        `${m.t} включён`, "", ...m.what.map((w) => `• ${w}`),
        ...(admin ? [] : ["", "⚠ Удалять сообщения смогу, когда назначите меня администратором."]),
        "", "Шаг 3 из 3. Проверим вместе?", "Набег: враг у ворот, бьют все участники. Герой для этого не нужен.",
      ].join("\n"),
      kb: inline([[btn.cb("👹 Начать набег", { a: "cmA", t: "game", k: "raid" }, "negative")], [btn.cb("📜 Что ты умеешь", { a: "cc", t: "game" })]]),
      snack: "Готово!",
    };
  }
}
