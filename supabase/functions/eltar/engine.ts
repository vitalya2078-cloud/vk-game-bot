// Правила игры. Чистые функции над объектом игрока - без сети и базы,
// поэтому их легко проверять тестами. Случайность передаётся параметром rng.

import { BOON, boonOf, boonStats, has, offerBoons } from "./boons.ts";
import { BERSERK_LOW, FIGHT_TEXT, LAND_TEXT, say, SKILL_TEXT } from "./talk.ts";
import { byName, pickWind, plural, RIFT, riftOf, WIND } from "./foes.ts";
import type { RiftDef, Wind } from "./foes.ts";
import {
  BALANCE, CLASS_COMBAT, CLASSES, ClassId, CONSUMABLES, ConsKind, DEFAULT_KIND, DmgType, GATHER, GATHER_HOURS, GatherKind, GEAR, Kind, KINDS,
  LOCATIONS, LocationDef, MOB_DT, RARITIES, SCALE, SHOP_GEAR_PRICE_PER_LEVEL, Slot, SLOTS, STAT_KEYS, StatKey, TIER_WORDS, TRIAL,
  NAMED, NAMED_SETS, Trick, TRICKS, WEAPON_TRICK,
} from "./content.ts";
import { addPetXp, homeSync, taxSync, lifeMods, PET, petAway, petCap, petLevel, petMod, Pull, Room, roomLevel, Trip, TripGoal } from "./meta3.ts";
import { horseCharge, horseGather, horseSync, mounted, Tack } from "./stable.ts";
import { BOSS_PET, CounterKey, GEAR_CRAFT, PET_DROP_CHANCE, PETS, TALENT_TIERS, TalentMod } from "./meta.ts";
import { AWAKEN, BESTIARY, passTier } from "./meta2.ts";
import { Combo, comboOf, El, elOf, ELS, loadout, SKILL, SKILLS, weakOf } from "./skills.ts";
import { giveRelic, isShore, RelicId, relicPow, SH, SHORE, SHORE_DT, SHORE_TEXT, shoreOpen } from "./shore.ts";
import type { Service } from "./war.ts";
import { squadAct, squadMod, squadShield } from "./squad.ts";
import type { Squad } from "./squad.ts";
import { worldFx } from "./worldvote.ts";
import { focusK } from "./weekfocus.ts";
import type { WorldState } from "./worldvote.ts";
import type { MazeState } from "./maze.ts";
import type { MailState } from "./letters.ts";

export type Rng = () => number;

export interface Item {
  id: number;
  slot: Slot;
  tier: number;
  ilvl: number;
  rarity: number;
  name: string;
  /** тип вещи (меч, посох, латы...); у вещей старого образца нет - см. kindOf */
  kind?: Kind;
  atk: number;
  def: number;
  hp: number;
  crit: number;
  matk?: number;
  mdef?: number;
  dodge?: number;
  haste?: number;
  /** доп. свойства (меняются камнем перемен) */
  ax?: Affix[];
  up: number; // заточка +N
  /** именной комплект (NAMED_SETS) */
  st?: string;
  /** легендарное оружие класса: не продаётся, растёт с героем */
  lw?: 1;
}

export interface Affix { k: StatKey; v: number }

export interface Mob {
  key: string;
  name: string;
  emoji: string;
  lvl: number;
  hp: number;
  maxHp: number;
  /** физическая и магическая атака, физическая и магическая защита (в старых боях matk/mdef нет) */
  atk: number;
  def: number;
  matk?: number;
  mdef?: number;
  boss: boolean;
  /** мини-босс: случайный усиленный враг земли */
  elite?: boolean;
  /** страж перелома земли */
  rg?: boolean;
  /** во сколько раз враг усилен под силу героя (нет - обычный) */
  pw?: number;
}

export interface Battle {
  loc: number;
  mob: Mob;
  turn: number;
  cd: number; // ходов до готовности умения
  stun: boolean;
  weak?: boolean; // враг ослаблен (Друид): следующий удар вдвое слабее
  log: string[];
  /** Испытание: номер текущей волны и копилка наград за пройденные */
  tw?: number;
  tb?: { xp: number; gold: number };
  /** выпито зелий в этом бою (в Башне - на этой волне) */
  pu?: number;
  /** замах: что враг сделает следующим ходом */
  w?: Wind;
  /** ход последней «Защиты»; готов ответный удар */
  df?: number;
  ct?: boolean;
  /** перелом земли (номер земли); петля времени: кто уже отмотал смерть */
  rf?: number;
  lp?: { h?: boolean; m?: boolean };
  /** бой дневной охоты */
  hn?: boolean;
  /** верных ответов на замах подряд */
  ch?: number;
  /** босс в ярости (здоровья меньше половины) */
  fu?: boolean;
  /** Башня: взятые дары и предложенные на выбор (пока не выбран - хода нет) */
  bn?: string[];
  gf?: string[];
  /** таланты: готово «Эхо», потрачено «Упорство» */
  ec?: boolean;
  sv?: boolean;
  /** талант «Первая кровь» уже сработал */
  fb?: boolean;
  /** приёмы оружия: ударов в бою, готова «Искра», рана врага */
  tk?: number;
  sk?: boolean;
  bl?: number;
  /** перезарядка второго и третьего умений (первого - cd); след стихии на враге и сколько ходов держится */
  cx?: [number, number];
  mk?: { e: El; t: number };
  /** чего боится враг */
  wk?: El;
  /** фаза босса нового материка; панцирь: пока цел, простой удар слабее */
  ph?: number;
  ar?: 1;
  /** реликвии: сработали часы; заряжен плащ */
  rg?: 1;
  rc?: 1;
  /** бой начат верхом */
  hs?: 1;
}

/** Игорный дом: ставка, проигрыш за день, попытки мини-игр за день, начатые партии (n - номер хода: старые кнопки не сработают). */
export interface GameState {
  st?: number;
  d?: string; lost?: number; f?: Record<string, number>;
  bj?: { s: number; me: number[]; foe: number[] };
  dr?: { s: number; k: number };
  lk?: { c: number[]; t: number[][]; g: number[] };
  mn?: { t: number[]; o: number[] };
  mg?: { a: number; b: number; h: number; n: number };
}

/**
 * Охота дня: n - сколько боёв выиграно, r - сколько раз выбрана опасная тропа, l - земля;
 * p - выбранная тропа ждёт боя (1 - опасная), c - привал перед следующим боем, e - чем кончилась.
 */
export interface HuntState { d: string; l: number; n: number; r: number; p?: 0 | 1; c?: boolean; e?: "win" | "lose" }

export interface PlayerData {
  hp: number;
  hpTs: number;
  energy: number;
  enTs: number;
  inv: Item[];
  eq: Partial<Record<Slot, Item>>;
  potions: { small: number; big: number };
  /** расходники боя: метательные ножи, свитки молнии */
  cons?: Partial<Record<ConsKind, number>>;
  /** игры беседы: награды за день (МСК) - набеги, охоты, раскопки, нашествия союза; ht - время последней охоты */
  cg?: { d: string; l?: number; p?: number; w?: number; m?: number; r?: number; h?: number; g?: number; u?: number; ht?: number; c?: number };
  /** переломы земель: победы и пал ли страж */
  rf?: Record<number, { n: number; g?: 1 }>;
  /** сторона в войне за берег (war.ts) */
  fc?: Service;
  /** роль в рейде, если герой выбрал не классовую; день, когда взята добыча рейда */
  rr?: "t" | "h" | "d";
  rdD?: string;
  /** Новый берег: осколки и решения глав */
  sh?: { n: number; c?: Record<number, 1 | 2> };
  /** реликвии: какая с собой и уровни */
  rl?: { on?: RelicId; l: Partial<Record<RelicId, number>> };
  /** выбранные умения (номера), первое - главное */
  sk?: number[];
  /** последняя тактика на арене */
  at?: number;
  /** общие стройки, за которые награда получена */
  bld?: number[];
  /** дневная охота на след (hunt.ts) */
  hn?: HuntState;
  /** итог выбора мира, который сейчас действует (worldvote.ts); wvD - неделя, за которую герой отдал голос */
  wv?: WorldState;
  wvD?: number;
  /** отряд наёмников: кто и до какого времени */
  sq?: Squad;
  /** лабиринт дня */
  mz?: MazeState;
  /** письма от героев игры */
  ml?: MailState;
  /** охота за головами: попытки за день, отбитые охотники, обещано золота за день; r - грабежей с прошлой награды купцов */
  hd?: { d: string; n: number; w: number; s: number; r?: number };
  /** битва сообществ: бои за день; команда; неделя, награда за которую забрана */
  cu?: { d?: string; n?: number; c?: number; w?: number };
  /** активность в группе за день: комментарии, опросы */
  wa?: { d: string; c: number; p: number };
  /** вызов по ссылке: неделя, лучший результат, попытки за день, друзей ответило за день */
  vz?: { w: number; b: number; d: string; n: number; f: number };
  /** возвращение: до какого времени действует усиление; ls - когда герой последний раз действовал (с точностью до часа) */
  wel?: number;
  ls?: number;
  /** прошлый враг ручного боя */
  lm?: string;
  /** Автобой: настройки и состояние (сам запуск - в auto_battle_runs). */
  ab?: {
    /** порог здоровья для зелья, %; 0 - не пить */
    potionThresholdPct?: number;
    /** автобой запущен */
    run?: boolean;
    /** ждём «своё число» боёв */
    ask?: { l: number; until: number };
    /** день (МСК) последней ручной победы над боссом земли: награда автобоя выше */
    bd?: string;
    /** автобоёв за день (МСК): от них зависит усталость */
    f?: { d: string; n: number };
    /** энергия автобоя у героя без ограничений: сколько есть и когда считали */
    en?: { e: number; t: number };
    /** сундуки похода за день (МСК) */
    ch?: { d: string; n: number };
    /** настройка прошлой версии, удаляется при запуске */
    setup?: unknown;
  };
  /** товар дня в лавке: день (МСК) и купленные номера */
  stk?: { d: string; b: number[] };
  /** торговый квартал: куплено за день; эликсиры (до какого времени); расширения сумки; вклад (золото, отсчёт суток, всего процентов) */
  eco?: { d: string; n: Record<string, number> };
  bf?: { xp?: number; atk?: number; hp?: number };
  bagX?: number;
  bnk?: { g: number; t: number; s?: number };
  /** мирная жизнь (calm.ts): включена ли; x - сколько мирного опыта взято за день, в заданиях дня */
  clm?: { on?: 1; d?: string; x?: number };
  /** загадка дня: номер дня, подсказки, промахи; r - итог, st - звёзды; s - дней подряд, l - день последней разгадки, n - всего */
  rdl?: { d: number; h: number; w: number[]; r?: 0 | 1; st?: number; s: number; l: number; n: number };
  /** истории: закладки, найденные концовки и чем кончилось в последний раз (сериал помнит) */
  tls?: { at: Record<string, string>; e: Record<string, string[]>; l?: Record<string, string> };
  /** сад: грядки, срезанные цветы, какие виды уже растил */
  grd?: { b: { k: string; t: number }[]; f: Record<string, number>; s: Record<string, 1> };
  /** находки: открытки и сколько наград страницы забрано */
  fnd?: { c: Record<string, 1>; r: Record<string, number> };
  /** итоги тестов и день последней печеньки */
  tst?: Record<string, number>;
  luk?: string;
  /** ждём текст для бутылки: 0 - новое письмо, иначе номер письма, на которое отвечает */
  btW?: { id: number; t: number };
  /** харчевня: гости у стойки и когда считали, накормлено, угадано, убранство зала */
  inn?: { c: number; t: number; n: number; h?: number; l: number };
  /** игорный дом и мини-игры (casino.ts) */
  gm?: GameState;
  /** руда, травы, камни перемен */
  mats: { ore: number; herb: number; stone?: number };
  battle?: Battle | null;
  /** h - за сколько часов платят (верхом герой возвращается раньше) */
  gather?: { kind: GatherKind; start: number; end: number; h?: number } | null;
  /**
   * Лошадь: порода, выезды и когда считали, сыта до, голодна, в седле ли, сбруя;
   * rc - скачки дня: попытки, лучшее время, оплаченная медаль, идущий заезд (участок, дыхание, время, что было).
   */
  hr?: {
    b: string; n: number; t: number; fd: number; hg?: 1; on?: 1; g?: Partial<Record<Tack, number>>;
    rc?: { d: string; n: number; best?: number; m?: number; run?: { i: number; b: number; t: number; log: string[] } };
  };
  /** караваны за день: n - свой, r - налёты, g - охрана */
  cv?: { d: string; n: number; r: number; g: number };
  /** осада: удары за день, t - день последней дани */
  sge?: { d: string; n: number; t?: string };
  /** лиги: неделя, лига скачек, очки скачек, боёв на арене; r - награда за прошлую неделю (-1 - не заслужена) */
  lg?: { w: number; l: number; p: number; a: number; r?: { race: number; arena: number; was: number } };
  /** ремесло: вид, мастерство, работы за день; товары на полке, когда пользовались, камень для заточки наготове */
  pf?: { k: "wh" | "br" | "ot"; x: number; d: string; n: number };
  gd?: Partial<Record<"wh" | "br" | "ot", number>>;
  gdU?: Partial<Record<"wh" | "br" | "ot", string>>;
  whet?: 1;
  /** альбом: виды вещей, части именных комплектов, забранные страницы */
  col?: { k: Kind[]; s: Record<string, Slot[]>; g: string[] };
  /** легенда класса: глава, счётчик на её начало */
  lw?: { s: number; b: number; done?: 1 };
  /** путь месяца: сезон, забранные шаги, поручения */
  way?: { s: number; g: number; t: { k: CounterKey; n: number; b: number; d?: 1 }[] };
  daily?: { last: number; streak: number };
  wins: number;
  kills: number;
  bosses: number;
  deaths: number;
  pvpL: number;
  nextItemId: number;
  renamed?: boolean;
  /** ждём ник после создания героя (время создания, мс); ник принимается в течение часа */
  askName?: number;
  /** первые шаги новичка: сколько пройдено, ok - текущий сделан и ждёт подарка */
  tut?: { n: number; ok?: boolean };
  /** рывок до 5 уровня (rush.ts): побед на начало, награда забрана */
  rsh?: { w: number; c?: 1 };
  /** помощник-нейросеть (aihelp.ts): on - включил или выключил сам, d и n - вопросов за день, h - последние реплики */
  ai?: { on?: 0 | 1; d?: number; n?: number; h?: { t: number; l: string[] } };
  /** какую нижнюю клавиатуру игрок уже получил */
  kbv?: number;
  /** какой набор кнопок сейчас внизу: отпечаток (nav.ts, lowMark), «x» - чужие кнопки */
  kbs?: string;
  /** своя нижняя кнопка: имя из nav.ts (lowKeys) */
  mb?: string;
  /** уровень, до которого герою уже рассказали об открытых разделах */
  /** сколько раз открывал уроки (для сводки) */
  lsn?: number;
  sn?: number;
  /** круглый уровень взят: в личке ждёт карточка «Новый уровень» */
  lc?: number;
  /** разделы открываются по новой таблице (levels.ts); нет отметки - герой создан раньше и живёт по прежней */
  ot?: 1;
  /** полученные ступени наград за приглашения (число друзей) */
  refM?: number[];
  /** без лимитов (владелец игры): энергия, атаки, попытки, сумка, ставки, переводы */
  nl?: boolean;
  /** Испытание: лучший результат (пройдено волн) и попытки за день (МСК) */
  trB?: number;
  trD?: { d: string; n: number };
  /** друзья (id ВК), входящие заявки, чёрный список личных сообщений */
  fr?: number[];
  frIn?: number[];
  blk?: number[];
  /** личные сообщения: счётчик за день (МСК) и время последнего; режим ответа (кому, когда включён) */
  pm?: { d: string; n: number; t: number };
  /** заявки в друзья за день */
  frq?: { d: string; n: number; t: number };
  pmTo?: { id: number; t: number };
  /** лидер пишет причину отказа этому игроку (hall.ts) */
  ghW?: { id: number; t: number };
  /** поход вдвоём: сколько сегодня, кто зовёт (id → когда), близость (id → походов) */
  duo?: { d: string; n: number };
  duoIn?: Record<string, number>;
  bond?: Record<string, number>;
  /** наставник (g - забрано ступеней), просьбы в ученики, ученики */
  men?: { id: number; g: number; /** наставник хозяина: без ступеней и наград */ own?: boolean };
  menIn?: number[];
  stu?: number[];
  /** день последней заботы о семье */
  fam?: string;
  /** точка отсчёта недели и итоги прошлой (s - отправлены) */
  wk?: { i: number; l: number; c: Partial<Record<CounterKey, number>> };
  wkp?: { i: number; l: number; c: Partial<Record<CounterKey, number>>; s?: 1 };
  /** вызовы на дуэль в личке за день (МСК) */
  dl?: { d: string; n: number };
  /** счётчики действий (для заданий, достижений, сезона) */
  c?: Partial<Record<CounterKey, number>>;
  /** сколько побед в земле было на момент последней победы над её боссом (отсчёт до повторного вызова) */
  bkK?: Record<string, number>;
  /** дорога: день, встреч за день, побед с прошлой, номер встречи, открытая сцена */
  rd?: { d: string; n: number; w: number; k: number; cur?: { id: string; l: number }; last?: string[] };
  /** сюжет: c - сцены и найденные слабости по главам, f - решения, r - доверие, u - использованные удачи */
  sg?: { c?: Record<number, { s: number; m: number }>; f?: Record<number, 1 | 2>; r?: Record<string, number>; u?: number[] };
  /** победы над боссами земель по ключу */
  bk?: Record<string, number>;
  /** задания дня */
  q?: { day: string; list: { id: string; need: number; base: number; ab?: number; done?: boolean }[]; bonus?: boolean } | null;
  /** энергия за дела дня: день, какие дела сделаны, был ли прилив; sgu - до какого времени длится «Прилив сил» */
  eg?: { d: string; k?: string; u?: 1 };
  sgu?: number;
  /** открытые достижения */
  ach?: string[];
  /** выбранный титул (id достижения или сезонный «s:...») */
  title?: string;
  /** сезонные награды: «c:<sid>» чемпион, «p:<sid>» призёр, «t:<sid>» десятка */
  st?: string[];
  /** выбранные таланты (id) */
  tal?: string[];
  /** питомцы и активный питомец */
  pets?: string[];
  pet?: string;
  /** опыт питомцев; питомец в экспедиции (часы, конец) */
  px?: Record<string, number>;
  pex?: { id: string; h: number; e: number };
  /** питомцы в пути, прошлые походы (для «отправить снова»), стадии и навыки питомцев */
  trips?: Trip[];
  tl?: { id: string; g: TripGoal; h: number }[];
  pst?: Record<string, number>;
  psk?: Record<string, [number, number, number]>;
  /** рыбалка: наживка и время, рыба в садке и её цена, всего поймано, рекорды (граммы), поклёвка */
  fish?: { d?: { d: string; n: number }; c: number; t: number; n: number; v: number; got: number; rec: Record<string, number>; q?: { x: Pull; s: number } };
  /** герой без ограничений: сколько наград взято за день (МСК) */
  pd?: { d: string; n: Record<string, number> };
  /** дом: уровни комнат, время последнего сбора, b - идёт стройка (комната, когда закончится) */
  home?: { l: Partial<Record<Room, number>>; t: number; b?: { r: Room; e: number }; tx?: { f: number; e: number; off?: 1 }; /** с какого времени налог не платят */ debt?: number; /** 1 - дом запущен, 2 - опечатан */ st?: 1 | 2 };
  /** контракты недели: чудище, земля, сколько нужно и есть, уровень героя при выдаче, награда взята */
  ct?: { w: number; l: { m: string; l: number; need: number; n: number; lv: number; d?: 1 }[] };
  /** звёзды перерождения */
  rb?: number;
  /** очки и номер сезона */
  sp?: number;
  sid?: number;
  /** очки прошлого сезона до подсчёта итогов: i - сезон, n - очки */
  sl?: { i: number; n: number };
  /** рейтинг арены и попытки за день */
  ar?: number;
  arD?: { day: string; n: number };
  /** напоминания: когда что отправлено; noN - выключены; nb - ВК не даёт писать */
  nt?: { en?: number; g?: number; d?: number; h?: number; x?: number; tx?: number };
  noN?: boolean;
  /** странники не зовут первыми (npclife.ts) */
  nq?: boolean;
  /** последнее приглашение от странника и сколько подряд осталось без ответа */
  nc?: { t: number; n: number };
  /** встречи со странниками: бои и последняя фраза */
  met?: Record<string, import("./npclife.ts").Met>;
  /** письма ушедшим: s - последний заход, k - какое письмо ушло, t - когда каждое, g - гостинец (вид, срок) */
  rt?: { s?: number; k?: 1 | 2; t?: number[]; g?: { k: 1 | 2; u: number } };
  nb?: boolean;
  /**
   * пропуск Эльтара: уровень (0 - нет), срок (мс), последний полученный платёж (gl),
   * выплаты сундуков (gr: id платежа, сумма, начало мс, дней, уже выдано), восполнения, месяц смены имени, подарок дня
   */
  don?: {
    t: number; until: number; gl?: number;
    gr?: { i: number; a: number; s: number; d: number; c: number }[];
    rf?: { d: string; n: number }; rn?: string;
    /** день, когда забран подарок покровителя */
    dg?: string;
    /** подарено друзьям кристаллами за день */
    gs?: { d: string; n: number };
  };
  /** награды мировых боссов, уже полученные (id боссов) */
  wbc?: number[];
  /** проверка приглашения пройдена */
  refC?: boolean;
  /** выбранный путь пробуждения (id) */
  aw?: string;
  /** бестиарий: побед над каждым видом врага */
  bst?: Record<string, number>;
  /** событие: валюта и взятые призы */
  ev?: { id: string; toys: number; got?: Record<string, number> };
  /** особые титулы (событие, конкурс) */
  xt?: string[];
  /** конкурс «Первопроходец»: место (0 - мест не осталось) */
  pio?: number;
}

