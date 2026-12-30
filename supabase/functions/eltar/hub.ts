// Одно целое: карточка участника, дом беседы, общие вкладки недели, искры за игры и привязанность за дела.

import { repCard, repGoal } from "./letopis.ts";
import { solid } from "./newcomer.ts";
import { ruled } from "./rich.ts";
import { titleOf, worth } from "./delo.ts";
import { own as asIs } from "./call.ts";
import { ChatModule } from "./chat.ts";
import { rankName, rankOf } from "./chat2.ts";
import { alive, rolesOf } from "./person.ts";
import { ChatGames, fortLevel } from "./chatgames.ts";
import { fedToday, petNew, petPic } from "./chatpet.ts";
import { CLASSES } from "./content.ts";
import { plural } from "./foes.ts";
import { weekId } from "./event.ts";
import { STAGES, stageOf } from "./gifts.ts";
import { mskDay } from "./progress.ts";
import { treeYear } from "./season.ts";
import { bingoCard, levelLine } from "./sparks.ts";
import type { Store } from "./store.ts";
import { btn, fmt, inline, daysN } from "./vk.ts";
import { bdLine } from "./chat3.ts";
import type { View } from "./bot.ts";

const RANK_EMOJI = ["👤", "🔰", "🛡", "⚔", "👑", "👑"];

export class Hub {
  constructor(private c: ChatModule, private st: Store, private now: () => number) {}

