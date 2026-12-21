// Бот: разбор сообщений и нажатий, экраны, отправка в ВК.
// Нажатия callback-кнопок (message_event) правят то же сообщение на месте - бой, сумка, лавка
// не засоряют чат. Payload кнопок проверяется: пользователь может подменить его вручную.

import {
  BALANCE, CLASS_COMBAT, CLASSES, ClassId, GAME_NAME, GATHER, GATHER_HOURS, GatherKind, GEAR, KINDS, LocationDef, LOCATIONS, RARITIES,
  SCALE, SLOT_INFO, Slot, SLOTS, STAT_INFO, STAT_KEYS, StatKey, TRIAL, CONSUMABLES, ConsKind,
} from "./content.ts";
import {
  Battle, battleTurn, BattleAction, autoBattle, buyGear, buyPotion, claimDaily, claimGather, craftGear, craftPotion, dice,
  autoEquip, bestGear, drinkPotion, duelSim, free, invMax, equip, forge, forgeCost, GameError, gearCraftCost, guildBonus, Item, itemScore, itemRequiredLevel, locationById, minutesToEnergy,
  bossProgress, bossReady, landKills, mobScale, newPlayerData, Player, potionLimit, power, refillEnergy, Rng, scaleReward, sellItem, sellJunk, sellPrice, shopGearPrice, startBattle,
  startGather, stats, tick, TurnResult, upMult, xpToNext, Affix, buyCons, buyStock, findItem, itemStats, shopStock, kindOf, ownKind, rerollCost, rerollItem, Stats,
} from "./engine.ts";
import { DbError, Store, TopBy } from "./store.ts";
import { AchDef, ACHIEVEMENTS, ARENA, CHAPTERS, PETS, REFERRAL, seasonName, TALENT_RESET_GEMS, WB } from "./meta.ts";
import {
  afterAction, arenaRating, mskDay, openTalentTier, seasonId, seasonTitle, snapshot, titleOf, trialLeft, trialStart,
} from "./progress.ts";
import { achLines, FEATURE_WORDS, Features } from "./features.ts";
import { maybeSpawn, sendTo } from "./world.ts";
import { runTick } from "./notify.ts";
import { CHAT_PEER, ChatModule } from "./chat.ts";
import { bar, btn, Button, fmt, HIDE_KB, inline, Keyboard, mention, Payload, persistent, VkApi } from "./vk.ts";
import { awakenOpen, addToys, eventActive, eventWinDrop, weekId } from "./event.ts";
import { AWAKEN, AWAKEN_LEVEL, AWAKEN_SWAP_GEMS, EVENT, EXTRA_TITLES, PIONEER } from "./meta2.ts";
import { awakenLine, EXTRA_WORDS, Extra } from "./extra.ts";
import { Treasury } from "./treasury.ts";
import { Social, who } from "./social.ts";
import { Donut, giftReady, takeGems, passDue, passLine, passRefill, passRefillsLeft, passRename, passTick } from "./donut.ts";
import { PartyModule } from "./party.ts";
import { PhotoUploader, vkUploader } from "./images.ts";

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
  /** убрать нижнюю клавиатуру (вместе со вступлением pre) */
  clearKb?: boolean;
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
  /** не больше стольких действий за 5 секунд от одного игрока (0 - без ограничения) */
  rateLimit?: number;
  /** загрузка картинок в сообщения (в тестах - подделка) */
  upload?: PhotoUploader;
  /** id ВК владельца бота: только ему доступен фонд комиссий */
  ownerId?: number;
}

export interface IncomingMessage {
  from_id: number;
  peer_id: number;
  text?: string;
  payload?: string;
  reply_message?: { from_id: number; conversation_message_id?: number };
  fwd_messages?: { from_id: number }[];
  conversation_message_id?: number;
  action?: { type: string; member_id?: number };
  /** метка из ссылки vk.me/...?ref=... (приглашения) */
  ref?: string;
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
/** дуэли в личке */
const DUEL_DM = { perDay: 20, ttlMin: 30, stakes: [0, 100, 500, 1000, 5000, 10000] };
/** Обращение к боту по имени в начале сообщения: «Эль» (от Эльтара) или «Летописец». */
export const BOT_NAME_RE = /^(?:эль|летописец)(?=$|[\s,:!.?])[\s,:!.?]*/i;
const NO_KB = inline([]); // правка сообщения без кнопок: старые кнопки исчезают

/**
 * Что из игры доступно в беседе: всё, что удобно делать вместе. Походы, сумка, лавка, босс, арена,
 * задания и прочая полная игра - в сообщениях сообщества (кнопка-ссылка «Играть в личке»).
 * Дуэли, подземелья, турниры, переводы и подарки в беседе идут своими командами и кнопками.
 */
const CHAT_GAME = new Set(["start", "hero", "top", "dice", "card", "cm", "cmA"]);

/** Число с двумя знаками после запятой без лишних нулей: 2,4 / 1,15 / 3. */
function fmt2(x: number): string {
  return String(Math.round(x * 100) / 100).replace(".", ",");
}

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
  EXPIRED: "Вызов устарел: на ответ даётся 5 минут в беседе и 30 минут в личке.",
  NO_DUEL: "Вызов не найден.",
  BAD_AMOUNT: "Неверная сумма.",
  SELF: "Себя не выгнать - можно только покинуть гильдию.",
  BANNED: "Ваш герой заблокирован.",
  CYCLE: "Нельзя: этот игрок сам в вашей цепочке приглашённых.",
  COOLDOWN: "Слишком часто - попробуйте позже.",
  MARRIED_SELF: "Вы уже в браке в этой беседе. Сначала «развод».",
  MARRIED_TARGET: "Этот участник уже в браке.",
  NOT_MARRIED: "Вы не в браке.",
  NO_PROPOSAL: "Предложение не найдено.",
  NO_ITEM: "Этой вещи уже нет в сумке.",
  TOO_MANY: "У вас уже 5 лотов на рынке - снимите какой-нибудь.",
  SOLD: "Лот уже продан или снят.",
  SELF_LOT: "Свой лот не купить 🙂",
  BAG_FULL: "Сумка полна - освободите место.",
  NO_BOSS: "Мирового босса сейчас нет.",
  WB_LIMIT: `Все ваши атаки по этому боссу сделаны (${WB.maxHits}). Дальше бьют остальные.`,
  QUIZ_ACTIVE: "Викторина уже идёт - отвечайте!",
  NO_PLAYER: "Игрок не найден.",
  PARTY_EXISTS: "В этой беседе уже собирается группа - вступайте в неё!",
  PARTY_CLOSED: "Сбор уже закрыт.",
  ALREADY_IN: "Вы уже в группе.",
  PARTY_FULL: "Мест больше нет.",
  NOT_IN_PARTY: "Вас нет в этой группе.",
  NOT_PARTY_LEADER: "Начать может только тот, кто собрал группу.",
  PARTY_SMALL: "Пока мало участников.",
  GB_DEAD: "Страж этой недели уже повержен.",
};

export class Bot {
  private store: Store;
  private vk: VkApi;
  private rng: Rng;
  private ownerId: number;
  private now: () => number;
  private admins: Set<number>;
  readonly chat: ChatModule;

  private userVk: () => Promise<VkApi | null>;
  private groupIdFn: () => Promise<number>;
  private media: Record<string, { p: string; k: string | null }> = {};
  private mediaTs = -Infinity;
  private rateLimit: number;
  private hits = new Map<number, number[]>();
  readonly features: Features;
  readonly extra: Extra;
  readonly party: PartyModule;
  readonly donut: Donut;
  readonly treasury: Treasury;
  readonly social: Social;
  private upload: PhotoUploader;

  constructor(deps: BotDeps) {
    this.store = deps.store;
    this.vk = deps.vk;
    this.rng = deps.rng ?? Math.random;
    this.ownerId = deps.ownerId ?? 0;
    this.now = deps.now ?? Date.now;
    this.admins = new Set(deps.adminIds ?? []);
    this.upload = deps.upload ?? vkUploader(this.vk);
    this.chat = new ChatModule(this.store, this.vk, this.rng, deps.groupId ?? (() => Promise.resolve(0)), this.upload);
    this.userVk = deps.userVk ?? (() => Promise.resolve(null));
    this.groupIdFn = deps.groupId ?? (() => Promise.resolve(0));
    this.rateLimit = deps.rateLimit ?? 0;
    this.features = new Features({
      store: this.store, vk: this.vk, rng: this.rng, now: this.now,
      mutate: (id, fn) => this.mutate(id, fn),
      pl: (p, o) => this.pl(p, o),
      itemLine: (it) => this.itemLine(it),
      attachment: (k) => this.attachment(k),
      groupId: () => this.groupIdFn(),
    });
    this.extra = new Extra({
      store: this.store, vk: this.vk, rng: this.rng, now: this.now,
      mutate: (id, fn) => this.mutate(id, fn),
      pl: (p, o) => this.pl(p, o),
      itemLine: (it) => this.itemLine(it),
      attachment: (k) => this.attachment(k),
      groupId: () => this.groupIdFn(),
      upload: this.upload,
    });
    this.party = new PartyModule({ store: this.store, rng: this.rng, now: this.now, mutate: (id, fn) => this.mutate(id, fn) });
    this.donut = new Donut({
      store: this.store, vk: this.vk, rng: this.rng, now: this.now,
      mutate: (id, fn) => this.mutate(id, fn),
      pl: (p, o) => this.pl(p, o),
      itemLine: (it) => this.itemLine(it),
      attachment: (k) => this.attachment(k),
      groupId: () => this.groupIdFn(),
      admins: () => [...this.admins],
      send: async (peer, text) => {
        await sendTo(this.vk, this.store, [peer], text);
      },
      refShare: (u, grantId, chest) => this.refShare(u, grantId, chest),
    });
    this.treasury = new Treasury({
      store: this.store, vk: this.vk, rng: this.rng, now: this.now,
      mutate: (id, fn) => this.mutate(id, fn),
      pl: (p, o) => this.pl(p, o),
      itemLine: (it) => this.itemLine(it),
      attachment: (k) => this.attachment(k),
      groupId: () => this.groupIdFn(),
      // владелец: ELTAR_OWNER_ID → запись owner_id в eltar.kv → первый из админов
      owner: () => this.ownerIdFn(),
      send: async (peer, text) => {
        await sendTo(this.vk, this.store, [peer], text);
      },
    });
    this.social = new Social({
      store: this.store, vk: this.vk, rng: this.rng, now: this.now,
      mutate: (id, fn) => this.mutate(id, fn),
      pl: (p, o) => this.pl(p, o),
      itemLine: (it) => this.itemLine(it),
      attachment: (k) => this.attachment(k),
      groupId: () => this.groupIdFn(),
      sendView: (peer, v) => this.send(peer, v),
    });
  }

  /**
   * Обновить клавиатуру игроку (по просьбе админа: id ставятся в eltar.kv «kb_reset» только из базы).
   * Есть герой - главное меню; нет - кнопка «Начать» и выбор класса.
   */
  /** Служебное сообщение игроку от имени бота (очередь ставится только из базы). */
  async notice(u: number, text: string): Promise<string> {
    const msg = text.trim().slice(0, 4000);
    if (!msg) return `${u}: пустой текст`;
    await this.send(u, { text: msg });
    return `${u}: отправлено`;
  }

  async resetKeyboard(u: number): Promise<string> {
    const p = await this.store.getPlayer(u);
    if (p) {
      await this.send(u, { text: "⌨ Клавиатура обновлена.", kb: this.mainKeyboard() });
      return `${u}: главное меню`;
    }
    // приветствие само убирает старую нижнюю клавиатуру и показывает выбор класса
    await this.send(u, this.welcome(u));
    return `${u}: выбор класса`;
  }

  /** Событие VK Доната из Callback API. */
  onDonut(type: string, obj: any): Promise<void> {
    return this.donut.onEvent(type, obj);
  }

  /** Владелец бота: ELTAR_OWNER_ID → запись owner_id в eltar.kv → первый из админов. */
  private async ownerIdFn(): Promise<number> {
    return this.ownerId || Number(await this.store.kvGet("owner_id").catch(() => null)) || [...this.admins][0] || 0;
  }

  /** Утренняя сводка владельцу за последние сутки. */
  async dailyReport(): Promise<string> {
    const r = await this.store.dailyReport();
    const n = (k: string) => fmt(Number(r[k] ?? 0));
    const day = new Date(this.now()).toLocaleDateString("ru-RU", { timeZone: "Europe/Moscow", day: "2-digit", month: "2-digit" });
    const newbies: { name: string; num: number; level: number }[] = r.newbies ?? [];
    return [
      `☀ Сводка Эльтара за сутки (${day})`,
      "",
      "👥 Герои",
      `• новых за сутки: ${n("new_day")}`,
      ...newbies.map((x) => `   ▫ ${x.name} (ID ${x.num})`),
      `• всего: ${n("players")}`,
      `• играли за сутки: ${n("active_day")}`,
      `• играли за неделю: ${n("active_week")}`,
      `• новых приглашений: ${n("refs_day")}`,
      ...(r.top ? [`• сильнейший: ${r.top.name} (ID ${r.top.num}), ${r.top.level} ур.`] : []),
      "",
      "💳 Деньги",
      `• активных донов: ${n("donors")}`,
      `• платежей за сутки: ${n("pays_day")} на ${n("rub_day")} ₽`,
      ...(Number(r.cancel_day) ? [`• отмен подписки: ${n("cancel_day")}`] : []),
      `• фонд: ${n("treasury")} 🪙`,
      "",
      `⚠ Ошибок за сутки: ${n("errors_day")}${Number(r.errors_day) ? " (подробно: «adm-errors»)" : ""}`,
    ].join("\n");
  }

  /** Исключить не прошедших капчу (расписание каждую минуту). */
  captchaSweep(): Promise<number> {
    return this.chat.captchaSweep();
  }

  /** Напоминания бесед и лички (расписание каждую минуту). */
  remindSweep(): Promise<number> {
    return this.chat.tools.remindSweep();
  }

  /** Один пакет автобоя; cron вызывает метод раз в минуту. */
  async autoBattleSweep(): Promise<string> {
    const runs = await this.store.autoBattleClaim(20);
    let processed = 0, finished = 0, errors = 0;
    for (const run of runs) {
      const id = Number(run.player_id);
      const endsAt = new Date(run.ends_at).getTime();
      const fightLimit = Math.max(1, Math.min(10, Number(run.fight_limit ?? 10)));
      const completedFights = Number(run.stats?.fights ?? 0);
      const limitMode = run.limit_mode === "time" ? "time" : "count";
      if ((limitMode === "time" && endsAt <= this.now()) || (limitMode === "count" && completedFights >= fightLimit)) {
        const reason = limitMode === "count"
          ? `Достигнут лимит в ${fightLimit} боёв.`
          : "Истекло выбранное время автобоя.";
        const done = await this.store.autoBattleFinish(id, "completed", reason);
        if (done) await this.send(id, { text: this.autoBattleReport(done) }).catch((e) => console.error("autobattle report", id, e));
        finished++;
        continue;
      }

      let reservation: { day: string; reserved: number; remaining: number } | null = null;
      let fightsCommitted = false;
      try {
        const requested = limitMode === "count" ? Math.min(10, fightLimit - completedFights) : 10;
        const quota = await this.store.autoBattleDailyTake(id, requested);
        reservation = { day: quota.day, reserved: Number(quota.reserved ?? 0), remaining: Number(quota.remaining ?? 0) };
        if (reservation.reserved <= 0) {
          const done = await this.store.autoBattleFinish(id, "completed", "Достигнут дневной лимит автобоя: 10 сражений.");
          if (done) await this.send(id, { text: this.autoBattleReport(done) }).catch((e) => console.error("autobattle report", id, e));
          finished++;
          continue;
        }

        const { r } = await this.mutate(id, (p) => {
          // Автобой не выдаёт экипировку, питомцев, кристаллы и событийные награды.
          const inventoryBefore = structuredClone(p.data.inv);
          const petsBefore = p.data.pets === undefined ? undefined : structuredClone(p.data.pets);
          const activePetBefore = p.data.pet;
          const gemsBefore = p.gems;
          const legendBefore = p.data.c?.legend;
          const levelBefore = p.level;

          const result = autoBattle(
            p,
            {
              mode: "farm",
              locId: Number(run.loc_id),
              potionThresholdPct: p.data.ab?.potionThresholdPct ?? 40,
              maxTurns: 100,
              maxBattles: reservation!.reserved,
            },
            this.rng,
            guildBonus(p.guild_level),
          );

          // Оставляем две трети обычных ресурсов за победы.
          const goldAllowed = Math.floor(result.goldEarned * 2 / 3);
          p.gold -= result.goldEarned - goldAllowed;
          result.goldEarned = goldAllowed;

          const xpAllowed = Math.floor(result.xpEarned * 2 / 3);
          let xpToRemove = result.xpEarned - xpAllowed;
          const levelAfterBattle = p.level;
          const hpAfterBattle = p.data.hp;
          while (xpToRemove > 0) {
            if (p.xp >= xpToRemove) {
              p.xp -= xpToRemove;
              xpToRemove = 0;
            } else {
              xpToRemove -= p.xp;
              if (p.level > levelBefore) {
                p.level--;
                p.xp = xpToNext(p.level);
              } else {
                p.xp = 0;
                xpToRemove = 0;
              }
            }
          }
          if (p.level < levelAfterBattle) p.data.hp = Math.min(hpAfterBattle, stats(p).maxHp);
          result.xpEarned = xpAllowed;

          const stonesAllowed = Math.floor(result.stonesEarned * 2 / 3);
          p.data.mats.stone = Math.max(0, (p.data.mats.stone ?? 0) - (result.stonesEarned - stonesAllowed));
          result.stonesEarned = stonesAllowed;

          // Сохраняем боевую статистику, но убираем запрещённые виды добычи.
          p.data.inv = inventoryBefore;
          p.gems = gemsBefore;
          if (petsBefore === undefined) delete p.data.pets;
          else p.data.pets = petsBefore;
          if (activePetBefore === undefined) delete p.data.pet;
          else p.data.pet = activePetBefore;
          if (legendBefore === undefined && p.data.c) delete p.data.c.legend;
          else if (p.data.c) p.data.c.legend = legendBefore;

          result.items = {};
          result.gemsEarned = 0;
          return result;
        });

        fightsCommitted = true;
        const unused = Math.max(0, reservation.reserved - r.fights);
        if (unused > 0) await this.store.autoBattleDailyRelease(id, reservation.day, unused);
        const prev = run.stats ?? {};
        const runStats = {
          fights: Number(prev.fights ?? 0) + r.fights,
          wins: Number(prev.wins ?? 0) + r.wins,
          losses: Number(prev.losses ?? 0) + r.losses,
          turns: Number(prev.turns ?? 0) + r.turns,
          potionsUsed: Number(prev.potionsUsed ?? 0) + r.potionsUsed,
          gold: Number(prev.gold ?? 0) + r.goldEarned,
          goldLost: Number(prev.goldLost ?? 0) + r.goldLost,
          xp: Number(prev.xp ?? 0) + r.xpEarned,
          gems: 0,
          stones: Number(prev.stones ?? 0) + r.stonesEarned,
          toys: 0,
          items: {},
        };
        await this.store.autoBattleSave(id, runStats, new Date(Math.min(this.now() + 60_000, endsAt)).toISOString());
        processed++;

        const countLimitReached = limitMode === "count" && runStats.fights >= fightLimit;
        const dailyLimitReached = reservation.remaining + unused === 0;
        const timeLimitReached = limitMode === "time" && endsAt <= this.now();
        if (countLimitReached || dailyLimitReached || timeLimitReached) {
          const reason = countLimitReached
            ? `Достигнут лимит в ${fightLimit} боёв.`
            : dailyLimitReached
              ? "Достигнут дневной лимит автобоя: 10 сражений."
              : "Истекло выбранное время автобоя.";
          const done = await this.store.autoBattleFinish(id, "completed", reason);
          if (done) await this.send(id, { text: this.autoBattleReport(done) }).catch((e) => console.error("autobattle report", id, e));
          finished++;
        }
      } catch (e) {
        errors++;
        await this.store.logError("autobattle", `player ${id}: ${String((e as Error)?.stack ?? e)}`).catch(() => {});
        if (reservation && !fightsCommitted && reservation.reserved > 0) {
          await this.store.autoBattleDailyRelease(id, reservation.day, reservation.reserved).catch(() => {});
        }
        await this.store.autoBattleSave(id, run.stats ?? {}, new Date(Math.min(this.now() + 60_000, endsAt)).toISOString()).catch(() => {});
      }
    }
    return `автобой: обработано ${processed}, завершено ${finished}, ошибок ${errors}`;
  }

  private autoBattleReport(run: any): string {
    const s = run.stats ?? {};
    const reason = run.reason ?? "Завершено";
    const started = new Date(run.started_at).getTime();
    const ended = new Date(run.finished_at ?? this.now()).getTime();
    const minutes = Math.max(0, Math.round((ended - started) / 60_000));
    return [
      "📜 Итоги автобоя",
      `⏱ Длительность: ${Math.floor(minutes / 60)} ч ${minutes % 60} мин`,
      ...(run.limit_mode === "time"
        ? [`⏱ Лимит времени: ${Math.max(1, Math.round((new Date(run.ends_at).getTime() - started) / 60_000))} мин.`]
        : [`⚔ Лимит боёв: ${fmt(Number(run.fight_limit ?? 10))}`]),
      `⚔ Всего боёв: ${fmt(Number(s.fights ?? 0))}`,
      `🏆 Побед: ${fmt(Number(s.wins ?? 0))}`,
      `☠ Поражений: ${fmt(Number(s.losses ?? 0))}`,
      `🧪 Зелий использовано: ${fmt(Number(s.potionsUsed ?? 0))}`,
      `⏱ Ходов: ${fmt(Number(s.turns ?? 0))}`,
      "",
      "🎒 Получено:",
      `• ${fmt(Number(s.gold ?? 0))} 🪙 золота`,
      `• ${fmt(Number(s.xp ?? 0))} ✨ опыта`,
      `• ${fmt(Number(s.stones ?? 0))} 🔮 камней перемен`,
      ...(Number(s.goldLost ?? 0) ? [`• Потеряно при поражениях: ${fmt(Number(s.goldLost))} 🪙`] : []),
      "",
      `⏹ ${reason}`,
    ].join("\n");
  }

  /** Расписание (cron): мировой босс, сезон, напоминания. */
  tick(): Promise<string> {
    return runTick({
      store: this.store, vk: this.vk, rng: this.rng, now: this.now,
      admins: [...this.admins], captcha: () => this.chat.captchaSweep(),
      donut: () => this.donut.reconcile(),
      report: async () => {
        const owner = await this.ownerIdFn();
        if (!owner) return "сводка: владелец не задан";
        await sendTo(this.vk, this.store, [owner], await this.dailyReport());
        return "сводка: отправлена владельцу";
      },
    });
  }