export interface Player {
  id: number;
  /** игровой ID (короткий номер по порядку регистрации) */
  num?: number;
  name: string;
  cls: ClassId;
  level: number;
  xp: number;
  gold: number;
  gems: number;
  pvp: number;
  guild_id: number | null;
  /** уровень гильдии - только для чтения, приходит из g_player_get */
  guild_level?: number | null;
  banned: boolean;
  version: number;
  data: PlayerData;
}

export class GameError extends Error {
  /** кнопка, которая поможет выйти из положения */
  kb?: unknown;
}
export const withKb = (e: GameError, kb: unknown): GameError => Object.assign(e, { kb });

const MIN = 60_000;

export function randInt(rng: Rng, a: number, b: number): number {
  return a + Math.floor(rng() * (b - a + 1));
}

export function newPlayerData(now: number): PlayerData {
  return {
    hp: 1e9, hpTs: now, energy: BALANCE.energyMax, enTs: now,
    inv: [], eq: {}, potions: { small: BALANCE.startPotions, big: 0 }, mats: { ore: 0, herb: 0 },
    battle: null, gather: null, wins: 0, kills: 0, bosses: 0, deaths: 0, pvpL: 0, nextItemId: 1, sn: 1, ot: 1,
  };
}

// ---------- характеристики ----------

export interface Stats {
  maxHp: number; atk: number; matk: number; def: number; mdef: number; crit: number; dodge: number;
  /** шанс второго хода, % */
  haste: number;
  /** во сколько раз сильнее крит (нет - 1.8) */
  cm?: number;
}

/** Множитель крита: крит сверх предела не пропадает, а делает удар сильнее. */
export function critK(s: Stats): number {
  return s.cm ?? GEAR.critK;
}

export function upMult(item: Item): number {
  // мастерская заточка (+11 и выше) прибавляет вдвое меньше
  return 1 + Math.min(item.up, BALANCE.forgeSoft) * 0.08 + Math.max(0, item.up - BALANCE.forgeSoft) * 0.04;
}

/** Тип вещи (у вещей старого образца - по слоту). */
export function kindOf(it: Item): Kind {
  return it.kind ?? DEFAULT_KIND[it.slot];
}

/** Вещь - снаряжение этого класса (даёт +GEAR.profBonus). */
export function ownKind(cls: ClassId, it: Item): boolean {
  return CLASS_COMBAT[cls].kinds.includes(kindOf(it));
}

/** Все характеристики вещи с заточкой и доп. свойствами (без бонуса класса). */
export function itemStats(it: Item): Record<StatKey, number> {
  const r: Record<StatKey, number> = {
    atk: it.atk || 0, matk: it.matk ?? 0, def: it.def || 0, mdef: it.mdef ?? 0,
    hp: it.hp || 0, crit: it.crit || 0, dodge: it.dodge ?? 0, haste: it.haste ?? 0,
  };
  // доспехи старого образца защищали от всего: маг. защита - 80% физической
  if (!it.kind && it.slot === "armor") r.mdef = Math.round(r.def * 0.8);
  for (const a of it.ax ?? []) r[a.k] += a.v;
  const m = upMult(it);
  for (const k of STAT_KEYS) r[k] *= m;
  return r;
}

export function stats(p: Player): Stats {
  const c = CLASSES[p.cls];
  const cc = CLASS_COMBAT[p.cls];
  const l = p.level - 1;
  const r: Record<StatKey, number> = { atk: 0, matk: 0, def: 0, mdef: 0, hp: 0, crit: 0, dodge: 0, haste: 0 };
  r.hp = c.base.hp + c.perLevel.hp * l;
  r[cc.dt === "m" ? "matk" : "atk"] = c.base.atk + c.perLevel.atk * l;
  r.def = c.base.def + c.perLevel.def * l;
  r.mdef = r.def * cc.mres;
  r.crit = c.base.crit;
  r.dodge = c.dodge;
  r.haste = cc.haste;
  for (const it of Object.values(p.data.eq)) {
    if (!it) continue;
    const st = itemStats(it);
    const k = ownKind(p.cls, it) ? 1 + GEAR.profBonus : 1;
    // бонус класса усиливает только плюсы (тяжесть щита не растёт)
    for (const key of STAT_KEYS) r[key] += st[key] > 0 ? st[key] * k : st[key];
  }
  const md = mods(p);
  return {
    maxHp: Math.round(r.hp * (1 + md.hp)),
    atk: Math.round(r.atk * (1 + md.atk)), matk: Math.round(r.matk * (1 + md.atk)),
    def: Math.round(r.def * (1 + md.def)), mdef: Math.round(r.mdef * (1 + md.def)),
    crit: Math.min(GEAR.cap.crit, Math.round(r.crit + md.crit)),
    dodge: Math.max(0, Math.min(GEAR.cap.dodge, Math.round(r.dodge + md.dodge))),
    haste: Math.max(0, Math.min(GEAR.cap.haste, Math.round(r.haste + md.haste))),
    cm: Math.round((GEAR.critK + Math.min(GEAR.critOver.max, Math.max(0, r.crit + md.crit - GEAR.cap.crit) * GEAR.critOver.per) + md.critp) * 100) / 100,
  };
}

/** Усиление вернувшемуся герою. */
export const WELCOME = { days: 3, mod: { xp: 0.25, gold: 0.25, atk: 0.1 } };

/** Сумма бонусов талантов и активного питомца. */
export function mods(p: Player): Required<TalentMod> {
  const m: Required<TalentMod> = { hp: 0, atk: 0, def: 0, crit: 0, dodge: 0, gold: 0, xp: 0, potion: 0, cd: 0, skill: 0, haste: 0, critp: 0, ctr: 0 };
  const add = (x: TalentMod) => {
    for (const k of Object.keys(x) as (keyof TalentMod)[]) m[k] += x[k] ?? 0;
  };
  const tal = p.data.tal ?? [];
  for (const t of TALENT_TIERS) for (const o of t.opts) if (tal.includes(o.id)) add(o.mod);
  const pet = p.data.pet ? PETS.find((x) => x.id === p.data.pet && p.data.pets?.includes(x.id)) : undefined;
  if (pet && !petAway(p.data, pet.id)) add(petMod(pet.mod, petLevel(p.data, pet.id)));
  for (const x of lifeMods(p.data)) add(x);
  add(worldFx(p.data.wv).mod ?? {});
  add(squadMod(p.data.sq));
  if (p.data.fc?.b) add({ xp: p.data.fc.b * 0.01, gold: p.data.fc.b * 0.01 });
  if (p.data.wel) add(WELCOME.mod);
  // ученик учится быстрее (bonds.ts)
  if (p.data.men && p.data.men.g < 3 && p.level < 30) add({ xp: 0.1 });
  // эликсиры: истёкшие убирает tick()
  if (p.data.bf) add({ xp: p.data.bf.xp ? 0.2 : 0, atk: p.data.bf.atk ? 0.1 : 0, hp: p.data.bf.hp ? 0.15 : 0 });
  const aw = p.data.aw ? AWAKEN[p.cls]?.find((x) => x.id === p.data.aw) : undefined;
  if (aw) add(aw.mod);
  const lands = landsStudied(p);
  for (let i = 0; i < lands; i++) add(BESTIARY.landMod);
  // пропуск: срок проверяется в начале каждого изменения героя (expirePass)
  const pass = passTier(p.data.don?.t);
  if (pass) add({ xp: pass.xp, gold: pass.gold });
  return m;
}

/** Сколько земель бестиария изучено полностью. */
export function landsStudied(p: Player): number {
  const b = p.data.bst;
  if (!b) return 0;
  let n = 0;
  for (const l of LOCATIONS) {
    if (l.mobs.every((m) => (b[m.key] ?? 0) >= BESTIARY.mob) && (b[l.boss.key] ?? 0) >= BESTIARY.boss) n++;
  }
  return n;
}

/** Урон умения с учётом пробуждения. */
export function skillOut(p: Player, s: Stats, foe: Def, hp: number, rng: Rng, mult = 1): SkillOut {
  const k = useSkill(p.cls, s, foe, hp, rng, mult * (1 + mods(p).skill));
  return k;
}

export function counter(p: Player, k: CounterKey): number {
  if (k === "kills") return p.data.kills;
  if (k === "bosses") return p.data.bosses;
  return p.data.c?.[k] ?? 0;
}

export function bump(p: Player, k: CounterKey, n = 1): void {
  if (k === "kills") p.data.kills += n;
  else if (k === "bosses") p.data.bosses += n;
  else {
    p.data.c ??= {};
    p.data.c[k] = (p.data.c[k] ?? 0) + n;
  }
}

export function power(p: Player): number {
  const s = stats(p);
  return Math.round(s.maxHp / 4 + (s.atk + s.matk) * 3 + s.def + s.mdef + s.crit * 2 + s.dodge * 2 + s.haste * 3);
}

// Восстановление здоровья и энергии со временем (считается при каждом обращении).
/** Герой без лимитов (владелец игры). */
export function free(p: Player): boolean {
  return p.data.nl === true;
}

/**
 * Положена ли награда. Обычному герою - всегда (у него свои лимиты), герою без ограничений - пока не вышла дневная норма.
 * Каждый вызов считает одну награду; день сменяет tick().
 */
export function paidToday(p: Player, k: string, norm: number): boolean {
  if (!free(p)) return true;
  const x = p.data.pd ??= { d: "", n: {} };
  x.n[k] = (x.n[k] ?? 0) + 1;
  return x.n[k] <= norm;
}

/** Размер сумки героя. */
export function invMax(p: Player): number {
  return free(p) ? 500 : BALANCE.inventoryMax + 2 * roomLevel(p.data, "store") + 5 * (p.data.bagX ?? 0);
}

export function tick(p: Player, now: number): void {
  const d = p.data;
  for (const k of ["xp", "atk", "hp"] as const) if (d.bf?.[k] && d.bf[k]! <= now) delete d.bf[k];
  if (d.nl) {
    d.energy = BALANCE.energyMax;
    d.enTs = now;
    const day = new Date(now + 180 * MIN).toISOString().slice(0, 10); // по Москве
    if (d.pd?.d !== day) d.pd = { d: day, n: {} };
  }
  if (d.sq && d.sq.u <= now) delete d.sq;
  if (d.wel && d.wel <= now) delete d.wel;
  homeSync(d, now);
  horseSync(d, now);
  taxSync(d, p.level, now);
  const s = stats(p);
  if (d.hp > s.maxHp) d.hp = s.maxHp;
  if (!d.battle && d.hp < s.maxHp) {
    const perMin = s.maxHp / BALANCE.hpRegenFullMin;
    const gained = Math.floor(((now - d.hpTs) / MIN) * perMin);
    if (gained > 0) {
      d.hp = Math.min(s.maxHp, d.hp + gained);
      d.hpTs = now;
    }
  } else {
    d.hpTs = now;
  }
  if (d.sgu && now >= d.sgu) delete d.sgu; // «Прилив сил» прошёл
  if (d.energy >= BALANCE.energyMax) {
    d.enTs = now;
  } else {
    const step = BALANCE.energyRegenMin * MIN;
    const gained = Math.floor((now - d.enTs) / step);
    if (gained > 0) {
      d.energy = Math.min(BALANCE.energyMax, d.energy + gained);
      d.enTs = d.energy >= BALANCE.energyMax ? now : d.enTs + gained * step;
    }
  }
}

