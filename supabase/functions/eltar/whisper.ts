// Записки без подписи: человек пишет боту в личку, в беседу приходит текст без имени. С 7 по 14 февраля - ещё и валентинки.
// Включает админ («записки вкл»). Автор хранится только в базе; по жалобе записка снимается, а автору на неделю закрывается почта.
import { isChat } from "./peers.ts";
import type { IncomingMessage, View } from "./bot.ts";
import { badLetter } from "./bottle.ts";
import { CHAT_PEER, ChatModule } from "./chat.ts";
import type { TableRow } from "./chatlife.ts";
import { GameError, type Rng } from "./engine.ts";
import { mskDay } from "./progress.ts";
import type { Store } from "./store.ts";
import { btn, type Button, inline, type Payload } from "./vk.ts";

const DAY = 86_400_000;
export const WHISPER = { perDay: 3, liveMs: 7 * DAY, stopDays: 7, flags: 3, inputMs: 15 * 60_000 };
/** u - автор; o - кого угадывать; g - кто уже пробовал; f - кто пожаловался; to - кому валентинка */
interface Note { u: number; t: string; o?: number[]; g?: number[]; f?: number[]; to?: number }
/** k - ждём не записку, а другой текст: ask - вопрос человеку, ans - ответ помощника (id вопроса), sta - пожелание тайному другу (id игры) */
export interface Draft { peer: number; at: number; v?: 1; to?: number; t?: string; k?: "ask" | "ans" | "sta"; id?: number }

/** Почта валентинок: 7-14 февраля по Москве. */
export const valentine = (now: number): boolean => {
  const d = mskDay(now).slice(5);
  return d >= "02-07" && d <= "02-14";
};

export class Whispers {
  constructor(private d: { chat: ChatModule; store: Store; rng: Rng; now: () => number; send(peer: number, v: View): Promise<unknown>; dm(ref: string): Promise<Button> }) {}

  private key(u: number): string {
    return `whi:${u}`;
  }
  private async draft(u: number): Promise<Draft | null> {
    const raw = await this.d.store.kvGet(this.key(u)), x = raw ? JSON.parse(raw) as Draft : null;
    return x && this.d.now() - x.at < WHISPER.inputMs ? x : null;
  }
  /** Кто разбирает текст, который ждали не для записки. */
  other: (u: number, x: Draft, raw: string) => Promise<View | null> = () => Promise.resolve(null);
  save(u: number, x: Draft | null): Promise<unknown> {
    return this.d.store.kvSet(this.key(u), x ? JSON.stringify(x) : "");
  }

  // ---------------- в беседе ----------------

  async command(m: IncomingMessage, text: string): Promise<View | null> {
    const low = text.toLowerCase().replace(/ё/g, "е").trim(), peer = m.peer_id;
    if (/^записки (?:вкл|выкл)$/.test(low)) {
      await this.d.chat.need(peer, m.from_id, "settings");
      return this.toggle(peer, low.endsWith("вкл") && !low.endsWith("выкл"));
    }
    if (!/^(?:записка|записки|анонимка|валентинка)$/.test(low)) return null;
    if (!(await this.d.chat.extra.ext(peer)).anon) return { text: "💌 Записки без подписи здесь выключены. Включает админ: «Эль, записки вкл».", note: true };
    return { text: "💌 Записка без подписи\n\nНапишите её мне в личку, а я передам беседе. Имени никто не увидит.", kb: inline([[await this.d.dm("zapiska")]]), note: true };
  }

  async toggle(peer: number, on: boolean): Promise<View> {
    await this.d.chat.extra.setExt(peer, { anon: on ? true : null });
    return {
      text: on ? "💌 Записки без подписи включены.\n\nНапишите мне в личку «записка», и я передам её сюда без имени. Не больше трёх в день от человека, без ругани и ссылок. Не понравилась? Жмите «🚩 Жалоба»." : "💌 Записки без подписи выключены.",
      ...(on ? { kb: inline([[await this.d.dm("zapiska")]]) } : {}),
    };
  }

  // ---------------- в личке ----------------

  async menu(u: number, val = false): Promise<View> {
    if (val && !valentine(this.d.now())) return { text: "💘 Почта валентинок работает с 7 по 14 февраля. А пока можно отправить обычную записку: «записка»." };
    const l = await this.d.store.whisperChats(u);
    if (!l.length) return { text: "💌 Записка без подписи\n\nПока ни в одной вашей беседе они не включены. Админ беседы пишет там: «Эль, записки вкл»." };
    if (l.length === 1) return this.pick(u, l[0].peer, val);
    return {
      text: `${val ? "💘 Валентинка" : "💌 Записка без подписи"}\n\nВ какую беседу передать?`,
      kb: inline(l.slice(0, 6).map((x) => [btn.cb(`💬 ${ChatModule.safeTitle(x.title).slice(0, 24)}`, { a: "wh", x: "c", c: x.peer, ...(val ? { v: 1 } : {}) })])),
    };
  }

