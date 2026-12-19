// Экраны второй волны: меню «Ещё», зимняя ярмарка, пробуждение класса, бестиарий, карточка героя,
// конкурс «Первопроходец», война гильдий и страж гильдии.

import { CLASSES, LOCATIONS } from "./content.ts";
import { GameError, landsStudied, Player } from "./engine.ts";
import { ACHIEVEMENTS, PETS } from "./meta.ts";
import {
  AWAKEN, AWAKEN_LEVEL, AWAKEN_SWAP_GEMS, BESTIARY, EVENT, EVENT_PRIZES, GUILD_BOSS, GUILD_WAR, PIONEER,
} from "./meta2.ts";
import { arenaRating, titleOf } from "./progress.ts";
import { awakenOpen, awakenPath, buyPrize, chooseAwaken, eventActive, toys, weekId } from "./event.ts";
import { renderCard, PhotoUploader } from "./images.ts";
import { passFrame, passOf } from "./donut.ts";
import { wbDamage } from "./world.ts";
import { btn, Button, fmt, inline, mention } from "./vk.ts";
import { achLines, Ctx } from "./features.ts";
import type { View } from "./bot.ts";

export interface ExtraCtx extends Ctx {
  upload: PhotoUploader;
}

export const EXTRA_WORDS: Record<string, string> = {
  "ещё": "more", "еще": "more",
  "елка": "ev", "ёлка": "ev", "ярмарка": "ev", "событие": "ev", "игрушки": "ev",
  "пробуждение": "aw",
  "бестиарий": "bst",
  "карточка": "card",
  "первопроходцы": "pio", "конкурс": "pio",
  "страж": "gb",
  "войны": "gw", "война": "gw",
  "пропуск": "pass", "донат": "pass", "покровитель": "pass", "подписка": "pass", "донут": "pass",
  "подарок": "pgf",
};

export class Extra {
  constructor(private c: ExtraCtx) {}

  private hero(o?: number): Button {
    return btn.cb("👤 Герой", this.c.pl({ a: "hero" }, o));
  }

  // ================= меню «Ещё» =================

  /** owner - владелец бота: только ему видна кнопка фонда. */
  more(p: Player, o?: number, owner = false): View {
    const ev = eventActive(this.c.now());
    const lines = [
      "📚 Ещё разделы",
      "",
      "🎖 Титулы",
      "🤝 Друзья и приглашения",
      "🖼 Карточка героя картинкой",
      `✨ Пробуждение класса (с ${AWAKEN_LEVEL} уровня)`,
      "🏁 Конкурс «Первопроходец»",
      ...(ev ? [`${EVENT.emoji} ${EVENT.name}: ярмарка игрушек`] : []),
      "💳 Пропуск Эльтара: подписка VK Донат, сундуки кристаллов и бонусы",
      "",
      `🔔 Напоминания: ${p.data.noN ? "выключены" : "включены"} («уведомления вкл/выкл»)`,
    ];
    const rows: Button[][] = [
      [btn.cb("🎖 Титулы", this.c.pl({ a: "ttl" }, o)), btn.cb("🤝 Друзья", this.c.pl({ a: "inv" }, o))],
      [btn.cb("🖼 Карточка", this.c.pl({ a: "card" }, o), "primary"), btn.cb(`✨ Пробуждение${awakenOpen(p) ? " ❗" : ""}`, this.c.pl({ a: "aw" }, o), awakenOpen(p) ? "positive" : "secondary")],
      [btn.cb("🏁 Конкурс", this.c.pl({ a: "pio" }, o)), ...(ev ? [btn.cb(`${EVENT.emoji} Ярмарка`, this.c.pl({ a: "ev" }, o), "positive")] : [])],
      [btn.cb("💳 Пропуск", this.c.pl({ a: "pass" }, o), "primary"), ...(owner ? [btn.cb("🏦 Фонд", this.c.pl({ a: "fund" }, o))] : [])],
      [this.hero(o)],
    ];
    return { text: lines.join("\n"), kb: inline(rows) };
  }

  // ================= зимнее событие =================