  /** Защита от накрутки кнопками: true - слишком часто. Окно 5 секунд, реальное время. */
  private tooFast(u: number): boolean {
    if (!this.rateLimit) return false;
    const t = Date.now();
    const list = (this.hits.get(u) ?? []).filter((x) => t - x < 5000);
    list.push(t);
    this.hits.set(u, list);
    if (this.hits.size > 5000) this.hits.clear();
    return list.length > this.rateLimit;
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
    if (!inChat && this.tooFast(m.from_id)) return;
    if (!inChat && raw) {
      const setupInput = await this.autoBattleNumberInput(m.from_id, raw).catch((e) => ({ text: this.errorText(e) }));
      if (setupInput) { if (setupInput.text) await this.send(m.peer_id, setupInput); return; }
    }
    if (m.ref && !inChat) await this.refFromLink(m.from_id, m.ref).catch((e) => console.error("ref", e));
    if (inChat) {
      try {
        if (await this.chat.guard(m, raw)) return; // мут, бан, антиссылки
      } catch (e) {
        console.error("guard", e);
      }
    }
    if (inChat && !m.payload && raw) {
      // пульт настроек ждёт текст (приветствие, правила, запретное слово…)
      const v = await this.chat.panel.input(m, raw).catch((e) => ({ text: this.errorText(e) }));
      if (v) {
        if (v.text) await this.send(m.peer_id, v);
        return;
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
    // обращение по имени: «Эль, стата», «эль мут 30м», «Летописец, правила»
    const named = BOT_NAME_RE.test(text);
    if (named) text = text.replace(BOT_NAME_RE, "");
    const addressed = text !== raw || /^[\/!]/.test(text);
    text = text.replace(/^[\/!]\s*/, "").trim();
    if (named && !text) text = "меню"; // просто «Эль» - меню

    let view: View;
    try {
      if (payload?.command === "start") {
        view = await this.route(m.from_id, m.peer_id, { a: "start" });
      } else if (inChat && addressed && /^(меню|помощь)$/i.test(text)) {
        view = { ...(await this.chatMenu(m.peer_id, "act")), fresh: true }; // меню беседы - и тем, у кого нет героя
      } else if (payload && typeof payload.a === "string") {
        view = await this.route(m.from_id, m.peer_id, payload);
      } else {
        if (inChat) {
          // алиасы беседы и отключённые команды
          const pr = await this.chat.extra.prepare(m.peer_id, text);
          if (pr.off) return;
          text = pr.text;
        }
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
    if (this.tooFast(ev.user_id)) {
      snack = "Не так быстро 🙂";
    } else if (payload.o !== undefined && Number(payload.o) !== ev.user_id) {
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

    // режим письма (кнопка «Ответить»/«Написать»): следующее сообщение в личке уходит игроку
    if (peer < CHAT_PEER && text) {
      const me = await this.store.getPlayer(u);
      const to = me && !me.banned ? this.social.replyTarget(me) : null;
      if (to) {
        if (/^(отмена|отменить|стоп)$/i.test(text.trim())) return this.social.cancelReply(u);
        return this.social.write(u, to, text);
      }
    }

    // кнопки главного меню (их подписи) и синонимы
    const map: Record<string, string> = {
      "начать": "start", "старт": "start", "start": "start", "меню": "start", "привет": "start",
      "герой": "hero", "профиль": "hero", "проф": "hero",
      "поход": "map", "бой": "map", "охота": "map", "карта": "map",
      "испытание": "tri", "испытания": "tri", "башня": "tri",
      "сумка": "bag", "инвентарь": "bag", "инв": "bag",
      "снаряжение": "cat:gear", "состязания": "cat:pvp", "еще": "cat:more", "ещё": "cat:more", "☰": "cat:more", "⚙": "cat:more",
      "развитие": "cat:dev",
      "зелье": "drink", "выпить": "drink", "лечиться": "drink", "хил": "drink",
      "надеть": "eqB", "автоэкип": "eqB", "экип": "eqB",
      "лавка": "shop", "магазин": "shop",
      "кузница": "forge", "алхимик": "alch", "алхимия": "alch",
      "промыслы": "gather", "промысел": "gather", "работа": "gather",
      "дар": "daily", "бонус": "daily",
      "таверна": "tavern",
      "топ": "top", "рейтинг": "top",
      "помощь": "help", "команды": "help", "help": "help",
    };
    const clean = word?.replace(/^[^\p{L}\p{N}]+/u, "") ?? "";
    for (const [k, v] of Object.entries(FEATURE_WORDS)) if (!(k in map)) map[k] = v;
    for (const [k, v] of Object.entries(EXTRA_WORDS)) if (!(k in map)) map[k] = v;

    // Чужой профиль: ответом/пересылкой, «профиль 12» (игровой ID), «профиль @ник».
    const hasRef = !!(m.reply_message?.from_id || m.fwd_messages?.length);
    if (PROFILE_WORDS.has(clean) && (hasRef || (restRaw && rest.length <= 3))) {
      const target = await this.resolveTarget(m, restRaw);
      if (target && target !== u) return this.publicProfile(target, peer >= CHAT_PEER ? u : undefined, peer >= CHAT_PEER ? null : await this.store.getPlayer(u));
      if (!target && restRaw) {
        throw new GameError("Игрок не найден. Профиль: «профиль 12» (игровой ID), «профиль @ник» или ответом на сообщение.");
      }
    }

    // В беседе без «/» откликаемся только на точные игровые команды, чтобы не мешать разговору.
    const inChat = peer >= CHAT_PEER;
    if (inChat && !addressed) {
      // без обращения откликаемся только на то, что работает в беседе; остальная игра - по «/»
      const short = rest.length === 0 && (CHAT_GAME.has(map[clean] ?? "") || PARTY_WORDS.has(clean));
      const withArgs = ["кости", "дуэль", "гильдия", "ник", "титул", "турнир", "подарить", "перевести", "фонд"].includes(clean) && rest.length > 0 && rest.length <= 4;
      if (!short && !withArgs) return { text: "" };
    }

    // Перевод золота: «перевести 12 500», в беседе ответом: «перевести 500». Сначала - подтверждение кнопкой.
    if (clean === "перевести" || clean === "перевод") {
      const args = restRaw.trim().split(/\s+/).filter(Boolean);
      const amountArg = hasRef ? args[0] : args[1];
      const target = await this.resolveTarget(m, hasRef ? "" : args[0] ?? "");
      if (!target) throw new GameError("Кому перевести? «перевести 12 500» - 500 🪙 игроку с ID 12 (в беседе можно ответом: «перевести 500»).");
      if (!amountArg || !/^\d{1,9}$/.test(amountArg)) throw new GameError("Сколько перевести? Пример: «перевести 12 500».");
      return this.treasury.prompt(u, target, Number(amountArg), peer >= CHAT_PEER ? u : undefined);
    }

    // Фонд владельца (комиссия переводов): «фонд», «фонд вывести 1000|все», «фонд выдать 12 500».
    if (clean === "фонд" && (await this.treasury.isOwner(u))) {
      const args = restRaw.trim().split(/\s+/).filter(Boolean);
      const sub = (args[0] ?? "").toLowerCase();
      if (!sub) return this.treasury.view(u);
      if (sub === "вывести") {
        const a = (args[1] ?? "все").toLowerCase().replace(/ё/g, "е");
        if (a !== "все" && !/^\d{1,12}$/.test(a)) throw new GameError("Сколько вывести? «фонд вывести 1000» или «фонд вывести все».");
        return this.treasury.withdraw(u, a === "все" ? 0 : Number(a));
      }
      if (sub === "выдать") {
        const amountArg = hasRef ? args[1] : args[2];
        const target = await this.resolveTarget(m, hasRef ? "" : args[1] ?? "");
        if (!target) throw new GameError("Кому выдать? «фонд выдать 12 500».");
        if (!amountArg || !/^\d{1,12}$/.test(amountArg)) throw new GameError("Сколько выдать? «фонд выдать 12 500».");
        return this.treasury.give(u, target, Number(amountArg));
      }
      throw new GameError("Фонд: «фонд», «фонд вывести 1000», «фонд выдать 12 500».");
    }

    // Подарок другу: «подарить 12» - подарок дня, «подарить 12 50» - кристаллы; в беседе можно ответом: «подарить 50».
    // Письма и друзья: «лс 12 текст», «дружить 12», «друзья», «удалить друга 12», «блок 12», «разблок 12»
    const SOCIAL_WORDS = ["лс", "написать", "письмо", "дружить", "друзья", "друг", "блок", "разблок", "удалить"];
    if (SOCIAL_WORDS.includes(clean) && (clean !== "удалить" || rest[0] === "друга")) {
      if (peer >= CHAT_PEER) {
        if (!addressed) return { text: "" };
        return { text: "✉ Письма и друзья - в личке с ботом: там всё видно только вам." };
      }
      if (clean === "друзья" || (clean === "друг" && !rest.length)) return this.social.list(u);
      const argRaw = clean === "удалить" ? rest.slice(1).join(" ") : (rest[0] ?? "");
      const target = await this.resolveTarget(m, hasRef ? "" : argRaw);
      const examples: Record<string, string> = {
        "лс": "«лс 12 Привет!» - письмо игроку с ID 12",
        "написать": "«написать 12 Привет!» - письмо игроку с ID 12",
        "письмо": "«письмо 12 Привет!» - письмо игроку с ID 12",
        "дружить": "«дружить 12» - заявка в друзья игроку с ID 12",
        "друг": "«дружить 12» - заявка в друзья игроку с ID 12",
        "блок": "«блок 12» - не получать письма и заявки от игрока с ID 12",
        "разблок": "«разблок 12» - снова получать письма от игрока с ID 12",
        "удалить": "«удалить друга 12»",
      };
      if (!target) throw new GameError(`Игрок не найден. Пример: ${examples[clean]}. ID - в профиле игрока.`);
      if (clean === "дружить" || clean === "друг") return this.social.request(u, target);
      if (clean === "блок" || clean === "разблок") return this.social.block(u, target, clean === "блок");
      if (clean === "удалить") return this.social.remove(u, target);
      // текст письма с сохранением переносов строк: всё после «лс 12»
      const body = hasRef ? text.replace(/^\S+\s*/, "") : text.replace(/^\S+\s+\S+\s*/, "");
      return this.social.write(u, target, body);
    }

    if (clean === "подарить") {
      const args = restRaw.trim().split(/\s+/).filter(Boolean);
      const amountArg = hasRef ? args[0] : args[1];
      const target = await this.resolveTarget(m, hasRef ? "" : args[0] ?? "");
      if (!target) throw new GameError("Кому подарить? «подарить 12» - ваш подарок дня игроку с ID 12, «подарить 12 50» - 50 💎.");
      if (amountArg !== undefined && !/^\d{1,6}$/.test(amountArg)) throw new GameError("Сколько кристаллов? Пример: «подарить 12 50».");
      if (amountArg === undefined) return this.donut.giftFriend(u, target);
      return this.gemGiftPrompt(u, target, Number(amountArg), peer >= CHAT_PEER ? u : undefined);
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
    if (clean === "уведомления" || clean === "напоминания") return this.setNotify(u, rest[0] ?? "", inChat ? u : undefined);
    if (clean === "титул" && /^\d+$/.test(rest[0] ?? "")) return this.features.titleByNumber(u, Number(rest[0]), inChat ? u : undefined);
    if (lower.startsWith("меня пригласил")) return this.refByCommand(u, text.split(/\s+/).slice(2).join(" "));
    if (PARTY_WORDS.has(clean)) {
      if (!inChat) throw new GameError("Подземелья и турниры проходят в беседах: добавьте меня в беседу с друзьями и напишите «/подземелье» или «/турнир 100».");
      return this.party.open(u, peer, clean === "турнир" ? "tour" : "dungeon", rest[0]);
    }

    const action = map[clean];
    if (action?.startsWith("cat:")) return go("cat", { c: action.slice(4) });
    if (action) return go(action);
    if (m.peer_id >= CHAT_PEER) return { text: "" }; // в беседе молчим на незнакомое
    // ждём ник после создания героя: незнакомый текст в личке - это ник
    const me = await this.store.getPlayer(u);
    if (me?.data.askName && this.now() - me.data.askName < 3_600_000) return this.initialName(u, text);
    return { text: `Летописец не понял вас. Напишите «помощь» - покажу все команды.`, kb: this.mainKeyboard() };
  }

  // ================= маршрутизация действий =================

  async route(u: number, peer: number, p: Payload): Promise<View> {
    const a = String(p.a);
    const inChat = peer >= CHAT_PEER;
    const o = inChat ? u : undefined; // в беседе кнопки привязаны к владельцу

    if (inChat && (a === "cls" || a === "clsV" || a === "about")) {
      return this.toDm("🎮 Героя создают в сообщениях сообщества: там вся игра. А в беседе потом можно звать друзей на дуэли, подземелья и турниры.");
    }
    if (inChat && a === "help") return this.chatMenu(peer, String(p.t ?? "act"));
    if (a === "cm") return this.chatMenu(peer, String(p.t ?? "act"));
    if (a === "cmA") return this.chatMenuAction(u, peer, String(p.t ?? "act"), String(p.k ?? ""));
    if (a === "ck" && inChat) {
      // кнопки внизу экрана беседы: всегда новым сообщением
      const k = String(p.k ?? "");
      const pv = await this.chat.panel.press({ from_id: u, peer_id: peer } as IncomingMessage, k);
      if (pv) return { ...pv, fresh: true };
      if (k === "menu") return { ...(await this.chatMenu(peer, "act")), fresh: true };
      const cmd = ChatModule.MENU_CMD[k];
      const r = cmd ? await this.chat.command({ from_id: u, peer_id: peer, text: cmd.text } as IncomingMessage, cmd.text) : await this.chatMenuAction(u, peer, "act", k);
      if (!r) return { text: "" };
      if (r.snack && !r.text) return { text: r.snack };
      return { ...r, fresh: true };
    }
    if (a === "cls") return this.createHero(u, String(p.c), inChat);
    if (a === "clsV") return this.classCard(String(p.c), o);
    if (a === "about") {
      // у кого герой уже есть - назад в «Ещё», у новичка - к выбору класса
      const back = p.c === undefined && (await this.store.getPlayer(u))
        ? btn.cb("⬅ Назад", this.pl({ a: "cat", c: "more" }, o))
        : btn.cb("⬅ К выбору класса", this.pl({ a: "clsV", c: String(p.c ?? "warrior") }, o), "primary");
      return { text: this.aboutText(), fresh: false, kb: inline([[back]]) };
    }
    if (a === "help") return this.help(o, String(p.t ?? "game"), await this.isAdminUser(u), await this.treasury.isOwner(u));
    if (a === "duelA" || a === "duelD") return this.duelAnswer(u, Number(p.d), a === "duelA");
    if (a === "mA" || a === "mD") return this.chat.answerProposal(u, Number(p.p), a === "mA");
    if (a === "top") return this.top(String(p.t ?? "level"), o, peer);
    if (a === "cap") return this.chat.captchaPass(u, peer);
    if (a === "cs") return this.chat.settingsToggle(u, peer, String(p.k));
    if (a === "pv") return this.chat.tools.vote(u, peer, Number(p.i), Number(p.v));
    if (a === "pc") return this.chat.tools.closePoll(u, peer, Number(p.i));
    if (a === "mk") return this.chat.tools.massKickRun(u, peer, String(p.k), Number(p.d ?? 0));
    if (a === "mkN") return { text: "Массовый кик отменён." };
    if (a === "tA") return this.chat.extra.tttAction(u, peer, "accept", Number(p.i));
    if (a === "tM") return this.chat.extra.tttAction(u, peer, "move", Number(p.i), Number(p.c));
    if (a === "tQ") return this.chat.extra.tttAction(u, peer, "quit", Number(p.i));
    if (a === "pj") return this.party.join(u, Number(p.i));
    if (a === "pq") return this.party.leave(u, Number(p.i));
    if (a === "ps") return this.party.start(u, Number(p.i));
    if (a === "pio") return this.extra.pioneers(o);
    if (a === "pass") return this.donut.view(u, o);
    if (a === "pgf") return this.donut.gift(u, o);
    if (a === "gsY") return this.treasury.confirm(u, Number(p.t), Number(p.n), String(p.k ?? ""));
    if (a === "gsN") return { text: "Перевод отменён." };
    if (a === "nmK") {
      const cur = await this.store.getPlayer(u);
      if (!cur) return this.welcome(u, o);
      if (!cur.data.askName) return { text: "", snack: `Имя уже записано: ${cur.name}` };
      const { p: me } = await this.mutate(u, (p) => {
        delete p.data.askName;
      });
      // приветствие героя с главным меню - новым сообщением, а вопрос о нике закрываем
      await this.send(u, { text: `${this.startText(me.name, me.cls)}\n\nСменить ник потом: «ник Новое имя».`, kb: this.mainKeyboard() });
      return { text: `✅ Имя героя: ${me.name}.`, kb: NO_KB, fresh: false };
    }
    if (a === "ggY") {
      // одноразовая метка: двойное нажатие или старая кнопка не подарят второй раз
      const key = String(p.k ?? "");
      const born = parseInt(key.split(".")[0] ?? "", 36) * 1000;
      if (!key.includes(".") || !(born > 0) || this.now() - born > 86_400_000) throw new GameError("Кнопка устарела. Напишите подарок заново.");
      if (!(await this.store.claimEvent(`gg:${u}:${key}`))) throw new GameError("Этот подарок уже отправлен.");
      return this.donut.giftFriend(u, Number(p.t), Number(p.n));
    }
    if (a === "bcY" || a === "bcN") {
      if (!(await this.isAdminUser(u))) throw new GameError("Только для админов.");
      const pend = JSON.parse((await this.store.kvGet("bc_pending")) || "null") as { by: number; k: string; text: string } | null;
      if (!pend || pend.k !== String(p.k ?? pend.k) || (a === "bcY" && pend.k !== String(p.k))) {
        return { text: "Эта рассылка уже отправлена или отменена.", kb: NO_KB };
      }
      await this.store.kvSet("bc_pending", "");
      if (a === "bcN") return { text: "Рассылка отменена.", kb: NO_KB, snack: "Отменено" };
      const ids = await this.store.broadcastIds();
      const sent = await sendTo(this.vk, this.store, ids, pend.text);
      return { text: `📣 Рассылка отправлена: ${sent} из ${ids.length}.${sent < ids.length ? "\nОстальные закрыли сообщения сообществу." : ""}`, kb: NO_KB, snack: "Разослано" };
    }
    if (a === "ggN") return { text: "Подарок отменён.", kb: NO_KB, snack: "Отменено" };
    if (a === "trW") return this.treasury.withdraw(u, 0);
    if (a === "fund") return this.treasury.view(u);

    let player = await this.store.getPlayer(u);
    if (!player && inChat) return this.toDm("🎮 У вас ещё нет героя. Создайте его в сообщениях сообщества - это минута.");
    if (!player) return this.welcome(u, o);
    // кристаллы пропуска за прошедшие дни - начислить до показа экрана
    if (!player.banned && passDue(player, this.now()) > 0) player = (await this.mutate(u, () => {})).p;
    if (player.banned) throw new GameError("Ваш герой заблокирован.");

    if (!inChat) {
      if (a === "fr") return this.social.list(u);
      if (a === "frQ") return this.social.request(u, Number(p.t));
      if (a === "frA") return this.social.accept(u, Number(p.t));
      if (a === "frD") return this.social.decline(u, Number(p.t));
      if (a === "pmR") return this.social.startReply(u, Number(p.t));
      if (a === "pmC") return this.social.cancelReply(u);
      if (a === "pmB") return this.social.block(u, Number(p.t), true);
      if (a === "pmP") return { ...(await this.publicProfile(Number(p.t), undefined, player)), fresh: true };
      if (a === "dlF") return this.duelFriends(player);
      if (a === "dlS") return { ...(await this.duelPick(player, Number(p.t))), fresh: true };
      if (a === "dlI") return this.duelInvite(u, Number(p.t), Number(p.s ?? 0));
      if (a === "dlC") return this.duelCancel(u, Number(p.d));
    }

    // траты кристаллов - только после подтверждения (кнопка «Да» приходит с ok: 1)
    if (!p.ok) {
      const ask = this.gemConfirm(player, a, p, o);
      if (ask) return ask;
    }

    if (inChat) {
      if (a === "start") return this.chatMenu(peer, "act");
      if (a === "hero") return this.chatHero(player);
      if (!CHAT_GAME.has(a)) return { ...(await this.toDm()), snack: "Вся игра - в личке сообщества" };
    }

    switch (a) {
      case "start": {
        const h = await this.hero(player, o);
        return inChat ? { ...h, fresh: true } : { text: h.text, kb: this.mainKeyboard(), fresh: true };
      }
      case "hero": return this.hero(player, o);
      case "map": return this.mapView(player, o, p.pg === undefined ? undefined : Number(p.pg));
      case "tri": return this.trialView(player, o);
      case "trS": return this.trialGo(u, o);
      case "lock": return { text: "", snack: `Откроется с ${locationById(Number(p.l)).minLevel} уровня.` };
      case "go": return this.fight(u, Number(p.l), o, Number(p.b ?? 0) === 1);
      case "act": return this.act(u, String(p.x) as BattleAction, o);
      case "ab": return player.data.battle
        ? this.autoBattleSetupStart(u, Number(player.data.battle.loc), o)
        : this.autoBattleLocationView(player, o, p.pg === undefined ? undefined : Number(p.pg));
      case "af": case "abstart": return this.autoBattleSetupStart(u, Number(p.l), o);
      case "abloc": return this.autoBattleSetupStart(u, Number(p.l), o);
      case "abmode": return this.setAutoBattleMode(u, String(p.m) as "count" | "time", o);
      case "abcount": return this.setAutoBattleCount(u, Number(p.v), o);
      case "abcountstart": return this.startContinuousAutoBattle(u, Number(player.data.ab?.setup?.maxBattles), "count", o);
      case "abcustom": return this.requestAutoBattleCount(u, o);
      case "abedit": return this.editAutoBattleCount(u, o);
      case "abtime": return this.startContinuousAutoBattle(u, Number(p.t), "time", o);
      case "abcancel": return this.cancelAutoBattleSetup(u, o);
      case "abstop": return this.stopContinuousAutoBattle(u);
      case "abset": return this.autoBattleSettings(player, o);
      case "abback": return player.data.ab?.setup
        ? this.backAutoBattleMode(u, o)
        : player.data.battle ? this.battleView(player, player.data.battle, [], o) : this.autoBattleLocationView(player, o);
      case "abp": return this.setAutoBattleThreshold(u, Number(p.v), o);
      case "bag": return this.bag(player, Number(p.pg ?? 0), o);
      case "it": return this.itemView(player, Number(p.i), o);
      case "rr": return this.doReroll(u, Number(p.i), "stone", o);
      case "rrG": return this.doReroll(u, Number(p.i), "gems", o);
      case "rrV": return this.rerollView(player, o);
      case "eq": return this.doEquip(u, Number(p.i), o);
      case "eqB": return this.doAutoEquip(u, o);
      case "drink": return this.doDrink(u, p.k === "big" || p.k === "small" ? p.k : undefined, String(p.r ?? "hero"), o);
      case "sell": return this.doSell(u, Number(p.i), o);
      case "junk": return this.doJunk(u, o);
      case "shop": return this.shop(player, o);
      case "bp": return this.doBuyPotion(u, p.k === "b" ? "big" : "small", Number(p.q) === 5 ? 5 : 1, o);
      case "bg": return this.doBuyGear(u, String(p.s) as Slot, o);
      case "bgV": return this.gearShop(player, o);
      case "stk": return this.stockView(player, o);
      case "bs": return this.doBuyStock(u, Number(p.i), o);
      case "bc": return this.doBuyCons(u, String(p.k) as ConsKind, o);
      case "forge": return this.forgeView(player, o);
      case "fg": return this.doForge(u, String(p.s) as Slot, o);
      case "cgV": return this.craftView(player, o);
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
      case "q": return this.features.quests(u, o);
      case "qc": return this.features.questClaim(u, Number(p.i), o);
      case "ach": return this.features.achievements(player, o, Number(p.pg ?? 0));
      case "ttl": return this.features.titles(player, o);
      case "ts": return this.features.setTitle(u, String(p.c), o);
      case "tal": return this.features.talents(player, o);
      case "tp": return this.features.talentPick(u, String(p.t), o);
      case "tr": return this.features.talentReset(u, o);
      case "pets": return this.features.pets(player, o);
      case "pp": return this.features.petPick(u, String(p.t), o);
      case "story": return this.features.story(player, o, p.pg === undefined ? undefined : Number(p.pg));
      case "ch": return this.features.chapter(player, Number(p.i), o);
      case "arena": return this.features.arena(player, o);
      case "arF": return this.features.arenaFight(u, Number(p.t), o);
      case "wb": return this.features.boss(player, o);
      case "wbH": return this.features.bossHit(u, o);
      case "wbC": return this.features.bossClaim(u, o);
      case "wbL": return this.features.bossHistory(player, Number(p.pg ?? 0), o);
      case "wbD": return this.features.bossFight(player, Number(p.b), Number(p.pg ?? 0), o);
      case "mkt": return this.features.market(player, o, String(p.s ?? "-"), Number(p.pg ?? 0));
      case "lot": return this.features.lotView(player, Number(p.i), o);
      case "buy": return this.features.lotBuy(u, Number(p.i), o);
      case "sl": return this.features.sellMenu(player, Number(p.i), o);
      case "slp": return this.features.sellList(u, Number(p.i), Number(p.m), o);
      case "my": return this.features.myLots(player, o);
      case "cnl": return this.features.lotCancel(u, Number(p.i), o);
      case "cg": return this.doCraftGear(u, String(p.s) as Slot, o);
      case "inv": return this.features.invite(player, o);
      case "cat": return this.menuCat(player, String(p.c ?? "more"), u, o);
      case "how": return this.howTo(player, String(p.k ?? "pm"), o);
      case "ntf": {
        const v = await this.setNotify(u, Number(p.v) ? "вкл" : "выкл");
        return this.menuCat((await this.store.getPlayer(u))!, "more", u, o, v.text);
      }
      case "more": return this.extra.more(player, o, await this.treasury.isOwner(u));
      case "ev": return this.extra.event(player, o);
      case "evB": return this.extra.eventBuy(u, String(p.i), o);
      case "aw": return this.extra.awaken(player, o);
      case "awP": return this.extra.awakenPick(u, String(p.t), o);
      case "bst": return this.extra.bestiary(player, Number(p.l ?? 0), o);
      case "card": return this.extra.card(player, peer, o);
      case "gb": return this.extra.guildBoss(player, o);
      case "gbH": return this.extra.guildBossHit(u, o);
      case "gw": return this.extra.guildWar(player, o);
      default: return { text: "", snack: "Кнопка устарела." };
    }
  }

  // ================= игрок =================

  private pl(p: Payload, o?: number): Payload {
    return o ? { ...p, o } : p;
  }

  /**
   * Изменить героя: перечитать → действие → сезонные очки и достижения → сохранить с проверкой version.
   * ach - открытые этим действием достижения (кристаллы уже начислены).
   */
  private async mutate<R>(id: number, fn: (p: Player) => R): Promise<{ p: Player; r: R; ach: AchDef[] }> {
    for (let i = 0; i < 4; i++) {
      const p = await this.store.getPlayer(id);
      if (!p) throw new GameError("Сначала создайте героя - напишите «начать».");
      if (p.banned) throw new GameError("Ваш герой заблокирован.");
      const now = this.now();
      tick(p, now);
      passTick(p, now);
      const before = snapshot(p);
      const r = fn(p);
      const post = afterAction(p, before, now);
      const saved = await this.store.savePlayer(p);
      if (saved) {
        if (post.refTrigger) await this.referralReward(id).catch((e) => console.error("ref", e));
        if (post.pts && saved.guild_id) await this.store.guildPoints(saved.guild_id, post.pts, weekId(now)).catch((e) => console.error("guildPoints", e));
        if (saved.level >= PIONEER.level && saved.data.pio === undefined) await this.pioneer(id).catch((e) => console.error("pioneer", e));
        return { p: { ...saved, guild_level: p.guild_level } as Player, r, ach: post.ach };
      }
    }
    throw new GameError("Слишком много действий сразу - нажмите ещё раз.");
  }

  // ================= приглашения, напоминания =================

  /** Метка из ссылки-приглашения: «r12» - игровой ID пригласившего. */
  private async refFromLink(u: number, ref: string): Promise<void> {
    const m = ref.match(/^r(\d{1,9})$/);
    if (!m) return;
    if (await this.store.getPlayer(u)) return; // приглашение - только для новичков
    const inviter = await this.store.playerByNum(Number(m[1]));
    if (inviter && inviter !== u) await this.store.refSet(u, inviter).catch(() => {});
  }

  private async refByCommand(u: number, arg: string): Promise<View> {
    const p = await this.store.getPlayer(u);
    if (p && p.level >= REFERRAL.level) throw new GameError(`Указать пригласившего можно только до ${REFERRAL.level} уровня.`);
    const inviter = await this.resolveTarget({ from_id: u, peer_id: u }, arg.trim());
    if (!inviter || inviter === u) throw new GameError("Не нашёл такого игрока. Напишите его игровой ID: «меня пригласил 12».");
    if (!(await this.store.getPlayer(inviter))) throw new GameError("У этого игрока нет героя.");
    const prev = await this.store.refGet(u);
    if (prev) throw new GameError("Пригласивший уже записан.");
    await this.store.refSet(u, inviter);
    return { text: `🤝 Записал! Когда вы дойдёте до ${REFERRAL.level} уровня, вы оба получите по ${REFERRAL.gems} 💎.` };
  }

  /** Конкурс «Первопроходец»: первые N героев на 10 уровне. */
  private async pioneer(u: number): Promise<void> {
    const rank = await this.store.pioneer(u, PIONEER.places);
    await this.mutate(u, (p) => {
      if (p.data.pio !== undefined) return;
      p.data.pio = rank ?? 0;
      if (rank) {
        p.gems += PIONEER.gems;
        p.data.xt = [...new Set([...(p.data.xt ?? []), "pio"])];
      }
    });
    if (rank) {
      await sendTo(this.vk, this.store, [u], `🏁 Вы ${rank}-й Первопроходец Эльтара! Титул «${EXTRA_TITLES.pio}» и +${PIONEER.gems} 💎 уже ваши.\nВыбрать титул: «титулы».`);
    }
  }

  /**
   * Друг дошёл до REFERRAL.level: ему и пригласившему по REFERRAL.gems (один раз, атомарно в базе),
   * пригласившим 2-го и 3-го уровня - REFERRAL.chain, пригласившему - проверка ступеней.
   */
  private async referralReward(u: number): Promise<void> {
    const inviter = await this.store.refReward(u, REFERRAL.gems);
    if (!inviter) return;
    const [a, b] = await Promise.all([this.store.getPlayer(inviter), this.store.getPlayer(u)]);
    const name = b ? `${b.name} (ID ${b.num ?? "?"})` : "Ваш друг";
    await sendTo(this.vk, this.store, [inviter], `🤝 ${name} дошёл до ${REFERRAL.level} уровня! Вам +${REFERRAL.gems} 💎.`);
    await sendTo(this.vk, this.store, [u], `🤝 Вы дошли до ${REFERRAL.level} уровня! Вам и ${a?.name ?? "пригласившему"} по +${REFERRAL.gems} 💎.`);
    const chain = await this.store.refChain(u);
    for (let i = 1; i < chain.length && i <= REFERRAL.chain.length; i++) {
      const gems = REFERRAL.chain[i - 1];
      if (!(await this.store.adminGive(chain[i], 0, gems).catch(() => null))) continue;
      await sendTo(this.vk, this.store, [chain[i]], `🤝 Ваш приглашённый ${i + 1}-го уровня ${name} дошёл до ${REFERRAL.level} уровня! Вам +${gems} 💎.`);
    }
    await this.refSteps(inviter).catch((e) => console.error("ref steps", e));
  }

  /** Ступени за число друзей 1-го уровня, дошедших до награды: каждая выдаётся один раз. */
  private async refSteps(inviter: number): Promise<string[]> {
    const { rewarded } = await this.store.refCount(inviter);
    const due = REFERRAL.steps.filter((st) => st.n <= rewarded);
    if (!due.length) return [];
    const { r: got } = await this.mutate(inviter, (p) => {
      const have = new Set(p.data.refM ?? []);
      const fresh = due.filter((st) => !have.has(st.n));
      for (const st of fresh) {
        p.gems += st.gems;
        if (st.title) p.data.xt = [...new Set([...(p.data.xt ?? []), st.title])];
        have.add(st.n);
      }
      if (fresh.length) p.data.refM = [...have].sort((x, y) => x - y);
      return fresh;
    });
    const lines = got.map((st) => `🏅 ${st.n} друзей дошли до ${REFERRAL.level} уровня: +${st.gems} 💎${st.title ? ` и титул «${EXTRA_TITLES[st.title]}»` : ""}!`);
    if (lines.length) await sendTo(this.vk, this.store, [inviter], [...lines, ...(got.some((st) => st.title) ? ["Выбрать титул: «титулы»."] : [])].join("\n"));
    return lines;
  }

  /** Доля сундука пропуска пригласившим трёх уровней (один раз на выплату). */
  private async refShare(u: number, grantId: number, chest: number): Promise<void> {
    if (!(await this.store.claimEvent(`rs:${grantId}`))) return;
    const chain = await this.store.refChain(u);
    if (!chain.length) return;
    const me = await this.store.getPlayer(u);
    const name = me ? `${me.name} (ID ${me.num ?? "?"})` : "Ваш приглашённый";
    for (let i = 0; i < chain.length && i < REFERRAL.passShare.length; i++) {
      const gems = Math.max(1, Math.round(chest * REFERRAL.passShare[i]));
      if (!(await this.store.adminGive(chain[i], 0, gems).catch(() => null))) continue;
      await sendTo(this.vk, this.store, [chain[i]], `💳 ${i === 0 ? "Ваш друг" : `Ваш приглашённый ${i + 1}-го уровня`} ${name} оформил пропуск Эльтара! Ваша доля: +${gems} 💎.`);
    }
  }

  /** Админ: записать приглашение (с проверкой цикла); если друг уже дорос до награды - выдать сразу. */
  private async adminReferral(invitee: number, inviter: number): Promise<string> {
    const [a, b] = await Promise.all([this.store.getPlayer(invitee), this.store.getPlayer(inviter)]);
    if (!a || !b) return "У одного из игроков нет героя.";
    const prev = await this.store.refGet(invitee);
    if (prev && prev.inviter !== inviter) return `У ${a.name} уже записан пригласивший (id${prev.inviter}).`;
    if (!prev) {
      try {
        await this.store.refSet(invitee, inviter);
      } catch (e) {
        if (e instanceof DbError && e.code === "CYCLE") return `Нельзя: ${b.name} сам в цепочке приглашённых ${a.name}.`;
        throw e;
      }
    }
    const lines = [`🤝 ${a.name} (ID ${a.num}) записан приглашённым ${b.name} (ID ${b.num}).`];
    if (a.level >= REFERRAL.level) {
      const before = (await this.store.refGet(invitee))?.rewarded;
      await this.referralReward(invitee);
      lines.push(before ? "Награда за этого друга уже была выдана раньше." : `Он уже ${a.level} уровня: награды выданы (по ${REFERRAL.gems} 💎 обоим и цепочке выше), сообщения отправлены.`);
    } else {
      lines.push(`Награда придёт, когда он дойдёт до ${REFERRAL.level} уровня.`);
    }
    return lines.join("\n");
  }

  private async setNotify(u: number, arg: string, _o?: number): Promise<View> {
    const on = /^(вкл|on|да|включить)$/i.test(arg);
    const off = /^(выкл|off|нет|выключить)$/i.test(arg);
    if (!on && !off) {
      const p = await this.store.getPlayer(u);
      return { text: `🔔 Напоминания ${p?.data.noN ? "выключены" : "включены"}: энергия, промысел, серия дара, мировой босс.
«уведомления вкл» / «уведомления выкл».` };
    }
    await this.mutate(u, (p) => {
      if (off) p.data.noN = true;
      else delete p.data.noN;
    });
    return {
      text: off ? "🔕 Напоминания выключены. Включить: «уведомления вкл»." : "🔔 Напоминания включены: пришлю, когда энергия восполнится, промысел закончится, серия дара будет под угрозой или появится мировой босс.",
    };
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
    const card = this.classCard("warrior", o);
    return {
      ...card,
      text: [pre, "", card.text].join("\n"),
      pre,
      // в личке убираем нижнюю клавиатуру: героя нет - кнопки меню и «Начать» не нужны
      clearKb: o === undefined,
      fresh: true,
    };
  }

  /** Карточка класса с подробными статами. Стрелки листают классы, сообщение правится на месте. */
  private classCard(id: string, o?: number): View {
    const list = Object.values(CLASSES);
    const i = Math.max(0, list.findIndex((c) => c.id === id));
    const c = list[i];
    const prev = list[(i + list.length - 1) % list.length], next = list[(i + 1) % list.length];
    // полоска 1..5 относительно остальных классов
    const rate = (v: number, all: number[]) => {
      const lo = Math.min(...all), hi = Math.max(...all);
      const n = hi === lo ? 3 : 1 + Math.round(((v - lo) / (hi - lo)) * 4);
      return "▰".repeat(n) + "▱".repeat(5 - n);
    };
    const col = (f: (x: typeof c) => number) => list.map(f);
    const cc = CLASS_COMBAT[c.id];
    const at = (lv: number) => ({
      hp: Math.round(c.base.hp + c.perLevel.hp * (lv - 1)),
      atk: Math.round(c.base.atk + c.perLevel.atk * (lv - 1)),
      def: Math.round(c.base.def + c.perLevel.def * (lv - 1)),
      mdef: Math.round((c.base.def + c.perLevel.def * (lv - 1)) * cc.mres),
    });
    const atkE = cc.dt === "m" ? "🪄" : "⚔";
    const kinds = cc.kinds.map((k) => KINDS[k].name.toLowerCase()).join(", ");
    const l20 = at(20);
    const num = (n: number) => String(n).replace(".", ",");
    const text = [
      `${c.emoji} ${c.name.toUpperCase()}`,
      `Класс ${i + 1} из ${list.length}`,
      c.about,
      `🎭 Роль: ${c.role}`,
      `🎚 Сложность: ${"★".repeat(c.diff)}${"☆".repeat(3 - c.diff)}`,
      "",
      "📊 На 1 уровне:",
      `❤ Здоровье ${c.base.hp}  ${rate(c.base.hp, col((x) => x.base.hp))}`,
      `${atkE} ${cc.dt === "m" ? "Маг." : "Физ."} атака ${c.base.atk}  ${rate(c.base.atk, col((x) => x.base.atk))}`,
      `🛡 Физ. защита ${c.base.def}  ${rate(c.base.def, col((x) => x.base.def))}`,
      `🧿 Маг. защита ${at(1).mdef}  ${rate(at(1).mdef, col((x) => x.base.def * CLASS_COMBAT[x.id].mres))}`,
      `🎯 Крит ${c.base.crit}%  ${rate(c.base.crit, col((x) => x.base.crit))}`,
      `💨 Уклонение ${c.dodge}%  ${rate(c.dodge, col((x) => x.dodge))}`,
      `⏩ Второй ход ${cc.haste}%  ${rate(cc.haste, col((x) => CLASS_COMBAT[x.id].haste))}`,
      "",
      "📈 Рост за уровень:",
      `❤ +${num(c.perLevel.hp)}   ${atkE} +${num(c.perLevel.atk)}   🛡 +${num(c.perLevel.def)}`,
      "",
      "🏆 На 20 уровне:",
      `❤ ${l20.hp}   ${atkE} ${l20.atk}   🛡 ${l20.def}   🧿 ${l20.mdef}`,
      "",
      `💥 Урон: ${cc.dt === "m" ? "магический (против маг. защиты)" : "физический (против физ. защиты)"}`,
      `🎽 Снаряжение класса (+${Math.round(GEAR.profBonus * 100)}% к его свойствам): ${kinds}`,
      "",
      `✨ Умение «${c.skill.name}»: ${c.skill.about}. Перезарядка ${c.skill.cooldown} хода.`,
      "",
      `👍 ${c.pros[0].toUpperCase()}${c.pros.slice(1)}.`,
      `👎 ${c.cons[0].toUpperCase()}${c.cons.slice(1)}.`,
    ].join("\n");
    return {
      text,
      photo: this.attachment(`cls_${c.id}`),
      kb: inline([
        [btn.cb(`◀ ${prev.emoji} ${prev.name}`, this.pl({ a: "clsV", c: prev.id }, o)), btn.cb(`${next.emoji} ${next.name} ▶`, this.pl({ a: "clsV", c: next.id }, o))],
        [btn.cb(`✅ Играть: ${c.name}`, this.pl({ a: "cls", c: c.id }, o), "positive")],
        [btn.cb("📜 Что это за игра?", this.pl({ a: "about", c: c.id }, o))],
      ]),
      fresh: false,
    };
  }

  private aboutText(): string {
    return [
      `📜 ${GAME_NAME} - ролевая игра прямо в сообщениях.`,
      "",
      "⚔ Походы по десяти землям: от Шепчущего леса до Изнанки мира, пошаговые бои и боссы.",
      "⚔🪄 Физический и магический урон, своя защита от каждого, уклонение и второй ход.",
      "🎒 Шесть мест под снаряжение, свои типы вещей у каждого класса, семь редкостей.",
      "⚒ Заточка до +10 за золото, перековка свойств камнями перемен.",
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
    if (!inChat) data.askName = this.now(); // в личке следующим сообщением спросим ник
    try {
      await this.store.createPlayer(u, name, cls as ClassId, BALANCE.startGold, data);
    } catch (e) {
      if (!(e instanceof DbError && e.code === "EXISTS")) throw e;
    }
    const c = CLASSES[cls as ClassId];
    const don = await this.donut.sync(u).catch((e) => {
      console.error("donut new hero", e);
      return null;
    });
    if (inChat) {
      return {
        text: [
          ...(don?.gems ? [`💳 Пропуск Эльтара: +${don.gems} 💎 из сундука уже у героя!`] : []),
          this.startText(name, cls as ClassId),
          "Сменить имя: «ник Новое имя».",
        ].join("\n"),
        kb: inline([[btn.cb("⚔ В поход", { a: "map", o: u }, "primary"), btn.cb("👤 Герой", { a: "hero", o: u })]]),
        fresh: true,
        snack: "Герой создан!",
      };
    }
    // в личке по порядку: карточка класса становится «путь выбран» (кнопки убраны),
    // следом вопрос о нике, а приветствие героя с главным меню - уже после ника
    await this.send(u, this.namePrompt(name));
    return {
      text: [
        `${c.emoji} Выбран путь: ${c.name}.`,
        ...(don?.gems ? [`💳 Пропуск Эльтара: +${don.gems} 💎 из сундука уже у героя!`] : []),
      ].join("\n"),
      photo: this.attachment(`cls_${c.id}`),
      kb: NO_KB,
      fresh: false,
      snack: "Путь выбран!",
    };
  }

  /** Первое приветствие героя: после выбора класса в беседе и после ника в личке. */
  private startText(name: string, cls: ClassId): string {
    const c = CLASSES[cls];
    return [
      `🎉 Летописец открывает новую страницу.`,
      `${c.emoji} ${name}, ${c.name.toLowerCase()} из рода смелых, вступает в Эльтар!`,
      "",
      `В дорогу: ${BALANCE.startGold} 🪙 и ${BALANCE.startPotions} 🧪 зелья.`,
      "Начните с похода в 🌲 Шепчущий лес. Каждый день заходите за 🎁 Даром.",
    ].join("\n");
  }

  private namePrompt(name: string): View {
    return {
      text: [
        "✏ Как назовём героя?",
        "Напишите ник одним сообщением: 3-20 символов, буквы, цифры, пробел, дефис.",
        `Или оставьте имя «${name}».`,
      ].join("\n"),
      kb: inline([[btn.cb(`✅ Оставить «${name}»`.slice(0, 40), { a: "nmK" }, "positive")]]),
    };
  }

  /** Ник сразу после создания героя (не тратит бесплатную смену имени). */
  private async initialName(u: number, raw: string): Promise<View> {
    const name = raw.trim().replace(/\s+/g, " ");
    if (!NAME_RE.test(name)) throw new GameError("Такой ник не подойдёт: 3-20 символов - буквы, цифры, пробел, дефис. Напишите другой или нажмите «Оставить».");
    const { p } = await this.mutate(u, (p) => {
      p.name = name;
      delete p.data.askName;
    });
    return { text: `${this.startText(p.name, p.cls)}\n\nСменить ник потом: «ник Новое имя».`, kb: this.mainKeyboard(), fresh: true };
  }

  /**
   * Главное меню: широкие кнопки по 2 (3 в праздник), чтобы подписи помещались на телефоне.
   * Остальное - в разделах (встроенные меню, сообщение правится на месте). В разделах есть все функции игры.
   */
  mainKeyboard(): Keyboard {
    const ev = eventActive(this.now());
    return persistent([
      [btn.text("⚔ Поход", { a: "map" }, "primary"), btn.text("👤 Герой", { a: "hero" })],
      [btn.text("📜 Задания", { a: "q" }, "positive"), btn.text("🎁 Дар", { a: "daily" }, "positive"), ...(ev ? [btn.text(`${EVENT.emoji} Ёлка`, { a: "ev" }, "positive")] : [])],
      [btn.text("🎒 Снаряжение", { a: "cat", c: "gear" }), btn.text("🏆 Состязания", { a: "cat", c: "pvp" })],
      [btn.text("🌟 Развитие", { a: "cat", c: "dev" }), btn.text("👥 Друзья", { a: "cat", c: "soc" })],
      [btn.text("⚙ Ещё", { a: "cat", c: "more" })],
    ]);
  }

  /** Разделы главного меню. Каждая функция игры доступна отсюда кнопкой. */
  private async menuCat(p: Player, c: string, u: number, o?: number, note = ""): Promise<View> {
    const b = (label: string, a: Payload, color?: "primary" | "positive" | "negative" | "secondary") => btn.cb(label, this.pl(a, o), color);
    const pairs = (list: Button[]) => {
      const rows: Button[][] = [];
      for (let i = 0; i < list.length; i += 2) rows.push(list.slice(i, i + 2));
      return rows;
    };
    const head = (title: string) => [...(note ? [note, "", "━━━━━━━━━━━━"] : []), title, ""];
    const dm = o === undefined;
    if (c === "gear") {
      const s = stats(p);
      const best = bestGear(p).length > 0;
      const canDrink = p.data.hp < s.maxHp && (p.data.potions.small + p.data.potions.big) > 0 && !p.data.battle;
      const canRefill = p.data.energy < BALANCE.energyMax;
      return {
        text: [
          ...head("🎒 Снаряжение и хозяйство"),
          `🪙 Золото: ${fmt(p.gold)}`,
          `💎 Кристаллы: ${fmt(p.gems)}`,
          `❤ Здоровье: ${fmt(p.data.hp)}/${fmt(s.maxHp)}`,
          `⚡ Энергия: ${p.data.energy}/${BALANCE.energyMax}`,
          `🧪 Зелья: ${p.data.potions.small} малых, ${p.data.potions.big} больших`,
          "",
          "🎒 Сумка - вещи, продажа",
          ...(best ? ["⚡ Надеть лучшее - есть вещи сильнее надетых"] : []),
          "🏪 Лавка - зелья, ножи и свитки, товар дня",
          "⚒ Кузница - заточка, ковка, перековка",
          "⚗ Алхимик - зелья из трав дешевле",
          "⚖ Рынок - торговля вещами между игроками",
          "⛏ Промыслы - руда и травы по таймеру",
          ...(canDrink ? ["🧪 Выпить - зелье вне боя"] : []),
          ...(canRefill ? ["🔋 Энергия - восполнить сразу"] : []),
        ].join("\n"),
        kb: inline(pairs([
          b("🎒 Сумка", { a: "bag" }, "primary"),
          ...(best ? [b("⚡ Надеть лучшее", { a: "eqB" }, "positive")] : []),
          b("🏪 Лавка", { a: "shop" }), b("⚒ Кузница", { a: "forge" }),
          b("⚗ Алхимик", { a: "alch" }), b("⚖ Рынок", { a: "mkt" }),
          b("⛏ Промыслы", { a: "gather" }),
          ...(canDrink ? [b("🧪 Выпить", { a: "drink", r: "hero" }, "positive")] : []),
          ...(canRefill ? [b("🔋 Энергия", { a: "refill" })] : []),
        ])),
      };
    }
    if (c === "pvp") {
      const ev = eventActive(this.now());
      const g = !!p.guild_id;
      return {
        text: [
          ...head("🏆 Состязания"),
          `🐲 Мировой босс - бьём всем миром (−${WB.energy} ⚡ за атаку)`,
          "📜 Охоты - история мировых боссов",
          "🏟 Арена - бои с героями по рейтингу",
          ...(dm ? ["🤺 Дуэль - вызов игроку по ID"] : []),
          "🏆 Топ - рейтинги и сезон месяца",
          "🍺 Таверна - кости на золото",
          "🏰 Гильдия - союз героев",
          ...(g ? ["🐉 Страж - недельный босс гильдии", "⚔ Война - рейтинг гильдий недели"] : []),
          ...(ev ? [`${EVENT.emoji} ${EVENT.name} - праздничная ярмарка`] : []),
          "",
          "В беседах: подземелья и турниры («/команды»).",
        ].join("\n"),
        kb: inline(pairs([
          b("🐲 Босс", { a: "wb" }, "negative"), b("📜 Охоты", { a: "wbL" }),
          b("🏟 Арена", { a: "arena" }), ...(dm ? [b("🤺 Дуэль", { a: "dlF" }, "negative")] : []),
          b("🏆 Топ", { a: "top" }), b("🍺 Таверна", { a: "tavern" }),
          b("🏰 Гильдия", { a: "guild" }),
          ...(g ? [b("🐉 Страж", { a: "gb" }), b("⚔ Война", { a: "gw" })] : []),
          ...(ev ? [b(`${EVENT.emoji} Ярмарка`, { a: "ev" }, "positive")] : []),
        ].slice(0, 10))),
      };
    }
    if (c === "dev") {
      const talOpen = openTalentTier(p) !== null, awOpen = awakenOpen(p);
      return {
        text: [
          ...head("🌟 Развитие героя"),
          `🌟 Таланты - бонус каждые 5 уровней${talOpen ? " ❗ доступен новый" : ""}`,
          `✨ Пробуждение - путь класса с ${AWAKEN_LEVEL} уровня${awOpen ? " ❗" : ""}`,
          "🐾 Питомцы - спутники с бонусами",
          "📚 Бестиарий - бонусы за изученных чудищ",
          "🏅 Достижения - награды за подвиги",
          "🎖 Титулы - звание рядом с именем",
          "📖 Летопись - сюжет",
          "🖼 Карточка - герой картинкой",
        ].join("\n"),
        kb: inline(pairs([
          b(`🌟 Таланты${talOpen ? " ❗" : ""}`, { a: "tal" }, talOpen ? "positive" : undefined),
          b(`✨ Пробуждение${awOpen ? " ❗" : ""}`, { a: "aw" }, awOpen ? "positive" : undefined),
          b("🐾 Питомцы", { a: "pets" }), b("📚 Бестиарий", { a: "bst" }),
          b("🏅 Достижения", { a: "ach" }), b("🎖 Титулы", { a: "ttl" }),
          b("📖 Летопись", { a: "story" }), b("🖼 Карточка", { a: "card" }),
        ])),
      };
    }
    if (c === "soc") {
      const fr = p.data.fr?.length ?? 0, inc = p.data.frIn?.length ?? 0;
      return {
        text: [
          ...head("👥 Друзья и общение"),
          `🆔 Ваш ID: ${p.num ?? "?"}`,
          `👥 Друзей: ${fr}`,
          ...(inc ? [`📨 Заявок: ${inc} ❗`] : []),
          "",
          "👥 Мои друзья - список, заявки, письма",
          "🤝 Пригласить - ссылка и награды за друзей",
          "✉ Письмо - написать игроку по ID",
          "🎁 Подарок - кристаллы или подарок дня другу",
          "💰 Перевод - золото другу",
          "🔎 Найти - профиль героя по ID",
          "🏁 Конкурс - Первопроходцы",
        ].join("\n"),
        kb: inline(pairs([
          b(`👥 Мои друзья${inc ? " ❗" : ""}`, { a: "fr" }, inc ? "positive" : "primary"), b("🤝 Пригласить", { a: "inv" }, "positive"),
          b("✉ Письмо", { a: "how", k: "pm" }), b("🎁 Подарок", { a: "how", k: "gift" }),
          b("💰 Перевод", { a: "how", k: "send" }), b("🔎 Найти", { a: "how", k: "find" }),
          b("🏁 Конкурс", { a: "pio" }),
        ])),
      };
    }
    // «Ещё»: пропуск, настройки, справка
    const owner = await this.treasury.isOwner(u);
    const gift = giftReady(p, this.now());
    return {
      text: [
        ...head("⚙ Ещё"),
        "💳 Пропуск Эльтара - подписка VK Донат",
        ...(gift ? ["🎀 Подарок покровителя ждёт!"] : []),
        `🔔 Напоминания: ${p.data.noN ? "выключены" : "включены"}`,
        "✏ Ник - сменить имя героя",
        "❓ Команды - все команды по разделам",
        "📖 Об игре - что это за мир",
        ...(owner ? ["🏦 Фонд - ваша комиссия с переводов"] : []),
      ].join("\n"),
      kb: inline(pairs([
        b("💳 Пропуск", { a: "pass" }, "primary"),
        ...(gift ? [b("🎀 Подарок", { a: "pgf" }, "positive")] : []),
        b(p.data.noN ? "🔔 Включить" : "🔕 Выключить", { a: "ntf", v: p.data.noN ? 1 : 0 }),
        b("✏ Ник", { a: "how", k: "nick" }),
        b("❓ Команды", { a: "help" }), b("📖 Об игре", { a: "about" }),
        ...(owner ? [b("🏦 Фонд", { a: "fund" })] : []),
      ])),
    };
  }

  /** Подсказки для действий, где нужно вписать ID или текст. */
  private howTo(p: Player, k: string, o?: number): View {
    const n = "12";
    const texts: Record<string, string[]> = {
      pm: ["✉ Письмо игроку", "", "Напишите боту:", `«лс ${n} Привет!»`, "", `${n} - ID игрока (есть в его профиле).`, "Друзьям можно писать кнопкой «✉» в «Мои друзья»."],
      gift: ["🎁 Подарок другу", "", "Кристаллы:", `«подарить ${n} 50»`, "", "Подарок дня по пропуску:", `«подарить ${n}»`, "", `${n} - ID игрока.`],
      send: ["💰 Перевод золота", "", "Напишите боту:", `«перевести ${n} 500»`, "", "• с 10 уровня", "• комиссия 5%", "• в день: ваш уровень × 200 🪙", "", `${n} - ID игрока.`],
      find: ["🔎 Найти героя", "", "Напишите боту:", `«профиль ${n}»`, "", `${n} - ID игрока.`, `Ваш ID: ${p.num ?? "?"}`],
      nick: ["✏ Сменить ник", "", "Напишите боту:", "«ник Новое имя»", "", "• 3-20 символов: буквы, цифры, пробел, дефис", `• первый раз бесплатно, потом ${fmt(BALANCE.renameCost)} 🪙`],
    };
    const back = k === "nick" ? "more" : "soc";
    return {
      text: (texts[k] ?? texts.pm).join("\n"),
      kb: inline([[btn.cb("⬅ Назад", this.pl({ a: "cat", c: back }, o))]]),
    };
  }

  private itemLine(it: Item): string {
    const st = itemStats(it);
    const parts = STAT_KEYS.filter((k) => Math.round(st[k])).map((k) => `${STAT_INFO[k].e}${Math.round(st[k])}${STAT_INFO[k].pct ? "%" : ""}`);
    return `${RARITIES[it.rarity].emoji} ${it.name}${it.up ? ` +${it.up}` : ""} [ур. ${it.ilvl}; надеть с ${itemRequiredLevel(it)} ур.] (${parts.join(" ")})`;
  }

  /** Характеристики героя столбиком. */
  private statLines(s: Stats, cls: ClassId): string[] {
    const dt = CLASS_COMBAT[cls].dt === "m" ? "магический" : "физический";
    return [
      `💥 Урон класса: ${dt}`,
      `⚔ Физ. атака: ${fmt(s.atk)}`,
      `🪄 Маг. атака: ${fmt(s.matk)}`,
      `🛡 Физ. защита: ${fmt(s.def)}`,
      `🧿 Маг. защита: ${fmt(s.mdef)}`,
      `🎯 Крит: ${s.crit}%`,
      `💨 Уклонение: ${s.dodge}%`,
      `⏩ Второй ход: ${s.haste}%`,
    ];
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
    const eq = SLOTS.map((sl) => `${SLOT_INFO[sl].emoji} ${d.eq[sl] ? this.itemLine(d.eq[sl]!) : "-"}`);
    const title = titleOf(p);
    const pet = PETS.find((x) => x.id === d.pet && d.pets?.includes(x.id));
    const season = d.sid === seasonId(this.now()) ? d.sp ?? 0 : 0;
    const lines = [
      `${c.emoji} ${p.name}`,
      `${c.name}, ${p.level} уровень`,
      ...(title ? [`🎖 Титул: «${title}»`] : []),
      `🆔 ID: ${p.num ?? "?"} (вас найдут так: «профиль ${p.num ?? ""}»)`,
      "",
      `✨ Опыт: ${bar(p.xp, xpToNext(p.level))} ${fmt(p.xp)}/${fmt(xpToNext(p.level))}`,
      `❤ Здоровье: ${bar(d.hp, s.maxHp)} ${fmt(d.hp)}/${fmt(s.maxHp)}`,
      `⚡ Энергия: ${enLine}`,
      `🪙 Золото: ${fmt(p.gold)}`,
      `💎 Кристаллы: ${fmt(p.gems)}`,
      "",
      "📊 Характеристики",
      ...this.statLines(s, p.cls),
      `💪 Сила героя: ${fmt(power(p))}${rank ? ` (место в топе: ${rank})` : ""}`,
      "",
      "🎽 Снаряжение",
      ...eq,
      "",
      "🌍 Положение",
      `🏰 Гильдия: ${guild ? `${guild.name} (ур. ${guild.level})` : "нет"}`,
      ...(pet ? [`🐾 Питомец: ${pet.emoji} ${pet.name}`] : []),
      `🏟 Арена: ⭐ ${arenaRating(p)}`,
      `🏆 Сезон «${seasonName(seasonId(this.now()))}»: ${season} очк.`,
      ...(awakenLine(p) ? [awakenLine(p)!] : []),
      ...(passLine(p, this.now()) ? [passLine(p, this.now())!] : []),
      "",
      "🎒 Запасы",
      `🧪 Малые зелья: ${d.potions.small}`,
      `⚗ Большие зелья: ${d.potions.big}`,
      `⛏ Руда: ${d.mats.ore}`,
      `🌿 Травы: ${d.mats.herb}`,
      `🔮 Камни перемен: ${d.mats.stone ?? 0}`,
      "",
      "📜 Подвиги",
      `🏆 Побед в походах: ${fmt(d.wins)}`,
      `👑 Боссов повержено: ${d.bosses}`,
      `🤺 Дуэлей выиграно: ${p.pvp}`,
      `🏅 Достижений: ${(d.ach ?? []).length}/${ACHIEVEMENTS.length}`,
    ];
    if (d.battle) lines.push("", "⚔ Вы в бою! Нажмите «В поход», чтобы вернуться к схватке.");
    if (d.gather) lines.push(this.now() >= d.gather.end ? "📦 Промысел закончен - заберите добычу!" : `${GATHER[d.gather.kind].emoji} На промысле ещё ${Math.ceil((d.gather.end - this.now()) / 60000)} мин.`);
    const rows: Button[][] = [[btn.cb("⚔ В поход", this.pl({ a: "map" }, o), "primary"), btn.cb("🎒 Сумка", this.pl({ a: "bag" }, o))]];
    const quick: Button[] = [];
    if (d.energy < BALANCE.energyMax && passRefillsLeft(p, this.now()) > 0) {
      quick.push(btn.cb(`⚡ Энергия (${passRefillsLeft(p, this.now())})`, this.pl({ a: "refill" }, o), "positive"));
    } else if (d.energy < BALANCE.energyMax && p.gems >= BALANCE.energyRefillGems) {
      quick.push(btn.cb(`⚡ За ${BALANCE.energyRefillGems} 💎`, this.pl({ a: "refill" }, o), "positive"));
    }
    if (giftReady(p, this.now())) quick.push(btn.cb("🎀 Подарок", this.pl({ a: "pgf" }, o), "positive"));
    const drinkH = this.drinkButton(p, "hero", o);
    if (drinkH && quick.length < 2) quick.unshift(drinkH);
    if (quick.length) rows.push(quick);
    const talOpen = openTalentTier(p) !== null;
    if (talOpen) lines.push("", "🌟 Доступен новый талант!");
    const awOpen = awakenOpen(p);
    if (awOpen) lines.push(`✨ Можно пробудить силу класса: «пробуждение».`);
    rows.push(
      [btn.cb(`🌟 Таланты${talOpen ? " ❗" : ""}`, this.pl({ a: "tal" }, o), talOpen ? "positive" : "secondary"), btn.cb("🐾 Питомцы", this.pl({ a: "pets" }, o))],
      [btn.cb("🏅 Достижения", this.pl({ a: "ach" }, o)), btn.cb("📖 Летопись", this.pl({ a: "story" }, o))],
      [btn.cb("📚 Бестиарий", this.pl({ a: "bst" }, o)), btn.cb(`➕ Ещё${awOpen ? " ❗" : ""}`, this.pl({ a: "more" }, o), awOpen ? "positive" : "secondary")],
    );
    // в ВК не больше 10 кнопок: событие уступает место энергии и подарку (оно есть в главном меню)
    if (eventActive(this.now()) && rows.length < 5 && !quick.length && rows.flat().length < 10) rows.push([btn.cb(`${EVENT.emoji} ${EVENT.name}`, this.pl({ a: "ev" }, o), "positive")]);
    return { text: lines.join("\n"), kb: inline(rows), photo: this.attachment(`cls_${p.cls}`) };
  }

  // ================= беседы: карточка героя, меню, переход в личку =================

  private dmLink(): Promise<Button> {
    return this.chat.dmLink();
  }

  /** Ответ в беседе на полную игру: она в сообщениях сообщества. */
  private async toDm(text?: string): Promise<View> {
    return {
      text: text ?? [
        "🎮 Полная игра - в сообщениях сообщества:",
        "походы и башня, сумка и лавка, кузница, мировой босс, арена, задания, гильдии.",
        "",
        "А здесь, в беседе: «/меню» - дуэли, подземелья, турниры, топы.",
      ].join("\n"),
      kb: inline([[await this.dmLink()]]),
    };
  }

  /** Короткая карточка героя для беседы. */
  private async chatHero(p: Player): Promise<View> {
    const c = CLASSES[p.cls];
    const tt = titleOf(p);
    const guild = p.guild_id ? await this.store.guildInfo(p.guild_id).catch(() => null) : null;
    const lines = [
      `${c.emoji} ${p.name} (ID ${p.num ?? "?"})${tt ? ` «${tt}»` : ""}`,
      `${c.name}, ${p.level} ур.`,
      "",
      `💪 Сила: ${fmt(power(p))}`,
      `🏟 Арена: ⭐ ${arenaRating(p)}`,
      `🤺 Дуэлей выиграно: ${p.pvp}`,
      `👑 Боссов повержено: ${p.data.bosses}`,
      ...(p.data.trB ? [`${TRIAL.emoji} Рекорд башни: ${p.data.trB} волн`] : []),
      ...(guild ? [`🏰 Гильдия: ${guild.name}`] : []),
      "",
      "Позвать на дуэль: ответьте игроку «/дуэль 100».",
    ];
    return {
      text: lines.join("\n"),
      kb: inline([[await this.dmLink(), btn.cb("🖼 Карточка", { a: "card", o: p.id })]]),
    };
  }

  /** Меню беседы: вкладки правят одно сообщение, нажимать может любой участник. */
  private async chatMenu(peer: number, tab: string, body?: string[]): Promise<View> {
    return { text: (body ?? this.chat.menuText(tab)).join("\n"), kb: inline(this.chat.menuRows(tab, await this.dmLink())), fresh: false };
  }

  private async chatMenuAction(u: number, peer: number, tab: string, k: string): Promise<View> {
    if (peer < CHAT_PEER) return this.route(u, peer, { a: "start" });
    // игра
    if (k === "hero") {
      const p = await this.store.getPlayer(u);
      // общее меню не затираем: только всплывающая подсказка
      if (!p) return { text: "", snack: "У вас нет героя: создайте его в личке сообщества" };
      return { ...(await this.chatHero(p)), fresh: true };
    }
    if (k === "top") return { ...(await this.top("level", undefined, peer)), fresh: true };
    if (k === "dun" || k === "tour") return { ...(await this.party.open(u, peer, k === "tour" ? "tour" : "dungeon")), fresh: true };
    // команды беседы: списки правятся на месте под меню, события приходят отдельным сообщением
    const cmd = ChatModule.MENU_CMD[k];
    if (!cmd) throw new GameError("Кнопка устарела.");
    const r = await this.chat.command({ from_id: u, peer_id: peer, text: cmd.text } as IncomingMessage, cmd.text);
    if (!r) return this.chatMenu(peer, tab);
    if (cmd.fresh || r.photo || r.fresh) return { ...r, fresh: true };
    if (r.kb) {
      const rows = (r.kb as Keyboard).buttons ?? [];
      return { ...r, kb: inline([...rows, [btn.cb("⬅ Меню", { a: "cm", t: tab })]]), fresh: false };
    }
    return this.chatMenu(peer, tab, [r.text, "", "━━━━━━━━━━━━", ...this.chat.menuText(tab).slice(0, 1)]);
  }

  // ================= поход и бой =================

  /** Карта: по 3 земли на странице (последняя страница - три самые дальние), Испытание и герой внизу. */
  private async mapView(p: Player, o?: number, page?: number): Promise<View> {
    if (p.data.battle) return this.battleView(p, p.data.battle, [], o);
    const open = LOCATIONS.filter((l) => p.level >= l.minLevel);
    const next = LOCATIONS.find((l) => p.level < l.minLevel);
    const per = 3;
    const pages = Math.max(1, Math.ceil(open.length / per));
    const pg = page !== undefined && Number.isFinite(page) ? Math.max(0, Math.min(pages - 1, page)) : pages - 1;
    // страницы считаются с конца: на последней всегда три самые дальние земли
    const end = open.length - (pages - 1 - pg) * per;
    const first = Math.max(0, end - per);
    const shown = open.slice(first, end);
    const k = mobScale(p);
    const text = [
      "🗺 Карта Эльтара",
      ...(pages > 1 ? [`📄 Земли ${first + 1}-${end} из ${open.length}`] : []),
      `⚡ Энергия: ${p.data.energy}/${BALANCE.energyMax}`,
      `🎒 Вылазка стоит: ${BALANCE.fightEnergy} ⚡`,
      ...(k > 1 ? [`⚖ Ваше снаряжение сильнее обычного: враги крепче в ${fmt2(k)} раза, награда ×${fmt2(scaleReward(k))}`] : []),
      "",
      ...shown.flatMap((l) => [`${l.emoji} ${l.name}`, `      👹 враги ${l.mobLevel[0]}-${l.mobLevel[1]} ур.`, `      ${l.about}`, `      ${this.bossLine(p, l)}`]),
      ...(next && pg === pages - 1 ? ["", `🔒 ${next.name} - откроется на ${next.minLevel} уровне`] : []),
    ].join("\n");
    const rows: Button[][] = shown.map((l) => [
      btn.cb(`⚔ ${l.name}`, this.pl({ a: "go", l: l.id }, o), "primary"),
    ]);
    if (pages > 1) {
      const nav: Button[] = [];
      if (pg > 0) nav.push(btn.cb("⬅ Ближе", this.pl({ a: "map", pg: pg - 1 }, o)));
      if (pg < pages - 1) nav.push(btn.cb("Дальше ➡", this.pl({ a: "map", pg: pg + 1 }, o)));
      rows.push(nav);
    }
    // На последней странице с тремя землями остаётся место для зелья;
    // на средней странице две кнопки навигации занимают этот лимит.
    const navCount = pages > 1 ? (pg > 0 ? 1 : 0) + (pg < pages - 1 ? 1 : 0) : 0;
    if (shown.length * 2 + navCount + 3 <= 10) {
      const drink = this.drinkButton(p, "map", o);
      if (drink) rows.push([drink]);
    }
    rows.push([btn.cb("🤖 Автобой", this.pl({ a: "ab", pg }, o), "positive"), btn.cb(`${TRIAL.emoji} Испытание`, this.pl({ a: "tri" }, o), "positive")]);
    return { text, kb: inline(rows) };
  }

  /** Строка о боссе земли: сколько побед до вызова, готов, глава пройдена. */
  private bossLine(p: Player, l: LocationDef): string {
    const n = bossProgress(p, l);
    if ((p.data.bk?.[l.boss.key] ?? 0) > 0) {
      return `✅ Глава пройдена. Повторный вызов: ${n >= BALANCE.bossAfter ? "готов" : `${n}/${BALANCE.bossAfter} побед`}`;
    }
    if (n >= BALANCE.bossAfter) return `👑 ${l.boss.name} ждёт вызова: кнопка «Босс» после боя`;
    return `👑 До босса: ${n}/${BALANCE.bossAfter} побед`;
  }

  // ================= Испытание =================

  private async trialView(p: Player, o?: number, pre: string[] = []): Promise<View> {
    if (p.data.battle) return this.battleView(p, p.data.battle, [], o);
    const left = trialLeft(p, this.now());
    const best = p.data.trB ?? 0;
    const top = await this.store.top("trial", 3).catch(() => []);
    const medal = (i: number) => ["🥇", "🥈", "🥉"][i];
    const lines = [
      ...pre, ...(pre.length ? ["", "━━━━━━━━━━━━"] : []),
      `${TRIAL.emoji} ${TRIAL.name}`,
      "Волна за волной, каждая сильнее прошлой. Каждая 5-я - босс.",
      "",
      "📜 Правила",
      `• вход: ${TRIAL.energy} ⚡, здоровье восполняется`,
      `• между волнами передышка: +${Math.round(TRIAL.heal * 100)}% ❤`,
      "• награда копится за каждую волну",
      "• «Забрать» - уйти со всей копилкой",
      `• гибель - уцелеет ${Math.round(TRIAL.loseKeep * 100)}% копилки`,
      `• за каждые ${TRIAL.gemsEvery} волн: +1 💎`,
      "",
      "🏅 Ваши успехи",
      `• рекорд: ${best} ${best === 1 ? "волна" : "волн"}`,
      `• попыток сегодня: ${left >= 99 ? "без лимита" : `${left} из ${TRIAL.perDay}`}`,
      `• энергия: ${p.data.energy}/${BALANCE.energyMax} ⚡`,
      ...(top.length ? ["", "🏆 Лучшие", ...top.map((r, i) => `${medal(i)} ${mention(r.id, r.name)} #${r.num ?? "?"} - ${r.trb ?? 0} волн`)] : []),
    ];
    const rows: Button[][] = [];
    if (left > 0) rows.push([btn.cb(`${TRIAL.emoji} Войти (${TRIAL.energy} ⚡)`, this.pl({ a: "trS" }, o), "positive")]);
    rows.push([btn.cb("🏆 Топ башни", this.pl({ a: "top", t: "trial" }, o)), btn.cb("🗺 Карта", this.pl({ a: "map" }, o))]);
    rows.push([btn.cb("👤 Герой", this.pl({ a: "hero" }, o))]);
    return { text: lines.join("\n"), kb: inline(rows), photo: this.attachment(`loc_${TRIAL.id}`) };
  }

  private async trialGo(u: number, o?: number): Promise<View> {
    const { p, r } = await this.mutate(u, (p) => {
      if (p.data.battle) return p.data.battle;
      return trialStart(p, this.rng, this.now());
    });
    return this.battleView(p, r, [], o);
  }

  private async fight(u: number, locId: number, o?: number, boss = false): Promise<View> {
    const { p, r } = await this.mutate(u, (p) => {
      if (p.data.battle) return p.data.battle;
      return startBattle(p, locId, this.rng, boss);
    });
    return this.battleView(p, r, [], o);
  }


  private autoBattleSettings(p: Player, o?: number): View {
    const threshold = Math.max(10, Math.min(90, Math.round(p.data.ab?.potionThresholdPct ?? 40)));
    const values = [20, 30, 40, 50, 60, 70, 80];
    return {
      text: [
        "⚙ Настройки автобоя",
        "",
        `🧪 Использовать зелье при здоровье ≤ ${threshold}%`,
        "Зелье расходует ход. За один бой действует обычный лимит.",
        "",
        "Выберите порог здоровья для автоматического лечения.",
      ].join("\n"),
      kb: inline([
        values.slice(0, 4).map((v) => btn.cb(`${v}%${v === threshold ? " ✓" : ""}`, this.pl({ a: "abp", v }, o), v === threshold ? "positive" : "secondary")),
        [...values.slice(4).map((v) => btn.cb(`${v}%${v === threshold ? " ✓" : ""}`, this.pl({ a: "abp", v }, o), v === threshold ? "positive" : "secondary")), btn.cb("⬅ Назад", this.pl({ a: "abback" }, o))],
      ]),
    };
  }

  private async setAutoBattleThreshold(u: number, value: number, o?: number): Promise<View> {
    if (!Number.isInteger(value) || value < 10 || value > 90 || value % 10 !== 0) throw new GameError("Порог должен быть от 10 до 90% с шагом 10%.");
    const { p } = await this.mutate(u, (p) => { p.data.ab = { ...p.data.ab, potionThresholdPct: value }; });
    return { ...this.autoBattleSettings(p, o), snack: `Порог зелий: ${value}%` };
  }

  private autoBattleLocationView(p: Player, o?: number, page?: number): View {
    const open = LOCATIONS.filter((l) => l.id !== TRIAL.id && p.level >= l.minLevel);
    const per = 3;
    const pages = Math.max(1, Math.ceil(open.length / per));
    const pg = page === undefined ? pages - 1 : Math.max(0, Math.min(pages - 1, page));
    const end = open.length - (pages - 1 - pg) * per;
    const first = Math.max(0, end - per);
    const shown = open.slice(first, end);
    const rows: Button[][] = shown.map((l) => [btn.cb(`${l.emoji} ${l.name}`, this.pl({ a: "abloc", l: l.id }, o), "primary")]);
    if (pages > 1) {
      const nav: Button[] = [];
      if (pg > 0) nav.push(btn.cb("⬅ Ближе", this.pl({ a: "ab", pg: pg - 1 }, o)));
      if (pg < pages - 1) nav.push(btn.cb("Дальше ➡", this.pl({ a: "ab", pg: pg + 1 }, o)));
      rows.push(nav);
    }
    rows.push([btn.cb("🗺 Карта", this.pl({ a: "map" }, o))]);
    return {
      text: ["🤖 Автобой", "", "Выберите землю для сражений.", "Герой будет сражаться с обычными противниками этой земли."].join("\n"),
      kb: inline(rows),
    };
  }

  private async autoBattleSetupStart(u: number, locId: number, o?: number): Promise<View> {
    const active = await this.store.autoBattleGet(u);
    if (active?.status === "active") {
      return {
        text: ["🤖 Автобой уже запущен.", `⚔ Завершено боёв: ${fmt(Number(active.stats?.fights ?? 0))}`,
          `⏳ До: ${new Date(active.ends_at).toLocaleString("ru-RU")}`].join("\n"),
        kb: inline([[btn.cb("⏹ Остановить", this.pl({ a: "abstop" }, o), "negative")]]),
      };
    }
    const { p } = await this.mutate(u, (p) => {
      const loc = locationById(locId);
      if (loc.id === TRIAL.id) throw new GameError("В Башне Испытаний автобой недоступен.");
      if (p.level < loc.minLevel) throw new GameError(`Эта земля открывается с ${loc.minLevel} уровня.`);
      if (p.data.battle?.tw) throw new GameError("Сначала завершите Испытание.");
      if (p.data.battle && p.data.battle.loc !== loc.id) throw new GameError("Сначала завершите текущий бой.");
      p.data.ab = { ...p.data.ab, setup: { locId: p.data.battle?.loc ?? loc.id } };
    });
    return this.autoBattleSetupView(p, o);
  }

  private autoBattleSetupView(p: Player, o?: number): View {
    const setup = p.data.ab?.setup;
    if (!setup) return this.autoBattleLocationView(p, o);
    const loc = locationById(setup.locId);
    if (!setup.mode) {
      return {
        text: [
          "🤖 Автобой",
          `🗺 Земля: ${loc.name}`,
          "",
          "Выберите условие остановки автобоя.",
        ].join("\n"),
        kb: inline([
          [btn.cb("⚔ По количеству боёв", this.pl({ a: "abmode", m: "count" }, o), "primary")],
          [btn.cb("⏱ По времени", this.pl({ a: "abmode", m: "time" }, o), "primary")],
          [btn.cb("✖ Отмена", this.pl({ a: "abcancel" }, o))],
        ]),
      };
    }
    if (setup.mode === "count") {
      if (setup.maxBattles !== undefined) {
        return {
          text: [
            "🤖 Автобой",
            `🗺 Земля: ${loc.name}`,
            `⚔ Количество: ${fmt(setup.maxBattles)} боёв`,
            "",
            "Автобой завершится после указанного количества сражений.",
          ].join("\n"),
          kb: inline([
            [btn.cb("▶ Запустить автобой", this.pl({ a: "abcountstart" }, o), "positive")],
            [btn.cb("↩ Изменить число", this.pl({ a: "abedit" }, o)), btn.cb("✖ Отмена", this.pl({ a: "abcancel" }, o))],
          ]),
        };
      }
      return {
        text: [
          "🤖 Автобой",
          `🗺 Земля: ${loc.name}`,
          "",
          "⚔ Выберите количество боёв.",
          "Можно выбрать значение кнопкой или ввести своё число от 1 до 10.",
          "Общий дневной лимит автобоя — 10 сражений.",
        ].join("\n"),
        kb: inline([
          [3, 5].map((v) => btn.cb(`${v} боёв`, this.pl({ a: "abcount", v }, o))),
          [10].map((v) => btn.cb(`${v} боёв`, this.pl({ a: "abcount", v }, o))),
          [btn.cb("✏ Своё число", this.pl({ a: "abcustom" }, o), "positive")],
          [btn.cb("↩ Назад", this.pl({ a: "abback" }, o)), btn.cb("✖ Отмена", this.pl({ a: "abcancel" }, o))],
        ]),
      };
    }
    return {
      text: [
        "🤖 Автобой",
        `🗺 Земля: ${loc.name}`,
        "",
        "⏱ Выберите продолжительность автобоя.",
      ].join("\n"),
      kb: inline([
        [btn.cb("30 минут", this.pl({ a: "abtime", t: 30 }, o)), btn.cb("1 час", this.pl({ a: "abtime", t: 60 }, o))],
        [btn.cb("2 часа", this.pl({ a: "abtime", t: 120 }, o)), btn.cb("3 часа", this.pl({ a: "abtime", t: 180 }, o))],
        [btn.cb("↩ Назад", this.pl({ a: "abback" }, o)), btn.cb("✖ Отмена", this.pl({ a: "abcancel" }, o))],
      ]),
    };
  }

  private async backAutoBattleMode(u: number, o?: number): Promise<View> {
    const { p } = await this.mutate(u, (p) => {
      if (!p.data.ab?.setup) throw new GameError("Настройка автобоя устарела.");
      p.data.ab.setup.mode = undefined;
      delete p.data.ab.setup.maxBattles;
      delete p.data.ab.setup.durationMinutes;
      delete p.data.ab.setup.awaitingFights;
    });
    return this.autoBattleSetupView(p, o);
  }

  private async setAutoBattleMode(u: number, mode: "count" | "time", o?: number): Promise<View> {
    if (mode !== "count" && mode !== "time") throw new GameError("Выберите режим автобоя.");
    const { p } = await this.mutate(u, (p) => {
      if (!p.data.ab?.setup) throw new GameError("Настройка автобоя устарела. Откройте её заново.");
      p.data.ab.setup.mode = mode;
      delete p.data.ab.setup.maxBattles;
      delete p.data.ab.setup.durationMinutes;
      delete p.data.ab.setup.awaitingFights;
    });
    return this.autoBattleSetupView(p, o);
  }

  private async setAutoBattleCount(u: number, value: number, o?: number): Promise<View> {
    if (![3, 5, 10].includes(value)) throw new GameError("Выберите число из списка или задайте своё.");
    const { p } = await this.mutate(u, (p) => {
      if (p.data.ab?.setup?.mode !== "count") throw new GameError("Сначала выберите режим по количеству боёв.");
      p.data.ab.setup.maxBattles = value;
    });
    return this.autoBattleSetupView(p, o);
  }

  private async editAutoBattleCount(u: number, o?: number): Promise<View> {
    const { p } = await this.mutate(u, (p) => {
      if (!p.data.ab?.setup) throw new GameError("Настройка автобоя устарела.");
      p.data.ab.setup.mode = undefined;
      delete p.data.ab.setup.maxBattles;
      delete p.data.ab.setup.awaitingFights;
    });
    return this.autoBattleSetupView(p, o);
  }

  private async requestAutoBattleCount(u: number, o?: number): Promise<View> {
    await this.mutate(u, (p) => {
      if (p.data.ab?.setup?.mode !== "count") throw new GameError("Сначала выберите режим по количеству боёв.");
      p.data.ab.setup.awaitingFights = this.now() + 5 * 60_000;
    });
    return {
      text: "Напишите число сражений от 1 до 10 одним сообщением. Для отмены напишите «отмена».",
      kb: inline([[btn.cb("✖ Отмена", this.pl({ a: "abcancel" }, o))]]),
    };
  }

  private async autoBattleNumberInput(u: number, raw: string): Promise<View | null> {
    const player = await this.store.getPlayer(u);
    const expiresAt = player?.data.ab?.setup?.awaitingFights;
    if (!expiresAt) return null;
    if (this.now() > expiresAt) {
      await this.mutate(u, (p) => { if (p.data.ab?.setup) delete p.data.ab.setup.awaitingFights; });
      return { text: "Время ввода истекло. Откройте настройку автобоя заново." };
    }
    if (/^(отмена|отменить|стоп)$/i.test(raw)) return this.cancelAutoBattleSetup(u);
    if (!/^\d{1,2}$/.test(raw) || Number(raw) < 1 || Number(raw) > 10) {
      return { text: "Нужно указать целое число от 1 до 10. Для отмены напишите «отмена»." };
    }
    const { p } = await this.mutate(u, (p) => {
      if (p.data.ab?.setup?.mode !== "count") throw new GameError("Настройка автобоя устарела.");
      p.data.ab.setup.maxBattles = Number(raw);
      delete p.data.ab.setup.awaitingFights;
    });
    return this.autoBattleSetupView(p);
  }

  private async cancelAutoBattleSetup(u: number, o?: number): Promise<View> {
    await this.mutate(u, (p) => { if (p.data.ab) delete p.data.ab.setup; });
    return { text: "Настройка автобоя отменена.", kb: inline([[btn.cb("🗺 Карта", this.pl({ a: "map" }, o))]]) };
  }

  private async startContinuousAutoBattle(u: number, limit: number, mode: "count" | "time", o?: number): Promise<View> {
    const active = await this.store.autoBattleGet(u);
    if (active?.status === "active") throw new GameError("Автобой уже запущен. Сначала остановите его.");
    const dailyQuota = await this.store.autoBattleDailyTake(u, 0);
    if (Number(dailyQuota.remaining ?? 0) <= 0) throw new GameError("На сегодня лимит автобоя уже исчерпан: 10 сражений.");
    const current = await this.store.getPlayer(u);
    const setup = current?.data.ab?.setup;
    if (!setup || setup.mode !== mode) throw new GameError("Сначала выберите режим автобоя.");
    if (mode === "count" && (!Number.isInteger(limit) || limit < 1 || limit > 10)) throw new GameError("Лимит должен быть от 1 до 10 боёв.");
    if (mode === "time" && ![30, 60, 120, 180].includes(limit)) throw new GameError("Выберите время от 30 минут до 3 часов.");
    const locId = setup.locId;
    const { r: selectedLoc } = await this.mutate(u, (p) => {
      const loc = locationById(locId);
      if (loc.id === TRIAL.id || p.data.battle?.tw) throw new GameError("В Башне Испытаний автобой недоступен.");
      if (p.level < loc.minLevel) throw new GameError(`Эта земля открывается с ${loc.minLevel} уровня.`);
      if (p.data.battle && p.data.battle.loc !== loc.id) throw new GameError("Сначала завершите текущий бой.");
      delete p.data.ab?.setup;
      return loc.id;
    });
    const durationMinutes = mode === "time" ? limit : 180;
    const fightLimit = mode === "count" ? limit : 10;
    const run = await this.store.autoBattleStart(u, selectedLoc, durationMinutes, fightLimit, mode);
    if (!run || run.status !== "active") throw new GameError("Не удалось запустить автобой.");
    const detail = mode === "count" ? `⚔ Количество: ${fmt(limit)} боёв` : `⏱ Время: ${limit < 60 ? `${limit} минут` : `${limit / 60} ч.`}`;
    return {
      text: [
        "🤖 Автобой запущен",
        `🗺 Земля: ${locationById(Number(run.loc_id)).name}`,
        detail,
        "",
        "Автобой использует не более 10 сражений в день. За победы начисляются только ресурсы в уменьшенном размере.",
        "Экипировка, питомцы, кристаллы и событийные награды не выпадают. Для остановки используйте кнопку ниже.",
      ].join("\n"),
      kb: inline([[btn.cb("⏹ Остановить и подвести итог", this.pl({ a: "abstop" }, o), "negative")]]),
      snack: "Автобой запущен",
    };
  }

  private async stopContinuousAutoBattle(u: number): Promise<View> {
    const current = await this.store.autoBattleGet(u);
    if (!current || current.status !== "active") return { text: "Активный автобой не найден." };
    const stopped = await this.store.autoBattleStop(u);
    if (!stopped) return { text: "Автобой уже завершён." };
    return { text: this.autoBattleReport(stopped), kb: inline([[btn.cb("🗺 Карта", { a: "map" }), btn.cb("👤 Герой", { a: "hero" })]]) };
  }

  private async act(u: number, action: BattleAction, o?: number): Promise<View> {
    if (!["hit", "skill", "potion", "flee", "leave", "knife", "scroll"].includes(action)) throw new GameError("Неизвестное действие.");
    let loc = 0;
    const { p, r: res, ach } = await this.mutate(u, (p) => {
      if (!p.data.battle) throw new GameError("Бой уже закончен.");
      loc = p.data.battle.loc;
      const boss = p.data.battle.mob.boss;
      const tr = battleTurn(p, action, this.rng, guildBonus(p.guild_level));
      const toys = tr.end === "win" ? eventWinDrop(p, this.rng, boss, this.now()) : 0;
      return { tr, toys };
    });
    const r = res.tr;
    if (!r.end) return this.battleView(p, p.data.battle!, r.lines, o);
    return this.battleEnd(p, r, loc, o, ach, res.toys);
  }

  private battleView(p: Player, b: Battle, fresh: string[], o?: number): View {
    const s = stats(p);
    const c = CLASSES[p.cls];
    const loc = locationById(b.loc);
    const m = b.mob;
    const log = (fresh.length ? fresh : b.log).slice(-6);
    const trial = !!b.tw;
    const text = [
      `${loc.emoji} ${loc.name}`,
      trial ? `🌊 Волна ${b.tw}   ⏱ Ход ${b.turn}` : `⏱ Ход ${b.turn}`,
      ...(trial ? [`💰 Копилка: ${fmt(b.tb?.xp ?? 0)} ✨  ${fmt(b.tb?.gold ?? 0)} 🪙`] : []),
      "",
      `${m.boss ? "👑 БОСС " : m.elite ? "💢 МИНИ-БОСС " : ""}${m.emoji} ${m.name} (ур. ${m.lvl})`,
      ...(m.pw && m.pw > 1 ? [`⚖ Сила врага ×${fmt2(m.pw)}${trial ? "" : `, награда ×${fmt2(scaleReward(m.pw))}`}`] : []),
      `❤ ${bar(m.hp, m.maxHp)} ${fmt(m.hp)}/${fmt(m.maxHp)}`,
      "",
      `${c.emoji} ${p.name} (ур. ${p.level})`,
      `❤ ${bar(p.data.hp, s.maxHp)} ${fmt(p.data.hp)}/${fmt(s.maxHp)}`,
      "━━━━━━━━━━━━",
      ...log,
    ].join("\n");
    const pots = p.data.potions.small + p.data.potions.big;
    const potLeft = Math.max(0, potionLimit(b) - (b.pu ?? 0));
    return {
      text,
      photo: this.attachment(`loc_${b.loc}`),
      kb: inline([
        [
          btn.cb("🗡 Удар", this.pl({ a: "act", x: "hit" }, o), "primary"),
          btn.cb(b.cd > 0 ? `⏳ ${c.skill.name} (${b.cd})` : `💥 ${c.skill.name}`, this.pl({ a: "act", x: "skill" }, o), b.cd > 0 ? "secondary" : "positive"),
        ],
        (Object.keys(CONSUMABLES) as ConsKind[]).filter((k) => (p.data.cons?.[k] ?? 0) > 0)
          .map((k) => btn.cb(`${CONSUMABLES[k].e} ${CONSUMABLES[k].name.split(" ")[0]} ×${p.data.cons![k]}`, this.pl({ a: "act", x: k }, o))),
        [btn.cb("🤖 Автобой", this.pl({ a: "ab" }, o), "positive")],
        [
          btn.cb(`🧪 Зелье ${Math.min(pots, potLeft)}/${potionLimit(b)}`, this.pl({ a: "act", x: "potion" }, o)),
          trial
            ? btn.cb("🏁 Забрать", this.pl({ a: "act", x: "leave" }, o), "negative")
            : btn.cb(m.boss ? "🚪 Отступить" : "🏃 Бежать", this.pl({ a: "act", x: "flee" }, o), "negative"),
        ],
      ]),
    };
  }

  private battleEnd(p: Player, r: TurnResult, loc: number, o?: number, ach: AchDef[] = [], toys = 0): View {
    if (r.trial) return this.trialEnd(p, r, o, ach);
    const lines = [...r.lines, ""];
    if (r.end === "win" && r.rewards) {
      const w = r.rewards;
      lines.push("🎁 Награда:", `• +${fmt(w.xp)} ✨`, `• +${fmt(w.gold)} 🪙`, ...(w.gems ? [`• +${w.gems} 💎`] : []), ...(w.stones ? [`• +${w.stones} 🔮 камень перемен`] : []));
      if (w.item) {
        lines.push(w.itemLost
          ? `🎁 ${this.itemLine(w.item)} - сумка полна, добыча потеряна!`
          : `🎁 Добыча: ${this.itemLine(w.item)}`);
      }
      if (w.levelUps) lines.push("", `🎉 НОВЫЙ УРОВЕНЬ: ${p.level}! Здоровье восстановлено.`);
      const opened = LOCATIONS.find((l) => l.minLevel === p.level && w.levelUps);
      if (opened) lines.push(`🗺 Открыта новая земля: ${opened.emoji} ${opened.name}!`);
      if (w.levelUps && openTalentTier(p) !== null) lines.push("🌟 Доступен новый талант: «таланты».");
      if (w.levelUps && awakenOpen(p)) lines.push(`✨ ${AWAKEN_LEVEL} уровень: пробудите силу класса! «пробуждение»`);
      if (toys) lines.push(`${EVENT.token.emoji} +${toys} ёлочн${toys === 1 ? "ая игрушка" : "ые игрушки"} (ярмарка: «ёлка»)`);
      if (w.pet) {
        const pet = PETS.find((x) => x.id === w.pet);
        if (pet) lines.push(`${pet.emoji} За вами увязался питомец: ${pet.name}! (${pet.about})`);
      }
      if (w.firstBoss) {
        const land = locationById(loc);
        const ch = CHAPTERS.find((c) => c.boss === w.firstBoss);
        const next = LOCATIONS.find((l) => l.id === land.id + 1);
        lines.push("", `🏁 Глава «${land.name}» завершена!`);
        if (ch) lines.push(`📖 Открыта глава летописи: «${ch.title}»`);
        if (next) lines.push(p.level >= next.minLevel ? `🗺 Дальше: ${next.emoji} ${next.name}` : `🗺 Дальше: ${next.emoji} ${next.name} с ${next.minLevel} уровня`);
      } else if (loc !== TRIAL.id && !(p.data.bk?.[locationById(loc).boss.key])) {
        const land = locationById(loc);
        const n = bossProgress(p, land);
        lines.push(n >= BALANCE.bossAfter ? `👑 ${land.boss.emoji} ${land.boss.name} готов принять вызов. Идите, когда будете готовы.` : `👑 До босса земли: ${n}/${BALANCE.bossAfter} побед`);
      }
    } else if (r.end === "lose") {
      lines.push("Летописец записывает: «Пал, но поднимется». Отдохните или выпейте зелье.");
    }
    lines.push(...achLines(ach));
    const s = stats(p);
    lines.push("", `❤ Здоровье: ${fmt(p.data.hp)}/${fmt(s.maxHp)}`, `⚡ Энергия: ${p.data.energy}/${BALANCE.energyMax}`, `🪙 Золото: ${fmt(p.gold)}`);
    const rows: Button[][] = [];
    const drinkR = this.drinkButton(p, "map", o);
    const land = loc !== TRIAL.id ? locationById(loc) : null;
    const bossB = land && bossReady(p, land) ? btn.cb("👑 Босс", this.pl({ a: "go", l: loc, b: 1 }, o), "negative") : null;
    if (r.end !== "lose") rows.push([btn.cb("⚔ Ещё бой", this.pl({ a: "go", l: loc }, o), "primary"), ...(bossB ? [bossB] : [])]);
    else if (bossB) rows.push([bossB]);
    if (drinkR) rows.push([drinkR]);
    const row2: Button[] = [btn.cb("🗺 Карта", this.pl({ a: "map" }, o)), btn.cb("👤 Герой", this.pl({ a: "hero" }, o))];
    if (r.rewards?.item && !r.rewards.itemLost) row2.push(btn.cb("🎒 Сумка", this.pl({ a: "bag" }, o)));
    rows.push(row2);
    if (r.end === "lose") rows.push([btn.cb("🏪 Лавка", this.pl({ a: "shop" }, o))]);
    if (r.rewards?.firstBoss) {
      const i = CHAPTERS.findIndex((c) => c.boss === r.rewards!.firstBoss);
      if (i > 0) rows.push([btn.cb("📖 Читать главу", this.pl({ a: "ch", i }, o), "positive")]);
    }
    return { text: lines.join("\n"), kb: inline(rows), photo: this.attachment(`loc_${loc}`), snack: r.end === "win" ? "Победа!" : r.end === "fled" ? "Вы сбежали" : "Поражение…" };
  }

  private trialEnd(p: Player, r: TurnResult, o?: number, ach: AchDef[] = []): View {
    const t = r.trial!;
    const lines = [
      ...r.lines,
      "",
      `${TRIAL.emoji} Итог Испытания`,
      `• пройдено волн: ${t.waves}${t.best ? " - новый рекорд! 🎉" : ""}`,
      `• +${fmt(t.xp)} ✨`,
      `• +${fmt(t.gold)} 🪙`,
      ...(t.gems ? [`• +${t.gems} 💎`] : []),
      ...(t.died ? [`• при гибели уцелело ${Math.round(TRIAL.loseKeep * 100)}% копилки`] : []),
    ];
    if (t.levelUps) lines.push("", `🎉 НОВЫЙ УРОВЕНЬ: ${p.level}! Здоровье восстановлено.`);
    if (t.levelUps && openTalentTier(p) !== null) lines.push("🌟 Доступен новый талант: «таланты».");
    lines.push(...achLines(ach));
    const s = stats(p);
    lines.push("", `❤ Здоровье: ${fmt(p.data.hp)}/${fmt(s.maxHp)}`, `⚡ Энергия: ${p.data.energy}/${BALANCE.energyMax}`, `🪙 Золото: ${fmt(p.gold)}`);
    const rows: Button[][] = [[btn.cb(`${TRIAL.emoji} К башне`, this.pl({ a: "tri" }, o), "primary"), btn.cb("🗺 Карта", this.pl({ a: "map" }, o))]];
    const drink = this.drinkButton(p, "map", o);
    rows.push([btn.cb("👤 Герой", this.pl({ a: "hero" }, o)), ...(drink ? [drink] : [])]);
    return { text: lines.join("\n"), kb: inline(rows), snack: t.died ? "Испытание окончено" : `Пройдено волн: ${t.waves}` };
  }

  // ================= сумка =================

  private bag(p: Player, page: number, o?: number): View {
    const inv = [...p.data.inv].sort((a, b) => itemScore(b) - itemScore(a));
    const pages = Math.max(1, Math.ceil(inv.length / BAG_PAGE));
    page = Math.max(0, Math.min(pages - 1, Number.isFinite(page) ? page : 0));
    const slice = inv.slice(page * BAG_PAGE, page * BAG_PAGE + BAG_PAGE);
    const eq = SLOTS.map((sl) => `${SLOT_INFO[sl].emoji} ${p.data.eq[sl] ? this.itemLine(p.data.eq[sl]!) : "-"}`);
    const text = [
      `🎒 Сумка: ${inv.length}/${invMax(p)}`,
      ...(pages > 1 ? [`📄 Страница ${page + 1} из ${pages}`] : []),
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
    // в сумке есть вещи сильнее надетых - кнопка надеть всё лучшее разом
    if (!p.data.battle && bestGear(p).length) rows.push([btn.cb("⚡ Надеть лучшее", this.pl({ a: "eqB" }, o), "positive")]);
    if (!inv.length) rows.push([btn.cb("⚔ В поход", this.pl({ a: "map" }, o), "primary")]);
    return { text, kb: inline(rows) };
  }

  private itemView(p: Player, id: number, o?: number): View {
    const f = findItem(p, id);
    if (!f) return { ...this.bag(p, 0, o), snack: "Предмета уже нет в сумке." };
    const it = f.item;
    const worn = f.worn ? undefined : p.data.eq[it.slot];
    const st = itemStats(it), ws = worn ? itemStats(worn) : undefined;
    const pr = (x: Item) => (ownKind(p.cls, x) ? 1 + GEAR.profBonus : 1);
    const cmp = STAT_KEYS.map((k) => {
      const d = Math.round(st[k] * pr(it) - (ws && worn ? ws[k] * pr(worn) : 0));
      return d ? `${STAT_INFO[k].e}${d > 0 ? "+" : ""}${d}${STAT_INFO[k].pct ? "%" : ""}` : "";
    }).filter(Boolean).join(" ");
    const kind = KINDS[kindOf(it)];
    const own = ownKind(p.cls, it);
    const raw = itemStats({ ...it, ax: [], up: 0 });
    const base = STAT_KEYS.filter((k) => Math.round(raw[k]));
    const ax = it.ax ?? [];
    const rc = rerollCost(it);
    const m = upMult(it);
    const statLine = (k: StatKey, v: number) => `${STAT_INFO[k].e} ${STAT_INFO[k].name}: ${Math.round(v * m)}${STAT_INFO[k].pct ? "%" : ""}`;
    const text = [
      `${SLOT_INFO[it.slot].emoji} ${this.itemLine(it)}`,
      `🔖 Тип: ${kind.name.toLowerCase()} - ${own ? `снаряжение вашего класса, +${Math.round(GEAR.profBonus * 100)}%` : "не вашего класса"}`,
      `💠 Редкость: ${RARITIES[it.rarity].name}`,
      `📏 Уровень предмета: ${it.ilvl}`,
      `🔒 Минимальный уровень героя: ${itemRequiredLevel(it)}`,
      "",
      "Свойства:",
      ...base.map((k) => statLine(k, raw[k])),
      ...(ax.length ? ["", "✦ Доп. свойства:", ...ax.map((a) => statLine(a.k, a.v))] : []),
      ...(rc.stones ? ["", `🔮 Перековка доп. свойств: ${rc.stones} 🔮 или ${rc.gems} 💎 (у вас ${p.data.mats.stone ?? 0} 🔮)`] : []),
      "",
      ...(f.worn
        ? ["✅ Надето на героя."]
        : [`Надето сейчас: ${worn ? this.itemLine(worn) : "ничего"}`, cmp ? `Если надеть: ${cmp}` : "Разницы почти нет."]),
    ].join("\n");
    const rr: Button[] = rc.stones
      ? [
        btn.cb(`🔮 Камнем · ${rc.stones}`, this.pl({ a: "rr", i: it.id }, o), "primary"),
        btn.cb(`💎 За ${rc.gems}`, this.pl({ a: "rrG", i: it.id }, o)),
      ]
      : [];
    const rows: Button[][] = f.worn
      ? [rr, [btn.cb("◀ Перековка", this.pl({ a: "rrV" }, o)), btn.cb("🎒 Сумка", this.pl({ a: "bag" }, o))]]
      : [
        [btn.cb("✅ Надеть", this.pl({ a: "eq", i: it.id }, o), "positive"), btn.cb(`💰 Продать · ${sellPrice(it)}`, this.pl({ a: "sell", i: it.id }, o), "negative")],
        rr,
        [btn.cb("🏷 На рынок", this.pl({ a: "sl", i: it.id }, o)), btn.cb("◀ В сумку", this.pl({ a: "bag" }, o))],
      ];
    return { text, kb: inline(rows.filter((r) => r.length)) };
  }

  /** Перековка надетых вещей: список и выбор. */
  private rerollView(p: Player, o?: number): View {
    const lines = [
      "🔮 Перековка",
      "Доп. свойства вещи (✦) выпадают заново. Основные свойства и заточка остаются.",
      `🔮 Камни перемен: ${p.data.mats.stone ?? 0} (падают с мини-боссов и боссов земель)`,
      `💎 Кристаллы: ${fmt(p.gems)} (${GEAR.rerollGemsPerStone} 💎 вместо одного камня)`,
      "",
    ];
    const row: Button[] = [];
    for (const sl of Object.keys(SLOT_INFO) as Slot[]) {
      const it = p.data.eq[sl];
      if (!it) {
        lines.push(`${SLOT_INFO[sl].emoji} -`);
        continue;
      }
      const c = rerollCost(it);
      lines.push(`${SLOT_INFO[sl].emoji} ${this.itemLine(it)}`, c.stones ? `   ✦ ${(it.ax ?? []).map((a) => `${STAT_INFO[a.k].e}${a.v}${STAT_INFO[a.k].pct ? "%" : ""}`).join(" ") || "пока нет"} · ${c.stones} 🔮 / ${c.gems} 💎` : "   обычная вещь - перековывать нечего");
      if (c.stones) row.push(btn.cb(`🔮 ${SLOT_INFO[sl].emoji}`, this.pl({ a: "it", i: it.id }, o), "primary"));
    }
    lines.push("", "Вещи из сумки перековывают из их карточки (🎒 Сумка → номер вещи).");
    return { text: lines.join("\n"), kb: inline([row, [btn.cb("◀ Кузница", this.pl({ a: "forge" }, o)), btn.cb("🎒 Сумка", this.pl({ a: "bag" }, o))]].filter((r) => r.length)) };
  }

  private async doReroll(u: number, id: number, pay: "stone" | "gems", o?: number): Promise<View> {
    const { p, r } = await this.mutate(u, (p) => rerollItem(p, id, pay, this.rng));
    const v = this.itemView(p, id, o);
    const show = (ax: Affix[]) => ax.map((a) => `${STAT_INFO[a.k].e}${a.v}${STAT_INFO[a.k].pct ? "%" : ""}`).join(" ") || "нет";
    return {
      ...v,
      text: [`🔮 Перековано за ${r.cost} ${pay === "stone" ? "🔮" : "💎"}`, `Было: ${show(r.before)}`, `Стало: ${show(r.item.ax ?? [])}`, "", v.text].join("\n"),
      snack: "Свойства перекованы",
    };
  }

  private async doEquip(u: number, id: number, o?: number): Promise<View> {
    const { p, r } = await this.mutate(u, (p) => equip(p, id));
    return { ...this.bag(p, 0, o), snack: `Надето: ${r.item.name}` };
  }

  /** Экран подтверждения траты кристаллов; null - подтверждать нечего (бесплатно, нельзя или не хватает). */
  private gemConfirm(p: Player, a: string, pl: Payload, o?: number): View | null {
    let what = "", cost = 0, back: Payload = { a: "hero" };
    if (a === "refill") {
      if (passRefillsLeft(p, this.now()) > 0 || p.data.energy >= BALANCE.energyMax) return null;
      cost = BALANCE.energyRefillGems;
      what = `⚡ Восполнить энергию: ${p.data.energy} → ${BALANCE.energyMax}`;
    } else if (a === "tr") {
      if (!p.data.tal?.length) return null;
      cost = TALENT_RESET_GEMS;
      what = `♻ Сбросить все таланты (${p.data.tal.length}) и выбрать заново`;
      back = { a: "tal" };
    } else if (a === "rrG") {
      const f = findItem(p, Number(pl.i));
      if (!f) return null;
      cost = rerollCost(f.item).gems;
      if (!cost) return null;
      what = `🔮 Перековать доп. свойства: ${f.item.name}`;
      back = { a: "it", i: f.item.id };
    } else if (a === "awP") {
      const path = AWAKEN[p.cls]?.find((x) => x.id === String(pl.t));
      if (!p.data.aw || !path || p.data.aw === path.id) return null;
      cost = AWAKEN_SWAP_GEMS;
      what = `✨ Сменить путь пробуждения на «${path.name}»`;
      back = { a: "aw" };
    } else {
      return null;
    }
    if (p.gems < cost) return null; // само действие скажет, сколько не хватает
    return {
      text: [
        "💎 Подтвердите покупку",
        "",
        what,
        `Цена: ${cost} 💎`,
        `💎 У вас: ${fmt(p.gems)}`,
        `💎 Останется: ${fmt(p.gems - cost)}`,
      ].join("\n"),
      kb: inline([[
        btn.cb(`✅ Да, за ${cost} 💎`, this.pl({ ...pl, ok: 1 }, o), "positive"),
        btn.cb("✖ Отмена", this.pl(back, o), "negative"),
      ]]),
      snack: `Стоит ${cost} 💎`,
    };
  }

  /** Подарок кристаллов другу: сначала подтверждение. */
  private async gemGiftPrompt(u: number, to: number, n: number, o?: number): Promise<View> {
    if (to === u) throw new GameError("Себе дарить не нужно 🙂");
    const me = await this.store.getPlayer(u);
    if (!me) throw new GameError("Сначала создайте героя - напишите «начать».");
    const friend = await this.store.getPlayer(to);
    if (!friend) throw new GameError("У этого игрока ещё нет героя.");
    if (friend.banned) throw new GameError("Этот герой заблокирован.");
    // те же проверки, что и при самом подарке (пропуск, дневной лимит, остаток) - на копии героя
    takeGems(structuredClone(me), n, this.now());
    const k = `${Math.floor(this.now() / 1000).toString(36)}.${Math.floor(this.rng() * 2 ** 31).toString(36)}`;
    return {
      text: [
        "💎 Подтвердите подарок",
        "",
        `Кому: ${CLASSES[friend.cls]?.emoji ?? ""} ${friend.name} (ID ${friend.num ?? "?"}, ${friend.level} ур.)`,
        `Подарить: ${fmt(n)} 💎`,
        `💎 У вас: ${fmt(me.gems)}`,
        `💎 Останется: ${fmt(me.gems - n)}`,
      ].join("\n"),
      kb: inline([[
        btn.cb(`✅ Подарить ${fmt(n)} 💎`, this.pl({ a: "ggY", t: to, n, k }, o), "positive"),
        btn.cb("✖ Отмена", this.pl({ a: "ggN" }, o), "negative"),
      ]]),
      fresh: true,
    };
  }

  /** Кнопка «🧪 Выпить» вне боя: есть зелья и здоровье не полное. */
  private drinkButton(p: Player, back: string, o?: number): Button | null {
    const pots = p.data.potions.small + p.data.potions.big;
    if (p.data.battle || !pots || p.data.hp >= stats(p).maxHp) return null;
    return btn.cb(`🧪 Выпить (${pots})`, this.pl({ a: "drink", r: back }, o), "positive");
  }

  private async doDrink(u: number, kind: "small" | "big" | undefined, back: string, o?: number): Promise<View> {
    const { p, r } = await this.mutate(u, (p) => drinkPotion(p, kind));
    const snack = `${r.kind === "big" ? "⚗ Большое зелье" : "🧪 Зелье"}: +${fmt(r.heal)} ❤ (${fmt(r.hp)}/${fmt(r.max)})`;
    const view = back === "map" ? await this.mapView(p, o) : await this.hero(p, o);
    return { ...view, text: `${snack}\nОсталось зелий:\n🧪 малых: ${p.data.potions.small}\n⚗ больших: ${p.data.potions.big}\n\n${view.text}`, snack };
  }

  private async doAutoEquip(u: number, o?: number): Promise<View> {
    const { p, r } = await this.mutate(u, (p) => autoEquip(p));
    const bag = this.bag(p, 0, o);
    if (!r.changed.length) return { ...bag, snack: "Лучшее уже надето 👍" };
    const lines = [
      `⚡ Надето лучшее: сила ${fmt(r.before)} → ${fmt(r.after)} (+${fmt(r.after - r.before)})`,
      ...r.changed.map((c) => `${SLOT_INFO[c.slot].emoji} ${this.itemLine(c.item)}`),
      "",
    ];
    return { ...bag, text: [...lines, bag.text].join("\n"), snack: `Сила +${fmt(r.after - r.before)}` };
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
    const cons = (Object.keys(CONSUMABLES) as ConsKind[]).map((k) => {
      const c = CONSUMABLES[k];
      return `${c.e} ${c.name} (удар ×${String(c.mult).replace(".", ",")}, ${c.magic ? "магией" : "физический"}) - ${fmt(c.price(p.level))} 🪙, с собой ${p.data.cons?.[k] ?? 0}/${c.max}`;
    });
    const text = [
      "🏪 Лавка старого Гримса",
      `«Заходи, путник. У меня - честные цены… почти.»`,
      "",
      `🧪 Зелье лечения (+${BALANCE.potionSmall.heal * 100}% ❤) - ${BALANCE.potionSmall.price} 🪙`,
      `⚗ Большое зелье (+${BALANCE.potionBig.heal * 100}% ❤) - ${BALANCE.potionBig.price} 🪙`,
      ...cons,
      "",
      `🛒 Товар дня: оружие, броня и аксессуар, бывают 🟢 и 🔵`,
      `🎽 Снаряжение вашего класса ${p.level} ур. (обычное) - ${fmt(gp)} 🪙`,
      "",
      "⚒ Кузница - заточка за золото и перековка.",
      "🌿 Алхимик - зелья из трав дешевле.",
      "",
      `🪙 Золото: ${fmt(p.gold)}`,
      `🧪 Зелья: ${p.data.potions.small} малых, ${p.data.potions.big} больших`,
    ].join("\n");
    return {
      text,
      kb: inline([
        [btn.cb(`🧪 ×1 · ${BALANCE.potionSmall.price}`, this.pl({ a: "bp", k: "s", q: 1 }, o)), btn.cb(`🧪 ×5 · ${BALANCE.potionSmall.price * 5}`, this.pl({ a: "bp", k: "s", q: 5 }, o)), btn.cb(`⚗ · ${BALANCE.potionBig.price}`, this.pl({ a: "bp", k: "b", q: 1 }, o))],
        (Object.keys(CONSUMABLES) as ConsKind[]).map((k) => btn.cb(`${CONSUMABLES[k].e} ${CONSUMABLES[k].name.split(" ")[1] ?? ""} · ${fmt(CONSUMABLES[k].price(p.level))}`.replace(/  +/g, " "), this.pl({ a: "bc", k }, o))),
        [btn.cb("🛒 Товар дня", this.pl({ a: "stk" }, o), "positive"), btn.cb("🎽 Снаряжение", this.pl({ a: "bgV" }, o))],
        [btn.cb("⚒ Кузница", this.pl({ a: "forge" }, o), "primary"), btn.cb("🌿 Алхимик", this.pl({ a: "alch" }, o), "primary")],
      ]),
    };
  }

  /** Обычное снаряжение своего класса по слотам. */
  private gearShop(p: Player, o?: number): View {
    const gp = shopGearPrice(p.level);
    const text = [
      "🎽 Снаряжение у Гримса",
      `Обычные вещи вашего класса, ${p.level} ур. - ${fmt(gp)} 🪙 за штуку.`,
      "Вещи лучше - в «Товаре дня», в походах и в кузнице.",
      "",
      `🪙 Золото: ${fmt(p.gold)}`,
    ].join("\n");
    const b = SLOTS.map((sl) => btn.cb(`${SLOT_INFO[sl].emoji} ${SLOT_INFO[sl].name.split(" ")[0]}`, this.pl({ a: "bg", s: sl }, o)));
    return { text, kb: inline([b.slice(0, 3), b.slice(3), [btn.cb("◀ В лавку", this.pl({ a: "shop" }, o))]]) };
  }

  /** Товар дня: три вещи на сегодня (у каждого героя свои). */
  private stockView(p: Player, o?: number): View {
    const day = mskDay(this.now());
    const offers = shopStock(p, day);
    const bought = p.data.stk?.d === day ? p.data.stk.b : [];
    const lines = ["🛒 Товар дня", "«Сегодня привезли кое-что получше. Завтра будет другое.»", ""];
    const row: Button[] = [];
    offers.forEach((x, i) => {
      const own = ownKind(p.cls, x.item);
      lines.push(
        `${i + 1}. ${SLOT_INFO[x.item.slot].emoji} ${this.itemLine(x.item)}`,
        `   ${own ? "✅ для вашего класса" : "не вашего класса"} · ${bought.includes(i) ? "куплено" : `${fmt(x.price)} 🪙`}`,
      );
      if (!bought.includes(i)) row.push(btn.cb(`${i + 1} · ${fmt(x.price)}`, this.pl({ a: "bs", i }, o), "positive"));
    });
    lines.push("", `🪙 Золото: ${fmt(p.gold)}`);
    return { text: lines.join("\n"), kb: inline([row, [btn.cb("◀ В лавку", this.pl({ a: "shop" }, o)), btn.cb("🎒 Сумка", this.pl({ a: "bag" }, o))]].filter((r) => r.length)) };
  }

  private async doBuyStock(u: number, i: number, o?: number): Promise<View> {
    const day = mskDay(this.now());
    const { p, r } = await this.mutate(u, (p) => buyStock(p, day, i));
    return { ...this.itemView(p, r.id, o), snack: "Покупка в сумке!" };
  }

  private async doBuyCons(u: number, k: ConsKind, o?: number): Promise<View> {
    if (!(k in CONSUMABLES)) throw new GameError("Нет такого товара.");
    const { p, r } = await this.mutate(u, (p) => buyCons(p, k));
    return { ...this.shop(p, o), snack: `${CONSUMABLES[k].e} Куплено за ${r} 🪙` };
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
    const lines = ["⚒ Кузница Брана", "«Каждый удар молота - шаг к легенде. Или к обломкам.»", "", `🪙 Золото: ${fmt(p.gold)}`, `⛏ Руда: ${p.data.mats.ore} (для новых вещей)`, ""];
    const ups: Button[] = [];
    for (const sl of SLOTS) {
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
      const risk = c.drop ? ` ⚠ −${c.drop2 ? "1-2" : "1"}` : "";
      lines.push(`${SLOT_INFO[sl].emoji} ${this.itemLine(it)}`, `   → +${it.up + 1}: 🪙 ${fmt(c.gold)}   🎲 ${Math.round(c.chance * 100)}%${risk}`);
      ups.push(btn.cb(`${SLOT_INFO[sl].emoji} +${it.up + 1}`, this.pl({ a: "fg", s: sl }, o), "primary"));
    }
    lines.push(
      "",
      "Заточка - только за золото, +8% к свойствам за уровень.",
      "До +3 всегда удачно. Дальше шанс падает, а неудача откатывает заточку на уровень (с +7 бывает и на два).",
    );
    return {
      text: lines.join("\n"),
      kb: inline([
        ups.slice(0, 3), ups.slice(3),
        [btn.cb("🔨 Выковать", this.pl({ a: "cgV" }, o), "positive"), btn.cb("🔮 Перековка", this.pl({ a: "rrV" }, o), "primary")],
        [btn.cb("◀ В лавку", this.pl({ a: "shop" }, o)), btn.cb("⛏ Промыслы", this.pl({ a: "gather" }, o))],
      ].filter((r) => r.length)),
    };
  }

  /** Ковка новой вещи из руды. */
  private craftView(p: Player, o?: number): View {
    const gc = gearCraftCost(p);
    const text = [
      "🔨 Ковка у Брана",
      `Новая вещь вашего класса, ${p.level} ур., не ниже 🟢 необычной.`,
      `Цена: ⛏ ${gc.ore}   🪙 ${fmt(gc.gold)}`,
      "",
      `⛏ Руда: ${p.data.mats.ore}   🪙 Золото: ${fmt(p.gold)}`,
    ].join("\n");
    const b = SLOTS.map((sl) => btn.cb(`${SLOT_INFO[sl].emoji} ${SLOT_INFO[sl].name.split(" ")[0]}`, this.pl({ a: "cg", s: sl }, o)));
    return { text, kb: inline([b.slice(0, 3), b.slice(3), [btn.cb("◀ Кузница", this.pl({ a: "forge" }, o)), btn.cb("⛏ Промыслы", this.pl({ a: "gather" }, o))]]) };
  }

  private async doCraftGear(u: number, slot: Slot, o?: number): Promise<View> {
    if (!(slot in SLOT_INFO)) throw new GameError("Нет такого слота.");
    const { p, r, ach } = await this.mutate(u, (p) => craftGear(p, slot, this.rng));
    const v = this.craftView(p, o);
    return { ...v, text: [`🔨 Бран выковал: ${this.itemLine(r)}`, "Вещь в сумке.", ...achLines(ach), "", v.text].join("\n"), snack: `Готово: ${r.name}` };
  }

  private async doForge(u: number, slot: Slot, o?: number): Promise<View> {
    if (!(slot in SLOT_INFO)) throw new GameError("Нет такого слота.");
    const { p, r, ach } = await this.mutate(u, (p) => forge(p, slot, this.rng));
    const v = this.forgeView(p, o);
    return { ...v, text: ach.length ? [...achLines(ach).slice(1), "", v.text].join("\n") : v.text, snack: r.ok ? `Успех! ${r.item.name} +${r.item.up}` : r.lost ? `Неудача: заточка упала до +${r.item.up}` : "Молот соскользнул… неудача." };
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
        `🌿 Травы: ${p.data.mats.herb}`,
        `🧪 Зелья: ${p.data.potions.small} малых, ${p.data.potions.big} больших`,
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
        `⛏ Руда: ${p.data.mats.ore}`,
        `🌿 Травы: ${p.data.mats.herb}`,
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
    const { p, r } = await this.mutate(u, (p) => {
      const d = claimDaily(p, this.now());
      const toys = eventActive(this.now()) ? addToys(p, EVENT.dailyDrop) : 0;
      return { ...d, toys };
    });
    const days = Array.from({ length: 7 }, (_, i) => (i < r.streak ? "🟩" : "⬜")).join("");
    return {
      text: [
        "🎁 Дар Летописца",
        `День ${r.streak} из 7: ${days}`,
        "",
        "🎁 Награда:",
        `• +${fmt(r.gold)} 🪙`,
        ...(r.gems ? [`• +${r.gems} 💎`] : []),
        ...(r.energy ? ["• ⚡ энергия восполнена!"] : []),
        ...(r.toys ? [`• ${EVENT.token.emoji} +${r.toys}`] : []),
        "",
        r.streak < 7 ? "Заходите завтра - награда растёт. На 7-й день - кристаллы!" : "Неделя пройдена! Серия начинается заново.",
        "",
        `🪙 Золото: ${fmt(p.gold)}`,
        `💎 Кристаллы: ${fmt(p.gems)}`,
      ].join("\n"),
      kb: inline([[btn.cb("⚔ В поход", this.pl({ a: "map" }, o), "primary"), btn.cb("👤 Герой", this.pl({ a: "hero" }, o))]]),
      snack: `+${r.gold} 🪙`,
    };
  }

  private async doRefill(u: number, o?: number): Promise<View> {
    const { p, r: free } = await this.mutate(u, (p) => {
      if (passRefill(p, this.now())) return true;
      refillEnergy(p, this.now());
      return false;
    });
    return { ...(await this.hero(p, o)), snack: free ? "Энергия восполнена по пропуску ⚡" : "Энергия восполнена ⚡" };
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

  private async top(t: string, o?: number, peer = 0): Promise<View> {
    const tabs: Button[] = [
      btn.cb("⚔ Сильнейшие", this.pl({ a: "top", t: "level" }, o), t === "level" ? "primary" : "secondary"),
      btn.cb("🪙 Богачи", this.pl({ a: "top", t: "gold" }, o), t === "gold" ? "primary" : "secondary"),
    ];
    const tabs2: Button[] = [
      btn.cb("🤺 Дуэлянты", this.pl({ a: "top", t: "pvp" }, o), t === "pvp" ? "primary" : "secondary"),
      btn.cb("🏰 Гильдии", this.pl({ a: "top", t: "guild" }, o), t === "guild" ? "primary" : "secondary"),
    ];
    const tabs3: Button[] = [
      btn.cb("🏟 Арена", this.pl({ a: "top", t: "arena" }, o), t === "arena" ? "primary" : "secondary"),
      btn.cb("🏆 Сезон", this.pl({ a: "top", t: "season" }, o), t === "season" ? "primary" : "secondary"),
    ];
    const tabs4: Button[] = [
      btn.cb(`${TRIAL.emoji} Башня`, this.pl({ a: "top", t: "trial" }, o), t === "trial" ? "primary" : "secondary"),
      btn.cb("💬 Беседы", this.pl({ a: "top", t: "chats" }, o), t === "chats" ? "primary" : "secondary"),
    ];
    const medal = (i: number) => ["🥇", "🥈", "🥉"][i] ?? `${i + 1}.`;
    let lines: string[];
    if (t === "chats") {
      lines = await this.chat.ratingLines(peer >= CHAT_PEER ? peer : null);
    } else if (t === "guild") {
      const rows = await this.store.guildTop(10);
      lines = ["🏰 Сильнейшие гильдии", "", ...(rows.length ? rows.map((g, i) => `${medal(i)} ${g.name}\n      ⭐ ур. ${g.level}   👥 ${g.members}   💪 ${fmt(g.power)}`) : ["Гильдий пока нет - станьте первым!"])];
    } else {
      const by = (["gold", "pvp", "arena", "season", "trial"].includes(t) ? t : "level") as TopBy;
      const rows = await this.store.top(by, 10);
      const title = {
        gold: "🪙 Богачи Эльтара", pvp: "🤺 Лучшие дуэлянты", arena: "🏟 Арена: рейтинг",
        season: `🏆 Сезон «${seasonName(seasonId(this.now()))}»`, level: "⚔ Сильнейшие герои",
        trial: `${TRIAL.emoji} Башня Испытаний: рекорды`,
      }[by];
      lines = [title, "", ...(rows.length ? rows.map((r, i) => {
        const v = by === "gold" ? `${fmt(r.gold)} 🪙` : by === "pvp" ? `${r.pvp} побед` : by === "arena" ? `⭐ ${r.arena}` : by === "season" ? `${fmt(r.sp ?? 0)} очк.` : by === "trial" ? `${r.trb ?? 0} волн` : `${r.level} ур.`;
        const tt = r.title ? titleText(r.title) : null;
        return `${medal(i)} ${CLASSES[r.cls]?.emoji ?? ""} ${mention(r.id, r.name)} #${r.num ?? "?"}${tt ? ` «${tt}»` : ""} - ${v}`;
      }) : ["Пока пусто."])];
      if (by === "season") lines.push("", "Сезон - календарный месяц. Десятка лучших получает 💎 и сезонный титул.", "Очки: победы, боссы, задания, арена, мировой босс.");
    }
    return { text: lines.join("\n"), kb: inline([tabs, tabs2, tabs3, tabs4]) };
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
      `🏰 ${g.name}`,
      `⭐ Уровень: ${g.level}`,
      `👥 Участников: ${g.members_count}/${cap}`,
      `💪 Сила: ${fmt(g.power)}`,
      `💰 Казна: ${fmt(g.treasury)} 🪙`,
      `📈 Бонус: +${Math.round(guildBonus(g.level) * 100)}% золота и опыта`,
      g.level < BALANCE.guildMaxLevel ? `Улучшение до ${g.level + 1} ур.: ${fmt(upCost)} 🪙 из казны` : "Максимальный уровень!",
      "",
      "Состав:",
      ...g.members.map((m, i) => `${i + 1}. ${CLASSES[m.cls]?.emoji ?? ""} ${mention(m.id, m.name)} - ${m.level} ур.${m.id === g.leader ? " 👑" : ""}`),
    ];
    if (isLeader) lines.push("", "Лидеру: «гильдия выгнать @ник» или ссылкой.");
    const rows: Button[][] = [[btn.cb("💰 +100", this.pl({ a: "gd", s: 100 }, o)), btn.cb("💰 +1000", this.pl({ a: "gd", s: 1000 }, o))]];
    if (isLeader && g.level < BALANCE.guildMaxLevel) rows.push([btn.cb(`⬆ Улучшить · ${fmt(upCost)}`, this.pl({ a: "gu" }, o), "positive")]);
    rows.push([btn.cb("🐉 Страж", this.pl({ a: "gb" }, o), "primary"), btn.cb("⚔ Война гильдий", this.pl({ a: "gw" }, o))]);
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
    const inChat = peer >= CHAT_PEER;
    if (sub === "беседа") {
      if (!inChat) throw new GameError("Эту команду пишут в беседе гильдии: «/гильдия беседа».");
      const g = await this.store.guildBind(u, peer);
      return { text: `🏰 Беседа стала домом гильдии «${g.name}»!\nСюда будут приходить новости гильдии, а новички смогут вступить командой «/гильдия вступить».` };
    }
    if (sub === "вступить") {
      let name = arg;
      if (!name && inChat) name = (await this.store.guildByPeer(peer))?.name ?? "";
      if (!name) throw new GameError("Укажите название: «гильдия вступить Название».");
      const g = await this.store.guildJoin(u, name, BALANCE.guildBaseCap, BALANCE.guildCapPerLevel);
      await this.guildNews(g.peer_id, `🏰 В гильдию «${g.name}» вступает ${mention(u, p.name)} (${CLASSES[p.cls].emoji} ${p.level} ур.)!`, inChat ? peer : 0);
      return { text: `🏰 Добро пожаловать в «${g.name}»!` };
    }
    if (!sub && inChat) {
      const bound = await this.store.guildByPeer(peer);
      if (bound && p.guild_id !== bound.id) {
        const info = await this.store.guildInfo(bound.id);
        if (info) {
          return {
            text: [
              `🏰 Беседа гильдии «${info.name}»`,
              `⭐ Уровень: ${info.level}`,
              `👥 Участников: ${info.members_count}`,
              `💪 Сила: ${fmt(info.power)}`,
              `📈 Бонус: +${Math.round(guildBonus(info.level) * 100)}% золота и опыта`,
              "",
              p.guild_id ? "Вы состоите в другой гильдии." : "Вступить: «/гильдия вступить».",
            ].join("\n"),
          };
        }
      }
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
    if (p.guild_id) {
      const g = await this.store.guildInfo(p.guild_id).catch(() => null);
      if (g) await this.guildNews(g.peer_id, `🏰 Гильдия «${g.name}» достигла ${r.level} уровня! Бонус: +${Math.round(guildBonus(r.level) * 100)}% золота и опыта.`);
    }
    return { ...(await this.guildView(p, o)), snack: `Гильдия достигла ${r.level} уровня!` };
  }

  /** Новость в беседу гильдии (если привязана и это не та же беседа, где и так ответим). */
  private async guildNews(peer: number | null | undefined, text: string, skip = 0): Promise<void> {
    if (!peer || peer === skip) return;
    await this.vk.call("messages.send", { peer_id: peer, random_id: Math.floor(Math.random() * 2e9), message: text, disable_mentions: 1 })
      .catch((e) => console.error("guildNews", e));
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
    // в личке: «дуэль 12» или «дуэль 12 100» - вызов по игровому ID, ответ приходит вызванному в личку
    if (m.peer_id < CHAT_PEER) {
      const hasRef = !!(m.reply_message?.from_id || m.fwd_messages?.[0]?.from_id);
      const target = await this.resolveTarget(m, hasRef ? "" : rest[0] ?? "");
      if (!target) throw new GameError("Кого вызываем? «дуэль 12» - вызов игроку с ID 12, «дуэль 12 100» - со ставкой 100 🪙. ID - в профиле игрока.");
      const stakeArg = hasRef ? rest[0] : rest[1];
      if (stakeArg !== undefined && !/^\d{1,6}$/.test(stakeArg)) throw new GameError("Ставка - число, например «дуэль 12 100».");
      const me = await this.store.getPlayer(u);
      if (!me) return this.welcome(u);
      return stakeArg === undefined ? this.duelPick(me, target) : this.duelInvite(u, target, Number(stakeArg));
    }
    let target = m.reply_message?.from_id ?? m.fwd_messages?.[0]?.from_id ?? 0;
    const restText = rest.join(" ");
    if (!target) target = parseMention(restText) ?? 0;
    const stakeStr = rest.find((w) => /^\d+$/.test(w));
    const stake = stakeStr ? parseInt(stakeStr, 10) : 0;
    if (!target || target < 0) {
      throw new GameError("Кого вызываем? Ответьте на сообщение игрока: «дуэль 100» - или «дуэль @ник 100».");
    }
    if (target === u) throw new GameError("Сразиться с собой - это к философам.");
    const [me, foe] = await Promise.all([this.store.getPlayer(u), this.store.getPlayer(target)]);
    if (!me) return this.welcome(u, m.peer_id >= CHAT_PEER ? u : undefined);
    if (stake < 0 || (stake > BALANCE.duelMaxStake && !free(me))) throw new GameError(`Ставка - до ${fmt(BALANCE.duelMaxStake)} 🪙.`);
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
    // в личке ВК-страницы не раскрываем: только герой и ID
    const dm = d.peer_id < CHAT_PEER;
    const nm = (p: Player) => dm ? who(p) : mention(p.id, p.name);
    const tell = (id: number, v: View) => dm ? this.send(id, v).catch((e) => console.error("duel tell", e)) : Promise.resolve();
    if (!accept) {
      await tell(a.id, { text: `✖ ${who(b)} отказывается от дуэли.` });
      return { text: `✖ ${nm(b)} отказывается от дуэли с ${nm(a)}.`, snack: "Вызов отклонён", ...(dm ? { kb: NO_KB } : {}) };
    }
    if (d.stake > 0 && (a.gold < d.stake || b.gold < d.stake)) {
      const text = `💸 Дуэль сорвалась: у кого-то из бойцов нет ${fmt(d.stake)} 🪙 для ставки.`;
      await tell(a.id, { text });
      return { text, snack: "Не хватает золота", ...(dm ? { kb: NO_KB } : {}) };
    }
    const sim = duelSim(a, b, this.rng);
    const win = sim.winner === 0 ? a : b;
    const lose = sim.winner === 0 ? b : a;
    let paid = d.stake === 0;
    if (d.stake > 0) paid = await this.store.transfer(lose.id, win.id, d.stake);
    await this.mutate(win.id, (p) => { p.pvp++; });
    await this.mutate(lose.id, (p) => { p.data.pvpL++; });
    const log = sim.log.length > 8 ? [...sim.log.slice(0, 3), "…", ...sim.log.slice(-4)] : sim.log;
    const text = [
      `⚔ Дуэль: ${nm(a)} против ${nm(b)}`,
      "━━━━━━━━━━━━",
      ...log,
      "━━━━━━━━━━━━",
      `🏆 Победа за ${nm(win)}!${d.stake ? paid ? ` Забирает ${fmt(d.stake)} 🪙` : " (ставку проигравший уже потратил)" : ""}`,
    ].join("\n");
    if (!dm) return { text, snack: "Дуэль сыграна!" };
    const again = (foe: Player) => inline([[btn.cb("🔁 Реванш", { a: "dlS", t: foe.id }, "negative"), btn.cb("👤 Профиль", { a: "pmP", t: foe.id })]]);
    await tell(a.id, { text, kb: again(b) });
    return { text, kb: again(a), snack: win.id === u ? "Победа!" : "Поражение" };
  }

  // ---------- дуэли в личке: по игровому ID ----------

  /** Выбор друга для вызова. */
  private async duelFriends(me: Player): Promise<View> {
    const friends = (await Promise.all((me.data.fr ?? []).map((id) => this.store.getPlayer(id).catch(() => null))))
      .filter((x): x is Player => !!x && !x.banned).sort((x, y) => y.level - x.level).slice(0, 8);
    const rows: Button[][] = [];
    for (let i = 0; i < friends.length; i += 2) rows.push(friends.slice(i, i + 2).map((f) => btn.cb(`🤺 ${f.name}`.slice(0, 40), { a: "dlS", t: f.id })));
    return {
      text: [
        "🤺 Дуэль",
        "",
        "Бой один на один, проходит сразу, энергию не тратит. Ставку проигравший отдаёт победителю.",
        `Вызов ждёт ответа ${DUEL_DM.ttlMin} минут, в день можно бросить ${DUEL_DM.perDay} вызовов.`,
        "",
        friends.length ? "Кого из друзей вызываем?" : "Друзей пока нет.",
        "Любого игрока: «дуэль 12» или «дуэль 12 100», где 12 - ID из профиля, 100 - ставка.",
      ].join("\n"),
      kb: inline([...rows, [btn.cb("⬅ Состязания", { a: "cat", c: "pvp" })]]),
    };
  }

  /** Выбор ставки перед вызовом. */
  private async duelPick(me: Player, target: number): Promise<View> {
    if (target === me.id) throw new GameError("Сразиться с собой - это к философам.");
    const foe = await this.store.getPlayer(target);
    if (!foe) throw new GameError("У этого игрока ещё нет героя.");
    const stakes = DUEL_DM.stakes.filter((x) => x <= me.gold && x <= foe.gold);
    const bt = (x: number) => btn.cb(x ? `${fmt(x)} 🪙` : "Без ставки", { a: "dlI", t: target, s: x }, x ? "secondary" : "primary");
    const rows: Button[][] = [];
    for (let i = 0; i < stakes.length; i += 3) rows.push(stakes.slice(i, i + 3).map(bt));
    return {
      text: [
        `🤺 Вызов на дуэль: ${who(foe)}`,
        `💪 Ваша сила: ${fmt(power(me))}`,
        `💪 Сила соперника: ${fmt(power(foe))}`,
        "",
        `🪙 У вас: ${fmt(me.gold)}`,
        "Выберите ставку: проигравший отдаёт её победителю.",
        `Своя сумма: «дуэль ${foe.num ?? foe.id} 250».`,
      ].join("\n"),
      kb: inline(rows),
    };
  }

  private async duelInvite(u: number, target: number, stake: number): Promise<View> {
    if (target === u) throw new GameError("Сразиться с собой - это к философам.");
    const foe = await this.store.getPlayer(target);
    const meNow = await this.store.getPlayer(u);
    if (!Number.isInteger(stake) || stake < 0 || (stake > BALANCE.duelMaxStake && !(meNow && free(meNow)))) throw new GameError(`Ставка - до ${fmt(BALANCE.duelMaxStake)} 🪙.`);
    if (!foe) throw new GameError("У этого игрока ещё нет героя.");
    if (foe.banned) throw new GameError("Этот герой заблокирован.");
    if (foe.data.blk?.includes(u)) throw new GameError("Этот игрок не принимает от вас вызовы.");
    if (foe.gold < stake) throw new GameError(`У соперника нет ${fmt(stake)} 🪙 для такой ставки.`);
    const day = mskDay(this.now());
    const { p: me } = await this.mutate(u, (p) => {
      if (p.gold < stake) throw new GameError("У вас нет столько золота для ставки.");
      const dl = p.data.dl && p.data.dl.d === day ? p.data.dl : { d: day, n: 0 };
      if (dl.n >= DUEL_DM.perDay && !free(p)) throw new GameError(`На сегодня вызовов хватит: ${DUEL_DM.perDay} в день.`);
      p.data.dl = { d: day, n: dl.n + 1 };
    });
    const d = await this.store.duelCreate(target, u, target, stake);
    try {
      await this.send(target, {
        text: [
          `🤺 Вас вызывает на дуэль ${who(me)}!`,
          `💪 Сила соперника: ${fmt(power(me))}`,
          `💪 Ваша сила: ${fmt(power(foe))}`,
          stake ? `🪙 Ставка: ${fmt(stake)} (проигравший отдаёт победителю)` : "Бой за честь, без ставки.",
          "",
          `Бой проходит сразу и энергию не тратит. Вызов ждёт ${DUEL_DM.ttlMin} минут.`,
        ].join("\n"),
        kb: inline([
          [btn.cb("⚔ Принять", { a: "duelA", d: d.id }, "positive"), btn.cb("✖ Отказаться", { a: "duelD", d: d.id }, "negative")],
          [btn.cb("👤 Профиль", { a: "pmP", t: u }), btn.cb("🚫 Блок", { a: "pmB", t: u })],
        ]),
      });
    } catch (e) {
      console.error("duel invite", e);
      await this.store.duelCancel(d.id, u).catch(() => {});
      await this.mutate(u, (p) => { if (p.data.dl && p.data.dl.n > 0) p.data.dl.n--; }).catch(() => {});
      throw new GameError("Вызов не дошёл: игрок закрыл сообщения от бота.");
    }
    return {
      text: [
        `🤺 Вызов отправлен: ${who(foe)}`,
        stake ? `Ставка: ${fmt(stake)} 🪙` : "Без ставки.",
        `Ждём ответа ${DUEL_DM.ttlMin} минут. Итог боя придёт сюда.`,
      ].join("\n"),
      kb: inline([[btn.cb("✖ Отозвать вызов", { a: "dlC", d: d.id }, "negative")]]),
      snack: "Вызов отправлен",
    };
  }

  private async duelCancel(u: number, id: number): Promise<View> {
    const d = await this.store.duelCancel(id, u);
    const me = await this.store.getPlayer(u);
    if (me) await this.send(d.target, { text: `🤺 ${who(me)} отозвал вызов на дуэль.` }).catch(() => {});
    return { text: "✖ Вызов отозван.", kb: NO_KB, snack: "Вызов отозван" };
  }

  // ================= прочее =================

  private async rename(u: number, name: string): Promise<View> {
    name = name.trim().replace(/\s+/g, " ");
    if (!NAME_RE.test(name)) throw new GameError("Имя: 3-20 символов - буквы, цифры, пробел, дефис. Пример: «ник Арвен».");
    const { p, r: cost } = await this.mutate(u, (p) => {
      // ник сразу после создания и первая смена имени - бесплатно, с пропуском «Лорд» и выше - ещё раз в месяц
      const first = !!p.data.askName;
      const cost = first || !p.data.renamed || passRename(p, this.now()) ? 0 : BALANCE.renameCost;
      if (p.gold < cost) throw new GameError(`Смена имени стоит ${BALANCE.renameCost} 🪙.`);
      p.gold -= cost;
      p.name = name;
      if (first) delete p.data.askName;
      else p.data.renamed = true;
      return cost;
    });
    return { text: `✏ Летописец переписал страницу: теперь вы - ${p.name}.${cost ? ` (−${cost} 🪙)` : " Смена имени бесплатно."}` };
  }

  private async isAdminUser(u: number): Promise<boolean> {
    return this.admins.has(u) || (await this.store.isAdmin(u).catch(() => false));
  }

  /** Справка с вкладками: игра, беседы, админ (только для админов игры). */
  private help(o?: number, tab = "game", admin = false, owner = false): View {
    const tabs: [string, string][] = [
      ["game", "⚔ Игра"], ["dev", "🌟 Развитие"], ["soc", "👥 Общение"], ["chat", "💬 Беседы"],
      ...(admin ? [["adm", "🛠 Админ"] as [string, string]] : []),
    ];
    const t = tabs.some(([k]) => k === tab) ? tab : "game";
    let text: string;
    if (t === "chat") {
      text = this.chat.help().text;
    } else if (t === "adm") {
      text = [
        "🛠 Команды админа (в личке с ботом)",
        "",
        "📊 Сведения",
        "• adm - статистика игры",
        "• adm-сводка - сводка за сутки (сама приходит каждое утро после 9:00)",
        "• adm-find имя - найти героя",
        "• adm-errors - последние ошибки бота",
        "",
        "👤 Игроки",
        "• adm-give ID золото [кристаллы] - выдать (можно с минусом)",
        "• adm-ban ID - заблокировать героя",
        "• adm-unban ID - разблокировать",
        "• adm-реферал 2 1 - ID 2 пригласил ID 1 (награды сразу, если уже 5 ур.)",
        "• adm-номер 5 3 - сменить игроку ID 5 номер на 3 (только свободный)",
        ...(owner ? ["• adm-безлимит 1 вкл/выкл - снять или вернуть лимиты (только владелец)"] : []),
        "",
        "📣 Игра",
        "• adm-рассылка текст - сообщение всем (предпросмотр и подтверждение)",
        "• adm-boss - вызвать мирового босса сейчас",
        "• adm-tick - прогнать расписание",
        "",
        "ID: игровой ID, id ВК, @упоминание или перешлите сообщение игрока.",
      ].join("\n");
    } else if (t === "dev") {
      text = [
        "🌟 Развитие и снаряжение",
        "",
        "🌟 Герой",
        "• таланты - выбор каждые 5 уровней",
        "• питомцы - бонусы от зверей",
        "• достижения - награды за подвиги",
        "• титулы - звание рядом с именем («титул 3»)",
        `• пробуждение - путь класса с ${AWAKEN_LEVEL} уровня`,
        "• бестиарий - изучай чудищ, получай бонусы",
        "• летопись - сюжет, главы за боссов земель",
        "",
        "🎒 Вещи",
        "• сумка - вещи и «⚡ Надеть лучшее»",
        "• лавка - зелья, ножи и свитки, товар дня",
        "• кузница - заточка за золото, ковка из руды, перековка свойств",
        "• алхимик - зелья из трав",
        "• рынок - торговля вещами между игроками",
        "• промыслы - руда и травы по таймеру",
        "",
        "💳 Пропуск",
        "• пропуск - подписка VK Донат",
        "• подарок - подарок дня по пропуску",
        "• энергия - восполнить за 💎",
      ].join("\n");
    } else if (t === "soc") {
      text = [
        "👥 Общение и гильдии",
        "",
        "✉ Друзья (12 - ID игрока)",
        "• друзья - список и заявки",
        "• лс 12 текст - письмо",
        "• дружить 12 - заявка в друзья",
        "• блок 12 / разблок 12 - письма, заявки и вызовы",
        "• профиль 12 - чужой профиль",
        "• подарить 12 - подарок дня, «подарить 12 50» - кристаллы",
        "• перевести 12 500 - золото (с 10 ур., комиссия 5%, в день: уровень × 200)",
        "• пригласить - ссылка и награды за друзей",
        "• карточка - герой картинкой",
        ...(owner ? ["• фонд - ваша комиссия (видно только вам)", "• фонд вывести 1000", "• фонд выдать 12 500"] : []),
        "",
        "🏰 Гильдии",
        "• гильдия - ваша гильдия",
        "• гильдия создать Имя",
        "• гильдия вступить Имя",
        "• гильдия покинуть",
        "• страж - недельный босс гильдии",
        "• война - недельный рейтинг гильдий",
        "• /гильдия беседа - сделать беседу домом гильдии (лидер)",
        "",
        "⚙ Прочее",
        `• ник Новое имя - первый раз бесплатно, потом ${BALANCE.renameCost} 🪙`,
        "• уведомления вкл / выкл - напоминания",
      ].join("\n");
    } else {
      text = [
        `📜 ${GAME_NAME}: команды`,
        "",
        "⚔ Приключения",
        "• поход - карта и бои (10 земель, уровни до 1000)",
        `• испытание - башня с волнами врагов, ${TRIAL.perDay} попытки в день`,
        "• герой - профиль и игровой ID",
        "• зелье - выпить вне боя",
        `• в бою: до ${BALANCE.potionLimit.mob} зелий, с мини-боссом ${BALANCE.potionLimit.elite}, с боссом ${BALANCE.potionLimit.boss}, в башне ${BALANCE.potionLimit.trialWave} на волну`,
        `• босс земли - по кнопке «👑 Босс» после ${BALANCE.bossAfter} побед в земле, победа завершает главу`,
        "• задания - три задания дня",
        "• дар - награда дня, серия 7 дней",
        `• босс - мировой босс для всех (−${WB.energy} ⚡ за атаку)`,
        "• охоты - история мировых боссов: бойцы, урон, награды",
        ...(eventActive(this.now()) ? [`• ёлка - ${EVENT.name}: игрушки и ярмарка`] : []),
        "",
        "🏆 Состязания",
        `• арена - бой с отражением игрока, ${ARENA.perDay} в день`,
        "• дуэль 12 100 - вызов игроку с ID 12 со ставкой",
        "• таверна, «кости 100» - игра на золото",
        "• топ - рейтинги и сезон месяца",
        "",
        "👥 В беседах",
        "• /подземелье - поход группой 2-4 героя",
        "• /турнир 100 - сетка дуэлей 4-8 героев",
        "• /дуэль 100 - ответом на сообщение игрока",
        "• /меню - кнопки беседы, /герой - карточка героя",
        "• походы, сумка, лавка, босс - только здесь, в личке",
        "",
        "Остальное - во вкладках ниже.",
      ].join("\n");
    }
    const tb = (k: string, label: string) => btn.cb(label, this.pl({ a: "help", t: k }, o), k === t ? "primary" : "secondary");
    return {
      text,
      kb: inline([
        tabs.slice(0, 3).map(([k, l]) => tb(k, l)),
        tabs.slice(3).map(([k, l]) => tb(k, l)),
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

  private async publicProfile(id: number, o?: number, viewer?: Player | null): Promise<View> {
    const raw = await this.store.getPlayer(id);
    if (!raw) throw new GameError("У этого игрока ещё нет героя.");
    const p = await this.look(raw);
    const s = stats(p);
    const c = CLASSES[p.cls];
    const d = p.data;
    const rank = await this.store.rank(p.id).catch(() => 0);
    const guild = p.guild_id ? await this.store.guildInfo(p.guild_id).catch(() => null) : null;
    const eq = SLOTS.map((sl) => `${SLOT_INFO[sl].emoji} ${d.eq[sl] ? this.itemLine(d.eq[sl]!) : "-"}`);
    const title = titleOf(p);
    const pet = PETS.find((x) => x.id === d.pet && d.pets?.includes(x.id));
    const lines = [
      `${c.emoji} ${mention(p.id, p.name)}`,
      `${c.name}, ${p.level} уровень`,
      ...(title ? [`🎖 Титул: «${title}»`] : []),
      `🆔 ID: ${p.num ?? "?"}`,
      ...(p.banned ? ["⛔ Герой заблокирован"] : []),
      "",
      "📊 Характеристики",
      ...this.statLines(s, p.cls),
      `💪 Сила героя: ${fmt(power(p))}${rank ? ` (место в топе: ${rank})` : ""}`,
      "",
      "🎽 Снаряжение",
      ...eq,
      "",
      "🌍 Положение",
      `🏰 Гильдия: ${guild ? `${guild.name} (ур. ${guild.level})` : "нет"}`,
      ...(pet ? [`🐾 Питомец: ${pet.emoji} ${pet.name}`] : []),
      `🏟 Арена: ⭐ ${arenaRating(p)}`,
      "",
      "📜 Подвиги",
      `🏆 Побед в походах: ${fmt(d.wins)}`,
      `👑 Боссов повержено: ${d.bosses}`,
      `🤺 Дуэлей выиграно: ${p.pvp}`,
      `🏅 Достижений: ${(d.ach ?? []).length}/${ACHIEVEMENTS.length}`,
    ];
    return {
      text: lines.join("\n"),
      kb: inline([
        ...(o === undefined && viewer ? [this.social.profileButtons(viewer, p)] : []),
        [btn.cb("👤 Мой герой", this.pl({ a: "hero" }, o))],
      ].filter((r) => r.length)),
      photo: this.attachment(`cls_${p.cls}`),
    };
  }

  private async admin(m: IncomingMessage, cmd: string): Promise<View> {
    const parts = cmd.split(/\s+/);
    const op = parts[0];
    if (op === "adm" || op === "admin" || op === "adm-stat") {
      const s = await this.store.stats();
      const n = (k: string) => fmt(Number(s[k] ?? 0));
      const ret = Number(s.ret_base ?? 0) ? `${Math.round((Number(s.ret_d1) / Number(s.ret_base)) * 100)}% (${n("ret_d1")} из ${n("ret_base")})` : "мало данных";
      const wb = await this.store.wbState(0).catch(() => null);
      return {
        text: [
          "🛠 Статистика",
          "",
          "👥 Герои",
          `• всего: ${n("players")}`,
          `• новых за день: ${n("new_day")}`,
          `• новых за неделю: ${n("new_week")}`,
          "",
          "📈 Активность",
          `• за день: ${n("active_day")}`,
          `• за неделю: ${n("active_week")}`,
          `• за месяц: ${n("active_month")}`,
          `• вернулись на следующий день: ${ret}`,
          "",
          "🌍 Мир",
          `• гильдий: ${n("guilds")}`,
          `• лотов на рынке: ${n("lots")}`,
          `• приглашений: ${n("referrals")}`,
          `• золота у всех: ${n("gold_total")} 🪙`,
          `• макс. уровень: ${n("max_level")}`,
          `• 🐲 босс: ${wb ? `${wb.name} - ${wb.active ? `${Math.round((wb.hp / wb.max_hp) * 100)}%` : wb.killed ? "повержен" : "ушёл"}` : "ещё не было"}`,
          `• ⚠ ошибок за сутки: ${n("errors_day")}`,
          "",
          "Все команды: «команды» → вкладка «🛠 Админ».",
        ].join("\n"),
      };
    }
    if (op === "adm-find") {
      const q = parts.slice(1).join(" ").trim();
      if (q.length < 2) return { text: "Напишите хотя бы 2 буквы имени: «adm-find Арвен»." };
      const rows = await this.store.find(q, 10);
      if (!rows.length) return { text: "Никого не нашёл." };
      return { text: ["🔎 Найдено:", ...rows.map((r) => `#${r.num} ${CLASSES[r.cls]?.emoji ?? ""} ${mention(r.id, r.name)}${r.banned ? " ⛔" : ""}\n      ${r.level} ур.   id${r.id}`)].join("\n") };
    }
    if (op === "adm-errors") {
      const rows = await this.store.errors(10);
      if (!rows.length) return { text: "Ошибок нет 🙂" };
      return { text: ["⚠ Последние ошибки:", ...rows.map((r) => `🕒 ${new Date(r.at).toLocaleString("ru-RU", { timeZone: "Europe/Moscow" })}\n📍 ${r.place}\n${r.msg.slice(0, 300)}`)].join("\n\n").slice(0, 4000) };
    }
    if (op === "adm-boss") {
      const r = await maybeSpawn({ store: this.store, vk: this.vk, rng: this.rng, now: this.now }, true);
      return { text: r ?? "Босс уже на поле (или его нельзя вызвать) - «босс»." };
    }
    if (op === "adm-tick") {
      return { text: `⏱ Расписание:\n${await this.tick()}` };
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
    if (op === "adm-сводка" || op === "adm-report") {
      return { text: await this.dailyReport() };
    }
    if (op === "adm-рассылка" || op === "adm-broadcast") {
      // текст - как написан (регистр и переносы), без самой команды
      const raw = (m.text ?? "").replace(/^\[(club|public)\d+\|[^\]]*\]\s*[,:]?\s*/i, "").replace(/^[\/!]\s*/, "").trim();
      const body = raw.slice(raw.split(/\s+/)[0].length).trim();
      if (!body) return { text: "Напишите текст рассылки: «adm-рассылка Текст сообщения». Можно в несколько строк." };
      if (body.length > 4000) return { text: "Слишком длинно: не больше 4000 символов." };
      const ids = await this.store.broadcastIds();
      const k = `${Math.floor(this.now() / 1000).toString(36)}.${Math.floor(this.rng() * 2 ** 31).toString(36)}`;
      await this.store.kvSet("bc_pending", JSON.stringify({ by: m.from_id, k, text: body }));
      return {
        text: [`📣 Рассылка: получат ${ids.length} игроков. Так будет выглядеть сообщение:`, "", "────────", body, "────────", "", "Отправить?"].join("\n"),
        kb: inline([[btn.cb(`✅ Разослать (${ids.length})`, { a: "bcY", k }, "positive"), btn.cb("✖ Отмена", { a: "bcN" }, "negative")]]),
      };
    }
    if (op === "adm-реферал" || op === "adm-ref") {
      const args = parts.slice(1);
      if (args.length < 2) return { text: "Кого и кто пригласил: «adm-реферал 2 1» - игрок с ID 2 приглашён игроком с ID 1." };
      const [inv, by] = await Promise.all([this.resolveTarget(m, args[0]), this.resolveTarget(m, args[1])]);
      if (!inv || !by) return { text: "Не нашёл игроков. Пример: «adm-реферал 2 1»." };
      if (inv === by) return { text: "Сам себя пригласить не может." };
      return { text: await this.adminReferral(inv, by) };
    }
    if (op === "adm-безлимит" || op === "adm-nolimit") {
      if (!(await this.treasury.isOwner(m.from_id))) return { text: "Эта команда только для владельца бота." };
      const args = parts.slice(1);
      const target = await this.resolveTarget(m, args[0] ?? "");
      const mode = (args[1] ?? "").toLowerCase();
      if (!target || !["вкл", "выкл"].includes(mode)) return { text: "Кому и как: «adm-безлимит 1 вкл» или «adm-безлимит 1 выкл»." };
      const { p } = await this.mutate(target, (p) => {
        if (mode === "вкл") p.data.nl = true;
        else delete p.data.nl;
      });
      return { text: `${mode === "вкл" ? "♾ Без лимитов" : "Лимиты снова действуют"}: ${p.name} (ID ${p.num ?? "?"}).` };
    }
    if (op === "adm-номер" || op === "adm-num") {
      const args = parts.slice(1);
      const target = await this.resolveTarget(m, args[0] ?? "");
      const num = parseInt(args[1] ?? "", 10);
      if (!target || !(num > 0)) return { text: "Кому и какой номер: «adm-номер 5 3» - игроку с ID 5 поставить ID 3." };
      try {
        const r = await this.store.adminNum(target, num);
        if (!r) return { text: "У этого игрока нет героя." };
        if (r.old !== r.num) await sendTo(this.vk, this.store, [target], `🆔 Ваш номер героя теперь №${r.num}. Прогресс, золото и вещи на месте, изменился только номер.`);
        return { text: `Готово: №${r.old} → №${r.num}. Игроку отправлено уведомление.` };
      } catch (e) {
        if (e instanceof DbError && e.code === "NUM_TAKEN") return { text: `Номер ${num} уже занят.` };
        throw e;
      }
    }
    // цель из ответа/пересылки - тогда все числа после команды это суммы; иначе первое слово цель
    const byRef = !!(m.reply_message?.from_id ?? m.fwd_messages?.[0]?.from_id);
    const args = parts.slice(1);
    const id = await this.resolveTarget(m, byRef ? "" : (args[0] ?? ""));
    if (!id) return { text: "Не понял, кому. Укажите игровой ID, id ВК, @упоминание или перешлите сообщение игрока." };
    const nums = (byRef ? args : args.slice(1)).map((x) => parseInt(x, 10)).filter((n) => !Number.isNaN(n));
    if (op === "adm-give") {
      const r = await this.store.adminGive(id, nums[0] ?? 0, nums[1] ?? 0);
      return { text: r ? `Готово:\n🪙 Золото: ${fmt(r.gold)}\n💎 Кристаллы: ${fmt(r.gems)}` : "У этого игрока нет героя." };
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
    this.store.logError("bot", String((e as Error)?.stack ?? e)).catch(() => {});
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
    if (v.clearKb && v.pre) {
      const msg = { ...base, random_id: base.random_id + 50, message: v.pre.slice(0, 4000) };
      try {
        await this.vk.call("messages.send", { ...msg, keyboard: HIDE_KB });
      } catch (e) {
        console.error("hide keyboard", e);
        await this.vk.call("messages.send", msg);
      }
      preSent = true;
    }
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
const PARTY_WORDS = new Set(["подземелье", "данж", "турнир"]);

/** Текст титула по коду (без проверки, что он получен - код берётся из data героя). */
export function titleText(code: string): string | null {
  if (code.startsWith("s")) return seasonTitle(code.slice(1));
  if (code.startsWith("x:")) return EXTRA_TITLES[code.slice(2)] ?? null;
  return ACHIEVEMENTS.find((a) => a.id === code)?.title ?? null;
}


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