  /** Можно ли этому человеку писать записки в эту беседу. */
  private async allowed(u: number, peer: number): Promise<void> {
    if (!(await this.d.store.whisperChats(u)).some((x) => x.peer === peer)) throw new GameError("В этой беседе записки выключены.");
    const m = await this.d.store.chatMember(peer, u), e = m.ext ?? {};
    if (m.muted_until && Date.parse(m.muted_until) > this.d.now()) throw new GameError("Вы сейчас в муте, записки тоже подождут.");
    if (Number(e.wb ?? 0) > this.d.now()) throw new GameError("На вашу записку пожаловались. Новые можно будет отправить через несколько дней.");
    if (e.wd?.d === mskDay(this.d.now()) && e.wd.n >= WHISPER.perDay) throw new GameError("Сегодня вы уже отправили три записки. Завтра можно снова.");
  }

  private async pick(u: number, peer: number, val: boolean): Promise<View> {
    await this.allowed(u, peer);
    if (val) {
      const l = (await this.d.store.chatTopPeriod(peer, 30, 9)).map((x) => x.user_id).filter((x) => x !== u).slice(0, 8), n = await this.d.chat.names(l);
      if (!l.length) return { text: "💘 В этой беседе пока некому писать: все молчат." };
      const b = l.map((x) => btn.cb((n.get(x) ?? `id${x}`).slice(0, 24), { a: "wh", x: "t", c: peer, t: x }));
      return { text: "💘 Кому валентинка?", kb: inline(b.reduce<Button[][]>((r, x, i) => (i % 2 ? r[r.length - 1].push(x) : r.push([x]), r), [])) };
    }
    await this.save(u, { peer, at: this.d.now() });
    return { text: `💌 Записка в беседу «${ChatModule.safeTitle((await this.d.store.chat(peer)).title)}»\n\nНапишите текст следующим сообщением, от 10 до 400 знаков. Имени никто не увидит, даже админ.\n\nПередумали? «отмена»` };
  }

  /** Следующее сообщение после «записка» - её текст. null - ничего не ждём. */
  async input(u: number, raw: string): Promise<View | null> {
    const x = await this.draft(u);
    if (!x || x.t) return null;
    if (/^(?:отмена|стоп|меню|начать)$/i.test(raw.trim())) {
      await this.save(u, null);
      return /^отм|^стоп/i.test(raw.trim()) ? { text: x.k ? "✖ Хорошо, не отправляю." : "💌 Записку не отправляю." } : null;
    }
    if (x.k) return this.other(u, x, raw);
    const bad = badLetter(raw);
    if (bad) return { text: `💌 ${bad}\n\nНапишите ещё раз или «отмена».` };
    const t = raw.trim();
    await this.save(u, { ...x, t, at: this.d.now() });
    return {
      text: `${x.to ? "💘 Валентинка" : "💌 Записка"} будет такой:\n\n«${t}»\n\n${x.to ? "Отправить?" : "Можно добавить угадайку: беседа увидит четыре имени, одно из них ваше. Угадали верно, и автор раскрыт."}`,
      kb: inline([[btn.cb("📨 Без имени", { a: "wh", x: "s" }, "positive"), ...(x.to ? [] : [btn.cb("🕵 С угадайкой", { a: "wh", x: "g" })])], [btn.cb("✖ Отмена", { a: "wh", x: "no" })]]),
    };
  }

  async press(u: number, peer: number, p: Payload): Promise<View> {
    const x = String(p.x);
    if (isChat(peer)) return this.inChat(u, peer, p, x);
    if (x === "c") return this.pick(u, Number(p.c), !!p.v);
    if (x === "t") {
      if (!valentine(this.d.now())) throw new GameError("Почта валентинок уже закрыта.");
      await this.allowed(u, Number(p.c));
      await this.save(u, { peer: Number(p.c), at: this.d.now(), v: 1, to: Number(p.t) });
      return { text: `💘 Валентинка для ${await this.d.chat.link(Number(p.t), "gen")}\n\nНапишите текст следующим сообщением, от 10 до 400 знаков.\n\nПередумали? «отмена»` };
    }
    const d = await this.draft(u);
    if (!d?.t) throw new GameError("Записка уже отправлена или устарела. Новая: «записка».");
    await this.save(u, null);
    if (x === "no") return { text: "💌 Записку не отправляю." };
    await this.allowed(u, d.peer);
    const st: Note = { u, t: d.t, ...(d.to ? { to: d.to } : {}) };
    if (x === "g" && !d.to) st.o = await this.suspects(d.peer, u);
    const now = this.d.now(), row = await this.d.store.tblOpen<Note>(d.peer, `whi${now.toString(36)}${Math.floor(this.d.rng() * 1e6).toString(36)}`, st, now + WHISPER.liveMs);
    const day = mskDay(now), e = (await this.d.store.chatMember(d.peer, u)).ext ?? {};
    await this.d.store.memberExt(d.peer, u, { wd: { d: day, n: e.wd?.d === day ? e.wd.n + 1 : 1 } });
    await this.d.send(d.peer, await this.card(row));
    return { text: `${d.to ? "💘 Валентинка" : "💌 Записка"} уже в беседе.${x === "g" && !st.o ? "\n\nУгадайку не добавил: в беседе пока мало активных участников." : ""}`, snack: "Отправлено" };
  }

