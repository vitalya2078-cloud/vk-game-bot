// Одно целое: карточка участника, дом беседы, общие вкладки недели, искры за игры и привязанность за дела.

import { ChatModule } from "./chat.ts";
import { rankName } from "./chat2.ts";
import { ChatGames, fortLevel } from "./chatgames.ts";
import { fedToday, petNew, petPic } from "./chatpet.ts";
import { CLASSES } from "./content.ts";
import { plural } from "./foes.ts";
import { weekId } from "./event.ts";
import { STAGES, stageOf } from "./gifts.ts";
import { mskDay } from "./progress.ts";
import { treeYear } from "./season.ts";
import { bingoCard, levelLine, levelOf, LEVELS } from "./sparks.ts";
import type { Store } from "./store.ts";
import { btn, fmt, inline } from "./vk.ts";
import type { View } from "./bot.ts";

const RANK_EMOJI = ["👤", "🔰", "🛡", "⚔", "👑", "👑"];

export class Hub {
  constructor(private c: ChatModule, private st: Store, private now: () => number) {}

  /** Карточка участника: всё о нём в этой беседе на одном экране. */
  async card(peer: number, who: number, me: number): Promise<View> {
    const day = mskDay(this.now());
    const [m, c, hero, s, near, cir] = await Promise.all([
      this.st.chatMember(peer, who), this.st.chat(peer), this.st.getPlayer(who), this.st.sparkGet(peer, who, day), this.st.bondList(peer, who, 1), this.st.circleOf(peer, who),
    ]);
    const rank = c.admins.includes(who) ? 5 : Math.min(4, m.role), lvl = levelOf(s.xp), next = LEVELS[lvl + 1], e = m.ext ?? {};
    const date = (iso: string) => new Date(iso).toLocaleDateString("ru-RU", { timeZone: "Europe/Moscow" });
    const pair: string[] = [];
    if (m.partner) pair.push(`💍 В браке с ${await this.c.link(m.partner, "ins")}: ${Math.floor((this.now() - Date.parse(m.since!)) / 86_400_000)} дн.`);
    const b = near[0], mate = b ? (Number(b.a) === who ? Number(b.b) : Number(b.a)) : 0;
    if (b && (Number(b.xp) || b.love)) {
      const love = !!b.love || mate === m.partner, st = STAGES[stageOf(Number(b.xp))][love ? 2 : 1];
      pair.push(mate === m.partner ? `      «${st}», 💗 ${fmt(Number(b.xp))}` : `${b.love ? "💘" : "🤝"} Ближе всех ${await this.c.link(mate)}: «${st}»`);
    }
    const mute = m.muted_until && Date.parse(m.muted_until) > Date.now()
      ? new Date(m.muted_until).toLocaleString("ru-RU", { timeZone: "Europe/Moscow", hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" }) : "";
    const aw = m.awards ?? [];
    const own = who === me;
    return {
      text: [
        `📇 ${await this.c.link(who)}${e.badge ? ` ${e.badge}` : ""}`,
        ...(e.ttl ? [`🎖 ${e.ttl}`] : []), ...(e.motto ? [`🪶 «${e.motto}»`] : []),
        ...(m.nick ? [`🏷 Прозвище: ${m.nick}`] : []),
        ...(rank >= 1 ? [`${RANK_EMOJI[rank]} Ранг ${rank}: ${rankName(rank, c.ext?.rnames)}`] : []),
        "",
        `${levelLine(s.xp)}, ${s.place}-е место`,
        `🎇 Искры: ${fmt(s.n)}`,
        `💬 Сообщений: ${fmt(m.msgs)} (#${m.rank_msgs} в беседе)`,
        `⭐ Репутация: ${m.rep > 0 ? "+" : ""}${m.rep}`,
        ...(m.warns ? [`⚠ Варны: ${m.warns}/${c.warn_limit}`] : []), ...(mute ? [`🔇 Мут до ${mute}`] : []), ...(e.immune ? [`🛡 Иммунитет до ранга ${e.immune}`] : []),
        ...(pair.length ? ["", ...pair] : []),
        "",
        ...(hero ? [`⚔ Герой: ${CLASSES[hero.cls]?.emoji ?? ""} ${hero.name}, ${hero.level} ур.`] : []),
        ...(cir ? [`⛺ Кружок: ${cir.name}`] : []),
        ...(aw.length ? [`🏅 Награды (${aw.length}): ${aw.slice(-3).map((a) => a.n).join(", ")}${aw.length > 3 ? "…" : ""}`] : []),
        ...(e.bd ? [`🎂 День рождения: ${e.bd.slice(3)}.${e.bd.slice(0, 2)}`] : []),
        ...(m.about ? [`📝 О себе: ${m.about}`] : []),
        ...(m.first_seen ? [`📅 В беседе с ${date(m.first_seen)}`] : []),
        ...(m.invited_by ? [`🤝 Пригласил: ${await this.c.link(m.invited_by)}`] : []),
        ...(own ? ["", ...(next ? [`📈 До «${next[2]}» сообщений: ${fmt(next[0] - s.xp)}`] : []), "🎇 Искры дают за общение и победы в играх, на них дарят подарки."] : []),
      ].join("\n"),
      kb: inline(own
        ? [[btn.cb("💞 Отношения", { a: "gfR" }), btn.cb("🎁 Подарки", { a: "gfL" })], [btn.cb("🏆 Топ уровней", { a: "isT" }), btn.cb("🏡 Дом беседы", { a: "hb" })]]
        : [[btn.cb("📇 Моя карточка", { a: "isM" })]]),
      priv: true,
    };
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