/** Хватит ли сил на бой в землях: энергия, конь или «Прилив сил». */
export const canFight = (d: PlayerData): boolean => d.energy >= BALANCE.fightEnergy || !!d.sgu || mounted(d);

/** Минут до полного здоровья. */
export function minutesToHp(p: Player): number {
  const max = stats(p).maxHp;
  return p.data.hp >= max ? 0 : Math.max(1, Math.ceil((max - p.data.hp) / (max / BALANCE.hpRegenFullMin)));
}

export function minutesToEnergy(p: Player, now: number): number {
  if (p.data.energy >= BALANCE.energyMax) return 0;
  const step = BALANCE.energyRegenMin * MIN;
  return Math.max(1, Math.ceil((p.data.enTs + step - now) / MIN));
}

/** Минут до полной энергии. */
export function minutesToFull(p: Player, now: number): number {
  return p.data.energy >= BALANCE.energyMax ? 0 : minutesToEnergy(p, now) + (BALANCE.energyMax - p.data.energy - 1) * BALANCE.energyRegenMin;
}

/** Без ограничений играют только руками: в автобое энергия у всех одна, иначе бои идут без пауз и ломают экономику. */
function autoLedger(p: Player, now: number): { e: number; t: number } {
  const step = BALANCE.energyRegenMin * MIN, x = p.data.ab?.en ?? { e: BALANCE.energyMax, t: now };
  const got = Math.max(0, Math.floor((now - x.t) / step));
  return x.e + got >= BALANCE.energyMax ? { e: BALANCE.energyMax, t: now } : { e: x.e + got, t: x.t + got * step };
}
/** Энергия для автобоя и минуты до следующей единицы. */
export const autoEnergy = (p: Player, now: number): number => free(p) ? autoLedger(p, now).e : p.data.energy;
export function minutesToAutoEnergy(p: Player, now: number): number {
  if (!free(p)) return minutesToEnergy(p, now);
  const x = autoLedger(p, now);
  return x.e >= BALANCE.energyMax ? 0 : Math.max(1, Math.ceil((x.t + BALANCE.energyRegenMin * MIN - now) / MIN));
}

export const autoFights = (p: Player, day: string): number => p.data.ab?.f?.d === day ? p.data.ab.f.n : 0;
/** Доля награды от усталости: чем больше автобоёв за день, тем меньше. */
export const autoTired = (n: number): number => BALANCE.autoTired.find((x) => n >= x.from)?.k ?? 1;

// ---------- опыт ----------

export function xpToNext(level: number): number {
  // после 100 уровня кривая положе: дорога до 1000 должна быть проходимой
  if (level > 100) return Math.round(40 * Math.pow(100, 1.65) * Math.pow(level / 100, 1.2));
  // первые уровни вдвое короче: 5 уровень берётся в первый же вечер (новички бросали на 4 уровне)
  return Math.round((level < BALANCE.fastUntil ? 20 : 40) * Math.pow(level, 1.65));
}

export function addXp(p: Player, xp: number): number {
  p.xp += xp;
  let ups = 0;
  while (p.xp >= xpToNext(p.level) && p.level < BALANCE.maxLevel) {
    p.xp -= xpToNext(p.level);
    p.level++;
    ups++;
  }
  if (ups > 0) p.data.hp = stats(p).maxHp;
  if (Math.floor(p.level / 10) > Math.floor((p.level - ups) / 10)) p.data.lc = 1;
  return ups;
}

// ---------- предметы ----------

/** level - уровень героя: редкости выше его порога (RARITIES.minLevel) не выпадают, кроме самой minRarity. */
export function rollRarity(rng: Rng, minRarity = 0, level?: number): number {
  const pool = RARITIES.map((r, i) => ({
    i, w: i < minRarity || (level !== undefined && level < r.minLevel && i !== minRarity) ? 0 : r.weight,
  }));
  const total = pool.reduce((a, b) => a + b.w, 0);
  let x = rng() * total;
  for (const e of pool) {
    if ((x -= e.w) < 0) return e.i;
  }
  return pool[pool.length - 1].i;
}

export function tierForLevel(level: number): number {
  let t = 1;
  for (const l of LOCATIONS) if (level >= l.minLevel) t = l.tier;
  return t;
}

/** «Бюджет» характеристики на уровне вещи (доли от него - в KINDS и GEAR.affixK). */
export function statBudget(k: StatKey, ilvl: number): number {
  switch (k) {
    case "atk": case "matk": return 3 + ilvl * 1.7;
    case "def": case "mdef": return 2 + ilvl * 1.25;
    case "hp": return ilvl * 4;
    case "crit": return 2 + ilvl * 0.18;
    default: return 1.5 + ilvl * 0.03;
  }
}

/** Типы вещей для слота: все или только своего класса. */
export function kindsFor(slot: Slot, cls?: ClassId): Kind[] {
  const all = (Object.keys(KINDS) as Kind[]).filter((k) => KINDS[k].slot === slot);
  if (!cls) return all;
  const own = all.filter((k) => CLASS_COMBAT[cls].kinds.includes(k));
  return own.length ? own : all;
}

/** Тип добычи: чаще своего класса, но может выпасть любой. */
export function pickKind(cls: ClassId, slot: Slot, rng: Rng): Kind {
  const list = rng() < GEAR.ownKindChance ? kindsFor(slot, cls) : kindsFor(slot);
  return list[randInt(rng, 0, list.length - 1)];
}

/** Доп. свойства вещи: n разных характеристик. */
export function rollAffixes(it: Item, n: number, rng: Rng): Affix[] {
  const pool = [...STAT_KEYS];
  const out: Affix[] = [];
  const m = RARITIES[it.rarity].mult;
  for (let i = 0; i < n && pool.length; i++) {
    const k = pool.splice(randInt(rng, 0, pool.length - 1), 1)[0];
    out.push({ k, v: Math.max(1, Math.round(statBudget(k, it.ilvl) * GEAR.affixK[k] * m * (0.8 + rng() * 0.4))) });
  }
  return out;
}

/**
 * Новая вещь. kind: тип; "own" - случайный своего класса (лавка, кузница); без него - добыча (pickKind).
 */
export function makeItem(p: Player, rng: Rng, slot: Slot, ilvl: number, tier: number, rarity: number, kind?: Kind | "own"): Item {
  const m = RARITIES[rarity].mult;
  const kd: Kind = kind === "own"
    ? (() => { const l = kindsFor(slot, p.cls); return l[randInt(rng, 0, l.length - 1)]; })()
    : kind ?? pickKind(p.cls, slot, rng);
  const K = KINDS[kd];
  const v = 0.9 + rng() * 0.2;
  const name = `${K.name} ${TIER_WORDS[Math.max(1, Math.min(tier, TIER_WORDS.length)) - 1]}`;
  const it: Item = { id: p.data.nextItemId++, slot: K.slot, kind: kd, tier, ilvl, rarity, name, atk: 0, def: 0, hp: 0, crit: 0, up: 0 };
  for (const k of Object.keys(K.k) as StatKey[]) {
    const f = K.k[k]!;
    // минус (тяжесть щита) не зависит от редкости
    it[k] = f > 0 ? Math.max(1, Math.round(statBudget(k, ilvl) * f * m * v)) : Math.min(-1, Math.round(statBudget(k, ilvl) * f));
  }
  const n = GEAR.affixes[rarity] ?? 0;
  if (n) it.ax = rollAffixes(it, n, rng);
  if (rarity >= NAMED.from && rng() < NAMED.chance) {
    const any = rng() >= NAMED.own, list = Object.keys(NAMED_SETS).filter((s) => any || NAMED_SETS[s].for.includes(p.cls));
    named(it, list[randInt(rng, 0, list.length - 1)]);
  }
  return it;
}

/** Сделать вещь частью именного комплекта. */
export function named(it: Item, set: string): Item {
  it.st = set;
  it.name = `${KINDS[kindOf(it)].name} ${NAMED_SETS[set].of}`;
  return it;
}

/** Приём оружия в руках героя. */
export const trickOf = (p: Player): Trick | undefined => p.data.eq.weapon && WEAPON_TRICK[kindOf(p.data.eq.weapon)];

export function itemScore(it: Item): number {
  const s = itemStats(it);
  return (s.atk + s.matk) * 3 + s.def + s.mdef + s.hp / 4 + s.crit * 2 + s.dodge * 2 + s.haste * 3;
}

/** Цена перековки доп. свойств: камни перемен или кристаллы вместо них. */
export function rerollCost(it: Item): { stones: number; gems: number } {
  const stones = GEAR.rerollStones[it.rarity] ?? 0;
  return { stones, gems: stones * GEAR.rerollGemsPerStone };
}

/** Вещь в сумке или на герое. */
export function findItem(p: Player, id: number): { item: Item; worn: boolean } | null {
  const inv = p.data.inv.find((x) => x.id === id);
  if (inv) return { item: inv, worn: false };
  const eq = Object.values(p.data.eq).find((x) => x?.id === id);
  return eq ? { item: eq, worn: true } : null;
}

/** Перековка: доп. свойства вещи выпадают заново. pay - камнем перемен или кристаллами. */
export function rerollItem(p: Player, id: number, pay: "stone" | "gems", rng: Rng): { item: Item; before: Affix[]; cost: number } {
  if (p.data.battle) throw new GameError("Во время боя не до кузни!");
  const f = findItem(p, id);
  if (!f) throw new GameError("Такой вещи нет ни в сумке, ни на герое.");
  const it = f.item;
  const c = rerollCost(it);
  if (!c.stones) throw new GameError("У обычных вещей нет доп. свойств - перековывать нечего.");
  if (pay === "stone") {
    const have = p.data.mats.stone ?? 0;
    if (have < c.stones) throw new GameError(`Нужно ${c.stones} 🔮 камней перемен (есть ${have}). Они падают с мини-боссов и боссов земель.`);
    p.data.mats.stone = have - c.stones;
  } else {
    if (p.gems < c.gems) throw new GameError(`Нужно ${c.gems} 💎 (есть ${p.gems}).`);
    p.gems -= c.gems;
  }
  const before = it.ax ?? [];
  it.ax = rollAffixes(it, GEAR.affixes[it.rarity] ?? 1, rng);
  if (f.worn) {
    const max = stats(p).maxHp;
    if (p.data.hp > max) p.data.hp = max;
  }
  bump(p, "forge");
  return { item: it, before, cost: pay === "stone" ? c.stones : c.gems };
}

export function sellPrice(it: Item): number {
  return Math.round((4 + it.ilvl * 3) * RARITIES[it.rarity].mult * (1 + Math.min(it.up, BALANCE.forgeSoft) * 0.25));
}

export function addToInventory(p: Player, it: Item): boolean {
  if (p.data.inv.length >= invMax(p)) return false;
  p.data.inv.push(it);
  if (it.rarity >= 4) bump(p, "legend");
  return true;
}

export function itemRequiredLevel(it: Item): number {
  return Math.max(1, Math.floor(Number.isFinite(it.ilvl) ? it.ilvl : 1));
}

export function equip(p: Player, itemId: number): { item: Item; old?: Item } {
  const idx = p.data.inv.findIndex((i) => i.id === itemId);
  if (idx < 0) throw new GameError("Такого предмета нет в сумке.");
  const it = p.data.inv[idx];
  if (p.data.battle) throw new GameError("Во время боя не переодеться!");
  const required = itemRequiredLevel(it);
  if (p.level < required) throw new GameError(`Для этой вещи нужен ${required} уровень героя (сейчас ${p.level}).`);
  const old = p.data.eq[it.slot];
  p.data.inv.splice(idx, 1);
  if (old) p.data.inv.push(old);
  p.data.eq[it.slot] = it;
  const max = stats(p).maxHp;
  if (p.data.hp > max) p.data.hp = max;
  return { item: it, old };
}

/**
 * Подбор лучших вещей: для каждого слота - вещь (из сумки или надетая), с которой «Сила героя» выше всего.
 * Учитывает заточку, класс, таланты и питомца (через stats). Возвращает, что поменялось.
 */
export function bestGear(p: Player): { slot: Slot; item: Item; old?: Item }[] {
  const trial: Player = structuredClone(p), eq = trial.data.eq, was = { ...eq };
  const pool = [...trial.data.inv, ...Object.values(was).filter((x): x is Item => !!x)].filter((i) => p.level >= itemRequiredLevel(i) || was[i.slot] === i);
  // вещи одного набора усиливают друг друга, поэтому слоты проходим снова, пока сила растёт: второе нажатие уже ничего не найдёт
  for (let grew = true; grew;) {
    grew = false;
    for (const slot of SLOTS) {
      let best = eq[slot], bestPow = power(trial);
      const now = best;
      for (const it of pool) {
        if (it.slot !== slot || it === now) continue;
        eq[slot] = it;
        const pw = power(trial);
        if (pw > bestPow) [best, bestPow] = [it, pw];
      }
      eq[slot] = best;
      if (best !== now) grew = true;
    }
  }
  return SLOTS.flatMap((slot) => eq[slot] && eq[slot] !== was[slot] ? [{ slot, item: eq[slot]!, old: was[slot] }] : []);
}

/** Надеть лучшее сразу во все слоты. */
export function autoEquip(p: Player): { changed: { slot: Slot; item: Item; old?: Item }[]; before: number; after: number } {
  if (p.data.battle) throw new GameError("Во время боя не переодеться!");
  const before = power(p);
  const changed = bestGear(p);
  for (const c of changed) equip(p, c.item.id);
  return { changed, before, after: power(p) };
}

/**
 * Зелье вне боя. Без выбора - самое экономное: малое, если его хватает до полного здоровья (или большого нет),
 * иначе большое. В бою пьют кнопкой боя.
 */
export function drinkPotion(p: Player, want?: "small" | "big"): { kind: "small" | "big"; heal: number; hp: number; max: number } {
  const d = p.data;
  if (d.battle) throw new GameError("Вы в бою: пейте зелье кнопкой «🧪 Зелье» в бою.");
  const max = stats(p).maxHp;
  if (d.hp >= max) throw new GameError("Здоровье и так полное ❤");
  const mult = 1 + mods(p).potion;
  const healOf = (k: "small" | "big") => Math.round(max * (k === "big" ? BALANCE.potionBig.heal : BALANCE.potionSmall.heal) * mult);
  let kind: "small" | "big" | null;
  if (want) kind = d.potions[want] > 0 ? want : null;
  else if (d.potions.small > 0 && (healOf("small") >= max - d.hp || d.potions.big <= 0)) kind = "small";
  else kind = d.potions.big > 0 ? "big" : d.potions.small > 0 ? "small" : null;
  if (!kind) throw new GameError(want === "big" ? "Больших зелий нет. Купите в лавке или сварите у алхимика." : "Зелий нет. Купите в лавке или сварите у алхимика.");
  d.potions[kind]--;
  const before = d.hp;
  d.hp = Math.min(max, d.hp + healOf(kind));
  return { kind, heal: d.hp - before, hp: d.hp, max };
}

export function sellItem(p: Player, itemId: number): { item: Item; price: number } {
  const idx = p.data.inv.findIndex((i) => i.id === itemId);
  if (idx < 0) throw new GameError("Такого предмета нет в сумке.");
  const it = p.data.inv[idx];
  if (it.lw) throw new GameError("Легендарное оружие не продать: оно признаёт только вас.");
  const price = sellPrice(it);
  p.data.inv.splice(idx, 1);
  p.gold += price;
  return { item: it, price };
}

export function sellJunk(p: Player): { count: number; gold: number } {
  // Продаёт всё, что хуже надетого в том же слоте и ниже редкого качества.
  let count = 0, gold = 0;
  p.data.inv = p.data.inv.filter((it) => {
    const worn = p.data.eq[it.slot];
    if (it.rarity <= 1 && worn && itemScore(it) <= itemScore(worn)) {
      const price = sellPrice(it);
      count++;
      gold += price;
      return false;
    }
    return true;
  });
  p.gold += gold;
  return { count, gold };
}

// ---------- бой ----------