  /** Автор и ещё трое активных, вперемешку. Мало людей - без угадайки: иначе ответ очевиден. */
  private async suspects(peer: number, u: number): Promise<number[] | undefined> {
    const l = (await this.d.store.chatTopPeriod(peer, 14, 20)).map((x) => x.user_id).filter((x) => x !== u);
    if (l.length < 3) return undefined;
    const mix = (a: number[]) => a.map((x) => [this.d.rng(), x]).sort((p, q) => p[0] - q[0]).map((x) => x[1]);
    return mix([u, ...mix(l).slice(0, 3)]);
  }

  private async card(r: TableRow<Note>, note = ""): Promise<View> {
    const s = r.state, p = { a: "wh", k: r.kind, i: r.id }, n = s.o ? await this.d.chat.names(s.o) : null;
    const b = (s.o ?? []).map((id, i) => btn.cb((n!.get(id) ?? `id${id}`).slice(0, 20), { ...p, x: `o${i}` }));
    return {
      text: [s.to ? `💘 Валентинка для ${await this.d.chat.link(s.to, "gen")}` : "💌 Записка без подписи", "", `«${s.t}»`, ...(s.o ? ["", "🕵 Кто это написал? У каждого одна попытка."] : []), ...(note ? ["", note] : [])].join("\n"),
      kb: inline([...b.reduce<Button[][]>((l, x, i) => (i % 2 ? l[l.length - 1].push(x) : l.push([x]), l), []), [btn.cb("🚩 Жалоба", { ...p, x: "f" })]]),
    };
  }

  private async inChat(u: number, peer: number, p: Payload, x: string): Promise<View> {
    const kind = String(p.k);
    if (!/^whi[a-z0-9]+$/.test(kind)) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    for (let i = 0; i < 5; i++) {
      const r = await this.d.store.tblGet<Note>(peer, kind);
      if (!r || r.id !== Number(p.i)) return { text: "", snack: "Эта записка уже в архиве" };
      const s = r.state, save = (done: boolean) => this.d.store.tblSave(r.id, r.version, s, done, Date.parse(r.until));
      if (x === "f") {
        if (s.f?.includes(u)) return { text: "", snack: "Жалоба уже принята" };
        s.f = [...(s.f ?? []), u];
        const off = s.to === u || s.f.length >= WHISPER.flags || (await this.d.chat.perms(peer, u)).rank >= 1;
        if (!(await save(off))) continue;
        if (!off) return { text: "", snack: "Жалоба принята. Ещё две, и записка исчезнет" };
        await this.d.store.memberExt(peer, s.u, { wb: this.d.now() + WHISPER.stopDays * DAY });
        await this.d.send(s.u, { text: "🚩 Вашу записку в беседе сняли по жалобе. Новые можно будет отправить через неделю. Имени вашего никто не узнал." }).catch(() => {});
        return { text: "🚩 Записку убрали по жалобе.", snack: "Записка убрана" };
      }
      const id = s.o?.[Number(x.slice(1))];
      if (x[0] !== "o" || !id) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
      if (u === s.u) return { text: "", snack: "Тсс, себя не выдавайте!" };
      if (s.g?.includes(u)) return { text: "", snack: "Попытка у каждого одна" };
      s.g = [...(s.g ?? []), u];
      if (!(await save(id === s.u))) continue;
      if (id !== s.u) return { text: "", snack: "Мимо! Это кто-то другой" };
      return { text: `💌 Записка раскрыта\n\n«${s.t}»\n\n🕵 ${await this.d.chat.link(u)} угадывает: это ${await this.d.chat.link(s.u)}!`, snack: "В точку!" };
    }
    throw new GameError("Все нажали сразу. Попробуйте ещё раз.");
  }
}
