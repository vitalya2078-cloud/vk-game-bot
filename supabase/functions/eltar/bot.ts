// Бот: разбор сообщений и нажатий, экраны, отправка в ВК.
// Нажатия callback-кнопок (message_event) правят то же сообщение на месте - бой, сумка, лавка
// не засоряют чат. Payload кнопок проверяется: пользователь может подменить его вручную.

import {
  BALANCE, CLASSES, ClassId, GAME_NAME, GATHER, GATHER_HOURS, GatherKind, LOCATIONS, RARITIES, SLOT_INFO, Slot,
} from "./content.ts";
import {
  Battle, battleTurn, BattleAction, buyGear, buyPotion, claimDaily, claimGather, craftPotion, dice,
  duelSim, equip, forge, forgeCost, GameError, guildBonus, Item, itemScore, locationById, minutesToEnergy,
  newPlayerData, Player, power, refillEnergy, Rng, sellItem, sellJunk, sellPrice, shopGearPrice, startBattle,
  startGather, stats, tick, TurnResult, upMult, xpToNext,
} from "./engine.ts";
import { DbError, Store } from "./store.ts";
import { CHAT_PEER, ChatModule } from "./chat.ts";
import { bar, btn, Button, carousel, fmt, inline, Keyboard, mention, Payload, persistent, VkApi } from "./vk.ts";

export interface View {
  text: string;
  kb?: Keyboard;
  tpl?: unknown;
  /** короткий текст над каруселью; полный text - для запасного варианта с кнопками */
  tplText?: string;
  /** отдельное сообщение перед каруселью (чтобы длинный текст не «слипался» с карточками) */
  pre?: string;
  /** сначала попробовать карусель почти без текста (невидимый символ), иначе - tplText */
  tplBlank?: boolean;
  /** вложение: фото (photo<owner>_<id>[_<key>]) */
  photo?: string;
  /** текст снекбара при нажатии кнопки */
  snack?: string;
  /** отправить новым сообщением, а не править старое */
  fresh?: boolean;
}

export interface BotDeps {
  store: Store;
  vk: VkApi;
  rng?: Rng;
  now?: () => number;
  adminIds?: number[];
  /** id сообщества бота (нужен модерации, чтобы узнать себя в списке участников беседы) */
  groupId?: () => Promise<number>;
  /** клиент VK API с ключом админа сообщества (VK ID), если подключён */
  userVk?: () => Promise<VkApi | null>;
}

export interface IncomingMessage {
  from_id: number;
  peer_id: number;
  text?: string;
  payload?: string;
  reply_message?: { from_id: number };
  fwd_messages?: { from_id: number }[];
  conversation_message_id?: number;
  action?: { type: string; member_id?: number };
}

export interface IncomingEvent {
  user_id: number;
  peer_id: number;
  event_id: string;
  payload?: Payload | string;
  conversation_message_id?: number;
}

const NAME_RE = /^[\p{L}\p{N} _\-]{3,20}$/u;
const GUILD_RE = /^[\p{L}\p{N} _\-]{3,24}$/u;
const BAG_PAGE = 6;

const ERRORS: Record<string, string> = {
  NO_GOLD: "Не хватает золота.",
  IN_GUILD: "Вы уже состоите в гильдии.",
  LOW_LEVEL: `Гильдию можно основать с ${BALANCE.guildMinLevel} уровня.`,
  NAME_TAKEN: "Это имя гильдии уже занято.",
  NO_GUILD: "Гильдия не найдена.",
  GUILD_FULL: "В гильдии нет мест - лидеру стоит её улучшить.",
  NOT_LEADER: "Это может только лидер гильдии.",
  NOT_MEMBER: "Этот игрок не в вашей гильдии.",
  MAX_LEVEL: "Гильдия уже максимального уровня.",
  NO_TREASURY: "В казне не хватает золота.",
  NOT_YOURS: "Этот вызов адресован не вам.",
  CLOSED: "Этот вызов уже закрыт.",
  EXPIRED: "Вызов устарел (5 минут).",
  NO_DUEL: "Вызов не найден.",
  BAD_AMOUNT: "Неверная сумма.",
  SELF: "Себя не выгнать - можно только покинуть гильдию.",
  BANNED: "Ваш герой заблокирован.",
  COOLDOWN: "Слишком часто - попробуйте позже.",
  MARRIED_SELF: "Вы уже в браке в этой беседе. Сначала «развод».",
  MARRIED_TARGET: "Этот участник уже в браке.",
  NOT_MARRIED: "Вы не в браке.",
  NO_PROPOSAL: "Предложение не найдено.",
};

export class Bot {
  private store: Store;
  private vk: VkApi;
  private rng: Rng;
  private now: () => number;
  private admins: Set<number>;
  readonly chat: ChatModule;

  private userVk: () => Promise<VkApi | null>;
  private groupIdFn: () => Promise<number>;
  private media: Record<string, { p: string; k: string | null }> = {};
  private mediaTs = -Infinity;

  constructor(deps: BotDeps) {
    this.store = deps.store;
    this.vk = deps.vk;
    this.rng = deps.rng ?? Math.random;
    this.now = deps.now ?? Date.now;
    this.admins = new Set(deps.adminIds ?? []);
    this.chat = new ChatModule(this.store, this.vk, this.rng, deps.groupId ?? (() => Promise.resolve(0)));
    this.userVk = deps.userVk ?? (() => Promise.resolve(null));
    this.groupIdFn = deps.groupId ?? (() => Promise.resolve(0));
  }

  // ================= входящие =================

  /** Id картинок из eltar.media, кешируются на 10 минут. */
  private async loadMedia(): Promise<void> {
    const t = Date.now();
    if (t - this.mediaTs < 600_000) return;
    this.mediaTs = t;
    try {
      this.media = await this.store.mediaList();
    } catch (e) {
      console.error("media", e);
    }
  }

  private photoId(key: string): string | undefined {
    return this.media[key]?.p;
  }

  private attachment(key: string): string | undefined {
    const m = this.media[key];
    return m ? `photo${m.p}${m.k ? `_${m.k}` : ""}` : undefined;
  }

  async onMessage(m: IncomingMessage): Promise<void> {
    if (!m.from_id) return;
    await this.loadMedia();
    const inChat = m.peer_id >= CHAT_PEER;
    const raw = (m.text ?? "").trim();
    if (inChat && m.action) {
      const v = await this.chat.onAction(m).catch((e) => ({ text: this.errorText(e) }));
      if (v?.text) await this.send(m.peer_id, v);
      return;
    }
    if (m.from_id < 0) return; // сообщения от сообществ не обрабатываем
    if (inChat) {
      try {
        if (await this.chat.guard(m, raw)) return; // мут, бан, антиссылки
      } catch (e) {
        console.error("guard", e);
      }
    }
    let payload: Payload | null = null;
    if (m.payload) {
      try {
        const p = JSON.parse(m.payload);
        if (p && typeof p === "object" && !Array.isArray(p)) payload = p;
      } catch { /* мусорный payload игнорируем */ }
    }
    // В беседе отвечаем только на команды: /…, !…, обращение к боту или кнопку.
    let text = raw.replace(/^\[(club|public)\d+\|[^\]]*\]\s*[,:]?\s*/i, "");
    const addressed = text !== raw || /^[\/!]/.test(text);
    text = text.replace(/^[\/!]\s*/, "").trim();