/** Башня Испытаний как «земля»: враги из всех земель, уровень по герою. */
export const TRIAL_LOC: LocationDef = {
  id: TRIAL.id, name: TRIAL.name, emoji: TRIAL.emoji, tier: 1,
  about: "Волна за волной, каждая сильнее прошлой.",
  minLevel: 1, mobLevel: [1, BALANCE.maxLevel], mobs: LOCATIONS.flatMap((l) => l.mobs), boss: LOCATIONS[0].boss,
};

export function locationById(id: number): LocationDef {
  if (id === TRIAL.id) return TRIAL_LOC;
  const l = LOCATIONS.find((x) => x.id === id) ?? SHORE.find((x) => x.id === id);
  if (!l) throw new GameError("Такой земли нет на карте.");
  return l;
}

/** Сколько обычных врагов этой земли герой уже победил (по бестиарию). */
export function landKills(p: Player, loc: LocationDef): number {
  return loc.mobs.reduce((n, m) => n + (p.data.bst?.[m.key] ?? 0), 0);
}

/** boss - босс земли по вызову; иначе обычный враг, изредка мини-босс (если canElite). */
/** skip - прошлый враг: два одинаковых подряд не выходят. */
export function spawnMob(loc: LocationDef, playerLevel: number, rng: Rng, boss = false, canElite = true, skip?: string): Mob {
  const roll = rng();
  const elite = !boss && canElite && roll < BALANCE.elite.chance;
  const M = boss ? BALANCE.boss : elite ? BALANCE.elite : { hp: 1, atk: 1, def: 1, lvl: 0 };
  const [lo, hi] = loc.mobLevel;
  const lvl = Math.max(lo, Math.min(hi, playerLevel + randInt(rng, -1, 1))) + M.lvl;
  const mobs = loc.mobs.filter((m) => m.key !== skip);
  const def = boss ? loc.boss : mobs[randInt(rng, 0, mobs.length - 1)];
  const hp = Math.round((34 + lvl * 21) * M.hp * BALANCE.mob.hp);
  return {
    key: def.key, name: def.name, emoji: def.emoji, lvl, boss, ...(elite ? { elite: true } : {}),
    hp, maxHp: hp,
    ...mobPower(def.key, (6 + lvl * 3.3) * M.atk * BALANCE.mob.atk, (2 + lvl * 1.5) * M.def),
  };
}

/** Тип урона врага. */
export function mobDt(key: string): DmgType {
  return MOB_DT[key] ?? SHORE_DT[key] ?? "p";
}

/** Атака и защита врага по его типу урона: физические крепче против оружия, магические - против чар. */
export function mobPower(key: string, atk: number, def: number): { atk: number; matk: number; def: number; mdef: number } {
  const dt = mobDt(key);
  const pa = dt === "p" ? 1 : dt === "m" ? 0 : 0.5;
  const pd = dt === "p" ? 1.15 : dt === "m" ? 0.85 : 1;
  return {
    atk: Math.round(atk * pa), matk: Math.round(atk * (1 - pa)),
    def: Math.round(def * pd), mdef: Math.round(def * (2 - pd)),
  };
}

/** Можно ли вызвать босса земли (побед над обычными врагами хватает). */
export function bossReady(p: Player, loc: LocationDef): boolean {
  return bossProgress(p, loc) >= BALANCE.bossAfter;
}

/** Победы к следующему вызову босса: после победы над ним счёт идёт заново. */
export function bossProgress(p: Player, loc: LocationDef): number {
  // улики дороги сокращают путь к первой встрече с боссом
  const road = p.data.bk?.[loc.boss.key] ? 0 : (p.data.sg?.c?.[loc.id]?.s ?? 0) * 2;
  return landKills(p, loc) - (p.data.bkK?.[loc.boss.key] ?? 0) + road;
}

/**
 * Обычная сила героя его уровня: то же самое, но в лавочном снаряжении (обычное, без заточки).
 * Таланты, питомцы и пробуждение остаются - усиление врага зависит только от снаряжения.
 */
export function refPower(p: Player): number {
  return power(shopHero(p));
}

/** Тот же герой в лавочном снаряжении своего уровня. */
export function shopHero(p: Player): Player {
  const fake: Player = { ...p, data: { ...p.data, eq: {} } };
  const mid = () => 0.5;
  const tier = tierForLevel(p.level);
  let id = 0;
  for (const slot of SLOTS) {
    const it = makeItem({ ...fake, data: { ...fake.data, nextItemId: id++ } }, mid, slot, p.level, tier, 0, kindsFor(slot, p.cls)[0]);
    fake.data.eq[slot] = it;
  }
  return fake;
}

/** Во сколько раз усилить врага под героя (1 - обычный враг). Мастерская заточка врага не усиливает: герою просто легче. */
export function mobScale(p: Player): number {
  const top = Object.values(p.data.eq).some((x) => x && x.up > BALANCE.forgeSoft);
  const eq = top ? Object.fromEntries(Object.entries(p.data.eq).map(([k, x]) => [k, x && { ...x, up: Math.min(x.up, BALANCE.forgeSoft) }])) : p.data.eq;
  const k = Math.pow(power(top ? { ...p, data: { ...p.data, eq } } : p) / Math.max(1, refPower(p)), SCALE.exp);
  return Math.round(Math.max(1, Math.min(SCALE.max, k)) * 100) / 100;
}

/**
 * Усиливает врага. В походе - только отчасти (SCALE.hp, atk, def): хорошие вещи должны давать преимущество,
 * а награда растёт от полного k. full - башня: все показатели в k раз.
 */
export function scaleMob(mob: Mob, k: number, full = false): Mob {
  if (k <= 1) return mob;
  const by = (e: number) => full ? k : Math.pow(k, e), a = by(SCALE.atk), d = by(SCALE.def);
  mob.hp = mob.maxHp = Math.round(mob.maxHp * by(SCALE.hp));
  mob.atk = Math.round(mob.atk * a);
  mob.def = Math.round(mob.def * d);
  if (mob.matk) mob.matk = Math.round(mob.matk * a);
  if (mob.mdef !== undefined) mob.mdef = Math.round(mob.mdef * d);
  mob.pw = k;
  return mob;
}

/** Обычные враги знакомых земель (герой их перерос) не крепнут; боссы и свои земли - под силу героя. */
export function landScale(p: Player, loc: LocationDef): number {
  return p.level > loc.mobLevel[1] ? 1 : mobScale(p);
}

/** Множитель награды за усиленного врага. */
export function scaleReward(k: number | undefined): number {
  return k && k > 1 ? 1 + (k - 1) * SCALE.reward : 1;
}

export const landText = (id: number) => LAND_TEXT[id] ?? SHORE_TEXT[id];

/** boss - вызов босса земли (по кнопке, когда герой готов); plain - только обычный враг (охота). */
export function startBattle(p: Player, locId: number, rng: Rng, boss = false, plain = false, auto = false): Battle {
  const d = p.data;
  if (d.battle) throw new GameError("Вы уже в бою!");
  if (locId === TRIAL.id) throw new GameError("В башню входят через «Испытание».");
  const loc = locationById(locId);
  if (p.level < loc.minLevel) throw new GameError(`Эта земля открывается с ${loc.minLevel} уровня.`);
  if (isShore(locId) && !shoreOpen(p, locId)) throw new GameError("Дальше пока не пройти: сначала одолейте босса прошлой земли.");
  if (boss && !bossReady(p, loc)) {
    throw new GameError(`${loc.boss.emoji} ${loc.boss.name} примет вызов после ${BALANCE.bossAfter} побед в этой земле: пока ${bossProgress(p, loc)}/${BALANCE.bossAfter}.`);
  }
  // к боссу подходят пешком: конь туда не идёт
  const ride = !auto && !boss && mounted(d);
  const surge = !auto && !!d.sgu; // «Прилив сил»: ни энергии, ни сил коня
  if (!ride && !surge && d.energy < BALANCE.fightEnergy) throw new GameError("Ноги гудят, пора на привал. Как взбодриться, подскажет слово «энергия».");
  const max = stats(p).maxHp;
  if (d.hp < max * 0.15) throw new GameError("В таком виде в бой нельзя. Выпейте зелье или отдохните.");
  if (surge) { /* бой без траты */ }
  else if (ride) d.hr!.n--;
  else d.energy -= BALANCE.fightEnergy; // отсчёт восстановления уже выставил tick()
  const rift = boss ? undefined : riftOf(locId, p.level);
  const mob = scaleMob(
    rift && !plain && riftGuardNext(p, locId) ? riftGuard(p, loc, rift) : spawnMob(loc, p.level, rng, boss, !plain && landKills(p, loc) >= BALANCE.elite.after, auto ? undefined : d.lm),
    boss ? mobScale(p) : landScale(p, loc),
  );
  if (isShore(locId)) mob.hp = mob.maxHp = Math.round(mob.maxHp * SH.hp);
  const sky = worldFx(d.wv).foe;
  if (sky) {
    mob.hp = mob.maxHp = Math.round(mob.maxHp * sky.hp);
    mob.atk = Math.round(mob.atk * sky.atk);
    if (mob.matk) mob.matk = Math.round(mob.matk * sky.atk);
  }
  if (!auto) {
    if (!boss) d.lm = mob.key;
    toughen(mob, p.level);
    // найденные на дороге слабости: только для первой победы
    const weak = boss && !d.bk?.[mob.key] ? d.sg?.c?.[locId]?.m ?? 0 : 0;
    if (weak) mob.hp = mob.maxHp = Math.round(mob.maxHp * (1 - 0.05 * weak));
  }
  d.battle = {
    loc: locId, mob, turn: 1, cd: 0, stun: false,
    ...(auto ? {} : { wk: weakOf(locId, loc.mobs.findIndex((m) => m.key === mob.key), !!mob.boss) }),
    ...(!auto && mob.boss && locId >= PHASE.from ? { ph: 1 } : {}),
    log: [
      mob.boss
        ? `‼ Вы бросаете вызов: БОСС ${mob.emoji} ${mob.name}!${landText(locId) ? `\n\n${landText(locId)!.before}` : ""}`
        : mob.rg ? `${rift!.emoji} Сам страж перелома: ${mob.name}!`
        : mob.elite ? `💢 Дорогу преграждает мини-босс - ${mob.emoji} ${mob.name}!` : say(landText(locId)?.meet ?? ["На пути {враг}."], mob.maxHp + d.wins, { mob }),
    ],
    ...(rift ? { rf: rift.land } : {}),
  };
  if (firstFight(p) && !boss && !plain) {
    // хватает на удар, защиту и ответный удар
    const s = stats(p), hit = Math.max(1, Math.max(s.atk, s.matk));
    mob.hp = mob.maxHp = Math.round(hit * 2.2);
    mob.atk = Math.min(mob.atk, Math.round(s.def + max * 0.08));
    mob.matk = Math.min(mob.matk ?? 0, Math.round(s.mdef + max * 0.08));
  }
  if (ride) {
    d.battle.hs = 1;
    const dmg = Math.min(mob.hp - 1, Math.round(mob.maxHp * horseCharge(d)));
    mob.hp -= dmg;
    d.battle.log.push(`🐎 Натиск с седла: −${dmg}`);
  }
  return d.battle;
}

/** Ручной бой опытного героя: враг живёт дольше, чтобы было на что отвечать. До 10 уровня как раньше, полностью с 30. */
export function toughen(mob: Mob, level: number): void {
  mob.hp = mob.maxHp = Math.round(mob.maxHp * (1 + SCALE.tough * grown(level)));
}
/** Боссы нового материка дерутся в три фазы: разведка, панцирь, ярость. */
export const PHASE = { from: 11, second: 0.67, third: 0.34, plain: 0.55, rage: 1.2 };
const grown = (level: number) => Math.max(0, Math.min(1, (level - 10) / 20));

/** Пора ли встретить стража перелома: побед хватает, а он ещё не пал. */
export function riftGuardNext(p: Player, land: number): boolean {
  const x = p.data.rf?.[land];
  return !!x && !x.g && x.n >= RIFT.wins;
}

function riftGuard(p: Player, loc: LocationDef, r: RiftDef): Mob {
  const G = RIFT.guard, lvl = Math.max(loc.mobLevel[0], Math.min(loc.mobLevel[1], p.level)) + G.lvl;
  const hp = Math.round((34 + lvl * 21) * G.hp * BALANCE.mob.hp);
  return { ...r.guard, lvl, boss: false, elite: true, rg: true, hp, maxHp: hp, ...mobPower(r.guard.key, (6 + lvl * 3.3) * G.atk * BALANCE.mob.atk, (2 + lvl * 1.5) * G.def) };
}

/** Враг задумал сильный приём: ход на ответ. */
function maybeWind(p: Player, b: Battle, rng: Rng): void {
  const m = b.mob, big = m.boss || m.elite;
  if (!big && p.level < WIND.from) return;
  const c = (m.boss ? (b.fu ? WIND.chance.fury : WIND.chance.boss) : m.elite ? WIND.chance.elite : WIND.chance.mob) * (b.rf === 8 ? RIFT.storm.chance : 1);
  // лечение враг затевает, только когда его есть чем сбить
  const can = b.cd <= 0 || Object.values(p.data.cons ?? {}).some((n) => n > 0);
  if (rng() < c) b.w = pickWind(m, rng, can);
}

/** Самый первый бой героя: враг послабее, на первом же ходу замахивается, чтобы новичок научился защите. */
export function firstFight(p: Player): boolean {
  return p.data.tut?.n === 0 && !p.data.tut.ok && p.data.wins === 0;
}

/** Прилив Аркана: чётный ход усиливает умение, нечётный - удар. */
function tide(b: Battle, skill: boolean): number {
  if (b.rf !== 7) return 1;
  return skill === (b.turn % 2 === 0) ? 1 + (skill ? RIFT.tide : RIFT.tideHit) : 1 - (skill ? RIFT.tideHit : 0.1);
}

/** Сколько зелий можно выпить в этом бою (в Башне - за волну). */
export function potionLimit(b: Battle): number {
  const l = BALANCE.potionLimit;
  return b.tw ? l.trialWave + has(b, "flask") : b.mob.boss ? l.boss : b.mob.elite ? l.elite : l.mob;
}

export type BattleAction = "hit" | "skill" | "skill2" | "skill3" | "guard" | "potion" | "flee" | "leave" | "knife" | "scroll";

export interface Rewards {
  /** сверх дневной нормы (герой без ограничений): только опыт */
  unpaid?: boolean;
  xp: number; gold: number; item?: Item; itemLost?: boolean; gems: number; levelUps: number;
  /** первая победа над этим боссом земли (открыта глава летописи) */
  firstBoss?: string;
  /** выпал питомец */
  pet?: string;
  /** камни перемен */
  stones?: number;
  /** первая за день победа над боссом земли: автобой до полуночи даёт больше */
  autoBonus?: boolean;
  /** Новый берег: осколки и найденная реликвия */
  shards?: number;
  relic?: string;
  /** пал страж перелома этой земли */
  rift?: number;
  /** находки автобоя */
  auto?: { mat?: "herb" | "ore"; potion?: boolean; trophy?: number };
}

export interface TrialResult {
  /** пройдено волн, начислено (с учётом гибели), новый рекорд */
  waves: number; xp: number; gold: number; gems: number; levelUps: number; best: boolean; died: boolean;
}

export interface TurnResult {
  lines: string[];
  end?: "win" | "lose" | "fled";
  rewards?: Rewards;
  goldLost?: number;
  trial?: TrialResult;
}

export function hitDamage(atk: number, def: number, rng: Rng, mult = 1, pierce = false): number {
  return mixDamage({ atk }, { def }, rng, mult, pierce);
}

/** Атакующий: физическая и магическая атака. Защищающийся: физическая и магическая защита (нет mdef - как def). */
export interface Atk { atk: number; matk?: number }
export interface Def { def: number; mdef?: number }

/**
 * Удар: физическая часть гасится физической защитой, магическая - магической
 * (броня берётся в той же доле, что и урон). pierce - сквозь любую защиту.
 */
export function mixDamage(a: Atk, d: Def, rng: Rng, mult = 1, pierce = false): number {
  const pa = Math.max(0, a.atk), ma = Math.max(0, a.matk ?? 0);
  const total = pa + ma;
  const raw = total * mult * (0.85 + rng() * 0.3);
  const armor = pierce || total <= 0 ? 0 : ((pa * d.def + ma * (d.mdef ?? d.def)) / total) * 0.5;
  return Math.max(1, Math.round(raw - armor));
}

export interface SkillOut { dmg: number; heal: number; stun?: boolean; weak?: boolean; text: string }

