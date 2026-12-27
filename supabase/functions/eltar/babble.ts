// Болтливый Эль: запоминает фразы беседы (без авторов, ссылок, имён и мата) и складывает из них свою чушь. Изначально выключен.
import type { View } from "./bot.ts";
import { ChatModule } from "./chat.ts";
import { wordHit } from "./chat3.ts";
import { GameError, type Rng } from "./engine.ts";
import { quoteCard } from "./memes.ts";
import type { Memes } from "./memes.ts";
import type { Ask, Pack } from "./packs.ts";
import { babble, SAY } from "./phrases.ts";
import { mskDay } from "./progress.ts";
import type { Store } from "./store.ts";

export class Babble implements Pack {
  readonly id = "bab";
  constructor(private c: ChatModule, private st: Store, private rng: Rng, private now: () => number, private memes: Memes) {}

  async command(x: Ask): Promise<View | null> {
    if (!x.inChat) return null;
    const { t, peer, u } = x;
    if (/^(?:сболтни|болтни|болтни что-?нибудь|скажи что-?нибудь|ляпни)$/.test(t)) {
      const s = await this.line(peer);
      if (await this.st.use(peer, 0, "сболтни", 0, 1, mskDay(this.now()), this.now())) throw new GameError("Дайте Элю подумать минутку.");
      return { text: `💬 ${s}`, plain: true, fresh: true };
    }
    if (/^(?:мем беседы|мем из беседы|мудрость беседы)$/.test(t)) {
      const s = await this.line(peer);
      const title = ChatModule.safeTitle((await this.st.chat(peer)).title);
      return this.memes.fromWords(x, s, (day) => quoteCard({ text: s, who: "Эль, со слов беседы", day, chat: title, face: null }));
    }
    if (/^(?:забудь все|забудь фразы|забудь беседу)$/.test(t)) {
      await this.c.need(peer, u, "settings");
      const n = await this.st.phrasesDrop(peer);
      return { text: n ? `🧹 Забыл всё, что слышал: ${n}. Начинаю с чистого листа.` : "🧹 Забывать нечего: я ничего не запомнил." };
    }
    if (/^(?:не запоминай меня|запоминай меня|можно запоминать меня)$/.test(t)) {
      const no = t.startsWith("не");
      await this.st.memberExt(peer, u, { hush: no ? true : null });
      return { text: no ? "🙊 Ваши фразы больше не запоминаю. Вернуть: «запоминай меня»." : "👂 Снова слушаю вас.", note: true };
    }
    return null;
  }
  /** Пора вставить своё слово. */
  async due(peer: number): Promise<void> {
    const r = await this.heard(peer);
    if (r.l.length >= SAY.min) await this.c.say(peer, babble(r.l, this.rng));
  }
  /** Запретные слова беседы в свою речь не пускаем. */
  private async heard(peer: number): Promise<{ n: number; l: string[] }> {
    const r = await this.st.phrases(peer, SAY.take), bad = (await this.c.extra.ext(peer)).words ?? [];
    return { n: r.n, l: bad.length ? r.l.filter((x) => !wordHit(x, bad)) : r.l };
  }
  private async line(peer: number): Promise<string> {
    if (!(await this.c.extra.ext(peer)).say) throw new GameError("Эль здесь не болтает. Админ может включить: «настройки», раздел «Живое», «Болтовня».");
    const r = await this.heard(peer);
    if (r.l.length < SAY.min) throw new GameError(`Пока слушаю и учусь. Фраз запомнил: ${r.l.length} из ${SAY.min}.`);
    return babble(r.l, this.rng);
  }
}