    let view: View;
    try {
      if (payload?.command === "start") {
        view = await this.route(m.from_id, m.peer_id, { a: "start" });
      } else if (payload && typeof payload.a === "string") {
        view = await this.route(m.from_id, m.peer_id, payload);
      } else {
        view = (await this.chat.command(m, text)) ?? (await this.command(m, text, addressed));
      }
    } catch (e) {
      view = { text: this.errorText(e) };
    }
    if (!view.text) return;
    await this.send(m.peer_id, view);
  }

  async onEvent(ev: IncomingEvent): Promise<void> {
    await this.loadMedia();
    let payload: Payload = {};
    if (typeof ev.payload === "string") {
      try { payload = JSON.parse(ev.payload); } catch { payload = {}; }
    } else if (ev.payload && typeof ev.payload === "object") payload = ev.payload;

    let view: View | null = null;
    let snack: string | undefined;
    if (payload.o !== undefined && Number(payload.o) !== ev.user_id) {
      snack = "Это не ваша кнопка - откройте свою игру 🙂";
    } else if (typeof payload.a !== "string") {
      snack = "Кнопка устарела.";
    } else {
      try {
        view = await this.route(ev.user_id, ev.peer_id, payload);
        snack = view.snack;
      } catch (e) {
        snack = this.errorText(e).slice(0, 90);
      }
    }
    await this.vk.call("messages.sendMessageEventAnswer", {
      event_id: ev.event_id, user_id: ev.user_id, peer_id: ev.peer_id,
      ...(snack ? { event_data: { type: "show_snackbar", text: snack.slice(0, 90) } } : {}),
    }).catch((e) => console.error("eventAnswer", e));
    if (!view || !view.text) return;
    if (view.fresh || view.tpl || !ev.conversation_message_id) {
      await this.send(ev.peer_id, view);
    } else {
      await this.edit(ev.peer_id, ev.conversation_message_id, view);
    }
  }

  // ================= текстовые команды =================

  private async command(m: IncomingMessage, text: string, addressed = true): Promise<View> {
    const lower = text.toLowerCase().replace(/ё/g, "е");
    const [word, ...rest] = lower.split(/\s+/);
    const restRaw = text.split(/\s+/).slice(1).join(" ").trim();
    const u = m.from_id, peer = m.peer_id;
    const go = (a: string, extra: Payload = {}) => this.route(u, peer, { a, ...extra });

    // кнопки главного меню (их подписи) и синонимы
    const map: Record<string, string> = {
      "начать": "start", "старт": "start", "start": "start", "меню": "start", "привет": "start",
      "герой": "hero", "профиль": "hero", "проф": "hero",
      "поход": "map", "бой": "map", "охота": "map", "карта": "map",
      "сумка": "bag", "инвентарь": "bag", "инв": "bag",
      "лавка": "shop", "магазин": "shop",
      "кузница": "forge", "алхимик": "alch", "алхимия": "alch",
      "промыслы": "gather", "промысел": "gather", "работа": "gather",
      "дар": "daily", "бонус": "daily",
      "таверна": "tavern",
      "топ": "top", "рейтинг": "top",
      "помощь": "help", "команды": "help", "help": "help",
    };
    const clean = word?.replace(/^[^\p{L}\p{N}]+/u, "") ?? "";

    // Чужой профиль: ответом/пересылкой, «профиль 12» (игровой ID), «профиль @ник».
    const hasRef = !!(m.reply_message?.from_id || m.fwd_messages?.length);
    if (PROFILE_WORDS.has(clean) && (hasRef || (restRaw && rest.length <= 3))) {
      const target = await this.resolveTarget(m, restRaw);
      if (target && target !== u) return this.publicProfile(target, peer >= CHAT_PEER ? u : undefined);
      if (!target && restRaw) {
        throw new GameError("Игрок не найден. Профиль: «профиль 12» (игровой ID), «профиль @ник» или ответом на сообщение.");
      }
    }

    // В беседе без «/» откликаемся только на точные игровые команды, чтобы не мешать разговору.
    const inChat = peer >= CHAT_PEER;
    if (inChat && !addressed) {
      const short = rest.length === 0 && clean in map;
      const withArgs = ["кости", "дуэль", "гильдия", "ник"].includes(clean) && rest.length > 0 && rest.length <= 4;
      if (!short && !withArgs) return { text: "" };
    }
    if (clean.startsWith("adm") && (await this.isAdminUser(u))) {
      return this.admin(m, lower);
    }

    if (clean === "кости" || clean === "dice") {
      const stake = parseInt(rest[0] ?? "", 10);
      if (!stake) return go("tavern");
      return go("dice", { s: stake });
    }
    if (clean === "ник") return this.rename(u, restRaw);
    if (clean === "гильдия" || clean === "ги") return this.guildText(u, peer, rest[0] ?? "", text.split(/\s+/).slice(2).join(" ").trim());
    if (clean === "дуэль") return this.duelText(m, rest);
    if (clean === "энергия") return go("refill");

    const action = map[clean];
    if (action) return go(action);
    if (m.peer_id >= CHAT_PEER) return { text: "" }; // в беседе молчим на незнакомое
    return { text: `Летописец не понял вас. Напишите «помощь» - покажу все команды.`, kb: this.mainKeyboard() };
  }

  // ================= маршрутизация действий =================

  async route(u: number, peer: number, p: Payload): Promise<View> {
    const a = String(p.a);
    const inChat = peer >= CHAT_PEER;
    const o = inChat ? u : undefined; // в беседе кнопки привязаны к владельцу

    if (a === "cls") return this.createHero(u, String(p.c), inChat);
    if (a === "about") return { text: this.aboutText(), fresh: false, kb: inline(this.classButtons(o)) };
    if (a === "help") return this.help(o, String(p.t ?? "game"), await this.isAdminUser(u));
    if (a === "duelA" || a === "duelD") return this.duelAnswer(u, Number(p.d), a === "duelA");
    if (a === "mA" || a === "mD") return this.chat.answerProposal(u, Number(p.p), a === "mA");
    if (a === "top") return this.top(String(p.t ?? "level"), o);

    const player = await this.store.getPlayer(u);
    if (!player) return this.welcome(u, o);
    if (player.banned) throw new GameError("Ваш герой заблокирован.");

    switch (a) {
      case "start": {
        const h = await this.hero(player, o);
        return inChat ? { ...h, fresh: true } : { text: h.text, kb: this.mainKeyboard(), fresh: true };
      }
      case "hero": return this.hero(player, o);
      case "map": return this.mapView(player, o);
      case "lock": return { text: "", snack: `Откроется с ${locationById(Number(p.l)).minLevel} уровня.` };
      case "go": return this.fight(u, Number(p.l), o);
      case "act": return this.act(u, String(p.x) as BattleAction, o);
      case "bag": return this.bag(player, Number(p.pg ?? 0), o);
      case "it": return this.itemView(player, Number(p.i), o);
      case "eq": return this.doEquip(u, Number(p.i), o);
      case "sell": return this.doSell(u, Number(p.i), o);
      case "junk": return this.doJunk(u, o);
      case "shop": return this.shop(player, o);
      case "bp": return this.doBuyPotion(u, p.k === "b" ? "big" : "small", Number(p.q) === 5 ? 5 : 1, o);
      case "bg": return this.doBuyGear(u, String(p.s) as Slot, o);
      case "forge": return this.forgeView(player, o);
      case "fg": return this.doForge(u, String(p.s) as Slot, o);
      case "alch": return this.alchView(player, o);
      case "cr": return this.doCraft(u, p.k === "b" ? "big" : "small", o);
      case "gather": return this.gatherView(player, o);
      case "gs": return this.doGather(u, String(p.k) as GatherKind, Number(p.h), o);
      case "gc": return this.doClaim(u, o);
      case "daily": return this.doDaily(u, o);
      case "refill": return this.doRefill(u, o);
      case "tavern": return this.tavern(player, o);
      case "dice": return this.doDice(u, Number(p.s), o);
      case "guild": return this.guildView(player, o);
      case "gd": return this.guildDonate(u, Number(p.s), o);
      case "gu": return this.guildUpgrade(u, o);
      case "gl": return { text: "Точно покинуть гильдию? Если вы лидер - лидерство перейдёт сильнейшему.", kb: inline([[btn.cb("🚪 Да, покинуть", this.pl({ a: "glc" }, o), "negative"), btn.cb("◀ Остаться", this.pl({ a: "guild" }, o))]]) };
      case "glc": return this.guildLeave(u, o);
      default: return { text: "", snack: "Кнопка устарела." };
    }
  }

  // ================= игрок =================

  private pl(p: Payload, o?: number): Payload {
    return o ? { ...p, o } : p;
  }

  private async mutate<R>(id: number, fn: (p: Player) => R): Promise<{ p: Player; r: R }> {
    for (let i = 0; i < 4; i++) {
      const p = await this.store.getPlayer(id);
      if (!p) throw new GameError("Сначала создайте героя - напишите «начать».");
      if (p.banned) throw new GameError("Ваш герой заблокирован.");
      tick(p, this.now());
      const r = fn(p);
      const saved = await this.store.savePlayer(p);
      if (saved) return { p: { ...saved, guild_level: p.guild_level } as Player, r };
    }
    throw new GameError("Слишком много действий сразу - нажмите ещё раз.");
  }

  private async look(p: Player): Promise<Player> {
    tick(p, this.now());
    return p;
  }

  private welcome(u: number, o?: number): View {
    const pre = [
      `📜 ${GAME_NAME}`,
      "",
      "Королевство Эльтар пало сто лет назад. Из Бездны ползёт Тьма, а в тавернах шепчутся о героях, что ещё могут её остановить.",
      "",
      "Я - Летописец. Запишу вашу историю, если решитесь.",
    ].join("\n");
    return {
      text: [pre, "", "Выберите путь героя:", "", ...Object.values(CLASSES).map((c) => `${c.emoji} ${c.name} - ${c.about}`)].join("\n"),
      pre,
      tplText: "⚔ Выберите путь героя ➡",
      tplBlank: true,
      tpl: carousel(Object.values(CLASSES).map((c) => ({
        title: `${c.emoji} ${c.name}`,
        description: `${c.about} Умение: ${c.skill.name}.`,
        photo_id: this.photoId(`cls_${c.id}`),
        buttons: [btn.cb("Выбрать", this.pl({ a: "cls", c: c.id }, o), "primary")],
      }))),
      kb: inline(this.classButtons(o)),
      fresh: true,
    };
  }

  private classButtons(o?: number): Button[][] {
    const cls = Object.values(CLASSES).map((c) => btn.cb(`${c.emoji} ${c.name}`, this.pl({ a: "cls", c: c.id }, o), "primary"));
    return [cls.slice(0, 3), cls.slice(3, 6), cls.slice(6, 9), [btn.cb("📜 Что это за игра?", this.pl({ a: "about" }, o))]];
  }

  private aboutText(): string {
    return [
      `📜 ${GAME_NAME} - ролевая игра прямо в сообщениях.`,
      "",
      "⚔ Походы по пяти землям: от Шепчущего леса до Чертога Бездны, пошаговые бои и боссы.",
      "🎒 Добыча пяти редкостей, заточка в кузнице до +10.",
      "⛏ Промыслы: руда и травы, пока вы заняты своими делами.",
      `🛡 ${Object.keys(CLASSES).length} классов героев со своими умениями.`,
      "🏰 Гильдии с общей казной и бонусами.",
      "🤺 Дуэли с друзьями в беседах, 🍺 кости в таверне, 🏆 рейтинги.",
      "🏛 В беседах: репутация, браки, модерация.",
      "",
      "Выберите класс, чтобы начать:",
    ].join("\n");
  }

  private async createHero(u: number, cls: string, inChat: boolean): Promise<View> {
    if (!(cls in CLASSES)) throw new GameError("Неизвестный класс.");
    const existing = await this.store.getPlayer(u);
    if (existing) return { ...(await this.hero(existing)), snack: "Герой уже создан!" };
    let name = "Странник";
    try {
      const users = await this.vk.call<{ first_name: string }[]>("users.get", { user_ids: u });
      const n = users?.[0]?.first_name?.trim();
      if (n && NAME_RE.test(n)) name = n;
    } catch { /* имя по умолчанию */ }
    const data = newPlayerData(this.now());
    try {
      await this.store.createPlayer(u, name, cls as ClassId, BALANCE.startGold, data);
    } catch (e) {
      if (!(e instanceof DbError && e.code === "EXISTS")) throw e;
    }
    const c = CLASSES[cls as ClassId];
    return {
      text: [
        `🎉 Летописец открывает новую страницу.`,
        `${c.emoji} ${name}, ${c.name.toLowerCase()} из рода смелых, вступает в Эльтар!`,
        "",
        `В дорогу: ${BALANCE.startGold} 🪙 и ${BALANCE.startPotions} 🧪 зелья.`,
        "Начните с похода в 🌲 Шепчущий лес. Каждый день заходите за 🎁 Даром.",
        "Сменить имя: «ник Новое имя».",
      ].join("\n"),
      kb: inChat ? inline([[btn.cb("⚔ В поход", { a: "map", o: u }, "primary"), btn.cb("👤 Герой", { a: "hero", o: u })]]) : this.mainKeyboard(),
      fresh: true,
      snack: "Герой создан!",
    };
  }

  mainKeyboard(): Keyboard {
    return persistent([
      [btn.text("⚔ Поход", { a: "map" }, "primary"), btn.text("👤 Герой", { a: "hero" })],
      [btn.text("🎒 Сумка", { a: "bag" }), btn.text("🏪 Лавка", { a: "shop" })],
      [btn.text("⛏ Промыслы", { a: "gather" }), btn.text("🏰 Гильдия", { a: "guild" })],
      [btn.text("🎁 Дар", { a: "daily" }, "positive"), btn.text("🍺 Таверна", { a: "tavern" }), btn.text("🏆 Топ", { a: "top" })],
      [btn.text("❓ Команды", { a: "help" })],
    ]);
  }

  private itemLine(it: Item): string {
    const m = upMult(it);
    const parts: string[] = [];
    if (it.atk) parts.push(`⚔${Math.round(it.atk * m)}`);
    if (it.def) parts.push(`🛡${Math.round(it.def * m)}`);
    if (it.hp) parts.push(`❤${Math.round(it.hp * m)}`);
    if (it.crit) parts.push(`🎯${Math.round(it.crit * m)}%`);
    return `${RARITIES[it.rarity].emoji} ${it.name}${it.up ? ` +${it.up}` : ""} (${parts.join(" ")})`;
  }

  private async hero(raw: Player, o?: number): Promise<View> {
    const p = await this.look(raw);
    const s = stats(p);
    const c = CLASSES[p.cls];
    const d = p.data;
    const rank = await this.store.rank(p.id).catch(() => 0);
    const guild = p.guild_id ? await this.store.guildInfo(p.guild_id).catch(() => null) : null;
    const enLine = d.energy >= BALANCE.energyMax
      ? `${d.energy}/${BALANCE.energyMax}`
      : `${d.energy}/${BALANCE.energyMax} (+1 через ${minutesToEnergy(p, this.now())} мин.)`;
    const eq = (Object.keys(SLOT_INFO) as Slot[]).map((sl) => `${SLOT_INFO[sl].emoji} ${d.eq[sl] ? this.itemLine(d.eq[sl]!) : "-"}`);
    const lines = [
      `${c.emoji} ${p.name} - ${c.name}, ${p.level} ур.`,
      `🆔 ID: ${p.num ?? "?"} · по нему вас найдут: «профиль ${p.num ?? ""}»`,
      `✨ ${bar(p.xp, xpToNext(p.level))} ${fmt(p.xp)}/${fmt(xpToNext(p.level))}`,
      `❤ ${bar(d.hp, s.maxHp)} ${fmt(d.hp)}/${fmt(s.maxHp)}`,
      `⚡ Энергия: ${enLine}`,
      `🪙 ${fmt(p.gold)}   💎 ${p.gems}`,
      "",
      `⚔ Атака ${s.atk} · 🛡 Защита ${s.def} · 🎯 Крит ${s.crit}% · 💨 ${s.dodge}%`,
      `💪 Сила героя: ${fmt(power(p))}${rank ? ` · место в топе: #${rank}` : ""}`,
      `🏰 Гильдия: ${guild ? `${guild.name} (ур. ${guild.level})` : "нет"}`,
      "",
      ...eq,
      "",
      `🧪 Зелья: ${d.potions.small} · большие: ${d.potions.big} · ⛏ ${d.mats.ore} · 🌿 ${d.mats.herb}`,
      `🏆 Побед: ${d.wins} · 👑 Боссов: ${d.bosses} · 🤺 Дуэлей выиграно: ${p.pvp}`,
    ];
    if (d.battle) lines.push("", "⚔ Вы в бою! Нажмите «В поход», чтобы вернуться к схватке.");
    if (d.gather) lines.push(this.now() >= d.gather.end ? "📦 Промысел закончен - заберите добычу!" : `${GATHER[d.gather.kind].emoji} На промысле ещё ${Math.ceil((d.gather.end - this.now()) / 60000)} мин.`);
    const rows: Button[][] = [[btn.cb("⚔ В поход", this.pl({ a: "map" }, o), "primary"), btn.cb("🎒 Сумка", this.pl({ a: "bag" }, o))]];
    if (d.energy < BALANCE.energyMax && p.gems >= BALANCE.energyRefillGems) {
      rows.push([btn.cb(`⚡ Энергия за ${BALANCE.energyRefillGems} 💎`, this.pl({ a: "refill" }, o), "positive")]);
    }
    return { text: lines.join("\n"), kb: inline(rows), photo: this.attachment(`cls_${p.cls}`) };
  }

  // ================= поход и бой =================

  private async mapView(p: Player, o?: number): Promise<View> {
    if (p.data.battle) return this.battleView(p, p.data.battle, [], o);
    const open = LOCATIONS.filter((l) => p.level >= l.minLevel);
    const next = LOCATIONS.find((l) => p.level < l.minLevel);
    const text = [
      "🗺 Карта Эльтара",
      `⚡ Энергия ${p.data.energy}/${BALANCE.energyMax} · вылазка −${BALANCE.fightEnergy}`,
      "",
      ...open.flatMap((l) => [`${l.emoji} ${l.name} · враги ${l.mobLevel[0]}-${l.mobLevel[1]} ур.`, `      ${l.about}`]),
      ...(next ? ["", `🔒 ${next.name} - откроется на ${next.minLevel} уровне`] : []),
    ].join("\n");
    const rows: Button[][] = open.map((l) => [btn.cb(`${l.emoji} ${l.name}`, this.pl({ a: "go", l: l.id }, o), "primary")]);
    rows.push([btn.cb("👤 Герой", this.pl({ a: "hero" }, o))]);
    return { text, kb: inline(rows) };
  }

  private async fight(u: number, locId: number, o?: number): Promise<View> {
    const { p, r } = await this.mutate(u, (p) => {
      if (p.data.battle) return p.data.battle;
      return startBattle(p, locId, this.rng);
    });
    return this.battleView(p, r, [], o);
  }

  private async act(u: number, action: BattleAction, o?: number): Promise<View> {
    if (!["hit", "skill", "potion", "flee"].includes(action)) throw new GameError("Неизвестное действие.");
    let loc = 0;
    const { p, r } = await this.mutate(u, (p) => {
      if (!p.data.battle) throw new GameError("Бой уже закончен.");
      loc = p.data.battle.loc;
      return battleTurn(p, action, this.rng, guildBonus(p.guild_level));
    });
    if (!r.end) return this.battleView(p, p.data.battle!, r.lines, o);
    return this.battleEnd(p, r, loc, o);
  }

  private battleView(p: Player, b: Battle, fresh: string[], o?: number): View {
    const s = stats(p);
    const c = CLASSES[p.cls];
    const loc = locationById(b.loc);
    const m = b.mob;
    const log = (fresh.length ? fresh : b.log).slice(-6);
    const text = [
      `${loc.emoji} ${loc.name} · ход ${b.turn}`,
      "",
      `${m.boss ? "👑 БОСС " : ""}${m.emoji} ${m.name} (ур. ${m.lvl})`,
      `❤ ${bar(m.hp, m.maxHp)} ${fmt(m.hp)}/${fmt(m.maxHp)}`,
      "",
      `${c.emoji} ${p.name} (ур. ${p.level})`,
      `❤ ${bar(p.data.hp, s.maxHp)} ${fmt(p.data.hp)}/${fmt(s.maxHp)}`,
      "━━━━━━━━━━━━",
      ...log,
    ].join("\n");
    const pots = p.data.potions.small + p.data.potions.big;
    return {
      text,
      photo: this.attachment(`loc_${b.loc}`),
      kb: inline([
        [
          btn.cb("🗡 Удар", this.pl({ a: "act", x: "hit" }, o), "primary"),
          btn.cb(b.cd > 0 ? `⏳ ${c.skill.name} (${b.cd})` : `💥 ${c.skill.name}`, this.pl({ a: "act", x: "skill" }, o), b.cd > 0 ? "secondary" : "positive"),
        ],
        [
          btn.cb(`🧪 Зелье (${pots})`, this.pl({ a: "act", x: "potion" }, o)),
          btn.cb("🏃 Бежать", this.pl({ a: "act", x: "flee" }, o), "negative"),
        ],
      ]),
    };
  }

  private battleEnd(p: Player, r: TurnResult, loc: number, o?: number): View {
    const lines = [...r.lines, ""];
    if (r.end === "win" && r.rewards) {
      const w = r.rewards;
      lines.push(`Награда: +${fmt(w.xp)} ✨ · +${fmt(w.gold)} 🪙${w.gems ? ` · +${w.gems} 💎` : ""}`);
      if (w.item) {
        lines.push(w.itemLost
          ? `🎁 ${this.itemLine(w.item)} - сумка полна, добыча потеряна!`
          : `🎁 Добыча: ${this.itemLine(w.item)}`);
      }
      if (w.levelUps) lines.push("", `🎉 НОВЫЙ УРОВЕНЬ: ${p.level}! Здоровье восстановлено.`);
      const opened = LOCATIONS.find((l) => l.minLevel === p.level && w.levelUps);
      if (opened) lines.push(`🗺 Открыта новая земля: ${opened.emoji} ${opened.name}!`);
    } else if (r.end === "lose") {
      lines.push("Летописец записывает: «Пал, но поднимется». Отдохните или выпейте зелье.");
    }
    const s = stats(p);
    lines.push("", `❤ ${fmt(p.data.hp)}/${fmt(s.maxHp)} · ⚡ ${p.data.energy}/${BALANCE.energyMax} · 🪙 ${fmt(p.gold)}`);
    const rows: Button[][] = [];
    if (r.end !== "lose") rows.push([btn.cb("⚔ Ещё бой", this.pl({ a: "go", l: loc }, o), "primary")]);
    const row2: Button[] = [btn.cb("🗺 Карта", this.pl({ a: "map" }, o)), btn.cb("👤 Герой", this.pl({ a: "hero" }, o))];
    if (r.rewards?.item && !r.rewards.itemLost) row2.push(btn.cb("🎒 Сумка", this.pl({ a: "bag" }, o)));
    rows.push(row2);
    if (r.end === "lose") rows.push([btn.cb("🏪 Лавка", this.pl({ a: "shop" }, o))]);
    return { text: lines.join("\n"), kb: inline(rows), photo: this.attachment(`loc_${loc}`), snack: r.end === "win" ? "Победа!" : r.end === "fled" ? "Вы сбежали" : "Поражение…" };
  }

  // ================= сумка =================

  private bag(p: Player, page: number, o?: number): View {
    const inv = [...p.data.inv].sort((a, b) => itemScore(b) - itemScore(a));
    const pages = Math.max(1, Math.ceil(inv.length / BAG_PAGE));
    page = Math.max(0, Math.min(pages - 1, Number.isFinite(page) ? page : 0));
    const slice = inv.slice(page * BAG_PAGE, page * BAG_PAGE + BAG_PAGE);
    const eq = (Object.keys(SLOT_INFO) as Slot[]).map((sl) => `${SLOT_INFO[sl].emoji} ${p.data.eq[sl] ? this.itemLine(p.data.eq[sl]!) : "-"}`);
    const text = [
      `🎒 Сумка: ${inv.length}/${BALANCE.inventoryMax}${pages > 1 ? ` · стр. ${page + 1}/${pages}` : ""}`,
      "",
      "Надето:",
      ...eq,
      "",
      ...(slice.length ? slice.map((it, i) => `${i + 1}. ${SLOT_INFO[it.slot].emoji} ${this.itemLine(it)}`) : ["Пусто. Добыча падает с врагов в походах."]),
    ].join("\n");
    const nums = slice.map((it, i) => btn.cb(`${i + 1}`, this.pl({ a: "it", i: it.id }, o)));
    const rows: Button[][] = [nums.slice(0, 3), nums.slice(3, 6)];
    const nav: Button[] = [];
    if (page > 0) nav.push(btn.cb("◀", this.pl({ a: "bag", pg: page - 1 }, o)));
    if (inv.length) nav.push(btn.cb("🧹 Продать хлам", this.pl({ a: "junk" }, o)));
    if (page < pages - 1) nav.push(btn.cb("▶", this.pl({ a: "bag", pg: page + 1 }, o)));
    rows.push(nav);
    if (!inv.length) rows.push([btn.cb("⚔ В поход", this.pl({ a: "map" }, o), "primary")]);
    return { text, kb: inline(rows) };
  }

  private itemView(p: Player, id: number, o?: number): View {
    const it = p.data.inv.find((x) => x.id === id);
    if (!it) return { ...this.bag(p, 0, o), snack: "Предмета уже нет в сумке." };
    const worn = p.data.eq[it.slot];
    const m = upMult(it), wm = worn ? upMult(worn) : 1;
    const diff = (k: "atk" | "def" | "hp" | "crit", e: string) => {
      const d = Math.round(it[k] * m - (worn ? worn[k] * wm : 0));
      return d ? `${e}${d > 0 ? "+" : ""}${d}` : "";
    };
    const cmp = [diff("atk", "⚔"), diff("def", "🛡"), diff("hp", "❤"), diff("crit", "🎯")].filter(Boolean).join(" ");
    const text = [
      `${SLOT_INFO[it.slot].emoji} ${this.itemLine(it)}`,
      `Редкость: ${RARITIES[it.rarity].name} · уровень предмета ${it.ilvl}`,
      "",
      `Надето сейчас: ${worn ? this.itemLine(worn) : "ничего"}`,
      cmp ? `Если надеть: ${cmp}` : "Разницы почти нет.",
    ].join("\n");
    return {
      text,
      kb: inline([
        [btn.cb("✅ Надеть", this.pl({ a: "eq", i: it.id }, o), "positive"), btn.cb(`💰 Продать · ${sellPrice(it)}`, this.pl({ a: "sell", i: it.id }, o), "negative")],
        [btn.cb("◀ В сумку", this.pl({ a: "bag" }, o))],
      ]),
    };
  }

  private async doEquip(u: number, id: number, o?: number): Promise<View> {
    const { p, r } = await this.mutate(u, (p) => equip(p, id));
    return { ...this.bag(p, 0, o), snack: `Надето: ${r.item.name}` };
  }

  private async doSell(u: number, id: number, o?: number): Promise<View> {
    const { p, r } = await this.mutate(u, (p) => sellItem(p, id));
    return { ...this.bag(p, 0, o), snack: `Продано за ${r.price} 🪙` };
  }

  private async doJunk(u: number, o?: number): Promise<View> {
    const { p, r } = await this.mutate(u, (p) => sellJunk(p));
    return { ...this.bag(p, 0, o), snack: r.count ? `Продано ${r.count} шт. за ${r.gold} 🪙` : "Хлама нет: всё лучше надетого или редкое." };
  }

  // ================= лавка, кузница, алхимик =================

  private shop(p: Player, o?: number): View {
    const gp = shopGearPrice(p.level);
    const text = [
      "🏪 Лавка старого Гримса",
      `«Заходи, путник. У меня - честные цены… почти.»`,
      "",
      `🧪 Зелье лечения (+${BALANCE.potionSmall.heal * 100}% ❤) - ${BALANCE.potionSmall.price} 🪙`,
      `⚗ Большое зелье (+${BALANCE.potionBig.heal * 100}% ❤) - ${BALANCE.potionBig.price} 🪙`,
      `🗡🥋📿 Снаряжение ${p.level} ур. (обычное) - ${gp} 🪙`,
      "",
      "⚒ Кузница - заточка надетого за руду.",
      "🌿 Алхимик - зелья из трав дешевле.",
      "",
      `У вас: 🪙 ${fmt(p.gold)} · 🧪 ${p.data.potions.small} · ⚗ ${p.data.potions.big}`,
    ].join("\n");
    return {
      text,
      kb: inline([
        [btn.cb(`🧪 ×1 · ${BALANCE.potionSmall.price}`, this.pl({ a: "bp", k: "s", q: 1 }, o)), btn.cb(`🧪 ×5 · ${BALANCE.potionSmall.price * 5}`, this.pl({ a: "bp", k: "s", q: 5 }, o))],
        [btn.cb(`⚗ Большое · ${BALANCE.potionBig.price}`, this.pl({ a: "bp", k: "b", q: 1 }, o))],
        [btn.cb("🗡 Оружие", this.pl({ a: "bg", s: "weapon" }, o)), btn.cb("🥋 Броня", this.pl({ a: "bg", s: "armor" }, o)), btn.cb("📿 Амулет", this.pl({ a: "bg", s: "amulet" }, o))],
        [btn.cb("⚒ Кузница", this.pl({ a: "forge" }, o), "primary"), btn.cb("🌿 Алхимик", this.pl({ a: "alch" }, o), "primary")],
      ]),
    };
  }

  private async doBuyPotion(u: number, kind: "small" | "big", qty: number, o?: number): Promise<View> {
    const { p, r } = await this.mutate(u, (p) => buyPotion(p, kind, qty));
    return { ...this.shop(p, o), snack: `Куплено за ${r} 🪙` };
  }

  private async doBuyGear(u: number, slot: Slot, o?: number): Promise<View> {
    if (!(slot in SLOT_INFO)) throw new GameError("Нет такого товара.");
    const { p, r } = await this.mutate(u, (p) => buyGear(p, slot, this.rng));
    return { ...this.itemView(p, r.id, o), snack: "Покупка в сумке!" };
  }

  private forgeView(p: Player, o?: number): View {
    const lines = ["⚒ Кузница Брана", "«Каждый удар молота - шаг к легенде. Или к обломкам.»", "", `У вас: ⛏ ${p.data.mats.ore} руды · 🪙 ${fmt(p.gold)}`, ""];
    const row: Button[] = [];
    for (const sl of Object.keys(SLOT_INFO) as Slot[]) {
      const it = p.data.eq[sl];
      if (!it) {
        lines.push(`${SLOT_INFO[sl].emoji} -`);
        continue;
      }
      if (it.up >= BALANCE.forgeMax) {
        lines.push(`${SLOT_INFO[sl].emoji} ${this.itemLine(it)} - предел`);
        continue;
      }
      const c = forgeCost(it);
      lines.push(`${SLOT_INFO[sl].emoji} ${this.itemLine(it)}`, `   → +${it.up + 1}: ⛏ ${c.ore} · 🪙 ${c.gold} · шанс ${Math.round(c.chance * 100)}%`);
      row.push(btn.cb(`${SLOT_INFO[sl].emoji} +${it.up + 1}`, this.pl({ a: "fg", s: sl }, o), "primary"));
    }
    lines.push("", "Каждая заточка: +8% к свойствам предмета. Неудача забирает руду и золото, но не ломает вещь.");
    return { text: lines.join("\n"), kb: inline([row, [btn.cb("◀ В лавку", this.pl({ a: "shop" }, o)), btn.cb("⛏ Промыслы", this.pl({ a: "gather" }, o))]]) };
  }

  private async doForge(u: number, slot: Slot, o?: number): Promise<View> {
    if (!(slot in SLOT_INFO)) throw new GameError("Нет такого слота.");
    const { p, r } = await this.mutate(u, (p) => forge(p, slot, this.rng));
    return { ...this.forgeView(p, o), snack: r.ok ? `Успех! ${r.item.name} +${r.item.up}` : "Молот соскользнул… неудача." };
  }

  private alchView(p: Player, o?: number): View {
    const s = BALANCE.potionSmall, b = BALANCE.potionBig;
    return {
      text: [
        "🌿 Хижина алхимички Иветты",
        "«Принеси травы - сварю. Не принесёшь - не сварю.»",
        "",
        `🧪 Зелье: ${s.herbs} 🌿 + ${s.craftGold} 🪙`,
        `⚗ Большое зелье: ${b.herbs} 🌿 + ${b.craftGold} 🪙`,
        "",
        `У вас: 🌿 ${p.data.mats.herb} · 🧪 ${p.data.potions.small} · ⚗ ${p.data.potions.big}`,
      ].join("\n"),
      kb: inline([
        [btn.cb("🧪 Сварить", this.pl({ a: "cr", k: "s" }, o), "primary"), btn.cb("⚗ Сварить большое", this.pl({ a: "cr", k: "b" }, o), "primary")],
        [btn.cb("◀ В лавку", this.pl({ a: "shop" }, o)), btn.cb("🌿 За травами", this.pl({ a: "gather" }, o))],
      ]),
    };
  }

  private async doCraft(u: number, kind: "small" | "big", o?: number): Promise<View> {
    const { p } = await this.mutate(u, (p) => craftPotion(p, kind));
    return { ...this.alchView(p, o), snack: kind === "big" ? "Большое зелье готово!" : "Зелье готово!" };
  }

  // ================= промыслы =================

  private gatherView(p: Player, o?: number): View {
    const g = p.data.gather;
    const now = this.now();
    if (g) {
      const done = now >= g.end;
      const total = g.end - g.start;
      const left = Math.max(0, Math.ceil((g.end - now) / 60000));
      return {
        text: [
          `${GATHER[g.kind].emoji} ${GATHER[g.kind].name}`,
          `${bar(Math.min(total, now - g.start), total)} ${done ? "готово!" : `ещё ${left} мин.`}`,
          "",
          done ? "Добыча ждёт вас." : "Пока идёт промысел, можно ходить в походы.",
        ].join("\n"),
        kb: inline([[done
          ? btn.cb("📦 Забрать добычу", this.pl({ a: "gc" }, o), "positive")
          : btn.cb("🔄 Обновить", this.pl({ a: "gather" }, o))]]),
      };
    }
    const label = (h: number) => (h < 1 ? `${h * 60} мин` : `${h} ч`);
    return {
      text: [
        "⛏ Промыслы",
        "Отправьте героя за ресурсами - добыча придёт сама, пока вы заняты.",
        "",
        `⛏ Рудник - руда для кузницы (~${Math.round(GATHER.ore.perHour * (1 + p.level * 0.04))} в час)`,
        `🌿 Травничество - травы для зелий (~${Math.round(GATHER.herb.perHour * (1 + p.level * 0.04))} в час)`,
        "",
        `У вас: ⛏ ${p.data.mats.ore} · 🌿 ${p.data.mats.herb}`,
      ].join("\n"),
      kb: inline([
        GATHER_HOURS.map((h, i) => btn.cb(`⛏ ${label(h)}`, this.pl({ a: "gs", k: "ore", h: i }, o))),
        GATHER_HOURS.map((h, i) => btn.cb(`🌿 ${label(h)}`, this.pl({ a: "gs", k: "herb", h: i }, o))),
      ]),
    };
  }

  private async doGather(u: number, kind: GatherKind, h: number, o?: number): Promise<View> {
    if (!(kind in GATHER)) throw new GameError("Нет такого промысла.");
    const { p } = await this.mutate(u, (p) => startGather(p, kind, h, this.now()));
    return { ...this.gatherView(p, o), snack: "Герой отправился на промысел!" };
  }

  private async doClaim(u: number, o?: number): Promise<View> {
    const { p, r } = await this.mutate(u, (p) => claimGather(p, this.now()));
    const v = this.gatherView(p, o);
    return {
      ...v,
      text: `📦 Добыто: +${r.amount} ${GATHER[r.kind].emoji} ${GATHER[r.kind].item}, +${r.xp} ✨${r.levelUps ? `\n🎉 Новый уровень: ${p.level}!` : ""}\n\n${v.text}`,
      snack: `+${r.amount} ${GATHER[r.kind].item}`,
    };
  }

  // ================= дар, энергия =================

  private async doDaily(u: number, o?: number): Promise<View> {
    const { p, r } = await this.mutate(u, (p) => claimDaily(p, this.now()));
    const days = Array.from({ length: 7 }, (_, i) => (i < r.streak ? "🟩" : "⬜")).join("");
    return {
      text: [
        "🎁 Дар Летописца",
        `День ${r.streak} из 7: ${days}`,
        "",
        `+${fmt(r.gold)} 🪙${r.gems ? ` · +${r.gems} 💎` : ""}${r.energy ? " · ⚡ энергия восполнена!" : ""}`,
        r.streak < 7 ? "Заходите завтра - награда растёт. На 7-й день - кристаллы!" : "Неделя пройдена! Серия начинается заново.",
        "",
        `🪙 ${fmt(p.gold)} · 💎 ${p.gems}`,
      ].join("\n"),
      kb: inline([[btn.cb("⚔ В поход", this.pl({ a: "map" }, o), "primary"), btn.cb("👤 Герой", this.pl({ a: "hero" }, o))]]),
      snack: `+${r.gold} 🪙`,
    };
  }

  private async doRefill(u: number, o?: number): Promise<View> {
    const { p } = await this.mutate(u, (p) => refillEnergy(p, this.now()));
    return { ...(await this.hero(p, o)), snack: "Энергия восполнена ⚡" };
  }

  // ================= таверна =================

  private tavern(p: Player, o?: number, extra: string[] = []): View {
    const stakes = [50, 100, 500, 1000].filter((s) => s <= Math.max(50, p.gold));
    return {
      text: [
        ...extra,
        ...(extra.length ? [""] : []),
        "🍺 Таверна «Пьяный грифон»",
        "Одноглазый Борн трясёт кости: «Сыграем? У кого больше - тот и забирает».",
        "",
        `Ставка от ${BALANCE.diceMin} до ${fmt(BALANCE.diceMax)} 🪙. Своя ставка: «кости 300».`,
        `У вас: 🪙 ${fmt(p.gold)}`,
      ].join("\n"),
      kb: inline([stakes.map((s) => btn.cb(`🎲 ${s}`, this.pl({ a: "dice", s }, o), "primary"))]),
      photo: this.attachment("tavern"),
    };
  }

  private async doDice(u: number, stake: number, o?: number): Promise<View> {
    const { p, r } = await this.mutate(u, (p) => dice(p, stake, this.rng));
    const face = (n: number) => ["", "⚀", "⚁", "⚂", "⚃", "⚄", "⚅"][n];
    const res = r.delta > 0 ? `🎉 Победа! +${fmt(r.delta)} 🪙` : r.delta < 0 ? `💸 Проигрыш: −${fmt(-r.delta)} 🪙` : "🤝 Ничья - ставка возвращена.";
    return {
      ...this.tavern(p, o, [`🎲 Вы: ${face(r.me[0])} ${face(r.me[1])} = ${r.me[0] + r.me[1]}`, `🎲 Борн: ${face(r.foe[0])} ${face(r.foe[1])} = ${r.foe[0] + r.foe[1]}`, res]),
      snack: res.slice(0, 90),
    };
  }

  // ================= рейтинги =================

  private async top(t: string, o?: number): Promise<View> {
    const tabs: Button[] = [
      btn.cb("⚔ Сильнейшие", this.pl({ a: "top", t: "level" }, o), t === "level" ? "primary" : "secondary"),
      btn.cb("🪙 Богачи", this.pl({ a: "top", t: "gold" }, o), t === "gold" ? "primary" : "secondary"),
    ];
    const tabs2: Button[] = [
      btn.cb("🤺 Дуэлянты", this.pl({ a: "top", t: "pvp" }, o), t === "pvp" ? "primary" : "secondary"),
      btn.cb("🏰 Гильдии", this.pl({ a: "top", t: "guild" }, o), t === "guild" ? "primary" : "secondary"),
    ];
    const medal = (i: number) => ["🥇", "🥈", "🥉"][i] ?? `${i + 1}.`;
    let lines: string[];
    if (t === "guild") {
      const rows = await this.store.guildTop(10);
      lines = ["🏰 Сильнейшие гильдии", "", ...(rows.length ? rows.map((g, i) => `${medal(i)} ${g.name} - ур. ${g.level}, ${g.members} чел., сила ${g.power}`) : ["Гильдий пока нет - станьте первым!"])];
    } else {
      const by = t === "gold" ? "gold" : t === "pvp" ? "pvp" : "level";
      const rows = await this.store.top(by, 10);
      const title = by === "gold" ? "🪙 Богачи Эльтара" : by === "pvp" ? "🤺 Лучшие дуэлянты" : "⚔ Сильнейшие герои";
      lines = [title, "", ...(rows.length ? rows.map((r, i) => {
        const v = by === "gold" ? `${fmt(r.gold)} 🪙` : by === "pvp" ? `${r.pvp} побед` : `${r.level} ур.`;
        return `${medal(i)} ${CLASSES[r.cls]?.emoji ?? ""} ${mention(r.id, r.name)} #${r.num ?? "?"} - ${v}`;
      }) : ["Пока пусто."])];
    }
    return { text: lines.join("\n"), kb: inline([tabs, tabs2]) };
  }

  // ================= гильдии =================

  private async guildView(p: Player, o?: number): Promise<View> {
    if (!p.guild_id) {
      return {
        text: [
          "🏰 Гильдии",
          "Вместе - сильнее: каждый уровень гильдии даёт всем её членам +3% золота и опыта в походах.",
          "",
          `Основать: «гильдия создать Название» - ${fmt(BALANCE.guildCost)} 🪙, с ${BALANCE.guildMinLevel} уровня.`,
          "Вступить: «гильдия вступить Название».",
        ].join("\n"),
        kb: inline([[btn.cb("🏆 Топ гильдий", this.pl({ a: "top", t: "guild" }, o), "primary")]]),
      };
    }
    const g = await this.store.guildInfo(p.guild_id);
    if (!g) return { text: "Гильдия не найдена." };
    const cap = BALANCE.guildBaseCap + BALANCE.guildCapPerLevel * (g.level - 1);
    const isLeader = g.leader === p.id;
    const upCost = g.level * BALANCE.guildUpgradePerLevel;
    const lines = [
      `🏰 ${g.name} · уровень ${g.level}`,
      `👥 ${g.members_count}/${cap} · 💪 сила ${g.power} · 💰 казна ${fmt(g.treasury)} 🪙`,
      `Бонус: +${Math.round(guildBonus(g.level) * 100)}% золота и опыта`,
      g.level < BALANCE.guildMaxLevel ? `Улучшение до ${g.level + 1} ур.: ${fmt(upCost)} 🪙 из казны` : "Максимальный уровень!",
      "",
      "Состав:",
      ...g.members.map((m, i) => `${i + 1}. ${CLASSES[m.cls]?.emoji ?? ""} ${mention(m.id, m.name)} - ${m.level} ур.${m.id === g.leader ? " 👑" : ""}`),
    ];
    if (isLeader) lines.push("", "Лидеру: «гильдия выгнать @ник» или ссылкой.");
    const rows: Button[][] = [[btn.cb("💰 +100", this.pl({ a: "gd", s: 100 }, o)), btn.cb("💰 +1000", this.pl({ a: "gd", s: 1000 }, o))]];
    if (isLeader && g.level < BALANCE.guildMaxLevel) rows.push([btn.cb(`⬆ Улучшить · ${fmt(upCost)}`, this.pl({ a: "gu" }, o), "positive")]);
    rows.push([btn.cb("🏆 Топ гильдий", this.pl({ a: "top", t: "guild" }, o)), btn.cb("🚪 Покинуть", this.pl({ a: "gl" }, o), "negative")]);
    return { text: lines.join("\n"), kb: inline(rows) };
  }

  private async guildText(u: number, peer: number, sub: string, arg: string): Promise<View> {
    const o = peer >= CHAT_PEER ? u : undefined;
    const p = await this.store.getPlayer(u);
    if (!p) return this.welcome(u, o);
    if (sub === "создать") {
      if (!GUILD_RE.test(arg)) throw new GameError("Название гильдии: 3-24 символа, буквы, цифры, пробел, дефис.");
      const g = await this.store.guildCreate(u, arg, BALANCE.guildCost, BALANCE.guildMinLevel);
      return { text: `🏰 Гильдия «${g.name}» основана! Вы - её лидер 👑.\nЗовите друзей: «гильдия вступить ${g.name}».` };
    }
    if (sub === "вступить") {
      if (!arg) throw new GameError("Укажите название: «гильдия вступить Название».");
      const g = await this.store.guildJoin(u, arg, BALANCE.guildBaseCap, BALANCE.guildCapPerLevel);
      return { text: `🏰 Добро пожаловать в «${g.name}»!` };
    }
    if (sub === "выгнать") {
      const target = parseMention(arg);
      if (!target) throw new GameError("Укажите игрока: «гильдия выгнать @ник».");
      await this.store.guildKick(u, target);
      return { text: "Игрок исключён из гильдии." };
    }
    if (sub === "покинуть") return this.guildLeave(u, o);
    return this.guildView(p, o);
  }

  private async guildDonate(u: number, amount: number, o?: number): Promise<View> {
    if (amount !== 100 && amount !== 1000) throw new GameError("Неверная сумма.");
    const r = await this.store.guildDonate(u, amount);
    const p = (await this.store.getPlayer(u))!;
    return { ...(await this.guildView(p, o)), snack: `Казна: ${fmt(r.treasury)} 🪙` };
  }

  private async guildUpgrade(u: number, o?: number): Promise<View> {
    const r = await this.store.guildUpgrade(u, BALANCE.guildUpgradePerLevel, BALANCE.guildMaxLevel);
    const p = (await this.store.getPlayer(u))!;
    return { ...(await this.guildView(p, o)), snack: `Гильдия достигла ${r.level} уровня!` };
  }

  private async guildLeave(u: number, o?: number): Promise<View> {
    const r = await this.store.guildLeave(u);
    const p = (await this.store.getPlayer(u))!;
    const v = await this.guildView(p, o);
    return { ...v, text: `${r.disbanded ? `Гильдия «${r.name}» распущена.` : `Вы покинули «${r.name}».`}\n\n${v.text}` };
  }

  // ================= дуэли =================

  private async duelText(m: IncomingMessage, rest: string[]): Promise<View> {
    const u = m.from_id;
    let target = m.reply_message?.from_id ?? m.fwd_messages?.[0]?.from_id ?? 0;
    const restText = rest.join(" ");
    if (!target) target = parseMention(restText) ?? 0;
    const stakeStr = rest.find((w) => /^\d+$/.test(w));
    const stake = stakeStr ? parseInt(stakeStr, 10) : 0;
    if (!target || target < 0) {
      throw new GameError("Кого вызываем? Ответьте на сообщение игрока: «дуэль 100» - или «дуэль @ник 100».");
    }
    if (target === u) throw new GameError("Сразиться с собой - это к философам.");
    if (stake < 0 || stake > BALANCE.duelMaxStake) throw new GameError(`Ставка - до ${fmt(BALANCE.duelMaxStake)} 🪙.`);
    const [me, foe] = await Promise.all([this.store.getPlayer(u), this.store.getPlayer(target)]);
    if (!me) return this.welcome(u, m.peer_id >= CHAT_PEER ? u : undefined);
    if (!foe) throw new GameError("У этого игрока ещё нет героя.");
    if (me.gold < stake) throw new GameError("У вас нет столько золота для ставки.");
    const d = await this.store.duelCreate(m.peer_id, u, target, stake);
    return {
      text: [
        `🤺 ${mention(u, me.name)} (${CLASSES[me.cls].emoji} ${me.level} ур.) бросает перчатку ${mention(target, foe.name)} (${CLASSES[foe.cls].emoji} ${foe.level} ур.)!`,
        stake ? `Ставка: ${fmt(stake)} 🪙` : "Бой за честь, без ставки.",
        "Вызов действует 5 минут.",
      ].join("\n"),
      kb: inline([[btn.cb("⚔ Принять", { a: "duelA", d: d.id }, "positive"), btn.cb("✖ Отказаться", { a: "duelD", d: d.id }, "negative")]]),
    };
  }

  private async duelAnswer(u: number, id: number, accept: boolean): Promise<View> {
    const d = await this.store.duelAnswer(id, u, accept);
    const [a, b] = await Promise.all([this.store.getPlayer(d.challenger), this.store.getPlayer(d.target)]);
    if (!a || !b) throw new GameError("Кто-то из бойцов пропал.");
    if (!accept) return { text: `✖ ${mention(b.id, b.name)} отказывается от дуэли с ${mention(a.id, a.name)}.`, snack: "Вызов отклонён" };
    if (d.stake > 0 && (a.gold < d.stake || b.gold < d.stake)) {
      return { text: `💸 Дуэль сорвалась: у кого-то из бойцов нет ${fmt(d.stake)} 🪙 для ставки.`, snack: "Не хватает золота" };
    }
    const sim = duelSim(a, b, this.rng);
    const win = sim.winner === 0 ? a : b;
    const lose = sim.winner === 0 ? b : a;
    let paid = d.stake === 0;
    if (d.stake > 0) paid = await this.store.transfer(lose.id, win.id, d.stake);
    await this.mutate(win.id, (p) => { p.pvp++; });
    await this.mutate(lose.id, (p) => { p.data.pvpL++; });
    const log = sim.log.length > 8 ? [...sim.log.slice(0, 3), "…", ...sim.log.slice(-4)] : sim.log;
    return {
      text: [
        `⚔ Дуэль: ${mention(a.id, a.name)} против ${mention(b.id, b.name)}`,
        "━━━━━━━━━━━━",
        ...log,
        "━━━━━━━━━━━━",
        `🏆 Победа за ${mention(win.id, win.name)}!${d.stake ? paid ? ` Забирает ${fmt(d.stake)} 🪙` : " (ставку проигравший уже потратил)" : ""}`,
      ].join("\n"),
      snack: "Дуэль сыграна!",
    };
  }

  // ================= прочее =================

  private async rename(u: number, name: string): Promise<View> {
    name = name.trim().replace(/\s+/g, " ");
    if (!NAME_RE.test(name)) throw new GameError("Имя: 3-20 символов - буквы, цифры, пробел, дефис. Пример: «ник Арвен».");
    const { p, r: cost } = await this.mutate(u, (p) => {
      const cost = p.data.renamed ? BALANCE.renameCost : 0; // первая смена имени - бесплатно
      if (p.gold < cost) throw new GameError(`Смена имени стоит ${BALANCE.renameCost} 🪙.`);
      p.gold -= cost;
      p.name = name;
      p.data.renamed = true;
      return cost;
    });
    return { text: `✏ Летописец переписал страницу: теперь вы - ${p.name}.${cost ? ` (−${cost} 🪙)` : " Первая смена имени - бесплатно."}` };
  }

  private async isAdminUser(u: number): Promise<boolean> {
    return this.admins.has(u) || (await this.store.isAdmin(u).catch(() => false));
  }

  /** Справка с вкладками: игра, беседы, админ (только для админов игры). */
  private help(o?: number, tab = "game", admin = false): View {
    const tabs: [string, string][] = [["game", "⚔ Игра"], ["chat", "💬 Беседы"], ...(admin ? [["adm", "🛠 Админ"] as [string, string]] : [])];
    const t = tabs.some(([k]) => k === tab) ? tab : "game";
    let text: string;
    if (t === "chat") {
      text = this.chat.help().text;
    } else if (t === "adm") {
      text = [
        "🛠 Команды админа игры (в личке с ботом)",
        "",
        "adm - статистика игры",
        "adm-give ID золото [кристаллы] - выдать (можно с минусом)",
        "adm-ban ID · adm-unban ID - заблокировать / разблокировать героя",
        "adm-post текст - пост на стене группы",
        "adm-status текст - статус группы",
        "",
        "ID: игровой ID, id ВК, @упоминание или перешлите сообщение игрока.",
      ].join("\n");
    } else {
      text = [
        `📜 ${GAME_NAME} - команды`,
        "",
        "⚔ Приключения",
        "поход - карта и бои · герой - ваш профиль и игровой ID",
        "«профиль 12» - чужой профиль по ID (или ответом на сообщение)",
        "промыслы - руда и травы по таймеру",
        "🎁 дар - ежедневная награда, серия 7 дней",
        "",
        "🎒 Снаряжение",
        "сумка - вещи · лавка - зелья и снаряжение",
        "кузница - заточка до +10 · алхимик - зелья из трав",
        "",
        "🍺 Развлечения",
        "таверна · «кости 100» - игра в кости",
        "🤺 «дуэль 100» - ответом на сообщение игрока",
        "🏆 топ - рейтинги",
        "",
        "🏰 Гильдии",
        "гильдия · «гильдия создать Имя» · «гильдия вступить Имя» · «гильдия покинуть»",
        "",
        "⚙ Прочее",
        `«ник Новое имя» - первый раз бесплатно, потом ${BALANCE.renameCost} 🪙`,
        "энергия - восполнить за 💎",
        "",
        "В беседе - те же команды через /: /герой, /поход, /дуэль 100.",
      ].join("\n");
    }
    return {
      text,
      kb: inline([
        tabs.map(([k, label]) => btn.cb(label, this.pl({ a: "help", t: k }, o), k === t ? "primary" : "secondary")),
        [btn.cb("⚔ В поход", this.pl({ a: "map" }, o), "positive"), btn.cb("👤 Герой", this.pl({ a: "hero" }, o))],
      ]),
    };
  }

  /**
   * Цель команды: ответ или пересланное сообщение → его автор; иначе [id…|…] / vk.com/id…,
   * «#12» или небольшое число → игровой ID, большое число (от 1 000 000) → id ВК.
   */
  private async resolveTarget(m: IncomingMessage, arg: string): Promise<number | null> {
    const ref = m.reply_message?.from_id ?? m.fwd_messages?.[0]?.from_id;
    if (ref && ref > 0) return ref;
    const mention = parseMention(arg.trim());
    if (mention) return mention;
    const num = arg.trim().match(/^#?(\d+)$/);
    if (!num) return null;
    const n = Number(num[1]);
    if (!arg.trim().startsWith("#") && n >= 1_000_000) return n;
    const byNum = await this.store.playerByNum(n);
    if (byNum || arg.trim().startsWith("#")) return byNum;
    return (await this.store.getPlayer(n)) ? n : null; // маленький id ВК (старые аккаунты)
  }

  private async publicProfile(id: number, o?: number): Promise<View> {
    const raw = await this.store.getPlayer(id);
    if (!raw) throw new GameError("У этого игрока ещё нет героя.");
    const p = await this.look(raw);
    const s = stats(p);
    const c = CLASSES[p.cls];
    const d = p.data;
    const rank = await this.store.rank(p.id).catch(() => 0);
    const guild = p.guild_id ? await this.store.guildInfo(p.guild_id).catch(() => null) : null;
    const eq = (Object.keys(SLOT_INFO) as Slot[]).map((sl) => `${SLOT_INFO[sl].emoji} ${d.eq[sl] ? this.itemLine(d.eq[sl]!) : "-"}`);
    const lines = [
      `${c.emoji} ${mention(p.id, p.name)} · ${c.name}, ${p.level} ур.`,
      `🆔 ID: ${p.num ?? "?"}${rank ? ` · место в топе: #${rank}` : ""}`,
      ...(p.banned ? ["⛔ Герой заблокирован"] : []),
      "",
      `💪 Сила героя: ${fmt(power(p))}`,
      `⚔ Атака ${s.atk} · 🛡 Защита ${s.def} · 🎯 Крит ${s.crit}%`,
      `🏰 Гильдия: ${guild ? `${guild.name} (ур. ${guild.level})` : "нет"}`,
      "",
      ...eq,
      "",
      `🏆 Побед: ${d.wins} · 👑 Боссов: ${d.bosses} · 🤺 Дуэлей выиграно: ${p.pvp}`,
    ];
    return {
      text: lines.join("\n"),
      kb: inline([[btn.cb("👤 Мой герой", this.pl({ a: "hero" }, o))]]),
      photo: this.attachment(`cls_${p.cls}`),
    };
  }

  private async admin(m: IncomingMessage, cmd: string): Promise<View> {
    const parts = cmd.split(/\s+/);
    const op = parts[0];
    if (op === "adm" || op === "admin" || op === "adm-stat") {
      const s = await this.store.stats();
      return {
        text: [
          "🛠 Статистика", ...Object.entries(s).map(([k, v]) => `${k}: ${fmt(Number(v))}`), "",
          "adm-give ЦЕЛЬ золото [кристаллы] · adm-ban ЦЕЛЬ · adm-unban ЦЕЛЬ",
          "adm-post текст - пост на стене группы · adm-status текст - статус группы",
          "ЦЕЛЬ: игровой ID (12 или #12), id ВК, @упоминание или перешлите сообщение игрока.",
        ].join("\n"),
      };
    }
    if (op === "adm-post" || op === "adm-status") {
      const raw = (m.text ?? "").replace(/^\[(club|public)\d+\|[^\]]*\]\s*[,:]?\s*/i, "").replace(/^[\/!]\s*/, "").trim();
      const body = raw.slice(raw.split(/\s+/)[0].length).trim();
      if (!body) return { text: `Напишите текст: «${op} ...»` };
      const uvk = await this.userVk();
      if (!uvk) return { text: "Нет ключа админа сообщества. Откройте ссылку входа: .../eltar?auth=start" };
      const gid = await this.groupIdFn();
      if (op === "adm-status") {
        await uvk.call("status.set", { group_id: gid, text: body.slice(0, 140) });
        return { text: "Статус группы обновлён." };
      }
      const r = await uvk.call<{ post_id: number }>("wall.post", { owner_id: -gid, from_group: 1, message: body });
      return { text: `Пост опубликован: vk.com/wall-${gid}_${r.post_id}` };
    }
    // цель из ответа/пересылки - тогда все числа после команды это суммы; иначе первое слово цель
    const byRef = !!(m.reply_message?.from_id ?? m.fwd_messages?.[0]?.from_id);
    const args = parts.slice(1);
    const id = await this.resolveTarget(m, byRef ? "" : (args[0] ?? ""));
    if (!id) return { text: "Не понял, кому. Укажите игровой ID, id ВК, @упоминание или перешлите сообщение игрока." };
    const nums = (byRef ? args : args.slice(1)).map((x) => parseInt(x, 10)).filter((n) => !Number.isNaN(n));
    if (op === "adm-give") {
      const r = await this.store.adminGive(id, nums[0] ?? 0, nums[1] ?? 0);
      return { text: r ? `Готово: 🪙 ${fmt(r.gold)} · 💎 ${r.gems}` : "У этого игрока нет героя." };
    }
    if (op === "adm-ban" || op === "adm-unban") {
      const r = await this.store.adminBan(id, op === "adm-ban");
      return { text: r ? (op === "adm-ban" ? "Герой заблокирован." : "Герой разблокирован.") : "У этого игрока нет героя." };
    }
    return { text: "Неизвестная команда." };
  }

  private errorText(e: unknown): string {
    if (e instanceof GameError) return e.message;
    if (e instanceof DbError) return ERRORS[e.code] ?? "Что-то пошло не так.";
    console.error(e);
    return "⚠ Летописец уронил перо. Попробуйте ещё раз чуть позже.";
  }

  // ================= отправка =================

  private async send(peer: number, v: View): Promise<void> {
    const base = {
      peer_id: peer,
      random_id: Math.floor(Math.random() * 2_000_000_000),
      message: v.text.slice(0, 4000),
      disable_mentions: 1,
      dont_parse_links: 1,
    };
    let preSent = false;
    if (v.tpl) {
      // Карусель ВК всегда рисуется вплотную под текстом своего сообщения. Порядок попыток:
      // почти пустой текст (если tplBlank) → короткая строка; с фото → без фото; затем обычные кнопки.
      const tpls = [v.tpl, withoutPhotos(v.tpl)].filter((t, i, a) => i === 0 || JSON.stringify(t) !== JSON.stringify(a[0]));
      const texts = [...(v.tplBlank ? [BLANK] : []), (v.tplText ?? v.text).slice(0, 4000)];
      let n = 0;
      for (const tpl of tpls) {
        for (const message of texts) {
          try {
            if (v.pre && !preSent) {
              await this.vk.call("messages.send", { ...base, random_id: base.random_id + 50, message: v.pre.slice(0, 4000) });
              preSent = true;
            }
            await this.vk.call("messages.send", { ...base, random_id: base.random_id + n++, message, template: tpl });
            return;
          } catch (e) {
            console.error("carousel failed", n, e);
          }
        }
      }
    }
    // Вступление уже ушло отдельным сообщением - не повторяем его.
    const rest = preSent && v.pre && v.text.startsWith(v.pre) ? v.text.slice(v.pre.length).trim() : v.text;
    base.message = rest.slice(0, 4000);
    await this.vk.call("messages.send", {
      ...base, random_id: base.random_id + 7,
      ...(v.photo ? { attachment: v.photo } : {}),
      ...(v.kb ? { keyboard: v.kb } : {}),
    });
  }

  private async edit(peer: number, cmid: number, v: View): Promise<void> {
    try {
      await this.vk.call("messages.edit", {
        peer_id: peer, conversation_message_id: cmid, cmid,
        message: v.text.slice(0, 4000), keep_forward_messages: 1, disable_mentions: 1, dont_parse_links: 1,
        ...(v.photo ? { attachment: v.photo } : {}),
        ...(v.kb ? { keyboard: v.kb } : {}),
      });
    } catch (e) {
      console.error("edit failed, sending new", e);
      await this.send(peer, v);
    }
  }
}

const PROFILE_WORDS = new Set(["герой", "профиль", "проф", "игрок"]);

export function parseMention(text: string): number | null {
  const m = text.match(/\[id(\d+)\|/) ?? text.match(/vk\.(?:com|ru)\/id(\d+)/) ?? text.match(/^@?id(\d+)$/);
  return m ? Number(m[1]) : null;
}

/** Невидимый символ (хангыль-заполнитель): ВК не считает сообщение пустым, но ничего не показывает. */
const BLANK = "\u3164";

/** Та же карусель без фото (запасной вариант, если ВК не принял картинки). */
function withoutPhotos(tpl: unknown): unknown {
  const t = tpl as { elements?: Record<string, unknown>[] };
  if (!t?.elements) return tpl;
  return { ...t, elements: t.elements.map(({ photo_id: _p, action: _a, ...rest }) => rest) };
}
