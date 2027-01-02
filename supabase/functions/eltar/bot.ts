// Бот: разбор сообщений и нажатий, экраны, отправка в ВК.
// Нажатия callback-кнопок (message_event) правят то же сообщение на месте - бой, сумка, лавка
// не засоряют чат. Payload кнопок проверяется: пользователь может подменить его вручную.

import { wallName } from "./autopost.ts";
import { Chest, chestGive } from "./chest.ts";
import { ChatRoad } from "./chatroad.ts";
import { Secret } from "./secret.ts";
import { League } from "./league.ts";
import { Lamps } from "./lamps.ts";
import { legible, levelCard, seasonCard, seasonWinCard } from "./letopis.ts";
import { Exchange } from "./exchange.ts";
import { within } from "./callname.ts";
import { accept, hide, TIDY } from "./tidyrules.ts";
import { isChat } from "./peers.ts";
import { jobOk } from "./order.ts";
import { Durak } from "./durak.ts";
import { Hub } from "./hub.ts";
import { Wall, WALL_OFF } from "./wall.ts";
import { WIDGET, widgetStatus } from "./widget.ts";
import {
  BALANCE, CLASS_COMBAT, CLASSES, ClassId, GAME_NAME, GATHER, GATHER_HOURS, GatherKind, GEAR, Kind, KINDS, NAMED_SETS, TRICKS, WEAPON_TRICK, LocationDef, LOCATIONS, RARITIES,
  SCALE, SLOT_INFO, Slot, SLOTS, STAT_INFO, STAT_KEYS, StatKey, TRIAL, CONSUMABLES, ConsKind,
} from "./content.ts";
import {
  Battle, battleTurn, turnNo, BattleAction, buyGear, buyPotion, claimDaily, claimGather, craftGear, craftPotion, dice,
  autoEquip, bestGear, canMoveUp, FORGE_RUN, forgeExpect, forgeTo, takeBoon, moveUp, MOVE_UP, brewPrice, canMaster, potionPrice, drinkPotion, duelSim, free, invMax, equip, firstFight, forge, forgeCost, GameError, gearCraftCost, guildBonus, Item, itemScore, itemRequiredLevel, locationById, minutesToEnergy,
  critK, minutesToFull, minutesToHp, bossProgress, bossReady, landKills, mobScale, newPlayerData, Player, potionLimit, power, refillEnergy, Rng, scaleReward, sellItem, sellJunk, sellPrice, shopGearPrice, startBattle,
  startGather, craftCost, kindsFor, stats, tick, TurnResult, upMult, xpToNext, Affix, buyCons, buyStock, findItem, itemStats, shopStock, kindOf, ownKind, rerollCost, rerollItem, Stats, skillEl, skillName, canFight,
} from "./engine.ts";
import { ChatExt, DbError, Store, TopBy } from "./store.ts";
import { AchDef, ACHIEVEMENTS, ARENA, CHAPTERS, PETS, REFERRAL, SEASON_GIFT_MIN, SEASON_GIFTS, seasonName, seasonTheme, TALENT_RESET_GEMS, WB } from "./meta.ts";
import {
  afterAction, ensureQuests, arenaRating, mskDay, openTalentTier, selectPet, seasonId, seasonTitle, snapshot, titleOf, trialLeft, trialStart,
  mskHour,
} from "./progress.ts";
import { AutoModule } from "./auto.ts";
import { recruitShare, ChatGames } from "./chatgames.ts";
import { bookBtn, chatCommands, guideChat, guideDm, bookWord, isShelfWord, shelf, tileView } from "./help.ts";
import { updates, updatesFor } from "./updates.ts";
import { ChatPanel } from "./chat4.ts";
import { UnionModule } from "./union.ts";
import { boonOf } from "./boons.ts";
import { CLASS_LINE, LAND_TEXT } from "./talk.ts";
import { chapterLines, chapterNow, fateOpen, Road, roadWin } from "./road.ts";
import { ALL, answer, byLabel, closest, crumb, find, fixLayout, gradual, hubOf, KB_VER, lockOf, Look, lowKeys, lowList, lowMark, nextTips, OWN_KEY, panel, Place, parentOf, picOf, PLACES, restText, shortOf, TREE, secOpen, shutAt, similar, step, stepClaim, stepReward, STEPS, stepSync, tipCtx, tips } from "./nav.ts";
import { needAt } from "./levels.ts";
import { mbSet, mbView } from "./mybutton.ts";
import { Ai } from "./ai.ts";
import { type Act, better } from "./aiact.ts";
import { AIH, AiHelp, SUM } from "./aihelp.ts";
import { SWEAR_RE } from "./meta.ts";
import { Owner } from "./owner.ts";
import { tuneLoad } from "./tune.ts";
import { growNews, lessonsView, lessonView, shutView } from "./grow.ts";
import { blacks, blackText } from "./blacklist.ts";
import { needSnack, signed } from "./snack.ts";
import { rich } from "./rich.ts";
import { tap } from "./tap.ts";
import { Promo } from "./promo.ts";
import { ChatBank } from "./bank.ts";
import { ChatPaid } from "./paid.ts";
import { Auction } from "./auction.ts";
import { BOND_WORDS, Bonds, weekRoll } from "./bonds.ts";
import { ChatLife } from "./chatlife.ts";
import { CALM_CLASS, isCalm } from "./calm.ts";
import { Uyut, UYUT_WORDS } from "./uyut.ts";
import { Bottle } from "./bottle.ts";
import { Sad } from "./sad.ts";
import { Quizzes } from "./quiz.ts";
import { Delo, deloWord } from "./delosk.ts";
import { Dosug, DOSUG_WORDS } from "./dosug.ts";
import { UnionEvents } from "./uevents.ts";
import { BRAG_RARITY, bragBtn, bragView } from "./brag.ts";
import { COLLECT, gained, isPrize, prizes } from "./collect.ts";
import { chatAvatar, chatPhoto } from "./media.ts";
import { photo as wallPhoto } from "./posts.ts";
import { OPTS } from "./options.ts";
import { helpOn, Missed } from "./missed.ts";
import { almost, restOk, said as spoken, sureName, tidy } from "./speech.ts";
import { asks, callText, chatty, lone, needCall, needName, TALK_MS, OWN } from "./call.ts";
import { comebackClaim, seenSync, welcomeLines } from "./comeback.ts";
import { drain, OUT, pool, sendChunk, sendTo } from "./outbox.ts";
import { habit, sharp, shortList } from "./habit.ts";
import { Moving } from "./moving.ts";
import { ChatSetup } from "./setup.ts";
import { Hello } from "./hello.ts";
import { Gifts } from "./gifts.ts";
import { parseRef, sourceLines, sourceLink } from "./sources.ts";
import { Sparks } from "./sparks.ts";
import { Whispers } from "./whisper.ts";
import { Stickers } from "./stickers.ts";
import { NewYear } from "./newyear.ts";
import { Babble } from "./babble.ts";
import { Guests } from "./guests.ts";
import { Halls } from "./halls.ts";
import { clearSum, figures, Handy, solve } from "./handy.ts";
import { Jokes } from "./jokes.ts";
import { hail } from "./hail.ts";
import { Greet } from "./greet.ts";
import { SWAP, swapAsk, swapList, swapWord } from "./classswap.ts";
import { RUSH, rushClaim, rushLines, rushOf, rushStart } from "./rush.ts";
import { Scene } from "./scene.ts";
import { Helpers, HELPER_OPS } from "./helper.ts";
import { Pals } from "./pals.ts";
import { NewYearBoss, Snow } from "./winter.ts";
import { Pub } from "./pub.ts";
import { solo } from "./solo.ts";
import { NewPage } from "./newpage.ts";
import { Barrier } from "./barrier.ts";
import { Watch } from "./watch.ts";
import { ChatQuiz } from "./chatquiz.ts";
import { Marathon } from "./mara.ts";
import { Yarns } from "./yarns.ts";
import { Weddings } from "./wed.ts";
import { Kin } from "./kin.ts";
import { Memes, photoUrl } from "./memes.ts";
import { Quotes } from "./quotes.ts";
import { Music } from "./music.ts";
import { Offers } from "./offers.ts";
import { QuickPack } from "./quick.ts";
import { Cards, pagesOnly, personalPress, personalText, slotOf, viewSlot } from "./cards.ts";
import { rpFind, rpView } from "./rp.ts";
import { achLines, FEATURE_WORDS, Features, todayLabel } from "./features.ts";
import { maybeSpawn } from "./world.ts";
import { runTick } from "./notify.ts";
import { CHAT_PEER, CHAT_WORDS, ChatModule } from "./chat.ts";
import { bar, btn, Button, fmt, HIDE_KB, inline, pager, Keyboard, mention, Payload, persistent, rowFits, VkApi, spaced, VkError } from "./vk.ts";
import { awakenOpen, addToys, eventActive, eventWinDrop, fair, weekId } from "./event.ts";
import { tokens } from "./fest.ts";
import { care } from "./care.ts";
import { AWAKEN, AWAKEN_LEVEL, AWAKEN_SWAP_GEMS, EXTRA_TITLES, PIONEER } from "./meta2.ts";
import { awakenLine, EXTRA_WORDS, Extra } from "./extra.ts";
import { petLevel } from "./meta3.ts";
import { deed, EN, energyView, silaCode, surge } from "./energy.ts";
import { horseGather, mounted } from "./stable.ts";
import { HORSE_WORDS, Stable } from "./horse.ts";
import type { Ctx } from "./features.ts";
import { Mir, MIR_WORDS } from "./mir.ts";
import { Raskol, RASKOL_WORDS } from "./raskol.ts";
import { isShore, SHORE } from "./shore.ts";
import { fcSync, serve, WAR, warDay } from "./war.ts";
import type { Role } from "./raid.ts";
import { comboOf, ELS, loadout } from "./skills.ts";
import { SkillBook } from "./skillbook.ts";
import { Hall, HALL, MODES } from "./hall.ts";
import { metFight, afterFight, readRumors, refusal, Rumor, RUMOR, rumorsView, soulLines, topRumor } from "./npclife.ts";
import { humanOnly, isNpc, npcSafe, npcSweep } from "./npc.ts";
import { mailSync } from "./letters.ts";
import { readyClaim, readyDone, readyKeys, readyNote } from "./ready.ts";
import { lgSync, Trakt, TRAKT_WORDS } from "./trakt.ts";
import { colSync, Saga, SAGA_WORDS, waySync } from "./saga.ts";
import { Build, BUILD_WORDS } from "./build.ts";
import { byName, RIFT, riftHint, riftOf, WIND_HINT } from "./foes.ts";
import { Hunt, HUNT_WORDS, huntDone, huntOf, huntOpen, HUNT, HuntPrize } from "./hunt.ts";
import { contracts, Life, LIFE_WORDS } from "./life.ts";
import { PET_ROUTES, Pets } from "./pets.ts";
import { bankSync, buffLines, Economy, ECO_WORDS } from "./economy.ts";
import { Casino, checkStake, countGame, GAME_WORDS } from "./casino.ts";
import { goldLimit, Treasury } from "./treasury.ts";
import { goldLines } from "./goldstat.ts";
import { retentionLines } from "./retention.ts";
import type { SocialCtx } from "./social.ts";
import { Social, who } from "./social.ts";
import { Donut, giftReady, takeGems, passDue, passLine, passRefill, passRefillsLeft, passRename, passTick } from "./donut.ts";
import { PartyModule } from "./party.ts";
import { PhotoUploader, renderVictory, vkUploader } from "./images.ts";
import { newToken, sha, toWeb, WEB, webAllowed, webState } from "./web.ts";
import type { WebState, WebView } from "./web.ts";
import type { Tip } from "./nav.ts";

/** Пометка под личным сообщением в беседе. */
export const OWN_MARK = "👆 Кнопки для:";
export interface View {
  text: string;
  /** без жирного и курсива */
  plain?: boolean;
  /** ВК не принял оформление: шлём как есть */
  raw?: true;
  /** какой экран показан, если открыт словом, а не кнопкой */
  at?: Payload;
  kb?: Keyboard;
  tpl?: unknown;
  /** false - новую игру не начали: место уже занято */
  started?: boolean;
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
  /** переслать сообщения беседы: песни, которые ВК не даёт приложить от сообщества */
  fwd?: { peer: number; ids: number[] };
  /** текст снекбара при нажатии кнопки */
  snack?: string;
  /** отправить новым сообщением, а не править старое */
  fresh?: boolean;
  /** слот карточки беседы (cards.ts): прежнее сообщение этого слота удаляется */
  card?: string;
  /** до какого времени карточка живая и держится внизу чата */
  until?: number;
  /** ответ личный (в сообщение участника); с кнопки, если есть snack, хватит всплывашки */
  priv?: boolean;
  /** наоборот, для всех: кнопки под ним может нажать любой */
  open?: boolean;
  /** короткая пометка вызвавшему в беседе: у каждого участника только одна, новая сменяет старую */
  note?: boolean;
  /** картинка к общему ответу беседы, которую долго готовить: текст уходит сразу, она добавляется в то же сообщение */
  pic?: () => Promise<string>;
  /** текст, который остаётся рядом с картинкой, когда она пришла: без того, что на ней уже написано */
  short?: string;
  /** что сделать после показа ответа на кнопку (например, обновить другие беседы) */
  after?: () => Promise<void>;
  /** кто говорит в сцене дороги или решении (ключ WHO в road.ts) */
  who?: string;
  /** что случилось в этом ходу боя */
  turn?: string[];
  /** сообщения перед этим экраном: в ВК уходят отдельно, на сайте складываются в один экран */
  lead?: View[];
  /** бота добавили в беседу: кто это сделал */
  joined?: number;
  /** и есть ли у него права администратора */
  rights?: boolean;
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
  /** адрес сайта игры; пустой - вход через браузер закрыт */
  webUrl?: string;
  /** номер мини-приложения ВК; 0 - нет */
  miniApp?: number;
  /** ключ нейросети (ai.ts); пустой - обходимся без неё */
  aiKey?: string;
  aiFetch?: typeof fetch;
  /** чем открывать чужие страницы (aitools.ts); в тестах - подделка */
  webFetch?: typeof fetch;
  /** чем шифровать ключ нейросети в базе */
  aiSeal?: string;
  /** селить героев-ботов (npc.ts) */
  npc?: boolean;
}

/** Картинки из сообщения, самый крупный размер каждой. */
const pictures = (m: IncomingMessage): string[] =>
  (m.attachments ?? []).flatMap((a) => {
    const l = a.type === "photo" ? (a as { photo?: { sizes?: { url: string; width: number }[] } }).photo?.sizes ?? [] : [];
    const x = [...l].sort((p, q) => q.width - p.width)[0]?.url;
    return x && /^https:\/\//.test(x) ? [x] : [];
  });

export interface IncomingMessage {
  from_id: number;
  peer_id: number;
  text?: string;
  payload?: string;
  reply_message?: { from_id: number; conversation_message_id?: number; text?: string; attachments?: { type: string }[] };
  fwd_messages?: { from_id: number; text?: string; attachments?: { type: string }[] }[];
  attachments?: { type: string }[];
  conversation_message_id?: number;
  action?: { type: string; member_id?: number };
  /** метка из ссылки vk.me/...?ref=... (приглашения) */
  ref?: string;
  /** написано на сайте: админских и владельческих команд нет */
  web?: boolean;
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
const BAG_PAGE = 5;
/** дуэли в личке */
const DUEL_DM = { perDay: 20, ttlMin: 30, stakes: [0, 100, 500, 1000, 5000, 10000] };
/** Слова, которыми в беседе просят игры и занятия, → вкладка меню. Герой для меню не нужен. */
const TAB_WORDS: [RegExp, string][] = [
  [/^(?:игры|игра|во что (?:поиграть|сыграть)|(?:я |мы )?(?:хочу|хотим|давай|давайте|го|будем)? ?(?:играть|поиграть|сыграть|поиграем|сыграем))$/, "game"],
  [/^(?:досуг|развлечения|скучно|мне скучно|нам скучно|чем заняться)$/, "fun"], [/^вместе$/, "mar"], [/^еще$/, "more"],
  [/^(?:помоги|помогите|помоги (?:мне|нам)|(?:а )?что ты (?:умеешь|можешь)|что умеешь|(?:а )?ты кто|(?:а )?кто ты)$/, "help"],
];
/** Слова о настройке беседы → страница пульта в личке админа. Кому нельзя, тому откажет обычная проверка прав. */
const SET_WORDS: Record<string, string | undefined> = {
  "настроить": "set", "настроить беседу": "set", "защита": "s:def", "антиспам": "s:def", "модерация": "s:pun", "права": "ch", "права бота": "ch", "проверка": "ch",
};
const bare = (s: string) => s.toLowerCase().replace(/ё/g, "е").replace(/[?!.,)( ]+$/g, "").replace(/\s+/g, " ").trim();
const PUZZLED = [
  "🧠 Слышу вас! Но такой команды в моей книге нет. Загляните в меню: там всё, что я умею.",
  "🧠 Я тут! Только этих слов не разобрал. Игры и занятия лежат в меню, подсказки в помощи.",
  "🧠 Перо замерло: не знаю, что на это записать. Вот меню и помощь, выбирайте.",
  "🧠 Хорошо сказано! А чем помочь, я не понял. Всё, что умею, собрано в меню.",
];
/** Отказ «нужен герой»: в беседе к нему идёт кнопка в личку. */
const NEED_HERO = /нужен герой|создайте (?:его|героя)|пускают только героев/i;
/** Обращение к боту по имени в начале сообщения: «Эль» (от Эльтара) или «Летописец». */
const CALL_RE = /^(?:\[(?:club|public)\d+\|[^\]]*\]\s*)?(?:(?:эль|летописец)\s*)?(?<=[\]\p{L}]\s*),/iu;
export const BOT_NAME_RE = /^(?:эль|летописец)(?=$|[\s,:!.?])[\s,:!.?]*/i;
const NO_KB = inline([]); // правка сообщения без кнопок: старые кнопки исчезают

/**
 * Что из игры доступно в беседе: всё, что удобно делать вместе. Походы, сумка, лавка, босс, арена,
 * задания и прочая полная игра - в сообщениях сообщества (кнопка-ссылка «Играть в личке»).
 * Дуэли, подземелья, турниры, переводы и подарки в беседе идут своими командами и кнопками.
 */
/** Слова, среди которых ищем похожее на опечатку в беседе. */
const CHAT_VOCAB = [...new Set([
  ...CHAT_WORDS, ...Object.keys(ChatGames.WORDS), "меню", "помощь", "команды", "настройки", "кнопки", "герой", "профиль", "топ", "кости", "дуэль", "перевести",
  "подземелье", "турнир", "итоги", "города", "семья", "союз", "почта", "казна", "мир", "ивент", "рейтинг", "вотекик", "закреп", "опрос", "напомни", "созыв",
  "заметка", "заметки", "триггеры", "крестики", "прозвище", "награды", "участники", "онлайн", "молчуны", "причина", "чистка", "погода", "праздники",
])].filter((w) => !w.includes(" "));

const CLASS_LORE: Record<ClassId, string> = {
  warrior: "Когда строй дрогнул, один щит остался стоять. С него и начинают песни.",
  mage: "Он прочёл страницу, которую боялись перевернуть. Страница прочла его в ответ.",
  ranger: "Стрела уже в пути, а зверь ещё не знает, что за ним пришли.",
  paladin: "Свет не спрашивает, достоин ли ты. Он спрашивает, встанешь ли ты снова.",
  rogue: "Двери, замки и чужие спины: для тени всё это открыто.",
  necro: "Смерть умеет торговаться. Нужно только знать, что ей предложить.",
  druid: "Лес помнит каждый топор. И каждого, кто встал на его сторону.",
  berserk: "Боль приходит первой. За ней приходит он.",
};
const CHAT_GAME = new Set(["start", "hero", "top", "dice", "card", "cm", "cmA"]);

/** Число с двумя знаками после запятой без лишних нулей: 2,4 / 1,15 / 3. */
function fmt2(x: number): string {
  return String(Math.round(x * 100) / 100).replace(".", ",");
}

const ERRORS: Record<string, string> = {
  NO_GOLD: "Не хватает золота.",
  BT_STOP: "Море сегодня не берёт ваши письма: на них пожаловались.",
  BT_DAY: "Сегодня бутылка уже уплыла. Новую можно пустить завтра.",
  BT_READ: "На сегодня чужих писем хватит. Завтра прибьёт новые.",
  BT_GONE: "Эту бутылку уже унесло волной.",
  FL_NONE: "Такого цветка у вас уже нет.",
  SW_HAVE: "Одно предложение уже на доске. Сначала заберите его.",
  SW_GONE: "Поздно: это предложение уже забрали.",
  SW_SELF: "Это ваше же предложение 🙂",
  IN_GUILD: "Вы уже состоите в гильдии.",
  LOW_LEVEL: `Гильдию можно основать с ${BALANCE.guildMinLevel} уровня.`,
  NAME_TAKEN: "Это имя гильдии уже занято.",
  NO_GUILD: "Гильдия не найдена.",
  GUILD_FULL: "В гильдии нет мест - лидеру стоит её улучшить.",
  NOT_LEADER: "Это может только лидер гильдии.",
  ASK_LATER: "Недавно вам отказали. Попробуйте через сутки или выберите другую гильдию.",
  ASK_BLOCKED: "Эта гильдия не принимает от вас заявки.",
  ASK_MANY: "У вас уже 3 заявки. Дождитесь ответа или заберите одну.",
  NO_ASK: "Эта заявка уже закрыта.",
  INV_TAKEN: "Этот игрок уже в гильдии.",
  INV_BLOCKED: "Этот игрок не принимает от вас приглашения.",
  INV_LATER: "Игрок недавно отказался. Позвать снова можно через сутки.",
  INV_MANY: "Уже 10 приглашений без ответа. Дождитесь, пока кто-нибудь ответит.",
  NOT_MEMBER: "Этот игрок не в вашей гильдии.",
  MAX_LEVEL: "Гильдия уже максимального уровня.",
  NO_TREASURY: "В казне не хватает золота.",
  NOT_YOURS: "Этот вызов адресован не вам.",
  CLOSED: "Этот вызов уже закрыт.",
  EXPIRED: "Вызов устарел: на ответ даётся 5 минут в беседе и 30 минут в личке.",
  NO_DUEL: "Вызов не найден.",
  PROMO_NONE: "Такого промокода нет. Проверьте буквы.",
  PROMO_USED: "Вы уже вводили этот промокод.",
  PROMO_OVER: "Промокод закончился. Следите за новыми в сообществе.",
  IN_UNION: "Беседа уже в союзе. Выйти: «союз выйти».",
  NO_UNION: "Беседа не в союзе.",
  UNION_CODE: "Код не подошёл: он одноразовый и живёт сутки. Попросите новый у главной беседы.",
  UNION_FULL: "В союзе уже 20 бесед, больше нельзя.",
  UNION_OWNER: "Это может только главная беседа союза.",
  BAD_AMOUNT: "Такая сумма не подойдёт. Нужно целое число больше нуля.",
  SELF: "Себя не выгнать - можно только покинуть гильдию.",
  BANNED: "Ваш герой заблокирован.",
  CYCLE: "Нельзя: этот игрок сам в вашей цепочке приглашённых.",
  COOLDOWN: "Слишком часто - попробуйте позже.",
  MARRIED_SELF: "Вы уже в браке в этой беседе. Сначала «развод».",
  MARRIED_TARGET: "Этот участник уже в браке.",
  NOT_MARRIED: "Вы не в браке.",
  NO_PROPOSAL: "Предложение не найдено.",
  NO_ITEM: "Этой вещи уже нет в сумке.",
  AUC_MANY: "У вас уже 3 вещи на торгах. Дождитесь конца или заберите непроданное.",
  TOO_MANY: "У вас уже 5 лотов на рынке - снимите какой-нибудь.",
  SOLD: "Лот уже продан или снят.",
  CV_BUSY: "Ваш караван уже в пути.",
  CV_GONE: "Этот караван уже ушёл.",
  CV_TWICE: "С этим караваном вы уже имели дело.",
  CV_FULL: "Охраны уже хватает.",
  GD_NONE: "На полке столько нет.",
  GD_MANY: "Прилавок занят: сначала продайте или снимите прежнее.",
  GD_GONE: "Этот товар уже разобрали.",
  GD_PRICE: "Дешёвый уже разобрали. Откройте лавку ещё раз.",
  SELF_LOT: "Свой лот не купить 🙂",
  BAG_FULL: "Сумка полна - освободите место.",
  NO_BOSS: "Мирового босса сейчас нет.",
  BUILD_NONE: "Сейчас ничего не строят. Откройте «стройка» ещё раз.",
  BUILD_FULL: "Этого уже хватает, несите другое.",
  BUILD_CAP: "Вы дали всё, что можно одному: остальное за другими героями.",
  WB_LIMIT: "Все ваши атаки по этому боссу сделаны. Дальше бьют остальные.",
  NO_PLAYER: "Не нашёл такого игрока.",
  BN_CALM: "За этим героем сейчас не охотятся: награду только что забрали. Попробуйте завтра.",
  BN_GONE: "Эту награду уже забрали.",
  CL_NONE: "Эта группа ещё не выставлена. Напишите: «сообщество vk.com/имя».",
  CL_LOCK: "На этой неделе вы уже бились за другую группу. Сменить знамя можно в понедельник.",
  PARTY_EXISTS: "В этой беседе уже собирается группа - вступайте в неё!",
  PARTY_CLOSED: "Сбор уже закрыт.",
  ALREADY_IN: "Вы уже в группе.",
  PARTY_FULL: "Мест больше нет.",
  NOT_IN_PARTY: "Вас нет в этой группе.",
  NOT_PARTY_LEADER: "Начать может только тот, кто собрал группу.",
  PARTY_SMALL: "Пока мало участников.",
  GB_DEAD: "Страж этой недели уже повержен.",
};

/** База не ответила на вопрос о карточке: показываем экран и без неё. */
const lost = (e: unknown): null => (console.error("card", e), null);
/** ВК ответил отказом: сообщения точно нет. */
const REFUSED = /VK \d|^card:/;
/** Не чаще раза в столько мс на беседу: извинения при сбое и ответ «не понял». */
const HUSH_MS = 2 * 60_000;
/** Сколько молчим в диалоге после ошибки 9 от ВК. */
const FLOOD_MS = 60_000;
/** Команды модерации работают и без имени: о сбое в них админ должен узнать. */
const MOD_TEXT = /^(?:мут|размут|варн|пред|разварн|снять варн|кик|бан|разбан)(?=\s|$)/i;
/** Человек не разрешал сообществу писать ему. */
const CLOSED_DM = /VK (901|902|7)\b/;

export class Bot {
  private store: Store;
  private vk: VkApi;
  private rng: Rng;
  private ownerId: number;
  /** пульт владельца */
  private owner: Owner;
  readonly ai: Ai;
  private aihelp: AiHelp;
  private memes: Memes;
  private ownerSeen: { id: number; at: number } | null = null;
  private now: () => number;
  private admins: Set<number>;
  readonly chat: ChatModule;
  /** ссылка на вход в «топе бесед» по умолчанию (toplink.ts); в тестах выключена */
  topLink = true;
  readonly wall: Wall;

  private userVk: () => Promise<VkApi | null>;
  private groupIdFn: () => Promise<number>;
  private missed: Missed;
  private media: Record<string, { p: string; k: string | null }> = {};
  private mediaTs = -Infinity;
  /** обратно: вложение или id фото ВК → ключ картинки (сайт показывает свои файлы) */
  private pics = new Map<string, string>();
  private rateLimit: number;
  private hits = new Map<number, number[]>();
  /** ВК закрыл отправку в диалог (ошибка 9, «Flood control»): до этого времени не пишем туда и не правим, кнопки только отвечают. */
  private flood = new Map<number, number>();
  readonly features: Features;
  readonly extra: Extra;
  private hunt: Hunt;
  private road: Road;
  private build: Build;
  private life: Life;
  private stable: Stable;
  private trakt: Trakt;
  readonly mir: Mir;
  private raskol: Raskol;
  private saga: Saga;
  private petsUi: Pets;
  readonly party: PartyModule;
  readonly donut: Donut;
  readonly treasury: Treasury;
  readonly social: Social;
  readonly auto: AutoModule;
  readonly games: ChatGames;
  readonly cards: Cards;
  readonly union: UnionModule;
  readonly bank: ChatBank;
  readonly paid: ChatPaid;
  readonly promo: Promo;
  readonly uevents: UnionEvents;
  readonly chatlife: ChatLife;
  private uyut: Uyut;
  private sad: Sad;
  private quizzes: Quizzes;
  private delo: Delo;
  private dosug: Dosug;
  private bottle: Bottle;
  readonly bonds: Bonds;
  private hall!: Hall;
  readonly skillbook: SkillBook;
  readonly eco: Economy;
  readonly casino: Casino;
  readonly auction: Auction;
  private upload: PhotoUploader;
  readonly setup: ChatSetup;
  private hello: Hello;
  private gifts: Gifts;
  sparks: Sparks;
  durak: Durak;
  whispers: Whispers;
  readonly helpers: Helpers;
  moving: Moving;
  private webUrl: string;
  private miniApp: number;
  private npc: boolean;

  private seal: string;
  sticks!: Stickers;
  newyear!: NewYear;
  watch!: Watch;
  constructor(deps: BotDeps) {
    this.seal = deps.aiSeal ?? "";
    this.store = deps.store;
    this.vk = npcSafe(deps.vk);
    this.rng = deps.rng ?? Math.random;
    this.ownerId = deps.ownerId ?? 0;
    this.now = deps.now ?? Date.now;
    this.admins = new Set(deps.adminIds ?? []);
    this.upload = deps.upload ?? vkUploader(this.vk);
    this.webUrl = deps.webUrl ?? WEB.url;
    this.miniApp = deps.miniApp ?? 0;
    this.npc = !!deps.npc;
    this.chat = new ChatModule(this.store, this.vk, this.rng, deps.groupId ?? (() => Promise.resolve(0)), this.upload);
    this.chat.rp.report = async (t) => {
      const o = await this.ownerIdFn();
      if (o) await sendTo(this.vk, this.store, [o], t);
    };
    this.wall = new Wall({
      store: this.store, vk: this.vk, rng: this.rng, now: this.now, groupId: () => this.groupIdFn(),
      link: (id) => this.chat.link(id), rp: (t, from, to) => this.chat.rp.outside(t, from, to), report: (t) => this.chat.rp.report(t),
    });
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
    this.life = new Life({
      store: this.store, vk: this.vk, rng: this.rng, now: this.now,
      mutate: (id, fn) => this.mutate(id, fn),
      pl: (p, o) => this.pl(p, o),
      itemLine: (it) => this.itemLine(it),
      attachment: (k) => this.attachment(k),
      groupId: () => this.groupIdFn(),
    });
    const own: Ctx = {
      store: this.store, vk: this.vk, rng: this.rng, now: this.now,
      mutate: (id, fn) => this.mutate(id, fn),
      pl: (p, o) => this.pl(p, o),
      itemLine: (it) => this.itemLine(it),
      attachment: (k) => this.attachment(k),
      groupId: () => this.groupIdFn(),
    };
    this.stable = new Stable(own);
    this.trakt = new Trakt(own);
    this.mir = new Mir({ ...own, mutate: (id, fn, bg) => this.mutate(id, fn, bg) });
    this.saga = new Saga(own);
    this.raskol = new Raskol(own);
    const ctx = {
      store: this.store, vk: this.vk, rng: this.rng, now: this.now,
      mutate: <R>(id: number, fn: (p: Player) => R) => this.mutate(id, fn),
      pl: (p: Payload, o?: number) => this.pl(p, o),
      itemLine: (it: Item) => this.itemLine(it),
      attachment: (k: string) => this.attachment(k),
      groupId: () => this.groupIdFn(),
    };
    this.uyut = new Uyut(ctx);
    this.road = new Road(ctx, (p, b, o) => this.battleView(p, b, [], o), (p, pre) => this.nextView(p, pre));
    this.hunt = new Hunt(ctx, (p, b, o) => this.battleView(p, b, [], o));
    this.build = new Build(ctx);
    this.petsUi = new Pets({
      store: this.store, vk: this.vk, rng: this.rng, now: this.now,
      mutate: (id, fn) => this.mutate(id, fn),
      pl: (p, o) => this.pl(p, o),
      itemLine: (it) => this.itemLine(it),
      attachment: (k) => this.attachment(k),
      groupId: () => this.groupIdFn(),
    });
    this.party = new PartyModule({ store: this.store, rng: this.rng, now: this.now, mutate: (id, fn) => this.mutate(id, fn), raid: (ids) => this.raskol.raidRun(ids, false), photo: (k) => this.attachment(k) });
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
    const pals: SocialCtx = {
      store: this.store, vk: this.vk, rng: this.rng, now: this.now,
      mutate: (id, fn, bg) => this.mutate(id, fn, bg),
      pl: (p, o) => this.pl(p, o),
      itemLine: (it) => this.itemLine(it),
      attachment: (k) => this.attachment(k),
      groupId: () => this.groupIdFn(),
      sendView: (peer, v) => this.send(peer, v),
    };
    this.social = new Social(pals);
    this.bonds = new Bonds({ ...pals, owner: () => this.ownerIdFn() });
    this.sad = new Sad(pals);
    const social = { ...pals, name: async (u: number) => (await this.store.getPlayer(u))?.name ?? (await this.chat.names([u])).get(u) ?? "Друг" };
    this.quizzes = new Quizzes(social);
    this.dosug = new Dosug({ ...social, crowns: (u, n) => this.delo.move(u, n), draw: async (peer, card) => this.upload(peer, await renderVictory(null, card)) });
    this.missed = new Missed(this.store, this.now);
    this.bottle = new Bottle({ ...pals, owner: () => this.ownerIdFn() });
    this.hall = new Hall({ ...pals, news: (peer, text, skip) => this.guildNews(peer, text, skip) });
    this.skillbook = new SkillBook({ mutate: (id, fn) => this.mutate(id, fn), pl: (p, o) => this.pl(p, o) });
    this.eco = new Economy(pals);
    this.casino = new Casino(pals);
    this.auction = new Auction(pals);
    this.cards = new Cards(this.vk, this.store, this.now);
    this.union = new UnionModule({ store: this.store, vk: this.vk, chat: this.chat, rng: this.rng, now: this.now });
    this.games = new ChatGames({
      store: this.store, rng: this.rng, now: this.now, mutate: (id, fn) => this.mutate(id, fn), vkNames: (ids) => this.chat.names(ids),
      close: (peer, slot, v) => this.cards.close(peer, slot, v), post: (peer, v) => this.send(peer, v),
    });
    this.promo = new Promo({ store: this.store, now: this.now, owner: (u) => this.treasury.isOwner(u) });
    this.bank = new ChatBank({ store: this.store, chat: this.chat, union: this.union, now: this.now });
    this.paid = new ChatPaid({ store: this.store, chat: this.chat, now: this.now });
    this.moving = new Moving({ store: this.store, chat: this.chat, vk: this.vk, now: () => this.now() });
    this.hello = new Hello({ chat: this.chat, admin: (u, peer) => this.forAdmins(u, peer) });
    this.chat.greeting = (again, rights) => this.hello.greet(again, rights);
    this.chat.rights = (peer, on, was) => this.setup.rights(peer, on, was);
    this.chat.watch = (peer, ext) => this.setup.watch(peer, ext);
    this.setup = new ChatSetup({
      store: this.store, chat: this.chat, now: this.now, say: (peer, v) => this.send(peer, v), card: (peer, v) => this.publish(peer, v), dm: (u, v) => this.send(u, v),
      panel: (u, peer, page) => this.openPanel(u, peer, page),
      fine: async (u, peer) => {
        await this.chat.need(peer, u, "settings");
        await this.chat.panel.begin(u, peer);
        return { ...(await this.chat.panel.press(u, peer, "set")), fresh: true };
      },
      raid: async (u, peer) => {
        const v = await this.chatGame(u, peer, "raid");
        if (v.text) await this.publish(peer, v);
        return v;
      },
    });
    this.chat.quick = new QuickPack(this.chat, this.store, this.rng, this.now);
    this.chat.music = new Music(this.chat, this.store, this.now);
    this.chat.rp.pool = this.chat.offers = new Offers(this.chat, this.store, this.rng, this.upload);
    this.chat.music.owner = this.chat.offers.owner = () => this.ownerIdFn();
    this.chat.offers.send = (peer, v) => this.send(peer, v);
    this.chat.offers.link = (peer) => this.vk.call<{ link: string }>("messages.getInviteLink", { peer_id: peer, reset: 0 }).then((r) => String(r.link));
    const memes = this.memes = new Memes(this.chat, this.store, this.vk, this.now);
    this.chat.halls = new Halls(this.chat, this.store, this.rng, this.now);
    this.chat.halls.send = (peer, v) => this.send(peer, v);
    this.chat.mara = new Marathon(this.chat, this.store, this.rng, this.now);
    this.chat.mara.send = (peer, v) => this.publish(peer, v);
    const vq = this.chat.vq = new ChatQuiz(this.chat, this.store, this.rng, this.now);
    vq.send = (peer, v) => v.note ? this.send(peer, v) : this.publish(peer, v);
    this.watch = new Watch(this.store, this.now, (m, p) => this.vk.call(m, p), () => this.groupIdFn(), () => this.ownerIdFn(), (u, v) => this.send(u, v));
    const gun = this.chat.gun = new Barrier(this.chat, this.store, this.rng, this.now);
    gun.put = async (peer, slot, v, end) => {
      if (end) return (await this.cards.close(peer, slot, v)) || this.publish(peer, v);
      return (await this.cards.live(peer, slot)) ? this.cards.sync(peer, slot, v) : this.publish(peer, v);
    };
    gun.drop = (peer, slot) => this.chatlife.dropCard(peer, slot);
    vq.drop = (peer, slot) => this.chatlife.dropCard(peer, slot);
    this.chat.newpage = new NewPage(this.chat, this.store, this.vk, this.now);
    this.chat.scene = new Scene(this.chat, this.store, this.rng, this.now);
    this.chat.scene.send = (peer, v) => this.publish(peer, v);
    this.chat.scene.note = (u, peer, text) => this.personal(u, peer, { text, note: true });
    this.chat.wed = new Weddings(this.chat, this.store, this.now);
    this.newyear = new NewYear({
      store: this.store, now: this.now, link: (u) => this.chat.link(u), post: (peer, text) => this.union.post(peer, text),
      edit: (peer, c, text) => this.vk.call("messages.edit", { peer_id: peer, conversation_message_id: c, message: text, ...rich(text), disable_mentions: 1, dont_parse_links: 1 }),
    });
    this.chat.sticks = this.sticks = new Stickers({ store: this.store, now: this.now, ext: (p) => this.chat.extra.ext(p), call: (m, p) => this.vk.call(m, p) });
    this.chat.babble = new Babble(this.chat, this.store, this.rng, this.now, memes);
    this.chat.snow = new Snow(this.chat, this.store, this.rng, this.now);
    this.chat.nyBoss = new NewYearBoss(this.chat, this.store, this.now);
    this.chat.nyBoss.hit = (u) => this.features.bossHit(u);
    this.chat.nyBoss.post = (peer, v) => this.publish(peer, v);
    this.chat.nyBoss.pic = (k) => this.attachment(k);
    this.chat.pals = new Pals(this.chat, this.store, this.vk, this.now);
    this.chat.packs = [new Handy(this.chat, this.store, this.now, memes, (m, s, to) => this.translate(m, s, to)), this.chat.snow, new Pub(this.chat, this.store, this.rng, this.now), this.chat.nyBoss, this.chat.pals, new Guests(this.chat, this.store, this.rng, this.now), new Kin(this.chat, this.store, this.now), this.chat.quick, vq, gun, this.chat.music, this.chat.offers, this.chat.babble, new Quotes(this.chat, this.store, this.vk, this.now), new Exchange(this.store, this.now, (u, x) => this.tell(u, x), async (peer) => (await this.chat.extra.ext(peer)).dl !== false), memes, this.chat.halls, new Jokes(this.chat, this.store, this.now, memes), this.chat.mara, this.chat.newpage, this.chat.scene, this.chat.wed, new Yarns(this.chat, this.store, this.rng, this.now)];
    this.gifts = new Gifts(this.chat, this.store, this.now);
    this.sparks = new Sparks(this.chat, this.store, this.now);
    const chest = this.chat.chest = new Chest(this.chat, this.store, this.now);
    chest.d = { mutate: (id, fn) => this.mutate(id, fn) };
    const road = chest.road = new ChatRoad(this.chat, this.store, this.now);
    road.title = (u, code) => this.store.titleAdd(u, code);
    const secret = this.chat.secret = new Secret(this.chat, this.store, this.now);
    const greet = this.chat.greet = new Greet(this.chat, this.store, this.now);
    this.chat.packs.push(chest, new League(this.chat, this.store, this.now), new Lamps(this.store, this.now), road, secret, greet);
    this.delo = new Delo({ store: this.store, now: this.now, rng: this.rng, names: (l) => this.chat.names(l), link: (id, c) => this.chat.link(id, c), on: async (peer) => (await this.chat.extra.ext(peer)).dl !== false });
    this.chat.hub = new Hub(this.chat, this.store, this.now);
    this.chat.durak = this.durak = new Durak(this.chat, this.store, this.rng, this.now);
    this.chat.sparks = this.sparks;
    this.chat.clock = this.now;
    this.whispers = new Whispers({
      chat: this.chat, store: this.store, rng: this.rng, now: this.now, send: (peer, v) => this.send(peer, v),
      dm: async (ref) => {
        const gid = await this.groupIdFn().catch(() => 0);
        return btn.link("💌 Написать", gid ? `https://vk.me/club${gid}?ref=${ref}` : "https://vk.com");
      },
    });
    const dm = (u: number, v: View) => this.send(u, v);
    this.helpers = new Helpers({
      store: this.store, now: this.now, owner: () => this.ownerIdFn(), isAdmin: (u) => this.isAdminUser(u), send: dm, draft: (u, x) => this.whispers.save(u, x),
      who: (u) => this.chat.link(u), hero: async (u) => {
        const p = await this.store.getPlayer(u);
        return p ? `${CLASSES[p.cls].emoji} ${p.name}, ${p.level} ур., ID ${p.num ?? "?"}` : "Героя пока нет";
      },
    });
    this.whispers.other = (u, x, raw) => x.k === "sta" ? this.chatlife.party.santaWish(u, x, raw) : this.helpers.input(u, x, raw);
    this.chat.panel.say = (peer, v) => this.send(peer, v);
    this.chat.panel.post = (peer, v) => this.publish(peer, v);
    this.chat.warden.send = (peer, v) => this.send(peer, v);
    this.chat.warden.link = async (ref) => `https://vk.me/club${await this.groupIdFn()}?ref=${ref}`;
    this.chat.warden.owner = () => this.ownerIdFn();
    this.ai = new Ai({ store: this.store, now: this.now, key: deps.aiKey ?? "", seal: deps.aiSeal, fetch: deps.aiFetch });
    this.chat.nice = {
      can: async (peer) => {
        const e = await this.chat.extra.ext(peer);
        await this.ai.load();
        return !this.ai.ready || e.ai === false ? null : e.ait ? "auto" : "ask";
      },
      run: async (peer, t) => {
        this.vk.call("messages.setActivity", { peer_id: peer, type: "typing" }).catch(() => {});
        const h = hide(t);
        return accept(h.text, h.back, await this.ai.ask(TIDY, h.text, 1800, AIH.keep, [], "p"));
      },
    };
    this.aihelp = new AiHelp({ ai: this.ai, now: this.now, store: this.store, typing: (peer) => this.vk.call("messages.setActivity", { peer_id: peer, type: "typing" }), mutate: (u, fn) => this.mutate(u, fn) });
    this.owner = new Owner({
      ai: this.ai, web: deps.webFetch,
      typing: (u) => this.vk.call("messages.setActivity", { peer_id: u, type: "typing" }),
      wipe: (m) => m.conversation_message_id ? this.vk.call("messages.delete", { peer_id: m.peer_id, cmids: m.conversation_message_id, delete_for_all: isChat(m.peer_id) ? 1 : 0 }) : Promise.resolve(),
      plain: async (u, cmd) => {
        const m = { from_id: u, peer_id: u, text: cmd } as IncomingMessage;
        return (await this.plainWord(m, cmd)) ?? (await this.command(m, cmd, true));
      },
      store: this.store, now: this.now, rng: () => this.rng(), isOwner: (u) => this.treasury.isOwner(u),
      black: (u, raw, ref) => blackText(this.store, this.vk, u, raw, ref),
      hush: (u, peer, k, off) => this.chat.extra.hush(u, peer, k, off),
      opt: (u, peer, id, v) => this.chat.panel.setOpt(u, peer, id, v),
      mutate: (u, fn) => this.mutate(u, fn, true), resolve: (m, arg) => this.resolveTarget(m, arg), send: (peer, v) => this.send(peer, v),
      admin: (u, cmd) => this.admin({ from_id: u, peer_id: u, text: cmd } as IncomingMessage, cmd.toLowerCase()), profile: (id, v) => this.publicProfile(id, undefined, null),
    });
    this.uevents = new UnionEvents({
      store: this.store, chat: this.chat, union: this.union, games: this.games, cards: this.cards, rng: this.rng, now: this.now, mutate: (id, fn) => this.mutate(id, fn),
      attachment: (k) => this.attachment(k),
    });
    this.chatlife = new ChatLife({
      store: this.store, chat: this.chat, union: this.union, games: this.games, cards: this.cards, rng: this.rng, now: this.now, mutate: (id, fn) => this.mutate(id, fn),
    });
    this.chatlife.dm = (u, v) => this.send(u, v).then(() => true, (e) => (CLOSED_DM.test(String((e as Error).message)) || console.error("dm", u, e), false));
    this.chatlife.draft = (u, x) => this.whispers.save(u, x);
    this.chat.nyBoss.drop = (peer, slot) => this.chatlife.dropCard(peer, slot);
    this.chat.mara.sync = (peer, slot, v) => this.cards.sync(peer, slot, v);
    this.chat.mara.drop = (peer, slot) => this.chatlife.dropCard(peer, slot);
    this.chat.scene.drop = (peer, slot) => this.chatlife.dropCard(peer, slot);
    this.chat.halls.drop = (peer, slot) => this.chatlife.dropCard(peer, slot);
    this.chatlife.pic = (k) => this.attachment(k);
    this.auto = new AutoModule({
      store: this.store, vk: this.vk, rng: this.rng, now: this.now,
      mutate: (id, fn) => this.mutate(id, fn),
      mutateBg: (id, fn) => this.mutate(id, fn, true),
      pl: (p, o) => this.pl(p, o),
      itemLine: (it) => this.itemLine(it),
      attachment: (k) => this.attachment(k),
      groupId: () => this.groupIdFn(),
      send: (peer, v) => this.send(peer, v),
    });
  }

  /**
   * Обновить клавиатуру игроку (по просьбе админа: id ставятся в eltar.kv «kb_reset» только из базы).
   * Есть герой - главное меню; нет - кнопка «Начать» и выбор класса.
   */
  /** Служебное сообщение игроку от имени бота (очередь ставится только из базы). sure - слать, только если переписку удалось сверить. */
  async notice(u: number, text: string, sure = false): Promise<string> {
    const msg = text.trim().slice(0, 4000);
    if (!msg) return `${u}: пустой текст`;
    // прошлый вызов мог оборваться сразу после отправки: второй раз то же самое не шлём
    const norm = (s: unknown) => String(s ?? "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
    const h = await this.vk.call<{ items?: { out?: number; text?: string }[] } | undefined>("messages.getHistory", { peer_id: u, count: 30 }).catch(() => undefined);
    if (h?.items?.some((m) => m.out === 1 && norm(m.text) === norm(spaced(msg)))) return `${u}: уже получено`;
    if (sure && !h?.items) return `${u}: не отправлено, переписка недоступна`;
    await this.send(u, { text: msg });
    return `${u}: отправлено${h?.items ? "" : " (без сверки)"}`;
  }

  async resetKeyboard(u: number): Promise<string> {
    const p = await this.store.getPlayer(u);
    if (p) {
      await this.mutate(u, (q) => { q.data.kbs = lowMark(lowList(q)); });
      await this.send(u, { text: "⌨ Клавиатура обновлена.", kb: this.mainKeyboard(p) });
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

  /** Правки владельца в настройках игры (tune.ts): с ошибкой в них бот работает на обычных. */
  tuned(): Promise<void> {
    return tuneLoad(this.store).catch((e) => console.error("tune", e));
  }

  /** Владелец бота: ELTAR_OWNER_ID → запись owner_id в eltar.kv → первый из админов. */
  async ownerIdFn(): Promise<number> {
    if (this.ownerId) return this.ownerId;
    if (this.ownerSeen && Date.now() - this.ownerSeen.at < 60_000) return this.ownerSeen.id;
    const id = Number(await this.store.kvGet("owner_id").catch(() => null));
    if (id > 0) this.ownerSeen = { id, at: Date.now() }; // спрашиваем на каждое сообщение: минуту помним
    return id || [...this.admins][0] || 0;
  }

  /** Утренняя сводка владельцу за последние сутки. */
  async dailyReport(): Promise<string> {
    const [r, g, ret, src] = await Promise.all([
      this.store.dailyReport(),
      this.store.goldReport().catch((e) => (console.error("goldReport", e), null)),
      this.store.retention(mskDay(this.now())).catch((e) => (console.error("retention", e), null)),
      this.store.srcReport(mskDay(this.now()), 14, 6).catch((e) => (console.error("sources", e), null)),
    ]);
    const asks = (await this.store.askOpen(1).catch(() => ({ n: 0 }))).n;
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
      ...(ret ? retentionLines(ret) : []),
      ...(src?.length ? ["", "📣 Откуда пришли за 2 недели", ...sourceLines(src)] : []),
      ...(g ? goldLines(g) : []),
      "",
      "💳 Деньги",
      `• активных донов: ${n("donors")}`,
      `• платежей за сутки: ${n("pays_day")} на ${n("rub_day")} ₽`,
      ...(Number(r.cancel_day) ? [`• отмен подписки: ${n("cancel_day")}`] : []),
      `• фонд: ${n("treasury")} 🪙`,
      "",
      ...(asks ? [`🙋 Вопросов игроков без ответа: ${asks} («вопросы игроков»)`] : []),
      `⚠ Ошибок за сутки: ${n("errors_day")}${Number(r.errors_day) ? " (подробно: «adm-errors»)" : ""}`,
    ].join("\n");
  }

  /** Исключить не прошедших капчу (расписание каждую минуту). */
  captchaSweep(): Promise<number> {
    return this.chat.captchaSweep();
  }

  /** Напоминания бесед и лички (расписание каждую минуту). */
  async remindSweep(): Promise<number> {
    const n = await this.chat.tools.remindSweep();
    await this.setup.sweep().catch((e) => console.error("setup sweep", e));
    await this.chat.vq!.sweep().catch((e) => console.error("quiz sweep", e));
    await this.chat.gun!.sweep().catch((e) => console.error("duel sweep", e));
    await this.games.raidSweep().catch((e) => console.error("raid sweep", e));
    return n + (await this.jobSweep().catch((e) => (console.error("jobs", e), 0)));
  }

  /** Расписание и таймеры бесед: команда выполняется от имени того, кто её поставил, с его нынешними правами. */
  private async jobSweep(): Promise<number> {
    const l = await this.store.jobsTake(this.now());
    for (const j of l) {
      await this.runJob(j).catch((e) => { if (!(e instanceof GameError)) console.error("job", j.id, e); });
    }
    return l.length;
  }
  private async runJob(j: { peer: number; u: number; cmd: string }): Promise<void> {
    const by = await this.store.chatMember(j.peer, j.u);
    if (!jobOk(j.cmd) || by.banned || by.ext?.left_at || (await this.chat.extra.prepare(j.peer, j.cmd)).off) return;
    const say = j.cmd.match(/^напиши\s+([\s\S]+)$/i);
    if (say) return void (await this.chat.say(j.peer, say[1].replace(/@/g, "")));
    const m = { from_id: j.u, peer_id: j.peer, text: j.cmd } as IncomingMessage, game = ChatGames.WORDS[j.cmd.toLowerCase()];
    const v = game ? await this.playGame(j.u, j.peer, game) : (await this.chatNet(m, j.cmd, true)) ?? (await this.chat.command(m, j.cmd));
    if (v?.text) await this.publish(j.peer, { ...v, priv: false, note: false, fresh: true });
  }

  /**
   * Показательная настройка беседы: команды из eltar.kv «cmd_queue» по одной, на глазах у беседы.
   * Очередь ставится только из базы, а выполняется только от имени владельца бота и с его правами в этой беседе.
   * Служебное: «!чисто» убирает сообщения, «!правила» присылает и закрепляет правила, «!пост 123 текст» присылает текст с записью группы, «!фото tartar» ставит аватарку из assets/chats, «!весть текст» - сообщение в беседу, «!рассылка текст» - всем героям в личку, «!итог» - полный список, «=quick 200» - пункт пульта.
   */
  async lesson(peer: number, cmd: string): Promise<string> {
    // «!нейро фраза» - проба нейросети: ответ в отчёт, никому не пишем и ничего не выполняем
    if (cmd.startsWith("!нейро")) {
      if (cmd === "!нейро" && (await this.ai.load(), true)) return `ключ: ${this.ai.ready ? "есть" : "нет"}; модели: ${this.ai.ready ? (await this.ai.models()).filter((x) => /claude/.test(x)).join(", ") : "-"}`;
      const t0 = Date.now(), o = await this.ownerIdFn(), me = await this.store.getPlayer(o), as = cmd.startsWith("!нейроигрок "), all = cmd.startsWith("!нейробеседа ");
      const v = all ? await this.aihelp.chat(o, o, cmd.slice(13).replace(/^фото:\s*/, ""), "", /^фото:/.test(cmd.slice(13))) : as ? me && await this.aihelp.reply(o, me, cmd.slice(12)) : await this.owner.smart(o, cmd.slice(7).replace(/https:\S+\.(?:png|jpg)\s*/, ""), cmd.match(/https:\S+\.(?:png|jpg)/) ?? []);
      const act = (v as { act?: Act } | null)?.act;
      if (act) await (v as unknown as { save(): Promise<unknown> }).save();
      return `${v?.text.replace(/\s+/g, " ") ?? "нет ответа"}${act ? ` → «${act.cmd}»${act.art ? ` на ${act.art}` : ""}` : ""} ${as ? (JSON.stringify(v?.kb ?? "").match(/"label":"[^"]+"/g) ?? []).join(" ") : ""} [${this.ai.why}, ${Date.now() - t0} мс]`;
    }
    const u = await this.ownerIdFn();
    if (u && peer === u) { // распоряжение пульта в личке владельца
      if (/^!стикеры\+? [\d ]+$/.test(cmd)) { // какие стикеры ВК даёт слать группе: прошедшие сразу убираем, с «+» оставляем
        const keep = cmd.startsWith("!стикеры+"), ok: number[] = [], bad = new Map<string, number>();
        for (const id of cmd.split(" ").slice(1, 41).map(Number)) {
          try {
            const r = (await this.vk.call<{ conversation_message_id?: number; error?: { code: number; description?: string } }[]>("messages.send", { peer_ids: peer, sticker_id: id, random_id: Math.floor(Math.random() * 2e9) }))?.[0], cmid = r?.conversation_message_id;
          if (r?.error) { // отказ одному получателю приходит внутри успешного ответа; частые сообщения (9) - дальше не пробуем
            bad.set(`получатель ${r.error.code} ${r.error.description ?? ""}`, id);
            break;
          }
          ok.push(id);
            if (cmid && !keep) await this.vk.call("messages.delete", { peer_id: peer, cmids: cmid, delete_for_all: 1 }).catch(() => {});
          } catch (e) {
            const w = (e as Error).message.slice(0, 90);
            bad.set(w, (bad.get(w) ?? 0) + 1);
          }
          await new Promise((r) => setTimeout(r, 1500));
        }
        return `прошли: ${ok.join(" ") || "нет"}; отказ: ${[...bad].map(([w, n]) => `${w} ×${n}`).join("; ") || "нет"}`;
      }
      const v = await this.owner.text({ from_id: u, peer_id: u, text: cmd } as IncomingMessage, cmd);
      if (v) await this.send(u, v);
      return v ? "готово" : "не беседа и не распоряжение пульта";
    }
    if (!u || !isChat(peer)) return "не беседа или нет владельца";
    // кнопки под каждой строкой не нужны, а нижнюю клавиатуру отдаём: ради неё команду и пишут
    const show = (x: string, t: string, kb?: View["kb"], more: Partial<View> = {}) => this.send(peer, { ...more, text: `✍ Эль, ${/^правила\s/i.test(x) && x.length > 80 ? `${x.slice(0, 60).replace(/\s+\S*$/, "")}…` : x}\n\n${t}`, kb: (kb as Keyboard | undefined)?.inline === false ? kb : undefined });
    if (cmd === "!чисто") {
      // номер последнего сообщения узнаём по своему же: «последнее сообщение» беседы ВК сообществу не отдаёт
      const r = await this.vk.call<{ conversation_message_id?: number }[]>("messages.send", { peer_ids: peer, message: "🧹 Навожу порядок: убираю старые сообщения и настраиваю беседу с нуля.", random_id: Math.floor(Math.random() * 2 ** 31) });
      const last = Number(r?.[0]?.conversation_message_id ?? 0) - 1;
      let why = "";
      let gone = 0, left = 0;
      for (let from = last; from > Math.max(0, last - 3000); from -= 100) {
        const ids = Array.from({ length: Math.min(100, from) }, (_, i) => from - i);
        const got = await this.vk.call<{ items?: { conversation_message_id: number }[] }>("messages.getByConversationMessageId", { peer_id: peer, conversation_message_ids: ids.join(",") }).catch((e) => (why = (e as Error).message, { items: [] }));
        const live = (got.items ?? []).map((x) => x.conversation_message_id);
        if (!live.length) continue;
        // удаляем по одному куску: если ВК не отдаёт кусок целиком, пробуем каждое сообщение
        const drop = (l: number[]) => this.vk.call("messages.delete", { peer_id: peer, cmids: l.join(","), delete_for_all: 1 });
        await drop(live).catch(async () => { for (const id of live) await drop([id]).catch((e) => why = (e as Error).message); });
        const after = await this.vk.call<{ items?: unknown[] }>("messages.getByConversationMessageId", { peer_id: peer, conversation_message_ids: live.join(",") }).catch(() => ({ items: [] }));
        const n = after.items?.length ?? 0;
        gone += live.length - n;
        left += n;
      }
      return `убрано ${gone}, осталось ${left}, последний номер ${last}${why ? `, ВК: ${why}` : ""}`;
    }
    // «!свои 5400»: что ВК хранит в наших сообщениях с упоминаниями (сто номеров вверх от заданного). Чужие не показываем
    if (/^!свои \d+$/.test(cmd)) {
      const from = Number(cmd.slice(6)), r = await this.vk.call<{ items?: { from_id: number; conversation_message_id: number; text?: string; format_data?: unknown }[] }>("messages.getByConversationMessageId", { peer_id: peer, conversation_message_ids: Array.from({ length: 100 }, (_, i) => from + i).join(",") });
      const l = r.items ?? [];
      return `всего ${l.length}, последний ${l.at(-1)?.conversation_message_id ?? 0}; ` + l.filter((x) => x.from_id < 0 && /\[id\d|@id\d/.test(x.text ?? "")).map((x) => `${x.conversation_message_id} ${JSON.stringify(x.text).slice(0, 160)}${x.format_data ? " +оформление" : ""}`).join(" || ");
    }
    if (/^!имя \d+$/.test(cmd)) return (await this.chat.mend(peer, Number(cmd.slice(5)))) ? "поправлено" : "поправлять нечего";
    // «!состав 1 2 3»: здесь ли эти люди и даёт ли ВК боту их исключить. В беседу ничего не пишем
    if (/^!состав( -?\d+)*$/.test(cmd)) {
      const r = await this.vk.call<{ count?: number; items?: { member_id: number; is_admin?: boolean; is_owner?: boolean; can_kick?: boolean }[] }>("messages.getConversationMembers", { peer_id: peer, count: 200 });
      const l = r.items ?? [], gid = await this.chat.groupId(), me = l.find((x) => x.member_id === -gid);
      const one = (id: number) => { const x = l.find((y) => y.member_id === id); return `${id}: ${x ? `здесь${x.is_admin ? ", админ" : ""}, исключить ${x.can_kick ? "можно" : "нельзя"}` : "нет в беседе"}`; };
      return `всего ${r.count ?? l.length}, в ответе ${l.length}, бот ${me?.is_admin ? "админ" : "не админ"}, исключить можно ${l.filter((x) => x.can_kick).length}; ${cmd.split(" ").slice(1).map((x) => one(Number(x))).join("; ")}`;
    }
    if (cmd === "!ссылка") return (await this.vk.call<{ link: string }>("messages.getInviteLink", { peer_id: peer, reset: 0 })).link;
    if (cmd.startsWith("!коротко ")) return await this.chat.shortLink(cmd.slice(9).trim());
    if (cmd.startsWith("!фото ")) {
      await chatAvatar(this.vk, peer - CHAT_PEER, cmd.slice(6));
      return "аватарка стоит";
    }
    if (/^!правила( |$)/.test(cmd)) { // «!правила tartar-shapka»: с картинкой сверху
      const t = (await this.store.chat(peer)).rules;
      if (!t) return "правил нет";
      const r = await this.vk.call<{ conversation_message_id?: number }[]>("messages.send", { peer_ids: peer, message: `📜 Правила беседы\n\n${t}`, ...(cmd.length > 9 ? { attachment: await chatPhoto(this.vk, cmd.slice(9)) } : {}), random_id: Math.floor(Math.random() * 2 ** 31) });
      const id = r?.[0]?.conversation_message_id;
      if (!id) return "правила отправлены, номера нет";
      return await this.vk.call("messages.pin", { peer_id: peer, conversation_message_id: id }).then(() => "правила закреплены", (e) => `закрепить не вышло: ${(e as Error).message}`);
    }
    // «!пост 123 noviy-god.jpg текст»: сообщение от бота с картинкой из assets/wall (необязательно) и записью группы внизу
    const share = cmd.match(/^!пост (\d+)\s+(?:([a-z0-9_-]+\.jpg)\s+)?([\s\S]+)$/);
    if (share) {
      const pic = share[2] ? `${await wallPhoto(this.vk, share[2])},` : "";
      return (await this.union.post(peer, share[3], { attachment: `${pic}wall-${await this.chat.groupId()}_${share[1]}` })) ? "отправлено" : "не ушло";
    }
    // «!весть текст»: простое сообщение от бота в эту беседу (объявления владельца, текст он одобрил)
    const note = cmd.match(/^!весть\s+([\s\S]+)$/);
    if (note) return (await this.union.post(peer, note[1].trim())) ? "отправлено" : "не ушло";
    // «!рассылка текст»: то же, что «adm-рассылка» с кнопкой, - всем героям в личку, кроме отключивших рассылки; peer не важен
    const all = cmd.match(/^!рассылка\s+([\s\S]+)$/);
    if (all) {
      const ids = await this.store.broadcastIds();
      return `отправлено ${await sendTo(this.vk, this.store, ids, all[1].trim())} из ${ids.length}`;
    }
    if (cmd === "!итог") {
      await this.send(peer, { text: await this.chat.panel.all(peer) });
      return "итог отправлен";
    }
    if (cmd.startsWith("!")) return "нет такого";
    if (cmd.startsWith("=")) {
      const [id, v] = cmd.slice(1).split(" "), o = OPTS[id], to = o?.v.find((x) => x[0] === v);
      if (!to) return "нет такого пункта";
      await o.set({ peer, u, c: await this.store.chat(peer), chat: this.chat, store: this.store, say: () => Promise.resolve() }, v);
      await show("настройки", `${o.e} ${o.n}: ${to[1]}`);
      return "ок";
    }
    try {
      const m = { from_id: u, peer_id: peer, text: cmd } as IncomingMessage;
      const v = (await this.chatNet(m, cmd, true)) ?? (await this.chat.command(m, cmd));
      if (!v?.text) return "бот не понял";
      if (v.pic) {
        const t0 = Date.now();
        await this.publish(peer, { ...v, fresh: true });
        return `ок, с картинкой ${Date.now() - t0} мс`;
      }
      await show(cmd, v.text, v.kb, { photo: v.photo, fwd: v.fwd });
      return "ок";
    } catch (e) {
      if (!(e instanceof GameError)) throw e;
      return `отказ: ${e.message}`;
    }
  }

  /** Очередь рассылок: дослать, что осталось (расписание каждую минуту). */
  outboxSweep(): Promise<{ sent: number; parts: number }> {
    return drain(this.vk, this.store);
  }

  /** Автобой: шаг по расписанию (раз в минуту). */
  autoBattleSweep(): Promise<string> {
    return this.auto.sweep().finally(() => this.readyFlush());
  }

  /** Расписание (cron): мировой босс, сезон, напоминания. */
  async tick(): Promise<string> {
    const auc = await this.auction.sweep().catch((e) => (console.error("auction", e), 0));
    const life = await this.chatlife.tick().catch((e) => (console.error("chatlife", e), [] as string[]));
    const ds = await this.dosug.tick().catch((e) => (console.error("dosug", e), [] as string[]));
    const quiet = await this.chat.news.sweep().catch((e) => (console.error("quiet", e), 0));
    const h = mskHour(this.now());
    if (h >= 9 && h < 22) await this.chat.warden.sweep().catch((e) => console.error("ward", e)); // ночью людей не тревожим
    const trk = await this.trakt.sweep().catch((e) => (console.error("trakt", e), [] as string[]));
    await this.store.warnsExpire().catch((e) => console.error("warns", e));
    await this.chat.order.sweepOnline().catch((e) => console.error("online", e));
    const hd = await this.mir.sweep().catch((e) => (console.error("mir", e), [] as string[]));
    const gh = await this.hall.expire().catch((e) => (console.error("hall", e), ""));
    const wr = await this.raskol.sweep(!!this.npc).catch((e) => (console.error("raskol", e), [] as string[]));
    const ev = await this.uevents.sweep().catch((e) => (console.error("uevents", e), 0));
    const npc = !this.npc ? "" : await npcSweep({ store: this.store, rng: this.rng, now: this.now }).catch((e) => (console.error("npc", e), "боты: ошибка"));
    const ms = await this.ownerIdFn().then((o) => o ? this.missed.weekly((v) => this.send(o, v)) : "").catch((e) => (console.error("missed", e), ""));
    const out = await runTick({
      store: this.store, vk: this.vk, rng: this.rng, now: this.now,
      news: () => this.mir.news(), npc: !!this.npc, topLink: this.topLink,
      seasonCard: async (w, sid) => {
        const p = await this.store.getPlayer(w.id), th = seasonTheme(sid)!, g = SEASON_GIFTS[th.gift];
        return await this.upload(w.id, await seasonWinCard({
          month: sid % 12, season: seasonName(sid), name: p?.name ?? "", rank: w.rank, sp: w.sp, title: w.rank === 1 ? th.first : th.next,
          prize: `${w.gems} кристаллов${w.gift ? ` и ${fmt(w.gift)} ${g.name.split(" за ")[0]}` : ""}`,
        }));
      },
      admins: [...this.admins], captcha: () => this.chat.captchaSweep(),
      donut: this.vk.other ? undefined : () => this.donut.reconcile(), // VK Donut в Телеграме нет
      paidDay: (day: string) => this.paid.tick(day),
      report: async () => {
        const owner = await this.ownerIdFn();
        if (!owner) return "сводка: владелец не задан";
        await sendTo(this.vk, this.store, [owner], await this.dailyReport());
        return "сводка: отправлена владельцу";
      },
    });
    const wt = await this.watch.sweep().catch((e) => (console.error("watch", e), ""));
    return [out, ...(wt ? [wt] : []), ...(ms ? [ms] : []), ...ds, ...(gh ? [gh] : []), ...wr, ...(npc ? [npc] : []), ...(quiet ? [`тихие новички: исключено ${quiet}`] : []), ...(ev ? [`ивенты союза: завершено ${ev}`] : []), ...(auc ? [`аукцион: завершено ${auc}`] : []), ...trk, ...hd, ...life].join("\n");
  }

  /** Отметить заход: один раз в день на человека. Учёт не должен мешать игре. */
  private visited = { d: "", ids: new Set<number>() };
  private async visit(u: number, dm: boolean): Promise<void> {
    if (!(u > 0)) return;
    const d = mskDay(this.now());
    if (this.visited.d !== d) this.visited = { d, ids: new Set() };
    if (this.visited.ids.has(u)) return;
    if (await this.store.visit(u, d, dm).catch((e) => (console.error("visit", e), false))) this.visited.ids.add(u);
  }

  /** Ошибка 9 от ВК: диалог закрыт на минуту. Повторы и новые сообщения только продлевают запрет, поэтому молчим. */
  private flooded(peer: number, e: unknown): boolean {
    const code = e instanceof VkError ? e.code : Number(String((e as Error)?.message ?? "").match(/^VK (\d+):/)?.[1] ?? 0);
    if (code !== 9) return false;
    if (this.flood.size > 1000) this.flood.clear();
    this.flood.set(peer, Date.now() + FLOOD_MS);
    return true;
  }

  /** Защита от накрутки кнопками: true - слишком часто. Окно 5 секунд, реальное время. */
  tooFast(u: number): boolean {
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
      this.pics = new Map(Object.entries(this.media).flatMap(([k, m]) => [[m.p, k], [this.attachment(k)!, k]] as [string, string][]));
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

  /** Бота добавил человек из чёрного списка: объясняем и выходим. Не выпустили - молчим, пока не позовёт кто-то другой. */
  private async unwelcome(m: IncomingMessage): Promise<boolean> {
    const a = m.action!, gid = await this.chat.groupId();
    if (a.type !== "chat_create" && !(a.type === "chat_invite_user" && gid && Number(a.member_id) === -gid)) return !!(await this.chat.extra.ext(m.peer_id)).shut;
    if (!(await blacks(this.store)).some((x) => x.id === m.from_id)) {
      if ((await this.chat.extra.ext(m.peer_id)).shut) await this.chat.extra.setExt(m.peer_id, { shut: null });
      return false;
    }
    await this.chat.extra.setExt(m.peer_id, { shut: 1 });
    await this.send(m.peer_id, { text: "⛔ Человек, который меня добавил, не может звать меня в беседы. Я выхожу.\n\nЕсли я здесь нужен, пусть меня добавит другой участник." }).catch((e) => console.error("unwelcome", e));
    await this.vk.call("messages.removeChatUser", { chat_id: m.peer_id - CHAT_PEER, member_id: -gid }).catch((e) => console.error("unwelcome leave", e));
    return true;
  }

  private async handleMessage(m: IncomingMessage): Promise<void> {
    await this.tuned();
    if (!m.from_id) return;
    await this.loadMedia();
    const inChat = isChat(m.peer_id);
    const raw = (m.text ?? "").trim();
    if (inChat && m.action && await this.unwelcome(m)) return;
    if (inChat && m.action) {
      const v = await this.chat.onAction(m).catch((e) => ({ text: this.errorText(e) }));
      if (v?.text) await this.send(m.peer_id, v);
      if (v && "joined" in v && v.joined) {
        // бота добавили: запоминаем, кто позвал, и помогаем настроить беседу
        const x = await this.chat.extra.ext(m.peer_id), again = !!(x.inv || x.kb);
        await this.setup.start(m.peer_id, !!v.rights, again).catch((e) => console.error("setup", e));
        await this.store.chatInvite(m.peer_id, Number(v.joined)).catch((e) => console.error("invite", e));
        await this.chat.extra.setExt(m.peer_id, { inv: Number(v.joined) }).catch((e) => console.error("inv", e));
        if (!again) await this.offerSetup(Number(v.joined), m.peer_id); // вернули - настройки прежние
      }
      return;
    }
    if (m.from_id < 0) return; // сообщения от сообществ не обрабатываем
    if (!inChat && this.tooFast(m.from_id)) return;
    if (!inChat && raw) {
      const v = await this.auto.input(m.from_id, raw).catch((e) => ({ text: this.errorText(e) }));
      if (v) {
        await this.send(m.peer_id, v);
        return;
      }
    }
    if (m.ref && !inChat) await this.refFromLink(m.from_id, m.ref).catch((e) => console.error("ref", e));
    if (inChat) {
      try {
        if (await this.chat.guard(m, raw)) return; // мут, бан, антиссылки
      } catch (e) {
        console.error("guard", e);
      }
    }
    if (inChat && raw && !m.payload) await this.missed.hear(m.peer_id, m.from_id, raw, await this.groupIdFn().catch(() => 0)).catch((e) => console.error("missed", e));
    if (!inChat && !m.payload) {
      const mv = await this.moving.input(m, raw).catch((e) => ({ text: this.errorText(e) }));
      if (mv) return this.send(m.peer_id, mv);
    }
    if (!inChat && !m.payload && !raw && m.attachments?.some((x) => x.type === "audio")) {
      const v = await this.chat.music!.offer(m.from_id, m.attachments);
      if (v) return this.send(m.peer_id, v);
    }
    if (!inChat && !m.payload && !raw && pictures(m).length) {
      await this.ai.load();
      const v = await this.owner.smart(m.from_id, "Посмотри на картинку и скажи, что на ней важного.", pictures(m));
      if (v) return this.send(m.peer_id, v);
    }
    if (!inChat && !m.payload && raw) {
      const w = await this.whispers.input(m.from_id, raw).catch((e) => ({ text: this.errorText(e) }));
      if (w) return this.send(m.peer_id, w);
      // пульт настроек беседы (в личке админа) ждёт текст: приветствие, правила, запретное слово…
      const v = await this.chat.panel.input(m.from_id, raw).catch((e) => ({ text: this.errorText(e) }));
      if (v) {
        if (v.text) await this.send(m.peer_id, v);
        return;
      }
    }
    // стикер Элю: в личке или ответом на его слова - отвечаем стикером
    if (!m.payload && !raw && m.attachments?.some((x) => x.type === "sticker")) {
      if (inChat) {
        const r = m.reply_message;
        if (r && r.from_id < 0 && r.from_id === -(await this.groupIdFn())) await this.sticks.back(m.peer_id, false);
        return;
      }
      if (m.from_id === await this.ownerIdFn()) await this.sticks.seen(m.attachments.find((x) => x.type === "sticker")).catch((e) => console.error("sticker", e));
      if (await this.store.getPlayer(m.from_id) && await this.sticks.back(m.peer_id, true)) return;
    }
    let payload: Payload | null = null;
    if (m.payload) {
      try {
        const p = JSON.parse(m.payload);
        if (p && typeof p === "object" && !Array.isArray(p)) payload = p;
      } catch { /* мусорный payload игнорируем */ }
    }
    if (!inChat || payload) await this.visit(m.from_id, !inChat);
    // В беседе отвечаем только на команды: /…, !…, обращение к боту или кнопку.
    const read = this.plain(raw);
    if (inChat && !payload && !read.addressed) { // своё имя и знак беседы
      const ext = await this.chat.extra.ext(m.peer_id).catch(() => null), own = ext && (ext.nm || ext.pfx) ? this.chat.order.own(ext, raw) : null;
      if (own) Object.assign(read, { text: own, addressed: true, named: true, comma: !!ext!.nm && raw.slice(ext!.nm.length).trimStart().startsWith(",") });
    }
    let addressed = read.addressed;
    let text = read.text;

    // Эль просил фото: прислали снимок без слов, ответом или следующим сообщением
    if (inChat && !payload && !raw && m.attachments?.some((x) => x.type === "photo") && ((/^🧠[^]*(?:фото|картинк)/iu.test(m.reply_message?.text ?? "") && await this.toEl(m, "")) || await this.goesOn(m, "")) && await this.chatTalk(m, "Вот фото, сделай из него мем.")) return;
    // ответ на реплику нейросети - это разговор, даже если слова похожи на команду: «напиши стих» не «напомни»
    if (inChat && !payload && !addressed && /^🧠/u.test(m.reply_message?.text ?? "") && chatty(raw) && await this.toEl(m, raw) && await this.chatTalk(m, raw)) return;

    if (inChat && !payload && !addressed) {
      const g = await this.chatlife.company.onText(m.from_id, m.peer_id, raw).catch((e) => (console.error("guess", e), null));
      if (g) return this.publish(m.peer_id, g);
      const c = await this.chatlife.croc.onText(m.from_id, m.peer_id, raw).catch((e) => (console.error("croc", e), null));
      if (c) return this.publish(m.peer_id, c);
      const f = m.attachments?.length ? await this.chat.halls!.photo(m).catch((e) => (console.error("find", e), null)) : null;
      if (f) return f.note ? this.personal(m.from_id, m.peer_id, f) : this.publish(m.peer_id, f);
      const q = await this.chatlife.party.onText(m.from_id, m.peer_id, raw).catch((e) => (console.error("party", e), null));
      if (q) return this.publish(m.peer_id, q);
      // идёт игра в слова: ход - это обычное сообщение из одного слова
      const w = await this.chatlife.onWord(m, raw).catch((e) => (console.error("word", e), null));
      if (w) {
        if (w.note) await this.personal(m.from_id, m.peer_id, { text: w.note, note: true });
        return;
      }
    }

    // рядом другой чат-менеджер: отвечаем только на кнопки и когда зовут по имени
    if (inChat && !payload && !read.named && (await this.chat.extra.ext(m.peer_id).catch(() => ({} as ChatExt))).quiet) return;
    // «с наступающим», «с 8 марта», «с хэллоуином»: подарок раз за праздник; РП ответом человеку идёт следом, как обычно
    if (inChat && !payload && raw && await this.newyear.hear(m.peer_id, m.from_id, raw).catch((e) => (console.error("newyear", e), false)) && !m.reply_message) return;
    // команда целым сообщением работает и без «Эль»; ответом человеку - по прежним правилам
    let known = false;
    // «топ чатов», «мешок», «кинь кубик»: то же самое другими словами; своё слово беседы важнее
    if (inChat && !payload && !m.reply_message && !m.fwd_messages?.length) {
      const w = solo(text);
      if (w && (await this.chat.extra.prepare(m.peer_id, text).catch(() => null))?.text === text) {
        text = w;
        if ((await this.chat.extra.ext(m.peer_id).catch(() => ({} as ChatExt))).loose !== false) addressed = known = true; // фраза длинная и ясная, имя не нужно
      }
    }
    if (inChat && !payload && !addressed && this.strict && lone(text) && !this.chat.target(m, text) && (await this.chat.extra.ext(m.peer_id).catch(() => ({} as ChatExt))).loose !== false) addressed = true;

    // «полка» сама по себе - книги, а ответом человеку - его полка подарков, как на кнопке в карточке
    if (inChat && !payload && (m.reply_message?.from_id ?? 0) > 0) text = /^полка$/i.test(text) ? "полка подарков" : /^карточка$/i.test(text) ? "стата" : text;

    let view: View, come: View | null = null;
    let said = text, unknown = false;
    // «эль мир прекрасен» - разговор, а не весть во все беседы
    if (inChat && !payload && read.named && !read.comma && /^мир\s+(?!(?:вкл|выкл)$)/i.test(text)) return;
    if (inChat) this.chat.forget(m.peer_id, m.from_id);
    try {
      if (!inChat && m.ref === "web" && (payload?.command === "start" || (!payload && /^(начать|старт|start|привет)?$/i.test(text)))) {
        view = { ...(await this.route(m.from_id, m.peer_id, { a: "web" })), at: { a: "web" } }; // пришёл с сайта за ссылкой
      } else if ((come = !inChat && m.ref && (payload?.command === "start" || (!payload && /^(начать|старт|start|привет|меню|\+|да|хай|ку|здравствуйте|добрый (день|вечер)|привет!)?[.!)]*$/i.test(text))) ? await this.arrive(m.from_id, m.ref) : null)) {
        view = come; // пришёл по вызову друга или под знамя группы
      } else if (payload?.command === "start") {
        view = await this.route(m.from_id, m.peer_id, { a: "start" });
      } else if (inChat && addressed && /^меню$/i.test(text)) {
        view = { ...this.chatMenu("root"), fresh: true }; // меню беседы - и тем, у кого нет героя
      } else if (payload && typeof payload.a === "string") {
        view = await this.route(m.from_id, m.peer_id, payload);
      } else {
        if (inChat) {
          // алиасы беседы и отключённые команды
          const mine = await this.chat.extra.prepare(m.peer_id, text);
          let pr = addressed && mine.text === text && !mine.off ? { ...mine, text: await this.missed.fix(text) } : mine;
          const full = habit(pr.text);
          // «рул» - это тоже «рулетка»: отключение и лимиты действуют и на короткое слово
          if (!pr.off && full !== pr.text) pr = { ...pr, off: (await this.chat.extra.prepare(m.peer_id, full)).off, text: full };
          if (pr.off) {
            if (read.comma && await this.first(m.peer_id)) await this.personal(m.from_id, m.peer_id, { text: `🔕 «${pr.off}» в этой беседе выключили админы.`, note: true });
            return;
          }
          pr.text = tidy(pr.text, addressed);
          if (!addressed) {
            const cmd = this.strict && figures(pr.text) && !(clearSum(pr.text) && (await this.chat.extra.ext(m.peer_id)).loose !== false) ? null : await this.meant(m, pr.text, text);
            if (cmd === null && (await this.toEl(m, pr.text) || await this.goesOn(m, raw))) return void await this.chatTalk(m, raw);
            if (cmd === null) return this.nearly(m, pr.text); // обычная речь: «бан бы тебе», «капча достала»
            pr.text = cmd;
          }
          const wait = await this.chat.order.blocked(m.peer_id, m.from_id, pr.text);
          if (wait) return this.personal(m.from_id, m.peer_id, { text: wait, note: true });
          if (read.addressed) this.talking(m.peer_id, m.from_id);
          // своё слово беседы (алиас) имени не требует
          else if (!known && this.strict && habit(text) === pr.text && !sharp(text) && await this.unasked(m, pr.text)) return;
          text = said = await this.chat.shield.byName(m, pr.text);
        }
        // «кто ты» ответом на сообщение спрашивают о человеке, а не о боте
        const tab = inChat && addressed && !(m.reply_message && /кто/i.test(text)) ? TAB_WORDS.find(([re]) => re.test(bare(text)))?.[1] : undefined, set = inChat && addressed ? SET_WORDS[bare(text)] : undefined;
        const game = inChat && addressed ? ChatGames.WORDS[text.toLowerCase()] : undefined;
        // справка в беседе - и без обращения, и тем, у кого нет героя
        const about = !inChat || addressed ? helpOn(text, inChat, inChat && /^\S+\s/.test(text) && (await this.chat.extra.ext(m.peer_id)).rp18 !== false) : null;
        const asked = inChat || m.reply_message || m.fwd_messages?.length ? null : updatesFor(text, this.now()), news = asked && !(await this.busy(m.from_id)) ? asked : null;
        const boss = !news && text && !(!inChat && await this.busy(m.from_id)) && (!inChat || addressed) ? await this.owner.text(m, text) : null;
        const mail = !inChat && text ? await this.letter(m.from_id, text) : null;
        if (mail) view = mail;
        else if (news) view = news;
        else if (boss) view = boss;
        else if (about) view = about;
        else if (tab) view = tab === "help" ? guideChat(await this.dmLink()) : { ...this.chatMenu(tab), fresh: true };
        else if (set) view = await this.openPanel(m.from_id, m.peer_id, set);
        else if (inChat && /^(помощь|справка|help)$/i.test(text)) view = guideChat(await this.dmLink());
        else if (inChat ? addressed && isShelfWord(bare(text)) : isShelfWord(text)) view = shelf(!inChat || (await this.chat.extra.ext(m.peer_id)).rp18 !== false, this.now());
        else if (inChat && addressed && bookWord(bare(text), this.now())) view = bookWord(bare(text), this.now(), (await this.chat.extra.ext(m.peer_id)).rp18 !== false)!;
        else if (inChat && /^команды$/i.test(text)) view = guideChat(await this.dmLink());
        else if (inChat && /^команды беседы$/i.test(text)) view = chatCommands("game");
        else if (inChat && /^(?:короткие слова|коротко|сокращения)$/i.test(text)) view = { text: shortList(), priv: true };
        else if (inChat && /^переезд$/i.test(text)) view = await this.toAdmin(m.from_id, m.peer_id, await this.moving.start(m.peer_id, m.from_id));
        else if (inChat && /^настройки( беседы)?$/i.test(text)) view = await this.openPanel(m.from_id, m.peer_id);
        else if (inChat && /^(?:проверка беседы|проверить беседу|проверь беседу|что не настроено|что настроить)$/i.test(text)) view = await this.openPanel(m.from_id, m.peer_id, "ch");
        else if (inChat && addressed && /^(?:позвать человека|позови человека|живой человек|оператор|поддержка|вопрос человеку)$/i.test(text)) view = { text: "🙋 Напишите мне в личку «позвать человека»: вопрос прочтёт человек и ответит там же.", kb: inline([[await this.dmLink()]]), note: true };
        else if (game) view = { ...(await this.playGame(m.from_id, m.peer_id, game)), fresh: true };
        else view = (inChat ? await this.chatNet(m, text, addressed) : (await this.helpers.command(m.from_id, text.toLowerCase().replace(/ё/g, "е").trim())) ?? (await this.plainWord(m, text)) ?? (await this.dosugText(m.from_id, text))) ?? (await this.chat.command(m, text)) ?? (unknown = true, await this.command(m, text, addressed, inChat && read.named && !read.comma));
        if (inChat && read.named && !view.text && !view.snack && /^роль\s+\S/i.test(text)) {
          view = { text: "🎭 Роль берут в сцене, а её сейчас нет.\nНачать: «сцена»", note: true };
          unknown = false;
        }
        // звали прямо, а команды такой нет: молчать невежливо, но и повторяться часто незачем
        if (inChat && unknown && !view.snack && (!view.text || (addressed && better(view.text, text))) && (addressed ? read.comma || /\?\s*$/.test(raw) || SUM.test(text) : await this.toEl(m, text) || await this.goesOn(m, raw)) && await this.chatTalk(m, text)) return;
        if (inChat && read.comma && unknown && !view.text && !view.snack) {
          await this.missed.note(m.peer_id, m.from_id, text).catch((e) => console.error("missed", e));
          if (await this.first(m.peer_id)) view = this.puzzled();
        }
      }
      if (inChat && !payload && view.text && this.chat.forAdmin(m.peer_id, m.from_id, text, view)) view = await this.toAdmin(m.from_id, m.peer_id, view);
      else if (inChat && !payload && view.text) view = await this.hint(m.from_id, m.peer_id, view);
    } catch (e) {
      // сбой в беседе: извиняемся редко и только перед тем, кто звал
      if (inChat && !(e instanceof GameError) && !(e instanceof DbError)) return this.stumble(m.peer_id, e, !!payload || addressed || MOD_TEXT.test(text));
      view = { text: this.errorText(e), note: true, ...(inChat && e instanceof GameError && e.kb ? { kb: e.kb as Keyboard } : {}) };
    }
    if (inChat && !view.text && view.snack) view = { text: view.snack, note: true }; // с кнопки это была бы всплывашка
    if (inChat && view.text && !view.kb && NEED_HERO.test(view.text)) view = { ...view, kb: inline([[await this.dmLink()]]) }; // нужен герой - вот дверь
    if (!view.text) return;
    if (!inChat) {
      const seen = view.at ?? (payload?.a ? payload : payload?.command === "start" ? { a: "start" } : null);
      const at = seen?.a === "start" ? { a: "home" } : seen; // «меню», «начать» - это главная
      if (at) view = this.dress(at, await this.polish(m.from_id, at, view));
      view = await this.bottom(m.from_id, at, view, true);
      await this.leads(m.peer_id, view);
      await this.send(m.peer_id, view);
      await this.newKeyboard(m.from_id, view).catch((e) => console.error("keyboard", e));
      await view.after?.().catch((e) => console.error("after", e));
      await this.grown(m.from_id).catch((e) => console.error("grown", e));
    }
    else if (!view.photo && !view.pic && !view.tpl && !view.open && (void (view.text.startsWith("🧠") && await this.spoke(m)), view.priv || view.note || (payload?.a ? personalPress(payload) : personalText(said)))) {
      await this.personal(m.from_id, m.peer_id, view);
    } else await this.publish(m.peer_id, { ...view, fresh: true }, undefined, m.from_id);
    if (inChat && !payload && addressed) await this.sticks.after(m.peer_id, text).catch((e) => console.error("sticker", e));
  }

  /** Запоминаем, кому Эль сейчас ответил и на какое по счёту сообщение беседы. */
  private async spoke(m: IncomingMessage, pic = false): Promise<void> {
    this.talking(m.peer_id, m.from_id); // и команды ещё три минуты понимаю без имени
    if (m.conversation_message_id) await this.store.kvSet(`ai_next:${m.peer_id}`, `${m.from_id}|${m.conversation_message_id}|${this.now()}|${pic ? 1 : 0}`).catch((e) => console.error("ai next", e));
  }
  /** Это сообщение идёт сразу за ответом Эля тому же человеку: между ними никто не вклинился (одно чужое сообщение прощаем). */
  private async goesOn(m: IncomingMessage, raw: string): Promise<boolean> {
    if (!m.conversation_message_id || m.reply_message || (raw && (!asks(raw) || !chatty(raw)))) return false;
    const [u, id, at, pic] = ((await this.store.kvGet(`ai_next:${m.peer_id}`).catch(() => null)) ?? "").split("|").map(Number);
    return (!!raw || pic === 1) && u === m.from_id && m.conversation_message_id > id && m.conversation_message_id - id <= 3 && this.now() - at < 3 * 60_000;
  }
  /** Ответили на слова самого Эля: на реплику нейросети - любым текстом, на остальное - только вопросом. */
  private async toEl(m: IncomingMessage, text: string): Promise<boolean> {
    const r = m.reply_message;
    return !!r && r.from_id < 0 && r.from_id === -(await this.groupIdFn()) && (/^🧠/u.test(r.text ?? "") || /\?\s*$/.test(text) || SUM.test(text));
  }
  /** Нейросеть попросила выполнить безобидную команду (aiact.ts). Запреты и лимиты беседы действуют и на неё. */
  private async aiDo(m: IncomingMessage, act: Act): Promise<{ text: string; photo?: string; bad?: boolean }> {
    const peer = m.peer_id, u = m.from_id, cmd = act.cmd;
    try {
      const off = (await this.chat.extra.prepare(peer, cmd)).off;
      if (off) return { text: `«${off}» в этой беседе выключили админы.`, bad: true };
      const wait = await this.chat.order.blocked(peer, u, cmd);
      if (wait) return { text: wait, bad: true };
      if (/^(?:мем|дем)/i.test(cmd) && SWEAR_RE.test(cmd)) return { text: "Надпись вышла грубой. Попросите ещё раз, придумаю другую.", bad: true };
      const m2 = { ...m, text: cmd }, v = act.art ? await this.memes.onArt(peer, u, act.art, cmd) : (await this.chatNet(m2, cmd, true)) ?? (await this.chat.command(m2, cmd));
      return v?.text ? { text: v.text, ...(v.photo ? { photo: v.photo } : {}) } : { text: "Не вышло. Попробуйте сказать иначе.", bad: true };
    } catch (e) {
      if (e instanceof GameError) return { text: e.message, bad: true };
      console.error("ai do", cmd.split(" ")[0], e);
      return { text: "Не вышло, попробуйте чуть позже.", bad: true };
    }
  }
  /** Разговор с нейросетью в беседе. false - не вышло, пусть отвечает обычный порядок. В первый раз предупреждаем, куда уходят слова, а сам вопрос не отправляем. */
  private async chatTalk(m: IncomingMessage, text: string): Promise<boolean> {
    const ok = await this.talkNet(m, text);
    if (ok) await this.sticks.after(m.peer_id, text).catch((e) => console.error("sticker", e));
    return ok;
  }
  /** «переведи …»: те же предупреждение и выключатель, что у разговора с нейросетью. */
  private async translate(m: IncomingMessage, text: string, to: string): Promise<View> {
    const peer = m.peer_id, ext = await this.chat.extra.ext(peer);
    await this.ai.load();
    if (!this.ai.ready || ext.ai === false || await this.chat.order.blocked(peer, m.from_id, "нейросеть")) return { text: "🌐 Переводит нейросеть, а в этой беседе она выключена.", note: true };
    if (!ext.ait) {
      await this.chat.extra.setExt(peer, { ait: true });
      return { text: "🌐 Переводит нейросеть: текст, который вы просите перевести, уйдёт внешнему сервису. Имена, ссылки и телефоны я убираю.\n\nСогласны - повторите просьбу. Выключить для всей беседы: «Эль, нейросеть выкл», для админов." };
    }
    const v = await this.aihelp.translate(peer, m.from_id, text, to);
    if (!v) return { text: "🌐 Перевод сейчас не вышел. Попробуйте чуть позже.", note: true };
    if (v.note) return v;
    if ((await this.store.chat(peer)).antimat && SWEAR_RE.test(v.text)) return { text: "🌐 В переводе вышел мат, а в этой беседе договорились без него.", note: true };
    return { text: `🌐 ${to[0].toUpperCase()}${to.slice(1)}:\n\n${v.text}` };
  }
  private async talkNet(m: IncomingMessage, text: string): Promise<boolean> {
    const sum = solve(text);
    if (sum) return await this.send(m.peer_id, { text: sum }), true;
    const peer = m.peer_id, ext = await this.chat.extra.ext(peer);
    await this.ai.load();
    if (!this.ai.ready || ext.ai === false || await this.chat.order.blocked(peer, m.from_id, "нейросеть")) return false;
    if (!ext.ait) {
      await this.chat.extra.setExt(peer, { ait: true });
      await this.send(peer, { text: "🧠 Теперь со мной можно просто поговорить: «Эль, как дела?» или ответьте на моё сообщение.\n\nОтвечает нейросеть, она может ошибаться. Вопрос и сообщение, на которое вы отвечаете, уйдут внешнему сервису без имён и ссылок, поэтому личного не пишите.\n\nАдмин может выключить это: «Эль, настройки», раздел «Живое».\n\nА теперь повторите вопрос, отвечу." });
      await this.spoke(m);
      return true;
    }
    const r = m.reply_message, v = await this.aihelp.chat(peer, m.from_id, text, (r?.text ?? "").replace(/^🧠\s*/u, "").slice(0, 300), !!photoUrl(m));
    if (!v) return false;
    if (v.act) {
      const got = await this.aiDo(m, v.act);
      await v.save!(got.photo ? "картинка отправлена" : got.text);
      v.text = got.bad ? `🧠 ${got.text}` : /^🖼 Держите$/.test(got.text) ? v.text : `${v.text}\n\n${got.text}`.slice(0, 4000);
      if (got.photo) v.photo = got.photo;
    }
    if (v.note) await this.personal(m.from_id, peer, v);
    else {
      await this.spoke(m, !v.act && /фото|картинк/i.test(v.text));
      // ответом на вопрос, чтобы в шумной беседе было видно, кому
      const msg = { peer_id: peer, random_id: Math.floor(Math.random() * 2_000_000_000), message: v.text, disable_mentions: 1, dont_parse_links: 1, ...(v.photo ? { attachment: v.photo } : {}) }, id = m.conversation_message_id;
      try {
        await this.vk.call("messages.send", { ...msg, ...(id ? { forward: JSON.stringify({ peer_id: peer, conversation_message_ids: [id], is_reply: true }) } : {}) });
      } catch (e) { // вопрос успели удалить: отвечаем просто так
        if (!(e instanceof VkError) || !id) throw e;
        await this.send(peer, v);
      }
    }
    return true;
  }

  /** «Не понял» в беседе говорим не чаще раза в пару минут. true - сейчас можно. */
  private async first(peer: number): Promise<boolean> {
    return !(await this.store.use(peer, 0, "не понял", 0, HUSH_MS / 60_000, mskDay(this.now()), this.now()));
  }
  private puzzled(): View {
    return {
      text: PUZZLED[Math.floor(this.rng() * PUZZLED.length)], note: true,
      kb: inline([[btn.cb("📋 Меню", { a: "cm", t: "root" }, "primary"), btn.cb("❓ Помощь", { a: "hlp" })]]),
    };
  }

  /** Обычные слова без «Эль» не трогаем. В тестах выключено: там беседа с откликом на все команды. */
  strict = true;
  private talks = new Map<string, number>();
  /** Человек обратился или нажал кнопку: пару минут понимаем его и без имени. */
  private talking(peer: number, u: number): void {
    const now = this.now();
    if (this.talks.size > 2000) for (const [k, t] of this.talks) if (now - t > TALK_MS) this.talks.delete(k);
    this.talks.set(`${peer}:${u}`, now);
  }
  /** Модерация и тексты беседы без «Эль»: только чёткая команда. null - это разговор. */
  private async meant(m: IncomingMessage, text: string, raw: string): Promise<string | null> {
    const own = (await this.chat.extra.ext(m.peer_id)).aliases ?? {}, whole = raw.toLowerCase().replace(/ё/g, "е").trim();
    if (Object.keys(own).some((a) => a.toLowerCase().replace(/ё/g, "е") === whole)) return text; // своё слово беседы
    const k = spoken(text, raw);
    if (k !== "name") return k === "ok" || (sharp(raw) && habit(raw.trim()) !== raw.trim()) ? text : null;
    const v = await this.chat.shield.byName(m, text);
    return (v !== text ? restOk(v) : sureName(text) && !this.chat.target(m, text)) ? v : null;
  }
  /** Админ ответил человеку «варн достал»: в беседе молчим, а в личке один раз говорим, как наказать с любой причиной. */
  private async nearly(m: IncomingMessage, text: string): Promise<void> {
    const to = this.chat.target(m, text);
    if (!to || to === m.from_id || !almost(text)) return;
    const me = await this.chat.perms(m.peer_id, m.from_id);
    if (me.rank < 1 || (await this.store.chatMember(m.peer_id, m.from_id)).ext?.ph) return;
    await this.store.memberExt(m.peer_id, m.from_id, { ph: true });
    const w = text.trim().slice(0, 60).replace(/[\[\]|@*]/g, ""), verb = w.split(/\s/)[0].toLowerCase();
    await this.send(m.from_id, { text: `🤔 «${w}»: я не понял, это команда или разговор, и никого не тронул.\n\nСо сроком или обычной причиной имя не нужно: «${verb}», «${verb} спам»${verb === "кик" ? "" : `, «${verb} 1д достал»`}.\nС любой другой причиной позовите меня: «Эль, ${w}».\n\nБольше об этом не напомню.` }).catch(() => {});
  }
  /** Простое слово без обращения: молчим. Один раз на беседу рассказываем, как теперь звать. */
  private async unasked(m: IncomingMessage, text: string): Promise<boolean> {
    const target = !!this.chat.target(m, text), word = needName(text, target);
    if (!word || (target && rpFind(text)) || this.now() - (this.talks.get(`${m.peer_id}:${m.from_id}`) ?? -TALK_MS) < TALK_MS) return false;
    const ext = await this.chat.extra.ext(m.peer_id);
    if (ext.loose !== false) return !!needCall(text, target);
    if (!ext.told && word.length > 2 && word === text.toLowerCase().replace(/ё/g, "е").trim()) {
      await this.chat.extra.setExt(m.peer_id, { told: true });
      await this.send(m.peer_id, { text: `🗣 Чтобы не встревать в разговор, на простые слова я теперь отвечаю по имени: «Эль, ${word}».\n\nМодерация, репутация и РП работают как раньше. Админ может вернуть всё в настройках: «Общение», «Отклик».` });
    }
    return true;
  }

  /** Текст без обращения к боту: «Эль, стата», «эль мут 30м», «/меню». */
  /** comma - к боту обратились прямо, с запятой после имени: «Эль, …». Без запятой это может быть и разговор о нём. */
  private plain(raw: string): { text: string; addressed: boolean; named: boolean; comma: boolean } {
    const comma = CALL_RE.test(raw);
    let text = raw.replace(/^\[(club|public)\d+\|[^\]]*\]\s*[,:]?\s*/i, "");
    const called = text !== raw, named = BOT_NAME_RE.test(text);
    if (named) text = text.replace(BOT_NAME_RE, "");
    const addressed = text !== raw || /^[\/!]/.test(text);
    text = text.replace(/^[\/!]\s*/, "").trim();
    return { text: named && !text ? "меню" : text, addressed, named: called || named, comma }; // просто «Эль» - меню
  }

  /** Личка: подпись нижней кнопки, набранная словом, и простые слова о помощи (care.ts). */
  private async plainWord(m: IncomingMessage, text: string): Promise<View | null> {
    const u = m.from_id;
    if (!text || m.reply_message || m.fwd_messages?.length) return null;
    const at = byLabel(text) ?? (eventActive(this.now()) && /^\P{L}*ярмарка$/iu.test(text) ? { a: "ev" } : undefined);
    if (!at && !care(text)) return null;
    if (at?.a === "how" && /^промокод$/i.test(text)) return null; // у слова своя команда: владельцу она показывает список кодов
    const p = await this.store.getPlayer(u);
    // выбирает имя или отвечает на письмо: это его слова, а не кнопка
    if (p && (p.banned || p.data.askName || this.hall.waiting(p) || this.bottle.waiting(p) !== null || this.social.replyTarget(p))) return null;
    // «Досуг» ждёт запись или слово: «спасибо» пойдёт в дневник, «сумка» станет попыткой
    if (/^\p{L}/u.test(text)) {
      const own = await this.dosug.input(u, p, text, !!at);
      if (own) return own;
    }
    // без героя и до открытия раздела «досуг» ведёт в «Забавы»: они доступны всем
    if (at) return !p || (at.c === "uy" && !secOpen(p, "uy")) ? null : { at, ...(await this.route(u, u, at)) };
    return care(text)!({ id: p?.num, fight: !!p?.data.battle, low: p ? this.mainKeyboard(p) : undefined });
  }

  /** Режим письма (кнопка «Ответить»/«Написать»): следующее сообщение в личке - его слова, а не команда и не вопрос боту. */
  private async letter(u: number, text: string): Promise<View | null> {
    const me = await this.store.getPlayer(u);
    if (!me || me.banned || me.data.askName) return null;
    const why = this.hall.waiting(me);
    if (why) return this.hall.reason(u, why, text);
    const bt = this.bottle.waiting(me);
    if (bt !== null) {
      // «меню» посреди письма - человек уходит, а не отвечает незнакомцу
      if (!/^\P{L}*(?:меню|главная|начать|старт|start|помощь)$/iu.test(text.trim())) return this.bottle.text(u, bt, text);
      await this.bottle.cancel(u);
      return null;
    }
    const to = this.social.replyTarget(me);
    if (!to) return null;
    return /^(отмена|отменить|стоп)$/i.test(text.trim()) ? this.social.cancelReply(u) : this.social.write(u, to, text);
  }

  /** Герой выбирает имя, пишет письмо или отвечает на него: это его слова, а не просьба. */
  private async busy(u: number): Promise<boolean> {
    const p = await this.store.getPlayer(u);
    return !!p && !!(p.banned || p.data.askName || this.hall.waiting(p) || this.bottle.waiting(p) !== null || this.social.replyTarget(p));
  }

  /** Личка: ответ на вопрос из «Досуга» (слово дня, запись в дневник…) или его название. */
  private async dosugText(u: number, text: string): Promise<View | null> {
    if (!text) return null;
    const me = await this.store.getPlayer(u);
    if (me?.banned) return null;
    const k = text.toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ").trim();
    if (k === "записка" || k === "анонимка" || k === "валентинка") return this.whispers.menu(u, k === "валентинка");
    if (/^(?:дурак|в дурака|игра в дурака|сыграть в дурака|дурак с эль)$/.test(k)) return this.durak.solo(u, null);
    const own = await this.dosug.input(u, me, text, Object.hasOwn(DOSUG_WORDS, k) || SCREEN_WORDS.has(k) || deloWord(k));
    if (own) return own;
    if (!me?.data.askName) {
      const biz = await this.delo.word(u, me, text);
      if (biz) return biz;
    }
    if (!Object.hasOwn(DOSUG_WORDS, k)) return null;
    const [a, x, g] = DOSUG_WORDS[k].split(":"), at = { a, ...(x ? { x } : {}), ...(g ? { k: g } : {}) };
    return { ...(await this.route(u, u, at)), at };
  }

  /** Сообщения, которые идут перед экраном. */
  private async leads(peer: number, v: View): Promise<void> {
    for (const x of v.lead ?? []) await this.send(peer, x).catch((e) => console.error("lead", e));
  }

  /** Команды между беседами: союз, мир, почта, казна, ивенты. */
  private async chatNet(m: IncomingMessage, text: string, addressed: boolean): Promise<View | null> {
    const dk = await this.durak.command(m.peer_id, m.from_id, text.toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ").replace(/\s*\[(?:id|club|public)\d+\|[^\]]*\]\s*/g, " ").trim(), this.chat.target(m, text), addressed);
    if (dk) return dk;
    const hi = addressed && !this.chat.target(m, text) ? hail(text, this.now(), this.rng) : null;
    if (hi) return { text: hi, plain: true };
    return (await this.gifts.command(m, text, addressed)) ?? (await this.sparks.command(m, text, addressed)) ?? (await this.delo.command(m, text, this.chat.target(m, text))) ?? (await this.whispers.command(m, text)) ?? (await this.union.command(m, text, addressed)) ?? (await this.bank.command(m, text, addressed)) ?? (await this.paid.command(m, text)) ?? (await this.uevents.command(m, text, addressed)) ?? (await this.chatlife.command(m, text, addressed));
  }

  /** Сообщение участника; в беседе заодно держим живые карточки внизу чата. */
  onMessage(m: IncomingMessage): Promise<void> {
    return within(m.peer_id, () => this.store.event(() => this.message1(m)));
  }
  private async message1(m: IncomingMessage): Promise<void> {
    try {
      await this.handleMessage(m);
    } catch (e) {
      const direct = !!m.payload || this.plain((m.text ?? "").trim()).addressed;
      if (!(e instanceof GameError)) await this.stumble(m.peer_id, e, !isChat(m.peer_id) || direct);
    } finally {
      if (isChat(m.peer_id) && m.conversation_message_id) {
        await this.cards.bump(m.peer_id, m.conversation_message_id).catch((e) => console.error("cards", e));
      }
      await this.readyFlush();
    }
  }

  private sorryAt = new Map<number, number>();
  /**
   * Что-то сломалось посреди события. Записываем и, если человек ждал ответа, извиняемся: в беседе не чаще раза в пару минут.
   * Не ответил сам ВК - писать через него же бесполезно.
   */
  private async stumble(peer: number, e: unknown, waits: boolean): Promise<void> {
    const text = this.errorText(e), now = this.now();
    this.flooded(peer, e);
    if (!waits || /^VK -?\d/.test(String((e as Error)?.message))) return;
    if (isChat(peer)) {
      if (now - (this.sorryAt.get(peer) ?? -HUSH_MS) < HUSH_MS) return;
      if (this.sorryAt.size > 1000) this.sorryAt.clear();
      this.sorryAt.set(peer, now);
    }
    await this.send(peer, { text }).catch((x) => console.error("sorry", x));
  }

  /** Личный ответ в беседе: у участника одно сообщение. Нажал в своём - правим его, иначе новое внизу, а прежнее исчезает. */
  /** Личное сообщение в беседе: кнопки только для вызвавшего. Чьи они, написано внизу. */
  private async owned(v: View, u = 0): Promise<View> {
    if (!v.kb?.inline) return v;
    const kb = { ...v.kb, buttons: v.kb.buttons.map((r) => r.map((b) => {
      const a = b.action as { type?: string; payload?: string };
      if (!u || a.type !== "callback" || !a.payload) return b;
      const p = JSON.parse(a.payload) as Payload, own = JSON.stringify({ ...p, o: u });
      return p.o !== undefined || own.length > 255 ? b : { ...b, action: { ...b.action, payload: own } };
    })) } as typeof v.kb;
    const who = new Set(kb.buttons.flat().map((b) => b.action as { type?: string; payload?: string }).filter((a) => a.type === "callback").map((a) => Number(JSON.parse(a.payload ?? "{}").o) || 0)), one = [...who][0];
    if (who.size !== 1 || !(one > 0) || v.text.includes(OWN_MARK)) return { ...v, kb };
    return { ...v, kb, text: `${v.text}\n\n${OWN_MARK} ${await this.chat.link(one)}` };
  }
  private async personal(u: number, chat: number, v: View, cmid?: number): Promise<void> {
    v = await this.owned(v, u);
    const slot = `u:${u}`;
    if (cmid && !v.note && (await this.cards.live(chat, slot).catch(lost)) === cmid) {
      await this.cards.update(chat, slot, v).catch(lost);
      await this.edit(chat, cmid, v);
    } else await this.show(chat, slot, v);
  }
  /** Карточка внизу чата. ВК её не принял - тот же текст уходит обычным сообщением. */
  private async show(chat: number, slot: string, v: View): Promise<void> {
    try {
      await this.cards.show(chat, slot, v);
    } catch (e) {
      if (!REFUSED.test(String((e as Error)?.message))) throw e; // связь оборвалась: сообщение могло дойти, второе не шлём
      console.error("card show", e);
      await this.send(chat, { ...v, raw: true });
    }
  }

  /** Общее сообщение беседы. Карточки игр правим на месте, даже если нажали на старую копию. */
  private async publish(chat: number, v: View, ev?: { cmid?: number; payload: Payload }, u = 0): Promise<void> {
    v = await this.owned(v, pagesOnly(v) ? u : 0);
    // начали общее из личного меню: меню остаётся хозяину, общее приходит своим сообщением
    if (u && !v.fresh && ev?.cmid && ev.payload.o !== undefined && (await this.cards.live(chat, `u:${u}`).catch(lost)) === ev.cmid) v = { ...v, fresh: true };
    const pressed = slotOf(ev?.payload), slot = v.tpl || (v.photo && !v.until) ? null : viewSlot(v);
    if (v.pic && v.fresh && !slot) return this.withPic(chat, v);
    if (slot) {
      const live = !v.fresh && pressed === slot ? (await this.cards.update(chat, slot, v).catch(lost)) || ev?.cmid : 0;
      if (live) await this.edit(chat, live, v);
      else {
        await this.show(chat, slot, v);
        if (v.pic) await this.slotPic(chat, slot, v);
      }
      return;
    }
    // игра закончилась: карточка больше не нужна
    const old = pressed ? (await this.store.cardDrop(chat, pressed).catch(lost)) ?? 0 : 0;
    if (!v.fresh && !v.tpl && (old || ev?.cmid)) return this.edit(chat, old || ev!.cmid!, v);
    await this.send(chat, v);
    if (old) await this.cards.remove(chat, [old]);
  }

  /** Картинка к живой карточке. Пока рисовали, вопрос закрыли или сменили - она уже не нужна. */
  private async slotPic(chat: number, slot: string, v: View): Promise<void> {
    try {
      const cmid = await this.cards.live(chat, slot), photo = cmid ? await v.pic!() : "";
      if (photo && (await this.cards.live(chat, slot)) === cmid) await this.cards.sync(chat, slot, { ...v, text: v.short ?? v.text, photo });
    } catch (e) {
      console.error("slot pic", e);
    }
  }

  /** Сначала текст, потом картинка в то же сообщение. Не вышла - остаётся текст. */
  private async withPic(chat: number, v: View): Promise<void> {
    const cmid = await this.cards.post(chat, v).catch(async (e) => {
      if (!REFUSED.test(String((e as Error)?.message))) throw e;
      console.error("pic post", e);
      await this.send(chat, { ...v, raw: true });
      return 0;
    });
    if (!cmid) return;
    try {
      await this.vk.call("messages.edit", this.editing(chat, cmid, { ...v, photo: await v.pic!() }));
    } catch (e) {
      console.error("pic", e);
    }
  }

  onEvent(ev: IncomingEvent): Promise<void> {
    return within(ev.peer_id, () => this.store.event(() => this.event1(ev)));
  }
  private async event1(ev: IncomingEvent): Promise<void> {
    try {
      await this.handleEvent(ev);
    } catch (e) {
      await this.stumble(ev.peer_id, e, true);
    } finally {
      await this.readyFlush();
    }
  }

  private async handleEvent(ev: IncomingEvent): Promise<void> {
    await this.tuned();
    await this.loadMedia();
    await this.visit(ev.user_id, !isChat(ev.peer_id));
    if (isChat(ev.peer_id)) this.talking(ev.peer_id, ev.user_id);
    let payload: Payload = {};
    if (typeof ev.payload === "string") {
      try { payload = JSON.parse(ev.payload); } catch { payload = {}; }
    } else if (ev.payload && typeof ev.payload === "object") payload = ev.payload;

    let view: View | null = null;
    let snack: string | undefined, gone = 0;
    // в личке узнаём, не ушло ли сообщение наверх, пока готовим ответ
    const last = !this.vk.pack && !isChat(ev.peer_id) && ev.conversation_message_id ? this.lastCmid(ev.peer_id) : null;
    if (this.tooFast(ev.user_id)) {
      snack = "⏳ Не так быстро 🙂";
    } else if ((this.flood.get(ev.peer_id) ?? 0) > Date.now()) {
      snack = "⏳ ВК просит паузу. Нажми снова через минуту";
    } else if (payload.o !== undefined && Number(payload.o) !== ev.user_id) {
      snack = "Это не ваша кнопка. Вызовите такое же сообщение сами 🙂";
    } else if (typeof payload.a !== "string") {
      snack = "Эта кнопка уже не работает. Откройте экран заново.";
    } else {
      try {
        if (!isChat(ev.peer_id) && payload.cp) throw new GameError("Меню беседы теперь в самой беседе: «Эль, меню».");
        view = await this.route(ev.user_id, ev.peer_id, payload);
        snack = view.snack;
        if (!isChat(ev.peer_id) && snack && view.text && !needSnack(snack, view.text)) snack = undefined;
        // личному с короткой пометкой хватит всплывашки
        if (isChat(ev.peer_id) && (view.priv || view.note) && view.snack) view = null;
      } catch (e) {
        snack = signed(this.errorText(e)).slice(0, 90);
      }
    }
    const reply = {
      event_id: ev.event_id, user_id: ev.user_id, peer_id: ev.peer_id,
      ...(snack ? { event_data: { type: "show_snackbar", text: snack.slice(0, 90) } } : {}),
    };
    const answer = () => this.vk.call("messages.sendMessageEventAnswer", reply).catch((e) => console.error("eventAnswer", e));
    // простой экран в личке уходит вместе с ответом на кнопку одним запросом
    const packed = !!this.vk.pack && !!view?.text && !isChat(ev.peer_id) && [view, ...(view.lead ?? [])].every((v) => !v.tpl && !v.pre && !v.clearKb);
    if (!packed) await answer();
    if (!view?.text) return void (await view?.after?.().catch((e) => console.error("after", e)));
    if (packed) {
      const at = view.at ?? payload, cmid = ev.conversation_message_id ?? 0;
      let old = view;
      try {
        view = old = this.dress(at, await this.polish(ev.user_id, at, view));
        view = await this.bottom(ev.user_id, at, view, false);
      } catch (e) {
        await answer(); // кнопка не должна крутиться, даже если экран не собрался
        throw e;
      }
      const now = this.moved.get(`${ev.peer_id}:${cmid}`) ?? cmid, moves = view !== old && !view.fresh && !!cmid;
      const plain = { ...view, fresh: view.fresh || moves || !cmid };
      const r = await tap(this.vk, {
        peer: ev.peer_id, answer: reply, leads: (view.lead ?? []).map((v) => this.message(ev.peer_id, v)), send: this.message(ev.peer_id, plain),
        edit: plain.fresh ? null : this.editing(ev.peer_id, now, plain), cmid: now, drop: moves || !plain.fresh ? now : 0,
      });
      if (!r) {
        await answer();
        await this.leads(ev.peer_id, view);
        if (plain.fresh) {
          await this.send(ev.peer_id, plain);
          if (moves) await this.cards.remove(ev.peer_id, [now]);
        } else await this.refresh(ev.peer_id, cmid, await this.lastCmid(ev.peer_id), plain);
      } else if (!r.ok) {
        console.error(`tap ${r.how} ${String(payload.a ?? "")}`, r.error);
        if (this.flooded(ev.peer_id, r.error)) return;
        if (plain.fresh) await this.send(ev.peer_id, { ...plain, raw: true });
        else await this.edit(ev.peer_id, now, { ...plain, raw: true });
      } else if (r.how === "send" && cmid) this.relocate(ev.peer_id, [cmid, now], r.cmid, plain.fresh && !moves);
    } else if (!isChat(ev.peer_id)) {
      view = this.dress(view.at ?? payload, await this.polish(ev.user_id, view.at ?? payload, view));
      const old = view, cmid = ev.conversation_message_id;
      view = await this.bottom(ev.user_id, view.at ?? payload, view, false);
      if (view !== old && !view.fresh && cmid) { // нижние кнопки приходят только новым сообщением: экран переезжает вниз
        view.fresh = true;
        gone = this.moved.get(`${ev.peer_id}:${cmid}`) ?? cmid;
      }
      await this.leads(ev.peer_id, view);
    }
    if (packed) { /* уже отправлено */ } else if (isChat(ev.peer_id) && !view.photo && !view.tpl && (view.priv || view.note || personalPress(payload))) {
      await this.personal(ev.user_id, ev.peer_id, view, ev.conversation_message_id);
    } else if (isChat(ev.peer_id)) {
      await this.publish(ev.peer_id, view, { cmid: ev.conversation_message_id, payload }, ev.user_id);
    } else if (view.fresh || view.tpl || !ev.conversation_message_id) {
      await this.send(ev.peer_id, view);
      if (gone) await this.cards.remove(ev.peer_id, [gone]);
    } else {
      await this.refresh(ev.peer_id, ev.conversation_message_id, (await last) ?? 0, view);
    }
    await view.after?.().catch((e) => console.error("after", e));
    if (!isChat(ev.peer_id)) {
      await this.newKeyboard(ev.user_id, view).catch((e) => console.error("keyboard", e));
      await this.grown(ev.user_id).catch((e) => console.error("grown", e));
    }
  }

  // ================= игра в браузере =================

  /**
   * Нажатие или текст с сайта: тот же путь, что в личке, но экран возвращается, а не уходит в ВК.
   * null - слишком часто. u - только из сессии, peer всегда личка этого игрока.
   */
  web(u: number, x: { p: Payload } | { text: string }): Promise<{ view: WebView | null; snack?: string; notes: string[] } | null> {
    return this.store.event(() => this.web1(u, x));
  }
  private async web1(u: number, x: { p: Payload } | { text: string }): Promise<{ view: WebView | null; snack?: string; notes: string[] } | null> {
    if (this.tooFast(u)) return null;
    const notes: string[] = [];
    this.news.set(u, notes);
    try {
      const r = await this.webRun(u, x, notes);
      await this.readyFlush();
      return { ...r, notes };
    } finally {
      if (this.news.get(u) === notes) this.news.delete(u);
    }
  }

  /** Кто сейчас нажал кнопку на сайте: вести о нём самом покажет сайт, а не сообщение ВК. */
  private news = new Map<number, string[]>();
  private async tell(u: number, text: string): Promise<void> {
    const n = this.news.get(u);
    if (n) n.push(text);
    else await sendTo(this.vk, this.store, [u], text);
  }

  /** Кто только что выполнил задание, контракт или поручение: весть уходит после ответа на само действие. */
  private ready = new Map<number, string[]>();
  private async readyFlush(): Promise<void> {
    const list = [...this.ready];
    this.ready.clear();
    await pool(list, 5, async ([u, keys]) => {
      try {
        const p = await this.store.getPlayer(u), v = p && !p.banned ? readyNote(p, keys) : null;
        if (!v) return;
        if (this.news.has(u)) await this.tell(u, v.text);
        else await sendChunk(this.vk, this.store, [u], v.text, v.kb);
      } catch (e) {
        console.error("ready", u, e);
      }
    });
  }

  private async webRun(u: number, x: { p: Payload } | { text: string }, notes: string[]): Promise<{ view: WebView | null; snack?: string }> {
    await this.loadMedia();
    await this.visit(u, true);
    // кнопка «👉 слово» - это тот же текст
    const said = "text" in x ? x.text.trim() : x.p.a === "say" ? String(x.p.t ?? "").trim() : null;
    let at: Payload = "p" in x ? (x.p.a === "start" ? { a: "hero" } : x.p) : { a: "say" }, v: View;
    try {
      if (said === null) v = await this.route(u, u, at);
      else {
        const { text } = this.plain(said);
        v = (await this.auto.input(u, said)) ?? (await this.command({ from_id: u, peer_id: u, text, web: true }, text));
      }
    } catch (e) {
      return { view: null, snack: this.errorText(e) };
    }
    if (!v.text) return { view: null, snack: v.snack };
    at = v.at ?? at;
    v = this.dress(at, await this.polish(u, at, v, true));
    await v.after?.().catch((e) => console.error("after", e));
    // сопутствующее сообщение без кнопок (приветствие героя) - весть, с кнопками - часть экрана
    const say = (l: View) => !(l.kb as Keyboard | undefined)?.inline;
    notes.push(...(v.lead ?? []).filter(say).map((l) => l.text));
    v = { ...v, lead: v.lead?.filter((l) => !say(l)) };
    return { view: toWeb(String(at.a), v, (id) => this.pics.get(id)), snack: v.snack };
  }

  async webState(u: number, fresh?: string[]): Promise<WebState> {
    return webState(await this.store.webState(u), this.now(), fresh);
  }

  /** Приложение видно всем после записи mini_open = 1 в eltar.kv, до этого - только владельцу. */
  private async miniOpen(u: number): Promise<boolean> {
    return this.miniApp > 0 && (u === (await this.ownerIdFn()) || (await this.store.kvGet("mini_open").catch(() => "")) === "1");
  }

  /** Личная ссылка на сайт: одна живая на игрока, на один вход. */
  private async webLink(u: number): Promise<View> {
    if (!this.webUrl) return { text: "🌐 Врата в браузере сейчас закрыты. Вся игра здесь, в сообщениях." };
    const key = newToken(), hero = await this.store.getPlayer(u);
    if (hero?.banned) throw new GameError("Ваш герой заблокирован.");
    await this.store.webKey(u, await sha(key), WEB.keyMin);
    return {
      text: [
        "🌐 Эльтар в браузере", "", "Тот же герой и тот же мир, только на весь экран: на телефоне и на компьютере.", "",
        `Ссылка личная: работает ${WEB.keyMin} минут и открывается один раз.`, "",
        "⚠ Никому её не пересылайте: по ней войдут в игру вашим героем.",
      ].join("\n"),
      kb: inline([
        ...((await this.miniOpen(u)) ? [[btn.app("🎮 Играть в ВК", this.miniApp, await this.groupIdFn())]] : []),
        [btn.link("🌐 Открыть игру", `${this.webUrl}#k=${key}`)], [btn.cb("🔄 Новая ссылка", { a: "web" })],
        ...(hero ? [] : [[btn.cb("⚔ Играть здесь", { a: "start" })]]), [btn.cb("🚪 Выйти на всех устройствах", { a: "webX" }, "negative")],
      ]),
    };
  }

  private async webOut(u: number): Promise<View> {
    const n = await this.store.webLogoutAll(u);
    return {
      text: ["🚪 Врата закрыты", "", n ? "Вы вышли из игры на всех устройствах." : "В браузере и так никто не играл.", "Прежние ссылки больше не работают."].join("\n"),
      kb: inline([[btn.cb("🔄 Новая ссылка", { a: "web" })]]), snack: "Готово",
    };
  }

  // ================= «что дальше», первые шаги, поиск =================

  /** Картинка раздела, если экран не поставил свою. */
  private dress(pl: Payload, v: View): View {
    const k = picOf(String(pl.a));
    return v.photo || v.tpl || !v.text || !k ? v : { ...v, photo: this.attachment(k) };
  }

  /** Итог боя: снизу добавляем переход к следующему делу. */
  private static NEXT = new Set(["go", "act", "trS", "abstop", "cr", "bg", "bp"]);
  /** На этих экранах «Бой» - само дело, а не переход. */
  private static TO_MAP = new Set(["ct", "bag", "hlp", "lw", "lwS", "lwN", "way", "wayC", "ml", "mlA"]);

  /**
   * Под экраном раздела - всё, что в нём есть; последним рядом всегда одна кнопка «◀»: из раздела в «Всё», из дела в раздел.
   * Сверху экрана «📍 где вы». На Главной не повторяем то, что и так внизу.
   */
  private async polish(u: number, pl: Payload, v: View, web = false): Promise<View> {
    const a = String(pl.a), x0 = pl as Record<string, string | number>, place = parentOf(x0);
    if (!v.text || v.tpl) return v;
    const kb = v.kb as Keyboard | undefined;
    if (kb && !kb.inline) return v;
    let rows = kb?.buttons ?? [];
    const p = await this.store.getPlayer(u);
    const read = (b: Button): Payload => JSON.parse(String((b.action as { payload?: string }).payload ?? "{}"));
    // кнопок в места, до которых герой не дорос, под экраном быть не должно
    if (p && rows.flat().some((b) => this.shut(p, read(b)))) {
      rows = rows.map((r) => r.filter((b) => !this.shut(p, read(b)))).filter((r) => r.length);
      v = { ...v, kb: inline(rows) };
    }
    if (!place && !Bot.NEXT.has(a) && a !== "home") return v;
    const all = rows.flat().map((b) => ({ p: read(b), l: String((b.action as { label?: string }).label ?? "") }));
    if (all.some((x) => x.p.a === "act" || x.p.a === "nx") && !place && a !== "home") return v;
    if (all.some((x) => /Отмена|Остаться|Передумал/.test(x.l)) || all.some((x) => x.p.a === "act")) return v; // вопрос или бой: ничего лишнего
    if (!p || p.banned || p.data.askName) return v;
    const hub = hubOf(x0), low = !web && p.data.kbv === KB_VER; // внизу постоянные кнопки
    if (a === "home" && (!low || p.data.battle)) return v;
    const sect = !web && hub && hub !== "home" ? hub : undefined;
    const st = step(p), gift = st?.ready && a !== "home" && !all.some((x) => x.p.a === "tut") ? btn.cb(`🎁 Подарок ${st.i + 1}`, { a: "tut", i: st.i }, "positive") : null;
    const top = place === "home", back = place ? JSON.stringify(PLACES[place].a) : "";
    const home = btn.cb("🏠 Главная", PLACES.home.a, "primary");
    const tail = [
      ...(sect ? (secOpen(p, "find") ? [btn.cb(`◀ ${PLACES.find.b}`, PLACES.find.a)] : []) : place && !top ? [this.shut(p, PLACES[place].a) ? home : btn.cb(`◀ ${PLACES[place].b}`, PLACES[place].a)] : []),
      ...(gift ? [gift] : !low && !(place && this.shut(p, PLACES[place].a)) ? [home] : []),
    ];
    const below = a === "home" ? lowList(p).map((l) => JSON.stringify(l.a)) : [];
    const link = (b: Button) => {
      const { o: _, ...x } = read(b), key = JSON.stringify(x);
      if (x.a === undefined) return false;
      // «Сегодня: 0 из 5» - это уже счёт, а не повтор кнопки внизу
      if (below.includes(key) && !/\d/.test(String((b.action as { label?: string }).label))) return true;
      if (a === "home" || !place) return false;
      if (top || a === "find") return key === back || (top && x.a === "home");
      return key === back || x.a === "nx" || x.a === "home" || (x.a === "cat" && a !== "wk") || key === '{"a":"hero"}' || (key === '{"a":"map"}' && !Bot.TO_MAP.has(a));
    };
    // на главной первая кнопка - важное дело, её не трогаем
    rows = rows.map((r, i) => (a === "home" && i === 0 ? r : r.filter((b) => !link(b)))).filter((r) => r.length);
    if (sect && !p.data.battle) rows = this.whole(p, sect, rows, x0);
    const path = web ? "" : crumb(x0), body = path ? `${path}\n\n${v.text}` : v.text;
    const text = gift ? `${body}\n\n✅ Шаг «${st!.s.t.toLowerCase()}» пройден, вас ждёт подарок!` : body;
    if (!tail.length) return { ...v, text, kb: inline(rows) };
    for (const t of [tail, tail.slice(0, 1)]) {
      try {
        return { ...v, text: t === tail || !gift || !place ? text : body, kb: inline([...rows, t]) };
      } catch { /* много кнопок: пробуем короче */ }
    }
    return { ...v, text: body };
  }

  /** Раздел целиком: к кнопкам экрана добавляем дела раздела, которых на нём нет. Не влезают - одной кнопкой на список раздела. */
  private whole(p: Player, k: Place, rows: Button[][], at: Record<string, string | number>): Button[][] {
    const has = new Set(rows.flat().map((b) => { const { o: _, ...x } = JSON.parse(String((b.action as { payload?: string }).payload ?? "{}")); return JSON.stringify(x); }));
    const miss = panel(p, k).filter((l) => !has.has(JSON.stringify(l.a)) && JSON.stringify(l.a) !== JSON.stringify(at)).map((l) => btn.cb(l.b, l.a as Payload));
    if (!miss.length) return rows;
    const more: Button[][] = [];
    for (let i = 0; i < miss.length; i += 2) more.push(miss.slice(i, i + 2));
    // место под «◀» и подарок новичка остаётся
    if (rows.length + more.length <= 5 && rows.flat().length + miss.length <= 8) return [...rows, ...more];
    return rows.length < 5 && rows.flat().length < 9 ? [...rows, [btn.cb(`📋 ${PLACES[k].b}: всё`, { a: "find", s: k })]] : rows;
  }

  /**
   * Нижние кнопки везде одни и те же. Присылаем их, когда набор изменился (новый уровень, своя кнопка, решение владельца)
   * или внизу остались чужие. ВК не даёт одному сообщению и нижние кнопки, и кнопки под текстом: тогда их несёт короткая строка.
   * typed - экран открыт сообщением: если под ним ничего нет, кнопки прикладываем всегда, вдруг они пропали.
   */
  private async bottom(u: number, at: Payload | null, v: View, typed: boolean): Promise<View> {
    const p = await this.store.getPlayer(u);
    if (!p || p.data.kbv !== KB_VER) return v;
    const mark = lowMark(lowList(p)), cur = p.data.kbs;
    const keep = (kbs: string) => cur === kbs ? null : this.mutate(u, (q) => { q.data.kbs = kbs; });
    const own = [v, ...(v.lead ?? [])].map((x) => x.kb as Keyboard | undefined).find((k) => k && !k.inline);
    if (own) {
      await keep(JSON.stringify(own) === JSON.stringify(this.mainKeyboard(p)) ? mark : "x");
      return v;
    }
    const hub = at ? hubOf(at as Record<string, string | number>) : undefined;
    if (!hub || p.data.battle || p.data.askName || p.banned || v.tpl) return v;
    const bare = !(v.kb as Keyboard | undefined)?.buttons.length;
    if (cur === mark && !(bare && typed)) return v;
    await keep(mark);
    const kb = this.mainKeyboard(p);
    return bare ? { ...v, kb } : { ...v, lead: [...(v.lead ?? []), { text: "⌨ Кнопки внизу обновились", kb }] };
  }

  /** Нижняя клавиатура обновилась: один раз присылаем новую тем, кто играет со старой. */
  private async newKeyboard(u: number, shown: View): Promise<void> {
    const p = await this.store.getPlayer(u);
    if (!p || p.banned || p.data.askName || p.data.kbv === KB_VER || p.data.battle) return;
    await this.mutate(u, (q) => {
      q.data.kbv = KB_VER;
      delete q.data.kbs;
    });
    if (shown.kb && !(shown.kb as Keyboard).inline) return; // только что и показали
    await this.send(u, {
      text: [
        "🧭 Кнопки внизу теперь всегда одни и те же.", "", "Там то, что нужно каждый день, в одно нажатие.",
        ...(secOpen(p, "find") ? ["", "☰ Всё", "      остальные дела по разделам, в одном сообщении"] : []),
        ...(p.data.rb || p.level >= 4 ? ["", "⭐ Моя кнопка", "      поставьте сюда то, что любите сами"] : []),
        "", "Команды словами работают как прежде.",
      ].join("\n"),
      kb: this.mainKeyboard(p),
    });
  }

  /** Герой вырос: рассказываем, что открылось. Одно сообщение: с новыми нижними кнопками, если открылся раздел, или с кнопками уроков. */
  private async grown(u: number): Promise<void> {
    const p = await this.store.getPlayer(u);
    if (!p || p.banned || p.data.askName || p.data.battle || p.data.kbv !== KB_VER) return;
    // кто играл до появления уроков, всё уже видел
    const from = p.data.sn, x = from === undefined ? null : p.level > from ? growNews(p, from) : null;
    const news = from === undefined || !!x;
    if (!news && !p.data.lc) return;
    const { r: round } = await this.mutate(u, (q) => {
      if (news) q.data.sn = p.level;
      if (x?.low) q.data.kbs = lowMark(lowList(p));
      const had = !!q.data.lc;
      delete q.data.lc;
      return had;
    });
    if (x) await this.send(u, { text: x.text, kb: x.kb ?? this.mainKeyboard(p) });
    if (round) await this.levelPic(p).catch((e) => console.error("level pic", e));
  }

  /** Круглый уровень (10, 20, 30…): карточка в личку. Сама новость уже была в ответе, поэтому не вышла картинка - молчим. */
  private async levelPic(p: Player): Promise<void> {
    const photo = await this.upload(p.id, await levelCard({
      name: legible(p.name, "Герой"), level: p.level,
      rows: [["Класс", CLASSES[p.cls].name], ["Побед в боях", fmt(p.data.wins)], ["Боссов повержено", fmt(p.data.bosses)]],
    }));
    await this.send(p.id, { text: `🎉 ${p.name}: уже ${p.level} уровень!`, photo });
  }

  /** Все дела героя по важности. */
  private async deals(p: Player): Promise<Tip[]> {
    const [wb, pend, bld] = await this.store.together(() => Promise.all([this.store.wbState(p.id), this.store.wbPending(p.id), this.store.buildState(p.id)])).catch(() => [null, [], null] as const);
    return tips(p, tipCtx(p, this.now(), wb, pend.map((x) => x.boss), bld?.pend.map((x) => x.id) ?? []));
  }

  /** Молва меняется раз в 10 минут: читаем не чаще раза в минуту. */
  private rumorsAt = { t: 0, l: [] as Rumor[] };
  private async rumors(): Promise<Rumor[]> {
    const now = this.now();
    if (Math.abs(now - this.rumorsAt.t) > 60_000) this.rumorsAt = { t: now, l: readRumors(await this.store.kvGet(RUMOR.key).catch(() => null), now) };
    return this.rumorsAt.l;
  }

  /** 🏠 Главная: герой, одно важное дело и двери во все разделы. Отсюда начинается любой путь. */
  private async homeView(p: Player): Promise<View> {
    const all = await this.deals(p), st = step(p), got = st || p.data.battle ? [] : prizes(all), list = nextTips(p, all.filter((t) => !got.length || !isPrize(t))), s = stats(p), d = p.data;
    const first: Tip | undefined = st
      ? st.ready ? { b: "🎁 Забрать подарок", a: { a: "tut", i: st.i }, why: stepReward(st.s), c: "positive" } : { b: st.s.b, a: st.s.a, why: st.s.hint, c: "positive" }
      : list[0];
    const talk = !st && !d.battle && !lockOf(p, { a: "mo" }) && secOpen(p, "mir") ? topRumor(await this.rumors(), p) : undefined;
    const calm = isCalm(p), goal = st || calm ? null : chapterNow(p), back = d.wel ? welcomeLines(p, this.now(), await this.mir.news().catch(() => [])) : [];
    return {
      text: [
        "🏠 Главная", "", ...back,
        `${CLASSES[p.cls].emoji} ${p.name}, ${p.level} уровень`,
        ...(calm ? [`✨ Опыт: ${fmt(p.xp)}/${fmt(xpToNext(p.level))}`] : [`❤ Здоровье: ${fmt(d.hp)}/${fmt(s.maxHp)}`, `⚡ Энергия: ${d.energy}/${BALANCE.energyMax}`]), `🪙 Золото: ${fmt(p.gold)}`, `💎 Кристаллы: ${fmt(p.gems)}`, "",
        ...(d.battle ? [] : st ? [`🚀 Первые шаги: ${st.i + 1} из ${STEPS.length}`, ""] : goal ? [...chapterLines(p, bossProgress(p, goal)), ""] : []),
        ...(first ? ["👉 Сейчас важнее всего:", first.b, `      ${first.why}`] : [calm ? "☕ Все дела сделаны. Можно посидеть у огня." : restText(p, this.now(), true)]),
        ...(st && rushOf(p) ? ["", `${rushLines(p).lines[0]} Подробнее: «🧭 Что дальше».`] : []),
        ...(talk ? ["", "📯 Молва:", talk.s] : []),
        ...(eventActive(this.now()) && secOpen(p, "find") ? ["", `${fair(this.now()).emoji} Идёт праздник, загляните на ярмарку`] : []),
      ].join("\n"),
      kb: inline([
        ...(first ? [[btn.cb(first.b, first.a, first.c ?? "positive")]] : []),
        ...(got.length ? [[btn.cb(`🎁 Забрать всё: ${got.length}`, { a: "all" }, "positive")]] : []),
        ...(secOpen(p, "life") ? [[btn.cb(todayLabel(p, this.now()), { a: "q" }, readyKeys(p).some((k) => k[0] === "q") ? "positive" : "primary")]] : []),
        // разделы внизу; здесь то, чему внизу нет места
        ...(secOpen(p, "more") ? [[btn.cb("⚙ Настройки", PLACES.more.a), ...(eventActive(this.now()) ? [btn.cb(`${fair(this.now()).emoji} Ярмарка`, { a: "ev" })] : [])]] : []),
      ]),
      photo: this.attachment(`cls_${p.cls}`),
    };
  }

  /** 🎁 Забрать всё готовое. Каждая награда - своё действие: не вышла одна, остальные придут. */
  private async collect(u: number): Promise<View> {
    const was = await this.store.getPlayer(u);
    if (!was) throw new GameError("Сначала нужен герой: напишите мне «начать», это минута.");
    if (was.data.battle) throw new GameError("Сначала закончите бой.");
    const names: string[] = [], lead: View[] = [];
    const list = prizes(await this.deals(was)).filter(([a]) => a !== "rw");
    // дела дня - последними: забранная добыча сама бывает делом
    for (const [a, name] of [...list, COLLECT.q]) {
      try {
        if (a === "rw" && !readyKeys((await this.store.getPlayer(u))!).some((k) => k[0] !== "m")) continue;
        const v = await this.route(u, u, { a });
        names.push(name);
        lead.push(...(v.lead ?? []));
        await v.after?.().catch((e) => console.error("collect after", e));
      } catch (e) {
        if (!(e instanceof GameError)) console.error("collect", a, e);
      }
    }
    if (!names.length) throw new GameError("Всё уже забрано.");
    const p = (await this.store.getPlayer(u))!, plus = gained(was, p), next = nextTips(p, (await this.deals(p)).filter((t) => !isPrize(t)))[0];
    return {
      text: ["🎁 Всё забрано", "", ...names, ...(plus.length ? ["", ...plus] : [])].join("\n"),
      snack: `🎁 Забрано наград: ${names.length}`, ...(lead.length ? { lead } : {}),
      kb: inline([...(next ? [[btn.cb(next.b, next.a, next.c ?? "primary")]] : []), [btn.cb(todayLabel(p, this.now()), { a: "q" }, "primary")]]),
    };
  }

  /** 🗺 Карта: разделы, а внутри раздела - всё, что в нём лежит, с кнопками прямо туда. */
  private treeView(p: Player, k?: string): View {
    const x = ALL.find((b) => b.k === k);
    if (!x) {
      return {
        text: [
          "☰ Всё, что есть в Эльтаре", "", ...TREE.flatMap((b, i) => [`${i === TREE.length - 1 ? "┗" : "┣"} ${secOpen(p, b.k) ? b.e : "🔒"} ${PLACES[b.k].b}`, `${i === TREE.length - 1 ? "    " : "┃"}      ${secOpen(p, b.k) ? b.t : `откроется на ${needAt(p, b.k)} уровне`}`]), "",
          "Нажмите на раздел, и увидите всё, что внутри.", "", "🔎 Или просто напишите, что ищете: «продать», «заточка», «питомец».",
        ].join("\n"),
        kb: inline([0, 2, 4, 6, 8].map((i) => [...TREE.filter((b) => secOpen(p, b.k)).map((b) => btn.cb(`${b.e} ${PLACES[b.k].b}`, { a: "find", s: b.k }, "primary")), ...(p.data.rb || p.level >= 4 ? [btn.cb("⭐ Моя кнопка", { a: "mb" })] : [])].slice(i, i + 2))),
      };
    }
    // короткие подписи парами, длинные - на весь ряд
    const all = x.in.filter((l) => !lockOf(p, l.a)).map((l) => btn.cb(shortOf(l), l.a, "primary"));
    const short = all.filter((b) => rowFits([b, b])), rows = all.filter((b) => !short.includes(b)).map((b) => [b]);
    for (let i = 0; i < short.length; i += 2) rows.push(short.slice(i, i + 2));
    return {
      text: [
        `${x.e} ${PLACES[x.k].b}`, "",
        ...x.in.flatMap((l) => {
          const n = lockOf(p, l.a);
          return n ? [`🔒 ${l.b.replace(/^[^\p{L}]+/u, "")}`, `      откроется на ${n} уровне`] : [l.b, `      ${l.t}`];
        }),
      ].join("\n"),
      kb: inline(rows),
    };
  }

  /** Готовые дела героя: одна кнопка на каждое, важное сверху. */
  private async nextView(p: Player, prefix: string[] = []): Promise<View> {
    const st = step(p);
    const list = nextTips(p, await this.deals(p));
    const rows: Button[][] = [];
    const lines = [...prefix, ...(prefix.length ? ["", "━━━━━━━━━━━━"] : [])];
    if (st) {
      lines.push(`🚀 Первые шаги: ${st.i + 1} из ${STEPS.length}`, STEPS.map((_, i) => (i < st.i || (i === st.i && st.ready) ? "🟩" : "⬜")).join(""), "",
        st.ready ? `✅ ${st.s.t}` : `👉 ${st.s.t}`, st.ready ? "Готово, забирайте подарок!" : st.s.hint, `🎁 ${stepReward(st.s)}`, "");
      rows.push([st.ready ? btn.cb("🎁 Забрать подарок", { a: "tut", i: st.i }, "positive") : btn.cb(st.s.b, st.s.a, "positive")]);
    }
    // рывок до 5 уровня: задание-подсказка на последнем шаге обучения (rush.ts)
    const rush = rushLines(p);
    if (rush.lines.length) {
      lines.push(...rush.lines, "");
      if (rush.b) rows.push([btn.cb(rush.b.label, { a: "rsh", k: rush.b.k }, rush.b.k === "c" ? "positive" : "primary")]);
    }
    const goal = isCalm(p) ? null : chapterNow(p);
    if (!st && goal && !p.data.battle) lines.push(...chapterLines(p, bossProgress(p, goal)), "");
    if (list.length) {
      lines.push(st ? "А ещё можно:" : "🧭 Что дальше", ...(st ? [] : [""]), ...list.map((t) => `${t.b}\n      ${t.why}`));
      for (const t of list) rows.push([btn.cb(t.b, t.a, st && !st.ready && t.c === "positive" ? "secondary" : t.c)]);
    }
    if (!list.some((t) => t.a.a === "map" || t.a.a === "go") && !canFight(p.data)) lines.push("", restText(p, this.now(), !list.length && !st));
    return { text: lines.join("\n"), kb: inline(rows), at: { a: "nx" } };
  }

  /** Гостинец вернувшемуся. */
  private async comeback(u: number): Promise<View> {
    let unnamed = false;
    const { p, r } = await this.mutate(u, (q) => {
      unnamed = !!q.data.askName; // ушёл, не выбрав имя: оставляем то, что есть
      delete q.data.askName;
      return comebackClaim(q, this.now());
    });
    const lead = unnamed ? { lead: [{ text: this.startText(p.name, p.cls, isCalm(p)), kb: this.mainKeyboard(p) }] } : {};
    if (!r) return { ...(await this.nextView(p)), ...lead, snack: "Гостинец уже забран или срок вышел" };
    return { ...(await this.nextView(p, ["🎁 С возвращением! Получено:", ...r])), ...lead, snack: "С возвращением!" };
  }

  /** Рывок до 5 уровня: начать или забрать награду. */
  private async rushPress(u: number, k: string): Promise<View> {
    if (k === "c") {
      const { p, r } = await this.mutate(u, (q) => rushClaim(q));
      if (!r) return { ...(await this.nextView(p)), snack: "Награда уже забрана или рано" };
      return { ...(await this.nextView(p, [`🎁 Награда за рывок: +${fmt(r.xp)} ✨, +${fmt(r.gold)} 🪙`, ...(r.ups ? [`🎉 Новый уровень: ${p.level}!`] : [])])), snack: "Рывок засчитан!" };
    }
    const { p, r } = await this.mutate(u, (q) => rushStart(q, this.now()));
    if (!r) return { ...(await this.nextView(p)), snack: "Рывок уже начат" };
    return { ...(await this.nextView(p, [`🚀 Рывок начат! Эликсир опыта действует ${RUSH.hours} ч.`, `Одержите ${RUSH.wins} победы - и заберите награду здесь же, в «Что дальше».`])), snack: "Вперёд!" };
  }

  /** Смена класса за кристаллы (classswap.ts): список, подтверждение, оплата одной функцией базы. */
  private async classSwap(p: Player, k: string, ok: boolean): Promise<View> {
    const c = k && Object.hasOwn(CLASSES, k) ? k as ClassId : null;
    if (!c || c === p.cls) return swapList(p, k && c === p.cls ? [`Вы и так ${CLASSES[c].name.toLowerCase()}.`] : []);
    if (!ok) return swapAsk(p, c);
    if (p.data.battle) throw new GameError("Сначала закончите бой, класс поменяем после.");
    const aw = AWAKEN[c]?.[0]?.id ?? "", r = await this.store.classBuy(p.id, c, SWAP.price, aw, this.now());
    if (!r.ok) {
      if (r.reason === "gems") return { ...swapAsk({ ...p, gems: r.have ?? 0 }, c), snack: "Не хватает кристаллов" };
      if (r.reason === "battle") throw new GameError("Сначала закончите бой, класс поменяем после.");
      if (r.reason === "same") return swapList(p);
      throw new GameError("Класс сейчас не меняется. Попробуйте чуть позже.");
    }
    const q = r.p, d = CLASSES[q.cls];
    return {
      text: [`${d.emoji} Теперь вы ${d.name.toLowerCase()}!`, `Списано ${fmt(SWAP.price)} 💎, осталось ${fmt(q.gems)}.`, "", "Загляните в «умения»: там приёмы нового класса. Вещи остались прежние, лучшие наденет «надеть»."].join("\n"),
      kb: inline([[btn.cb("🔥 Умения", { a: "sk" }, "positive"), btn.cb("⚡ Надеть лучшее", { a: "eqB" })], [btn.cb("🏠 Главная", { a: "home" })]]),
      snack: "Класс сменён",
    };
  }

  private async stepGift(u: number, i: number): Promise<View> {
    const { p, r } = await this.mutate(u, (q) => stepClaim(q, i, this.rng));
    if (!r) return { ...(await this.nextView(p)), snack: "Этот подарок уже забран" };
    const last = i + 1 >= STEPS.length;
    return {
      ...(await this.nextView(p, [`🎁 Получено: ${stepReward(r)}`, ...(last ? ["🏆 Первые шаги пройдены! Дальше подскажет 🏠 Главная."] : [])])),
      snack: "Подарок ваш!",
    };
  }

  /** Поиск раздела по слову. */
  private findView(text = "", first: Button[] = [], p?: Player | null): View {
    const hits = (text ? find(text) : []).filter((h) => h.a.a !== "nx"), close = text && !hits.length ? similar(text) : [];
    if (hits.length || close.length || first.length) {
      const list = hits.length ? hits : close;
      return {
        text: [first.length ? "🔎 Возможно, вы имели в виду:" : hits.length ? "🔎 Вот что нашлось:" : "🔎 Точно такого нет. Ближе всего:", "", ...first.map((b) => String((b.action as { label?: string }).label)),
          // до закрытого не дорос: кнопку уберёт polish, а строка скажет, когда ждать
          ...list.map((h) => { const n = p ? shutAt(p, h.a) : 0; return n ? `🔒 ${h.b.replace(/^[^\p{L}]+/u, "")} - откроется на ${n} уровне` : `${h.b} - ${h.t}`; })].join("\n"),
        kb: inline([...first.map((b) => [b]), ...list.slice(0, 5 - first.length).map((h) => [btn.cb(h.b, h.a, "primary")]), [bookBtn("igra"), btn.cb("🏠 Главная", { a: "home" })]]),
      };
    }
    return {
      text: ["📜 Летописец листает книгу: такого в ней нет.", "", "Напишите одним словом, что ищете: «продать», «заточка», «питомец». Все команды собраны в книге."].join("\n"),
      kb: inline([[bookBtn("igra"), btn.cb("🏠 Главная", { a: "home" }, "primary")]]),
    };
  }

  /** Команды, которые пишут с числом или именем: опечатку в них исправляем кнопкой, сами ничего не запускаем. */
  private static ARGS = ["перевести", "подарить", "кости", "дуэль", "ник", "титул", "профиль", "промокод", "гильдия", "наставник", "ребенок", "вклад", "снять", "дружить", "письмо", "уведомления"];

  /** О каком сообщении бота говорит владелец: на которое ответил или, при словах «эту», «здесь», последнее перед его словами. */
  private async ownRef(m: IncomingMessage, t: string): Promise<string> {
    if (m.reply_message) return m.reply_message.from_id < 0 ? m.reply_message.text ?? "" : "";
    if (!/(?:^|\s)(?:эт[а-я]{1,3}|тут|здесь|там|его|ее|их)(?=\s|$|[.,!?])/i.test(t.replace(/ё/g, "е"))) return "";
    const h = await this.vk.call<{ items?: { out?: number; text?: string }[] }>("messages.getHistory", { peer_id: m.peer_id, count: 5 }).catch(() => undefined);
    return h?.items?.find((x) => x.out === 1 && x.text)?.text ?? "";
  }

  /** Незнакомый текст в личке: раскладка, опечатка в команде, похожие разделы. */
  private async guess(m: IncomingMessage, text: string, map: Record<string, string>): Promise<View> {
    const u = m.from_id, me = await this.store.getPlayer(u);
    const t = fixLayout(text.trim()), words = t.toLowerCase().replace(/ё/g, "е").split(/\s+/).filter(Boolean);
    await this.ai.load();
    const say = (s: string) => btn.cb(`👉 ${s}`.slice(0, 40), { a: "say", t: s.slice(0, 80) }, "positive");
    if (!m.web && words.length < 4 && me && !me.banned) { // ответ на вопрос Эля
      const v = await this.owner.waits(u) ? await this.owner.smart(u, t, [], await this.ownRef(m, t)) : this.aihelp.waits(me) ? await this.aihelp.reply(u, me, t) : null;
      if (v) return v;
    }
    if ((words.length > 1 || SUM.test(t) || m.reply_message) && !m.web && (await this.owner.mine(u))) return (await this.owner.smart(u, text, pictures(m), await this.ownRef(m, t))) ?? this.findView(t, [], me);
    if (/^\d{1,6}$/.test(t)) return this.findView(" ", [say(`профиль ${t}`)]);
    if (/^(а )?(что|куда|чем) (мне )?(теперь )?(тут |здесь )?(делать|дальше|идти|заняться)( дальше| теперь)?\??$|^дальше$/.test(words.join(" "))) {
      if (me) return this.nextView(await this.look(me));
    }
    const sw = words.join(" ").match(/^нейро(?:сеть|нка)(?: (вкл|выкл)\S*)?$/);
    if (sw && me && this.ai.ready && !m.web) return this.aihelp.turn(u, sw[1] !== "выкл");
    const book = bookWord(t.replace(/[?!.]+$/, ""), this.now(), true, true);
    if (book) return { at: { a: "bks" }, ...book };
    const ans = answer(t);
    if (ans) return { text: ans.t, kb: inline([ans.b.map((x) => btn.cb(x[0], x[1], "primary")), [btn.cb("🏠 Главная", { a: "home" })]]) };
    if (words.length === 1) {
      const word = words[0].replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
      const hit = word in map ? word : find(word, 5, true).length ? null : closest(word, Object.keys(map));
      if (hit) {
        const act = map[hit];
        if (["drink", "eqB", "start", "daily", "pgf"].includes(act)) return this.findView(word, [say(hit)], me);
        const at: Payload = act.startsWith("cat:") ? { a: "cat", c: act.slice(4) } : { a: act };
        const v = await this.open(m, at);
        return { at, ...v, text: v.text ? `🔎 Понял как «${hit}»\n\n${v.text}` : v.text };
      }
    } else if (words.length) {
      const cmd = Bot.ARGS.includes(words[0]) ? words[0] : closest(words[0], Bot.ARGS);
      const rest = t.split(/\s+/).slice(1).join(" ");
      if (cmd && (t !== text.trim() || cmd !== words[0])) return this.findView(find(t, 5, true).length ? t : " ", [say(`${cmd} ${rest}`)], me);
    }
    if (!m.web && (await this.owner.mine(u))) return (await this.owner.smart(u, t)) ?? this.findView(t || " ", [], me);
    const v = this.findView(t || " ", [], me), on = me?.data.ai?.on;
    if (!me || me.banned || m.web || on === 0 || !this.aihelp.fits(t)) return v;
    return on ? (await this.aihelp.reply(u, me, t)) ?? v : this.aihelp.offer(v, t);
  }

  // ================= текстовые команды =================

  /** Место ещё закрыто по уровню: так отвечаем и на кнопку, и на слово. */
  private shut(p: Player, x: Payload): View | null {
    const v = shutView(p, x as Record<string, string | number>);
    return v && { ...v, at: { a: "shut" } };
  }
  /** Команды с числом или именем, которые идут мимо кнопок: какому месту они принадлежат. */
  private static BELONGS: Record<string, Payload> = {
    "лс": { a: "fr" }, "написать": { a: "fr" }, "письмо": { a: "fr" }, "дружить": { a: "fr" }, "друг": { a: "fr" }, "друзья": { a: "fr" }, "гильдия": { a: "guild" }, "ги": { a: "guild" },
    "дуэль": { a: "dlF" }, "наставник": { a: "mn" }, "голова": { a: "hd" }, "вклад": { a: "bnk" }, "снять": { a: "bnk" },
  };

  /** Экран по слову. На сайте - только из белого списка. */
  private open(m: IncomingMessage, at: Payload): Promise<View> {
    if (m.web && !webAllowed(at)) throw new GameError(WEB.only);
    return this.route(m.from_id, m.peer_id, at);
  }

  /** talk - имя бота есть, а запятой нет: «эль пиво вкусное». Подсказок не даём, отвечаем только на точные команды. */
  private async command(m: IncomingMessage, text: string, addressed = true, talk = false): Promise<View> {
    const lower = text.toLowerCase().replace(/ё/g, "е");
    const [word, ...rest] = lower.split(/\s+/);
    const restRaw = text.split(/\s+/).slice(1).join(" ").trim();
    const u = m.from_id, peer = m.peer_id;
    const go = async (a: string, extra: Payload = {}): Promise<View> => {
      const at = { a, ...extra };
      return { at, ...(await this.open(m, at)) };
    };

    if (!isChat(peer) && text) {
      const v = await this.letter(u, text);
      if (v) return v;
    }

    // кнопки главного меню (их подписи) и синонимы
    const map: Record<string, string> = {
      "начать": "start", "старт": "start", "start": "start", "меню": "start", "привет": "start",
      "герой": "hero", "профиль": "hero", "проф": "hero",
      "поход": "map", "бой": "map", "земли": "map", "переломы": "rf", "перелом": "rf",
      "дальше": "nx", "что дальше": "nx", "найти": "find", "поиск": "find", "разделы": "find", "все": "find", "все разделы": "find", "моя кнопка": "mb", "своя кнопка": "mb", "карта": "find", "уроки": "ls", "урок": "ls", "обучение": "ls", "карта игры": "find", "главная": "home", "домой": "home", "главное меню": "home",
      "автобой": "ab", "авто": "ab",
      "испытание": "tri", "испытания": "tri", "башня": "tri",
      "сумка": "bag", "инвентарь": "bag", "инв": "bag",
      "состязания": "cat:pvp", "еще": "cat:more", "ещё": "cat:more", "☰": "find", "⚙": "cat:more",
      "развитие": "cat:dev",
      "зелье": "drink", "выпить": "drink", "лечиться": "drink", "хил": "drink",
      "надеть": "eqB", "автоэкип": "eqB", "экип": "eqB",
      "лавка": "shop", "магазин": "shop",
      "кузница": "forge", "алхимик": "alch", "алхимия": "alch",
      "промыслы": "gather", "промысел": "gather", "работа": "gather",
      "дар": "daily", "бонус": "daily",
      "таверна": "tavern", "дела": "cat:life", "характеристики": "heroF", "вещи": "cat:gear", "бои": "cat:pvp", "друзья": "cat:soc",
      "топ": "top", "рейтинг": "top",
      "помощь": "hlp", "справка": "hlp", "help": "hlp", "команды": "help",
      "настройки": "cat:more", "товар дня": "stk",
    };
    const clean = word?.replace(/^[^\p{L}\p{N}]+/u, "") ?? "";
    for (const [k, v] of Object.entries(FEATURE_WORDS)) if (!(k in map)) map[k] = v;
    for (const [k, v] of Object.entries({ ...EXTRA_WORDS, ...HORSE_WORDS, ...TRAKT_WORDS, ...MIR_WORDS, ...UYUT_WORDS, ...RASKOL_WORDS, ...SAGA_WORDS, ...LIFE_WORDS, ...HUNT_WORDS, ...BUILD_WORDS, ...BOND_WORDS, ...ECO_WORDS, ...GAME_WORDS })) if (!(k in map)) map[k] = v;

    // Чужой профиль: ответом/пересылкой, «профиль 12» (игровой ID), «профиль @ник».
    const hasRef = !!(m.reply_message?.from_id || m.fwd_messages?.length);
    if (PROFILE_WORDS.has(clean) && (hasRef || (restRaw && rest.length <= 3))) {
      const target = await this.resolveTarget(m, restRaw);
      if (target && target !== u) return this.publicProfile(target, isChat(peer) ? u : undefined, isChat(peer) ? null : await this.store.getPlayer(u));
      if (!target && restRaw) {
        if (talk) return { text: "" };
        throw new GameError("Не нашёл такого игрока. Профиль: «профиль 12» (игровой ID), «профиль @ник» или ответом на сообщение.");
      }
    }

    // В беседе без «/» откликаемся только на точные игровые команды, чтобы не мешать разговору.
    const inChat = isChat(peer);
    if (inChat && !addressed) {
      // без обращения откликаемся только на то, что работает в беседе; остальная игра - по «/»
      const short = rest.length === 0 && clean !== "привет" && (CHAT_GAME.has(map[clean] ?? "") || PARTY_WORDS.has(clean));
      const withArgs = ["кости", "дуэль", "гильдия", "ник", "титул", "турнир", "подарить", "перевести", "фонд"].includes(clean) && rest.length > 0 && rest.length <= 4;
      if (!short && !withArgs) return { text: "" };
    }

    if (!inChat && Object.hasOwn(Bot.BELONGS, clean)) {
      const me = await this.store.getPlayer(u), early = me && !me.banned && this.shut(me, Bot.BELONGS[clean]);
      if (early) return early;
    }

    // Перевод золота: «перевести 12 500», в беседе ответом: «перевести 500». Сначала - подтверждение кнопкой.
    if (clean === "перевести" || clean === "перевод") {
      const args = restRaw.trim().split(/\s+/).filter(Boolean);
      const amountArg = hasRef ? args[0] : args[1];
      const target = await this.resolveTarget(m, hasRef ? "" : args[0] ?? "");
      if (!target) throw new GameError("Кому перевести? «перевести 12 500» - 500 🪙 игроку с ID 12 (в беседе можно ответом: «перевести 500»).");
      if (!amountArg || !/^\d{1,9}$/.test(amountArg)) throw new GameError("Сколько перевести? Пример: «перевести 12 500».");
      return this.treasury.prompt(u, target, Number(amountArg), isChat(peer) ? u : undefined);
    }

    // Фонд владельца (комиссия переводов): «фонд», «фонд вывести 1000|все», «фонд выдать 12 500».
    if (clean === "фонд" && !m.web && (await this.treasury.isOwner(u))) {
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
      if (isChat(peer)) {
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
      if (!target) throw new GameError(`Не нашёл такого игрока. Пример: ${examples[clean]}. ID - в профиле игрока.`);
      if (clean === "дружить" || clean === "друг") return this.social.request(u, target);
      if (clean === "блок" || clean === "разблок") return this.social.block(u, target, clean === "блок");
      if (clean === "удалить") return this.social.remove(u, target);
      // текст письма с сохранением переносов строк: всё после «лс 12»
      const body = hasRef ? text.replace(/^\S+\s*/, "") : text.replace(/^\S+\s+\S+\s*/, "");
      return this.social.write(u, target, body);
    }

    // «наставник 12» - попроситься в ученики, «ребёнок Имя» - пополнение в семье
    if (clean === "ребенок" || clean === "ребёнок") {
      if (inChat && !addressed) return { text: "" };
      return this.bonds.kid(u, restRaw);
    }
    if (clean === "наставник" && rest.length && !inChat) {
      const target = await this.resolveTarget(m, restRaw);
      if (!target) throw new GameError("Не нашёл такого игрока. Пример: «наставник 12», где 12 - ID героя.");
      return this.bonds.ask(u, target);
    }
    if (inChat && addressed && !rest.length && BOND_WORDS[clean] === "fam") return this.bonds.familyPress(u, "fam");

    // «голова 12 5000» - награда за голову, «сообщество vk.com/имя» - битва групп
    if ((clean === "голова" || clean === "сообщество") && rest.length && !inChat) {
      if (m.web) throw new GameError(WEB.only);
      if (clean === "сообщество") return this.mir.clubJoin(u, restRaw);
      const target = await this.resolveTarget(m, rest[0]);
      if (!target || !/^\d{1,9}$/.test(rest[1] ?? "")) throw new GameError("Пример: «голова 12 5000», где 12 - ID игрока, 5000 - золото.");
      return this.mir.headSet(u, target, Number(rest[1]));
    }

    if (clean === "подарить") {
      if (inChat && restRaw.trim() && !/\d/.test(restRaw)) return { text: "" }; // «подарить слона»: это разговор, подарки разобраны раньше
      const args = restRaw.trim().split(/\s+/).filter(Boolean);
      const amountArg = hasRef ? args[0] : args[1];
      const target = await this.resolveTarget(m, hasRef ? "" : args[0] ?? "");
      if (!target) throw new GameError("Кому подарить? «подарить 12» - ваш подарок дня игроку с ID 12, «подарить 12 50» - 50 💎.");
      if (amountArg !== undefined && !/^\d{1,6}$/.test(amountArg)) throw new GameError("Сколько кристаллов? Пример: «подарить 12 50».");
      if (amountArg === undefined) return this.donut.giftFriend(u, target);
      return this.gemGiftPrompt(u, target, Number(amountArg), isChat(peer) ? u : undefined);
    }
    if (clean.startsWith("adm") && !m.web && ((await this.isAdminUser(u)) || (!inChat && HELPER_OPS.has(clean) && (await this.helpers.is(u))))) {
      return this.admin(m, lower);
    }

    if (clean === "кости" || clean === "dice") {
      const stake = parseInt(rest[0] ?? "", 10);
      if (!stake) return go("tavern");
      return go("dice", { s: stake });
    }
    if (!inChat && (clean === "вклад" || clean === "снять") && rest.length) {
      const all = rest[0] === "все", me = all ? await this.store.getPlayer(u) : null, n = all ? (clean === "вклад" ? me?.gold : me?.data.bnk?.g) ?? 0 : Number(rest[0]);
      if (!Number.isInteger(n) || n <= 0) throw new GameError("Укажите сумму: «вклад 500», «снять 500» или «вклад все».");
      return this.eco.move(u, clean === "вклад" ? n : -n);
    }
    if (clean === "промокод" || clean === "промо") {
      if (inChat) return addressed ? this.toDm("🎟 Промокоды вводят в сообщениях сообщества.") : { text: "" };
      return this.promo.command(u, restRaw.split(/\s+/).filter(Boolean), !m.web);
    }
    if (!inChat && (clean === "найти" || clean === "поиск") && rest.length) return this.findView(restRaw, [], await this.store.getPlayer(u));
    if (!inChat && /^имя в группе(?: (?:вкл|выкл)\S*)?$/.test(text.trim().toLowerCase())) return { text: await wallName(this.store, u, rest[2] ?? "") };
    if (clean === "ник") return this.rename(u, restRaw);
    if (clean === "гильдия" || clean === "ги") return this.guildText(u, peer, rest[0] ?? "", text.split(/\s+/).slice(2).join(" ").trim());
    if (clean === "дуэль") return this.duelText(m, rest);
    if (clean === "энергия") return go("en");
    const swap = !inChat ? lower.match(/^(?:сменить класс|смена класса|поменять класс|сменить свой класс|другой класс)(?: (.+))?$/) : null;
    if (swap) return go("ccl", swap[1] ? { k: swapWord(swap[1]) ?? "" } : {});
    if (clean === "уведомления" || clean === "напоминания") return this.setNotify(u, rest[0] ?? "", inChat ? u : undefined);
    if (clean === "титул" && /^\d+$/.test(rest[0] ?? "")) return this.features.titleByNumber(u, Number(rest[0]), inChat ? u : undefined);
    if (lower.startsWith("меня пригласил")) return this.refByCommand(u, text.split(/\s+/).slice(2).join(" "));
    if (PARTY_WORDS.has(clean) && (inChat || clean !== "рейд")) {
      if (!inChat) throw new GameError("Подземелья и турниры проходят в беседах: добавьте меня в беседу с друзьями и напишите «/подземелье» или «/турнир 100».");
      return this.party.open(u, peer, clean === "турнир" ? "tour" : clean === "рейд" ? "raid" : "dungeon", rest[0]);
    }

    if (!inChat && !rest.length && ["бежать", "сбежать", "убежать"].includes(clean)) return go("act", { x: "flee" });
    if (talk && rest.length && clean !== "топ" && clean !== "рейтинг") return { text: "" };
    const action = (inChat ? undefined : map[lower]) ?? map[clean];
    if (action?.startsWith("cat:")) return go("cat", { c: action.slice(4) });
    if (action) return go(action);
    if (inChat) {
      const act = addressed ? rpFind(text) : null; // никому не ответили: подсказываем полный вид
      if (act) return { text: `🎭 Ответьте на чьё-нибудь сообщение словом «${act.act.words[0]}» или напишите «рп ${act.act.words[0]}».`, note: true };
      // в беседе подсказываем, только если обратились к боту и слово очень похоже на команду
      const near = addressed && clean.length >= 4 ? closest(clean, CHAT_VOCAB) : null;
      return near && near !== clean ? { text: `🔎 Не знаю «${clean.slice(0, 30)}». Может быть, «Эль, ${near}»?`, kb: inline([[bookBtn("beseda")]]), note: true } : { text: "" };
    }
    // ждём ник после создания героя: незнакомый текст в личке - это ник
    const me = await this.store.getPlayer(u);
    if (me?.data.askName && this.now() - me.data.askName < 3_600_000) return this.initialName(u, text);
    if (!me) return this.welcome(u);
    return this.guess(m, text, map);
  }

  // ================= маршрутизация действий =================

  /** Нажатия разделов в личке копятся в памяти и уходят в базу пачкой: каждое нажатие отдельной записью - лишнее обращение к базе. */
  private dmUses = new Map<string, number>();
  private dmUsesAt = 0;
  private async dmCount(a: string): Promise<void> {
    const day = mskDay(this.now()), k = `${day}|${a}`;
    this.dmUses.set(k, (this.dmUses.get(k) ?? 0) + 1);
    const n = [...this.dmUses.values()].reduce((x, y) => x + y, 0);
    if (!this.dmUsesAt) this.dmUsesAt = this.now();
    if (n < 20 && this.now() - this.dmUsesAt < 5 * 60_000) return;
    const all = [...this.dmUses];
    this.dmUses.clear();
    this.dmUsesAt = this.now();
    await this.store.dmUses(all.map(([key, n]) => ({ day: key.split("|")[0], a: key.split("|")[1], n }))).catch((e) => console.error("dm uses", e));
  }

  async route(u: number, peer: number, p: Payload): Promise<View> {
    const a = String(p.a);
    const inChat = isChat(peer);
    const o = inChat ? u : undefined; // в беседе кнопки привязаны к владельцу
    // счётчик разделов в личке: только день и код кнопки, без людей (что держать в меню, а что убрать)
    if (!inChat && /^\w{1,12}$/.test(a)) await this.dmCount(a);

    if (inChat && (a === "cls" || a === "clsV" || a === "about")) {
      return this.toDm("🎮 Героя создают в сообщениях сообщества: там вся игра. А в беседе потом можно звать друзей на дуэли, подземелья и турниры.");
    }
    if (a === "bks") return shelf(!inChat || (await this.chat.extra.ext(peer)).rp18 !== false, this.now());
    if (a === "upd") return updates(String(p.f ?? ""), String(p.t ?? ""), this.now(), Number(p.p) || 0);
    if (a === "hlp") return inChat ? guideChat(await this.dmLink()) : guideDm(String(p.t ?? "start"));
    if (a === "cc" || (inChat && a === "help")) return chatCommands(String(p.t ?? "game"), Number(p.n) || 0);
    if (a === "rpl") return inChat ? this.chat.rp.view(peer, String(p.t ?? ""), Number(p.n) || 0) : rpView();
    if (/^gf[LRSTBYN]$/.test(String(a)) && inChat) return this.gifts.press(peer, u, p);
    if (/^is[MTBSH]$/.test(String(a)) && inChat) return this.sparks.press(peer, u, p);
    if (a === "wh") return this.whispers.press(u, peer, p);
    if (a === "whA" && inChat) return (await this.whispers.command({ from_id: u, peer_id: peer }, "записка"))!;
    if (a === "trV" && inChat) return { ...(await this.chatlife.season.tree(peer)), fresh: true };
    if ((a === "trH" || a === "trC") && inChat) return this.chatlife.season.press(peer, u, a);
    if (a === "rol") return this.chat.kit.press(isChat(Number(p.c)) ? Number(p.c) : peer, u, p);
    if (/^(?:anV|awV|bk[OV])$/.test(String(a)) && inChat) return this.chat.person.press(peer, u, p);
    if ((a === "pd" || /^cr[jlm]$/.test(String(a))) && inChat) return this.chat.circles.press(peer, u, p);
    if (a === "ms") {
      if (inChat || u !== await this.ownerIdFn()) throw new GameError("Эта кнопка только для владельца бота.");
      return this.missed.press(p);
    }
    if (a === "aiY" && !inChat) {
      const me = await this.store.getPlayer(u), q = String(p.t ?? "");
      if (!me || me.banned) return this.findView(q, [], me);
      await this.ai.load();
      if (me.data.ai?.on !== 1) await this.aihelp.turn(u, true);
      return (await this.aihelp.reply(u, me, q)) ?? this.findView(q, [], me);
    }
    if (a === "ow" || a === "owS") {
      if (inChat && !(a === "owS" && ["undo", "yes", "no"].includes(String(p.k)))) throw new GameError("Пульт открывается в сообщениях сообщества.");
      return { ...(await this.owner.press(u, p)), ...(inChat ? { fresh: true } : {}) };
    }
    if (a === "pk") return this.chat.packPress(u, peer, p);
    if (a === "hp") {
      if (inChat) return this.toDm("🙋 Вопрос человеку задают в сообщениях сообщества.");
      return this.helpers.press(u, p, (op) => this.admin({ from_id: u, peer_id: u, text: op } as IncomingMessage, op));
    }
    if (a === "pt" && p.x === "sm" && !inChat) return this.chatlife.party.santaAsk(u, Number(p.c), Number(p.i));
    if (a === "dk" && inChat) return this.durak.press(peer, u, p);
    if (a === "dkN" && inChat) return (await this.durak.command(peer, u, "в дурака", null, true))!;
    if (a === "dkS" && !inChat) return this.durak.solo(u, p);
    if (a === "hb" && inChat) return this.chat.hub.house(peer);
    if (a === "npG" && inChat) return { ...(await this.chatlife.season.paper(peer, !p.n)), fresh: true };
    if (a === "rpb" && inChat) return this.chat.rp.back(u, peer, p);
    if (a === "cm") return this.chatMenu(String(p.t ?? "root"));
    if (a === "knT" || a === "knA") return this.hello.press(u, peer, p);
    if (a === "su" && inChat) return this.setup.pick(u, peer, String(p.k ?? ""));
    if (a === "cw") {
      const v = await this.setup.press(u, Number(p.c) || peer, String(p.k ?? "start"));
      return inChat && v.text ? this.toAdmin(u, peer, v) : v; // мастер прежних версий жил в беседе
    }
    if (a === "lq" && !inChat) return this.chat.extra.hush(u, Number(p.c), String(p.k), !p.v);
    if (a === "tpl") {
      const v = await this.chat.tpl.press(u, Number(p.c) || peer, p);
      return inChat && v.text ? this.toAdmin(u, peer, v) : v;
    }
    if (a === "mv") {
      const v = await this.moving.press(u, Number(p.c) || peer, String(p.k ?? ""));
      return inChat && v.text ? this.toAdmin(u, peer, v) : v;
    }
    if (a === "cmA") return this.chatMenuAction(u, peer, String(p.t ?? "act"), String(p.k ?? ""));
    if (a === "ap" || a === "apy" || a === "why" || a === "ag") return this.chat.warden.press(u, peer, p);
    if (a === "ck" && !inChat) {
      // пульт настроек беседы в личке админа
      if (!isChat(Number(p.c))) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
      const v = await this.chat.panel.press(u, Number(p.c), String(p.k ?? ""));
      const me = v.exit ? await this.store.getPlayer(u) : null;
      return { ...v, ...(me ? { kb: this.mainKeyboard(me) } : {}), fresh: true };
    }
    if (a === "ck") {
      // кнопки внизу экрана беседы: всегда новым сообщением
      const k = String(p.k ?? "");
      if (Number(p.v ?? 1) < ChatModule.KB_VER && !ChatPanel.isKey(k) && ((await this.chat.extra.ext(peer)).kb ?? 1) < ChatModule.KB_VER) {
        await this.chat.extra.setExt(peer, { kb: ChatModule.KB_VER });
        await this.send(peer, { text: "⌨ Внизу стало меньше кнопок. Остальные игры: «📋 Меню».", kb: await this.chat.bottomFor(peer) })
          .catch((e) => console.error("chat keyboard", e));
      }
      if (k === "menu" || k === "dosug") return { ...this.chatMenu(k === "menu" ? "root" : "fun"), fresh: true };
      if (k === "rp") return { ...(await this.chat.rp.view(peer, "", 0)), fresh: true };
      if (ChatPanel.isKey(k)) {
        // старая клавиатура с настройками: заменяем игровой, админу пульт уходит в личку
        const v = await this.openPanel(u, peer).catch(() => null);
        return { text: v ? v.text : "🎮 Внизу теперь игры беседы.", kb: await this.chat.bottomFor(peer), fresh: true };
      }
      if (ChatGames.LABEL[k]) return this.chatGame(u, peer, k);
      const cmd = ChatModule.MENU_CMD[k];
      const r = cmd ? await this.chat.command({ from_id: u, peer_id: peer, text: cmd.text } as IncomingMessage, cmd.text) : await this.chatMenuAction(u, peer, "game", k);
      if (!r) return { text: "" };
      if (r.snack && !r.text) return r;
      // «Стата», «Актив» и «Онлайн» были на старой клавиатуре: заодно обновляем её
      if (cmd) await this.send(peer, { text: "🎮 Внизу теперь игры беседы.", kb: await this.chat.bottomFor(peer) });
      return { ...r, fresh: true };
    }
    if (a === "cgm" || a === "rh" || a === "dg") {
      if (!inChat) throw new GameError("Это игры для бесед.");
      if (a === "cgm") return this.chatGame(u, peer, String(p.k));
      return a === "rh" ? this.games.raidHit(u, peer, Number(p.i), Number(p.w)) : this.games.digOpen(u, peer, Number(p.i), Number(p.c));
    }
    if (a === "bld" || a === "lnd" || a === "wd" || a === "sh" || a === "rcx" || a === "cpx" || a === "cf" || a === "pt") {
      if (!inChat) throw new GameError("Это игры для бесед.");
      return this.chatlife.press(u, peer, a, p);
    }
    if (inChat && (a === "fam" || a === "faC")) return this.bonds.familyPress(u, a);
    if (a === "ue" || a === "uh") {
      if (!inChat) throw new GameError("Это кнопки для бесед.");
      if (a === "uh") return this.uevents.hit(u, peer, Number(p.i), Number(p.w));
      const k = String(p.k);
      if (k === "raid" || k === "race") return this.uevents.start(peer, u, k);
      return this.backToMenu(await (k === "bank" ? this.bank.view(peer) : k === "world" ? this.union.worldView(peer) : this.uevents.view(peer)), "more");
    }
    if (a === "web" || a === "webX") {
      if (inChat) return this.toDm("🌐 Ссылку на сайт даю только в сообщениях сообщества: она личная.");
      return a === "web" ? this.webLink(u) : this.webOut(u);
    }
    if (a === "cls") return this.createHero(u, String(p.c), inChat, Number(p.pc) === 1);
    if (a === "clsV") return p.c === undefined ? this.classList(o) : this.classCard(String(p.c), o, Number(p.f) === 1);
    if (a === "about") {
      // у кого герой уже есть - назад в настройки, у новичка - к выбору класса
      const back = p.c === undefined && (await this.store.getPlayer(u))
        ? btn.cb("◀ Назад", this.pl({ a: "cat", c: "more" }, o))
        : btn.cb("◀ К выбору класса", this.pl({ a: "clsV" }, o), "primary");
      return { text: this.aboutText(), fresh: false, kb: inline([[back]]) };
    }
    if (a === "help") return this.help(o, String(p.t ?? "game"), await this.isAdminUser(u), await this.treasury.isOwner(u));
    if (a === "duelA" || a === "duelD") return this.duelAnswer(u, Number(p.d), a === "duelA");
    if (a === "mA" || a === "mD") return this.chat.answerProposal(u, Number(p.p), a === "mA");
    if (a === "top") return this.top(String(p.t ?? "level"), o, peer);
    if (a === "anq") {
      if (!inChat) throw new GameError("Анкета живёт в беседах.");
      return this.chat.news.ask(u, peer);
    }
    if (a === "anU" && inChat) return this.chat.news.use(peer, u);
    if (a === "anG" && inChat) return this.chat.news.share(peer, u, !!p.on);
    if (a === "cap") return this.chat.captchaPass(u, peer);
    if (a === "anX" && inChat) return this.chat.news.undo(peer, u, Number(p.n));
    if (a === "rlF") return this.chat.niceAsk(u, Number(p.c) || peer, Number(p.n));
    if (a === "txB") return this.chat.textBack(u, Number(p.c) || peer, String(p.k), Number(p.n));
    if (a === "dv" && inChat) return this.chat.divorceAnswer(u, peer, Number(p.w), !!Number(p.y));
    if (a === "cs") return this.chat.settingsToggle(u, peer, String(p.k));
    if (a === "pv") return this.chat.tools.vote(u, peer, Number(p.i), Number(p.v));
    if (a === "pc") return this.chat.tools.closePoll(u, peer, Number(p.i));
    if (a === "mk") {
      const chat = Number(p.c) || peer, v = await this.chat.tools.massKickRun(u, chat, String(p.k), Number(p.d ?? 0));
      if (chat !== peer && v.text) await this.send(chat, { text: v.text }); // подтвердили в личке - итог видит беседа
      return v;
    }
    if (a === "mkN") return { text: "Массовый кик отменён." };
    if (a === "tA") return this.chat.extra.tttAction(u, peer, "accept", Number(p.i));
    if (a === "tM") return this.chat.extra.tttAction(u, peer, "move", Number(p.i), Number(p.c));
    if (a === "tQ") return this.chat.extra.tttAction(u, peer, "quit", Number(p.i));
    if (a === "pj") return this.party.join(u, Number(p.i));
    if (a === "pq") return this.party.leave(u, Number(p.i));
    if (a === "pr") return this.party.role(u, Number(p.i), String(p.r) as Role);
    if (a === "ps") return this.party.start(u, Number(p.i));
    if (a === "pio") return this.extra.pioneers(o);
    if (a === "pass") return p.t ? this.donut.tier(u, Number(p.t), o) : this.donut.view(u, o);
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
      return { text: `✅ Имя героя: ${me.name}.`, kb: NO_KB, fresh: false, lead: [{ text: this.startText(me.name, me.cls, isCalm(me)), kb: this.mainKeyboard(me) }, this.gates(me)] };
    }
    if (a === "ggY") {
      // одноразовая метка: двойное нажатие или старая кнопка не подарят второй раз
      const key = String(p.k ?? "");
      const born = parseInt(key.split(".")[0] ?? "", 36) * 1000;
      if (!key.includes(".") || !(born > 0) || this.now() - born > 86_400_000) throw new GameError("Эта кнопка уже не работает. Напишите подарок заново.");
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
      if (ids.length > OUT.chunk) {
        // большая рассылка: ставим в очередь и сразу отвечаем, досылает расписание
        await this.store.outAdd(pend.text, ids, OUT.chunk);
        return {
          text: `📣 Рассылка пошла: ${fmt(ids.length)} получателей. Дойдёт всем за несколько минут.`, kb: NO_KB, snack: "Рассылка пошла",
          after: async () => void (await drain(this.vk, this.store)),
        };
      }
      const sent = await sendTo(this.vk, this.store, ids, pend.text);
      return { text: `📣 Рассылка отправлена: ${sent} из ${ids.length}.${sent < ids.length ? "\nОстальные закрыли сообщения сообществу." : ""}`, kb: NO_KB, snack: "Разослано" };
    }
    if (a === "say") return this.command({ from_id: u, peer_id: peer, text: String(p.t ?? "") } as IncomingMessage, String(p.t ?? ""), true);
    if (a === "ggN") return { text: "Подарок отменён.", kb: NO_KB, snack: "Отменено" };
    if (a === "trW") return this.treasury.withdraw(u, 0);
    if (a === "fund") return this.treasury.view(u);

    // вызов по ссылке: бой до создания героя
    if (a === "vzS" && !inChat) return this.mir.dareStart(u, p.n === undefined ? undefined : Number(p.n));
    if (a === "vzH" && !inChat) return this.mir.dareMove(u, Number(p.k), Number(p.i));
    let player = await this.store.getPlayer(u);
    // тесты и печенька - для всех, герой не нужен
    if (a === "luk" || a === "qz" || a === "qzQ" || a === "mtQ" || a === "zz" || a === "zx" || a === "bz" || a === "bzx") {
      if (player?.banned) throw new GameError("Ваш герой заблокирован.");
      if (a === "luk") return this.quizzes.luck(u, player, inChat);
      if (inChat && a[0] === "z") return this.toDm("🎈 Забавы живут в сообщениях сообщества: там всё видно только вам. Герой не нужен, напишите «досуг». А для беседы есть «Эль, ещё игры».");
      if (inChat && a[0] === "b") return this.delo.chat(peer, u, a === "bz" ? "" : String(p.x), p);
      if (a === "bz") return this.delo.menu(u);
      if (a === "bzx") return this.delo.open(u, player, String(p.x), p);
      if (a === "zz") return this.dosug.menu(u, player);
      if (a === "zx") return this.dosug.open(u, player, peer, String(p.x), p);
      if (inChat) return this.toDm("🔮 Тесты проходят в сообщениях сообщества: там всё видно только вам. Герой не нужен, напишите «тесты».");
      if (a === "qz") return this.quizzes.menu(player);
      return a === "qzQ" ? this.quizzes.quiz(u, player, String(p.t), String(p.s ?? "")) : this.quizzes.match(u, player, String(p.k ?? ""), String(p.s ?? ""), p.z === undefined ? undefined : Number(p.z));
    }
    if (!player && inChat) return this.toDm("🎮 У вас ещё нет героя. Создайте его в сообщениях сообщества - это минута.");
    if (!player) return this.welcome(u, o);
    // кристаллы пропуска за прошедшие дни - начислить до показа экрана
    if (!player.banned && passDue(player, this.now()) > 0) player = (await this.mutate(u, () => {})).p;
    if (player.banned) throw new GameError("Ваш герой заблокирован.");

    if (!inChat) {
      const early = this.shut(player, p);
      if (early) return early;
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
      if (a === "start") return this.chatMenu("root");
      if (a === "hero") return this.chatHero(player);
      if (!CHAT_GAME.has(a)) return { ...(await this.toDm()), snack: "Вся игра - в личке сообщества" };
    }

    // пока идёт автобой, ручной бой закрыт: иначе расписание и игрок ходят одним героем
    if (a === "go" || a === "act" || a === "hnF" || a === "trS" || (a === "map" && player.data.battle)) {
      const busy = await this.auto.busy(player, o);
      if (busy) return busy;
    }

    switch (a) {
      case "start": {
        const h = await this.hero(player, o);
        if (inChat) return { ...h, fresh: true };
        return { ...(await this.homeView(await this.look(player))), at: { a: "home" }, fresh: true, lead: [{ text: "📖 Летописец раскрывает книгу на вашей странице. Главные кнопки всегда внизу.", kb: this.mainKeyboard(player) }] };
      }
      case "home": return this.homeView(await this.look(player));
      case "sk": return this.skillbook.view(player, o);
      case "skS": return this.skillbook.take(u, Number(p.i), o);
      case "skC": return this.skillbook.combos(player, o);
      case "ls": if (p.k !== undefined) await this.mutate(u, (q) => { q.data.lsn = (Number(q.data.lsn) || 0) + 1; }); // сводка: кто читал уроки
        return { ...(p.k === undefined ? lessonsView(player, p.s === undefined ? undefined : String(p.s)) : lessonView(player, String(p.k))) };
      case "nx": return this.nextView(await this.look(player));
      case "rd": return this.road.view(player, o);
      case "rdX": return this.road.choose(u, Number(p.k), Number(p.x), o);
      case "fate": return this.road.fate(player, Number(p.c), o);
      case "fateX": return this.road.fateGo(u, Number(p.c), Number(p.x), o);
      case "mvU": return p.ok ? this.doMoveUp(u, Number(p.i), o) : this.askMoveUp(player, Number(p.i), o);
      case "tut": return this.stepGift(u, Number(p.i));
      case "rsh": return this.rushPress(u, String(p.k ?? ""));
      case "rtG": return this.comeback(u);
      case "brg": return bragView(player, String(p.k ?? ""), String(p.x ?? ""), peer, { groupId: () => this.groupIdFn() }, this.upload);
      case "mb": return mbView(player, await this.treasury.isOwner(u), p.s === undefined ? undefined : String(p.s));
      case "mbS": {
        const own = await this.treasury.isOwner(u), { p: q, r } = await this.mutate(u, (x) => mbSet(x, own, String(p.k ?? "")));
        await this.mutate(u, (x) => { x.data.kbs = lowMark(lowList(x)); });
        return { text: r, kb: this.mainKeyboard(q), fresh: true, at: { a: "mbS" } };
      }
      case "find": return this.treeView(player, p.s === undefined ? undefined : String(p.s));
      case "hero": return this.hero(player, o);
      case "map": return this.mapView(await this.look(player), o, p.pg === undefined ? undefined : Number(p.pg));
      case "tri": return this.trialView(player, o);
      case "trS": return this.trialGo(u, o);
      case "lock": return { text: "", snack: `Откроется с ${locationById(Number(p.l)).minLevel} уровня.` };
      case "go": {
        // меньше 15% здоровья бой всё равно не начнётся (startBattle): вместо отказа то, что поможет
        if (!player.data.battle && Number(p.l) !== TRIAL.id && player.level >= locationById(Number(p.l)).minLevel) {
          const max = stats(await this.look(player)).maxHp;
          if (player.data.hp < max * 0.15) return this.tooWeak(player, max, o);
        }
        if (Number(p.b) === 1 && !p.ok && !player.data.battle) {
          const s = stats(await this.look(player));
          if (player.data.hp < s.maxHp * 0.7) {
            const l = locationById(Number(p.l)), drink = this.drinkButton(player, "map", o);
            return {
              text: [`👑 ${l.boss.emoji} ${l.boss.name} ждёт. А вы ещё не залечили раны.`, "", `❤ ${bar(player.data.hp, s.maxHp)} ${fmt(player.data.hp)}/${fmt(s.maxHp)}`, "", drink ? "Зелье перед таким боем лишним не бывает." : `Полное здоровье через ${mins(minutesToHp(player))}.`].join("\n"),
              kb: inline([...(drink ? [[drink]] : []), [btn.cb("👑 Всё равно в бой", this.pl({ ...p, ok: 1 }, o), "negative")]]),
            };
          }
        }
        return this.fight(u, Number(p.l), o, Number(p.b ?? 0) === 1);
      }
      case "act": return this.act(u, String(p.x) as BattleAction, o, p.n);
      case "ab": return this.auto.open(player, o, p.pg === undefined ? undefined : Number(p.pg));
      case "abl": return this.auto.lands(player, o);
      case "abloc": case "abgo": case "abask":
        if (isShore(Number(p.l))) throw new GameError("На новом берегу дерутся только сами: автобою туда хода нет.");
        if (a === "abask") return this.auto.ask(u, Number(p.l), o);
        if (a === "abgo") return p.t ? this.auto.start(u, Number(p.l), "time", Number(p.t), o) : this.auto.start(u, Number(p.l), "count", Number(p.n), o);
        return this.auto.setup(player, Number(p.l), o);
      case "abset": return this.auto.settings(player, p.l ? Number(p.l) : undefined, o);
      case "abp": return this.auto.setThreshold(u, Number(p.v), p.l ? Number(p.l) : undefined, o);
      case "abstop": return this.auto.stop(u, o);
      // кнопки прошлой версии настройки, оставшиеся в переписке
      case "af": case "abstart": case "abmode": case "abcount": case "abcountstart": case "abcustom": case "abedit":
      case "abtime": case "abcancel": case "abback": return this.auto.open(player, o);
      case "bag": return this.bag(player, Number(p.pg ?? 0), o);
      case "it": return this.itemView(player, Number(p.i), o);
      case "rr": return this.doReroll(u, Number(p.i), "stone", o);
      case "rrG": return this.doReroll(u, Number(p.i), "gems", o);
      case "rrV": return this.rerollView(player, o);
      case "eq": return this.doEquip(u, Number(p.i), o);
      case "eqB": return this.doAutoEquip(u, o);
      case "drink": return this.doDrink(u, p.k === "big" || p.k === "small" ? p.k : undefined, String(p.r ?? "hero"), o);
      case "sell": return this.sell(player, Number(p.i), !!p.ok, o);
      case "junk": return this.doJunk(u, o);
      case "shP": return this.shop(player, o);
      case "bp": return this.doBuyPotion(u, p.k === "b" ? "big" : "small", Number(p.q) === 5 ? 5 : 1, o);
      case "bg": return this.doBuyGear(u, String(p.s) as Slot, o);
      case "bgV": return this.gearShop(player, o);
      case "stk": return this.stockView(player, o);
      case "bs": return this.doBuyStock(u, Number(p.i), o);
      case "bc": return this.doBuyCons(u, String(p.k) as ConsKind, o);
      case "forge": return this.forgeView(player, o);
      case "fg": return this.doForge(u, String(p.s) as Slot, o);
      case "fgV": return this.forgeRunView(player, p.s === undefined ? undefined : String(p.s) as Slot, o);
      case "fgT": return this.doForgeTo(u, String(p.s) as Slot, Number(p.t), Number(p.m), Number(p.f), o);
      case "cgV": return this.craftView(player, o, p.s === undefined ? undefined : String(p.s) as Slot, p.st === undefined ? undefined : String(p.st));
      case "alch": return this.alchView(player, o);
      case "cr": return this.doCraft(u, p.k === "b" ? "big" : "small", o);
      case "gather": return this.gatherView(player, o);
      case "gs": return this.doGather(u, String(p.k) as GatherKind, Number(p.h), o);
      case "all": return this.collect(u);
      case "trk": return gradual(player, await this.trakt.menu(player, o));
      case "gc": return this.doClaim(u, o);
      case "daily": return this.doDaily(u, o);
      case "refill": return this.doRefill(u, o);
      case "en": return this.energy(await this.look(player));
      case "ccl": return this.classSwap(player, String(p.k ?? ""), !!p.ok);
      case "enS": return this.doSurge(u);
      case "tavern": return this.tavern(player, o);
      case "dice": return this.doDice(u, Number(p.s), o);
      case "guild": return this.guildView(player, o);
      case "gd": return this.guildDonate(u, Number(p.s), o);
      case "gu": return this.guildUpgrade(u, o);
      case "gl": return { text: "Точно покинуть гильдию? Если вы лидер - лидерство перейдёт сильнейшему.", kb: inline([[btn.cb("🚪 Да, покинуть", this.pl({ a: "glc" }, o), "negative"), btn.cb("◀ Остаться", this.pl({ a: "guild" }, o))]]) };
      case "glc": return this.guildLeave(u, o);
      case "q": return this.features.quests(u, o);
      case "rw": {
        const { p: me, r, ach } = await this.mutate(u, (x) => readyClaim(x, this.now()));
        return readyDone(me, r, ach, (x) => this.pl(x, o));
      }
      case "qc": return this.features.questClaim(u, Number(p.i), o);
      case "ach": return this.features.achievements(player, o, Number(p.pg ?? 0));
      case "ttl": return this.features.titles(player, o);
      case "ts": return this.features.setTitle(u, String(p.c), o);
      case "tal": return this.features.talents(player, o);
      case "tp": return this.features.talentPick(u, String(p.t), o);
      case "tr": return this.features.talentReset(u, o);
      case "story": return this.features.story(player, o, p.pg === undefined ? undefined : Number(p.pg));
      case "ch": return this.features.chapter(player, Number(p.i), o);
      case "arena": return this.features.arena(player, o);
      case "arF": return p.k === undefined ? this.features.arenaPlan(player, Number(p.t), o) : this.features.arenaFight(u, Number(p.t), Number(p.k), o);
      case "trG": {
        const { p: me, r } = await this.mutate(u, (x) => takeBoon(x, String(p.k)));
        return { ...this.battleView(me, r, [], o), snack: "Дар принят" };
      }
      case "wb": return this.features.boss(player, o);
      case "wbH": return p.n ? this.features.bossHits(u, Number(p.n), o) : this.features.bossHit(u, o);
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
      case "cg": return this.doCraftGear(u, String(p.s) as Slot, o, p.k === undefined ? undefined : String(p.k) as Kind, p.st === undefined ? undefined : String(p.st));
      case "inv": return this.features.invite(player, o);
      case "cat": return gradual(player, await this.menuCat(player, String(p.c ?? "more"), u, o));
      case "how": return this.howTo(player, String(p.k ?? "pm"), o);
      case "ntf": {
        const v = await this.setNotify(u, Number(p.v) ? "вкл" : "выкл");
        return this.menuCat((await this.store.getPlayer(u))!, "more", u, o, v.text);
      }
      case "more": return this.menuCat(player, "more", u, o);
      case "sr": return this.uyut.serial(player);
      case "fw": return this.sad.garden(player);
      case "fwP": return this.sad.plant(u, String(p.f));
      case "fwH": return this.sad.gather(u);
      case "fwS": return this.sad.sell(u);
      case "fwC": return this.sad.cross(u, player, String(p.x ?? ""), String(p.y ?? ""), Number(p.o ?? 0));
      case "fwE": return this.sad.swaps(player);
      case "fwG": return this.sad.offer(u, player, String(p.g ?? ""), String(p.w ?? ""), Number(p.o ?? 0));
      case "fwT": return this.sad.take(u, Number(p.t), String(p.g), String(p.w));
      case "fwB": return this.sad.back(u);
      case "fd": return this.sad.finds(player);
      case "fdV": return this.sad.page(player, String(p.k));
      case "fdR": return this.sad.reward(u, String(p.k));
      case "bt": return this.bottle.menu(player);
      case "btW": return this.bottle.ask(u, 0);
      case "btX": return this.bottle.cancel(u);
      case "btO": return this.bottle.open(player);
      case "btA": return this.bottle.ask(u, Number(p.i));
      case "btR": return this.bottle.ask(u, -Number(p.i));
      case "btN": return this.bottle.pass(u, Number(p.i));
      case "btB": return this.bottle.complain(u, Number(p.i));
      case "btJ":
        if (!(await this.isAdminUser(u))) throw new GameError("Это кнопка хозяина игры.");
        return this.bottle.verdict(Number(p.i), Number(p.y) === 1);
      case "uyM": return this.uyut.mode(player);
      case "uyS": return this.uyut.switch(u, Number(p.v) === 1);
      case "rdl": return this.uyut.riddle(player);
      case "rdlH": return this.uyut.hint(u);
      case "rdlA": return this.uyut.answer(u, Number(p.d), Number(p.i));
      case "tl": return this.uyut.tales(player);
      case "tlO": return this.uyut.open(u, String(p.t), Number(p.r) === 1);
      case "tlG": return this.uyut.turn(u, String(p.t), String(p.k), Number(p.i));
      case "inn": return this.uyut.inn(player);
      case "innS": return this.uyut.serve(u, String(p.d), Number(p.n));
      case "innU": return this.uyut.upgrade(player);
      case "innY": return this.uyut.decorate(u, Number(p.l));
      case "mo": return rumorsView(player, await this.rumors());
      case "npN": return { text: `💬 «${refusal(Number(p.t), this.rng)}»`, kb: NO_KB };
      case "npY": { // в поход со странником: сперва знакомство, потом дорога
        const t = Number(p.t);
        if (!isNpc(t)) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
        if (!player.data.fr?.includes(t)) await this.social.request(u, t);
        return (await this.bonds.route(u, player, "duA", { t }))!;
      }
      case "npQ": {
        const on = !!Number(p.v);
        const { p: q } = await this.mutate(u, (x) => { if (on) delete x.data.nq; else x.data.nq = true; });
        return on ? this.menuCat(q, "more", u, o, "📯 Странники снова будут звать вас") : { text: "🔕 Странники больше не будут звать вас первыми.\nВернуть: «⚙ Настройки» → «📯 Странники».", kb: NO_KB };
      }
      case "heroF": return this.hero(player, o, Number(p.t) === 2 ? 2 : 1);
      case "ev": return this.extra.event(player, o);
      case "evB": return this.extra.eventBuy(u, String(p.i), o);
      case "aw": return this.extra.awaken(player, o);
      case "awP": return this.extra.awakenPick(u, String(p.t), o);
      case "bst": return this.extra.bestiary(player, Number(p.l ?? 0), o);
      case "card": return this.extra.card(player, peer, o);
      case "gb": return this.extra.guildBoss(player, o);
      case "gbH": return this.extra.guildBossHit(u, o);
      case "gw": return this.extra.guildWar(player, o);
      case "rf": return this.features.rifts(player, o, p.l === undefined ? undefined : Number(p.l));
      case "hn": return this.hunt.view(player, o);
      case "hnS": return this.hunt.start(u, o);
      case "hnF": return this.hunt.go(u, Number(p.n), Number(p.x) === 1, o);
      case "hnC": return this.hunt.camp(u, Number(p.n), Number(p.x) === 1, o);
      case "bd": return this.build.view(player, o);
      case "bdG": return this.build.give(u, String(p.k) as "ore", Number(p.n), o);
      case "bdC": return this.build.claim(u, o);
      case "bdL": return this.build.list(Number(p.pg ?? 0), o);
      default:
        if (PET_ROUTES.has(a)) return this.petsUi.route(u, player, a, p, o);
        return (await this.hall.route(u, player, a, p)) ?? (await this.life.route(u, player, a, p, o)) ?? (await this.stable.route(u, player, a, p, o)) ?? (await this.trakt.route(u, player, a, p, o)) ?? (await this.mir.route(u, player, a, p, o)) ?? (await this.raskol.route(u, player, a, p, o)) ?? (await this.saga.route(u, player, a, p, o)) ?? (await this.bonds.route(u, player, a, p)) ?? (await this.auction.route(u, player, a, p)) ?? (await this.eco.route(u, player, a, p, o)) ?? (await this.casino.route(u, player, a, p, o)) ?? { text: "", snack: "Эта кнопка уже не работает. Откройте экран заново." };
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
  /** bg - действие по расписанию, а не самого игрока: отметка «боту нельзя писать» остаётся. */
  private async mutate<R>(id: number, fn: (p: Player) => R, bg = false): Promise<{ p: Player; r: R; ach: AchDef[] }> {
    const fate = await this.mir.fate();
    for (let i = 0; i < 4; i++) {
      const p = await this.store.getPlayer(id, true);
      if (!p) throw new GameError("Сначала нужен герой: напишите мне «начать», это минута.");
      if (p.banned) throw new GameError("Ваш герой заблокирован.");
      const now = this.now();
      Mir.sync(p, fate);
      if (!bg) seenSync(p, now);
      tick(p, now);
      bankSync(p, now);
      passTick(p, now);
      contracts(p, now);
      ensureQuests(p, now); // дела засчитываются с первого шага дня, даже если задания не открывали
      weekRoll(p, now);
      lgSync(p, now);
      fcSync(p, p.data.fc ? await this.raskol.quiet(p) : null, now);
      waySync(p, now);
      if (!bg) mailSync(p, now);
      const before = snapshot(p), had = readyKeys(p);
      const r = fn(p);
      const noWrite = p.data.nb;
      const post = afterAction(p, before, now), war = serve(p, post.pts);
      colSync(p);
      waySync(p, now);
      if (bg && noWrite !== undefined) p.data.nb = noWrite;
      stepSync(p);
      const saved = await this.store.savePlayer(p);
      if (saved) {
        const got = readyKeys(p).filter((k) => !had.includes(k));
        if (got.length && !(bg && (p.data.noN || p.data.nb !== undefined))) this.ready.set(id, [...(this.ready.get(id) ?? []), ...got]);
        if (post.refTrigger) await this.referralReward(id).catch((e) => console.error("ref", e));
        if (post.pts && saved.guild_id) await this.store.guildPoints(saved.guild_id, post.pts, weekId(now)).catch((e) => console.error("guildPoints", e));
        if (war && !saved.data.nl) await this.store.warAdd(warDay(now), saved.data.fc!.l, saved.data.fc!.k, war).catch((e) => console.error("warAdd", (e as Error).message));
        if (saved.level >= PIONEER.level && saved.data.pio === undefined) await this.pioneer(id).catch((e) => console.error("pioneer", e));
        return { p: { ...saved, guild_level: p.guild_level } as Player, r, ach: post.ach };
      }
    }
    throw new GameError("Слишком много действий сразу - нажмите ещё раз.");
  }

  // ================= приглашения, напоминания =================

  /** Метка из ссылки-приглашения: «r12» - игровой ID пригласившего. */
  private async refFromLink(u: number, ref: string): Promise<void> {
    const x = parseRef(ref);
    if (!x.src) return;
    if (await this.store.getPlayer(u)) return; // приглашение - только для новичков
    await this.store.srcSet(u, x.src);
    if (x.club) await this.mir.clubCome(u, x.club);
    if (!x.num) return;
    const inviter = await this.store.playerByNum(x.num);
    if (inviter && inviter !== u) await this.store.refSet(u, inviter).catch(() => {});
  }

  /** Ссылка с целью: вызов друга - сразу в бой, знамя группы - к битве. null - обычный вход. */
  private async arrive(u: number, ref: string): Promise<View | null> {
    const x = parseRef(ref);
    if (x.dare) return this.mir.dareCome(u, x.num!);
    if (x.quiz || x.match) return this.route(u, u, x.quiz ? { a: "qzQ", t: x.quiz, s: "" } : { a: "mtQ", k: x.match!, s: "" });
    if (x.setup) return this.setup.press(u, x.setup, "start");
    if (x.appeal) return this.chat.warden.open(u, x.appeal);
    if (x.src === "zapiska") return this.whispers.menu(u);
    if (x.game) return this.dosug.duels.join(u, await this.store.getPlayer(u), x.game);
    const say = { slovo: "wd", zvezdy: "hs", itogi: "yr", saga: "sg" }[x.src ?? ""];
    if (say) return this.route(u, u, { a: "zx", x: say });
    // плитки меню группы: книга, досуг и беседа открыты всем, босс ждёт героя
    const tile = tileView(x.src ?? "");
    if (tile) return tile;
    if (x.src === "dosug") return this.route(u, u, { a: "zz" });
    if (x.src === "delo") return this.route(u, u, { a: "bz" }); // кнопки страницы «Своё дело» на сайте
    if (x.src === "komandy" || x.src === "boss") return (await this.store.getPlayer(u)) ? this.route(u, u, { a: x.src === "boss" ? "wb" : "help" }) : null;
    return x.club && (await this.store.getPlayer(u)) ? this.mir.clubCome(u, x.club) : null;
  }

  private async refByCommand(u: number, arg: string): Promise<View> {
    const p = await this.store.getPlayer(u);
    if (p && p.level >= REFERRAL.level) throw new GameError(`Указать пригласившего можно только до ${REFERRAL.level} уровня.`);
    const inviter = await this.resolveTarget({ from_id: u, peer_id: u }, arg.trim());
    if (!inviter || inviter === u) throw new GameError("Не нашёл такого игрока. Напишите его игровой ID: «меня пригласил 12».");
    humanOnly(inviter);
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
      await this.tell(u, `🏁 Вы ${rank}-й Первопроходец Эльтара! Титул «${EXTRA_TITLES.pio}» и +${PIONEER.gems} 💎 уже ваши.\nВыбрать титул: «титулы».`);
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
    await this.tell(u, `🤝 Вы дошли до ${REFERRAL.level} уровня! Вам и ${a?.name ?? "пригласившему"} по +${REFERRAL.gems} 💎.`);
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
      "Сто лет назад в столице погас последний огонь. Королевство пало, из Бездны ползёт Тьма, и остановить её некому.",
      "",
      "Разве что вам. Я - Летописец. Чернила есть, дело за героем.",
    ].join("\n");
    const card = this.classList(o);
    return {
      ...card,
      text: [pre, "", card.text].join("\n"),
      pre,
      // в личке убираем нижнюю клавиатуру: героя нет - кнопки меню и «Начать» не нужны
      clearKb: o === undefined,
      fresh: true,
    };
  }

  /** Все классы одним экраном: по фразе на каждый, подробности - по кнопке. */
  private classList(o?: number): View {
    const list = Object.values(CLASSES), rows: Button[][] = [];
    for (let i = 0; i < list.length; i += 2) rows.push(list.slice(i, i + 2).map((c) => btn.cb(`${c.emoji} ${c.name}`, this.pl({ a: "clsV", c: c.id }, o), "primary")));
    return {
      text: ["Кем вы войдёте в Эльтар?", "", "🌾 Не любите драться? Живите мирно: рыбалка, дом, загадки, истории и своя харчевня.", "", ...list.map((c) => `${c.emoji} ${c.name}: ${CLASS_LINE[c.id]}`), "", "Нажмите на класс, чтобы узнать о нём больше. Новичку легче всего воином или паладином."].join("\n"),
      kb: inline([...rows, [btn.cb("🌾 Жить мирно, без боёв", this.pl({ a: "cls", c: CALM_CLASS, pc: 1 }, o), "positive")], [btn.cb("📜 Что это за игра?", this.pl({ a: "about" }, o))]]),
      fresh: false,
    };
  }

  /** Карточка класса с подробными статами. Стрелки листают классы, сообщение правится на месте. */
  private classCard(id: string, o?: number, full = false): View {
    if (!full) {
      const c = CLASSES[id as ClassId] ?? CLASSES.warrior;
      const list = Object.values(CLASSES), i = list.indexOf(c), prev = list[(i + list.length - 1) % list.length], next = list[(i + 1) % list.length];
      return {
        text: [
          `${c.emoji} ${c.name.toUpperCase()}`, CLASS_LORE[c.id], "",
          `🎭 ${c.role[0].toUpperCase()}${c.role.slice(1)}`,
          `🎚 Сложность: ${"★".repeat(c.diff)}${"☆".repeat(3 - c.diff)}${c.diff === 1 ? ", хорош для первого раза" : c.diff === 3 ? ", для смелых" : ""}`, "",
          `✨ ${c.skill.name}: ${c.skill.about}`, "",
          `👍 ${c.pros[0].toUpperCase()}${c.pros.slice(1)}`, `👎 ${c.cons[0].toUpperCase()}${c.cons.slice(1)}`,
        ].join("\n"),
        photo: this.attachment(`cls_${c.id}`),
        kb: inline([
          [btn.cb(`✅ Играть: ${c.name}`, this.pl({ a: "cls", c: c.id }, o), "positive")],
          [btn.cb(`◀ ${prev.emoji} ${prev.name}`, this.pl({ a: "clsV", c: prev.id }, o)), btn.cb(`${next.emoji} ${next.name} ▶`, this.pl({ a: "clsV", c: next.id }, o))],
          [btn.cb("📊 Подробнее", this.pl({ a: "clsV", c: c.id, f: 1 }, o)), btn.cb("◀ Все классы", this.pl({ a: "clsV" }, o))],
        ]),
        fresh: false,
      };
    }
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
    const kinds = kindsFor("weapon", c.id).map((k) => KINDS[k].name.toLowerCase()).join(", ");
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
      `🗡 Оружие класса (+${Math.round(GEAR.profBonus * 100)}% к его свойствам): ${kinds}`,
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
        [btn.cb(`✅ Играть: ${c.name}`, this.pl({ a: "cls", c: c.id }, o), "positive")],
        [btn.cb(`◀ ${prev.emoji} ${prev.name}`, this.pl({ a: "clsV", c: prev.id, f: 1 }, o)), btn.cb(`${next.emoji} ${next.name} ▶`, this.pl({ a: "clsV", c: next.id, f: 1 }, o))],
        [btn.cb("◀ Кратко", this.pl({ a: "clsV", c: c.id }, o))],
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
      "⚒ Заточка до +15 за золото, перековка свойств камнями перемен.",
      "⛏ Промыслы: руда и травы, пока вы заняты своими делами.",
      `🛡 ${Object.keys(CLASSES).length} классов героев со своими умениями.`,
      "🏰 Гильдии с общей казной и бонусами.",
      "🤺 Дуэли с друзьями в беседах, 🍺 кости в таверне, 🏆 рейтинги.",
      "🏛 В беседах: репутация, браки, модерация.",
      "",
      "Выберите класс, чтобы начать:",
    ].join("\n");
  }

  private async createHero(u: number, cls: string, inChat: boolean, calm = false): Promise<View> {
    if (!Object.hasOwn(CLASSES, cls)) throw new GameError("Неизвестный класс.");
    const existing = await this.store.getPlayer(u);
    if (existing) return { ...(await this.hero(existing)), snack: "Герой уже создан!" };
    let name = "Странник";
    try {
      const users = await this.vk.call<{ first_name: string }[]>("users.get", { user_ids: u });
      const n = users?.[0]?.first_name?.trim();
      if (n && NAME_RE.test(n)) name = n;
    } catch { /* имя по умолчанию */ }
    const data = newPlayerData(this.now());
    data.tut = { n: 0 };
    if (calm) data.clm = { on: 1 };
    if (!inChat) data.kbv = KB_VER; // клавиатура придёт вместе с приветствием
    if (!inChat) data.askName = this.now(); // в личке следующим сообщением спросим ник
    try {
      await this.store.createPlayer(u, name, cls as ClassId, BALANCE.startGold, data);
    } catch (e) {
      if (!(e instanceof DbError && e.code === "EXISTS")) throw e;
    }
    // доля за набег в беседе, где бился ещё без героя
    const share = await recruitShare(this.store, u, this.now()).catch(() => null);
    if (share) {
      await this.mutate(u, (p) => {
        p.gold += share.gold;
        p.data.mats.ore += share.ore;
      });
    }
    const shareLine = share ? [`👹 Ваша доля за набег ждала вас: +${share.gold} 🪙, +${share.ore} ⛏`] : [];
    // сундук из бесед: находки ждали героя
    const chestN = await this.store.chestTake(u).catch(() => 0);
    const chestLines = chestN ? (await this.mutate(u, (p) => chestGive(p, chestN))).r : [];
    shareLine.push(...chestLines);
    if (!inChat) shareLine.push(...(await this.mir.newborn(u).catch((e) => (console.error("newborn", e), [] as string[]))));
    const c = CLASSES[cls as ClassId];
    const don = await this.donut.sync(u).catch((e) => {
      console.error("donut new hero", e);
      return null;
    });
    if (inChat) {
      return {
        text: [
          ...(don?.gems ? [`💳 Пропуск Эльтара: +${don.gems} 💎 из сундука уже у героя!`] : []),
          ...shareLine, this.startText(name, cls as ClassId),
        ].join("\n"),
        kb: inline([[btn.cb("🗺 Земли", { a: "map", o: u }, "primary"), btn.cb("👤 Герой", { a: "hero", o: u })]]),
        fresh: true,
        snack: "Герой создан!",
      };
    }
    // в личке по порядку: карточка класса становится «путь выбран» (кнопки убраны),
    // следом вопрос о нике, а приветствие героя с главным меню - уже после ника
    return {
      lead: [this.namePrompt(name)],
      text: [
        ...(calm ? ["🌾 Выбрана мирная жизнь.", "Тихая заводь, свой дом и гости у очага. Меч пусть висит на гвозде."] : [`${c.emoji} Выбран путь: ${c.name}.`]), ...shareLine,
        ...(don?.gems ? [`💳 Пропуск Эльтара: +${don.gems} 💎 из сундука уже у героя!`] : []),
      ].join("\n"),
      photo: this.attachment(calm ? "fishing" : `cls_${c.id}`),
      kb: NO_KB,
      fresh: false,
      snack: "Путь выбран!",
    };
  }

  /** Первое приветствие героя: после выбора класса в беседе и после ника в личке. */
  private startText(name: string, cls: ClassId, calm = false): string {
    const c = CLASSES[cls];
    if (calm) return ["🎉 Летописец открывает новую страницу.", `🌾 ${name} селится у Тихой заводи!`, "", `На обзаведение: ${BALANCE.startGold} 🪙.`, "", "🏠 Собьётесь с пути - нажмите «Главная».", "⚔ Захочется приключений - бои ждут на «Карте»."].join("\n");
    return [
      `🎉 Летописец открывает новую страницу.`,
      `${c.emoji} ${name}, ${c.name.toLowerCase()} из рода смелых, вступает в Эльтар!`,
      "",
      `В дорогу: ${BALANCE.startGold} 🪙 и ${BALANCE.startPotions} 🧪 зелья.`,
      "",
      "🏠 Собьётесь с пути - нажмите «Главная».",
      "✏ Сменить имя потом: «ник Новое имя».",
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
    return { ...this.gates(p), fresh: true, lead: [{ text: this.startText(p.name, p.cls, isCalm(p)), kb: this.mainKeyboard(p) }] };
  }

  /** Первая сцена: сразу к бою, без меню. */
  private gates(p: Player): View {
    const s = step(p);
    if (isCalm(p)) {
      return {
        text: ["🌾 Утро у Тихой заводи. Туман над водой, поплавок ещё сухой, а в печи уже потрескивает.", "", "Драться сегодня никто не просит.", "", ...(s ? [`🎁 За первую рыбу: ${stepReward(s.s)}`] : [])].join("\n"),
        kb: inline([[btn.cb("🎣 К заводи", { a: "fsh" }, "positive")], [btn.cb("🎲 Досуг", { a: "cat", c: "uy" }, "primary")]]),
        photo: this.attachment("fishing"),
      };
    }
    return {
      text: [
        "🌲 Ворота заставы скрипят и закрываются за спиной. Впереди Шепчущий лес, и он уже знает ваше имя.", "",
        "Из тумана доносится вой. Близко.", "",
        ...(s ? [`🎁 За первую победу: ${stepReward(s.s)}`] : []),
      ].join("\n"),
      kb: inline([[btn.cb("⚔ Навстречу вою", { a: "go", l: LOCATIONS[0].id }, "positive")]]),
      photo: this.attachment("loc_1"),
    };
  }

  /**
   * Нижние кнопки: до пяти рядов по две, набор считает lowList (nav.ts). Без героя - полный набор.
   */
  mainKeyboard(p?: Look): Keyboard {
    const l = lowList(p).map((x) => btn.text(x.b, x.a as Payload, x.c)), rows: Button[][] = [];
    for (let i = 0; i < l.length; i += 2) rows.push(l.slice(i, i + 2));
    return persistent(rows);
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
      p = await this.look(p);
      const s = stats(p), best = bestGear(p).length > 0;
      const canDrink = p.data.hp < s.maxHp && (p.data.potions.small + p.data.potions.big) > 0 && !p.data.battle;
      return {
        text: [
          ...head("🎒 Вещи"), "Сталь любит заботу. Проверьте ремни перед дорогой.", "",
          `🎒 В сумке: ${p.data.inv.length}/${invMax(p)}`, `🎽 Надето: ${Object.values(p.data.eq).filter(Boolean).length} из ${SLOTS.length}`,
          `🧪 Зелья: ${p.data.potions.small} малых, ${p.data.potions.big} больших`, `❤ Здоровье: ${fmt(p.data.hp)}/${fmt(s.maxHp)}`, "",
          ...(best ? ["⚡ В сумке есть вещи сильнее надетых!", ""] : []),
          "⚒ Кузница - заточить, выковать, перековать", "🧩 Комплекты - бонусы за набор вещей", "🐎 Конюшня - лошадь для дороги и скачек",
          "⚖ Рынок - по твёрдой цене", "🔨 Аукцион - кто больше даст", "📔 Альбом - все виды вещей",
        ].join("\n"),
        kb: inline([
          ...(best ? [[b("⚡ Надеть лучшее", { a: "eqB" }, "positive")]] : []),
          [b("🎒 Сумка", { a: "bag" }, "primary"), b("⚒ Кузница", { a: "forge" }, "primary")],
          [b("⚖ Рынок", { a: "mkt" }), b("🔨 Аукцион", { a: "auc" })],
          [b("🧩 Комплекты", { a: "set" }), b("🐎 Конюшня", { a: "hr" })],
          [b("📔 Альбом", { a: "col" }), ...(canDrink ? [b("🧪 Зелье", { a: "drink", r: "gear" }, "positive")] : [])],
        ]),
      };
    }
    if (c === "pvp") {
      return {
        text: [
          ...head("⚔ Все бои"),
          "С чудищами:", `🐲 Босс мира - бьём всем миром (−${WB.energy} ⚡)`, "📜 История - прошлые боссы мира", `${TRIAL.emoji} Башня - волны врагов`, "🤖 Автобой - герой сражается сам", "👬 Вдвоём - подземелье с другом", "",
          "С игроками:", "🏟 Арена - бои по рейтингу", ...(dm ? ["🤺 Дуэль - вызов другу"] : []), "🏆 Топ - рейтинги и сезон месяца", "",
          "Подземелья группой и турниры проходят в беседах.",
        ].join("\n"),
        kb: inline([
          [b("🐲 Босс мира", { a: "wb" }, "negative"), b("📜 История", { a: "wbL" })],
          [b(`${TRIAL.emoji} Башня`, { a: "tri" }), b("🤖 Автобой", { a: "ab" })],
          [b("👬 Вдвоём", { a: "duo" }), b("🏟 Арена", { a: "arena" }, "primary")],
          [...(dm ? [b("🤺 Дуэль", { a: "dlF" }, "primary")] : []), b("🏆 Топ", { a: "top" })],
          [b("◀ Походы", { a: "map" })],
        ]),
      };
    }
    if (c === "life") return this.life.menu(p, o);
    if (c === "trk") return this.trakt.menu(p, o);
    if (c === "mir") return this.mir.menu(p, o);
    if (c === "uy") return this.uyut.menu(p);
    if (c === "dev") {
      const talOpen = openTalentTier(p) !== null, awOpen = awakenOpen(p);
      return {
        text: [
          ...head("📈 Развитие героя"),
          "🔥 Умения - какие три взять в бой",
          `🌟 Таланты - выбор бонусов по мере роста${talOpen ? " ❗ доступен новый" : ""}`,
          `✨ Пробуждение - путь класса с ${AWAKEN_LEVEL} уровня${awOpen ? " ❗" : ""}`,
          "📚 Бестиарий - бонусы за изученных чудищ",
          "🏅 Достижения - награды за подвиги",
          "🎖 Титулы - звание рядом с именем",
          "📖 Летопись - сюжет",
          "♻ Новый путь - перерождение со 100 уровня",
          "🖼 Карточка - герой картинкой",
        ].join("\n"),
        kb: inline(pairs([
          b("🔥 Умения", { a: "sk" }, "primary"), b(`🌟 Таланты${talOpen ? " ❗" : ""}`, { a: "tal" }, talOpen ? "positive" : undefined),
          b(`✨ Пробуждение${awOpen ? " ❗" : ""}`, { a: "aw" }, awOpen ? "positive" : undefined),
          b("📚 Бестиарий", { a: "bst" }),
          b("🏅 Достижения", { a: "ach" }), b("🎖 Титулы", { a: "ttl" }),
          b("📖 Летопись", { a: "story" }), b("🖼 Карточка", { a: "card" }),
          b("♻ Новый путь", { a: "rb" }), b("◀ Герой", { a: "hero" }),
        ])),
      };
    }
    if (c === "soc") {
      const fr = p.data.fr?.length ?? 0, inc = p.data.frIn?.length ?? 0;
      return {
        text: [
          ...head("👥 Люди"),
          `🆔 Ваш ID: ${p.num ?? "?"}`,
          `👥 Друзей: ${fr}`,
          ...(inc ? [`📨 Заявок: ${inc} ❗`] : []),
          "",
          ...(["guild", "mn", "fam"].some((a) => !lockOf(p, { a })) ? ["Вместе:"] : []), "🏰 Гильдия - союз героев", "🎓 Наставник - награды обоим", "💞 Семья - общий очаг", "",
          "По ID игрока:", "✉ написать, 🎁 подарить, 💰 перевести золото, 🔎 открыть профиль",
        ].join("\n"),
        kb: inline(pairs([
          b(`👥 Мои друзья${inc ? " ❗" : ""}`, { a: "fr" }, inc ? "positive" : "primary"), b("🤝 Пригласить", { a: "inv" }, "positive"),
          b("🏰 Гильдия", { a: "guild" }, "primary"),
          b("🎓 Наставник", { a: "mn" }), b("💞 Семья", { a: "fam" }),
          b("✉ Письмо", { a: "how", k: "pm" }), b("🎁 Подарить", { a: "how", k: "gift" }),
          b("💰 Перевод", { a: "how", k: "send" }), b("🔎 Игрок", { a: "how", k: "find" }),
        ])),
      };
    }
    // «Настройки»: пропуск, настройки, справка
    const owner = await this.treasury.isOwner(u);
    const gift = giftReady(p, this.now());
    return {
      text: [
        ...head("⚙ Настройки и справка"),
        "💳 Пропуск Эльтара - подписка VK Донат",
        ...(gift ? ["🎀 Подарок покровителя ждёт!"] : []),
        `🔔 Напоминания: ${p.data.noN ? "выключены" : "включены"}`,
        `📯 Странники: ${p.data.nq ? "не зовут первыми" : "зовут на бой и в поход"}`,
        "✏ Ник - сменить имя героя",
        "🎟 Промокод - ввести код и забрать подарок",
        "❓ Помощь - с чего начать и ответы на вопросы",
        "📜 Команды - все команды по разделам",
        "🏁 Конкурс - первые герои Эльтара",
        "📖 Об игре - что это за мир",
        ...(owner ? ["🏦 Фонд - ваша комиссия с переводов"] : []),
      ].join("\n"),
      kb: inline(pairs([
        b("💳 Пропуск", { a: "pass" }, "primary"), gift ? b("🎀 Подарок", { a: "pgf" }, "positive") : b("🏁 Конкурс", { a: "pio" }),
        b(p.data.noN ? "🔔 Включить" : "🔕 Выключить", { a: "ntf", v: p.data.noN ? 1 : 0 }),
        b(p.data.nq ? "📯 Странники" : "🔕 Странники", { a: "npQ", v: p.data.nq ? 1 : 0 }),
        b("✏ Ник", { a: "how", k: "nick" }), b("🎟 Промокод", { a: "how", k: "promo" }),
        b("❓ Помощь", { a: "hlp" }), b("📜 Команды", { a: "help" }), b("📖 Об игре", { a: "about" }),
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
      promo: ["🎟 Промокод", "", "Напишите боту:", "«промокод КОД»", "", "Коды появляются в постах сообщества."],
      nick: ["✏ Сменить ник", "", "Напишите боту:", "«ник Новое имя»", "", "• 3-20 символов: буквы, цифры, пробел, дефис", `• первый раз бесплатно, потом ${fmt(BALANCE.renameCost)} 🪙`, "• Не называть героя в записях группы: «имя в группе выкл»"],
    };
    const back = k === "nick" || k === "promo" ? "more" : "soc";
    return {
      text: (texts[k] ?? texts.pm).join("\n"),
      kb: inline([[btn.cb("◀ Назад", this.pl({ a: "cat", c: back }, o))]]),
    };
  }

  private itemLine(it: Item): string {
    const st = itemStats(it);
    const parts = STAT_KEYS.filter((k) => Math.round(st[k])).map((k) => `${STAT_INFO[k].e}${Math.round(st[k])}${STAT_INFO[k].pct ? "%" : ""}`);
    return `${RARITIES[it.rarity].emoji} ${it.name}${it.up ? ` +${it.up}` : ""} [ур. ${it.ilvl}${itemRequiredLevel(it) === it.ilvl ? "" : `; надеть с ${itemRequiredLevel(it)} ур.`}] (${parts.join(" ")})`;
  }

  /** Характеристики героя столбиком. */
  private statLines(s: Stats, cls: ClassId): string[] {
    const dt = CLASS_COMBAT[cls].dt === "m" ? "магический" : "физический";
    const top = (k: keyof typeof GEAR.cap, v: number) => (v >= GEAR.cap[k] ? " (предел)" : "");
    return [
      `💥 Урон класса: ${dt}`,
      `⚔ Физ. атака: ${fmt(s.atk)}`,
      `🪄 Маг. атака: ${fmt(s.matk)}`,
      `🛡 Физ. защита: ${fmt(s.def)}`,
      `🧿 Маг. защита: ${fmt(s.mdef)}`,
      `🎯 Крит: ${s.crit}%${top("crit", s.crit)}`,
      `⚡ Сила крита: ×${fmt2(critK(s))}${s.crit >= GEAR.cap.crit ? " (растёт от лишнего крита)" : ""}`,
      `💨 Уклонение: ${s.dodge}%${top("dodge", s.dodge)}`,
      `⏩ Второй ход: ${s.haste}%${top("haste", s.haste)}`,
    ];
  }

  private async hero(raw: Player, o?: number, page: 0 | 1 | 2 = 0): Promise<View> {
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
      ...(d.rb ? [`♻ Перерождение: ${"⭐".repeat(d.rb)}`] : []),
      `🆔 ID: ${p.num ?? "?"} (вас найдут так: «профиль ${p.num ?? ""}»)`,
      "",
      ...(page === 1 ? [
        "📊 Характеристики", ...this.statLines(s, p.cls), `💪 Сила героя: ${fmt(power(p))}`,
      ] : page === 2 ? [
        "🎽 Снаряжение", ...eq, "", "🎒 Запасы", `🧪 Малые зелья: ${d.potions.small}`, `⚗ Большие зелья: ${d.potions.big}`, `⛏ Руда: ${d.mats.ore}`, `🌿 Травы: ${d.mats.herb}`, `🔮 Камни перемен: ${d.mats.stone ?? 0}`,
        "", "📜 Подвиги", `🏆 Побед в походах: ${fmt(d.wins)}`, `👑 Боссов повержено: ${d.bosses}`, `🤺 Дуэлей выиграно: ${p.pvp}`, `🏟 Арена: ⭐ ${arenaRating(p)}`,
        `🍂 Сезон «${seasonName(seasonId(this.now()))}»: ${season} очк.`, `🏅 Достижений: ${(d.ach ?? []).length}/${ACHIEVEMENTS.length}`,
      ] : [
        `✨ Опыт: ${bar(p.xp, xpToNext(p.level))} ${fmt(p.xp)}/${fmt(xpToNext(p.level))}`,
        `❤ Здоровье: ${bar(d.hp, s.maxHp)} ${fmt(d.hp)}/${fmt(s.maxHp)}`,
        `⚡ Энергия: ${enLine}`,
        `🪙 Золото: ${fmt(p.gold)}`,
        `💎 Кристаллы: ${fmt(p.gems)}`,
        ...(d.bnk?.g ? [`🏦 В банке: ${fmt(d.bnk.g)}`] : []),
        ...buffLines(p, this.now()),
        `💪 Сила героя: ${fmt(power(p))}${rank ? ` (место в топе: ${rank})` : ""}`,
        "",
        `🏰 Гильдия: ${guild ? `${guild.name} (ур. ${guild.level})` : "нет"}`,
        ...(pet ? [`🐾 Питомец: ${pet.emoji} ${pet.name}, ур. ${petLevel(d, pet.id)}`] : []),
        ...(awakenLine(p) ? [awakenLine(p)!] : []),
        ...(passLine(p, this.now()) ? [passLine(p, this.now())!] : []),
      ]),
    ];
    if (d.battle) lines.push("", "⚔ Вы в бою! Враг ждёт вашего хода.");
    if (d.gather) lines.push(this.now() >= d.gather.end ? "📦 Промысел закончен - заберите добычу!" : `${GATHER[d.gather.kind].emoji} На промысле ещё ${Math.ceil((d.gather.end - this.now()) / 60000)} мин.`);
    const rows: Button[][] = d.battle ? [[btn.cb("⚔ Вернуться в бой", this.pl({ a: "map" }, o), "negative")]] : [];
    const quick: Button[] = [];
    if (d.energy < BALANCE.energyMax) quick.push(btn.cb("⚡ Энергия", { a: "en" }, "positive"));
    if (giftReady(p, this.now())) quick.push(btn.cb("🎀 Подарок", this.pl({ a: "pgf" }, o), "positive"));
    const drinkH = this.drinkButton(p, "hero", o);
    if (drinkH && quick.length < 2) quick.unshift(drinkH);
    if (quick.length) rows.push(quick);
    const talOpen = openTalentTier(p) !== null;
    if (talOpen) lines.push("", "🌟 Доступен новый талант!");
    const awOpen = awakenOpen(p);
    if (awOpen) lines.push(`✨ Можно пробудить силу класса: «пробуждение».`);
    rows.push(
      [btn.cb(`🌟 Таланты${talOpen ? " ❗" : ""}`, this.pl({ a: "tal" }, o), talOpen ? "positive" : "primary"), btn.cb("🐾 Питомцы", this.pl({ a: "pets" }, o), "primary")],
      [btn.cb("🏅 Достижения", this.pl({ a: "ach" }, o)), btn.cb(`📈 Развитие${awOpen ? "❗" : ""}`, this.pl({ a: "cat", c: "dev" }, o), awOpen ? "positive" : "secondary")],
      [page === 1 ? btn.cb("◀ Кратко", this.pl({ a: "hero" }, o)) : btn.cb("📊 Статы", this.pl({ a: "heroF" }, o)), page === 2 ? btn.cb("◀ Кратко", this.pl({ a: "hero" }, o)) : btn.cb("🎽 Снаряжение", this.pl({ a: "heroF", t: "2" }, o))],
    );
    return { text: lines.join("\n"), kb: inline(rows), photo: this.attachment(`cls_${p.cls}`) };
  }

  // ================= беседы: карточка героя, меню, переход в личку =================

  private dmLink(): Promise<Button> {
    return this.chat.dmLink();
  }

  /** Ответ в беседе на полную игру: она в сообщениях сообщества. */
  private async toDm(text?: string): Promise<View> {
    return {
      priv: true,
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

  /** Меню беседы правит одно сообщение, нажимать может любой участник. */
  private chatMenu(tab: string): View {
    return { text: this.chat.menuText(tab).join("\n"), kb: inline(this.chat.menuRows(tab)), fresh: false };
  }

  private async playGame(u: number, peer: number, k: string): Promise<View> {
    return (await this.chatlife.play(u, peer, k)) ?? this.games.play(u, peer, k);
  }

  /** Игра беседы с кнопки. Отключённую командой («отключить команду набег») не запускаем. */
  private async chatGame(u: number, peer: number, k: string): Promise<View> {
    const word = Object.entries(ChatGames.WORDS).find(([, v]) => v === k)?.[0] ?? "";
    if ((await this.chat.extra.prepare(peer, word)).off) return { text: "", snack: "Эту игру в беседе отключили" };
    const wait = word ? await this.chat.order.blocked(peer, u, word) : null;
    if (wait) return { text: "", snack: wait.slice(0, 90) };
    const v = await this.playGame(u, peer, k);
    return v.text ? { ...v, fresh: true } : v;
  }

  /** Пульт настроек уходит админу в личку: нижние кнопки беседы видят все. */
  private async openPanel(u: number, peer: number, page = "set"): Promise<View> {
    await this.chat.need(peer, u, "settings");
    await this.chat.panel.begin(u, peer);
    const v = await this.chat.panel.press(u, peer, page);
    try {
      await this.send(u, v);
    } catch (e) {
      console.error("panel dm", u, e);
      return {
        text: "⚙ Настройки приходят в личные сообщения, а писать вам я пока не могу. Нажмите кнопку и «Начать»: настройка этой беседы сразу откроется.", note: true,
        kb: inline([[btn.link("⚙ Открыть настройку", `https://vk.me/club${await this.groupIdFn()}?ref=nast_${peer - CHAT_PEER}`)]]),
      };
    }
    if (page === "ch") return { text: "🩺 Итог проверки отправил вам в личку.", snack: "🩺 Проверка у вас в личке", note: true };
    return { text: "⚙ Настройки беседы отправил вам в личку.", snack: "⚙ Настройки у вас в личке", note: true };
  }

  /** Ответ для админа беседы: в личку, в беседе остаётся короткая пометка. ВК не умеет показать сообщение только части участников. */
  private async toAdmin(u: number, peer: number, v: View): Promise<View> {
    // нижние кнопки беседы меняются только сообщением в ней самой
    const kb = v.kb as (Keyboard & { inline?: boolean }) | undefined;
    if ((kb && !kb.inline) || v.note || v.photo) return v;
    const title = (await this.store.chat(peer)).title;
    try {
      await this.send(u, { ...v, text: `🔒 Беседа${title ? ` «${ChatModule.safeTitle(title)}»` : ""}\n\n${v.text}` });
    } catch (e) {
      if (!CLOSED_DM.test(String((e as Error).message))) throw e;
      return { text: "🔒 Готово. Ответы для админов присылаю в личку, а писать вам пока не могу: откройте её и напишите «начать».", note: true, kb: inline([[await this.dmLink()]]) };
    }
    return { text: "🔒 Ответил вам в личку.", snack: "🔒 Ответ у вас в личке", note: true };
  }

  /** «⚠ Сделайте бота администратором» касается только админа: из общего ответа убираем и говорим в личке. */
  private async hint(u: number, peer: number, v: View): Promise<View> {
    const x = v.text.match(/\n\(?⚠? ?(?:Сделайте бота администратором|Бот не администратор беседы|Мут не сработает: бот)[^\n]*/);
    if (!x) return v;
    const sent = await this.send(u, { text: x[0].trim() }).then(() => true, () => false);
    return sent ? { ...v, text: v.text.replace(x[0], "") } : v;
  }

  /** Бота добавили: мастер уходит в личку позвавшему. Личка закрыта - ничего: кнопка «Настроить» есть в приветствии. */
  private async offerSetup(u: number, peer: number): Promise<void> {
    const v = await this.setup.first(peer, await this.chat.refreshAdmins(peer).catch(() => false));
    try {
      await this.send(u, v);
      await this.chat.extra.setExt(peer, { hh: true }); // про встречу и прощание админ уже прочёл
    } catch (e) {
      console.warn("setup dm", (e as Error).message);
    }
  }

  /** «⚙ Админам» под приветствием: вводная и настройка приходят в личку любому админу беседы. */
  private async forAdmins(u: number, peer: number): Promise<View> {
    const v = await this.setup.press(u, peer, "start");
    if (!v.text) return v;
    try {
      await this.send(u, v);
    } catch (e) {
      if (!CLOSED_DM.test(String((e as Error).message))) throw e;
      return {
        text: "⚙ Всё для админов присылаю в личку, а писать вам пока не могу. Откройте её кнопкой, там всё и придёт.", note: true,
        kb: inline([[btn.link("⚙ Настроить беседу", `https://vk.me/club${await this.groupIdFn()}?ref=nast_${peer - CHAT_PEER}`)]]),
      };
    }
    return { text: "⚙ Отправил вам в личку, как всё устроено.", snack: "⚙ Всё для админов у вас в личке", note: true };
  }

  /** Экран открылся на месте меню: даём вернуться, если кнопка помещается. */
  private backToMenu(v: View, tab: string): View {
    const rows = (v.kb as Keyboard | undefined)?.buttons ?? [];
    if (rows.length > 5 || rows.flat().length > 9) return v;
    return { ...v, kb: inline([...rows, [btn.cb("◀ Назад", { a: "cm", t: tab })]]) };
  }

  private async chatMenuAction(u: number, peer: number, tab: string, k: string): Promise<View> {
    if (!isChat(peer)) return this.route(u, peer, { a: "start" });
    // игра
    if (k === "hero") {
      const p = await this.store.getPlayer(u);
      if (!p) return this.backToMenu({ text: "👤 Героя у вас пока нет. Создать его минутное дело: откройте личку и выберите класс.", kb: inline([[await this.dmLink()]]) }, tab);
      return { ...this.backToMenu(await this.chatHero(p), tab), fresh: true };
    }
    if (k === "saga") return this.backToMenu(await this.chatlife.saga(peer, true), tab);
    if (k === "set") return { ...(await this.openPanel(u, peer)), fresh: true };
    if (k === "union") return this.backToMenu(await this.union.view(peer), tab);
    if (ChatGames.LABEL[k]) return this.chatGame(u, peer, k);
    if (k === "top") return { ...this.backToMenu(await this.top("level", undefined, peer), tab), fresh: true };
    if (k === "dun" || k === "tour" || k === "prd") return { ...(await this.party.open(u, peer, k === "tour" ? "tour" : k === "prd" ? "raid" : "dungeon")), fresh: true };
    // команды беседы: списки правятся на месте под меню, события приходят отдельным сообщением
    const cmd = ChatModule.MENU_CMD[k];
    if (!cmd) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    const wait = await this.chat.order.blocked(peer, u, cmd.text);
    if (wait) return { text: "", snack: wait.slice(0, 90) };
    const r = await this.chat.command({ from_id: u, peer_id: peer, text: cmd.text } as IncomingMessage, cmd.text);
    if (!r) return this.chatMenu(tab);
    if (cmd.fresh || r.photo || r.fresh) return { ...r, fresh: true };
    if (r.kb) {
      const rows = (r.kb as Keyboard).buttons ?? [];
      return { ...r, kb: inline([...rows, [btn.cb("◀ Назад", { a: "cm", t: tab })]]), fresh: false };
    }
    // «Правила» под приветствием новичка: просто правила, без кнопок
    if (tab === "-") return { text: r.text, fresh: true };
    return { text: r.text, kb: inline([[btn.cb("◀ Назад", { a: "cm", t: tab })]]), fresh: false };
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
      "🗺 Земли Эльтара",
      ...(pages > 1 ? [`📄 Земли ${first + 1}-${end} из ${open.length}`] : []),
      `⚡ Энергия: ${p.data.energy}/${BALANCE.energyMax}`,
      `🎒 Вылазка стоит: ${BALANCE.fightEnergy} ⚡`,
      ...(p.data.sgu ? [`🌊 Прилив сил: ещё ${mins(Math.max(1, Math.ceil((p.data.sgu - this.now()) / 60_000)))} без ⚡`] : []),
      ...(mounted(p.data) && !p.data.sgu ? [`🐎 Верхом: ${p.data.hr!.n} без ⚡, с натиском`] : []),
      ...(k > 1 ? [`🎁 Ваши вещи лучше обычных: награда ×${fmt2(scaleReward(k))}, враги крепче лишь немного`] : []),
      ...(huntOpen(p, this.now()) ? [`🐾 Охота дня: ${huntOf(p, this.now())?.n ?? 0} из ${HUNT.fights}`] : []),
      "",
      ...shown.flatMap((l) => [`${l.emoji} ${l.name}`, `      👹 враги ${l.mobLevel[0]}-${l.mobLevel[1]} ур.`, `      ${l.about}`, `      ${this.bossLine(p, l)}`, ...this.riftLine(p, l)]),
      ...(next && pg === pages - 1 ? ["", `🔒 ${next.name} - откроется на ${next.minLevel} уровне`] : []),
    ].join("\n");
    const rows: Button[][] = shown.map((l) => [
      btn.cb(`${l.emoji} ${l.name}`, this.pl({ a: "go", l: l.id }, o), "primary"),
    ]);
    if (pages > 1) {
      const nav: Button[] = [];
      if (pg > 0) nav.push(btn.cb("⬇ Слабее", this.pl({ a: "map", pg: pg - 1 }, o)));
      if (pg < pages - 1) nav.push(btn.cb("⬆ Сильнее", this.pl({ a: "map", pg: pg + 1 }, o)));
      rows.push(nav);
    }
    const drinkM = this.drinkButton(p, "map", o), boss = open.find((l) => !p.data.bk?.[l.boss.key] && bossReady(p, l));
    rows.push([
      ...(!lockOf(p, { a: "ab" }) ? [btn.cb(p.data.ab?.run ? "🤖 Бой идёт" : "🤖 Автобой", this.pl({ a: "ab" }, o), "positive")] : []),
      // непобеждённый босс важнее башни: она есть и в «Все бои»
      ...(boss ? [btn.cb("👑 Босс", this.pl({ a: "go", l: boss.id, b: 1 }, o), "negative")] : !lockOf(p, { a: "tri" }) ? [btn.cb(`${TRIAL.emoji} Башня`, this.pl({ a: "tri" }, o), "positive")] : []),
    ]);
    const pots = p.data.potions.small + p.data.potions.big;
    rows.push([
      ...(drinkM ? [btn.cb(pots > 99 ? "🧪 Зелье" : `🧪 ×${pots}`, this.pl({ a: "drink", r: "map" }, o), "positive")] : []),
      ...(!lockOf(p, { a: "hn" }) ? [btn.cb("🐾 Охота", this.pl({ a: "hn" }, o), huntOpen(p, this.now()) ? "positive" : "secondary")] : []),
      btn.cb(drinkM ? "⚔ Все" : "⚔ Все бои", this.pl({ a: "cat", c: "pvp" }, o)),
    ]);
    return { text, kb: inline(rows) };
  }

  private riftLine(p: Player, l: LocationDef): string[] {
    const r = riftOf(l.id, p.level), x = p.data.rf?.[l.id];
    return r ? [`      ${r.emoji} Перелом: ${r.name.toLowerCase()}${x?.g ? "" : `, страж ${Math.min(x?.n ?? 0, RIFT.wins)}/${RIFT.wins}`}`] : [];
  }

  /** Строка о боссе земли: сколько побед до вызова, готов, глава пройдена. */
  private bossLine(p: Player, l: LocationDef): string {
    const n = bossProgress(p, l);
    if ((p.data.bk?.[l.boss.key] ?? 0) > 0) {
      return `✅ Глава пройдена. Повторный вызов: ${n >= BALANCE.bossAfter ? "готов" : `${n}/${BALANCE.bossAfter} побед`}`;
    }
    if (n >= BALANCE.bossAfter) return `👑 ${l.boss.name} ждёт вызова: жмите «👑 Босс»`;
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
      "• после каждой 5-й волны - дар на выбор, до конца восхождения",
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
    rows.push([btn.cb("🏆 Топ башни", this.pl({ a: "top", t: "trial" }, o)), btn.cb("🗺 Земли", this.pl({ a: "map" }, o))]);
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

  /** n - номер хода с кнопки (turnNo). Второе быстрое нажатие не тратит ход вслепую: показываем, что изменилось. У старых кнопок номера нет. */
  private async act(u: number, action: BattleAction, o?: number, n?: unknown): Promise<View> {
    if (!["hit", "skill", "skill2", "skill3", "guard", "potion", "flee", "leave", "knife", "scroll"].includes(action)) throw new GameError("Неизвестное действие.");
    let loc = 0;
    const late = new Error("прошлый ход");
    const done = await this.mutate(u, (p) => {
      if (!p.data.battle) throw new GameError("Бой уже закончен.");
      if (n !== undefined && Number(n) !== turnNo(p.data.battle)) throw late;
      loc = p.data.battle.loc;
      const boss = p.data.battle.mob.boss, onHunt = !!p.data.battle.hn;
      const tr = battleTurn(p, action, this.rng, guildBonus(p.guild_level));
      const today = mskDay(this.now());
      if (tr.end === "win" && boss && tr.rewards && p.data.ab?.bd !== today) {
        p.data.ab = { ...p.data.ab, bd: today };
        tr.rewards.autoBonus = true;
      }
      const toys = tr.end === "win" ? eventWinDrop(p, this.rng, boss, this.now()) : 0;
      const prize = onHunt && tr.end ? huntDone(p, tr.end, this.rng) : undefined;
      if (tr.end === "win" && !boss && !onHunt && !tr.trial && loc !== TRIAL.id) roadWin(p, loc, this.now(), this.rng);
      return { tr, toys, prize };
    }).catch((e) => {
      if (e !== late) throw e;
      return null;
    });
    if (!done) {
      const p = await this.store.getPlayer(u), b = p?.data.battle;
      if (!b) throw new GameError("Бой уже закончен.");
      return { ...this.battleView(await this.look(p), b, [], o), snack: "Этот ход уже сделан. Вот что вышло" };
    }
    const { p, r: res, ach } = done;
    const r = res.tr;
    if (!r.end) return this.battleView(p, p.data.battle!, r.lines, o);
    return this.battleEnd(p, r, loc, o, ach, res.toys, res.prize);
  }

  private battleView(p: Player, b: Battle, fresh: string[], o?: number): View {
    const s = stats(p);
    const c = CLASSES[p.cls];
    const loc = locationById(b.loc);
    const m = b.mob;
    const log = (fresh.length ? fresh : b.log).slice(-6);
    const go = (x: string) => this.pl({ a: "act", x, n: turnNo(b) }, o);
    const trial = !!b.tw, rift = riftHint(b), own1 = loadout(p).length === 1;
    // умения на кнопках значками, чтобы экран не рос; под боем - как зовут готовые и чем они сейчас хороши
    const wait = (i: number) => i ? b.cx?.[i - 1] ?? 0 : b.cd;
    const els = loadout(p).map((_, i) => skillEl(p, i));
    const icon = (i: number) => `${ELS[els[i]].e}${els.filter((x) => x === els[i]).length > 1 ? skillName(p, i)[0] : ""}`;
    const ready = own1 ? [] : els.flatMap((el, i) => {
      const x = comboOf(b.mk?.e, el);
      return wait(i) > 0 ? [] : [`${icon(i)} ${skillName(p, i)}${x ? `: связка «${x.n}»` : b.wk === el ? ": в слабое место" : ""}`];
    });
    const text = [
      `${loc.emoji} ${loc.name}${b.hn ? ": охота на след" : ""}`,
      trial ? `🌊 Волна ${b.tw}   ⏱ Ход ${b.turn}` : `⏱ Ход ${b.turn}`,
      ...(trial ? [`💰 Копилка: ${fmt(b.tb?.xp ?? 0)} ✨  ${fmt(b.tb?.gold ?? 0)} 🪙`, ...(b.bn?.length ? [`🎁 Дары: ${b.bn.map((id) => boonOf(id)?.e ?? "").join(" ")}`] : [])] : []),
      ...(rift ? [rift] : []),
      "",
      `${m.boss ? "👑 БОСС " : m.elite ? "💢 МИНИ-БОСС " : ""}${m.emoji} ${m.name} (ур. ${m.lvl})`,
      ...(m.pw && m.pw > 1 ? [trial ? `⚖ Враг вам под стать: ×${fmt2(m.pw)}` : `🎁 Награда ×${fmt2(scaleReward(m.pw))} за хорошие вещи`] : []),
      `❤ ${bar(m.hp, m.maxHp)} ${fmt(m.hp)}/${fmt(m.maxHp)}`,
      ...(b.wk && !own1 ? [`🎯 Слабость: ${ELS[b.wk].e} ${ELS[b.wk].n}`] : []),
      ...(b.ar ? ["🛡 Панцирь: расколите связкой"] : []),
      ...(b.mk && !own1 ? [`${ELS[b.mk.e].e} След на враге: ${ELS[b.mk.e].n}`] : []),
      "",
      `${c.emoji} ${p.name} (ур. ${p.level})`,
      `❤ ${bar(p.data.hp, s.maxHp)} ${fmt(p.data.hp)}/${fmt(s.maxHp)}`,
      "━━━━━━━━━━━━",
      ...log,
      ...(firstFight(p) ? ["", b.w ? "👉 Враг замахнулся! Жмите «🛡 Защита»." : b.ct ? "👉 Вы закрылись! Теперь «🗡 Удар»: он будет сильнее." : b.turn === 1 ? "👉 Ваш первый бой. Начните с «🗡 Удар»." : "👉 Добивайте: «🗡 Удар» или умение."]
        : b.w ? ["", `❗ ${b.w.t}!`, WIND_HINT[b.w.k]] : b.ct ? ["", "↩ Ответный удар готов: бейте!"] : []),
      ...(ready.length ? ["", ...ready] : []),
    ].join("\n");
    if (b.gf) {
      const list = b.gf.map((id) => boonOf(id)!);
      return {
        text: [
          `${TRIAL.emoji} ${TRIAL.name}: волна ${b.tw! - 1} позади`, `💰 Копилка: ${fmt(b.tb?.xp ?? 0)} ✨  ${fmt(b.tb?.gold ?? 0)} 🪙`, `❤ ${bar(p.data.hp, s.maxHp)} ${fmt(p.data.hp)}/${fmt(s.maxHp)}`, "",
          "На ступенях лежат три дара. Башня позволяет взять один, и только до конца восхождения.", "",
          ...list.map((x) => `${x.e} ${x.n}: ${x.about}`),
          ...(b.bn?.length ? ["", "Уже с вами:", ...b.bn.map((id) => `${boonOf(id)!.e} ${boonOf(id)!.n}`)] : []), "",
          `Дальше ${m.boss ? "👑 " : ""}${m.emoji} ${m.name}, ${m.lvl} ур.`,
        ].join("\n"),
        photo: this.attachment(`loc_${b.loc}`),
        kb: inline([list.map((x) => btn.cb(`${x.e} ${x.n}`, this.pl({ a: "trG", k: x.id }, o), "positive")), [btn.cb("🏁 Забрать", go("leave"), "negative")]]),
      };
    }
    const hit = btn.cb("🗡 Удар", go("hit"), "primary");
    const guard = btn.cb("🛡 Защита", go("guard"), b.w && b.w.k !== "heal" ? "positive" : "secondary");
    const own = loadout(p).map((_, i) => {
      const n = wait(i), el = skillEl(p, i);
      const hot = own1 || b.w?.k === "heal" || !!comboOf(b.mk?.e, el) || b.wk === el;
      return btn.cb(own1 ? (n > 0 ? `⏳${n} ${skillName(p, i).length > 9 ? "Умение" : skillName(p, i)}` : `${ELS[el].e} ${skillName(p, i)}`) : `${icon(i)}${n > 0 ? ` ${n}` : ""}`, go(i ? `skill${i + 1}` : "skill"), n > 0 ? "secondary" : hot ? "positive" : "primary");
    });
    const pots = p.data.potions.small + p.data.potions.big;
    const potLeft = Math.max(0, potionLimit(b) - (b.pu ?? 0));
    const potion = go("potion");
    const cons = (full: boolean) => (Object.keys(CONSUMABLES) as ConsKind[]).filter((k) => (p.data.cons?.[k] ?? 0) > 0)
      .map((k) => btn.cb(`${CONSUMABLES[k].e} ${full ? `${CONSUMABLES[k].name.split(" ")[0]} ` : ""}×${p.data.cons![k]}`, go(k)));
    return {
      text, turn: fresh,
      photo: (b.mob.boss ? this.attachment(`boss_${b.mob.key}`) : undefined) ?? this.attachment(`loc_${b.loc}`),
      kb: inline([
        ...(own1 ? [[hit, own[0]], [guard, btn.cb(`🧪 Зелье ${Math.min(pots, potLeft)}/${potionLimit(b)}`, potion)]] : [[hit, guard], [...own, btn.cb(`🧪 ${Math.min(pots, potLeft)}`, potion)]]),
        rowFits(cons(true)) ? cons(true) : cons(false),
        // автобой доводит обычные бои; боссов и башню проходят сами
        [
          ...(m.boss || trial || b.hn || lockOf(p, { a: "ab" }) ? [] : [btn.cb("🤖 Автобой", this.pl({ a: "ab" }, o))]),
          trial
            ? btn.cb("🏁 Забрать", go("leave"), "negative")
            : btn.cb(m.boss ? "🚪 Отступить" : "🏃 Бежать", go("flee"), "negative"),
        ],
      ]),
    };
  }

  private battleEnd(p: Player, r: TurnResult, loc: number, o?: number, ach: AchDef[] = [], toys = 0, prize?: HuntPrize | null): View {
    if (r.trial) return this.trialEnd(p, r, o, ach);
    const lines = [...r.lines, ""];
    if (r.end === "win" && r.rewards) {
      const w = r.rewards;
      lines.push("🎁 Награда:", `• +${fmt(w.xp)} ✨`, w.unpaid ? "• 🎭 сверх дневной нормы: без золота и вещей" : `• +${fmt(w.gold)} 🪙`, ...(w.gems ? [`• +${w.gems} 💎`] : []), ...(w.stones ? [`• +${w.stones} 🔮 камень перемен`] : []));
      if (w.item) {
        lines.push(w.itemLost
          ? `🎁 ${this.itemLine(w.item)} - сумка полна, добыча потеряна!`
          : `🎁 Добыча: ${this.itemLine(w.item)}`);
      }
      if (w.levelUps) lines.push("", `🎉 НОВЫЙ УРОВЕНЬ: ${p.level}! Здоровье восстановлено.`, ["О вас уже говорят в таверне.", "Чернила не успевают сохнуть.", "Тьма запомнила ваше имя."][p.level % 3]);
      const opened = LOCATIONS.find((l) => l.minLevel === p.level && w.levelUps);
      if (opened) lines.push(`🗺 Открыта новая земля: ${opened.emoji} ${opened.name}!`, ...(LAND_TEXT[opened.id] ? [LAND_TEXT[opened.id].arrive] : []));
      if (w.levelUps && openTalentTier(p) !== null) lines.push("🌟 Доступен новый талант: «таланты».");
      if (w.levelUps && awakenOpen(p)) lines.push(`✨ ${AWAKEN_LEVEL} уровень: пробудите силу класса! «пробуждение»`);
      if (toys) { const e = fair(this.now()); lines.push(`${e.token.emoji} +${toys} ${tokens(e, toys)} (обменять: «ярмарка»)`); }
      if (w.pet) {
        const pet = PETS.find((x) => x.id === w.pet);
        if (pet) lines.push(`${pet.emoji} За вами увязался питомец: ${pet.name}! (${pet.about})`);
      }
      if (w.autoBonus) {
        lines.push("", `🤖 Бонус автобоя: до полуночи ${Math.round(BALANCE.autoRewardBoss * 100)}% награды вместо 2/3`);
      }
      if (w.rift) {
        const x = riftOf(w.rift, 1000)!;
        lines.push("", `${x.emoji} Страж перелома побеждён!`, `📖 В летописи новая запись: «${x.title}»`);
      }
      if (w.shards) lines.push(`• +${w.shards} 💠`);
      if (w.relic) lines.push("", w.relic, "      «реликвии» - взять с собой и усилить");
      if (w.firstBoss && isShore(loc)) {
        const next = SHORE[loc - 10];
        lines.push("", `🏁 ${locationById(loc).emoji} ${locationById(loc).name}: земля пройдена!`, "⚖ Летописец ждёт вашего решения.", ...(next ? [`🗺 Дальше: ${next.emoji} ${next.name}`] : []));
      } else if (w.firstBoss) {
        const land = locationById(loc);
        const ch = CHAPTERS.find((c) => c.boss === w.firstBoss);
        const next = LOCATIONS.find((l) => l.id === land.id + 1);
        lines.push("", `🏁 Глава «${land.name}» завершена!`);
        if (ch) lines.push(`📖 Открыта глава летописи: «${ch.title}»`);
        if (next) lines.push(p.level >= next.minLevel ? `🗺 Дальше: ${next.emoji} ${next.name}` : `🗺 Дальше: ${next.emoji} ${next.name} с ${next.minLevel} уровня`);
      } else if (loc !== TRIAL.id && prize === undefined && !(p.data.bk?.[locationById(loc).boss.key])) {
        const land = locationById(loc);
        const n = bossProgress(p, land);
        lines.push(n >= BALANCE.bossAfter ? `👑 ${land.boss.emoji} ${land.boss.name} ${byName(land.boss.name, "готов")} принять вызов. Идите, когда соберётесь с силами.` : `👑 Путь к боссу: ${n} из ${BALANCE.bossAfter}`);
      }
    } else if (r.end === "lose") {
      const own = p.data.battle ? [] : bestGear(p);
      lines.push("Летописец оставляет место для следующей строки.", "",
        own.length ? "💡 В сумке есть вещи сильнее надетых: наденьте их." : p.data.potions.small + p.data.potions.big ? "💡 В бою помогают зелья, а от замаха - «🛡 Защита»." : "💡 Запаситесь зельями и закрывайтесь от замахов.");
    }
    const hunt = prize !== undefined && p.data.hn;
    if (hunt) lines.push(...this.hunt.lines(p, prize, r.end!));
    lines.push(...achLines(ach));
    const s = stats(p);
    lines.push("", `❤ Здоровье: ${fmt(p.data.hp)}/${fmt(s.maxHp)}`, `⚡ Энергия: ${p.data.energy}/${BALANCE.energyMax}`, `🪙 Золото: ${fmt(p.gold)}`);
    const rows: Button[][] = r.rewards?.firstBoss && isShore(loc) ? [[btn.cb("⚖ Решение", this.pl({ a: "nbC", l: loc }, o), "positive")]] : [];
    const weak = p.data.hp < s.maxHp * 0.15;
    if (weak && !this.drinkButton(p, "map", o)) lines.push(`🌙 Полное здоровье через ${mins(minutesToHp(p))}`);
    const meet = !hunt && r.end === "win" && p.data.rd?.cur;
    if (meet) {
      lines.push("", "❗ На дороге вас кто-то ждёт.");
      rows.push([btn.cb("❗ Встреча", this.pl({ a: "rd" }, o), "positive")]);
    }
    const fate = r.rewards?.firstBoss ? fateOpen(p) : null;
    const drinkR = this.drinkButton(p, "map", o);
    const land = loc !== TRIAL.id ? locationById(loc) : null;
    const bossB = land && !hunt && bossReady(p, land) ? btn.cb("👑 Босс", this.pl({ a: "go", l: loc, b: 1 }, o), "negative") : null;
    // рядом с «Ещё бой» только зелье или босс: «Земли» не должны оказаться на месте зелья
    const next = hunt ? (hunt.e ? null : btn.cb("🐾 По следу", this.pl({ a: "hn" }, o), "primary"))
      : r.end !== "lose" && !weak ? btn.cb("⚔ Ещё бой", this.pl({ a: "go", l: loc }, o), "primary") : null;
    const top = [next, drinkR, bossB].filter((x): x is Button => !!x);
    rows.push(top.slice(0, 2), top.slice(2));
    rows.push([
      isShore(loc) ? btn.cb("🏖 Берег", this.pl({ a: "nbr" }, o)) : btn.cb("🗺 Земли", this.pl({ a: "map" }, o)),
      btn.cb("👤 Герой", this.pl({ a: "hero" }, o)), btn.cb("🎒 Сумка", this.pl({ a: "bag" }, o)),
    ]);
    if (r.end === "lose") rows.push([...(bestGear(p).length ? [btn.cb("⚡ Надеть лучшее", this.pl({ a: "eqB" }, o), "positive")] : []), btn.cb("🏪 Лавка", this.pl({ a: "shop" }, o))]);
    const brag = r.end !== "win" ? null : r.rewards?.firstBoss ? bragBtn("b", r.rewards.firstBoss)
      : r.rewards?.item && !r.rewards.itemLost && r.rewards.item.rarity >= BRAG_RARITY ? bragBtn("i", r.rewards.item.id)
      : ach.find((x) => x.title) ? bragBtn("t", ach.find((x) => x.title)!.id) : null;
    if (brag && o === undefined) rows.push([brag]);
    if (r.rewards?.firstBoss) {
      const i = CHAPTERS.findIndex((c) => c.boss === r.rewards!.firstBoss);
      if (i > 0) rows.push([btn.cb("📖 Читать главу", this.pl({ a: "ch", i }, o), "positive"), ...(fate ? [btn.cb("⚖ Решение", this.pl({ a: "fate", c: fate }, o), "positive")] : [])]);
    }
    return { text: lines.join("\n"), turn: r.lines, kb: inline(rows), photo: this.attachment(`loc_${loc}`), snack: r.end === "win" ? "Победа!" : r.end === "fled" ? "Вы сбежали" : "Поражение…" };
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
    const rows: Button[][] = [[btn.cb(`${TRIAL.emoji} К башне`, this.pl({ a: "tri" }, o), "primary"), btn.cb("🗺 Земли", this.pl({ a: "map" }, o))]];
    const drink = this.drinkButton(p, "map", o);
    rows.push([btn.cb("👤 Герой", this.pl({ a: "hero" }, o)), ...(drink ? [drink] : [])]);
    return { text: lines.join("\n"), turn: r.lines, kb: inline(rows), snack: t.died ? "Испытание окончено" : `Пройдено волн: ${t.waves}` };
  }

  // ================= сумка =================

  /** worn - показать и надетое; сразу после «Надеть лучшее» оно уже перечислено выше. */
  private bag(p: Player, page: number, o?: number, worn = true): View {
    const inv = [...p.data.inv].sort((a, b) => itemScore(b) - itemScore(a));
    const pages = Math.max(1, Math.ceil(inv.length / BAG_PAGE));
    page = Math.max(0, Math.min(pages - 1, Number.isFinite(page) ? page : 0));
    const slice = inv.slice(page * BAG_PAGE, page * BAG_PAGE + BAG_PAGE);
    const eq = SLOTS.map((sl) => `${SLOT_INFO[sl].emoji} ${p.data.eq[sl] ? this.itemLine(p.data.eq[sl]!) : "-"}`);
    const text = [
      `🎒 Сумка: ${inv.length}/${invMax(p)}`,
      ...(pages > 1 ? [`📄 Страница ${page + 1} из ${pages}`] : []),
      "",
      ...(worn ? ["Надето:", ...eq, ""] : []),
      ...(slice.length ? slice.map((it, i) => `${i + 1}. ${SLOT_INFO[it.slot].emoji} ${this.itemLine(it)}`) : ["Пусто. Добыча падает с врагов в походах."]),
    ].join("\n");
    const nums = slice.map((it, i) => btn.cb(`${i + 1}`, this.pl({ a: "it", i: it.id }, o)));
    const rows: Button[][] = [nums, pager(page, pages, (pg) => this.pl({ a: "bag", pg }, o))];
    if (inv.length) rows.push([btn.cb("🧹 Продать хлам", this.pl({ a: "junk" }, o))]);
    // в сумке есть вещи сильнее надетых - кнопка надеть всё лучшее разом
    if (!p.data.battle && bestGear(p).length) rows.push([btn.cb("⚡ Надеть лучшее", this.pl({ a: "eqB" }, o), "positive")]);
    if (!inv.length) rows.push([btn.cb("🗺 Земли", this.pl({ a: "map" }, o), "primary")]);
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
    const kind = KINDS[kindOf(it)], mv = f.worn ? 0 : canMoveUp(p, it);
    const own = ownKind(p.cls, it), trick = WEAPON_TRICK[kindOf(it)];
    const raw = itemStats({ ...it, ax: [], up: 0 });
    const base = STAT_KEYS.filter((k) => Math.round(raw[k]));
    const ax = it.ax ?? [];
    const rc = rerollCost(it);
    const m = upMult(it);
    const statLine = (k: StatKey, v: number) => `${STAT_INFO[k].e} ${STAT_INFO[k].name}: ${Math.round(v * m)}${STAT_INFO[k].pct ? "%" : ""}`;
    const text = [
      `${SLOT_INFO[it.slot].emoji} ${this.itemLine(it)}`,
      `🔖 Тип: ${kind.name.toLowerCase()} - ${own ? `снаряжение вашего класса, +${Math.round(GEAR.profBonus * 100)}%` : "не вашего класса"}`,
      ...(it.st && NAMED_SETS[it.st] ? [`🎖 Комплект: ${NAMED_SETS[it.st].e} ${NAMED_SETS[it.st].b.toLowerCase()}`] : []),
      ...(trick ? [`${TRICKS[trick].e} Приём «${TRICKS[trick].n}»: ${TRICKS[trick].about}`] : []),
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
        : [`Надето сейчас: ${worn ? this.itemLine(worn) : "ничего"}`, cmp ? `Если надеть: ${cmp}` : "Разницы почти нет.",
          ...(mv ? ["", `🔥 Перенести заточку: станет +${mv}, надетая вещь исчезнет`, `      цена: ${MOVE_UP.ore} ⛏ и ${MOVE_UP.stone} 🔮`] : [])]),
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
        ...(mv ? [[btn.cb(`🔥 Заточка +${mv}`, this.pl({ a: "mvU", i: it.id }, o), "primary")]] : []),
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
    return { text: lines.join("\n"), kb: inline([row.slice(0, 3), row.slice(3), [btn.cb("◀ Кузница", this.pl({ a: "forge" }, o)), btn.cb("🎒 Сумка", this.pl({ a: "bag" }, o))]].filter((r) => r.length)) };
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
      back = { a: "en" };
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
    } else if (a === "enS") {
      if (p.data.sgu) return null;
      surge(structuredClone(p), this.now()); // сегодня уже был или не хватает - скажет сразу
      cost = EN.surge;
      what = "🌊 Прилив сил: час ручных боёв в землях без энергии. Время пойдёт сразу.";
      back = { a: "en" };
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
    humanOnly(to);
    const me = await this.store.getPlayer(u);
    if (!me) throw new GameError("Сначала нужен герой: напишите мне «начать», это минута.");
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
  /** Раненому не до боя: зелье, а если зелий нет - лавка и время до полного здоровья. */
  private tooWeak(p: Player, max: number, o?: number): View {
    const drink = this.drinkButton(p, "map", o), shop = !drink && secOpen(p, "shop");
    return {
      text: ["🩹 Сначала залечите раны.", "", `❤ ${bar(p.data.hp, max)} ${fmt(p.data.hp)}/${fmt(max)}`, "",
        drink ? "Выпейте зелье, и можно снова в дорогу." : shop ? "Зелья закончились, новые есть в лавке." : "Зелий нет, но раны заживают сами.",
        `🌙 Полное здоровье через ${mins(minutesToHp(p))}`].join("\n"),
      kb: inline(drink ? [[drink]] : shop ? [[btn.cb("🏪 Лавка", this.pl({ a: "shop" }, o), "positive")]] : []),
    };
  }

  private drinkButton(p: Player, back: string, o?: number): Button | null {
    const pots = p.data.potions.small + p.data.potions.big;
    if (p.data.battle || !pots || p.data.hp >= stats(p).maxHp) return null;
    return btn.cb(`🧪 Выпить${pots < 1000 ? ` ${pots}` : ""}`, this.pl({ a: "drink", r: back }, o), "positive");
  }

  private async doDrink(u: number, kind: "small" | "big" | undefined, back: string, o?: number): Promise<View> {
    const { p, r } = await this.mutate(u, (p) => drinkPotion(p, kind));
    const snack = `${r.kind === "big" ? "⚗ Большое зелье" : "🧪 Зелье"}: +${fmt(r.heal)} ❤ (${fmt(r.hp)}/${fmt(r.max)})`;
    const view = back === "map" ? await this.mapView(p, o) : back === "hunt" ? this.hunt.view(p, o) : back === "gear" ? gradual(p, await this.menuCat(p, "gear", u, o)) : await this.hero(p, o);
    return { ...view, text: `${snack}\nОсталось зелий:\n🧪 малых: ${p.data.potions.small}\n⚗ больших: ${p.data.potions.big}\n\n${view.text}`, snack };
  }

  private async doAutoEquip(u: number, o?: number): Promise<View> {
    const { p, r } = await this.mutate(u, (p) => autoEquip(p));
    const bag = this.bag(p, 0, o);
    if (!r.changed.length) {
      const wait = p.data.inv.filter((x) => itemRequiredLevel(x) > p.level).sort((a, b) => itemRequiredLevel(a) - itemRequiredLevel(b))[0];
      if (Object.keys(p.data.eq).length) return { ...bag, snack: "Лучшее уже надето 👍" };
      return { text: wait ? `🎒 ${wait.name}: надеть можно с ${itemRequiredLevel(wait)} уровня.\n\nЕщё немного боёв, и вещь ваша!` : "🎒 Надевать пока нечего: вещи падают с врагов.", kb: inline([[btn.cb("🗺 Земли", this.pl({ a: "map" }, o), "primary")]]), snack: "Пока нечего надеть" };
    }
    const lines = [
      `⚡ Надето лучшее: сила ${fmt(r.before)} → ${fmt(r.after)} (+${fmt(r.after - r.before)})`,
      ...r.changed.map((c) => `${SLOT_INFO[c.slot].emoji} ${this.itemLine(c.item)}`),
      "",
    ];
    return { ...bag, text: [...lines, this.bag(p, 0, o, false).text].join("\n"), snack: `Сила +${fmt(r.after - r.before)}` };
  }

  /** Старая вещь исчезает навсегда, поэтому сначала вопрос. */
  private askMoveUp(p: Player, id: number, o?: number): View {
    const it = p.data.inv.find((x) => x.id === id), up = it ? canMoveUp(p, it) : 0;
    if (!it || !up) throw new GameError("Переносить нечего.");
    return {
      text: ["🔥 Перенести заточку?", "", `Надето: ${this.itemLine(p.data.eq[it.slot]!)}`, "      эта вещь исчезнет навсегда", "", `Новая: ${this.itemLine(it)}`, `      станет +${up} и сразу наденется`, "", `Цена: ${MOVE_UP.ore} ⛏ и ${MOVE_UP.stone} 🔮`].join("\n"),
      kb: inline([[btn.cb("🔥 Перенести", this.pl({ a: "mvU", i: id, ok: 1 }, o), "positive"), btn.cb("◀ Назад", this.pl({ a: "it", i: id }, o))]]),
    };
  }

  private async doMoveUp(u: number, id: number, o?: number): Promise<View> {
    const { p, r } = await this.mutate(u, (p) => moveUp(p, id));
    const v = this.itemView(p, r.item.id, o);
    return { ...v, text: `🔥 Сила старой вещи перешла в новую: +${r.item.up}\n${r.old.name} рассыпается пеплом.\n\n${v.text}`, snack: `Теперь +${r.item.up}` };
  }

  /** Редкое и заточенное продаём только после вопроса: назад вещь не вернуть. */
  private async sell(me: Player, id: number, ok: boolean, o?: number): Promise<View> {
    const it = me.data.inv.find((x) => x.id === id);
    if (it && !ok && (it.rarity >= 2 || it.up > 0)) {
      return {
        text: ["💰 Продать насовсем?", "", this.itemLine(it), "      вернуть вещь будет нельзя", "", `Дадут: ${fmt(sellPrice(it))} 🪙`].join("\n"),
        kb: inline([[btn.cb("💰 Продать", this.pl({ a: "sell", i: id, ok: 1 }, o), "negative"), btn.cb("◀ Назад", this.pl({ a: "it", i: id }, o))]]),
      };
    }
    const { p, r } = await this.mutate(me.id, (p) => sellItem(p, id));
    return { ...this.bag(p, 0, o), snack: `Продано за ${r.price} 🪙` };
  }

  private async doJunk(u: number, o?: number): Promise<View> {
    const { p, r } = await this.mutate(u, (p) => sellJunk(p));
    return { ...this.bag(p, 0, o), snack: r.count ? `Продано ${r.count} шт. за ${r.gold} 🪙` : "Хлама нет: всё лучше надетого или редкое." };
  }

  // ================= лавка, кузница, алхимик =================

  private shop(p: Player, o?: number): View {
    const ps = potionPrice(p.level, "small", p.data.wv), pb = potionPrice(p.level, "big", p.data.wv);
    const cons = (Object.keys(CONSUMABLES) as ConsKind[]).map((k) => {
      const c = CONSUMABLES[k];
      return `${c.e} ${c.name} (удар ×${String(c.mult).replace(".", ",")}, ${c.magic ? "магией" : "физический"}) - ${fmt(c.price(p.level))} 🪙, с собой ${p.data.cons?.[k] ?? 0}/${c.max}`;
    });
    const text = [
      "🧪 Зелья и припасы",
      "",
      `🧪 Зелье лечения (+${BALANCE.potionSmall.heal * 100}% ❤) - ${fmt(ps)} 🪙`,
      `⚗ Большое зелье (+${BALANCE.potionBig.heal * 100}% ❤) - ${fmt(pb)} 🪙`,
      ...cons,
      "",
      `🪙 Золото: ${fmt(p.gold)}`,
      `🧪 Зелья: ${p.data.potions.small} малых, ${p.data.potions.big} больших`,
    ].join("\n");
    return {
      text,
      kb: inline([
        [btn.cb(`🧪 ×1 · ${ps}`, this.pl({ a: "bp", k: "s", q: 1 }, o)), btn.cb(`🧪 ×5 · ${ps * 5}`, this.pl({ a: "bp", k: "s", q: 5 }, o)), btn.cb(`⚗ · ${pb}`, this.pl({ a: "bp", k: "b", q: 1 }, o))],
        (Object.keys(CONSUMABLES) as ConsKind[]).map((k) => btn.cb(`${CONSUMABLES[k].e} ${CONSUMABLES[k].name.split(" ")[1] ?? ""} · ${fmt(CONSUMABLES[k].price(p.level))}`.replace(/  +/g, " "), this.pl({ a: "bc", k }, o))),
        [btn.cb("◀ Лавка", this.pl({ a: "shop" }, o)), btn.cb("⚗ Алхимик", this.pl({ a: "alch" }, o))],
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
    return { text, kb: inline([b.slice(0, 3), b.slice(3), [btn.cb("◀ Лавка", this.pl({ a: "shop" }, o))]]) };
  }

  /** Товар дня: вещи на сегодня (у каждого героя свои). */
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
        ...(x.item.st ? [`   🎖 ${NAMED_SETS[x.item.st].b} комплект`] : []),
        `   ${own ? "✅ для вашего класса" : "не вашего класса"} · ${bought.includes(i) ? "куплено" : `${fmt(x.price)} 🪙`}`,
      );
      if (!bought.includes(i)) row.push(btn.cb(`${SLOT_INFO[x.item.slot].emoji} Купить за ${fmt(x.price)} 🪙`, this.pl({ a: "bs", i }, o), "positive"));
    });
    lines.push("", `🪙 Золото: ${fmt(p.gold)}`);
    return { text: lines.join("\n"), kb: inline([...row.map((x) => [x]), [btn.cb("◀ Лавка", this.pl({ a: "shop" }, o)), btn.cb("🎒 Сумка", this.pl({ a: "bag" }, o))]].filter((r) => r.length)) };
  }

  private async doBuyStock(u: number, i: number, o?: number): Promise<View> {
    const day = mskDay(this.now());
    const { p, r } = await this.mutate(u, (p) => buyStock(p, day, i));
    return { ...this.itemView(p, r.id, o), snack: "Покупка в сумке!" };
  }

  private async doBuyCons(u: number, k: ConsKind, o?: number): Promise<View> {
    if (!Object.hasOwn(CONSUMABLES, k)) throw new GameError("Нет такого товара.");
    const { p, r } = await this.mutate(u, (p) => buyCons(p, k));
    return { ...this.shop(p, o), snack: `${CONSUMABLES[k].e} Куплено за ${r} 🪙` };
  }

  private async doBuyPotion(u: number, kind: "small" | "big", qty: number, o?: number): Promise<View> {
    const { p, r } = await this.mutate(u, (p) => buyPotion(p, kind, qty));
    return { ...this.shop(p, o), snack: `Куплено за ${r} 🪙` };
  }

  private async doBuyGear(u: number, slot: Slot, o?: number): Promise<View> {
    if (!Object.hasOwn(SLOT_INFO, slot)) throw new GameError("Нет такого товара.");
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
      if (it.up >= BALANCE.forgeSoft && !canMaster(p)) {
        lines.push(`${SLOT_INFO[sl].emoji} ${this.itemLine(it)}`, `   🔒 +${it.up + 1} с ${BALANCE.forgeMaster.level} уровня героя`);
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
      `Выше +${BALANCE.forgeSoft}, с ${BALANCE.forgeMaster.level} уровня героя: дорого и удаётся редко, зато неудача ничего не портит. +4% за уровень.`,
    );
    return {
      text: lines.join("\n"),
      kb: inline([
        ups.slice(0, 3), ups.slice(3),
        [btn.cb("🔨 Выковать", this.pl({ a: "cgV" }, o), "positive"), btn.cb("🔮 Перековка", this.pl({ a: "rrV" }, o), "primary")],
        [...(ups.length ? [btn.cb("🔥 Точить до…", this.pl({ a: "fgV" }, o), "positive")] : []), btn.cb("⛏ Промысел", this.pl({ a: "gather" }, o))],
      ].filter((r) => r.length)),
    };
  }

  /** Ковка новой вещи из руды. */
  private craftView(p: Player, o?: number, slot?: Slot, set?: string): View {
    if (slot && Object.hasOwn(SLOT_INFO, slot)) return this.craftKind(p, slot, o, set && Object.hasOwn(NAMED_SETS, set) ? set : undefined);
    const gc = gearCraftCost(p);
    const poor = p.data.mats.ore < gc.ore;
    const text = [
      "🔨 Ковка у Брана",
      `Новая вещь вашего класса, ${p.level} ур., не ниже 🟢 необычной.`,
      `Цена: ⛏ ${gc.ore}   🪙 ${fmt(gc.gold)}`,
      "",
      `⛏ Руда: ${p.data.mats.ore}   🪙 Золото: ${fmt(p.gold)}`,
      ...(poor ? ["", `Не хватает руды: ещё ${gc.ore - p.data.mats.ore}. Её приносит промысел, пока вас нет.`] : []),
    ].join("\n");
    // без руды выбирать нечего: каждая кнопка ответила бы отказом
    if (poor) return { text, kb: inline([[btn.cb("⛏ Промысел", this.pl({ a: "gather" }, o), "positive")], [btn.cb("◀ Кузница", this.pl({ a: "forge" }, o))]]) };
    const b = SLOTS.map((sl) => btn.cb(`${SLOT_INFO[sl].emoji} ${SLOT_INFO[sl].name.split(" ")[0]}`, this.pl({ a: "cgV", s: sl }, o)));
    return { text, kb: inline([b.slice(0, 3), b.slice(3), [btn.cb("◀ Кузница", this.pl({ a: "forge" }, o)), btn.cb("⛏ Промысел", this.pl({ a: "gather" }, o))]]) };
  }

  /** Вид вещи на выбор: чем отличаются и какой приём у оружия. */
  private craftKind(p: Player, slot: Slot, o?: number, set?: string): View {
    const c = craftCost(p, set), S = set ? NAMED_SETS[set] : undefined, list = kindsFor(slot, p.cls);
    const b = list.map((k) => btn.cb(KINDS[k].name, this.pl({ a: "cg", s: slot, k, ...(set ? { st: set } : {}) }, o), "primary"));
    const rows: Button[][] = [];
    for (let i = 0; i < b.length; i += 2) rows.push(b.slice(i, i + 2));
    return {
      text: [
        S ? `🔨 Ковка: ${S.e} ${S.b.toLowerCase()} комплект` : "🔨 Что ковать?", "",
        ...list.flatMap((k) => {
          const t = WEAPON_TRICK[k];
          return [`${SLOT_INFO[slot].emoji} ${KINDS[k].name}`, `      ${STAT_KEYS.filter((s) => (KINDS[k].k[s] ?? 0) > 0).map((s) => STAT_INFO[s].name.toLowerCase()).join(", ")}`, ...(t ? [`      ${TRICKS[t].e} ${TRICKS[t].about}`] : [])];
        }),
        "", `Цена: ⛏ ${fmt(c.ore)}   🪙 ${fmt(c.gold)}${c.stone ? `   🔮 ${c.stone}` : ""}`,
        `У вас: ⛏ ${fmt(p.data.mats.ore)}   🪙 ${fmt(p.gold)}${c.stone ? `   🔮 ${p.data.mats.stone ?? 0}` : ""}`,
      ].join("\n"),
      kb: inline([...rows, [btn.cb("◀ Назад", this.pl(set ? { a: "setV", s: set } : { a: "cgV" }, o))]]),
    };
  }

  private async doCraftGear(u: number, slot: Slot, o?: number, kind?: Kind, set?: string): Promise<View> {
    if (!Object.hasOwn(SLOT_INFO, slot)) throw new GameError("Нет такого слота.");
    const { p, r, ach } = await this.mutate(u, (p) => craftGear(p, slot, this.rng, kind, set));
    const v = this.craftView(p, o);
    return { ...v, kb: inline([[btn.cb("👀 Посмотреть", this.pl({ a: "it", i: r.id }, o), "positive")], ...v.kb!.buttons as Button[][]]), text: [`🔨 Бран выковал: ${this.itemLine(r)}`, "Вещь в сумке.", ...achLines(ach), "", v.text].join("\n"), snack: `Готово: ${r.name}` };
  }

  /** Заточка до нужного уровня: какая вещь, до скольких и сколько золота можно потратить. */
  private forgeRunView(p: Player, slot?: Slot, o?: number, pre: string[] = []): View {
    const cap = canMaster(p) ? BALANCE.forgeMax : BALANCE.forgeSoft;
    const back = [btn.cb("◀ Кузница", this.pl({ a: "forge" }, o))];
    if (!slot) {
      const list = SLOTS.filter((s) => p.data.eq[s] && p.data.eq[s]!.up < cap);
      const b = list.map((s) => btn.cb(`${SLOT_INFO[s].emoji} +${p.data.eq[s]!.up}`, this.pl({ a: "fgV", s }, o), "primary"));
      return {
        text: ["🔥 Точить до нужного уровня", "", ...(list.length ? ["Какую вещь кладём на наковальню?", "", ...list.map((s) => `${SLOT_INFO[s].emoji} ${this.itemLine(p.data.eq[s]!)}`)] : ["Точить пока нечего."])].join("\n"),
        kb: inline([b.slice(0, 3), b.slice(3), back].filter((r) => r.length)),
      };
    }
    const it = p.data.eq[slot];
    if (!Object.hasOwn(SLOT_INFO, slot) || !it) throw new GameError("В этом слоте ничего не надето.");
    const goals = FORGE_RUN.targets.filter((t) => t > it.up && t <= cap).slice(0, 4).map((t) => {
      const avg = forgeExpect(it, t);
      return { t, avg, max: Math.min(p.gold, Math.round(avg * 1.5)) };
    });
    const can = goals.filter((g) => g.max >= forgeCost(it).gold);
    return {
      text: [
        ...pre, ...(pre.length ? ["", "━━━━━━━━━━━━"] : []), "🔥 Точить до нужного уровня", "", this.itemLine(it), `🪙 Золото: ${fmt(p.gold)}`, "",
        ...goals.map((g) => `+${g.t}: обычно уходит ${fmt(g.avg)} 🪙\n      потрачу не больше ${fmt(g.max)} 🪙`), "",
        !goals.length ? "Дальше точить некуда." : can.length ? "Бран бьёт, пока не выйдет или пока не кончится отведённое золото. Откаты возможны, как и при обычной заточке." : "Золота не хватает даже на один удар.",
      ].join("\n"),
      kb: inline([can.map((g) => btn.cb(`🔥 До +${g.t}`, this.pl({ a: "fgT", s: slot, t: g.t, m: g.max, f: it.up }, o), "positive")), [btn.cb("🎽 Другая вещь", this.pl({ a: "fgV" }, o)), ...back]].filter((r) => r.length)),
    };
  }

  private async doForgeTo(u: number, slot: Slot, to: number, max: number, from: number, o?: number): Promise<View> {
    if (!Object.hasOwn(SLOT_INFO, slot)) throw new GameError("Нет такого слота.");
    const { p, r, ach } = await this.mutate(u, (p) => {
      // второе нажатие той же кнопки не должно потратить золото ещё раз
      if (p.data.eq[slot]?.up !== from) throw new GameError("Заточка уже другая. Откройте выбор заново.");
      if (to > BALANCE.forgeSoft && !canMaster(p)) throw new GameError(`Заточка выше +${BALANCE.forgeSoft} открывается с ${BALANCE.forgeMaster.level} уровня героя.`);
      return forgeTo(p, slot, to, max, this.rng);
    });
    return {
      ...this.forgeRunView(p, slot, o, [
        r.done ? `🔥 Готово! ${r.item.name} +${r.item.up}` : `🧱 Не вышло: сейчас +${r.item.up}, а было +${r.from}`,
        `🔨 Ударов: ${r.hits}`, `🪙 Потрачено: ${fmt(r.spent)}`, ...(!r.done && r.top > r.item.up ? [`🎲 Лучшее, что выходило: +${r.top}`] : []), ...achLines(ach),
      ]),
      snack: r.done ? `Готово: +${r.item.up}` : `Пока +${r.item.up}`,
    };
  }

  private async doForge(u: number, slot: Slot, o?: number): Promise<View> {
    if (!Object.hasOwn(SLOT_INFO, slot)) throw new GameError("Нет такого слота.");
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
        `🧪 Зелье: ${s.herbs} 🌿 + ${fmt(brewPrice(p.level, "small"))} 🪙`,
        `⚗ Большое зелье: ${b.herbs} 🌿 + ${fmt(brewPrice(p.level, "big"))} 🪙`,
        "",
        `🌿 Травы: ${p.data.mats.herb}`,
        `🧪 Зелья: ${p.data.potions.small} малых, ${p.data.potions.big} больших`,
      ].join("\n"),
      kb: inline([
        [btn.cb("🧪 Сварить", this.pl({ a: "cr", k: "s" }, o), "primary"), btn.cb("⚗ Сварить большое", this.pl({ a: "cr", k: "b" }, o), "primary")],
        [btn.cb("◀ Лавка", this.pl({ a: "shop" }, o)), btn.cb("🌿 За травами", this.pl({ a: "gather" }, o))],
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
        "Кирка или корзина? Герой соберёт припасы, пока вы заняты.",
        "",
        `⛏ Рудник - руда для кузницы (~${Math.round(GATHER.ore.perHour * (1 + p.level * 0.04))} в час)`,
        `🌿 Травничество - травы для зелий (~${Math.round(GATHER.herb.perHour * (1 + p.level * 0.04))} в час)`,
        "",
        `⛏ Руда: ${p.data.mats.ore}`,
        `🌿 Травы: ${p.data.mats.herb}`,
        ...(horseGather(p.data) ? ["", `🐎 Верхом быстрее: время короче на ${Math.round(horseGather(p.data) * 100)}%, добыча та же`] : []),
      ].join("\n"),
      kb: inline([
        GATHER_HOURS.map((h, i) => btn.cb(`⛏ ${String(h).replace(".", ",")} ч`, this.pl({ a: "gs", k: "ore", h: i }, o))),
        GATHER_HOURS.map((h, i) => btn.cb(`🌿 ${String(h).replace(".", ",")} ч`, this.pl({ a: "gs", k: "herb", h: i }, o))),
      ]),
    };
  }

  private async doGather(u: number, kind: GatherKind, h: number, o?: number): Promise<View> {
    if (!Object.hasOwn(GATHER, kind)) throw new GameError("Нет такого промысла.");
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
      const toys = addToys(p, fair(this.now()).dailyDrop, this.now());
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
        ...(r.toys ? [`• ${fair(this.now()).token.emoji} +${r.toys} ${tokens(fair(this.now()), r.toys)} (для ярмарки)`] : []),
        "",
        r.streak < 7 ? "Заходите завтра - награда растёт. На 7-й день - кристаллы!" : "Неделя пройдена! Серия начинается заново.",
        "",
        `🪙 Золото: ${fmt(p.gold)}`,
        `💎 Кристаллы: ${fmt(p.gems)}`,
      ].join("\n"),
      kb: inline([[btn.cb("🗺 Земли", this.pl({ a: "map" }, o), "primary"), btn.cb("👤 Герой", this.pl({ a: "hero" }, o))]]),
      snack: `+${r.gold} 🪙`,
    };
  }

  /** Экран энергии: дела дня, костёр и фонарь на сайте, покупки. */
  private async energy(p: Player, pre: string[] = []): Promise<View> {
    const v = energyView(p, this.now(), await this.silaCode(p.num ?? 0), pre);
    return { ...gradual(p, v), at: { a: "en" } };
  }
  private silaCode(num: number): Promise<string> {
    return silaCode(this.seal, num, mskDay(this.now()));
  }
  private async doSurge(u: number): Promise<View> {
    const { p } = await this.mutate(u, (p) => surge(p, this.now()));
    return { ...(await this.energy(p, ["🌊 Прилив сил! Целый час бои в землях не тратят энергию."])), snack: "🌊 Прилив сил на час" };
  }
  /** Бодрость с сайта: костёр или фонарь. */
  async sila(u: number, k: "s" | "b"): Promise<{ n: number; energy: number }> {
    const { p, r } = await this.mutate(u, (p) => deed(p, k, this.now()));
    return { n: r, energy: p.data.energy };
  }

  private async doRefill(u: number, o?: number): Promise<View> {
    const me = await this.look((await this.store.getPlayer(u))!);
    if (me.data.energy < BALANCE.energyMax && passRefillsLeft(me, this.now()) <= 0 && me.gems < BALANCE.energyRefillGems) {
      return { ...(await this.energy(me)), snack: `Нужно ${BALANCE.energyRefillGems} 💎, у вас ${me.gems}` };
    }
    const { p, r: free } = await this.mutate(u, (p) => {
      if (passRefill(p, this.now())) return true;
      refillEnergy(p, this.now());
      return false;
    });
    return { ...(await this.energy(p)), snack: free ? "Энергия восполнена по пропуску ⚡" : "Энергия восполнена ⚡" };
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
      kb: inline([stakes.map((s) => btn.cb(`🎲 ${s}`, this.pl({ a: "dice", s }, o), "primary")), [btn.cb("◀ Игры", this.pl({ a: "gm" }, o))]]),
      photo: this.attachment("tavern"),
    };
  }

  private async doDice(u: number, stake: number, o?: number): Promise<View> {
    const { p, r } = await this.mutate(u, (p) => {
      const day = mskDay(this.now());
      checkStake(p, stake, day);
      const r = dice(p, stake, this.rng);
      countGame(p, r.delta, day);
      return r;
    });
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
      btn.cb("💪 Сильнейшие", this.pl({ a: "top", t: "level" }, o), t === "level" ? "primary" : "secondary"),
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
    let lines: string[], photo: string | undefined;
    if (t === "chats") {
      lines = await this.chat.ratingLines(isChat(peer) ? peer : null);
    } else if (t === "guild") {
      const rows = await this.store.guildTop(10);
      lines = ["🏰 Сильнейшие гильдии", "", ...(rows.length ? rows.map((g, i) => `${medal(i)} ${g.name}\n      ⭐ ур. ${g.level}   👥 ${g.members}   💪 ${fmt(g.power)}`) : ["Гильдий пока нет - станьте первым!"])];
    } else {
      const by = (["gold", "pvp", "arena", "season", "trial"].includes(t) ? t : "level") as TopBy;
      const rows = await this.store.top(by, 10);
      const title = {
        gold: "🪙 Богачи Эльтара", pvp: "🤺 Лучшие дуэлянты", arena: "🏟 Арена: рейтинг",
        season: `🏆 Сезон «${seasonName(seasonId(this.now()))}»`, level: "💪 Сильнейшие герои",
        trial: `${TRIAL.emoji} Башня Испытаний: рекорды`,
      }[by];
      lines = [title, "", ...(rows.length ? rows.map((r, i) => {
        const v = by === "gold" ? `${fmt(r.gold)} 🪙` : by === "pvp" ? `${r.pvp} побед` : by === "arena" ? `⭐ ${r.arena}` : by === "season" ? `${fmt(r.sp ?? 0)} очк.` : by === "trial" ? `${r.trb ?? 0} волн` : `${r.level} ур.`;
        const tt = r.title ? titleText(r.title) : null;
        return `${medal(i)} ${CLASSES[r.cls]?.emoji ?? ""} ${mention(r.id, r.name)} #${r.num ?? "?"}${tt ? ` «${tt}»` : ""} - ${v}`;
      }) : ["Пока пусто."])];
      if (by === "season") {
        lines.push("", ...this.seasonPrize(), "Очки: победы, боссы, задания, арена, мировой босс.");
        // в беседе личный экран с картинкой ушёл бы всем, поэтому рисуем только в личке
        if (peer && !isChat(peer)) photo = await this.seasonPic(peer, rows).catch((e) => (console.error("season pic", e), undefined));
      }
    }
    return { text: lines.join("\n"), kb: inline([tabs, tabs2, tabs3, tabs4]), ...(photo ? { photo } : {}) };
  }

  /** Картинка топа одна на всех: рисуем заново, только когда у первой тройки что-то сменилось. */
  private seasonShot = { k: "", id: "" };
  private async seasonPic(peer: number, rows: { name: string; sp?: number }[]): Promise<string | undefined> {
    const sid = seasonId(this.now()), th = seasonTheme(sid);
    if (!th) return undefined;
    const top = rows.slice(0, 3).map((r) => ({ name: r.name, n: r.sp ?? 0 })), k = JSON.stringify([sid, top]);
    if (this.seasonShot.k === k) return this.seasonShot.id;
    const shared = !this.vk.other?.(peer); // в Телеграме картинка живёт только в памяти этого запуска
    const was = shared ? JSON.parse((await this.store.kvGet("season_pic")) || "null") as { k: string; id: string } | null : null;
    if (was?.k === k) return (this.seasonShot = was).id;
    const g = SEASON_GIFTS[th.gift];
    // адрес 0 - картинка группы, её видят все; загруженная в чью-то личку другим может не показаться
    const id = await this.upload(shared ? 0 : peer, await seasonCard({ month: sid % 12, name: seasonName(sid), title: th.first, gift: `Кристаллы, ${g.n} ${g.name.replace("за каждый", "за")}`, top }));
    this.seasonShot = { k, id };
    if (shared) await this.store.kvSet("season_pic", JSON.stringify(this.seasonShot));
    return id;
  }

  /** За что борются в этом месяце. */
  private seasonPrize(): string[] {
    const th = seasonTheme(seasonId(this.now()));
    if (!th) return ["Сезон - календарный месяц. Десятка лучших получает 💎 и сезонный титул."];
    const g = SEASON_GIFTS[th.gift];
    return [`👑 1 место: титул «${th.first}»`, `🎖 2 и 3 место: титул «${th.next}»`, `🎁 Десятке: 💎, а от ${SEASON_GIFT_MIN} очков ещё ${g.n} ${g.icon} ${g.name}`, "", "Итоги в последний день месяца, в полночь."];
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
          "Вступить: выберите гильдию из списка или напишите «гильдия вступить Название».",
        ].join("\n"),
        kb: inline([[btn.cb("🏰 Вступить", this.pl({ a: "ghL" }, o), "positive")], [btn.cb("🏆 Топ гильдий", this.pl({ a: "top", t: "guild" }, o), "primary")]]),
      };
    }
    const g = await this.store.guildInfo(p.guild_id);
    if (!g) return { text: "Гильдия не найдена." };
    const cap = BALANCE.guildBaseCap + BALANCE.guildCapPerLevel * (g.level - 1);
    const isLeader = g.leader === p.id, m = MODES[g.mode ?? "open"], asks = isLeader ? (await this.store.guildAsks(g.id, 1, this.now())).n : 0;
    const upCost = g.level * BALANCE.guildUpgradePerLevel;
    const lines = [
      `🏰 ${g.name}`,
      `🔢 Номер: ${g.id}`,
      `⭐ Уровень: ${g.level}`,
      `👥 Участников: ${g.members_count}/${cap}`,
      `${m.e} Приём: ${m.n}, ${m.t}`,
      `💪 Сила: ${fmt(g.power)}`,
      `💰 Казна: ${fmt(g.treasury)} 🪙`,
      `📈 Бонус: +${Math.round(guildBonus(g.level) * 100)}% золота и опыта`,
      g.level < BALANCE.guildMaxLevel ? `Улучшение до ${g.level + 1} ур.: ${fmt(upCost)} 🪙 из казны` : "Максимальный уровень!",
      "",
      "Состав:",
      ...g.members.map((m, i) => `${i + 1}. ${CLASSES[m.cls]?.emoji ?? ""} ${mention(m.id, m.name)} - ${m.level} ур.${m.id === g.leader ? " 👑" : ""}`),
    ];
    if (isLeader) lines.push("", "Лидеру:", "«гильдия пригласить 12» - позвать игрока с ID 12", "«гильдия выгнать 12» - исключить");
    const rows: Button[][] = [[btn.cb("💰 +100", this.pl({ a: "gd", s: 100 }, o)), btn.cb("💰 +1000", this.pl({ a: "gd", s: 1000 }, o))]];
    if (isLeader && g.level < BALANCE.guildMaxLevel) rows.push([btn.cb(`⬆ Улучшить · ${fmt(upCost)}`, this.pl({ a: "gu" }, o), "positive")]);
    if (isLeader && o === undefined) rows.push([btn.cb(asks ? `📨 Заявки: ${asks}` : "📨 Приём в гильдию", { a: "ghA" }, asks ? "positive" : "secondary")]);
    rows.push([btn.cb("🐉 Страж", this.pl({ a: "gb" }, o), "primary"), btn.cb("⚔ Война", this.pl({ a: "gw" }, o))]);
    rows.push([btn.cb("🏆 Топ", this.pl({ a: "top", t: "guild" }, o)), btn.cb("🚪 Покинуть", this.pl({ a: "gl" }, o), "negative")]);
    return { text: lines.join("\n"), kb: inline(rows) };
  }

  /** Игрок из команды гильдии: @ник, ссылка или игровой ID. */
  private async guildTarget(arg: string): Promise<number | null> {
    const num = arg.trim().match(/^#?(\d{1,9})$/);
    return parseMention(arg) || (num ? await this.store.playerByNum(Number(num[1])) : null);
  }

  private async guildText(u: number, peer: number, sub: string, arg: string): Promise<View> {
    const o = isChat(peer) ? u : undefined;
    const p = await this.store.getPlayer(u);
    if (!p) return this.welcome(u, o);
    if (sub === "создать") {
      if (!GUILD_RE.test(arg)) throw new GameError("Название гильдии: 3-24 символа, буквы, цифры, пробел, дефис.");
      const g = await this.store.guildCreate(u, arg, BALANCE.guildCost, BALANCE.guildMinLevel);
      return { text: `🏰 Гильдия «${g.name}» основана! Вы - её лидер 👑.\n\nПозвать друга: «гильдия пригласить 12», 12 - его ID.\nКто может вступать: «гильдия заявки».` };
    }
    const inChat = isChat(peer);
    // в беседе отвечаем текстом: кнопки заявок только для личных сообщений
    const plain = (v: View): View => inChat ? { text: v.text } : v;
    if (sub === "беседа") {
      if (!inChat) throw new GameError("Эту команду пишут в беседе гильдии: «/гильдия беседа».");
      const g = await this.store.guildBind(u, peer);
      return { text: `🏰 Беседа стала домом гильдии «${g.name}»!\nСюда будут приходить новости гильдии, а новички смогут вступить командой «/гильдия вступить».` };
    }
    if (sub === "вступить") {
      let name = arg;
      if (!name && inChat) name = (await this.store.guildByPeer(peer))?.name ?? "";
      name = name.replace(/^[«"]|[»"]$/g, "").trim();
      if (!name) {
        if (inChat) throw new GameError("Напишите название или номер: «гильдия вступить Название».");
        return this.hall.list(p);
      }
      const num = name.match(/^(?:№|#)?\s*(\d{1,9})$/);
      return plain(await this.hall.join(u, { name, ...(num ? { id: Number(num[1]) } : {}) }, inChat ? peer : 0));
    }
    if (sub === "пригласить" || sub === "позвать") {
      const t = await this.guildTarget(arg);
      if (!t) throw new GameError("Кого зовём? «гильдия пригласить 12», 12 - ID игрока.");
      return plain(await this.hall.invite(u, t));
    }
    if (["заявки", "заявка", "прием", "список", "открыть", "открытая", "закрыть", "закрытая"].includes(sub)) {
      if (inChat) throw new GameError("Это лучше решать в сообщениях сообщества.");
      if (sub === "список") return this.hall.list(p);
      return sub.startsWith("откр") ? this.hall.mode(u, "open") : sub.startsWith("закр") ? this.hall.mode(u, "ask") : this.hall.asks(p);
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
      const target = await this.guildTarget(arg);
      if (!target) throw new GameError("Укажите игрока: «гильдия выгнать 12», 12 - его ID.");
      await this.store.guildKick(u, target);
      return { text: "Игрок исключён из гильдии." };
    }
    if (sub === "покинуть") return this.guildLeave(u, o);
    return this.guildView(p, o);
  }

  private async guildDonate(u: number, amount: number, o?: number): Promise<View> {
    if (amount !== 100 && amount !== 1000) throw new GameError("Такая сумма не подойдёт. Нужно целое число больше нуля.");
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
    if (!isChat(m.peer_id)) {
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
    if (!me || !foe) throw new GameError("В этой дуэли бьются герои игры. Без героя: ответьте человеку просто «дуэль».");
    if (stake < 0 || (stake > BALANCE.duelMaxStake && !free(me))) throw new GameError(`Ставка - до ${fmt(BALANCE.duelMaxStake)} 🪙.`);
    if (me.gold < stake) throw new GameError("У вас нет столько золота для ставки.");
    await this.duelLimit([me, foe], stake);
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

  /** Проигранная ставка идёт в тот же дневной лимит, что и переводы золота: иначе дуэль обходит его. */
  private async duelLimit(ps: Player[], stake: number): Promise<void> {
    if (stake <= 0 || ps.some(free)) return;
    for (const p of ps) {
      const left = Math.max(0, goldLimit(p, this.now()) - await this.store.goldSentToday(p.id));
      if (stake > left) throw new GameError(left ? `${p.name} может поставить сегодня не больше ${fmt(left)} 🪙.` : `${p.name}: лимит ставок на сегодня исчерпан.`);
    }
  }

  private async duelAnswer(u: number, id: number, accept: boolean): Promise<View> {
    const d = await this.store.duelAnswer(id, u, accept);
    const [a, b] = await Promise.all([this.store.getPlayer(d.challenger), this.store.getPlayer(d.target)]);
    if (!a || !b) throw new GameError("Кто-то из бойцов пропал.");
    // в личке ВК-страницы не раскрываем: только герой и ID
    const dm = !isChat(d.peer_id);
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
    await this.duelLimit([a, b], d.stake);
    const sim = duelSim(a, b, this.rng);
    const win = sim.winner === 0 ? a : b;
    const lose = sim.winner === 0 ? b : a;
    let paid = d.stake === 0;
    const fee = Math.ceil(d.stake * BALANCE.duelFee);
    if (d.stake > 0) paid = await this.store.duelPay(lose.id, win.id, d.stake, fee);
    await this.mutate(win.id, (p) => { p.pvp++; });
    await this.mutate(lose.id, (p) => { p.data.pvpL++; });
    // странник запоминает бой и говорит, что думает
    const [human, bot] = isNpc(b.id) ? [a, b] : [b, a];
    if (isNpc(bot.id)) await this.mutate(human.id, (p) => metFight(p, bot.id, win.id === human.id, this.now()));
    const log = sim.log.length > 8 ? [...sim.log.slice(0, 3), "…", ...sim.log.slice(-4)] : sim.log;
    const text = [
      `⚔ Дуэль: ${nm(a)} против ${nm(b)}`,
      "━━━━━━━━━━━━",
      ...log,
      "━━━━━━━━━━━━",
      `🏆 Победа за ${nm(win)}!${d.stake ? paid ? ` Забирает ${fmt(d.stake - fee)} 🪙 (${fmt(fee)} ушло судьям)` : " (ставку проигравший уже потратил)" : ""}`,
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
        "Бой один на один, проходит сразу, энергию не тратит. Ставку проигравший отдаёт победителю, 5% берут судьи.",
        "Ставки ограничены тем же дневным лимитом, что и переводы золота.",
        `Вызов ждёт ответа ${DUEL_DM.ttlMin} минут, в день можно бросить ${DUEL_DM.perDay} вызовов.`,
        "",
        friends.length ? "Кого из друзей вызываем?" : "Друзей пока нет.",
        "Любого игрока: «дуэль 12» или «дуэль 12 100», где 12 - ID из профиля, 100 - ставка.",
      ].join("\n"),
      kb: inline([...rows, [btn.cb("◀ Все бои", { a: "cat", c: "pvp" })]]),
    };
  }

  /** Выбор ставки перед вызовом. */
  private async duelPick(me: Player, target: number): Promise<View> {
    if (target === me.id) throw new GameError("Сразиться с собой - это к философам.");
    const foe = await this.store.getPlayer(target);
    if (!foe) throw new GameError("У этого игрока ещё нет героя.");
    const stakes = isNpc(target) ? [0] : DUEL_DM.stakes.filter((x) => x <= me.gold && x <= foe.gold);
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
    if (stake && isNpc(target)) throw new GameError(`${foe.name} сражается только за честь: вызовите без ставки.`);
    if (foe.data.blk?.includes(u)) throw new GameError("Этот игрок не принимает от вас вызовы.");
    if (foe.gold < stake) throw new GameError(`У соперника нет ${fmt(stake)} 🪙 для такой ставки.`);
    if (meNow) await this.duelLimit([meNow, foe], stake);
    const day = mskDay(this.now());
    const { p: me } = await this.mutate(u, (p) => {
      if (p.gold < stake) throw new GameError("У вас нет столько золота для ставки.");
      const dl = p.data.dl && p.data.dl.d === day ? p.data.dl : { d: day, n: 0 };
      if (dl.n >= DUEL_DM.perDay && !free(p)) throw new GameError(`На сегодня вызовов хватит: ${DUEL_DM.perDay} в день.`);
      p.data.dl = { d: day, n: dl.n + 1 };
    });
    const d = await this.store.duelCreate(target, u, target, stake);
    if (isNpc(target)) { // бот выходит на бой сразу, итог вызвавшему придёт сообщением
      await this.duelAnswer(target, d.id, true);
      const won = (await this.store.getPlayer(u))?.data.met?.[target]?.last === "w";
      return { text: `🤺 ${who(foe)} принимает ваш вызов.\n\n${won ? "🏆 Победа ваша!" : "💀 Победа за соперником."}\n«${afterFight(target, won, this.rng)}»` };
    }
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
      throw new GameError("Вызов не дошёл: игрок закрыл мне личные сообщения.");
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
      text = [
        "💬 Летописец в беседе", "", "Добавьте меня к друзьям и назначьте администратором.", "",
        "🎮 Игры: набег, охота, клад, забег", "🎲 Досуг: компания, викторина, сцена", "💞 Вместе: РП, подарки, браки", "⭐ Люди: репутация, анкеты, топы", "🛡 Порядок: муты, варны, защита от ссылок и флуда", "",
        "Там пишите просто командой: «стата».", "Все команды: по разделам или в книге.",
      ].join("\n");
    } else if (t === "adm") {
      text = [
        "🛠 Команды админа (в личке с ботом)",
        "",
        "📊 Сведения",
        "• adm - статистика игры",
        "• adm-сводка - сводка за сутки (сама приходит каждое утро после 9:00)",
        "• adm-слова - каких команд людям не хватило, список сам приходит по понедельникам",
        "• adm-слово репы = топ реп - второе имя для команды",
        "• adm-сага - докуда дочитали сагу и где бросают",
        "• adm-ссылка indi - ссылка для рекламы с меткой поста",
        "• adm-источники - сколько людей пришло с каждой метки",
        "• adm-find имя - найти героя",
        "• adm-errors - ошибки бота за сутки, adm-errors все - за всё время",
        "• adm-комменты выкл - не отвечать в комментариях группы",
        "• adm-виджет - виджет в шапке группы",
        "• adm-снять 12 - убрать действие, картинку или беседу с витрины",
        "• adm-letters - жалобы на письма в бутылках",
        "• вопросы игроков - кто ждёт ответа",
        "• adm-помощник 12 - назначить или снять помощника",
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
        "• таланты - выбор по мере роста, последний на 220 уровне",
        "• питомцы - бонусы от зверей",
        "• конюшня - лошадь, корм и сбруя",
        "• скачки - трасса дня и медали",
        "• комплекты - бонусы за набор вещей",
        "• мир - лабиринт дня, судьба мира, отряд, письма",
        "• лабиринт - новая карта каждый день",
        "• судьба - голос за поворот сюжета",
        "• отряд - нанять спутников",
        "• головы - награды за героев",
        "• голова 12 5000 - назначить награду",
        "• сообщество vk.com/имя - битва групп",
        "• вызов - бой с драконом и ссылка другу",
        "• тракт - караваны, осада, лиги, ремесло",
        "• караван - отправить товар или напасть",
        "• осада - битва гильдий за замок",
        "• лиги - скачки и арена с равными",
        "• ремесло - делать товар и продавать",
        "• легенда - оружие класса с историей",
        "• альбом - все виды вещей и награды",
        "• путь - награды месяца",
        "• достижения - награды за подвиги",
        "• титулы - звание рядом с именем («титул 3»)",
        `• пробуждение - путь класса с ${AWAKEN_LEVEL} уровня`,
        "• бестиарий - изучай чудищ, получай бонусы",
        "• летопись - сюжет, главы за боссов земель",
        "• переломы - новые правила в знакомых землях с 45, 75, 130 и 220 уровня",
        "",
        "🎒 Вещи",
        "• сумка - вещи и «⚡ Надеть лучшее»",
        "• лавка - зелья, снаряжение, товар дня",
        "• эликсиры - усиления на 2 часа",
        "• сундуки - вещи и золото на удачу",
        "• ресурсы - купить и продать руду, травы, камни",
        "• банк, «вклад 500», «снять 500» - золото в безопасности",
        "• роскошь - место в сумке и титулы",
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
        "• гильдия вступить Имя - или номер вместо имени",
        "• гильдия список - куда вступить",
        "• гильдия пригласить 12 - позвать игрока (лидер)",
        "• гильдия заявки - кто просится и режим приёма (лидер)",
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
        "• автобой - герой сражается сам",
        "• герой - профиль и игровой ID",
        "• зелье - выпить вне боя",
        "• ❗ враг готовит приём - подсказка под боем: закрыться, сбить или не бить",
        "• после верного ответа ваш следующий удар сильнее",
        "• охота - пять боёв с развилками раз в день",
        `• в бою: до ${BALANCE.potionLimit.mob} зелий, с мини-боссом ${BALANCE.potionLimit.elite}, с боссом ${BALANCE.potionLimit.boss}, в башне ${BALANCE.potionLimit.trialWave} на волну`,
        `• босс земли - по кнопке «👑 Босс» после ${BALANCE.bossAfter} побед в земле, победа завершает главу`,
        "• сегодня - пять дел дня",
        "• дар - награда дня, серия 7 дней",
        `• босс - мировой босс для всех (−${WB.energy} ⚡ за атаку)`,
        "• охоты - история мировых боссов: бойцы, урон, награды",
        ...(eventActive(this.now()) ? [`• ярмарка - ${fair(this.now()).name}: призы`] : []),
        "",
        "⚔ Бои",
        `• арена - бой с отражением игрока, ${ARENA.perDay} в день`,
        "• дуэль 12 100 - вызов игроку с ID 12 со ставкой",
        "• игры - казино и мини-игры, «кости 100»",
        "• руны, карты, гонки, двери - на золото",
        "• замок, копи, маг - на смекалку, без ставок",
        "• топ - рейтинги и сезон месяца",
        "",
        "👥 В беседах",
        "• /набег, /охота, /клад, /застава - игры всей беседой",
        "• /подземелье - поход группой 2-4 героя",
        "• /рейд - отряд до 10 героев на врага недели",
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
        [...(t === "chat" ? [btn.cb("📜 Разделы", { a: "cc", t: "game" }, "primary")] : []), bookBtn(t === "chat" ? "beseda" : "igra")],
        [btn.cb("🗺 Земли", this.pl({ a: "map" }, o), "positive"), btn.cb("👤 Герой", this.pl({ a: "hero" }, o))],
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
      ...(isNpc(p.id) ? ["🎭 Странник: этим героем управляет сама игра", ...soulLines(p, viewer, this.now())] : []),
      ...(title ? [`🎖 Титул: «${title}»`] : []),
      ...(d.rb ? [`♻ Перерождение: ${"⭐".repeat(d.rb)}`] : []),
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
      ...(pet ? [`🐾 Питомец: ${pet.emoji} ${pet.name}, ур. ${petLevel(d, pet.id)}`] : []),
      `🏟 Арена: ⭐ ${arenaRating(p)}`,
      "",
      "📜 Подвиги",
      `🏆 Побед в походах: ${fmt(d.wins)}`,
      `👑 Боссов повержено: ${d.bosses}`,
      `🤺 Дуэлей выиграно: ${p.pvp}`,
      `🏅 Достижений: ${(d.ach ?? []).length}/${ACHIEVEMENTS.length}`,
    ];
    // лидер может позвать игрока без гильдии прямо из профиля
    const call = o === undefined && !!viewer?.guild_id && viewer.id !== p.id && !p.guild_id && !isNpc(p.id) && (p.level >= HALL.level || !!d.rb) && (await this.store.guildInfo(viewer.guild_id).catch(() => null))?.leader === viewer.id;
    return {
      text: lines.join("\n"),
      kb: inline([
        ...(o === undefined && viewer ? [this.social.profileButtons(viewer, p)] : []),
        ...(call ? [[btn.cb("🏰 В гильдию", { a: "ghI", t: p.id })]] : []),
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
          ...((await this.isAdminUser(m.from_id)) ? ["Все команды: «команды» → вкладка «🛠 Админ»."] : ["Найти героя: «adm-find имя». Вопросы игроков: «помощник»."]),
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
    if (op === "adm-комменты") {
      const on = /^вкл/i.test(parts[1] ?? ""), off = /^выкл/i.test(parts[1] ?? "");
      if (on || off) await this.store.kvSet(WALL_OFF, off ? "1" : "");
      return { text: `💬 Ответы в комментариях группы: ${(await this.store.kvGet(WALL_OFF)) ? "выключены" : "включены"}.\n\nПоменять: «adm-комменты вкл» или «adm-комменты выкл».` };
    }
    if (op === "adm-виджет") {
      const on = /^вкл/i.test(parts[1] ?? ""), off = /^выкл/i.test(parts[1] ?? "");
      if (on || off) await this.store.kvSet(WIDGET.off, off ? "1" : "");
      return { text: await widgetStatus(this.store) };
    }
    if (op === "adm-letters") return this.bottle.judge();
    if (op === "adm-помощники") return this.helpers.all();
    if (op === "adm-помощник") {
      const id = await this.resolveTarget(m, parts[1] ?? "");
      return id ? this.helpers.toggle(id) : this.helpers.all();
    }
    if (op === "adm-errors") {
      // обычно нужны только свежие: давно исправленное пугает зря. Старые - кнопкой «Все» или «adm-errors все»
      const all = parts[1] === "все", n = all ? 10 : await this.store.errorsSince(24 * 60);
      const kb = all ? undefined : inline([[btn.cb("🗂 Все", { a: "hp", k: "era" })]]);
      const rows = n ? await this.store.errors(Math.min(n, 10)) : [];
      if (!rows.length) return { text: all ? "Ошибок нет 🙂" : "✅ За сутки ошибок нет", kb };
      return { kb, text: [all ? "⚠ Последние ошибки за всё время:" : `⚠ Ошибок за сутки: ${n}${n > 10 ? ", вот последние 10" : ""}`, ...rows.map((r) => `🕒 ${new Date(r.at).toLocaleString("ru-RU", { timeZone: "Europe/Moscow" })}\n📍 ${r.place}\n${r.msg.slice(0, 300)}`)].join("\n\n").slice(0, 4000) };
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
      const gid = await this.groupIdFn();
      if (op === "adm-status") {
        if (!uvk) return { text: "Статус ключом сообщества менять нельзя, только вручную." };
        await uvk.call("status.set", { group_id: gid, text: body.slice(0, 140) });
        return { text: "Статус группы обновлён." };
      }
      const r = await (uvk ?? this.vk).call<{ post_id: number }>("wall.post", { owner_id: -gid, from_group: 1, message: body });
      return { text: `Пост опубликован: vk.com/wall-${gid}_${r.post_id}` };
    }
    if (op === "adm-rpdel") {
      const w = await this.store.rpDelId(Number(parts[1]) || 0);
      return { text: w ? `Команда «рп ${w}» удалена.` : "Такой команды уже нет." };
    }
    if (op === "adm-снять") {
      const id = Number(parts[1]) || 0;
      return { text: id ? await this.chat.offers!.judge(id, false) : "Номер есть в сообщении о проверке: «adm-снять 12»." };
    }
    if (op === "adm-сводка" || op === "adm-report") {
      return { text: await this.dailyReport() };
    }
    if (op === "adm-слово" || op === "adm-слова") return this.missed.admin(parts.slice(1).join(" "));
    if (op === "adm-сага") return { text: await this.dosug.sagaStats() };
    if (op === "adm-источники" || op === "adm-src") {
      const rows = await this.store.srcReport(mskDay(this.now()), 60, 25);
      return { text: rows.length ? ["📣 Откуда пришли за 2 месяца", "", ...sourceLines(rows)].join("\n") : "Пока никто не приходил по ссылкам с меткой. Сделать ссылку для поста: «adm-ссылка indi»." };
    }
    if (op === "adm-ссылка" || op === "adm-link") {
      const me = await this.store.getPlayer(m.from_id);
      const link = sourceLink(await this.groupIdFn(), parts[2] === "я" ? me?.num : undefined, parts[1] ?? "");
      return { text: [`🔗 Ссылка для поста «${parts[1].toLowerCase()}»:`, link, "", "Для каждого поста своя метка: так видно, откуда пришли люди.", "Итоги: «adm-источники» и утренняя сводка.", "Чтобы люди ещё и считались вашими приглашёнными: «adm-ссылка indi я»."].join("\n") };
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
      message: spaced(this.called(peer, v.text)),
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
    base.message = rest.replaceAll(OWN, "").slice(0, 4000);
    await this.vk.call("messages.send", {
      ...base, random_id: base.random_id + 7, ...(v.raw ? {} : rich(base.message, !v.plain)), ...(v.fwd ? { forward: JSON.stringify({ peer_id: v.fwd.peer, conversation_message_ids: v.fwd.ids }) } : {}),
      ...(v.photo ? { attachment: v.photo } : {}),
      ...(v.kb ? { keyboard: v.kb } : {}),
    }).catch((e) => {
      this.chat.lost(peer, e);
      throw e;
    });
  }

  /** Номер последнего сообщения в личке (0 - узнать не вышло). */
  private async lastCmid(peer: number): Promise<number> {
    try {
      const r = await this.vk.call<{ items?: { last_conversation_message_id?: number }[] }>("messages.getConversationsById", { peer_ids: String(peer) });
      return Number(r?.items?.[0]?.last_conversation_message_id ?? 0);
    } catch (e) {
      console.error("last cmid", e);
      return 0;
    }
  }

  /** Куда переехали сообщения: второе быстрое нажатие на старую копию не создаст ещё одну. */
  private moved = new Map<string, number>();

  private relocate(peer: number, from: number[], to: number, stays = false): void {
    if (stays || !to) return; // прежнее сообщение осталось на месте
    if (this.moved.size > 500) this.moved.clear();
    for (const id of from) this.moved.set(`${peer}:${id}`, to);
  }

  /** Текст с оформлением; plain - выделяем только ссылки, raw - совсем без него (ВК не принял первую попытку). */
  private called = (peer: number, s: string) => (isChat(peer) && this.strict ? callText(s, peer) : s);
  private text(peer: number, v: View): Record<string, unknown> {
    const message = spaced(this.called(peer, v.text)).slice(0, 4000);
    return { message, ...(v.raw ? {} : rich(message, !v.plain)) };
  }
  /** Сообщение в личку: peer_ids, чтобы ВК вернул его номер в диалоге. */
  private message(peer: number, v: View): Record<string, unknown> {
    return {
      peer_ids: String(peer), random_id: Math.floor(Math.random() * 2_000_000_000), ...this.text(peer, v), disable_mentions: 1, dont_parse_links: 1,
      ...(v.photo ? { attachment: v.photo } : {}), ...(v.kb ? { keyboard: v.kb } : {}),
    };
  }
  private editing(peer: number, cmid: number, v: View): Record<string, unknown> {
    return {
      peer_id: peer, conversation_message_id: cmid, cmid, ...this.text(peer, v), keep_forward_messages: 1, disable_mentions: 1, dont_parse_links: 1,
      ...(v.photo ? { attachment: v.photo } : {}), ...(v.kb ? { keyboard: v.kb } : {}),
    };
  }

  /** Обновить сообщение в личке. Последнее правим на месте; если под ним уже есть новые - присылаем внизу, а старое убираем. */
  private async refresh(peer: number, cmid: number, last: number, v: View): Promise<void> {
    const now = this.moved.get(`${peer}:${cmid}`) ?? cmid;
    if (last <= now) return this.edit(peer, now, v);
    let fresh = 0;
    try {
      const r = await this.vk.call<unknown>("messages.send", this.message(peer, v));
      const x = Array.isArray(r) ? r[0] : null;
      if (x?.error) throw new Error(JSON.stringify(x.error).slice(0, 200));
      fresh = Number(x?.conversation_message_id ?? 0);
    } catch (e) {
      console.error("move failed, editing", e);
      if (this.flooded(peer, e)) return;
      return this.edit(peer, now, v);
    }
    this.relocate(peer, [cmid, now], fresh);
    await this.cards.remove(peer, [now]);
  }

  private async edit(peer: number, cmid: number, v: View): Promise<void> {
    try {
      await this.vk.call("messages.edit", this.editing(peer, cmid, v));
    } catch (e) {
      console.error("edit failed, sending new", e);
      if (this.flooded(peer, e)) return;
      await this.send(peer, { ...v, raw: true });
    }
  }
}

/** Названия экранов: пишут их, когда уходят из дневника и других мест, где бот ждёт текст. */
const SCREEN_WORDS = new Set([
  ...Object.keys({ ...FEATURE_WORDS, ...EXTRA_WORDS, ...HORSE_WORDS, ...TRAKT_WORDS, ...MIR_WORDS, ...UYUT_WORDS, ...RASKOL_WORDS, ...SAGA_WORDS, ...LIFE_WORDS, ...HUNT_WORDS, ...BUILD_WORDS, ...BOND_WORDS, ...ECO_WORDS, ...GAME_WORDS }),
  ..."герой профиль бой карта поход сумка вещи снаряжение развитие лавка магазин кузница рынок таверна дела друзья бои топ помощь справка команды настройки дальше начать старт найти поиск разделы карта уроки урок обучение авто автобой башня испытания инвентарь инв зелье выпить лечиться хил работа промысел дар бонус главная меню еще ещё админ ввести отмена".split(" "),
]);
const PROFILE_WORDS = new Set(["герой", "профиль", "проф", "игрок"]);
const PARTY_WORDS = new Set(["подземелье", "данж", "турнир", "рейд"]);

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

/** «1 ч 20 мин» */
function mins(m: number): string {
  return `${m >= 60 ? `${Math.floor(m / 60)} ч ` : ""}${m % 60 || m < 60 ? `${m % 60} мин` : ""}`.trim();
}