/** Умение класса - общее для походов и дуэлей. */
export function useSkill(cls: ClassId, s: Stats, foe: Def, hp: number, rng: Rng, up = 1): SkillOut {
  const hit = (mult: number, pierce = false) => Math.round(mixDamage(s, foe, rng, mult, pierce) * up);
  switch (cls) {
    case "warrior": {
      const dmg = hit(2.2);
      return { dmg, heal: 0, stun: true, text: say(SKILL_TEXT.warrior, dmg, { dmg }) };
    }
    case "mage": {
      const dmg = hit(2.6, true);
      return { dmg, heal: 0, text: say(SKILL_TEXT.mage, dmg, { dmg }) };
    }
    case "paladin": {
      // свет небес - святая магия: вся сила удара магическая
      const dmg = Math.round(mixDamage({ atk: 0, matk: s.atk + s.matk }, foe, rng, 1.7) * up);
      const heal = Math.round(s.maxHp * 0.25);
      return { dmg, heal, text: say(SKILL_TEXT.paladin, dmg, { dmg, heal }) };
    }
    case "rogue": {
      const dmg = hit(2.5);
      return { dmg, heal: 0, text: say(SKILL_TEXT.rogue, dmg, { dmg }) };
    }
    case "necro": {
      const dmg = hit(2.1);
      const heal = Math.round(dmg / up * 0.75);
      return { dmg, heal, text: say(SKILL_TEXT.necro, dmg, { dmg, heal }) };
    }
    case "druid": {
      const dmg = hit(1.9);
      return { dmg, heal: 0, weak: true, text: say(SKILL_TEXT.druid, dmg, { dmg }) };
    }
    case "berserk": {
      const lost = 1 - Math.max(0, hp) / s.maxHp;
      const dmg = hit(1.8 + 1.6 * lost);
      return { dmg, heal: 0, text: say(SKILL_TEXT.berserk, dmg, { dmg }) + (lost > 0.5 ? BERSERK_LOW : "") };
    }
    default: {
      let dmg = 0;
      const parts: string[] = [];
      for (let i = 0; i < 2; i++) {
        const crit = rng() * 100 < s.crit * 1.5;
        const d = hit(1.1 * (crit ? 2 : 1));
        dmg += d;
        parts.push(crit ? `${d}‼` : `${d}`);
      }
      return { dmg, heal: 0, text: say(SKILL_TEXT.ranger, dmg, { dmg: parts[0], dmg2: parts[1] }) };
    }
  }
}

/** Перезарядка умения в ячейке; талант ускоряет только главное. */
export function skillCooldown(p: Player, slot = 0): number {
  const i = loadout(p)[slot] ?? 0;
  return Math.max(1, (i ? SKILLS[p.cls][i - 1].cd : CLASSES[p.cls].skill.cooldown) - (slot ? 0 : mods(p).cd));
}
export const skillName = (p: Player, slot: number): string => {
  const i = loadout(p)[slot] ?? 0;
  return i ? SKILLS[p.cls][i - 1].n : CLASSES[p.cls].skill.name;
};
export const skillEl = (p: Player, slot: number): El => elOf(p.cls, loadout(p)[slot] ?? 0);

/** Умение из ячейки: главное классовое или одно из пяти открытых позже. foeLeft - доля здоровья врага. */
export function castSkill(p: Player, slot: number, s: Stats, foe: Def, hp: number, rng: Rng, mult = 1, foeLeft = 1): SkillOut {
  const i = loadout(p)[slot] ?? 0;
  if (!i) return skillOut(p, s, foe, hp, rng, mult);
  const k = SKILLS[p.cls][i - 1], up = mult * (1 + mods(p).skill);
  const pure = k.el === "steel" ? s : { atk: 0, matk: s.atk + s.matk }; // стихии бьют магией
  const dmg = Math.round(mixDamage(pure, foe, rng, k.x + (k.low ? k.low * k.x * (1 - foeLeft) : 0)) * up);
  const heal = Math.round((k.heal ?? 0) * s.maxHp + (k.drain ?? 0) * dmg / up);
  return { dmg, heal, weak: !!k.weak, text: `${ELS[k.el].e} ${k.t}: −${dmg}${heal ? `, +${heal} ❤` : ""}` };
}

/** Номер хода для кнопок: у каждого хода и у каждого врага свой. По нему видно, что кнопка от прошлого хода. */
export const turnNo = (b: Battle): number => b.turn * 1000 + Math.round(b.mob.maxHp + (b.tw ?? 0)) % 1000;

/**
 * Исход боя решён: герой стоит, следующий ход его, и даже самый слабый простой удар врага добьёт.
 * Боссы, охота, башня и петля времени идут до конца: там своё правило или последний удар сам по себе событие.
 * И раненому оставляем выбор, если готово лечащее умение: последним ходом выгодно подлечиться.
 */
function doomed(p: Player, b: Battle, s: Stats, dice: number): boolean {
  if (b.mob.boss || b.tw || b.hn || b.rf === 9 || firstFight(p)) return false;
  const heals = (slot: number) => {
    const i = loadout(p)[slot], k = i ? SKILLS[p.cls][i - 1] : null;
    return !!(k ? k.heal || k.drain : p.cls === "paladin" || p.cls === "necro") || !!comboOf(b.mk?.e, skillEl(p, slot))?.heal;
  };
  if (p.data.hp < s.maxHp * 0.7 && loadout(p).some((_, i) => (i ? b.cx?.[i - 1] ?? 0 : b.cd) <= 0 && heals(i))) return false;
  return mixDamage(s, b.mob, () => 0, tide({ ...b, turn: b.turn + 1 }, false) * (1 - dice * 0.6)) >= b.mob.hp;
}

export function battleTurn(p: Player, action: BattleAction, rng: Rng, bonus = 0, auto = 0): TurnResult {
  const d = p.data;
  const b = d.battle;
  if (!b) throw new GameError("Бой уже закончен.");
  if (b.gf && action !== "leave") throw new GameError("Сначала выберите дар башни.");
  const s = boonStats(b, stats(p));
  /** таланты, меняющие ход боя: только когда герой дерётся сам */
  const fx = (id: string) => !auto && !!d.tal?.includes(id);
  const c = CLASSES[p.cls];
  const mob = b.mob;
  const lines: string[] = [];
  // фразы меняются от хода к ходу, но без игрового rng
  const tr = auto ? undefined : trickOf(p), wound = b.bl;
  delete b.bl;
  const n = b.turn + mob.maxHp, foe = { name: mob.name }, foeE = { name: mob.name, emoji: mob.emoji };
  // приём, который враг готовил с прошлого хода (в автобое приёмов нет)
  const wind = b.w;
  let broke = false;
  /** ответный удар: после верного решения следующий удар или умение сильнее */
  const answer = () => {
    if (!b.ct) return 1;
    b.ct = false;
    lines.push(say(FIGHT_TEXT.counter, n));
    return 1 + WIND.counter + Math.min(WIND.chain.max, WIND.chain.step * Math.max(0, (b.ch ?? 1) - 1)) + mods(p).ctr + (tr === "riposte" ? TRICKS.riposte.k : 0) + (b.rf === 8 ? RIFT.storm.counter : 0);
  };

  // реликвия работает, только когда герой дерётся сам
  const rid = auto ? undefined : d.rl?.on, rk = (id: RelicId) => rid === id ? relicPow(id, d.rl!.l[id] ?? 1) : 0;
  const cloak = b.rc && (action === "hit" || action.startsWith("skill")) ? rk("cloak") : 0;
  if (cloak) {
    delete b.rc;
    lines.push("🧥 Удар из сумерек!");
  }
  const finish = () => (fx("f3a") && mob.hp < mob.maxHp / 3 ? 1.25 : 1) * (first ? 1.6 : 1) * (1 + cloak) * (d.hp < s.maxHp / 2 ? 1 + rk("crown") : 1);
  const slot = action === "skill" ? 0 : action === "skill2" ? 1 : action === "skill3" ? 2 : -1;
  const first = fx("f1b") && !b.fb && (action === "hit" || slot >= 0);
  if (first) {
    b.fb = true;
    lines.push("🩸 Первая кровь: удар без предупреждения!");
  }
  const foeHp = mob.hp;

  // ход героя
  if (action === "leave") {
    if (!b.tw) throw new GameError("Это не Испытание.");
    const tr = trialFinish(p, false);
    return { lines: [`🏁 Вы покидаете башню после ${tr.waves} ${wavesWord(tr.waves)}.`], end: "fled", trial: tr };
  }
  if (action === "flee") {
    if (b.tw) throw new GameError("Из башни не сбежать: заберите копилку кнопкой «Забрать».");
    if (mob.boss) {
      // от босса земли отступают всегда: он ждёт, пока герой подготовится
      d.battle = null;
      return { lines: [say(FIGHT_TEXT.leaveBoss, n, { mob: foe })], end: "fled" };
    } else if (b.hs || rng() < BALANCE.fleeChance) {
      d.battle = null;
      return { lines: [b.hs ? "🐎 Вы даёте шпоры, и враг остаётся глотать пыль." : say(FIGHT_TEXT.fled, n)], end: "fled" };
    } else {
      lines.push(say(FIGHT_TEXT.fleeFail, n, { mob: foe }));
    }
  } else if (action === "guard") {
    if (!wind && b.df === b.turn - 1) throw new GameError("Дважды подряд не закрыться: нужен ход.");
    b.df = b.turn;
    lines.push(say(FIGHT_TEXT.guard, n));
  } else if (action === "potion") {
    const lim = potionLimit(b);
    if ((b.pu ?? 0) >= lim) {
      throw new GameError(`В этом ${b.tw ? "раунде башни" : "бою"} больше нельзя: лимит ${lim} ${lim === 1 ? "зелье" : lim < 5 ? "зелья" : "зелий"}.`);
    }
    const kind = d.potions.big > 0 && d.hp < s.maxHp * 0.4 ? "big" : d.potions.small > 0 ? "small" : d.potions.big > 0 ? "big" : null;
    if (!kind) throw new GameError("Зелья кончились! Загляните к алхимику.");
    d.potions[kind]--;
    b.pu = (b.pu ?? 0) + 1;
    const heal = Math.round(s.maxHp * (kind === "big" ? BALANCE.potionBig.heal : BALANCE.potionSmall.heal) * (1 + mods(p).potion));
    d.hp = Math.min(s.maxHp, d.hp + heal);
    lines.push(say(kind === "big" ? FIGHT_TEXT.potionBig : FIGHT_TEXT.potion, n, { heal }));
  } else if (action === "knife" || action === "scroll") {
    const cn = CONSUMABLES[action];
    const have = d.cons?.[action] ?? 0;
    if (have <= 0) throw new GameError(`${cn.e} ${cn.name} нет с собой. Купите в лавке.`);
    d.cons = { ...d.cons, [action]: have - 1 };
    const pow = s.atk + s.matk;
    const dmg = mixDamage(cn.magic ? { atk: 0, matk: pow } : { atk: pow }, mob, rng, cn.mult);
    mob.hp -= dmg;
    broke = true;
    lines.push(`${cn.e} ${cn.name}: −${dmg}`);
  } else if (slot >= 0) {
    if (slot >= loadout(p).length) throw new GameError("Это умение ещё не открыто.");
    const wait = slot ? b.cx?.[slot - 1] ?? 0 : b.cd;
    if (wait > 0) throw new GameError(`«${skillName(p, slot)}» будет готово через ${wait} ${plural(wait, "ход", "хода", "ходов")}.`);
    if (slot) {
      b.cx ??= [0, 0];
      b.cx[slot - 1] = skillCooldown(p, slot);
    } else b.cd = skillCooldown(p);
    broke = true;
    // стихия: след на враге, связка и слабость (в автобое их нет)
    const el = skillEl(p, slot), mix: Combo | undefined = auto ? undefined : comboOf(b.mk?.e, el), soft = !auto && b.wk === el;
    const x = answer() * tide(b, true) * finish() * (mix ? mix.x * (1 + rk("seal")) : 1) * (soft ? SKILL.weak : 1) * (b.rg ? 1 : 1 + rk("glass"));
    if (fx("f2a")) b.ec = true;
    b.sk = true;
    const k = castSkill(p, slot, s, mob, d.hp, rng, x, mob.hp / mob.maxHp);
    if (mix) {
      delete b.mk;
      bump(p, "combo");
      if (mix.heal || rk("bowl")) k.heal += Math.round(s.maxHp * ((mix.heal ?? 0) + rk("bowl")));
      if (mix.stun) k.stun = true;
      if (mix.weak) k.weak = true;
      lines.push(`🔗 Связка «${mix.n}»! ${mix.e}`);
      if (b.ar) {
        delete b.ar;
        lines.push("💢 Панцирь раскололся!");
      }
    } else if (!auto) b.mk = { e: el, t: SKILL.mark };
    if (soft) lines.push("🎯 В слабое место!");
    if (rk("glass") && !b.rg) {
      b.rg = 1;
      if (slot) b.cx![slot - 1] = 0;
      else b.cd = 0;
      lines.push("⏳ Часы отмотали миг: умение снова готово.");
    }
    if (soft && rng() < rk("bell")) {
      b.cd = Math.max(0, b.cd - 1);
      if (b.cx) b.cx = b.cx.map((n) => Math.max(0, n - 1)) as [number, number];
      lines.push("🔔 Колокол отозвался: умения ближе на ход.");
    }
    mob.hp -= k.dmg;
    if (k.heal) d.hp = Math.min(s.maxHp, d.hp + k.heal);
    if (k.stun) b.stun = true;
    if (k.weak) b.weak = true;
    lines.push(k.text);
  } else {
    const crit = rng() * 100 < s.crit;
    const echo = b.ec ? 1.3 : 1;
    if (b.ec) {
      b.ec = false;
      lines.push("🔔 Эхо умения ещё звенит в руках.");
    }
    // приём оружия
    b.tk = (b.tk ?? 0) + 1;
    const up = (tr === "first" && b.tk === 1) || (tr === "rhythm" && b.tk % 3 === 0) || (tr === "spark" && b.sk);
    b.sk = false;
    const soft = tr === "pierce" ? { def: mob.def * (1 - TRICKS.pierce.k), mdef: (mob.mdef ?? mob.def) * (1 - TRICKS.pierce.k) } : mob;
    const dmg = mixDamage(s, soft, rng, (crit ? critK(s) : 1) * (b.ar ? PHASE.plain : 1) * answer() * tide(b, false) * echo * finish() * (up ? 1 + TRICKS[tr!].k : 1) * (rk("dice") ? 1 - rk("dice") * 0.6 + rng() * (0.2 + rk("dice") * 1.6) : 1));
    mob.hp -= dmg;
    if (rng() < rk("heart")) {
      b.mk = { e: "fire", t: SKILL.mark };
      lines.push("❤‍🔥 На враге занялся огонь.");
    }
    if (up) lines.push(`${TRICKS[tr!].e} ${TRICKS[tr!].n}!`);
    lines.push(say(crit ? FIGHT_TEXT.crit : FIGHT_TEXT.hit, n, { mob: foe, dmg }));
    if (tr === "bleed" && crit) b.bl = Math.round(dmg * TRICKS.bleed.k);
    if (tr === "crush" && mob.hp > 0 && rng() < TRICKS.crush.k) {
      b.stun = true;
      lines.push("💫 Оглушение!");
    }
    if (tr === "drain" && d.hp < s.maxHp) {
      const heal = Math.min(s.maxHp - d.hp, Math.round(dmg * TRICKS.drain.k), Math.round(s.maxHp * 0.04));
      d.hp += heal;
      if (heal) lines.push(`🌾 Жатва: +${heal} ❤`);
    }
  }
  if (slot !== 0 && b.cd > 0) b.cd--;
  if (b.cx) b.cx = b.cx.map((n, i) => i + 1 === slot ? n : Math.max(0, n - 1)) as [number, number];
  if (b.mk && slot < 0 && --b.mk.t <= 0) delete b.mk;
  // второй ход: после удара или умения - ещё один удар, пока враг не ответил
  if ((action === "hit" || slot >= 0) && mob.hp > 0 && rng() * 100 < s.haste) {
    const crit = rng() * 100 < s.crit;
    const dmg = mixDamage(s, mob, rng, crit ? critK(s) : 1);
    mob.hp -= dmg;
    lines.push(say(FIGHT_TEXT.second, n, { dmg: crit ? `${dmg}‼` : dmg }));
  }

  if (rk("horn") && b.turn % 4 === 0 && mob.hp > 0) {
    const dmg = mixDamage(s, mob, rng, rk("horn"));
    mob.hp -= dmg;
    lines.push(`🐺 Волк кусает врага: −${dmg}`);
  }
  if (wound && mob.hp > 0) {
    mob.hp -= wound;
    lines.push(`🩸 Рана: −${wound}`);
  }
  // наёмники бьют и лечат вместе с героем; в башне и автобое каждый сам за себя
  const team = auto || b.tw ? undefined : d.sq;
  if (team) {
    const a = squadAct(team, b.turn), dmg = a.hit && mob.hp > 0 ? Math.max(1, mixDamage(s, mob, rng, a.hit)) : 0;
    mob.hp -= dmg;
    const heal = a.heal && d.hp > 0 ? Math.min(Math.max(0, s.maxHp - d.hp), Math.round(s.maxHp * a.heal)) : 0;
    d.hp += heal;
    if (dmg || heal) lines.push(`⚔ Отряд${a.who.length && dmg ? `, ${a.who.join(" и ")}` : ""}:${dmg ? ` −${dmg}` : ""}${heal ? ` +${heal} ❤` : ""}`);
  }
  if (has(b, "leech") && mob.hp < foeHp && d.hp < s.maxHp) {
    const heal = Math.min(s.maxHp - d.hp, Math.round(s.maxHp * BOON.leech * has(b, "leech")));
    d.hp += heal;
    lines.push(`🩸 Жажда: +${heal} ❤`);
  }

  // стужа: каждый третий ход мороз ранит обоих, но не добивает
  if (b.rf === 6 && b.turn % RIFT.frost.every === 0 && mob.hp > 0) {
    const f = Math.min(mob.hp - 1, Math.round(mob.maxHp * RIFT.frost.foe)), h = Math.min(d.hp - 1, Math.round(s.maxHp * RIFT.frost.hero));
    mob.hp -= f;
    d.hp -= h;
    lines.push(`🥶 Стужа: врагу −${f}, вам −${h}`);
  }
  // петля времени: первая гибель врага отматывается
  if (b.rf === 9 && mob.hp <= 0 && !b.lp?.m) {
    b.lp = { ...b.lp, m: true };
    mob.hp = Math.round(mob.maxHp * RIFT.loop.foe);
    lines.push(`🔁 Петля: ${mob.name} снова на ногах, ❤ ${mob.hp}`);
  }

  // самый первый бой: враг доживает до замаха, иначе урок защиты пропадает
  if (!auto && b.turn === 1 && !mob.boss && !b.tw && firstFight(p) && mob.hp < mob.maxHp * 0.2) {
    mob.hp = Math.round(mob.maxHp * 0.2);
    lines.push(`😤 ${mob.name} шатается, но ещё стоит.`);
  }

  // победа
  if (mob.hp <= 0) delete b.bl;
  if (mob.hp <= 0 && b.tw) {
    lines.push(`🏆 ${mob.emoji} ${mob.name} ${byName(mob.name, "повержен")}!`);
    return { lines: [...lines, ...trialNextWave(p, rng, bonus)] };
  }
  const won = (): TurnResult => {
    mob.hp = 0;
    const rewards = winRewards(p, rng, bonus, auto);
    const land = landText(b.loc);
    lines.push(mob.boss || !land || b.hn ? say(FIGHT_TEXT.kill, n, { mob: foeE }) : `🏆 ${say(land.win, n, { mob: foeE })}`);
    if (mob.boss && land && !auto) lines.push("", land.after);
    d.battle = null;
    return { lines, end: "win", rewards };
  };
  if (mob.hp <= 0) return won();

  // ход монстра
  b.w = undefined;
  if (b.stun) {
    b.stun = false;
    lines.push(say(FIGHT_TEXT.foeStun, n, { mob: foe }));
    if (wind) b.ct = true;
  } else if (wind?.k === "heal") {
    if (broke) {
      b.ct = true;
      lines.push(say(FIGHT_TEXT.broke, n, { mob: foe }));
    } else {
      const heal = Math.min(mob.maxHp - mob.hp, Math.round(mob.maxHp * WIND.heal));
      mob.hp += heal;
      lines.push(say(FIGHT_TEXT.foeHeal, n, { mob: foe, heal }));
    }
  } else if (wind?.k === "spike" && action !== "hit" && slot < 0) {
    b.ct = true;
    lines.push(say(FIGHT_TEXT.waited, n, { mob: foe }));
  } else if (rng() * 100 < s.dodge) {
    lines.push(say(FIGHT_TEXT.dodge, n, { mob: foe }));
    if (rk("cloak")) b.rc = 1;
  } else {
    const crit = rng() < (mob.boss ? 0.15 : 0.08);
    const weak = (b.weak ? 0.5 : 1) * (tr === "ward" && d.hp < s.maxHp / 3 ? 1 - TRICKS.ward.k : 1) * (1 - BOON.shell * has(b, "shell")) * squadShield(team);
    b.weak = false;
    // сильный приём бьёт без крита: его и так видно заранее
    const big = wind ? (wind.k === "hit" ? WIND.strike + (mob.boss && !b.tw ? WIND.bossUp * grown(p.level) : 0) : WIND.spike) : 0;
    const shield = action !== "guard" ? 1 : wind ? WIND.guard : WIND.guardPlain;
    const dmg = Math.max(1, Math.round(mixDamage({ atk: mob.atk * weak, matk: (mob.matk ?? 0) * weak }, s, rng, big || (crit ? 1.6 : 1)) * shield));
    d.hp -= dmg;
    if (action === "guard" && rk("mirror") && mob.hp > 1) {
      const back = Math.min(mob.hp - 1, mixDamage(s, mob, rng, rk("mirror")));
      mob.hp -= back;
      lines.push(`🪞 Зеркало возвращает удар: −${back}`);
    }
    if (big && action === "guard") {
      b.ct = true;
      lines.push(say(FIGHT_TEXT.guardBig, n, { mob: foe, dmg }));
      if (fx("f1a") && d.hp > 0 && d.hp < s.maxHp) {
        const heal = Math.min(s.maxHp - d.hp, Math.round(s.maxHp * 0.06));
        d.hp += heal;
        lines.push(`🧱 Стойка: +${heal} ❤`);
      }
    } else if (big) lines.push(say(wind!.k === "hit" ? FIGHT_TEXT.foeBig : FIGHT_TEXT.foeSpike, n, { mob: foe, dmg }));
    else lines.push(crit ? (mob.matk && !mob.atk ? `🩸 ${mob.name} обрушивает чары: −${dmg}` : say(FIGHT_TEXT.foeCrit, n, { mob: foe, dmg })) : say(!mob.matk ? FIGHT_TEXT.foeHit : mob.atk ? FIGHT_TEXT.foeMixed : FIGHT_TEXT.foeMagic, n, { mob: foeE, dmg }));
  }

  if (d.hp <= 0 && b.rf === 9 && !b.lp?.h) {
    b.lp = { ...b.lp, h: true };
    d.hp = Math.round(s.maxHp * RIFT.loop.hero);
    lines.push(`🔁 Петля: миг отмотан, вы на ногах. ❤ ${d.hp}`);
  }
  if (d.hp <= 0 && fx("f2b") && !b.sv) {
    b.sv = true;
    d.hp = Math.round(s.maxHp * 0.15);
    lines.push("✊ Упорство: вы должны были упасть. Но не упали.");
  }
  if (d.hp <= 0 && b.tw) {
    d.hp = 1;
    d.deaths++;
    const tr = trialFinish(p, true);
    lines.push(`☠ Вы пали на ${tr.waves + 1}-й волне. Из копилки уцелела половина.`);
    return { lines, end: "lose", trial: tr };
  }
  if (d.hp <= 0) {
    d.hp = 1;
    const lost = b.hs ? 0 : Math.min(Math.floor(p.gold * BALANCE.deathGoldLoss), p.level * BALANCE.deathGoldMax);
    p.gold -= lost;
    if (!auto) d.deaths++; // достижение за поражения - тоже только руками
    d.battle = null;
    lines.push(`☠ Вы пали в бою.${lost ? ` Мародёры унесли ${lost} 🪙` : b.hs ? " Конь вынес вас с поля, золото цело." : ""}`, ...(landText(b.loc) ? [landText(b.loc)!.lose] : []));
    return { lines, end: "lose", goldLost: lost };
  }

  // враг ответил, но от следующего простого удара всё равно падает: наносим его сразу, лишнее нажатие ничего не решало
  if (!auto && (action === "hit" || slot >= 0) && doomed(p, b, s, rk("dice"))) {
    lines.push(say(FIGHT_TEXT.finish, n, { mob: foe, dmg: mob.hp }));
    return won();
  }

  if (wind && !auto) {
    b.ch = b.ct ? (b.ch ?? 0) + 1 : 0;
    if (b.ct && b.cd > 0 && fx("f3b")) {
      b.cd--;
      lines.push("🥁 Ритм: умение ближе на ход.");
    }
    if (b.ch > 1) lines.push(`🔗 Верных ответов подряд: ${b.ch}. Ответный удар ещё сильнее!`);
  }
  if (b.ph === 1 && mob.hp < mob.maxHp * PHASE.second) {
    b.ph = 2;
    b.ar = 1;
    b.wk = weakOf(b.loc, 0, true, 2);
    lines.push("", `🛡 Вторая фаза! ${mob.name} покрывается панцирем: простой удар почти не берёт. Расколите его связкой умений.`);
  } else if (b.ph === 2 && mob.hp < mob.maxHp * PHASE.third) {
    b.ph = 3;
    delete b.ar;
    b.wk = weakOf(b.loc, 0, true, 3);
    mob.atk = Math.round(mob.atk * PHASE.rage);
    if (mob.matk) mob.matk = Math.round(mob.matk * PHASE.rage);
    lines.push("", `🌋 Последняя фаза! ${mob.name} бьёт сильнее и больше не прячется.`);
  }
  if (!auto && mob.boss && !b.tw && !b.fu && mob.hp < mob.maxHp / 2) {
    b.fu = true;
    lines.push(`🔥 ${mob.name} в ярости: приёмы пойдут чаще!`);
  }
  if (!wind && !auto && firstFight(p) && b.turn === 1) b.w = { k: "hit", t: `${b.mob.name} готовит сильный удар` };
  else if (!wind && !auto) maybeWind(p, b, rng);
  b.turn++;
  b.log = [...b.log, ...lines].slice(-6);
  return { lines };
}