  /** Карточка участника: всё о нём в этой беседе на одном экране. */
  async card(peer: number, who: number, me: number, rep = false): Promise<View> {
    const day = mskDay(this.now());
    const [m, c, hero, s, near, cir, n, sum, bz, pg] = await this.st.together(() => Promise.all([
      this.st.cardOf(peer, who), this.st.chat(peer), this.st.getPlayer(who), this.st.sparkGet(peer, who, day), this.st.bondList(peer, who, 1), this.st.circleOf(peer, who), this.st.userCounts(peer, who), this.st.newcomer(who), this.st.bzGet(who), this.c.news.page(who),
    ]));
    const rank = rankOf(c, who, m.role, m.ext?.ar), e = m.ext ?? {}, own = who === me, hid = !!e.ah && !own; // анкету человек скрыл
    const date = (iso: string) => new Date(iso).toLocaleDateString("ru-RU", { timeZone: "Europe/Moscow" }), cap = (x: string) => x[0].toUpperCase() + x.slice(1);
    const all = rolesOf(c.ext), roles = (e.rl ?? []).filter((r) => all[r]).map((r) => `${all[r].b} ${all[r].n}`);
    const pair: string[] = [];
    if (m.partner) pair.push(`💍 В браке с ${await this.c.link(m.partner, "ins")}: ${daysN(Math.floor((this.now() - Date.parse(m.since!)) / 86_400_000))}`);
    const b = near[0], mate = b ? (Number(b.a) === who ? Number(b.b) : Number(b.a)) : 0;
    if (b && (Number(b.xp) || b.love)) {
      const love = !!b.love || mate === m.partner, st = STAGES[stageOf(Number(b.xp))][love ? 2 : 1];
      pair.push(mate === m.partner ? `      «${st}», 💗 ${fmt(Number(b.xp))}` : `${b.love ? "💘" : "🤝"} Ближе всех ${await this.c.link(mate)}: «${st}»`);
    }
    const mute = m.muted_until && Date.parse(m.muted_until) > Date.now()
      ? new Date(m.muted_until).toLocaleString("ru-RU", { timeZone: "Europe/Moscow", hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" }) : "";
    const aw = alive(m.awards, this.now()), top = [...aw].sort((x, y) => (y.d ?? 1) - (x.d ?? 1));
    const long = m.first_seen ? Math.max(0, Math.floor((this.now() - Date.parse(m.first_seen)) / 86_400_000)) : 0;
    const w = { w: who };
    return {
      text: ruled([
        [
          `📇 ${await this.c.link(who, "nom", true)}${e.badge ? ` ${e.badge}` : ""}`,
          `${RANK_EMOJI[rank]} ${cap(rankName(rank, c.ext?.rnames))}`, ...(roles.length ? [roles.join(", ")] : []),
          ...(e.ttl ? [`🎖 ${e.ttl}`] : []), ...(e.motto ? [`🪶 «${asIs(e.motto)}»`] : []),
        ],
        [...(m.nick ? [`🏷 Прозвище: ${m.nick}`] : []), ...(hid ? [] : pg.lines), ...(e.bd && !hid ? [`🎂 День рождения: ${bdLine(e.bd, e.by, this.now())}`] : [])],
        m.about && !hid ? ["📝 О себе", ...solid(m.about)] : [],
        [
          `💬 Сегодня ${fmt(n.d)}, неделя ${fmt(n.w)}, месяц ${fmt(n.m)}`, `📊 Всего ${fmt(m.msgs)}${sum.all > m.msgs ? `, во всех беседах ${fmt(sum.all)}` : ""}`,
          [`${levelLine(s.xp)}, ${s.place}-е место`, `🎇 ${fmt(s.n)}`, ...(m.rep || rep ? [`⭐ ${m.rep}`] : [])].join(" · "),
          ...(m.warns || mute || e.immune ? [[...(m.warns ? [`⚠ Варны: ${m.warns}/${c.warn_limit}`] : []), ...(mute ? [`🔇 Мут до ${mute}`] : []), ...(e.immune ? [`🛡 Иммунитет до ранга ${e.immune}`] : [])].join(" · ")] : []),
          ...(m.first_seen ? [`📅 С ${date(m.first_seen)}, ${long ? `${fmt(long)} ${plural(long, "день", "дня", "дней")}` : "первый день"}`] : []),
          ...(!own && m.last_msg_at ? [`🕒 Последнее сообщение: ${this.ago(m.last_msg_at)}`] : []),
        ],
        [
          ...(top.length ? [`🏅 Награды (${top.length}): ${top.slice(0, 3).map((a) => a.n).join(", ")}${top.length > 3 ? "…" : ""}`] : []),
          ...(cir ? [`⛺ Кружок: ${cir.name}`] : []),
          ...(hero ? [`⚔ Герой: ${CLASSES[hero.cls]?.emoji ?? ""} ${hero.name}, ${hero.level} ур.`] : []),
          ...(bz && c.ext?.dl !== false ? [`💼 ${titleOf(worth({ cash: Number(bz.cash), data: bz.data }))[2]}, ${fmt(Number(bz.cash))} 💰`] : []),
          ...pair, ...(m.invited_by ? [`🤝 По приглашению: ${await this.c.link(m.invited_by)}`] : []),
        ],
      ]),
      // w - хозяин карточки: его данные и откроются, кто бы ни нажал
      kb: inline([
        [btn.cb("📝 Анкета", { a: "anV", ...w }), btn.cb("🏅 Награды", { a: "awV", ...w })],
        [btn.cb("⛺ Кружок", { a: "crm", ...w }), btn.cb("🔖 Закладки", { a: "bkV", ...w })],
        [btn.cb("💞 Отношения", { a: "gfR", ...w }), btn.cb("🧺 Полка", { a: "gfS", ...w })],
      ]),
      priv: true,
    };
  }

  /** «Реп»: только репутация человека, без остального профиля. */
  async rep(peer: number, who: number): Promise<View> {
    const m = await this.st.cardOf(peer, who), r = m.rep ?? 0, sign = (n: number) => `${n > 0 ? "+" : ""}${fmt(n)}`;
    // картинка рисуется после ответа, поэтому и место узнаём тогда же
    const draw = async () => {
      const [p, n] = await Promise.all([this.st.repPlace(peer, who), this.c.names([who])]), goal = repGoal(r);
      return this.c.upload(peer, await repCard({
        name: n.get(who) ?? "", rep: r,
        rows: [
          p.place ? ["Место в беседе", `${fmt(p.place)} из ${fmt(p.of)}`] : ["Написано сообщений", fmt(m.msgs)],
          [r < 0 ? "До нуля" : `До ${fmt(goal)}`, `ещё ${fmt(goal - r)}`], ["За неделю", sign(p.week)],
        ],
      }));
    };
    return {
      pic: draw,
      text: `⭐ Репутация ${await this.c.link(who, "gen", true)}: ${fmt(r)}`,
      priv: true,
    };
  }

  /** «Кто я»: только главное в этой беседе. Всё остальное - по кнопкам. */
  async brief(peer: number, who: number): Promise<View> {
    const [m, c, s] = await this.st.together(() => Promise.all([this.st.cardOf(peer, who), this.st.chat(peer), this.st.sparkGet(peer, who, mskDay(this.now()))]));
    const e = m.ext ?? {}, rank = rankOf(c, who, m.role, e.ar), all = rolesOf(c.ext), roles = (e.rl ?? []).filter((r) => all[r]).map((r) => `${all[r].b} ${all[r].n}`), title = rankName(rank, c.ext?.rnames);
    const mute = !!m.muted_until && Date.parse(m.muted_until) > this.now(), w = { w: who };
    return {
      text: [
        `📇 ${await this.c.link(who, "nom", true)}${e.badge ? ` ${e.badge}` : ""}${m.nick ? ` («${m.nick}»)` : ""}`,
        [`${RANK_EMOJI[rank]} ${title[0].toUpperCase()}${title.slice(1)}`, ...roles].join(" · "),
        [`${levelLine(s.xp)}, ${s.place}-е место`, `💬 ${fmt(m.msgs)}`, ...(m.rep ? [`⭐ ${m.rep}`] : [])].join(" · "),
        ...(m.warns || mute ? [[...(m.warns ? [`⚠ Варны: ${m.warns}/${c.warn_limit}`] : []), ...(mute ? ["🔇 Сейчас в муте"] : [])].join(" · ")] : []),
      ].join("\n"),
      kb: inline([[btn.cb("📇 Профиль", { a: "isM", ...w }, "primary"), btn.cb("📝 Анкета", { a: "anV", ...w })]]), priv: true,
    };
  }

  private ago(iso: string): string {
    const min = Math.max(0, Math.floor((this.now() - Date.parse(iso)) / 60_000)), h = Math.floor(min / 60), d = Math.floor(h / 24);
    return min < 1 ? "только что" : min < 60 ? `${min} мин назад` : h < 24 ? `${h} ч назад` : `${d} ${plural(d, "день", "дня", "дней")} назад`;
  }

  /** Дом беседы: всё общее хозяйство на одном экране. */
  async house(peer: number): Promise<View> {
    const now = this.now(), week = weekId(now), day = mskDay(now), card = bingoCard(peer, week);
    const [c, pet, bank, bg, rate] = await Promise.all([
      this.st.chat(peer), this.st.petGet(peer, petNew(peer)), this.st.bankView(peer), this.st.bingoGet(peer, week), this.st.chatRating(1, peer),
    ]);
    const f = fortLevel(c.fort_xp ?? 0), fed = fedToday(pet.state, day), done = card.filter((x, i) => Number(bg?.got?.[i]?.n ?? 0) >= x.n).length;
    const xmas = !!treeYear(now);
    return {
      text: [
        "🏡 Дом беседы", ChatModule.safeTitle(c.title), "",
        `🏰 Застава: ${f.lvl} уровень`, `      до следующего: ${fmt(Math.max(0, f.to - (c.fort_xp ?? 0)))}, растёт от набегов и кладов`,
        `${petPic(pet.state.k, pet.lvl)} ${pet.state.n}: ${pet.lvl} уровень`, `      ${fed ? `сегодня кормили: ${fed} ${plural(fed, "раз", "раза", "раз")}` : "сегодня ещё голоден"}`,
        `🏦 Казна: ${fmt(bank.gold)} 🪙`,
        `🎯 Бинго недели: ${done} из ${card.length}`,
        ...(xmas ? ["🎄 Ёлка наряжается, подарки в полночь"] : []),
        ...(rate.me ? [`🏆 Среди бесед: ${rate.me.place} место из ${rate.total}`] : []),
        "", !fed ? "Сейчас полезнее всего покормить питомца." : done < card.length ? "До конца недели можно закрыть ещё пару клеток бинго." : "Дом в порядке. Самое время для набега!",
      ].join("\n"),
      kb: inline([
        [btn.cb(ChatGames.LABEL.fort, { a: "cgm", k: "fort" }, "primary"), btn.cb(ChatGames.LABEL.pet, { a: "cgm", k: "pet" }, fed ? "secondary" : "positive")],
        [btn.cb("🏦 Казна", { a: "ue", k: "bank" }), btn.cb("🎯 Бинго", { a: "isB" })],
        [...(xmas ? [btn.cb("🎄 Ёлка", { a: "trV" }, "positive")] : []), btn.cb("📰 Газета", { a: "npG" })],
        [btn.cb("🏆 Беседы", { a: "cmA", t: "act", k: "chats" })],
      ]),
      priv: true,
    };
  }
}