  event(p: Player, o?: number, prefix: string[] = []): View {
    const now = this.c.now();
    const t = EVENT.token;
    if (!eventActive(now)) {
      return { text: `${EVENT.emoji} ${EVENT.name} ${now < Date.parse(EVENT.from) ? "скоро начнётся" : "завершилось"}. Следите за новостями сообщества!`, kb: inline([[this.hero(o)]]) };
    }
    const have = toys(p);
    const got = p.data.ev?.id === EVENT.id ? p.data.ev.got ?? {} : {};
    const lines = [
      ...prefix, ...(prefix.length ? ["", "━━━━━━━━━━━━"] : []),
      `${EVENT.emoji} ${EVENT.name}`,
      `📅 До ${EVENT.to.split("-").reverse().join(".")}`,
      ...EVENT.about,
      "",
      `${t.emoji} ${t.name}: ${have}`,
      "Где взять:",
      `• победа в походе (шанс ${Math.round(EVENT.dropChance * 100)}%)`,
      `• босс земли: +${EVENT.bossDrop}`,
      `• дар: +${EVENT.dailyDrop}`,
      "• подземелье: +2",
      "• Стужень (мировой босс): больше всех",
      "",
      "🎪 Ярмарка:",
    ];
    const rows: Button[] = [];
    EVENT_PRIZES.forEach((pr, i) => {
      const done = pr.limit > 0 && (got[pr.id] ?? 0) >= pr.limit;
      lines.push(`${i + 1}. ${pr.name}${done ? " ✅" : ""}`, `      цена: ${pr.cost} ${t.emoji}`);
      rows.push(btn.cb(`${i + 1}`, this.c.pl({ a: "evB", i: pr.id }, o), !done && have >= pr.cost ? "positive" : "secondary"));
    });
    return { text: lines.join("\n"), kb: inline([rows.slice(0, 3), rows.slice(3, 6), [btn.cb("⚔ В поход", this.c.pl({ a: "map" }, o), "primary"), this.hero(o)]]) };
  }

  async eventBuy(u: number, id: string, o?: number): Promise<View> {
    const { p, r, ach } = await this.c.mutate(u, (p) => buyPrize(p, id, this.c.now()));
    return { ...this.event(p, o, [`🎁 Получено: ${r}`, ...achLines(ach)]), snack: "Обмен на ярмарке!" };
  }

  // ================= пробуждение =================

  awaken(p: Player, o?: number, prefix: string[] = []): View {
    const paths = AWAKEN[p.cls];
    const cur = awakenPath(p);
    const lines = [
      ...prefix, ...(prefix.length ? ["", "━━━━━━━━━━━━"] : []),
      `✨ Пробуждение: ${CLASSES[p.cls].emoji} ${CLASSES[p.cls].name}`,
      "На 20 уровне в герое просыпается древняя сила класса. Путь выбирается один.",
      "",
      ...paths.map((x, i) => `${i + 1}. ${x.name}: ${x.about}${cur?.id === x.id ? " ✅" : ""}`),
      "",
    ];
    if (p.level < AWAKEN_LEVEL) lines.push(`🔒 Откроется на ${AWAKEN_LEVEL} уровне (сейчас ${p.level}).`);
    else if (cur) lines.push(`Сменить путь: ${AWAKEN_SWAP_GEMS} 💎.`);
    else lines.push("Выберите путь: сменить потом можно за кристаллы.");
    const rows: Button[][] = [];
    if (p.level >= AWAKEN_LEVEL) {
      rows.push(paths.filter((x) => x.id !== cur?.id).map((x) => btn.cb(x.name.slice(0, 40), this.c.pl({ a: "awP", t: x.id }, o), "positive")));
    }
    rows.push([this.hero(o)]);
    return { text: lines.join("\n"), kb: inline(rows) };
  }

  async awakenPick(u: number, id: string, o?: number): Promise<View> {
    const { p, r, ach } = await this.c.mutate(u, (p) => chooseAwaken(p, id));
    return { ...this.awaken(p, o, [`✨ Вы встали на ${r.name}!${r.paid ? ` (−${r.paid} 💎)` : ""}`, ...achLines(ach)]), snack: "Сила пробуждена!" };
  }

  // ================= бестиарий =================