export interface AutoBattleOptions {
  locId: number;
  /** пить зелье при таком здоровье (в %) и ниже; 0 - не пить */
  potionThresholdPct: number;
  maxBattles: number;
  /** доля награды от ручного боя */
  reward?: number;
  /** поражений подряд до этого вызова и сколько их терпеть */
  streak?: number;
  maxStreak?: number;
  /** сейчас и день по Москве: для энергии и усталости */
  now?: number;
  day?: string;
  /** после стольких ходов новый бой не начинать (ограничение одного вызова) */
  maxTurns?: number;
}
export interface AutoBattleResult {
  fights: number;
  wins: number;
  losses: number;
  streak: number;
  turns: number;
  potionsUsed: number;
  gold: number;
  goldLost: number;
  xp: number;
  stones: number;
  levels: number;
  herb: number;
  ore: number;
  potions: number;
  trophies: number;
  trophyGold: number;
  /** последний враг и чем кончилось */
  foe?: { e: string; n: string; ok: boolean };
  /** чего не хватает для следующего боя */
  wait: "energy" | "hp" | null;
  /** автобой надо закончить: причина */
  halt: string | null;
}

/** Порция автобоя: обычные бои земли подряд на штатном движке, с уменьшенной наградой. */
export function autoBattle(p: Player, opt: AutoBattleOptions, rng: Rng, bonus = 0): AutoBattleResult {
  const d = p.data;
  const maxTurns = opt.maxTurns ?? 100;
  const now = opt.now ?? d.enTs, day = opt.day ?? "";
  const th = opt.potionThresholdPct;
  // между боями герой не выходит слабее этой доли здоровья: ждёт или пьёт
  const need = Math.max(20, th || 30) / 100;
  const out: AutoBattleResult = {
    fights: 0, wins: 0, losses: 0, streak: opt.streak ?? 0, turns: 0, potionsUsed: 0,
    gold: 0, goldLost: 0, xp: 0, stones: 0, levels: 0,
    herb: 0, ore: 0, potions: 0, trophies: 0, trophyGold: 0, wait: null, halt: null,
  };
  const pots = () => d.potions.small + d.potions.big;
  while (out.fights < opt.maxBattles) {
    if (!d.battle) {
      if (out.turns >= maxTurns) break;
      while (th && d.hp <= stats(p).maxHp * need && pots() > 0) {
        drinkPotion(p);
        out.potionsUsed++;
      }
      if (d.hp <= stats(p).maxHp * need) { out.wait = "hp"; break; }
      if (autoEnergy(p, now) < BALANCE.fightEnergy) { out.wait = "energy"; break; }
      if (free(p)) {
        const x = autoLedger(p, now);
        d.energy = BALANCE.energyMax;
        d.ab = { ...d.ab, en: { ...x, e: x.e - BALANCE.fightEnergy } };
      }
      startBattle(p, opt.locId, rng, false, false, true);
      if (free(p)) d.energy = BALANCE.energyMax;
      delete d.battle!.rf; // переломы земель - только для ручных боёв
    }
    const b: Battle = d.battle!;
    if (b.tw || b.hn || b.mob.boss || b.loc !== opt.locId) { out.halt = "Вы начали другой бой."; break; }
    if (out.turns >= maxTurns * 3) break; // очень долгий бой продолжится в следующий раз
    const drink = th > 0 && pots() > 0 && (b.pu ?? 0) < potionLimit(b) && d.hp <= stats(p).maxHp * th / 100;
    if (drink) out.potionsUsed++;
    const tr = battleTurn(p, drink ? "potion" : b.cd <= 0 ? "skill" : "hit", rng, bonus, (opt.reward ?? BALANCE.autoReward) * autoTired(autoFights(p, day)));
    out.turns++;
    if (day && (tr.end === "win" || tr.end === "lose")) d.ab = { ...d.ab, f: { d: day, n: autoFights(p, day) + 1 } };
    if (tr.end === "win" || tr.end === "lose") out.foe = { e: b.mob.emoji, n: b.mob.name, ok: tr.end === "win" };
    if (tr.end === "win") {
      out.fights++;
      out.wins++;
      out.streak = 0;
      out.gold += tr.rewards!.gold;
      out.xp += tr.rewards!.xp;
      out.stones += tr.rewards!.stones ?? 0;
      out.levels += tr.rewards!.levelUps;
      const f = tr.rewards!.auto;
      if (f?.mat) out[f.mat]++;
      if (f?.potion) out.potions++;
      if (f?.trophy) {
        out.trophies++;
        out.trophyGold += f.trophy;
      }
    } else if (tr.end === "lose") {
      out.fights++;
      out.losses++;
      out.streak++;
      out.goldLost += tr.goldLost ?? 0;
      if (out.streak >= (opt.maxStreak ?? 3)) {
        out.halt = `${out.streak} поражения подряд: враги здесь пока сильнее. Возьмите зелья, усильте снаряжение или выберите землю попроще.`;
        break;
      }
    }
  }
  return out;
}

/** Питомец рядом с героем и ещё растёт. */
function pet0(p: Player): boolean {
  const id = p.data.pet;
  return !!id && !!p.data.pets?.includes(id) && !petAway(p.data, id) && petLevel(p.data, id) < petCap(p.data, id);
}

/** Находки автобоя вместо вещей: травы, руда, малое зелье и трофеи, проданные на месте. */
function autoFinds(p: Player, rng: Rng, lvl: number, k: number): NonNullable<Rewards["auto"]> {
  const a = BALANCE.autoLoot;
  const out: NonNullable<Rewards["auto"]> = {};
  if (rng() < a.mat * k) {
    out.mat = rng() < 0.5 ? "herb" : "ore";
    p.data.mats[out.mat]++;
  }
  if (rng() < a.potion * k) {
    out.potion = true;
    p.data.potions.small++;
  }
  if (rng() < a.trophy * k) {
    out.trophy = Math.round((4 + lvl * 3) * a.trophyPrice);
    p.gold += out.trophy;
  }
  return out;
}

/**
 * auto - автобой: доля золота, опыта и камней (0 - ручной бой), находки вместо вещей. Победы идут в отдельный счётчик:
 * сезон, очки гильдии и достижения (за них дают кристаллы) - только за ручные бои.
 */
