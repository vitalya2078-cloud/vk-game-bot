// Привет беседе: в других чатах люди здороваются командой «привет» и ждут ответа бота. У нас на первый привет дня
// Летописец отвечает строкой и даёт искры (общий дневной предел искр за игры). Дальше в этот день молчит, чтобы не засорять чат.
// Обращение к базе только когда сообщение и есть привет. Выключатель админа: «приветы выкл» (ext.gh = false).

import type { View } from "./bot.ts";
import type { ChatModule } from "./chat.ts";
import type { Ask, Pack } from "./packs.ts";
import { mskDay } from "./progress.ts";
import type { Store } from "./store.ts";
import { WIN } from "./glue.ts";

export const GREET = { n: 3 };
/** Привет целиком, без просьб и разговора: «привет», «всем привет», «доброе утро, беседа». */
export const GREET_RE =
  /^(?:(?:всем|всех) )?(?:привет(?:ик|ики|ствую|ствую всех)?|приветик всем|здравствуйте|здрасте|здаров[ао]?|хай|салют|доброе утро|доброго утра|добрый день|добрый вечер|доброго дня|доброго вечера)(?: (?:всем|все|всех|народ|ребята|ребят|беседа|друзья|честной народ))?$/;

const LINES = [
  (w: string) => `👋 ${w}, и вам привет! Записал в летопись, что вы сегодня с нами.`,
  (w: string) => `👋 Привет, ${w}! Беседа стала на одну улыбку светлее.`,
  (w: string) => `👋 ${w}, рад видеть! Перо уже скрипит.`,
  (w: string) => `👋 Здравствуйте, ${w}! Садитесь ближе к огню.`,
  (w: string) => `👋 ${w}, привет! Первый привет за день летопись награждает.`,
];

export const isGreet = (t: string) => GREET_RE.test(t.replace(/[,!.)]+/g, " ").replace(/\s+/g, " ").trim());

export class Greet implements Pack {
  readonly id = "gh";
  /** отвечать ли на приветы (в тестах выключено: там «привет» - обычная реплика; включает только greet-тест) */
  on = true;
  constructor(private c: ChatModule, private st: Store, private now: () => number) {}

  async command(x: Ask): Promise<View | null> {
    if (!x.inChat) return null;
    const sw = x.t.match(/^приветы (вкл|выкл)$/);
    if (sw) {
      await this.c.need(x.peer, x.u, "settings");
      await this.c.extra.setExt(x.peer, { gh: sw[1] === "вкл" ? null : false });
      return { text: sw[1] === "вкл" ? "👋 На первый привет дня снова отвечаю и дарю искры." : "👋 На приветы больше не отвечаю. Вернуть: «приветы вкл»." };
    }
    // ответом кому-то - это разговор двоих
    if (!this.on || x.to || x.u <= 0 || !isGreet(x.t)) return null;
    if ((await this.c.extra.ext(x.peer)).gh === false) return null;
    const now = this.now(), got = await this.st.greet(x.peer, x.u, mskDay(now), GREET.n, WIN.cap);
    if (got < 0) return null; // сегодня уже здоровался
    const who = await this.c.link(x.u), line = LINES[Math.floor((now / 1000) % LINES.length)](who);
    return { text: got > 0 ? `${line}\n🎇 +${got} ${got === 1 ? "искра" : got < 5 ? "искры" : "искр"}` : line };
  }
}