  bestiary(p: Player, landId: number, o?: number): View {
    const open = LOCATIONS.filter((l) => p.level >= l.minLevel);
    const land = open.find((l) => l.id === landId) ?? open[0];
    const b = p.data.bst ?? {};
    const studied = landsStudied(p);
    const row = (emoji: string, name: string, n: number, need: number) => `${emoji} ${name}: ${Math.min(n, need)}/${need}${n >= need ? " ✅" : ""}`;
    const lines = [
      "📚 Бестиарий",
      `🌍 Изучено земель: ${studied}/${LOCATIONS.length}`,
      `За каждую изученную землю: +${Math.round((BESTIARY.landMod.atk ?? 0) * 100)}% атаки и +${Math.round((BESTIARY.landMod.gold ?? 0) * 100)}% золота навсегда.`,
      "",
      `${land.emoji} ${land.name}`,
      ...land.mobs.map((m) => row(m.emoji, m.name, b[m.key] ?? 0, BESTIARY.mob)),
      row("👑", land.boss.name, b[land.boss.key] ?? 0, BESTIARY.boss),
    ];
    // до 8 вкладок (2 ряда по 4): окно вокруг выбранной земли
    const at = open.indexOf(land);
    const from = Math.max(0, Math.min(open.length - 8, at - 3));
    const tabs = open.slice(from, from + 8).map((l) => btn.cb(l.emoji, this.c.pl({ a: "bst", l: l.id }, o), l.id === land.id ? "primary" : "secondary"));
    return { text: lines.join("\n"), kb: inline([tabs.slice(0, 4), tabs.slice(4), [btn.cb("⚔ В поход", this.c.pl({ a: "map" }, o), "primary"), this.hero(o)]]) };
  }

  // ================= карточка героя =================

  async card(p: Player, peer: number, o?: number): Promise<View> {
    const guild = p.guild_id ? await this.c.store.guildInfo(p.guild_id).catch(() => null) : null;
    const pet = PETS.find((x) => x.id === p.data.pet && p.data.pets?.includes(x.id));
    const aw = awakenPath(p);
    const jpg = await renderCard(p, {
      title: titleOf(p), guild: guild?.name ?? null, pet: pet?.name ?? null, arena: arenaRating(p),
      ach: (p.data.ach ?? []).length, awaken: aw ? aw.name : null,
      frame: passFrame(p, this.c.now()), pass: passOf(p, this.c.now()) ? `Пропуск «${passOf(p, this.c.now())!.name}»` : null,
    }, p.num);
    const photo = await this.c.upload(peer, jpg);
    return {
      text: `🖼 ${p.name}: карточка героя. Перешлите друзьям или в беседу!\nПрофиль по ID: «профиль ${p.num ?? ""}»`,
      photo, fresh: true, kb: inline([[this.hero(o)]]), snack: "Карточка готова",
    };
  }

  // ================= конкурс «Первопроходец» =================

  async pioneers(o?: number): Promise<View> {
    const list = await this.c.store.pioneers();
    const left = PIONEER.places - list.length;
    const lines = [
      "🏁 Конкурс «Первопроходец»",
      `Первые ${PIONEER.places} героев, дошедшие до ${PIONEER.level} уровня, получают титул «Первопроходец» и ${PIONEER.gems} 💎. Награда выдаётся сама.`,
      "",
      ...(list.length ? list.map((x) => `${x.rank}. ${mention(x.id, x.name)}`) : ["Пока никого: станьте первым!"]),
      "",
      left > 0 ? `Осталось мест: ${left}` : "Все места заняты. Спасибо всем участникам!",
    ];
    return { text: lines.join("\n"), kb: inline([[btn.cb("⚔ В поход", this.c.pl({ a: "map" }, o), "primary"), this.hero(o)]]) };
  }

  // ================= война гильдий и страж =================

  async guildWar(p: Player, o?: number): Promise<View> {
    const wk = weekId(this.c.now());
    const top = await this.c.store.guildWeekTop(wk, 10);
    const lines = [
      "⚔ Война гильдий: эта неделя",
      "Очки войны гильдия получает за всё, что делают её герои: походы, боссы, задания, арена, подземелья, страж.",
      `В понедельник тройке лучших: каждому участнику ${GUILD_WAR.gems.join("/")} 💎, в казну ${GUILD_WAR.treasury.map(fmt).join("/")} 🪙.`,
      "",
      ...(top.length ? top.map((g, i) => `${["🥇", "🥈", "🥉"][i] ?? `${i + 1}.`} ${g.name} (ур. ${g.level})${g.id === p.guild_id ? " ⬅" : ""}\n      ${fmt(g.wp)} очк.`) : ["Пока ни одна гильдия не набрала очков."]),
    ];
    return { text: lines.join("\n"), kb: inline([[btn.cb("🐉 Страж гильдии", this.c.pl({ a: "gb" }, o), "primary"), btn.cb("🏰 Гильдия", this.c.pl({ a: "guild" }, o))]]) };
  }