function winRewards(p: Player, rng: Rng, bonus: number, auto = 0): Rewards {
  const b = p.data.battle!;
  const mob = b.mob;
  const loc = locationById(b.loc);
  // повторный бой с уже побеждённым боссом земли: награда и добыча скромнее
  const again = mob.boss && b.tw === undefined && (p.data.bk?.[mob.key] ?? 0) > 0;
  const k = (mob.boss ? (again ? BALANCE.boss.repeatReward : BALANCE.boss.reward) : mob.elite ? BALANCE.elite.reward : 1) * (auto ? Math.min(BALANCE.autoScaleMax, scaleReward(mob.pw)) * auto : scaleReward(mob.pw));
  const paid = paidToday(p, "fight", BALANCE.paid.fight) || (mob.boss && !again);
  const md = mods(p);
  const xp = Math.round((12 + mob.lvl * 7) * k * (1 + bonus + md.xp + (b.rf ? RIFT.xp : 0)));
  const gold = Math.round((6 + mob.lvl * 4.5) * k * (0.75 + rng() * 0.5) * (1 + bonus + md.gold) * (paid ? 1 : 0));
  p.gold += gold;
  p.data.wins++;
  bump(p, auto ? "autoKills" : "kills");
  p.data.bst = { ...(p.data.bst ?? {}), [mob.key]: (p.data.bst?.[mob.key] ?? 0) + 1 };
  if (!auto) {
    for (const x of p.data.ct?.l ?? []) if (x.m === mob.key && x.n < x.need) x.n++;
    if (pet0(p)) addPetXp(p.data, p.data.pet!, PET.win);
  }
  let gems = 0;
  if (mob.boss && !again && rng() < BALANCE.gemFromBossChance) gems = 1;
  p.gems += gems;
  const r: Rewards = { xp, gold, gems, levelUps: 0, ...(paid ? {} : { unpaid: true }) };
  // камни перемен: с босса земли всегда (иногда два), с мини-босса - по шансу
  const stones = mob.boss && !again ? 1 + (rng() < GEAR.stoneBossExtra ? 1 : 0) : again || (mob.elite && rng() < GEAR.stoneElite) ? 1 : 0;
  if (stones && paid && (!auto || rng() < auto)) {
    p.data.mats.stone = (p.data.mats.stone ?? 0) + stones;
    r.stones = stones;
  }
  if (b.rf && !auto) {
    const x = p.data.rf?.[b.rf] ?? { n: 0 };
    x.n++;
    if (mob.rg && !x.g) {
      x.g = 1;
      p.gems += RIFT.gems;
      r.gems += RIFT.gems;
      p.data.mats.stone = (p.data.mats.stone ?? 0) + RIFT.stones;
      r.stones = (r.stones ?? 0) + RIFT.stones;
      r.rift = b.rf;
    }
    p.data.rf = { ...p.data.rf, [b.rf]: x };
  }
  if (mob.boss) {
    bump(p, "bosses");
    p.data.bk ??= {};
    const was = p.data.bk[mob.key] ?? 0;
    p.data.bk[mob.key] = was + 1;
    p.data.bkK = { ...(p.data.bkK ?? {}), [mob.key]: landKills(p, loc) };
    if (was === 0) r.firstBoss = mob.key;
    const pet = BOSS_PET[mob.key];
    if (pet && !(p.data.pets ?? []).includes(pet) && rng() < PET_DROP_CHANCE) {
      p.data.pets = [...(p.data.pets ?? []), pet];
      p.data.pet ??= pet;
      r.pet = pet;
    }
  }
  if (isShore(b.loc) && !auto) {
    r.shards = mob.boss ? (again ? SH.again : SH.boss) : mob.elite ? SH.elite : SH.win;
    if (!paid) r.shards = 0;
    (p.data.sh ??= { n: 0 }).n += r.shards;
    if (mob.boss && !again) r.relic = giveRelic(p, (Object.entries({ glass: 11, bell: 12, bowl: 13, mirror: 14, seal: 15 }) as [RelicId, number][]).find(([, l]) => l === b.loc)![0]);
  }
  if (!auto && paid && ((mob.boss && !again) || mob.elite || rng() < (again ? 0.6 : BALANCE.lootChance))) {
    const slot = SLOTS[randInt(rng, 0, SLOTS.length - 1)];
    const item = makeItem(p, rng, slot, mob.lvl, loc.tier || tierForLevel(mob.lvl), again ? Math.max(2, rollRarity(rng, 1, p.level)) : rollRarity(rng, mob.boss ? 2 : mob.elite ? 1 : 0, p.level));
    if (addToInventory(p, item)) r.item = item;
    else {
      r.item = item;
      r.itemLost = true;
    }
  }
  if (auto && paid) r.auto = autoFinds(p, rng, mob.lvl, Math.min(1, auto / BALANCE.autoReward));
  r.levelUps = addXp(p, xp);
  return r;
}

// ---------- Испытание ----------

function wavesWord(n: number): string {
  const a = n % 10, b = n % 100;
  return a === 1 && b !== 11 ? "волны" : "волн";
}

/** Враг волны w: уровень героя (+1 за каждые 5 волн), сила растёт с каждой волной. */
export function trialMob(p: Player, w: number, rng: Rng): Mob {
  const boss = w % TRIAL.bossEvery === 0;
  const lands = LOCATIONS.filter((l) => p.level >= l.minLevel);
  const land = lands[randInt(rng, 0, lands.length - 1)];
  const def = boss ? land.boss : land.mobs[randInt(rng, 0, land.mobs.length - 1)];
  const lvl = p.level + Math.floor((w - 1) / 5);
  // боссы башни мягче походных: волна за волной без отдыха
  const hp = Math.round((34 + lvl * 21) * (boss ? TRIAL.bossHp : 1) * BALANCE.mob.hp);
  const mob: Mob = {
    key: def.key, name: def.name, emoji: def.emoji, lvl, boss, hp, maxHp: hp,
    ...mobPower(def.key, (6 + lvl * 3.3) * (boss ? TRIAL.bossAtk : 1) * BALANCE.mob.atk, (2 + lvl * 1.5) * (boss ? 1.1 : 1)),
  };
  return scaleMob(mob, Math.round(Math.pow(mobScale(p), SCALE.trial) * (1 + TRIAL.growth * (w - 1)) * 100) / 100, true);
}

/** Награда за волну (идёт в копилку). */
export function trialWaveReward(p: Player, mob: Mob, w: number, bonus = 0): { xp: number; gold: number } {
  const md = mods(p);
  const k = (TRIAL.rewardBase + TRIAL.rewardGrowth * (w - 1)) * (mob.boss ? 2 : 1);
  return {
    xp: Math.round((12 + mob.lvl * 7) * k * (1 + bonus + md.xp)),
    gold: Math.round((6 + mob.lvl * 4.5) * k * (1 + bonus + md.gold)),
  };
}

/** Начало Испытания (проверки попыток и энергии - снаружи). Здоровье восполняется. */
export function trialBegin(p: Player, rng: Rng): Battle {
  const d = p.data;
  if (d.battle) throw new GameError("Вы уже в бою!");
  d.hp = stats(p).maxHp;
  const mob = trialMob(p, 1, rng);
  d.battle = {
    loc: TRIAL.id, mob, turn: 1, cd: 0, stun: false, tw: 1, tb: { xp: 0, gold: 0 },
    log: [`🗼 Волна 1: ${mob.emoji} ${mob.name}.`],
  };
  return d.battle;
}

function trialNextWave(p: Player, rng: Rng, bonus: number): string[] {
  const b = p.data.battle!;
  const w = b.tw!;
  const r = trialWaveReward(p, b.mob, w, bonus);
  const purse = 1 + BOON.purse * has(b, "purse");
  r.xp = Math.round(r.xp * purse);
  r.gold = Math.round(r.gold * purse);
  b.tb = { xp: (b.tb?.xp ?? 0) + r.xp, gold: (b.tb?.gold ?? 0) + r.gold };
  bump(p, "kills");
  p.data.wins++;
  if (b.mob.boss) bump(p, "bosses");
  const s = stats(p);
  const heal = Math.min(s.maxHp - p.data.hp, Math.round(s.maxHp * (TRIAL.heal + BOON.breath * has(b, "breath"))));
  p.data.hp += heal;
  b.tw = w + 1;
  b.mob = trialMob(p, w + 1, rng);
  b.stun = false;
  b.weak = false;
  b.w = undefined;
  b.pu = 0;
  b.turn++;
  if (w % BOON.every === 0) b.gf = offerBoons(b, rng);
  const lines = [
    `✅ Волна ${w} пройдена: +${r.xp} ✨ +${r.gold} 🪙 в копилку`,
    ...(heal > 0 ? [`💚 Передышка: +${heal} ❤`] : []),
    `${b.mob.boss ? "👑 " : ""}🗼 Волна ${w + 1}: ${b.mob.emoji} ${b.mob.name}`,
  ];
  b.log = [...b.log, ...lines].slice(-6);
  return lines;
}

/** Взять дар башни. */
export function takeBoon(p: Player, id: string): Battle {
  const b = p.data.battle;
  if (!b?.gf) throw new GameError("Дар уже выбран.");
  if (!b.gf.includes(id)) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
  b.bn = [...(b.bn ?? []), id];
  delete b.gf;
  const x = boonOf(id)!;
  b.log = [...b.log, `${x.e} Дар башни: ${x.n}`].slice(-6);
  return b;
}

/** Конец Испытания: выдать копилку (при гибели - часть), кристаллы за волны, рекорд. */
export function trialFinish(p: Player, died: boolean): TrialResult {
  const b = p.data.battle!;
  const waves = (b.tw ?? 1) - 1;
  const keep = died ? TRIAL.loseKeep : 1;
  const xp = Math.round((b.tb?.xp ?? 0) * keep);
  const paid = paidToday(p, "trial", BALANCE.paid.trial);
  const gold = paid ? Math.round((b.tb?.gold ?? 0) * keep) : 0;
  const gems = paid ? Math.floor(waves / TRIAL.gemsEvery) : 0;
  p.gold += gold;
  p.gems += gems;
  const best = waves > (p.data.trB ?? 0);
  if (best) p.data.trB = waves;
  p.data.battle = null;
  const levelUps = addXp(p, xp);
  return { waves, xp, gold, gems, levelUps, best, died };
}

// ---------- лавка, алхимия, кузница ----------

/** Цены алхимии: до 10 уровня как были, дальше растут вместе с героем. */
export function potionPrice(level: number, kind: "small" | "big", w?: WorldState): number {
  const x = Math.max(0, level - 10);
  return Math.round((kind === "big" ? BALANCE.potionBig.price + 8 * x : BALANCE.potionSmall.price + 3 * x) * (worldFx(w).pot ?? 1));
}
export function brewPrice(level: number, kind: "small" | "big"): number {
  const x = Math.max(0, level - 10);
  return kind === "big" ? BALANCE.potionBig.craftGold + Math.round(1.6 * x) : BALANCE.potionSmall.craftGold + Math.round(0.6 * x);
}

export function buyPotion(p: Player, kind: "small" | "big", qty: number): number {
  const price = potionPrice(p.level, kind, p.data.wv) * qty;
  if (p.gold < price) throw new GameError(`Не хватает золота: нужно ${price} 🪙`);
  p.gold -= price;
  p.data.potions[kind] += qty;
  return price;
}

export function craftPotion(p: Player, kind: "small" | "big"): void {
  const cfg = kind === "big" ? BALANCE.potionBig : BALANCE.potionSmall;
  if (p.data.mats.herb < cfg.herbs) throw new GameError(`Нужно ${cfg.herbs} 🌿 трав (есть ${p.data.mats.herb}).`);
  const fee = brewPrice(p.level, kind);
  if (p.gold < fee) throw new GameError(`Нужно ${fmtN(fee)} 🪙 за работу алхимика.`);
  p.data.mats.herb -= cfg.herbs;
  p.gold -= fee;
  p.data.potions[kind]++;
  bump(p, "craft");
}

export function shopGearPrice(level: number): number {
  return 40 + level * SHOP_GEAR_PRICE_PER_LEVEL + 22 * Math.max(0, level - 10);
}

export function buyGear(p: Player, slot: Slot, rng: Rng): Item {
  const price = shopGearPrice(p.level);
  if (p.gold < price) throw new GameError(`Не хватает золота: нужно ${price} 🪙`);
  if (p.data.inv.length >= invMax(p)) throw new GameError("Сумка полна - продайте лишнее.");
  p.gold -= price;
  const it = makeItem(p, rng, slot, p.level, tierForLevel(p.level), 0, "own");
  p.data.inv.push(it);
  return it;
}

/** Заточка за золото: цена и шанс на следующий уровень; при неудаче - откат (drop уровней, drop2 - шанс отката на два). */
export function forgeCost(it: Item): { gold: number; chance: number; drop: number; drop2: number } {
  const n = it.up + 1;
  if (it.up >= BALANCE.forgeSoft) {
    // мастерская заточка: дорого и редко удаётся, зато неудача ничего не портит
    const m = BALANCE.forgeMaster, i = Math.min(it.up - BALANCE.forgeSoft, m.k.length - 1);
    return { gold: m.k[i] * (60 + 20 * it.ilvl), chance: m.chance[i], drop: 0, drop2: 0 };
  }
  return {
    // не дешевле прибавки к цене продажи: точить на продажу невыгодно
    gold: Math.max(
      Math.round(40 * n * Math.max(1, it.tier) * (1 + it.rarity * 0.3)),
      Math.round(0.3 * n * (4 + 3 * it.ilvl) * RARITIES[it.rarity].mult),
    ),
    chance: GEAR.forgeChance[n - 1] ?? GEAR.forgeChance[GEAR.forgeChance.length - 1],
    drop: it.up >= 3 ? 1 : 0,
    drop2: it.up >= 7 ? GEAR.forgeDrop2 : 0,
  };
}

/** Открыта ли мастерская заточка (+11 и выше). */
export const canMaster = (p: Player) => p.level >= BALANCE.forgeMaster.level || !!p.data.rb;

export function forge(p: Player, slot: Slot, rng: Rng): { ok: boolean; item: Item; lost: number } {
  const it = p.data.eq[slot];
  if (!it) throw new GameError("В этом слоте ничего не надето.");
  if (it.up >= BALANCE.forgeMax) throw new GameError(`Предмет уже заточен до +${BALANCE.forgeMax}.`);
  if (it.up >= BALANCE.forgeSoft && !canMaster(p)) throw new GameError(`Заточка выше +${BALANCE.forgeSoft} открывается с ${BALANCE.forgeMaster.level} уровня героя.`);
  const c = forgeCost(it);
  if (p.gold < c.gold) throw new GameError(`Нужно ${c.gold} 🪙 кузнецу.`);
  p.gold -= c.gold;
  // точильный камень мастера: один удар с лучшим шансом и без отката
  if (p.data.whet) {
    delete p.data.whet;
    c.chance = Math.min(1, c.chance * 1.25);
    c.drop = 0;
  }
  const ok = rng() < c.chance;
  let lost = 0;
  if (ok) it.up++;
  else if (c.drop) {
    lost = c.drop2 && rng() < c.drop2 ? 2 : 1;
    it.up = Math.max(0, it.up - lost);
  }
  bump(p, "forge");
  if (ok) bump(p, "forgeOk");
  return { ok, item: it, lost };
}

/** Сколько золота в среднем уйдёт, чтобы довести вещь до +to (с учётом откатов). */
export function forgeExpect(it: Item, to: number): number {
  const e: number[] = [];
  for (let u = 0; u < to; u++) {
    const c = forgeCost({ ...it, up: u }), one = e[u - 1] ?? 0, two = one + (e[u - 2] ?? 0);
    e.push((c.gold + (1 - c.chance) * (c.drop ? (1 - c.drop2) * one + c.drop2 * two : 0)) / c.chance);
  }
  return Math.round(e.slice(it.up).reduce((a, x) => a + x, 0));
}

export const FORGE_RUN = { max: 200, targets: [3, 5, 7, 10, 12, 15] };
/** Точить, пока не выйдет +to: не дороже limit и не дольше FORGE_RUN.max ударов. */
export function forgeTo(p: Player, slot: Slot, to: number, limit: number, rng: Rng) {
  const from = p.data.eq[slot]?.up ?? 0, it0 = p.data.eq[slot];
  if (!it0) throw new GameError("В этом слоте ничего не надето.");
  if (!FORGE_RUN.targets.includes(to) || to <= from) throw new GameError("Вещь уже заточена не слабее.");
  if (!(limit > 0)) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
  let spent = 0, hits = 0, top = from;
  while (it0.up < to && hits < FORGE_RUN.max) {
    const c = forgeCost(it0).gold;
    if (hits && (spent + c > limit || p.gold < c)) break;
    if (c > limit) throw new GameError(`Один удар стоит ${c} 🪙: это больше предела.`);
    forge(p, slot, rng);
    spent += c;
    hits++;
    top = Math.max(top, it0.up);
  }
  return { item: it0, from, spent, hits, top, done: it0.up >= to };
}