  async guildBoss(p: Player, o?: number, prefix: string[] = []): Promise<View> {
    if (!p.guild_id) throw new GameError("Страж есть только у гильдий: вступите в гильдию.");
    const wk = weekId(this.c.now());
    const st = await this.c.store.gbossState(p.guild_id, wk, p.id, GUILD_BOSS.hpPerMember);
    const lines = [
      ...prefix, ...(prefix.length ? ["", "━━━━━━━━━━━━"] : []),
      "🐉 Страж гильдии",
      "Каждую неделю новый.",
      "Древний страж испытывает гильдию. Бить его могут только её герои.",
      "",
      st.hp > 0 ? `❤ ${fmt(st.hp)}/${fmt(st.max_hp)}` : "💀 Страж этой недели повержен! Новый придёт в понедельник.",
      `⚡ Удар стоит: ${GUILD_BOSS.energy} ⚡`,
      `⚔ Очки войны гильдии: +${GUILD_BOSS.points} за удар`,
      `Победа: каждому, кто бил, +${GUILD_BOSS.gold} 🪙 и +${GUILD_BOSS.gems} 💎, в казну +${fmt(GUILD_BOSS.treasury)} 🪙.`,
      "",
      `Ваш урон: ${fmt(st.my)}`,
      ...st.top.map((t, i) => `${i + 1}. ${t.name}: ${fmt(t.dmg)}`),
    ];
    const rows: Button[][] = [];
    if (st.hp > 0) rows.push([btn.cb(`⚔ Ударить (${GUILD_BOSS.energy} ⚡)`, this.c.pl({ a: "gbH" }, o), "negative")]);
    rows.push([btn.cb("⚔ Война гильдий", this.c.pl({ a: "gw" }, o)), btn.cb("🏰 Гильдия", this.c.pl({ a: "guild" }, o))]);
    return { text: lines.join("\n"), kb: inline(rows) };
  }

  async guildBossHit(u: number, o?: number): Promise<View> {
    const wk = weekId(this.c.now());
    const { p, r } = await this.c.mutate(u, (p) => {
      if (!p.guild_id) throw new GameError("Вы не в гильдии.");
      if (p.data.battle) throw new GameError("Сначала закончите бой в походе.");
      if (p.data.energy < GUILD_BOSS.energy) throw new GameError(`Нужно ${GUILD_BOSS.energy} ⚡.`);
      p.data.energy -= GUILD_BOSS.energy;
      p.data.c = { ...(p.data.c ?? {}), gboss: (p.data.c?.gboss ?? 0) + 1 };
      return wbDamage(p, this.c.rng);
    });
    let hit;
    try {
      hit = await this.c.store.gbossHit(u, r.dmg, wk, GUILD_BOSS.hpPerMember, GUILD_BOSS.gold, GUILD_BOSS.gems, GUILD_BOSS.treasury);
    } catch (e) {
      await this.c.mutate(u, (p) => {
        p.data.energy += GUILD_BOSS.energy;
        p.data.c = { ...(p.data.c ?? {}), gboss: Math.max(0, (p.data.c?.gboss ?? 1) - 1) };
      });
      throw e;
    }
    await this.c.store.guildPoints(p.guild_id!, GUILD_BOSS.points, wk).catch(() => {});
    const pre = [...r.lines, `Итого: −${fmt(hit.dealt)} ❤ стражу`];
    if (hit.killed_now) pre.push("", `💀 Страж повержен! Всем, кто бил (${hit.hitters}), +${GUILD_BOSS.gold} 🪙 и +${GUILD_BOSS.gems} 💎.`);
    const fresh = (await this.c.store.getPlayer(u))!;
    return { ...(await this.guildBoss(fresh, o, pre)), snack: hit.killed_now ? "Страж повержен!" : `−${hit.dealt} стражу` };
  }
}

/** Строка о пробуждении для героя. */
export function awakenLine(p: Player): string | null {
  const a = awakenPath(p);
  return a ? `✨ ${a.name}` : null;
}

export const ACH_TOTAL = ACHIEVEMENTS.length;