/** Перенос заточки: новая вещь того же места получает заточку надетой минус два, старая рассыпается. */
export const MOVE_UP = { loss: 2, ore: 10, stone: 1 };
export function canMoveUp(p: Player, it: Item): number {
  const worn = p.data.eq[it.slot];
  const up = Math.min(BALANCE.forgeMax, (worn?.up ?? 0) - MOVE_UP.loss);
  return worn && !worn.lw && worn.id !== it.id && up > it.up && p.level >= itemRequiredLevel(it) ? up : 0;
}
export function moveUp(p: Player, id: number): { item: Item; old: Item } {
  if (p.data.battle) throw new GameError("Сначала закончите бой.");
  const i = p.data.inv.findIndex((x) => x.id === id), it = p.data.inv[i];
  if (!it) throw new GameError("Предмета уже нет в сумке.");
  if (p.data.eq[it.slot]?.lw) throw new GameError("Легендарное оружие не рассыплется ради другого.");
  const up = canMoveUp(p, it);
  if (!up) throw new GameError("Переносить нечего: надетая вещь заточена слишком слабо.");
  if (p.data.mats.ore < MOVE_UP.ore || (p.data.mats.stone ?? 0) < MOVE_UP.stone) throw new GameError(`Нужно ${MOVE_UP.ore} ⛏ и ${MOVE_UP.stone} 🔮.`);
  p.data.mats.ore -= MOVE_UP.ore;
  p.data.mats.stone = (p.data.mats.stone ?? 0) - MOVE_UP.stone;
  const old = p.data.eq[it.slot]!;
  it.up = up;
  p.data.inv.splice(i, 1);
  p.data.eq[it.slot] = it;
  p.data.hp = Math.min(p.data.hp, stats(p).maxHp);
  return { item: it, old };
}

/** Купить расходник боя (метательный нож, свиток). */
export function buyCons(p: Player, kind: ConsKind): number {
  const c = CONSUMABLES[kind];
  if (!c) throw new GameError("Нет такого товара.");
  const have = p.data.cons?.[kind] ?? 0;
  if (have >= c.max) throw new GameError(`С собой - не больше ${c.max}. Сначала потратьте в бою.`);
  const price = c.price(p.level);
  if (p.gold < price) throw new GameError(`Не хватает золота: нужно ${price} 🪙`);
  p.gold -= price;
  p.data.cons = { ...(p.data.cons ?? {}), [kind]: have + 1 };
  return price;
}

/** Генератор случайных чисел из числа (товар дня одинаков весь день). */
export function seeded(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Товар дня: оружие, броня и аксессуар (вторая рука, перчатки, обувь или амулет). Редкость до редкой. */
export function shopStock(p: Player, day: string): { item: Item; price: number }[] {
  let h = p.id | 0;
  for (const ch of day) h = (Math.imul(h, 31) + ch.charCodeAt(0)) | 0;
  const rng = seeded(h);
  const acc: Slot[] = ["offhand", "gloves", "boots", "amulet"];
  const slots: Slot[] = ["weapon", "armor", acc[randInt(rng, 0, acc.length - 1)]];
  const rest = (x: Slot) => acc[(acc.indexOf(x) + 1) % acc.length];
  slots.push(rest(slots[2]), "weapon"); // пятая - запасная для новичков
  const w = GEAR.stock.weights;
  const fake: Player = { ...p, data: { ...p.data, nextItemId: 0 } };
  const out = slots.map((slot) => {
    let x = rng() * w.reduce((a, b) => a + b, 0), rarity = 0;
    while ((x -= w[rarity]) >= 0 && rarity < w.length - 1) rarity++;
    const item = makeItem(fake, rng, slot, p.level, tierForLevel(p.level), rarity);
    return { item, price: Math.round(shopGearPrice(p.level) * GEAR.stock.priceMult[rarity]) };
  });
  // опытным - часть именного комплекта, каждый день другая
  if (p.level >= NAMED.level) {
    const sets = Object.keys(NAMED_SETS).filter((s) => NAMED_SETS[s].for.includes(p.cls));
    const item = makeItem(fake, rng, SLOTS[randInt(rng, 0, SLOTS.length - 1)], p.level, tierForLevel(p.level), 2, "own");
    out[4] = { item: named(item, sets[randInt(rng, 0, sets.length - 1)]), price: Math.round(shopGearPrice(p.level) * GEAR.stock.named) };
  }
  return out;
}

export function buyStock(p: Player, day: string, idx: number): Item {
  const offer = shopStock(p, day)[idx];
  if (!offer) throw new GameError("Нет такого товара.");
  const st = p.data.stk?.d === day ? p.data.stk : { d: day, b: [] };
  if (st.b.includes(idx)) throw new GameError("Этот товар уже куплен. Завтра будет новый.");
  if (p.gold < offer.price) throw new GameError(`Не хватает золота: нужно ${fmtN(offer.price)} 🪙`);
  if (p.data.inv.length >= invMax(p)) throw new GameError("Сумка полна - продайте лишнее.");
  p.gold -= offer.price;
  const it = { ...offer.item, id: p.data.nextItemId++ };
  addToInventory(p, it);
  p.data.stk = { d: day, b: [...st.b, idx] };
  return it;
}

function fmtN(n: number): string {
  return n.toLocaleString("ru-RU");
}

export function gearCraftCost(p: Player): { ore: number; gold: number; tier: number } {
  const tier = tierForLevel(p.level);
  return { ore: GEAR_CRAFT.ore(tier), gold: shopGearPrice(p.level) * GEAR_CRAFT.goldMult, tier };
}

/** Цена ковки: обычной вещи или части именного комплекта. */
export function craftCost(p: Player, set?: string): { ore: number; gold: number; stone: number; tier: number } {
  const c = gearCraftCost(p);
  return set ? { ...c, ore: c.ore * NAMED.ore, gold: c.gold * NAMED.gold, stone: NAMED.stone } : { ...c, stone: 0 };
}

/** Выковать вещь из руды: качество не ниже необычного, часть именного комплекта - не ниже редкого. kind - вид на выбор. */
export function craftGear(p: Player, slot: Slot, rng: Rng, kind?: Kind, set?: string): Item {
  if (kind && !kindsFor(slot, p.cls).includes(kind)) throw new GameError("Такое Бран для вашего класса не куёт.");
  if (set && !Object.hasOwn(NAMED_SETS, set)) throw new GameError("Нет такого комплекта.");
  if (set && p.level < NAMED.level) throw new GameError(`Именные вещи куют с ${NAMED.level} уровня.`);
  const c = craftCost(p, set);
  if ((p.data.mats.stone ?? 0) < c.stone) throw new GameError(`Нужно ${c.stone} 🔮 камня перемен (есть ${p.data.mats.stone ?? 0}).`);
  if (p.data.mats.ore < c.ore) throw new GameError(`Нужно ${c.ore} ⛏ руды (есть ${p.data.mats.ore}).`);
  if (p.gold < c.gold) throw new GameError(`Нужно ${c.gold} 🪙 кузнецу.`);
  if (p.data.inv.length >= invMax(p)) throw new GameError("Сумка полна - продайте лишнее.");
  p.data.mats.ore -= c.ore;
  p.gold -= c.gold;
  if (c.stone) p.data.mats.stone = p.data.mats.stone! - c.stone;
  const it = makeItem(p, rng, slot, p.level, c.tier, rollRarity(rng, set ? 2 : 1, p.level), kind ?? "own");
  if (set) named(it, set);
  addToInventory(p, it);
  bump(p, "gearCraft");
  return it;
}

// ---------- промыслы ----------

export function startGather(p: Player, kind: GatherKind, hoursIdx: number, now: number): void {
  if (p.data.gather) throw new GameError("Вы уже на промысле - заберите добычу.");
  const h = GATHER_HOURS[hoursIdx];
  if (h === undefined) throw new GameError("Такого срока нет. Выберите из предложенных.");
  p.data.gather = { kind, start: now, end: now + Math.round(h * (1 - horseGather(p.data)) * 60) * MIN, h };
}

export function gatherYield(p: Player, kind: GatherKind, hours: number): number {
  return Math.max(1, Math.round(GATHER[kind].perHour * hours * (1 + p.level * 0.04) * (worldFx(p.data.wv).gather ?? 1)));
}

export function claimGather(p: Player, now: number): { kind: GatherKind; amount: number; xp: number; levelUps: number } {
  const g = p.data.gather;
  if (!g) throw new GameError("Вы не на промысле.");
  if (now < g.end) {
    const left = Math.ceil((g.end - now) / MIN);
    throw new GameError(`Ещё ${left} мин. до конца промысла.`);
  }
  const hours = g.h ?? (g.end - g.start) / (60 * MIN);
  const amount = Math.round(gatherYield(p, g.kind, hours) * focusK("gather", now));
  p.data.mats[g.kind] += amount;
  p.data.gather = null;
  bump(p, "gather");
  const xp = Math.round(hours * (8 + p.level * 2));
  const levelUps = addXp(p, xp);
  return { kind: g.kind, amount, xp, levelUps };
}

// ---------- ежедневная награда ----------

export function claimDaily(p: Player, now: number): { gold: number; gems: number; streak: number; energy: boolean } {
  const d = p.data.daily ?? { last: 0, streak: 0 };
  const DAY = 24 * 60 * MIN;
  if (now - d.last < 20 * 60 * MIN) {
    const left = Math.ceil((d.last + 20 * 60 * MIN - now) / (60 * MIN));
    throw new GameError(`Летописец уже вручил дар. Приходите через ~${left} ч.`);
  }
  const streak = now - d.last < 2 * DAY ? Math.min(d.streak + 1, 7) : 1;
  const gold = 40 * streak + p.level * 15;
  const gems = streak === 7 ? 3 : 0;
  p.gold += gold;
  p.gems += gems;
  const energy = streak === 7;
  if (energy) p.data.energy = Math.max(p.data.energy, BALANCE.energyMax);
  p.data.daily = { last: now, streak: streak === 7 ? 0 : streak };
  return { gold, gems, streak, energy };
}

export function refillEnergy(p: Player, now: number): void {
  if (p.data.energy >= BALANCE.energyMax) throw new GameError("Энергия и так полная.");
  if (p.gems < BALANCE.energyRefillGems) throw new GameError(`Нужно ${BALANCE.energyRefillGems} 💎`);
  p.gems -= BALANCE.energyRefillGems;
  p.data.energy = BALANCE.energyMax;
  p.data.enTs = now;
}

// ---------- таверна ----------

export function dice(p: Player, stake: number, rng: Rng): { me: [number, number]; foe: [number, number]; delta: number } {
  if (!Number.isInteger(stake) || stake < BALANCE.diceMin) throw new GameError(`Ставка - от ${BALANCE.diceMin} 🪙`);
  if (stake > BALANCE.diceMax && !free(p)) throw new GameError(`Ставка - не больше ${BALANCE.diceMax} 🪙`);
  if (p.gold < stake) throw new GameError("Столько золота у вас нет.");
  const me: [number, number] = [randInt(rng, 1, 6), randInt(rng, 1, 6)];
  const foe: [number, number] = [randInt(rng, 1, 6), randInt(rng, 1, 6)];
  const a = me[0] + me[1], b = foe[0] + foe[1];
  const delta = a > b ? stake : a < b ? -stake : 0;
  p.gold += delta;
  bump(p, "dice");
  if (delta > 0) bump(p, "diceWin");
  return { me, foe, delta };
}

// ---------- дуэль ----------

/** Тактики арены: каждая бьёт предыдущую по кругу (оборона гасит натиск, хитрость обходит оборону, натиск ломает хитрость). */
export const STANCES = [
  { e: "⚔", n: "Натиск", t: "ломает хитрость" }, { e: "🛡", n: "Оборона", t: "гасит натиск" }, { e: "🎭", n: "Хитрость", t: "обходит оборону" },
] as const;
export const STANCE = { edge: 0.15, keep: 0.6 };
const STANCE_OF: Record<ClassId, number> = { warrior: 0, berserk: 0, mage: 0, paladin: 1, druid: 1, ranger: 2, rogue: 2, necro: 2 };
/** Чем герой обычно начинает: последняя выбранная тактика, а до первого боя - по классу. */
export const stanceHabit = (p: Player): number => p.data.at ?? STANCE_OF[p.cls];
/** 1 - первая тактика лучше, -1 - хуже, 0 - равны. */
export const stanceEdge = (a: number, b: number): number => a === b ? 0 : (a - b + 3) % 3 === 1 ? 1 : -1;
/** Соперник чаще верен привычке, но не всегда. */
export function stancePick(p: Player, rng: Rng): number {
  const h = stanceHabit(p);
  return rng() < STANCE.keep ? h : (h + 1 + Math.floor(rng() * 2)) % 3;
}

/** k - множители силы ударов (тактики арены). */
export function duelSim(a: Player, b: Player, rng: Rng, k: [number, number] = [1, 1]): { winner: 0 | 1; log: string[] } {
  const P = [a, b];
  const st = [stats(a), stats(b)];
  const hp = [st[0].maxHp, st[1].maxHp];
  // умение готово не сразу: первый ход - обычный удар
  const cd = P.map((p) => loadout(p).map((_, i) => 1 + i * 2)), mark: (El | undefined)[] = [undefined, undefined];
  const weak = [false, false];
  const log: string[] = [];
  const say = (t: string) => { if (log.length < 40) log.push(t); };
  let turn = rng() < 0.5 ? 0 : 1;
  for (let round = 0; round < 80; round++) {
    const me = turn, foe = 1 - turn;
    turn = foe;
    const mult = (weak[me] ? 0.5 : 1) * k[me];
    weak[me] = false;
    const my = { ...st[me], atk: st[me].atk * mult, matk: st[me].matk * mult };
    // из готовых умений - то, что даёт связку, иначе первое
    const ready = cd[me].flatMap((n, i) => n === 0 ? [i] : []), slot = ready.find((i) => comboOf(mark[foe], skillEl(P[me], i))) ?? ready[0];
    if (rng() * 100 < st[foe].dodge) {
      say(`💨 ${P[foe].name} уклоняется`);
    } else if (slot !== undefined) {
      cd[me] = cd[me].map((n, i) => i === slot ? skillCooldown(P[me], slot) : Math.max(0, n - 1));
      const el = skillEl(P[me], slot), mix = comboOf(mark[foe], el);
      const sk = castSkill(P[me], slot, my, st[foe], hp[me], rng, mix?.x, Math.max(0, hp[foe]) / st[foe].maxHp);
      mark[foe] = mix ? undefined : el;
      if (mix) {
        say(`🔗 ${P[me].name}: связка «${mix.n}»!`);
        if (mix.heal) sk.heal += Math.round(st[me].maxHp * mix.heal);
        if (mix.stun || mix.weak) sk.weak = true;
      }
      hp[foe] -= sk.dmg;
      if (sk.heal) hp[me] = Math.min(st[me].maxHp, hp[me] + sk.heal);
      // в дуэли оглушение не отнимает ход, а ослабляет следующий удар (иначе Воин слишком силён)
      if (sk.stun || sk.weak) weak[foe] = true;
      say(`${P[me].name} - ${sk.text}`);
    } else {
      cd[me] = cd[me].map((n) => Math.max(0, n - 1));
      const crit = rng() * 100 < st[me].crit;
      const dmg = mixDamage(my, st[foe], rng, crit ? critK(my) : 1);
      hp[foe] -= dmg;
      say(`${crit ? "⚡" : "🗡"} ${P[me].name}: −${dmg}`);
    }
    if (hp[foe] > 0 && rng() * 100 < st[me].haste) {
      const dmg = mixDamage(my, st[foe], rng);
      hp[foe] -= dmg;
      say(`⏩ ${P[me].name}, второй ход: −${dmg}`);
    }
    if (hp[foe] <= 0) return { winner: me as 0 | 1, log };
  }
  // затянулось - побеждает тот, у кого больше доля здоровья
  return { winner: hp[0] / st[0].maxHp >= hp[1] / st[1].maxHp ? 0 : 1, log };
}

export function guildBonus(level: number | null | undefined): number {
  if (!level || level < 2) return 0;
  return (level - 1) * BALANCE.guildBonusPerLevel;
}
