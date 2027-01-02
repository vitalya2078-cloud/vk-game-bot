// Доступ к базе: все операции - SQL-функции g_* (см. supabase/migrations).
// В бою используется supabase.rpc, в тестах - PGlite с той же схемой.

import { AsyncLocalStorage } from "node:async_hooks";
import type { Me as Biz } from "./delo.ts";
import type { Me, MeRow } from "./dosug.ts";
import type { LinkRow, LinkState } from "./duels.ts";
import type { WarState } from "./war.ts";
import type { PetRow, PetState } from "./chatpet.ts";
import type { RaceState } from "./chatrace.ts";
import { Caravan, CV, GoodsState, PF, SiegeState } from "./trakt.ts";
import type { GoldReport } from "./goldstat.ts";
import { AUC } from "./auction.ts";
import type { AucLot } from "./auction.ts";
import type { Family } from "./bonds.ts";
import type { BuildKey, LandHit, LandRow, TableRow, WeekReport } from "./chatlife.ts";
import type { AutoRun } from "./auto.ts";
import type { PromoRow } from "./promo.ts";
import type { Union, WorldChat } from "./union.ts";
import type { BankRow, Res } from "./bank.ts";
import type { UEvent } from "./uevents.ts";
import type { DigRow, HuntRow, RaidRow } from "./chatgames.ts";
import type { Item, Player, PlayerData } from "./engine.ts";
import { BALANCE, type ClassId } from "./content.ts";
import type { HallGuild, HallHero } from "./hall.ts";

export type Rpc = ((fn: string, args: Record<string, unknown>) => Promise<any>) & {
  /** несколько чтений одним запросом: ответы в том же порядке */
  many?: (calls: [fn: string, args: Record<string, unknown>][]) => Promise<any[]>;
};

const FN_RE = /^[gct]_[a-z_]+$/;
const ARG_RE = /^p_[a-z_]+$/;

function literal(v: unknown): string {
  if (v === null || v === undefined) return "null";
  if (typeof v === "boolean") return v ? "true" : "false";
  if (typeof v === "number") {
    if (!Number.isFinite(v)) throw new Error("bad number");
    return Number.isInteger(v) ? String(v) : `${v}::numeric`;
  }
  if (typeof v === "bigint") return v.toString();
  const text = typeof v === "object" ? JSON.stringify(v) : String(v);
  if (text.includes("\u0000")) throw new Error("NUL in text");
  // standard_conforming_strings = on: внутри '...' экранируется только апостроф
  const q = `'${text.replace(/'/g, "''")}'`;
  return typeof v === "object" ? `${q}::jsonb` : q;
}

/**
 * Собирает вызов SQL-функции схемы eltar: select eltar.fn(p_a => 1, p_b => 'x') as r.
 * Значения встраиваются литералами без типа - Postgres сам подбирает типы по сигнатуре функции
 * (у параметров драйвера тип иногда «text», и тогда вызов не находит функцию с bigint).
 * Имена функций и аргументов проверяются по шаблону, строки экранируются.
 */
/** Мир бота: eltar - ВКонтакте, eltar_tg - Телеграм. Устройство одно, люди и данные разные. */
export type World = "eltar" | "eltar_tg";
export function buildCall(fn: string, args: Record<string, unknown>, world: World = "eltar"): string {
  return `select ${callOf(fn, args, world)} as r`;
}
function callOf(fn: string, args: Record<string, unknown>, world: World): string {
  if (!FN_RE.test(fn)) throw new Error(`bad function name ${fn}`);
  const list = Object.entries(args).map(([k, v]) => {
    if (!ARG_RE.test(k)) throw new Error(`bad arg ${k}`);
    return `${k} => ${literal(v)}`;
  });
  return `${world}.${fn}(${list.join(", ")})`;
}

/** Rpc поверх любого исполнителя SQL, возвращающего строки. */
export function sqlRpc(exec: (sql: string) => Promise<{ r: unknown }[]>, world: World = "eltar"): Rpc {
  const one: Rpc = async (fn, args) => {
    const rows = await exec(buildCall(fn, args, world));
    return rows[0]?.r ?? null;
  };
  // jsonb_build_array сохраняет место каждого ответа; пустой ответ - null
  one.many = async (calls) => ((await exec(`select jsonb_build_array(${calls.map(([fn, args]) => callOf(fn, args, world)).join(", ")}) as r`))[0]?.r ?? []) as unknown[];
  return one;
}

const iso = (t: number) => new Date(t).toISOString();
/** Сколько мест в гильдии: для функций базы. */
const CAPS = { p_cap: BALANCE.guildBaseCap, p_cap_lvl: BALANCE.guildCapPerLevel };

export interface ClubRow { club: number; name: string; pts: number; men: number; rank: number }

export class DbError extends Error {
  constructor(public code: string) {
    super(code);
  }
}

export interface TopRow {
  id: number; num?: number; name: string; cls: ClassId; level: number; gold: number; pvp: number;
  arena?: number; sp?: number; title?: string | null;
  /** рекорд Испытания (волн) */
  trb?: number;
}
export type TopBy = "level" | "gold" | "pvp" | "arena" | "season" | "trial";
export interface WbState {
  id: number; key: string; name: string; max_hp: number; hp: number; started_at: string; ends_at: string;
  ended_at: string | null; killed: boolean; killer: number | null; active: boolean; fighters: number;
  top: { id: number; name: string; dmg: number }[]; my_dmg: number; my_hits: number; my_rank: number;
}
export interface WbHist {
  id: number; key: string; name: string; max_hp: number; hp: number; started_at: string; ends_at: string; ended_at: string | null;
  killed: boolean; killer: number | null; killer_name: string | null; killer_num: number | null; fighters: number; hits: number; my_rank: number | null;
}
export interface WbRow {
  id: number; place: number; dmg: number; hits: number; reward: (WbReward & { itemName?: string; itemSold?: number; petGot?: boolean }) | null;
  claimed: boolean; name?: string; num: number | null; cls?: string; level: number;
}
export interface WbDetail extends Omit<WbHist, "my_rank"> { dmg: number; rows: WbRow[]; me: WbRow | null }
export interface WbReward { gold: number; xp: number; gems: number; item?: boolean; pet?: boolean; rank: number; share: number; killer?: boolean; killed: boolean; toys?: number; title?: string }
export interface Party { id: number; peer_id: number; kind: "dungeon" | "tour" | "raid"; leader: number; members: number[]; fee: number; status: string }
export interface DonorRow {
  vk_id: number; amount: number; tier: number; active: boolean; cancelled: boolean;
  until: string | null; chest_total: number; payments: number; total: number;
  /** выплаты по дням: id, кристаллы, начало, за сколько дней */
  grants: { id: number; amount: number; start: string; days: number }[];
  /** последняя выплата, уже выданная герою этого аккаунта */
  credited: number;
}
export interface TreasuryState {
  gold: number; feeToday: number; feeTotal: number; sendsToday: number;
  log: { kind: string; amount: number; player: number | null; name: string | null; at: string }[];
}
export interface Lot { id: number; seller: number; name: string; item: Item; price: number }
export interface GuildRow { id: number; name: string; leader: number; treasury: number; level: number; peer_id?: number | null; mode?: "open" | "ask" }
export interface GuildInfo extends GuildRow {
  members_count: number;
  power: number;
  members: { id: number; name: string; level: number; cls: ClassId }[];
}
export interface ChatMember {
  user_id: number; msgs: number; rep: number; warns: number; role: number; banned: boolean;
  muted_until: string | null; first_seen: string | null; partner: number | null; since: string | null; rank_msgs: number;
  last_msg_at?: string | null;
  /** бан на срок, причина и кто забанил; профиль участника в беседе */
  ban_until?: string | null; ban_reason?: string | null; ban_by?: number | null;
  invited_by?: number | null; nick?: string | null; about?: string | null; awards?: Award[];
  /** иммунитет, значок, «не оповещать», игнор ботом, особые доступы, день рождения, когда вышел */
  ext?: MemberExt;
}
/** n - название, d - степень 1-8, by - кто вручил, w - за что, un - до какого времени */
export interface Award { n: string; at: string; d?: number; by?: number; w?: string; un?: string; /** метка переноса */ mv?: string }
/** Предложение на проверку владельцу: действие, картинка, витрина. */
export interface Offer { id: number; kind: "act" | "pic" | "show"; word: string; body: Record<string, unknown>; peer_id: number; by_id: number; state: string }
export interface KinRow { par: number[]; kid: number[]; gp: number[]; gk: number[]; sib: number[] }
export interface MemberExt {
  /** «не трогать меня»: все, от кого, что именно; линейка из шуток 18+ (guests.ts) */
  nt?: { all?: 1; u?: number[]; w?: string[] }; pn?: { n: number; at: number }; br?: { n: number; at: number };
  /** шуточная свадьба на день */
  dw?: { u: number; at: number };
  /** админу уже объяснили в личке, как наказывать с любой причиной */
  ph?: boolean;
  /** роли в беседе (person.ts) */
  rl?: string[]; no18?: boolean; motto?: string; ttl?: string;
  /** записки без подписи: до какого времени закрыты и сколько за день */
  wb?: number; wd?: { d: string; n: number };
  /** мои фразы не запоминать */
  hush?: boolean;
  /** новая страница проверена админом */
  npk?: boolean;
  immune?: number; badge?: string; quiet?: boolean; ignore_until?: string; allow?: string[]; deny?: string[];
  bd?: string; left_at?: string; /** дата призыва и имя: «2026-11-01|Илья» (handy.ts) */ dmb?: string;
  /** год рождения, если назвали; ng - общую анкету в этой беседе не показывать */
  /** анкета скрыта от других в этой беседе */
  ah?: boolean;
  by?: number; ng?: boolean;
  /** новичок: когда вошёл и ещё молчит, когда предупредили; до какого времени ждём анкету */
  jn?: string; jw?: string; aw?: string;
  /** ждём возраст голосовым с этого времени («!» в начале - уже напомнили); голосовое пришло, админ ещё не решил */
  /** когда объяснили, почему удалено */ dt?: number;
  /** ранг в боте, который создатель дал админу ВК; 5 - доверенному человеку */ ar?: number;
  /** ждём анкету новичка: «сколько напомнили|когда вошёл или напомнили» */ aq?: string;
  ag?: string; /** возраст назван, решают админы: метка вопроса */ av?: string | boolean; /** напомнили про кнопку капчи */ cp?: boolean;
}
/** Доп. настройки беседы: алиасы, отключённые команды, запретные слова, названия рангов, привязки, переписка. */
export interface PersonCard { about?: string; nick?: string; motto?: string; bd?: string; by?: number }
export interface RpRow { id: number; word: string; emoji: string; body: string; hot: boolean; off: boolean; author: number }
export interface RpTop { n: number; acts: { act: string; n: number }[]; who: { id: number; n: number }[]; got: { id: number; n: number }[]; pairs: { a: number; b: number; n: number }[] }
/** Строка чужого списка при переезде: срок в минутах, число варнов или ранг, причина, прозвище. */
export interface MoveRow { id: number; n?: number; min?: number; why?: string; nick?: string }
export interface UnionGuard {
  id: number; name: string; owner: number; staff: number[]; on: number[];
  bans: { id: number; why: string | null; until: string | null }[];
}
export type NpAct = "t" | "m" | "k";
export interface ChatExt {
  /** публичная ссылка беседы для «топа бесед», её задаёт админ */
  pl?: string | null;
  aliases?: Record<string, string>; off?: string[]; words?: { w: string; x?: boolean }[];
  /** бота сюда добавил человек из чёрного списка, а выйти не дали: молчим */
  shut?: 1 | null;
  /** какие события модерации человек не хочет получать в личку */
  lq?: Record<string, string[]>;
  rnames?: Record<string, string>; linked?: number[]; letters?: boolean; lblock?: number[]; lts?: number;
  /** пульт ждёт текст от участника u (приветствие, правила, слово…) */
  inp?: { u: number; k: string; at: number };
  /** идёт игра в слова, идёт «Угадай слово»; слать ли итоги недели; версия нижней клавиатуры */
  wg?: number; fg?: number; /** открыт вопрос викторины */ vq?: number;
  /** викторина командами: r, b - кто в красных и синих, s - очки команд, on - игра идёт */
  vqt?: { r: number[]; b: number[]; s: { r: number; b: number }; on?: 1 } | null; cr?: number; pg?: number; qd?: boolean; bdg?: boolean; weekly?: boolean; kb?: number;
  /** срок тихим новичкам: дней и когда включили; карточка при входе */
  nk?: { d: number; at: string }; card?: boolean;
  /** вопрос на скорость раз в столько сообщений; false - без полки музыки, без картинок из фото, без картинок к РП; беседа на витрине; кто-то просил не трогать */
  /** болтливый Эль говорит раз в столько сообщений; идёт «Найди дома» */
  say?: number; fd?: number;
  /** идёт марафон; начинать его могут все; срок брака в днях */
  /** новые страницы: моложе d дней; t - сказать админам, m - мут до решения, k - исключить */
  np?: { d: number; a: NpAct };
  /** сколько человек в день может позвать один участник без ранга */
  il?: number;
  /** создатель беседы, если он в ней */
  own?: number;
  /** false - удалять молча, без причины */
  dw?: boolean;
  /** анкета новичка обязательна: n напоминаний, потом исключаю (k) или зову админов; at - с какого времени */
  aq?: { n: number; k?: 1; at: string };
  /** false - без снежков; false - без общих интересов по четвергам */
  snow?: boolean; pal?: boolean;
  /** идёт «Сцена» */
  sc?: number;
  mr?: number; mra?: boolean; mt?: number;
  qq?: number; mus?: boolean; mem?: boolean; stk?: boolean; rpic?: boolean; show?: boolean; nt?: boolean;
  /** false - администратор выключил РП-действия 18+ */
  rp18?: boolean;
  /** свои РП-команды создают все; под действиями нет кнопок */
  rpall?: boolean; rpnk?: boolean;
  /** внизу полный набор игровых кнопок; кто добавил бота */
  kbAll?: boolean; inv?: number;
  /** первая настройка: wait - ждём права (at - с какого времени, n - когда проверить), ok - права были, out - бота убрали; back - права уже были раньше */
  su?: { s: "wait" | "ok" | "out"; at?: number; n?: number; back?: 1 };
  /** записки без подписи включены; не сообщать об уровнях и бинго */
  anon?: boolean; lv?: boolean; bg?: boolean; dl?: boolean; /** приветы (greet.ts): false - выключены */ gh?: boolean; /** нейросеть: выключена админом; предупреждали ли беседу */ ai?: boolean; ait?: boolean;
  /** антирейд: входов за минуту; действуют общие баны союза; срок новых варнов в минутах; рядом другой чат-менеджер */
  raid?: number; ub?: string; wmin?: number; quiet?: boolean; /** false - на простые слова отвечать только с «Эль» */ loose?: boolean; /** про обращение по имени уже рассказал */ told?: boolean;
  /** false - новичков не встречаем, с вышедшими не прощаемся; свой текст прощания; админу уже рассказали; что входит в роли */
  hi?: boolean; bye?: boolean; bt?: string; hh?: boolean; roles?: Record<string, string[]>;
  /** репутация: 0 - выключена, 2 - без ограничений, нет - обычная */
  rep?: 0 | 2;
  /** свои роли беседы и свои имена обычных: значок и название */
  ro?: Record<string, { b: string; n: string }>;
  /** лимиты команд; запреты ссылок (сайты, группы, беседы); свой знак и имя бота; когда смотрели график онлайна */
  /** бот наказывает сам: варн или мут за ссылку, мат, слово; порог и мут за флуд; ступени варнов; false - без обжалования */
  act?: { l?: "w" | "m"; m?: "w" | "m"; w?: "w" | "m" }; fl?: { n: number; m: number }; ld?: string[]; apl?: boolean;
  /** возраст новичка: часов, исключать ли, только голосовым ли; чистка молчунов: раз в d дней, отсчёт, когда предупредили; кнопок внизу нет; бота убрали */
  age?: { h: number; k?: number; v?: number }; sl?: { d: number; at: string; w?: string }; kbNo?: boolean; gone?: boolean;
  lim?: Record<string, { n?: number; g?: number }>; lb?: { s?: 1; g?: 1; c?: 1 }; rpb?: boolean; pfx?: string; nm?: string; onl?: string;
}
export interface Appeal { id: number; peer_id: number; user_id: number; by_id: number; kind: "mute" | "warn" | "kick" | "ban"; why: string; body: string | null; state: string }
export interface Ttt { id: number; peer_id: number; x: number; o: number; board: string; turn: number; status: string; winner: number | null }
export interface ChatListRow {
  user_id: number; role: number; msgs: number; first_seen: string | null; last_msg_at: string | null;
  ban_until: string | null; ban_reason: string | null; ban_by: number | null; muted_until: string | null;
}
export interface BondRow { peer_id: number; a: number; b: number; xp: number; love: string | null; mad?: number | null; mad_at?: string | null }
export interface ChatPoll {
  id: number; peer_id: number; author: number; kind: "poll" | "kick"; question: string; options: string[];
  votes: Record<string, number>; target: number | null; need: number | null; closed: boolean; created_at: string;
}
export interface ChatReminder { id: number; peer_id: number; user_id: number; at: string; body: string }
export interface ChatRow {
  peer_id: number; welcome: string | null; rules: string | null; antilink: boolean; warn_limit: number;
  antimat?: boolean; antiflood?: boolean; captcha?: boolean;
  admins: number[]; admins_fresh: boolean; bot_admin: boolean;
  /** название из ВК, когда обновлено; скрыта ли беседа из рейтинга */
  title?: string | null; title_ts?: string | null; hidden?: boolean; /** когда бот появился в беседе */ created_at?: string;
  /** минимальный ранг для команд, антиботы, автокик вышедших, есть ли триггеры */
  access?: Record<string, number>; antibots?: boolean; leave_kick?: boolean; trig_n?: number;
  ext?: ChatExt;
  /** застава: опыт и отбитые набеги */
  fort_xp?: number; raids_won?: number;
  /** постройки заставы: ключ → уровень */
  build?: Partial<Record<BuildKey, number>>;
}
export interface ChatRatingRow {
  peer_id: number; title: string | null; title_ts: string | null;
  msgs: number; active: number; heroes: number; score: number; place: number;
}
export interface ChatRating { total: number; list: ChatRatingRow[]; me: ChatRatingRow | null; hidden: boolean }
export interface ChatTodayRow { peer_id: number; title: string | null; title_ts: string | null; msgs: number; sparks: number; place: number; link?: string | null }
export interface ChatToday { chats: number; msgs: number; list: ChatTodayRow[] }
export interface Duel { id: number; peer_id: number; challenger: number; target: number; stake: number; status: string }

function toPoll(r: any): ChatPoll {
  return {
    ...r, id: Number(r.id), peer_id: Number(r.peer_id), author: Number(r.author), options: r.options ?? [], votes: r.votes ?? {},
    target: r.target == null ? null : Number(r.target), need: r.need == null ? null : Number(r.need),
  };
}

export interface WebRow { p: Player | null; guild: string | null; wb: { active: boolean; my_hits: number } | null; pend: number[]; build: number[]; auto: { unit: "fights" | "min"; left: number } | null; /** когда героя последний раз сохраняли, мс */ seen: number | null }

export function toPlayer(r: any): Player | null {
  if (!r) return null;
  return {
    id: Number(r.id), num: r.num == null ? undefined : Number(r.num), name: r.name, cls: r.cls, level: r.level, xp: r.xp,
    gold: Number(r.gold), gems: r.gems, pvp: r.pvp,
    guild_id: r.guild_id == null ? null : Number(r.guild_id),
    guild_level: r.guild_level ?? null,
    banned: !!r.banned, version: r.version, data: r.data as PlayerData,
  };
}

import type { Retention } from "./retention.ts";
import type { SrcRow } from "./sources.ts";

export interface Builder { id: number; num: number | null; name: string; share: number }
export interface BuildState {
  cur: { id: number; key: string; need_ore: number; need_herb: number; need_gold: number; ore: number; herb: number; gold: number; people: number; my: { ore: number; herb: number; gold: number }; top: Builder[] } | null;
  done: number;
  pend: { id: number; key: string; share: number; rank: number }[];
}
// deno-lint-ignore no-explicit-any
const people = (l: any[]): Builder[] => (l ?? []).map((t) => ({ id: Number(t.id), num: t.num == null ? null : Number(t.num), name: t.name, share: Number(t.share) }));

const KNOWN = /\b([A-Z_]{3,})\b/;

/**
 * Функции базы, которые точно не меняют ни героев, ни гильдии: после них запомненный герой верен.
 * После любой другой память событий стирается целиком. Список сверяет с базой tests/memory.test.ts.
 */
/** pic - готовая картинка; n и i - сколько в списке и какая по счёту. */
export interface QuoteRow { id: number; peer: number; who: number; body: string; at: string; pic: string | null; title: string | null; n?: number; i?: number }
/** Стакан биржи: s - продают, b - покупают, лучшая цена первой. */
export interface ExBook { s: { p: number; n: number }[]; b: { p: number; n: number }[]; last: { p: number; n: number; at: string } | null }
export interface ExMine { o: { id: number; s: "s" | "b"; p: number; n: number; mk: number }[]; t: { s: "s" | "b"; p: number; n: number; at: string }[]; sold: number; got: number }

export const KEEPS: ReadonlySet<string> = new Set([
  "t_in", "t_out", "t_find", "t_move", "t_kb", "t_key", "t_seen", "t_members", "t_btn_put", "t_btn_get", // Телеграм
  "g_player_get", "g_kv_get", "g_kv_set", "g_me_get", "g_bz_get", "g_ex_book", "g_ex_mine", "g_rank", "g_top", "g_wb_state", "g_wb_pending", "g_build_state", "g_media_list", "g_visit", "g_war_add", "g_log_error",
  "c_on_message", "c_chat", "c_member", "c_person", "c_callnames", "c_tpl", "c_tpl_state", "c_spark_get", "c_bond_list", "c_circle_of", "c_user_counts", "c_newcomer",
  "c_card_set", "c_card_get", "c_card_body", "c_card_drop", "c_card_due", "c_card_move",
  "g_dm_use", "c_chest_msg", "c_chest_told", "c_chest_get", "c_league", "c_league_pay", "g_lamp_day", "g_lamp_me",
  "c_pulse", "c_pulse_pet", "c_road_view", "c_road_me", "c_road_list", "c_road_fork", "c_road_pay", "c_road_finish", "c_chest_add", "c_secret_claim", "c_secret_get", "c_pl_due",
]);
/** Сколько верим запомненному герою, мс: ответ ВК иногда идёт секунды, а за это время в другой копии бота многое меняется. */
const TRUST = 3000;

/** Герои, прочитанные за одно событие. Наружу отдаются только копии: экран может менять своего героя как угодно. */
class Memory {
  on = true;
  /** растёт с каждой записью: чтение, начатое до неё, не запоминаем */
  gen = 0;
  private m = new Map<number, { r: unknown; at: number }>();
  get(id: number): Player | null | undefined {
    const x = this.m.get(id);
    return x && Date.now() - x.at < TRUST ? toPlayer(structuredClone(x.r)) : undefined;
  }
  put(id: number, r: unknown): void {
    this.m.set(id, { r: structuredClone(r), at: Date.now() });
  }
  forget(id?: number): void {
    this.gen++;
    if (id === undefined) this.m.clear();
    else this.m.delete(id);
  }
}

export class Store {
  constructor(private rpcRaw: Rpc) {}

  // ---------------- память одного события ----------------

  private events = new AsyncLocalStorage<Memory>();
  private live = new Set<Memory>();
  /**
   * Одно событие (сообщение, нажатие): прочитанный герой помнится до его конца. У каждого события память своя.
   * Вне события и после его конца каждый раз читаем базу.
   */
  async event<T>(fn: () => Promise<T>): Promise<T> {
    if (this.events.getStore()?.on) return fn();
    const m = new Memory();
    this.live.add(m);
    try {
      return await this.events.run(m, fn);
    } finally {
      m.on = false;
      m.forget();
      this.live.delete(m);
    }
  }
  private memory(): Memory | undefined {
    const m = this.events.getStore();
    return m?.on ? m : undefined;
  }
  /** Героя (или кого угодно, если без id) изменили: старое забывают все события этого процесса. */
  private forget(id?: number): void {
    for (const m of this.live) m.forget(id);
  }

  /** Чтения, которые начинаются внутри together, уходят в базу одним запросом. */
  private batch: { fn: string; args: Record<string, unknown>; ok: (v: any) => void; no: (e: unknown) => void }[] | null = null;
  together<T>(start: () => T): T {
    if (this.batch || !this.rpcRaw.many) return start();
    const list = this.batch = [] as NonNullable<Store["batch"]>;
    try {
      return start();
    } finally {
      this.batch = null;
      const apart = () => { for (const x of list) this.rpcRaw(x.fn, x.args).then(x.ok, x.no); };
      if (list.length < 2) apart();
      // не вышло вместе - по одному: это только чтения, повторить их можно
      else this.rpcRaw.many(list.map((x) => [x.fn, x.args])).then((r) => list.forEach((x, i) => x.ok(r[i] ?? null)), apart);
    }
  }

  /** Шаблоны настроек: template.ts. */
  tpl<T>(fn: "c_tpl" | "c_tpl_state" | "c_tpl_apply" | "c_tpl_undo", args: Record<string, unknown>): Promise<T> {
    return this.rpc(fn, args);
  }
  /** Телеграм: номера, кнопки, участники групп (tg.ts). */
  tg<T>(fn: "t_in" | "t_out" | "t_find" | "t_move" | "t_kb" | "t_key" | "t_seen" | "t_members" | "t_btn_put" | "t_btn_get", args: Record<string, unknown>): Promise<T> {
    return this.rpc(fn, args);
  }
  private async rpc(fn: string, args: Record<string, unknown>): Promise<any> {
    const batch = this.batch, writes = !KEEPS.has(fn), who = fn === "g_player_save" ? Number(args.p_id) : undefined;
    if (writes) this.forget(who);
    try {
      if (batch) return await new Promise((ok, no) => batch.push({ fn, args, ok, no }));
      return await this.rpcRaw(fn, args);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      const m = msg.match(KNOWN);
      if (m && m[1] === msg.trim()) throw new DbError(m[1]);
      throw e;
    } finally {
      if (writes) this.forget(who);
    }
  }

  /** fresh - прочитать базу, даже если герой уже запомнен (перед изменением героя - только так). */
  async getPlayer(id: number, fresh = false): Promise<Player | null> {
    const m = this.memory(), known = fresh ? undefined : m?.get(id);
    if (known !== undefined) return known;
    const gen = m?.gen, r = await this.rpc("g_player_get", { p_id: id });
    if (m?.on && m.gen === gen) m.put(id, r);
    return toPlayer(r);
  }

  async createPlayer(id: number, name: string, cls: ClassId, gold: number, data: PlayerData): Promise<Player> {
    return toPlayer(await this.rpc("g_player_create", { p_id: id, p_name: name, p_cls: cls, p_gold: gold, p_data: data }))!;
  }

  // ---------------- герои-боты (npc.ts) ----------------

  async npcCount(): Promise<{ n: number; cv: number; lots: number }> {
    const r = await this.rpc("g_npc_count", {});
    return { n: Number(r.n), cv: Number(r.cv), lots: Number(r.lots) };
  }
  npcPut(p: Player, guild: string | null): Promise<unknown> {
    return this.rpc("g_npc_put", { p_id: p.id, p_num: p.num, p_name: p.name, p_cls: p.cls, p_level: p.level, p_gold: p.gold, p_pvp: p.pvp, p_data: p.data, p_guild: guild });
  }
  /** Кто из этих ботов дольше всех не показывался. */
  async npcNext(limit: number, ids: number[]): Promise<Player[]> {
    return ((await this.rpc("g_npc_pick", { p_ids: ids, p_limit: limit })) ?? []).map(toPlayer);
  }
  npcLots(days: number): Promise<unknown> {
    return this.rpc("g_npc_lots", { p_days: days });
  }

  // ---------------- Раскол ----------------
  async warState(day: string, epoch: number): Promise<WarState & { closed: boolean }> {
    const r = await this.rpc("g_war_state", { p_day: day, p_epoch: epoch }), pts = r.owner.map(() => [0, 0, 0]), score = [0, 0, 0];
    for (const [l, s, n] of r.pts) pts[l][s] = Number(n);
    for (const [s, n] of r.score) score[s] = Number(n);
    return { owner: r.owner, pts, score, closed: !!r.closed };
  }
  warAdd(day: string, land: number, side: number, pts: number): Promise<unknown> {
    return this.rpc("g_war_add", { p_day: day, p_land: land, p_side: side, p_pts: Math.round(pts) });
  }
  async warClose(day: string, epoch: number, owner: number[]): Promise<boolean> {
    return !!(await this.rpc("g_war_close", { p_day: day, p_epoch: epoch, p_owner: owner })).ok;
  }
  async warFoes(id: number, level: number, side: number, limit: number): Promise<Player[]> {
    return ((await this.rpc("g_war_foes", { p_id: id, p_level: level, p_side: side, p_limit: limit })) ?? []).map(toPlayer);
  }
  async warTop(epoch: number, side: number, limit: number): Promise<{ name: string; p: number }[]> {
    return ((await this.rpc("g_war_top", { p_epoch: epoch, p_side: side, p_limit: limit })) ?? []).map((x: { name: string; p: number }) => ({ name: x.name, p: Number(x.p) }));
  }
  async npcNear(level: number, limit: number): Promise<Player[]> {
    return ((await this.rpc("g_npc_near", { p_level: level, p_limit: limit })) ?? []).map(toPlayer);
  }
  epochVote(epoch: number, land: number, opt: number): Promise<unknown> {
    return this.rpc("g_epoch_vote", { p_epoch: epoch, p_land: land, p_opt: opt });
  }
  async epochView(epoch: number): Promise<{ votes: [number, number]; score: number[] }> {
    const r = await this.rpc("g_epoch_view", { p_epoch: epoch }), score = [0, 0, 0];
    for (const [s, n] of r.score) score[s] = Number(n);
    return { votes: [Number(r.votes[0]), Number(r.votes[1])], score };
  }

  /** null - запись уже изменилась (version), нужно перечитать и повторить. */
  async savePlayer(p: Player): Promise<Player | null> {
    const r = await this.rpc("g_player_save", {
      p_id: p.id, p_version: p.version, p_name: p.name, p_level: p.level, p_xp: p.xp,
      p_gold: p.gold, p_gems: p.gems, p_pvp: p.pvp, p_data: p.data,
    });
    // сохранённый герой и есть самый свежий; уровня гильдии в ответе нет, берём прочитанный вместе с героем
    if (r && (r.guild_id == null || p.guild_level)) this.memory()?.put(p.id, { ...r, guild_level: p.guild_level ?? null });
    return toPlayer(r);
  }

  // ---------------- карточки беседы (cards.ts) ----------------

  async cardSet(peer: number, slot: string, x: { cmid: number; body: unknown; stick: boolean; solo: boolean; until: number; now: number }): Promise<number[]> {
    return ((await this.rpc("c_card_set", {
      p_peer: peer, p_slot: slot, p_cmid: x.cmid, p_body: x.body, p_stick: x.stick, p_solo: x.solo,
      p_until: new Date(x.until).toISOString(), p_now: new Date(x.now).toISOString(),
    })) ?? []).map(Number);
  }
  /** Номер сообщения карточки, null - карточки нет. */
  async cardGet(peer: number, slot: string, now: number): Promise<number | null> {
    const r = await this.rpc("c_card_get", { p_peer: peer, p_slot: slot, p_now: new Date(now).toISOString() });
    return r === null || r === undefined ? null : Number(r);
  }
  async cardBody(peer: number, slot: string, body: unknown, until: number): Promise<number> {
    return Number((await this.rpc("c_card_body", { p_peer: peer, p_slot: slot, p_body: body, p_until: new Date(until).toISOString() })) ?? 0);
  }
  async cardDrop(peer: number, slot: string): Promise<number> {
    return Number((await this.rpc("c_card_drop", { p_peer: peer, p_slot: slot })) ?? 0);
  }
  async cardDue(peer: number, cmid: number, gap: number, secs: number, now: number): Promise<{ slot: string; cmid: number; body: { text: string; kb?: unknown; photo?: string } }[]> {
    return (await this.rpc("c_card_due", { p_peer: peer, p_cmid: cmid, p_gap: gap, p_secs: secs, p_now: new Date(now).toISOString() })) ?? [];
  }
  cardMove(peer: number, slot: string, old: number, cmid: number): Promise<{ text: string; kb?: unknown; photo?: string } | null> {
    return this.rpc("c_card_move", { p_peer: peer, p_slot: slot, p_old: old, p_new: cmid });
  }

  // ---------------- промокоды ----------------

  promoCreate(x: { code: string; gold: number; gems: number; max: number; until: number; now: number }): Promise<boolean> {
    return this.rpc("g_promo_create", {
      p_code: x.code, p_gold: x.gold, p_gems: x.gems, p_max: x.max, p_until: new Date(x.until).toISOString(), p_now: new Date(x.now).toISOString(),
    });
  }
  async promoList(limit: number): Promise<PromoRow[]> {
    return (await this.rpc("g_promo_list", { p_limit: limit })) ?? [];
  }
  promoStop(code: string, now: number): Promise<boolean> {
    return this.rpc("g_promo_stop", { p_code: code, p_now: new Date(now).toISOString() });
  }
  promoUse(code: string, user: number, now: number): Promise<{ gold: number; gems: number }> {
    return this.rpc("g_promo_use", { p_code: code, p_user: user, p_now: new Date(now).toISOString() });
  }

  // ---------------- союз бесед ----------------

  unionInfo(peer: number): Promise<Union | null> {
    return this.rpc("c_union_info", { p_peer: peer });
  }
  unionCreate(peer: number, name: string, now: number): Promise<Union> {
    return this.rpc("c_union_create", { p_peer: peer, p_name: name, p_now: new Date(now).toISOString() });
  }
  unionCode(peer: number, code: string, until: number): Promise<string> {
    return this.rpc("c_union_code", { p_peer: peer, p_code: code, p_until: new Date(until).toISOString() });
  }
  unionJoin(peer: number, code: string, max: number, now: number): Promise<Union> {
    return this.rpc("c_union_join", { p_peer: peer, p_code: code, p_max: max, p_now: new Date(now).toISOString() });
  }
  unionLeave(peer: number): Promise<{ next: number | null }> {
    return this.rpc("c_union_leave", { p_peer: peer });
  }
  unionSet(peer: number, key: "air" | "link" | "name", value: string): Promise<boolean> {
    return this.rpc("c_union_set", { p_peer: peer, p_key: key, p_value: value });
  }
  unionCopy(union: number | null, peer: number, cmid: number, src: { peer_id: number; conversation_message_id?: number; from_id: number }, now: number): Promise<boolean> {
    return this.rpc("c_union_copy", {
      p_union: union, p_peer: peer, p_cmid: cmid, p_src_peer: src.peer_id, p_src_cmid: src.conversation_message_id ?? 0, p_src_user: src.from_id, p_now: new Date(now).toISOString(),
    });
  }
  unionSource(peer: number, cmid: number): Promise<{ peer: number; cmid: number; user: number; union: number | null } | null> {
    return this.rpc("c_union_source", { p_peer: peer, p_cmid: cmid });
  }

  // ---------------- все беседы, казна, ивенты союза ----------------

  worldChat(peer: number): Promise<WorldChat | null> {
    return this.rpc("c_world_chat", { p_peer: peer });
  }
  /** air - получатели общего эфира, иначе справочник бесед с открытой почтой. */
  async worldList(air: boolean, limit: number, day: string): Promise<WorldChat[]> {
    return (await this.rpc("c_world_list", { p_air: air, p_limit: limit, p_day: day })) ?? [];
  }
  bankView(peer: number): Promise<BankRow> {
    return this.rpc("c_bank_view", { p_peer: peer });
  }
  bankPut(peer: number, user: number, res: Res, n: number, limit: number, day: string, now: number): Promise<{ ok: boolean; reason?: string; have?: number; left?: number }> {
    return this.rpc("c_bank_put", { p_peer: peer, p_user: user, p_res: res, p_n: n, p_limit: limit, p_day: day, p_now: new Date(now).toISOString() });
  }
  bankShare(peer: number, user: number, res: Res, n: number, min: number, level: number, day: string, now: number): Promise<{ ok: boolean; reason?: string; heroes?: number; each?: number }> {
    return this.rpc("c_bank_share", { p_peer: peer, p_user: user, p_res: res, p_n: n, p_min: min, p_level: level, p_day: day, p_now: new Date(now).toISOString() });
  }
  bankSend(from: number, to: number, user: number, res: Res, n: number, day: string, now: number): Promise<boolean> {
    return this.rpc("c_bank_send", { p_from: from, p_to: to, p_user: user, p_res: res, p_n: n, p_day: day, p_now: new Date(now).toISOString() });
  }
  async bankFort(peer: number, user: number, xp: number, rate: number, day: string, now: number): Promise<number | null> {
    const r = await this.rpc("c_bank_fort", { p_peer: peer, p_user: user, p_xp: xp, p_rate: rate, p_day: day, p_now: new Date(now).toISOString() });
    return r === null ? null : Number(r);
  }
  bankEvent(peer: number, n: number, day: string, now: number): Promise<boolean> {
    return this.rpc("c_bank_event", { p_peer: peer, p_n: n, p_day: day, p_now: new Date(now).toISOString() });
  }
  uevGet(peer: number, now: number): Promise<UEvent | null> {
    return this.rpc("c_uev_get", { p_peer: peer, p_now: new Date(now).toISOString() });
  }
  uevStart(x: { peer: number; kind: string; mob: number; weak: number; base: number; per: number; minutes: number; gap: number; now: number }): Promise<UEvent> {
    return this.rpc("c_uev_start", {
      p_peer: x.peer, p_kind: x.kind, p_mob: x.mob, p_weak: x.weak, p_base: x.base, p_per: x.per, p_minutes: x.minutes, p_gap: x.gap, p_now: new Date(x.now).toISOString(),
    });
  }
  uevHit(x: { id: number; peer: number; user: number; dmg: number; kind: number; cd: number; next: number; now: number }): Promise<UEvent> {
    return this.rpc("c_uev_hit", {
      p_id: x.id, p_peer: x.peer, p_user: x.user, p_dmg: x.dmg, p_kind: x.kind, p_cd: x.cd, p_next_weak: x.next, p_now: new Date(x.now).toISOString(),
    });
  }
  async uevDue(now: number): Promise<UEvent[]> {
    return (await this.rpc("c_uev_due", { p_now: new Date(now).toISOString() })) ?? [];
  }

  // ---------------- игры беседы ----------------

  raidStart(peer: number, x: { mob: number; weak: number; hp: number; minutes: number; gap: number; now: number }): Promise<RaidRow> {
    return this.rpc("c_raid_open", { p_peer: peer, p_mob: x.mob, p_weak: x.weak, p_hp: x.hp, p_minutes: x.minutes, p_gap: x.gap, p_now: iso(x.now) });
  }
  /** first, more - сколько здоровья приносит врагу первый и каждый следующий защитник; cap - сколько человек считаем; late - последние секунды без прибавки */
  raidHit(x: { id: number; peer: number; user: number; dmg: number; kind: number; cd: number; next: number; first: number; more: number; cap: number; late: number; now: number }): Promise<RaidRow> {
    return this.rpc("c_raid_strike", {
      p_id: x.id, p_peer: x.peer, p_user: x.user, p_dmg: x.dmg, p_kind: x.kind, p_cd: x.cd, p_next_weak: x.next, p_first: x.first, p_more: x.more, p_cap: x.cap, p_late: x.late, p_now: iso(x.now),
    });
  }
  /** Закрыть набеги, у которых вышло время. Каждый приходит только в один ответ. */
  async raidClose(now: number, peer: number | null = null): Promise<RaidRow[]> {
    return (await this.rpc("c_raid_close", { p_now: iso(now), p_peer: peer })) ?? [];
  }
  digStart(peer: number, cells: string, minutes: number, gap: number, now: number): Promise<DigRow> {
    return this.rpc("c_dig_start", { p_peer: peer, p_cells: cells, p_minutes: minutes, p_gap: gap, p_now: new Date(now).toISOString() });
  }
  digOpen(id: number, peer: number, user: number, cell: number, max: number, now: number): Promise<DigRow> {
    return this.rpc("c_dig_open", { p_id: id, p_peer: peer, p_user: user, p_cell: cell, p_max: max, p_now: new Date(now).toISOString() });
  }
  async huntAdd(peer: number, day: string, user: number, prey: string, kg: number): Promise<HuntRow[]> {
    return (await this.rpc("c_hunt_add", { p_peer: peer, p_day: day, p_user: user, p_prey: prey, p_kg: kg })) ?? [];
  }
  huntPrize(peer: number, day: string): Promise<HuntRow | null> {
    return this.rpc("c_hunt_prize", { p_peer: peer, p_day: day });
  }
  async fortAdd(peer: number, xp: number, won: number, now: number): Promise<number> {
    return Number(await this.rpc("c_fort_add", { p_peer: peer, p_xp: xp, p_won: won, p_now: new Date(now).toISOString() }));
  }
  async fortTop(peer: number, now: number): Promise<{ u: number; dmg: number }[]> {
    return (await this.rpc("c_fort_top", { p_peer: peer, p_now: new Date(now).toISOString() })) ?? [];
  }

  // ---------------- аукцион и семья ----------------

  private auc<T extends AucLot>(r: any): T {
    return { ...r, id: Number(r.id), seller: Number(r.seller), start: Number(r.start), buyout: Number(r.buyout), bid: r.bid == null ? null : Number(r.bid), bidder: r.bidder == null ? null : Number(r.bidder) };
  }
  aucNew(u: number, item: number, start: number, buyout: number, max: number, ends: number): Promise<unknown> {
    return this.rpc("g_auc_new", { p_seller: u, p_item: item, p_start: start, p_buyout: buyout, p_max: max, p_ends: new Date(ends).toISOString() });
  }
  async aucBid(u: number, id: number, n: number, now: number): Promise<AucLot & { ok: boolean; reason?: string; min?: number; prev?: number | null }> {
    const r = await this.rpc("g_auc_bid", { p_user: u, p_id: id, p_n: n, p_step: AUC.step, p_fee: AUC.fee, p_extend: `${AUC.extendMin} minutes`, p_now: new Date(now).toISOString() });
    return r.ok ? { ...this.auc<AucLot>(r), ok: true, prev: r.prev == null ? null : Number(r.prev) } : r;
  }
  aucTake(u: number, id: number, inv: number): Promise<{ item: Item }> {
    return this.rpc("g_auc_take", { p_user: u, p_id: id, p_inv_max: inv });
  }
  async aucDue(now: number): Promise<AucLot[]> {
    return ((await this.rpc("g_auc_due", { p_fee: AUC.fee, p_now: new Date(now).toISOString() })) ?? []).map((r: any) => this.auc(r));
  }
  async aucPage(offset: number, limit: number, now: number): Promise<{ total: number; lots: AucLot[] }> {
    const r = await this.rpc("g_auc_page", { p_offset: offset, p_limit: limit, p_now: new Date(now).toISOString() });
    return { total: Number(r.total), lots: r.lots.map((x: any) => this.auc(x)) };
  }
  async aucGet(id: number): Promise<AucLot | null> {
    const r = await this.rpc("g_auc_get", { p_id: id });
    return r ? this.auc(r) : null;
  }
  async aucMine(u: number): Promise<AucLot[]> {
    return ((await this.rpc("g_auc_mine", { p_user: u })) ?? []).map((r: any) => this.auc(r));
  }
  private fam<T extends Family>(r: any): T {
    return { ...r, peer_id: Number(r.peer_id), a: Number(r.a), b: Number(r.b) };
  }
  async family(u: number): Promise<Family | null> {
    const r = await this.rpc("g_fam_get", { p_user: u });
    return r ? this.fam(r) : null;
  }
  async familyCare(u: number, day: string): Promise<Family | null> {
    const r = await this.rpc("g_fam_care", { p_user: u, p_day: day });
    return r ? this.fam(r) : null;
  }
  async familyKid(u: number, name: string, fx: number, now: number): Promise<Family & { ok: boolean; reason?: string }> {
    const r = await this.rpc("g_fam_kid", { p_user: u, p_name: name, p_fx: fx, p_now: new Date(now).toISOString() });
    return r.ok ? { ...this.fam<Family>(r), ok: true } : r;
  }

  // ---------------- жизнь беседы: постройки, игры с ходами, земли, итоги ----------------

  buildUp(x: { peer: number; user: number; key: string; from: number; gold: number; ore: number; fort: number; day: string; now: number }): Promise<{ ok: boolean; reason?: string }> {
    return this.rpc("c_build_up", {
      p_peer: x.peer, p_user: x.user, p_key: x.key, p_from: x.from, p_gold: x.gold, p_ore: x.ore, p_fort: x.fort, p_day: x.day, p_now: new Date(x.now).toISOString(),
    });
  }
  private table<S>(r: any): TableRow<S> | null {
    return r ? { ...r, id: Number(r.id), peer_id: Number(r.peer_id) } : null;
  }
  async tblOpen<S>(peer: number, kind: string, state: S, until: number): Promise<TableRow<S>> {
    return this.table<S>(await this.rpc("c_tbl_open", { p_peer: peer, p_kind: kind, p_state: state, p_until: new Date(until).toISOString() }))!;
  }
  async tblGet<S>(peer: number, kind: string): Promise<TableRow<S> | null> {
    return this.table<S>(await this.rpc("c_tbl_get", { p_peer: peer, p_kind: kind }));
  }
  async tblSave(id: number, version: number, state: unknown, done: boolean, until: number): Promise<boolean> {
    return !!(await this.rpc("c_tbl_save", { p_id: id, p_version: version, p_state: state, p_done: done, p_until: new Date(until).toISOString() }));
  }
  async tblDue(now: number): Promise<TableRow<unknown>[]> {
    return ((await this.rpc("c_tbl_due", { p_now: new Date(now).toISOString() })) ?? []).map((r: any) => this.table(r)!);
  }
  /** Идущие игры беседы, новые первыми. */
  async tblList(peer: number): Promise<TableRow<unknown>[]> {
    return ((await this.rpc("c_tbl_list", { p_peer: peer })) ?? []).map((r: any) => this.table(r)!);
  }
  async tblLate(kind: string, now: number): Promise<TableRow<unknown>[]> {
    return ((await this.rpc("c_tbl_late", { p_kind: kind, p_now: iso(now) })) ?? []).map((r: any) => this.table(r)!);
  }
  async landList(user: number, day: string): Promise<{ tries: number; lands: LandRow[] }> {
    const r = await this.rpc("c_land_list", { p_user: user, p_day: day });
    return { tries: Number(r.tries), lands: (r.lands ?? []).map((l: any) => ({ ...l, peer_id: l.peer_id === null ? null : Number(l.peer_id) })) };
  }
  async landHit(x: { land: number; peer: number; user: number; dmg: number; tries: number; day: string; cap: number; base: number; safe: number; now: number }): Promise<LandHit> {
    return await this.rpc("c_land_hit", {
      p_land: x.land, p_peer: x.peer, p_user: x.user, p_dmg: x.dmg, p_tries: x.tries, p_day: x.day, p_cap: x.cap, p_base: x.base, p_safe_hours: x.safe, p_now: new Date(x.now).toISOString(),
    });
  }
  async landPay(n: number, day: string, now: number): Promise<number> {
    return Number(await this.rpc("c_land_pay", { p_n: n, p_day: day, p_now: new Date(now).toISOString() }));
  }
  weekReport(peer: number, from: string, to: string): Promise<WeekReport> {
    return this.rpc("c_week_report", { p_peer: peer, p_from: from, p_to: to });
  }
  async weekDue(from: string, to: string, min: number): Promise<number[]> {
    return ((await this.rpc("c_week_due", { p_from: from, p_to: to, p_min: min })) ?? []).map(Number);
  }

  // ---------------- автобой: запуск переживает перезапуски функции ----------------

  /** started - запустили; quota - кончились запуски на сегодня; иначе - уже идущий автобой. */
  autoBattleStart(x: { player: number; loc: number; mode: "count" | "time"; minutes: number; fights: number; daily: number | null; now: number }): Promise<AutoRun & { started: boolean; quota?: boolean }> {
    return this.rpc("g_ab_start", {
      p_player: x.player, p_loc: x.loc, p_duration_minutes: x.minutes, p_fight_limit: x.fights, p_mode: x.mode,
      p_now: new Date(x.now).toISOString(), p_daily: x.daily,
    });
  }
  autoBattleGet(player: number): Promise<AutoRun | null> {
    return this.rpc("g_ab_get", { p_player: player });
  }
  async autoBattleUsed(player: number, now: number): Promise<number> {
    return Number(await this.rpc("g_ab_used", { p_player: player, p_now: new Date(now).toISOString() }));
  }
  async autoBattleClaim(now: number, limit = 20, player: number | null = null): Promise<AutoRun[]> {
    return (await this.rpc("g_ab_claim", { p_limit: limit, p_now: new Date(now).toISOString(), p_player: player })) ?? [];
  }
  autoBattleSave(player: number, stats: Record<string, unknown>, nextAt: string): Promise<AutoRun | null> {
    return this.rpc("g_ab_save", { p_player: player, p_stats: stats, p_next_at: nextAt });
  }
  /** Строка запуска, если остановили именно сейчас; null - уже был завершён. */
  autoBattleFinish(player: number, status: "completed" | "stopped", reason: string, now: number): Promise<AutoRun | null> {
    return this.rpc("g_ab_finish", { p_player: player, p_status: status, p_reason: reason, p_now: new Date(now).toISOString() });
  }

  async top(by: TopBy, limit = 10): Promise<TopRow[]> {
    return ((await this.rpc("g_top", { p_by: by, p_limit: limit })) ?? []).map((r: any) => ({ ...r, id: Number(r.id), num: r.num == null ? undefined : Number(r.num), gold: Number(r.gold) }));
  }

  /** VK id героя по игровому ID или null. */
  async playerByNum(num: number): Promise<number | null> {
    const r = await this.rpc("g_player_by_num", { p_num: num });
    return r ? Number(r.id) : null;
  }

  /** Скачки дня: лучшие, место героя (0 - не ехал) и сколько всего ездоков. */
  async raceTop(day: string, id: number, limit = 10): Promise<{ top: { id: number; name: string; t: number; b: string }[]; rank: number; total: number }> {
    const r = await this.rpc("g_race_top", { p_day: day, p_id: id, p_limit: limit });
    return { top: (r?.top ?? []).map((x: any) => ({ ...x, id: Number(x.id), t: Number(x.t) })), rank: Number(r?.rank ?? 0), total: Number(r?.total ?? 0) };
  }

  async raceLeague(day: string, id: number, l: number, limit: number): Promise<{ top: { id: number; name: string; t: number; b: string }[]; rank: number; total: number }> {
    const r = await this.rpc("g_race_league", { p_day: day, p_id: id, p_l: l, p_limit: limit });
    return { top: (r?.top ?? []).map((x: any) => ({ ...x, id: Number(x.id), t: Number(x.t) })), rank: Number(r?.rank ?? 0), total: Number(r?.total ?? 0) };
  }

  // ---------- мир: заметки, выбор недели, головы, битва сообществ, лабиринт ----------
  async noteGet<S extends object>(k: string, id: number, now = Date.now()): Promise<S | null> {
    const r = await this.rpc("g_note_get", { p_k: k, p_id: id, p_now: new Date(now).toISOString() });
    return r && Object.keys(r).length ? r as S : null;
  }
  noteSet(k: string, id: number, state: object, until: number): Promise<unknown> {
    return this.rpc("g_note_set", { p_k: k, p_id: id, p_state: state, p_until: new Date(until).toISOString() });
  }
  async wvCast(week: number, user: number, opt: number): Promise<boolean> {
    return !!(await this.rpc("g_wv_cast", { p_week: week, p_user: user, p_opt: opt }))?.ok;
  }
  async wvView(week: number, user: number): Promise<{ a: number; b: number; my: number | null }> {
    const r = await this.rpc("g_wv_view", { p_week: week, p_user: user });
    return { a: Number(r.a), b: Number(r.b), my: r.my === null ? null : Number(r.my) };
  }
  async bnAdd(target: number, gold: number, why: number, now: number): Promise<{ gold: number }> {
    return { gold: Number((await this.rpc("g_bn_add", { p_target: target, p_gold: gold, p_why: why, p_now: new Date(now).toISOString() })).gold) };
  }
  async bnList(user: number, lo: number, hi: number, limit: number): Promise<{ target: number; gold: number; why: number; name: string; level: number; cls: ClassId }[]> {
    return ((await this.rpc("g_bn_list", { p_user: user, p_lo: lo, p_hi: hi, p_limit: limit })) ?? []).map((x: any) => ({ ...x, target: Number(x.target), gold: Number(x.gold) }));
  }
  async bnGet(target: number): Promise<{ gold: number; why: number } | null> {
    const r = await this.rpc("g_bn_get", { p_target: target });
    return r ? { gold: Number(r.gold), why: Number(r.why) } : null;
  }
  async bnClaim(user: number, target: number, fee: number, now: number, calm: number): Promise<number> {
    return Number((await this.rpc("g_bn_claim", { p_user: user, p_target: target, p_fee: fee, p_now: new Date(now).toISOString(), p_calm: calm })).gold);
  }
  async bnStars(from: number, limit: number, seen: string, now: number): Promise<{ id: number; level: number }[]> {
    return ((await this.rpc("g_bn_stars", { p_from: from, p_limit: limit, p_seen: seen, p_now: new Date(now).toISOString() })) ?? []).map((x: any) => ({ id: Number(x.id), level: x.level }));
  }
  clOpen(id: number, name: string, by: number): Promise<unknown> {
    return this.rpc("g_cl_open", { p_id: id, p_name: name, p_by: by });
  }
  clJoin(week: number, user: number, club: number): Promise<unknown> {
    return this.rpc("g_cl_join", { p_week: week, p_user: user, p_club: club });
  }
  async clMine(week: number, user: number): Promise<{ club: number; name: string; pts: number; n: number } | null> {
    const r = await this.rpc("g_cl_mine", { p_week: week, p_user: user });
    return r ? { club: Number(r.club), name: r.name, pts: r.pts, n: r.n } : null;
  }
  async clFoe(week: number, club: number, level: number): Promise<{ id: number; club: string } | null> {
    const r = await this.rpc("g_cl_foe", { p_week: week, p_club: club, p_level: level });
    return r ? { id: Number(r.id), club: r.club } : null;
  }
  async clHit(week: number, user: number, pts: number): Promise<{ pts: number; n: number }> {
    return await this.rpc("g_cl_hit", { p_week: week, p_user: user, p_pts: pts });
  }
  async clTable(week: number, best: number, club: number, limit: number): Promise<{ top: ClubRow[]; my: ClubRow | null; best: { name: string; pts: number }[]; strong: number; total: number }> {
    const r = await this.rpc("g_cl_table", { p_week: week, p_best: best, p_club: club, p_limit: limit });
    const row = (x: any): ClubRow => ({ club: Number(x.club), name: x.name, pts: Number(x.pts), men: Number(x.men), rank: Number(x.rank) });
    return { top: r.top.map(row), my: r.my ? row(r.my) : null, best: r.best, strong: Number(r.strong), total: Number(r.total) };
  }
  async mzTop(day: string, id: number, limit: number): Promise<{ top: { id: number; name: string; s: number }[]; rank: number; total: number }> {
    const r = await this.rpc("g_mz_top", { p_day: day, p_id: id, p_limit: limit });
    return { top: r.top.map((x: any) => ({ ...x, id: Number(x.id) })), rank: Number(r.rank), total: Number(r.total) };
  }

  // ---------- питомец и летопись беседы ----------
  async petGet(peer: number, fresh: PetState): Promise<PetRow> {
    return this.pet(await this.rpc("c_pet_get", { p_peer: peer, p_state: fresh }));
  }
  async petSave(r: PetRow): Promise<boolean> {
    return !!(await this.rpc("c_pet_save", { p_peer: r.peer_id, p_version: r.version, p_state: r.state, p_lvl: r.lvl, p_xp: r.xp }));
  }
  async petFoe(peer: number, lvl: number): Promise<PetRow | null> {
    const r = await this.rpc("c_pet_foe", { p_peer: peer, p_lvl: lvl });
    return r ? this.pet(r) : null;
  }
  async petTop(peer: number, limit: number): Promise<{ top: { peer: number; lvl: number; n: string; k: string; rank: number }[]; rank: number; total: number }> {
    const r = await this.rpc("c_pet_top", { p_peer: peer, p_limit: limit });
    return { top: r.top.map((x: any) => ({ peer: Number(x.peer_id), lvl: x.lvl, n: x.n, k: x.k, rank: Number(x.rank) })), rank: Number(r.rank), total: Number(r.total) };
  }
  private pet(r: any): PetRow {
    return { peer_id: Number(r.peer_id), lvl: r.lvl, xp: r.xp, state: r.state, version: r.version, mx: Number(r.mx ?? 0), seen: r.seen ? Date.parse(r.seen) : null };
  }
  async weekSaga(peer: number, from: string, to: string): Promise<{ quiet: number[]; loud: { day: string; n: number } | null; races: RaceState[] }> {
    const r = await this.rpc("c_week_saga", { p_peer: peer, p_from: from, p_to: to });
    return { quiet: r.quiet.map(Number), loud: r.loud ? { day: r.loud.day, n: Number(r.loud.n) } : null, races: r.races };
  }

  // ---------- тракт: караваны, осада, лавка мастеров ----------

  private cv(r: any): Caravan {
    return { ...r, id: Number(r.id), owner: Number(r.owner), value: Number(r.value), pay: Number(r.pay), guards: r.guards.map(Number), foes: r.foes.map(Number), ...(r.loot === undefined ? {} : { loot: Number(r.loot) }), ...(r.lost === undefined ? {} : { lost: Number(r.lost) }) };
  }
  async cvSend(x: { user: number; route: number; cost: number; value: number; pay: number; risk: number; fate: number; ends: number }): Promise<Caravan> {
    return this.cv(await this.rpc("g_cv_send", { p_user: x.user, p_route: x.route, p_cost: x.cost, p_value: x.value, p_pay: x.pay, p_risk: x.risk, p_fate: x.fate, p_ends: new Date(x.ends).toISOString() }));
  }
  async cvGet(id: number): Promise<Caravan | null> {
    const r = await this.rpc("g_cv_get", { p_id: id });
    return r && r.status === "open" ? this.cv(r) : null;
  }
  async cvMine(user: number): Promise<Caravan | null> {
    const r = await this.rpc("g_cv_mine", { p_user: user });
    return r ? this.cv(r) : null;
  }
  async cvList(user: number, lo: number, hi: number, now: number): Promise<Caravan[]> {
    return ((await this.rpc("g_cv_list", { p_user: user, p_lo: lo, p_hi: hi, p_guards: CV.guards, p_robs: CV.robs, p_now: new Date(now).toISOString(), p_limit: CV.list })) ?? []).map((r: any) => this.cv(r));
  }
  async cvGuard(user: number, id: number, now: number): Promise<Caravan> {
    return this.cv(await this.rpc("g_cv_guard", { p_user: user, p_id: id, p_max: CV.guards, p_now: new Date(now).toISOString() }));
  }
  async cvHit(user: number, id: number, win: boolean, cap: number, now: number): Promise<Caravan> {
    return this.cv(await this.rpc("g_cv_hit", { p_user: user, p_id: id, p_win: win, p_part: CV.part, p_cap: cap, p_max: CV.robs, p_now: new Date(now).toISOString() }));
  }
  async cvDue(now: number): Promise<Caravan[]> {
    return ((await this.rpc("g_cv_due", { p_loss: CV.loss, p_now: new Date(now).toISOString() })) ?? []).map((r: any) => this.cv(r));
  }
  async sgView(wk: number, guild: number): Promise<SiegeState> {
    const r = await this.rpc("g_sg_view", { p_wk: wk, p_guild: guild, p_limit: 5 });
    return { owner: r.owner ? { ...r.owner, id: Number(r.owner.id) } : null, top: r.top.map((x: any) => ({ ...x, id: Number(x.id), pts: Number(x.pts) })), my: Number(r.my) };
  }
  sgHit(guild: number, wk: number, pts: number): Promise<{ pts: number }> {
    return this.rpc("g_sg_hit", { p_guild: guild, p_wk: wk, p_pts: pts });
  }
  /** Итог осады; null - уже подведён. */
  async sgClose(wk: number, gold: number): Promise<{ id?: number; pts?: number; held?: boolean; name?: string; members?: number[] } | null> {
    const r = await this.rpc("g_sg_close", { p_wk: wk, p_gold: gold });
    return r ? { ...r, ...(r.id ? { id: Number(r.id), pts: Number(r.pts), members: r.members.map(Number) } : {}) } : null;
  }
  async gdList(user: number): Promise<GoodsState> {
    const r = await this.rpc("g_gd_list", { p_user: user });
    return {
      best: Object.fromEntries(Object.entries(r.best).map(([k, v]: [string, any]) => [k, { price: Number(v.price), n: Number(v.n) }])),
      mine: r.mine.map((x: any) => ({ id: Number(x.id), kind: x.kind, qty: Number(x.qty), price: Number(x.price) })),
    };
  }
  gdPut(user: number, kind: string, qty: number, price: number, max: number): Promise<{ ok: boolean }> {
    return this.rpc("g_gd_put", { p_user: user, p_kind: kind, p_qty: qty, p_price: price, p_max: max });
  }
  async gdBuy(user: number, kind: string, price: number): Promise<{ price: number; seller: number; pay: number; left: number }> {
    const r = await this.rpc("g_gd_buy", { p_user: user, p_kind: kind, p_price: price, p_fee: PF.fee });
    return { price: Number(r.price), seller: Number(r.seller), pay: Number(r.pay), left: Number(r.left) };
  }
  gdBack(user: number, id: number): Promise<{ kind: string; qty: number }> {
    return this.rpc("g_gd_back", { p_user: user, p_id: id });
  }

  async rank(id: number): Promise<number> {
    return Number((await this.rpc("g_rank", { p_id: id }))?.rank ?? 0);
  }

  async transfer(from: number, to: number, amount: number): Promise<boolean> {
    return !!(await this.rpc("g_transfer", { p_from: from, p_to: to, p_amount: amount }))?.ok;
  }

  /** Ставка дуэли: проигравший отдаёт amount, победитель получает без fee, fee сгорает. Идёт в дневной лимит переводов. */
  async duelPay(from: number, to: number, amount: number, fee: number): Promise<boolean> {
    return !!(await this.rpc("g_duel_pay", { p_from: from, p_to: to, p_amount: amount, p_fee: fee }))?.ok;
  }

  guildCreate(leader: number, name: string, cost: number, minLevel: number): Promise<GuildRow> {
    return this.rpc("g_guild_create", { p_leader: leader, p_name: name, p_cost: cost, p_min_level: minLevel });
  }
  /** Вступить или попроситься: решают режим гильдии и приглашение. */
  guildEnter(player: number, id: number | null, name: string | null, max: number, until: number, now: number): Promise<{ joined: boolean; again?: boolean; guild: GuildRow }> {
    return this.rpc("g_guild_enter", { p_player: player, p_guild: id, p_name: name, ...CAPS, p_max: max, p_until: iso(until), p_now: iso(now) });
  }
  guildAnswer(leader: number, player: number, yes: boolean, until: number, now: number): Promise<{ gone: boolean; guild: GuildRow }> {
    return this.rpc("g_guild_answer", { p_leader: leader, p_player: player, p_yes: yes, ...CAPS, p_until: iso(until), p_now: iso(now) });
  }
  guildInvite(leader: number, player: number, max: number, until: number, now: number): Promise<{ ask?: boolean; again?: boolean; guild: GuildRow }> {
    return this.rpc("g_guild_invite", { p_leader: leader, p_player: player, p_max: max, p_until: iso(until), p_now: iso(now) });
  }
  guildDrop(player: number, guild: number, until: number, now: number): Promise<{ kind: "ask" | "inv"; guild: GuildRow }> {
    return this.rpc("g_guild_drop", { p_player: player, p_guild: guild, p_until: iso(until), p_now: iso(now) });
  }
  guildMode(leader: number, mode: "open" | "ask"): Promise<GuildRow> {
    return this.rpc("g_guild_mode", { p_leader: leader, p_mode: mode });
  }
  async guildAsks(guild: number, limit: number, now: number): Promise<{ n: number; list: HallHero[] }> {
    const r = await this.rpc("g_guild_asks", { p_guild: guild, p_limit: limit, p_now: iso(now) });
    return { n: Number(r?.n ?? 0), list: (r?.list ?? []).map((x: any) => ({ ...x, id: Number(x.id) })) };
  }
  async guildList(player: number, guild: number | null, from: number, limit: number, now: number): Promise<{ total: number; list: HallGuild[] }> {
    const r = await this.rpc("g_guild_list", { p_player: player, p_guild: guild, ...CAPS, p_from: from, p_limit: limit, p_now: iso(now) });
    return { total: Number(r?.total ?? 0), list: (r?.list ?? []).map((x: any) => ({ ...x, id: Number(x.id), leader: Number(x.leader), power: Number(x.power) })) };
  }
  async guildExpire(limit: number, now: number): Promise<{ player: number; name: string }[]> {
    return ((await this.rpc("g_guild_expire", { p_limit: limit, p_now: iso(now) })) ?? []).map((x: any) => ({ player: Number(x.player), name: x.name }));
  }
  // ---------- письма в бутылке и обмен цветами ----------
  async bottleInfo(player: number, now: number): Promise<{ sea: number; mine: number; id: number | null; back: number | null; said: string }> {
    const r = await this.rpc("g_bt_info", { p_player: player, p_now: iso(now) });
    return { sea: Number(r.sea), mine: Number(r.mine), id: r.id ? Number(r.id) : null, back: r.back ? Number(r.back) : null, said: r.said ?? "" };
  }
  bottleSend(player: number, body: string, max: number, now: number): Promise<unknown> {
    return this.rpc("g_bt_send", { p_player: player, p_body: body, p_max: max, p_now: iso(now) });
  }
  async bottleTake(player: number, max: number, now: number): Promise<{ id: number; body: string } | null> {
    const r = await this.rpc("g_bt_take", { p_player: player, p_max: max, p_now: iso(now) });
    return r ? { id: Number(r.id), body: r.body } : null;
  }
  bottlePass(player: number, id: number): Promise<unknown> {
    return this.rpc("g_bt_pass", { p_player: player, p_id: id });
  }
  /** Возвращает автора письма: ему нести ответ. */
  async bottleAnswer(player: number, id: number, body: string, now: number): Promise<number> {
    return Number(await this.rpc("g_bt_answer", { p_player: player, p_id: id, p_body: body, p_now: iso(now) }));
  }
  /** Ответ автора на ответ: номер нового письма и кому нести. */
  async bottleReply(player: number, id: number, body: string, now: number): Promise<{ id: number; to: number }> {
    const r = await this.rpc("g_bt_reply", { p_player: player, p_id: id, p_body: body, p_now: iso(now) });
    return { id: Number(r.id), to: Number(r.to) };
  }
  async bottleBad(player: number, id: number, now: number): Promise<boolean> {
    return !!(await this.rpc("g_bt_bad", { p_player: player, p_id: id, p_now: iso(now) }));
  }
  async bottleCourt(limit: number): Promise<{ n: number; list: { id: number; body: string; num: number; name: string; total: number }[] }> {
    const r = await this.rpc("g_bt_court", { p_limit: limit });
    return { n: Number(r.n), list: r.list.map((x: any) => ({ ...x, id: Number(x.id), num: Number(x.num), total: Number(x.total) })) };
  }
  async bottleJudge(id: number, until: number | null): Promise<boolean> {
    return !!(await this.rpc("g_bt_judge", { p_id: id, p_until: until ? iso(until) : null }));
  }
  async swapList(player: number, limit: number, from: number): Promise<{ mine: { give: string; want: string } | null; list: { player_id: number; give: string; want: string; name: string; can: boolean }[] }> {
    const r = await this.rpc("g_sw_list", { p_player: player, p_limit: limit, p_from: iso(from) });
    return { mine: r.mine ?? null, list: r.list.map((x: any) => ({ ...x, player_id: Number(x.player_id) })) };
  }
  swapPut(player: number, give: string, want: string, now: number): Promise<unknown> {
    return this.rpc("g_sw_put", { p_player: player, p_give: give, p_want: want, p_now: iso(now) });
  }
  swapTake(player: number, owner: number, give: string, want: string): Promise<unknown> {
    return this.rpc("g_sw_take", { p_player: player, p_owner: owner, p_give: give, p_want: want });
  }
  swapBack(player: number): Promise<string> {
    return this.rpc("g_sw_back", { p_player: player });
  }
  guildLeave(player: number): Promise<{ disbanded: boolean; name: string; new_leader?: number }> {
    return this.rpc("g_guild_leave", { p_player: player });
  }
  guildKick(leader: number, target: number): Promise<{ ok: boolean }> {
    return this.rpc("g_guild_kick", { p_leader: leader, p_target: target });
  }
  async guildInfo(id: number): Promise<GuildInfo | null> {
    const g = await this.rpc("g_guild_info", { p_guild: id });
    if (!g) return null;
    return { ...g, id: Number(g.id), leader: Number(g.leader), treasury: Number(g.treasury), members: g.members.map((m: any) => ({ ...m, id: Number(m.id) })) };
  }
  guildDonate(player: number, amount: number): Promise<{ treasury: number; gold: number }> {
    return this.rpc("g_guild_donate", { p_player: player, p_amount: amount });
  }
  guildUpgrade(player: number, costPerLevel: number, maxLevel: number): Promise<{ level: number; treasury: number; cost: number }> {
    return this.rpc("g_guild_upgrade", { p_player: player, p_cost_per_level: costPerLevel, p_max_level: maxLevel });
  }
  async guildTop(limit = 10): Promise<{ id: number; name: string; level: number; members: number; power: number }[]> {
    return (await this.rpc("g_guild_top", { p_limit: limit })) ?? [];
  }

  async duelCreate(peer: number, challenger: number, target: number, stake: number): Promise<Duel> {
    const d = await this.rpc("g_duel_create", { p_peer: peer, p_challenger: challenger, p_target: target, p_stake: stake });
    return { ...d, id: Number(d.id), peer_id: Number(d.peer_id), challenger: Number(d.challenger), target: Number(d.target) };
  }
  async duelCancel(id: number, user: number): Promise<Duel> {
    const d = await this.rpc("g_duel_cancel", { p_id: id, p_user: user });
    return { ...d, id: Number(d.id), peer_id: Number(d.peer_id), challenger: Number(d.challenger), target: Number(d.target) };
  }
  async duelAnswer(id: number, user: number, accept: boolean): Promise<Duel> {
    const d = await this.rpc("g_duel_answer", { p_id: id, p_user: user, p_accept: accept });
    return { ...d, id: Number(d.id), challenger: Number(d.challenger), target: Number(d.target) };
  }


  // ---------- новое: напоминания, арена, сезоны, мировой босс, рынок, приглашения ----------

  /** Сохранить только data (служебные отметки), last_seen не трогать. false - запись изменилась. */
  async playerMark(p: Player): Promise<boolean> {
    return !!(await this.rpc("g_player_mark", { p_id: p.id, p_version: p.version, p_data: p.data }))?.ok;
  }
  /** Кому можно напоминать: страница героев с id больше after. */
  async notifyPage(after: number, limit: number): Promise<{ p: Player; seen: number }[]> {
    return ((await this.rpc("g_notify_page", { p_after: after, p_limit: limit })) ?? []).map((x: any) => ({ p: toPlayer(x.p)!, seen: Number(x.seen) }));
  }
  outAdd(text: string, ids: number[], size: number, tries = 0): Promise<{ parts: number }> {
    return this.rpc("g_out_add", { p_text: text, p_ids: ids, p_size: size, p_tries: tries });
  }
  async outTake(): Promise<{ text: string; ids: number[]; tries: number } | null> {
    const r = await this.rpc("g_out_take", {});
    return r ? { text: r.text, ids: r.ids.map(Number), tries: r.tries } : null;
  }
  markBlocked(ids: number[]): Promise<unknown> {
    return this.rpc("g_mark_blocked", { p_ids: ids });
  }
  async canWrite(ids: number[]): Promise<number[]> {
    return ((await this.rpc("g_can_write", { p_ids: ids })) ?? []).map(Number);
  }
  async activeIds(days: number): Promise<{ n: number; ids: number[] }> {
    const r = await this.rpc("g_active_ids", { p_days: days });
    return { n: Number(r?.n ?? 0), ids: (r?.ids ?? []).map(Number) };
  }
  srcSet(player: number, src: string): Promise<unknown> {
    return this.rpc("g_src_set", { p_player: player, p_src: src });
  }
  async srcReport(today: string, days: number, limit: number): Promise<SrcRow[]> {
    return (await this.rpc("g_src_report", { p_today: today, p_days: days, p_limit: limit })) ?? [];
  }
  async chatInvite(peer: number, by: number): Promise<boolean> {
    return !!(await this.rpc("g_chat_invite", { p_peer: peer, p_by: by }))?.ok;
  }
  async chatRewards(x: { need: number; level: number; days: number; gems: number; max: number }): Promise<{ peer: number; by: number; heroes: number; title: string | null }[]> {
    return (await this.rpc("g_chat_rewards", { p_need: x.need, p_level: x.level, p_active: x.days, p_gems: x.gems, p_max: x.max })) ?? [];
  }
  /** Первая награда за новую беседу (CHAT_START): кому заплатить. */
  async chatStart(x: { people: number; days: number; msgs: number; gems: number; max: number }): Promise<{ peer: number; by: number; people: number; title: string | null }[]> {
    return (await this.rpc("g_chat_start", { p_people: x.people, p_days: x.days, p_msgs: x.msgs, p_gems: x.gems, p_max: x.max })) ?? [];
  }
  async chatInvitesOf(by: number): Promise<{ all: number; paid: number }> {
    const r = await this.rpc("g_chat_invites_of", { p_by: by });
    return { all: Number(r?.all ?? 0), paid: Number(r?.paid ?? 0) };
  }
  // ---------------- большое обновление 1.01.2027 ----------------
  /** Счётчик разделов в личке: день и код кнопки, без людей. */
  dmUses(list: { day: string; a: string; n: number }[]): Promise<unknown> {
    return list.length ? this.rpc("g_dm_use", { p_list: list }) : Promise.resolve();
  }
  /** Сообщение в беседе засчитано: не пора ли находке в сундук. */
  async chestMsg(user: number, day: string, marks: number[]): Promise<{ drop: boolean; n: number; told: number }> {
    const r = await this.rpc("c_chest_msg", { p_user: user, p_day: day, p_marks: marks });
    return { drop: !!r?.drop, n: Number(r?.n ?? 0), told: Number(r?.told ?? 0) };
  }
  /** Засчитанное сообщение в беседе: сундук и шаг дороги беседы одним обращением (c_pulse). stop - до какой стоянки дошли этим сообщением. */
  async pulse(user: number, peer: number, day: string, marks: number[], week: number, cap: number, need: number[], road = true, petCap = 0, now = Date.now()): Promise<{ drop: boolean; n: number; told: number; stop: number | null; fork: string | null; steps: number; pet: { gap: number; lvl: number; n: string; k: string } | null }> {
    // c_pulse_pet: то же, что c_pulse, и ещё питомец беседы (растёт от сообщений, помнит, когда беседа молчала)
    const r = await this.rpc("c_pulse_pet", { p_user: user, p_peer: peer, p_day: day, p_marks: marks, p_week: week, p_cap: cap, p_need: need, p_road: road, p_pcap: petCap, p_now: new Date(now).toISOString() });
    const pet = r?.pet ? { gap: Number(r.pet.gap), lvl: Number(r.pet.lvl), n: String(r.pet.n ?? ""), k: String(r.pet.k ?? "") } : null;
    return { drop: !!r?.drop, n: Number(r?.n ?? 0), told: Number(r?.told ?? 0), stop: r?.stop == null ? null : Number(r.stop), fork: r?.fork ?? null, steps: Number(r?.steps ?? 0), pet };
  }
  /** Первый привет дня человека в беседе (greet.ts): -1 - сегодня уже здоровался, иначе сколько искр дали. */
  async greet(peer: number, user: number, day: string, n: number, cap: number): Promise<number> {
    return Number(await this.rpc("c_hello", { p_peer: peer, p_user: user, p_day: day, p_n: n, p_cap: cap }));
  }
  /** Смена класса за кристаллы (classswap.ts): всё одной функцией базы, кристаллы и класс меняются вместе. */
  async classBuy(id: number, cls: string, price: number, aw: string, at: number): Promise<{ ok: true; p: Player } | { ok: false; reason: string; have?: number }> {
    const r = await this.rpc("g_class_buy", { p_id: id, p_cls: cls, p_price: price, p_aw: aw, p_at: at });
    if (!r?.ok) return { ok: false, reason: String(r?.reason ?? "error"), ...(r?.have != null ? { have: Number(r.have) } : {}) };
    return { ok: true, p: toPlayer(r.p)! };
  }
  async roadView(peer: number, week: number, top: number): Promise<{ stop: number; steps: number; fork: string | null; done: boolean; first: boolean; walkers: number; top: { u: number; n: number }[] }> {
    const r = await this.rpc("c_road_view", { p_peer: peer, p_week: week, p_top: top });
    return {
      stop: Number(r?.stop ?? 0), steps: Number(r?.steps ?? 0), fork: r?.fork ?? null, done: !!r?.done, first: !!r?.first, walkers: Number(r?.walkers ?? 0),
      top: (r?.top ?? []).map((x: any) => ({ u: Number(x.u), n: Number(x.n) })),
    };
  }
  async roadMe(peer: number, week: number, user: number): Promise<number> {
    return Number((await this.rpc("c_road_me", { p_peer: peer, p_week: week, p_user: user })) ?? 0);
  }
  async roadList(week: number, limit: number): Promise<{ peer: number; title: string | null; stop: number; steps: number; done: boolean }[]> {
    const r = (await this.rpc("c_road_list", { p_week: week, p_limit: limit })) ?? [];
    return r.map((x: any) => ({ peer: Number(x.peer), title: x.title ?? null, stop: Number(x.stop), steps: Number(x.steps), done: !!x.done }));
  }
  async roadFork(peer: number, week: number, stop: number, fork: string): Promise<boolean> {
    return !!(await this.rpc("c_road_fork", { p_peer: peer, p_week: week, p_stop: stop, p_fork: fork }));
  }
  roadPay(peer: number, gold: number, ore: number, herb: number): Promise<unknown> {
    return this.rpc("c_road_pay", { p_peer: peer, p_gold: gold, p_ore: ore, p_herb: herb });
  }
  async roadFinish(peer: number, week: number, min: number): Promise<{ first: boolean; ids: number[] }> {
    const r = await this.rpc("c_road_finish", { p_peer: peer, p_week: week, p_min: min });
    return { first: !!r?.first, ids: (r?.ids ?? []).map(Number) };
  }
  chestAdd(users: number[], n: number): Promise<unknown> {
    return users.length ? this.rpc("c_chest_add", { p_users: users, p_n: n }) : Promise.resolve();
  }
  /** 1 - нашёл первым, 0 - уже нашли, -1 - не в счёт. */
  async secretClaim(peer: number, day: string, user: number, word: string): Promise<number> {
    return Number((await this.rpc("c_secret_claim", { p_peer: peer, p_day: day, p_user: user, p_word: word })) ?? -1);
  }
  async secretGet(peer: number, day: string): Promise<{ u: number; word: string } | null> {
    const r = await this.rpc("c_secret_get", { p_peer: peer, p_day: day });
    return r?.u ? { u: Number(r.u), word: String(r.word) } : null;
  }
  async chestTake(user: number): Promise<number> {
    return Number((await this.rpc("c_chest_take", { p_user: user })) ?? 0);
  }
  chestTold(user: number, n: number): Promise<unknown> {
    return this.rpc("c_chest_told", { p_user: user, p_n: n });
  }
  async chestGet(user: number): Promise<number> {
    return Number((await this.rpc("c_chest_get", { p_user: user })) ?? 0);
  }
  async league(from: string, to: string, limit: number): Promise<{ peer: number; title: string | null; score: number; people: number }[]> {
    const r = (await this.rpc("c_league", { p_from: from, p_to: to, p_limit: limit })) ?? [];
    return r.map((x: any) => ({ peer: Number(x.peer), title: x.title ?? null, score: Number(x.score), people: Number(x.people) }));
  }
  leaguePay(peer: number, gold: number): Promise<unknown> {
    return this.rpc("c_league_pay", { p_peer: peer, p_gold: gold });
  }
  async lampDay(day: string, min: number): Promise<number> {
    return Number((await this.rpc("g_lamp_day", { p_day: day, p_min: min })) ?? 0);
  }
  async lampMe(user: number): Promise<number> {
    return Number((await this.rpc("g_lamp_me", { p_user: user })) ?? 0);
  }
  async lampTitles(need: number, code: string): Promise<number[]> {
    return ((await this.rpc("g_lamp_titles", { p_need: need, p_code: code })) ?? []).map(Number);
  }
  async titleAdd(id: number, code: string): Promise<boolean> {
    return !!(await this.rpc("g_title_add", { p_id: id, p_code: code }));
  }
  async activePlayers(days: number, limit = 1000): Promise<Player[]> {
    return ((await this.rpc("g_active_players", { p_days: days, p_limit: limit })) ?? []).map(toPlayer);
  }
  async arenaPick(id: number, rating: number, minLevel: number, limit = 12): Promise<Player[]> {
    return ((await this.rpc("g_arena_pick", { p_id: id, p_rating: rating, p_min_level: minLevel, p_limit: limit })) ?? []).map(toPlayer);
  }
  arenaAdjust(id: number, delta: number): Promise<{ arena: number } | null> {
    return this.rpc("g_arena_adjust", { p_id: id, p_delta: delta });
  }
  /** живые игроки по победам за текущую неделю */
  async weekTop(week: number, limit = 5): Promise<{ name: string; level: number; n: number }[]> {
    return ((await this.rpc("g_week_top", { p_week: week, p_limit: limit })) ?? []).map((x: any) => ({ name: String(x.name), level: Number(x.level), n: Number(x.n) }));
  }
  async seasonNow(): Promise<number> {
    return Number(await this.rpc("g_season_now", {}));
  }
  /** gift - сколько подарка месяца досталось (0 - не хватило очков или подарка в этом сезоне нет) */
  seasonClose(sid: number, gems: number[], gift: { min: number; kind: string; n: number } | null = null): Promise<{ id: number; rank: number; gems: number; sp: number; gift: number }[] | null> {
    return this.rpc("g_season_close", { p_sid: sid, p_gems: gems, p_gift: gift });
  }

  async buildState(player: number): Promise<BuildState> {
    const r = await this.rpc("g_build_state", { p_player: player });
    const n = (x: any, keys: string[]) => Object.fromEntries(keys.map((k) => [k, Number(x[k])]));
    return {
      cur: r.cur ? { ...n(r.cur, ["id", "need_ore", "need_herb", "need_gold", "ore", "herb", "gold", "people"]), key: r.cur.key, my: n(r.cur.my, ["ore", "herb", "gold"]), top: people(r.cur.top) } as any : null,
      done: Number(r.done), pend: r.pend.map((x: any) => ({ key: x.key, ...n(x, ["id", "share", "rank"]) })),
    };
  }
  buildOpen(key: string, ore: number, herb: number, gold: number): Promise<unknown> {
    return this.rpc("g_build_open", { p_key: key, p_ore: ore, p_herb: herb, p_gold: gold });
  }
  async buildGive(player: number, kind: string, amount: number, cap: number): Promise<{ id: number; key: string; took: number; done: boolean; people?: number[] }> {
    const r = await this.rpc("g_build_give", { p_player: player, p_kind: kind, p_amount: amount, p_cap: cap });
    return { id: Number(r.id), key: r.key, took: Number(r.took), done: !!r.done, people: r.people?.map(Number) };
  }
  buildClaimed(player: number, ids: number[]): Promise<unknown> {
    return this.rpc("g_build_claimed", { p_player: player, p_ids: ids });
  }
  async buildList(limit: number, offset: number): Promise<{ total: number; list: { key: string; done_at: string; people: number; top: Builder[] }[] }> {
    const r = await this.rpc("g_build_list", { p_limit: limit, p_offset: offset });
    return { total: Number(r.total), list: r.list.map((x: any) => ({ key: x.key, done_at: x.done_at, people: Number(x.people), top: people(x.top) })) };
  }

  async wbState(player: number): Promise<WbState | null> {
    const r = await this.rpc("g_wb_state", { p_player: player });
    if (!r) return null;
    return {
      ...r, id: Number(r.id), max_hp: Number(r.max_hp), hp: Number(r.hp), killer: r.killer == null ? null : Number(r.killer),
      my_dmg: Number(r.my_dmg), my_hits: Number(r.my_hits ?? 0), my_rank: Number(r.my_rank), fighters: Number(r.fighters),
      top: (r.top ?? []).map((t: any) => ({ id: Number(t.id), name: t.name, dmg: Number(t.dmg) })),
    };
  }
  wbSpawn(key: string, name: string, hp: number, hours: number, pause: number): Promise<{ id: number } | null> {
    return this.rpc("g_wb_spawn", { p_key: key, p_name: name, p_hp: hp, p_hours: hours, p_pause_hours: pause });
  }
  async wbHit(player: number, dmg: number, max = 0): Promise<{ id: number; hp: number; max_hp: number; dealt: number; killed_now: boolean }> {
    const r = await this.rpc("g_wb_hit", { p_player: player, p_dmg: dmg, p_max: max });
    return { id: Number(r.id), hp: Number(r.hp), max_hp: Number(r.max_hp), dealt: Number(r.dealt), killed_now: !!r.killed_now };
  }
  wbExpire(): Promise<unknown> {
    return this.rpc("g_wb_expire", {});
  }
  async wbUnrewarded(): Promise<{ id: number; key: string; name: string; killed: boolean; killer: number | null; hitters: { id: number; dmg: number; level: number }[] }[]> {
    return ((await this.rpc("g_wb_unrewarded", {})) ?? []).map((b: any) => ({
      ...b, id: Number(b.id), killer: b.killer == null ? null : Number(b.killer),
      hitters: b.hitters.map((h: any) => ({ id: Number(h.id), dmg: Number(h.dmg), level: Number(h.level) })),
    }));
  }
  async wbSetRewards(boss: number, rewards: { id: number; reward: WbReward }[]): Promise<boolean> {
    return !!(await this.rpc("g_wb_set_rewards", { p_boss: boss, p_rewards: rewards }))?.ok;
  }
  async wbPending(player: number): Promise<{ boss: number; name: string; killed: boolean; reward: WbReward }[]> {
    return ((await this.rpc("g_wb_pending", { p_player: player })) ?? []).map((x: any) => ({ ...x, boss: Number(x.boss) }));
  }
  async wbHistory(limit: number, offset: number, player: number): Promise<{ total: number; list: WbHist[] }> {
    const r = await this.rpc("g_wb_history", { p_limit: limit, p_offset: offset, p_player: player });
    return {
      total: Number(r?.total ?? 0),
      list: (r?.list ?? []).map((b: any) => ({
        ...b, id: Number(b.id), max_hp: Number(b.max_hp), hp: Number(b.hp), fighters: Number(b.fighters), hits: Number(b.hits),
        killer: b.killer == null ? null : Number(b.killer), killer_num: b.killer_num == null ? null : Number(b.killer_num),
        my_rank: b.my_rank == null ? null : Number(b.my_rank),
      })),
    };
  }
  async wbDetail(boss: number, player: number, limit: number, offset: number): Promise<WbDetail | null> {
    const b = await this.rpc("g_wb_detail", { p_boss: boss, p_player: player, p_limit: limit, p_offset: offset });
    if (!b) return null;
    const row = (r: any): WbRow => ({ ...r, id: Number(r.id), place: Number(r.place), dmg: Number(r.dmg), hits: Number(r.hits), num: r.num == null ? null : Number(r.num), level: Number(r.level ?? 0) });
    return {
      ...b, id: Number(b.id), max_hp: Number(b.max_hp), hp: Number(b.hp), fighters: Number(b.fighters), hits: Number(b.hits), dmg: Number(b.dmg),
      killer: b.killer == null ? null : Number(b.killer), killer_num: b.killer_num == null ? null : Number(b.killer_num),
      rows: (b.rows ?? []).map(row), me: b.me ? row({ ...b.me, id: player }) : null,
    };
  }
  wbNote(boss: number, player: number, note: Record<string, unknown>): Promise<unknown> {
    return this.rpc("g_wb_note", { p_boss: boss, p_player: player, p_note: note });
  }
  wbMarkClaimed(player: number, bosses: number[]): Promise<unknown> {
    return this.rpc("g_wb_mark_claimed", { p_player: player, p_bosses: bosses });
  }

  marketList(seller: number, itemId: number, price: number, maxLots: number): Promise<{ id: number }> {
    return this.rpc("g_market_list", { p_seller: seller, p_item: itemId, p_price: price, p_max_lots: maxLots });
  }
  async marketBuy(buyer: number, lot: number, invMax: number, fee: number): Promise<{ item: Item; price: number; seller: number; pay: number }> {
    const r = await this.rpc("g_market_buy", { p_buyer: buyer, p_lot: lot, p_inv_max: invMax, p_fee: fee });
    return { ...r, price: Number(r.price), seller: Number(r.seller), pay: Number(r.pay) };
  }
  marketCancel(seller: number, lot: number, invMax: number): Promise<{ item: Item }> {
    return this.rpc("g_market_cancel", { p_seller: seller, p_lot: lot, p_inv_max: invMax });
  }
  async marketPage(slot: string | null, offset: number, limit: number): Promise<{ total: number; lots: Lot[] }> {
    const r = await this.rpc("g_market_page", { p_slot: slot, p_offset: offset, p_limit: limit });
    return { total: Number(r.total), lots: (r.lots ?? []).map((l: any) => ({ ...l, id: Number(l.id), seller: Number(l.seller), price: Number(l.price) })) };
  }
  async marketLot(id: number): Promise<(Lot & { status: string }) | null> {
    const l = await this.rpc("g_market_lot", { p_lot: id });
    return l ? { ...l, id: Number(l.id), seller: Number(l.seller), price: Number(l.price) } : null;
  }
  async marketMine(seller: number): Promise<{ id: number; item: Item; price: number }[]> {
    return ((await this.rpc("g_market_mine", { p_seller: seller })) ?? []).map((l: any) => ({ ...l, id: Number(l.id), price: Number(l.price) }));
  }

  async refSet(invitee: number, inviter: number): Promise<boolean> {
    return !!(await this.rpc("g_ref_set", { p_invitee: invitee, p_inviter: inviter }))?.ok;
  }
  async refGet(invitee: number): Promise<{ inviter: number; rewarded: boolean } | null> {
    const r = await this.rpc("g_ref_get", { p_invitee: invitee });
    return r ? { inviter: Number(r.inviter), rewarded: !!r.rewarded } : null;
  }
  async refReward(invitee: number, gems: number): Promise<number | null> {
    const r = await this.rpc("g_ref_reward", { p_invitee: invitee, p_gems: gems });
    return r ? Number(r.inviter) : null;
  }
  /** Цепочка пригласивших: [1-й уровень, 2-й, 3-й]. */
  async refChain(invitee: number): Promise<number[]> {
    return ((await this.rpc("g_ref_chain", { p_invitee: invitee })) ?? []).map(Number);
  }
  /** Сеть по уровням 1-3: всего и дошедших до награды. */
  async refTree(inviter: number): Promise<{ lvl: number; all: number; rewarded: number }[]> {
    return ((await this.rpc("g_ref_tree", { p_inviter: inviter })) ?? []).map((r: any) => ({ lvl: Number(r.lvl), all: Number(r.all), rewarded: Number(r.rewarded) }));
  }
  /** Номер героя (админ). null - нет героя. */
  async adminNum(id: number, num: number): Promise<{ old: number; num: number } | null> {
    const r = await this.rpc("g_admin_num", { p_id: id, p_num: num });
    return r ? { old: Number(r.old), num: Number(r.num) } : null;
  }
  async broadcastIds(): Promise<number[]> {
    return ((await this.rpc("g_broadcast_ids", {})) ?? []).map(Number);
  }
  dailyReport(): Promise<Record<string, any>> {
    return this.rpc("g_daily_report", {});
  }
  /** Золото за сутки: появилось, потрачено, всего у героев (считает триггер в базе). */
  goldReport(): Promise<GoldReport> {
    return this.rpc("g_gold_report", {});
  }
  /** Человек сам зашёл в этот день (по Москве). */
  async visit(player: number, day: string, dm: boolean): Promise<boolean> {
    return !!(await this.rpc("g_visit", { p_player: player, p_day: day, p_dm: dm }))?.ok;
  }
  retention(today: string): Promise<Retention> {
    return this.rpc("g_retention", { p_today: today });
  }
  async refCount(inviter: number): Promise<{ all: number; rewarded: number }> {
    const r = await this.rpc("g_ref_count", { p_inviter: inviter });
    return { all: Number(r?.all ?? 0), rewarded: Number(r?.rewarded ?? 0) };
  }

  guildBind(leader: number, peer: number): Promise<GuildRow> {
    return this.rpc("g_guild_bind", { p_leader: leader, p_peer: peer });
  }
  async guildByPeer(peer: number): Promise<GuildRow | null> {
    const g = await this.rpc("g_guild_by_peer", { p_peer: peer });
    return g ? { ...g, id: Number(g.id), leader: Number(g.leader) } : null;
  }

  private logged = new Map<string, number>();
  /** Одинаковую ошибку пишем не чаще раза в минуту: иначе журнал легко забить. */
  logError(place: string, msg: string): Promise<unknown> {
    const k = place + msg.slice(0, 120), t = Date.now();
    if (t - (this.logged.get(k) ?? 0) < 60_000) return Promise.resolve();
    if (this.logged.size > 500) this.logged.clear();
    this.logged.set(k, t);
    return this.rpc("g_log_error", { p_place: place, p_msg: msg });
  }
  async errors(limit = 10): Promise<{ at: string; place: string; msg: string }[]> {
    return (await this.rpc("g_errors", { p_limit: limit })) ?? [];
  }
  async find(q: string, limit = 10): Promise<{ id: number; num: number; name: string; level: number; cls: ClassId; banned: boolean; seen: string }[]> {
    return ((await this.rpc("g_find", { p_q: q, p_limit: limit })) ?? []).map((r: any) => ({ ...r, id: Number(r.id), num: Number(r.num) }));
  }

  // беседы: новое
  async chatTopPeriod(peer: number, days: number, limit = 10): Promise<{ user_id: number; msgs: number }[]> {
    return ((await this.rpc("c_top_period", { p_peer: peer, p_days: days, p_limit: limit })) ?? []).map((r: any) => ({ user_id: Number(r.user_id), msgs: Number(r.msgs) }));
  }
  repGive(peer: number, user: number, n: number): Promise<unknown> {
    return this.rpc("c_rep_give", { p_peer: peer, p_user: user, p_n: n });
  }
  async dailyPick(peer: number, kind: string, count: number): Promise<number[]> {
    return ((await this.rpc("c_daily_pick", { p_peer: peer, p_kind: kind, p_count: count })) ?? []).map(Number);
  }

  // ---------- беседы ----------

  chatOnMessage(peer: number, user: number, x?: { spark: boolean; week: number; hits: number[]; need: number[]; who: boolean[] }): Promise<{
    /** пора задать вопрос на скорость; вопрос ждёт ответа */
    ask?: boolean; quick?: boolean;
    /** болтливому Элю пора вставить слово */
    say?: boolean;
    muted: boolean; muted_until: string | null; banned: boolean; role: number; antilink: boolean;
    antimat?: boolean; antiflood?: boolean; flood_n?: number; quiz?: boolean; captcha?: boolean; trig?: boolean;
    cext?: ChatExt; immune?: number; ignore?: boolean; aw?: string;
    /** искра за сообщение: опыт стал и был; закрылись ряды бинго */
    sp?: { xp: number; was: number } | null; bg?: { fresh: number; rows: number; pay: number; who: number } | null;
  }> {
    return this.rpc("c_on_message", { p_peer: peer, p_user: user, ...(x ? { p_x: x } : {}) });
  }
  async sparkGet(peer: number, user: number, day: string): Promise<{ n: number; xp: number; got: number; place: number }> {
    const r = await this.rpc("c_spark_get", { p_peer: peer, p_user: user, p_day: day });
    return { n: Number(r.n), xp: Number(r.xp), got: Number(r.got), place: Number(r.place) };
  }
  /** Начислить или снять искры; null - не хватает. */
  /** Искры за победу в игре беседы: общий дневной предел. Сколько дали. */
  sparkWin(peer: number, user: number, n: number, day: string, cap: number): Promise<number> {
    return this.rpc("c_spark_win", { p_peer: peer, p_user: user, p_n: n, p_day: day, p_cap: cap });
  }
  /** Привязанность за общее дело: дневной предел на пару. */
  bondAct(peer: number, u: number, v: number, xp: number, day: string, cap: number): Promise<number> {
    return this.rpc("c_bond_act", { p_peer: peer, p_u: u, p_v: v, p_xp: xp, p_day: day, p_cap: cap });
  }
  async sparkAdd(peer: number, user: number, n: number): Promise<number | null> {
    const r = await this.rpc("c_spark_add", { p_peer: peer, p_user: user, p_n: n });
    return r === null ? null : Number(r);
  }
  sparkMany(peer: number, list: { u: number; n: number }[]): Promise<unknown> {
    return this.rpc("c_spark_many", { p_peer: peer, p_list: list });
  }
  async sparkTop(peer: number, limit: number): Promise<{ u: number; xp: number }[]> {
    return ((await this.rpc("c_spark_top", { p_peer: peer, p_limit: limit })) ?? []).map((r: any) => ({ u: Number(r.u), xp: Number(r.xp) }));
  }
  async bingoGet(peer: number, week: number): Promise<{ got: Record<string, { n: number; u: number[] }>; rows: number[] } | null> {
    return (await this.rpc("c_bingo_get", { p_peer: peer, p_week: week })) ?? null;
  }
  async whisperChats(user: number): Promise<{ peer: number; title: string | null }[]> {
    return ((await this.rpc("c_whisper_chats", { p_user: user })) ?? []).map((r: any) => ({ peer: Number(r.peer), title: r.title }));
  }
  async chatMember(peer: number, user: number): Promise<ChatMember> {
    const m = await this.rpc("c_member", { p_peer: peer, p_user: user });
    return {
      ...m, user_id: Number(m.user_id), partner: m.partner == null ? null : Number(m.partner),
      ban_by: m.ban_by == null ? null : Number(m.ban_by), invited_by: m.invited_by == null ? null : Number(m.invited_by),
      awards: m.awards ?? [], ext: m.ext ?? {},
    };
  }
  /** Общая анкета: одна на все беседы. null - человек её не включал. */
  async person(user: number): Promise<PersonCard | null> {
    return (await this.rpc("c_person", { p_user: user })) ?? null;
  }
  // вопросы игроков помощнику
  async askNew(user: number, body: string, max: number): Promise<number | null> {
    const r = await this.rpc("g_ask_new", { p_user: user, p_body: body, p_max: max });
    return r == null ? null : Number(r);
  }
  async askOpen(limit: number): Promise<{ n: number; list: { id: number; user_id: number; body: string; at: string }[] }> {
    const r = await this.rpc("g_ask_open", { p_limit: limit });
    return { n: Number(r?.n ?? 0), list: (r?.list ?? []).map((x: any) => ({ ...x, id: Number(x.id), user_id: Number(x.user_id) })) };
  }
  private askRow = (x: any) => (x ? { ...x, id: Number(x.id), user_id: Number(x.user_id) } : null);
  async askGet(id: number): Promise<{ id: number; user_id: number; body: string; at: string; state: string } | null> {
    return this.askRow(await this.rpc("g_ask_get", { p_id: id }));
  }
  /** answer null - закрыть без ответа. Второй раз тот же вопрос не закрыть: вернёт null. */
  async askDone(id: number, by: number, answer: string | null): Promise<{ id: number; user_id: number; body: string } | null> {
    return this.askRow(await this.rpc("g_ask_done", { p_id: id, p_by: by, p_answer: answer }));
  }
  /** Анкеты тех, кто недавно писал в беседу. */
  async abouts(peer: number): Promise<{ u: number; t: string }[]> {
    return ((await this.rpc("c_abouts", { p_peer: peer })) ?? []).map((x: any) => ({ u: Number(x.u), t: String(x.t) }));
  }
  /** Беседы, которые ожили через неделю после того, как в них позвали бота: награда уже начислена. */
  async chatAlive(x: { people: number; days: number; msgs: number; gems: number; max: number }): Promise<{ peer: number; by: number; people: number; title: string | null }[]> {
    return ((await this.rpc("g_chat_alive", { p_people: x.people, p_days: x.days, p_msgs: x.msgs, p_gems: x.gems, p_max: x.max })) ?? []).map((r: any) => ({ ...r, peer: Number(r.peer), by: Number(r.by) }));
  }
  async saved(user: number, peer: number): Promise<PersonCard | null> {
    return (await this.rpc("c_saved", { p_user: user, p_peer: peer })) ?? null;
  }
  personSet(user: number, v: PersonCard | null): Promise<unknown> {
    return this.rpc("c_person_set", { p_user: user, p_v: v });
  }
  /** Участник для карточки: чего он не написал в этой беседе, берём из общей анкеты. */
  async cardOf(peer: number, user: number): Promise<ChatMember & { shared: PersonCard | null }> {
    const [m, g] = await Promise.all([this.chatMember(peer, user), this.person(user)]), e = { ...(m.ext ?? {}) };
    if (!g || e.ng) return { ...m, shared: g };
    if (!e.motto && g.motto) e.motto = g.motto;
    if (!e.bd && g.bd) { e.bd = g.bd; if (g.by) e.by = g.by; }
    return { ...m, about: m.about || g.about || null, nick: m.nick || g.nick || null, ext: e, shared: g };
  }
  async chat(peer: number): Promise<ChatRow> {
    const c = await this.rpc("c_chat", { p_peer: peer });
    return { ...c, admins: (c.admins ?? []).map(Number), ext: c.ext ?? {} };
  }
  async newcomer(user: number): Promise<{ all: number; month: number }> {
    const r = await this.rpc("c_newcomer", { p_user: user });
    return { all: Number(r?.all ?? 0), month: Number(r?.month ?? 0) };
  }
  async newbiesDue(now: string): Promise<{ peer_id: number; user_id: number; d: number; warned: boolean }[]> {
    return ((await this.rpc("c_newbies_due", { p_now: now })) ?? []).map((x: any) => ({ ...x, peer_id: Number(x.peer_id), user_id: Number(x.user_id) }));
  }
  // блог на сайте и ответы в комментариях
  blog(slugs: string[], who: string): Promise<Record<string, { s: number; l: number; d: number; me: number }>> {
    return this.rpc("g_blog", { p_slugs: slugs, p_who: who });
  }
  async blogSee(slug: string, who: string, ip: string, v: number | null, max: number): Promise<boolean> {
    return !!(await this.rpc("g_blog_see", { p_slug: slug, p_who: who, p_ip: ip, p_v: v, p_max: max }));
  }
  async wallTake(u: number, day: string, max: number): Promise<boolean> {
    return !!(await this.rpc("g_wall_take", { p_u: u, p_d: day, p_max: max }));
  }
  // РП-действия
  async rpList(peer: number): Promise<RpRow[]> {
    return (await this.rpc("c_rp_list", { p_peer: peer })) ?? [];
  }
  rpAdd(peer: number, word: string, emoji: string, body: string, hot: boolean, author: number, max: number): Promise<"ok" | "dup" | "full"> {
    return this.rpc("c_rp_add", { p_peer: peer, p_word: word, p_emoji: emoji, p_body: body, p_hot: hot, p_author: author, p_max: max });
  }
  async rpDel(peer: number, word: string): Promise<boolean> {
    return !!(await this.rpc("c_rp_del", { p_peer: peer, p_word: word }));
  }
  rpDelId(id: number): Promise<string | null> {
    return this.rpc("c_rp_del_id", { p_id: id });
  }
  rpBad(peer: number, word: string, user: number): Promise<{ again?: boolean; id: number; word: string; body: string; author: number; n: number; off: boolean } | null> {
    return this.rpc("c_rp_bad", { p_peer: peer, p_word: word, p_user: user });
  }
  async rpHit(peer: number, a: number, b: number[], act: string): Promise<number> {
    return Number(await this.rpc("c_rp_hit", { p_peer: peer, p_a: a, p_b: b, p_act: act })) || 0;
  }
  rpTop(peer: number): Promise<RpTop> {
    return this.rpc("c_rp_top", { p_peer: peer });
  }
  rpMine(peer: number, u: number): Promise<{ did: number; got: number; fav: { act: string; n: number }[]; last: string[] }> {
    return this.rpc("c_rp_mine", { p_peer: peer, p_u: u });
  }
  async rpPair(peer: number, a: number, b: number): Promise<{ a: number; act: string; n: number }[]> {
    return (await this.rpc("c_rp_pair", { p_peer: peer, p_a: a, p_b: b })) ?? [];
  }

  // беседы, часть 3
  /** Беседы без ссылки в «топе бесед», где админ её не выключал (toplink.ts). pla - когда бот предупредил, мс. */
  async plDue(limit: number): Promise<{ peer: number; pla: number | null; plf: number }[]> {
    const r = (await this.rpc("c_pl_due", { p_limit: limit })) ?? [];
    return r.map((x: any) => ({ peer: Number(x.peer), pla: x.pla == null ? null : Number(x.pla), plf: Number(x.plf ?? 0) }));
  }
  async chatExt(peer: number, patch: Record<string, unknown>): Promise<ChatExt> {
    return (await this.rpc("c_chat_ext", { p_peer: peer, p_patch: patch })) ?? {};
  }
  async memberExt(peer: number, user: number, patch: Record<string, unknown>): Promise<MemberExt> {
    return (await this.rpc("c_member_ext", { p_peer: peer, p_user: user, p_patch: patch })) ?? {};
  }
  async extList(peer: number, key: string, limit = 50): Promise<{ user_id: number; v: any; role: number; nick: string | null }[]> {
    return ((await this.rpc("c_ext_list", { p_peer: peer, p_key: key, p_limit: limit })) ?? []).map((r: any) => ({ ...r, user_id: Number(r.user_id) }));
  }
  async userDays(peer: number, user: number, days: number): Promise<{ msgs: number; place: number; total: number; days: number }> {
    const r = await this.rpc("c_user_days", { p_peer: peer, p_user: user, p_days: days });
    return { msgs: Number(r?.msgs ?? 0), place: Number(r?.place ?? 1), total: Number(r?.total ?? 0), days: Number(r?.days ?? 0) };
  }
  async chatClear(peer: number, kind: string, below = 5): Promise<number> {
    return Number(await this.rpc("c_clear", { p_peer: peer, p_kind: kind, p_below: below }));
  }
  autonote(peer: number, name: string, every: number): Promise<unknown> {
    return this.rpc("c_autonote", { p_peer: peer, p_name: name, p_every: every });
  }
  async autonoteDue(limit = 50): Promise<{ peer_id: number; name: string; body: string }[]> {
    return ((await this.rpc("c_autonote_due", { p_limit: limit })) ?? []).map((r: any) => ({ ...r, peer_id: Number(r.peer_id) }));
  }
  async invited(peer: number, by: number): Promise<number[]> {
    return ((await this.rpc("c_invited", { p_peer: peer, p_by: by })) ?? []).map(Number);
  }
  async ttt(op: "new" | "accept" | "move" | "quit", peer: number, id: number, user: number, other = 0, cell = 0): Promise<Ttt> {
    const r = await this.rpc("c_ttt", { p_op: op, p_peer: peer, p_id: id, p_user: user, p_other: other, p_cell: cell });
    return { ...r, id: Number(r.id), peer_id: Number(r.peer_id), x: Number(r.x), o: Number(r.o), turn: Number(r.turn), winner: r.winner == null ? null : Number(r.winner) };
  }
  // платные функции бесед (paid.ts)
  /** Поднять беседу в «топе бесед» на n суток за n*price 💎 героя. */
  async upBuy(peer: number, user: number, n: number, price: number, slots: number, now: number): Promise<{ ok: boolean; reason?: string; until?: number; cost?: number; left?: number; have?: number; free_at?: number }> {
    const r = (await this.rpc("c_up_buy", { p_peer: peer, p_user: user, p_days: n, p_price: price, p_slots: slots, p_now: new Date(now).toISOString() })) ?? {};
    const ms = (x: unknown) => x == null ? undefined : Date.parse(String(x));
    return { ...r, until: ms(r.until), free_at: ms(r.free_at), cost: r.cost == null ? undefined : Number(r.cost), left: r.left == null ? undefined : Number(r.left), have: r.have == null ? undefined : Number(r.have) };
  }
  /** До какого момента беседа поднята (null - не поднималась). */
  async upGet(peer: number): Promise<number | null> {
    const r = await this.rpc("c_up_get", { p_peer: peer });
    return r == null ? null : Date.parse(String(r));
  }
  /** Положить n 💎 героя в копилку беседы. */
  async potPut(peer: number, user: number, n: number, now: number): Promise<{ ok: boolean; reason?: string; pot?: number; left?: number; have?: number }> {
    const r = (await this.rpc("c_pot_put", { p_peer: peer, p_user: user, p_n: n, p_now: new Date(now).toISOString() })) ?? {};
    return { ...r, pot: r.pot == null ? undefined : Number(r.pot), left: r.left == null ? undefined : Number(r.left), have: r.have == null ? undefined : Number(r.have) };
  }
  async potView(peer: number): Promise<{ pot: number; log: { user_id: number; kind: string; gems: number; at: number }[] }> {
    const r = (await this.rpc("c_pot_view", { p_peer: peer })) ?? {};
    return { pot: Number(r.pot ?? 0), log: (r.log ?? []).map((x: any) => ({ user_id: Number(x.user_id), kind: String(x.kind), gems: Number(x.gems), at: Date.parse(String(x.at)) })) };
  }
  /** Поднять беседу за 💎 из её копилки. */
  async upPot(peer: number, user: number, n: number, price: number, slots: number, now: number): Promise<{ ok: boolean; reason?: string; until?: number; cost?: number; left?: number; have?: number; free_at?: number }> {
    const r = (await this.rpc("c_up_pot", { p_peer: peer, p_user: user, p_days: n, p_price: price, p_slots: slots, p_now: new Date(now).toISOString() })) ?? {};
    const ms = (x: unknown) => x == null ? undefined : Date.parse(String(x));
    return { ...r, until: ms(r.until), free_at: ms(r.free_at), cost: r.cost == null ? undefined : Number(r.cost), left: r.left == null ? undefined : Number(r.left), have: r.have == null ? undefined : Number(r.have) };
  }
  /** Купить или продлить Премиум беседы: из копилки или своими 💎 героя. */
  async premBuy(peer: number, user: number, price: number, days: number, pot: boolean, now: number): Promise<{ ok: boolean; reason?: string; until?: number; left?: number; have?: number }> {
    const r = (await this.rpc("c_prem_buy", { p_peer: peer, p_user: user, p_price: price, p_days: days, p_pot: pot, p_now: new Date(now).toISOString() })) ?? {};
    return { ...r, until: r.until == null ? undefined : Date.parse(String(r.until)), left: r.left == null ? undefined : Number(r.left), have: r.have == null ? undefined : Number(r.have) };
  }
  async premGet(peer: number): Promise<{ until: number | null; mark: string | null; pot: number }> {
    const r = (await this.rpc("c_prem_get", { p_peer: peer })) ?? {};
    return { until: r.until == null ? null : Date.parse(String(r.until)), mark: r.mark ?? null, pot: Number(r.pot ?? 0) };
  }
  premMark(peer: number, mark: string | null): Promise<unknown> {
    return this.rpc("c_prem_mark", { p_peer: peer, p_mark: mark });
  }
  /** Беседы с Премиумом сейчас: номер → знак (пустая строка - знака нет). */
  async premList(now: number): Promise<Map<number, string>> {
    const r = (await this.rpc("c_prem_list", { p_now: new Date(now).toISOString() })) ?? [];
    return new Map(r.map((x: any) => [Number(x.peer_id), String(x.mark ?? "")]));
  }
  /** Раз в день: продление Премиума из копилки и золото в казну. */
  async premTick(price: number, days: number, gold: number, day: string, now: number): Promise<{ renewed: number[]; paid: number }> {
    const r = (await this.rpc("c_prem_tick", { p_price: price, p_days: days, p_gold: gold, p_day: day, p_now: new Date(now).toISOString() })) ?? {};
    return { renewed: (r.renewed ?? []).map(Number), paid: Number(r.paid ?? 0) };
  }
  /** Поднятые сейчас беседы. */
  async upList(now: number): Promise<{ peer_id: number; title: string | null; title_ts: string | null; link: string | null; until: number }[]> {
    return ((await this.rpc("c_up_list", { p_now: new Date(now).toISOString() })) ?? []).map((x: any) => ({ ...x, peer_id: Number(x.peer_id), until: Date.parse(String(x.until)) }));
  }
  /** Беседы за сегодня по Москве: по сообщениям, с искрами беседы за сегодня и итогами по всем. */
  async chatToday(limit: number): Promise<ChatToday> {
    const r = (await this.rpc("c_chat_today", { p_limit: limit })) ?? {};
    return {
      chats: Number(r.chats ?? 0), msgs: Number(r.msgs ?? 0),
      list: (r.list ?? []).map((x: any) => ({ ...x, peer_id: Number(x.peer_id), msgs: Number(x.msgs), sparks: Number(x.sparks), place: Number(x.place) })),
    };
  }
  async chatRating(limit: number, peer: number | null, days = 7): Promise<ChatRating> {
    const r = await this.rpc("c_chat_rating", { p_limit: limit, p_peer: peer ?? 0, p_days: days });
    const row = (x: any): ChatRatingRow => ({ ...x, peer_id: Number(x.peer_id), place: Number(x.place) });
    return { total: Number(r?.total ?? 0), list: (r?.list ?? []).map(row), me: r?.me ? row(r.me) : null, hidden: !!r?.hidden };
  }
  chatTitles(rows: { peer_id: number; title: string }[]): Promise<unknown> {
    return this.rpc("c_chat_titles", { p_rows: rows });
  }
  chatSet(
    peer: number,
    key: "welcome" | "rules" | "antilink" | "antimat" | "antiflood" | "captcha" | "hidden" | "warn_limit" | "antibots" | "leave_kick" | "access",
    value: string,
  ): Promise<unknown> {
    return this.rpc("c_chat_set", { p_peer: peer, p_key: key, p_value: value });
  }
  setupDue(now: number): Promise<number[]> {
    return this.rpc("c_setup_due", { p_now: now }).then((r) => ((r ?? []) as number[]).map(Number));
  }
  async setupTake(peer: number): Promise<boolean> {
    return !!(await this.rpc("c_setup_take", { p_peer: peer }));
  }
  chatSetAdmins(peer: number, admins: number[], botAdmin: boolean): Promise<unknown> {
    return this.rpc("c_set_admins", { p_peer: peer, p_admins: admins, p_bot_admin: botAdmin });
  }
  /** Голос за сообщение msg. ok - засчитан, turn - передумал, same - уже был, cap - хватит на сегодня, new - мало своих сообщений. */
  rep(peer: number, giver: number, target: number, msg: number, delta: number, cap: number, min: number): Promise<{ st: "ok" | "turn" | "same" | "cap" | "new"; rep: number; n: number; d?: number }> {
    return this.rpc("c_rep_vote", { p_peer: peer, p_giver: giver, p_target: target, p_msg: msg, p_delta: delta, p_cap: cap, p_min: min });
  }
  async chatTop(peer: number, by: "rep" | "msgs", limit = 10): Promise<{ user_id: number; rep: number; msgs: number }[]> {
    return ((await this.rpc("c_top", { p_peer: peer, p_by: by, p_limit: limit })) ?? []).map((r: any) => ({ ...r, user_id: Number(r.user_id) })).filter((r: { user_id: number }) => r.user_id > 0);
  }
  mute(peer: number, user: number, minutes: number): Promise<{ until: string | null }> {
    return this.rpc("c_mute", { p_peer: peer, p_user: user, p_minutes: minutes });
  }
  /** minutes: null - срок из настроек беседы, 0 - без срока */
  warn(peer: number, user: number, delta: number, by = 0, reason = "", minutes: number | null = null): Promise<{ warns: number; limit: number; kick: boolean; minutes?: number }> {
    return this.rpc("c_warn", { p_peer: peer, p_user: user, p_delta: delta, p_by: by, p_reason: reason, p_minutes: minutes });
  }
  /** с участником - его варны с причинами, без него - у кого они есть */
  warns(peer: number, user: number | null = null): Promise<unknown[]> {
    return this.rpc("c_warns", { p_peer: peer, p_user: user });
  }
  warnsExpire(): Promise<number> {
    return this.rpc("c_warns_expire", {});
  }
  // порядок в беседе: символы, графики, расписание, лимиты, перенос, кружки
  async charTop(peer: number, days: number, limit: number): Promise<{ u: number; n: number; m: number }[]> {
    return ((await this.rpc("c_char_top", { p_peer: peer, p_days: days, p_limit: limit })) ?? []).map((x: any) => ({ u: Number(x.u), n: Number(x.n), m: Number(x.m) }));
  }
  async userGraph(peer: number, user: number, days: number): Promise<{ day: string; msgs: number; chars: number }[]> {
    return ((await this.rpc("c_user_graph", { p_peer: peer, p_user: user, p_days: days })) ?? []).map((x: any) => ({ day: String(x.day), msgs: Number(x.msgs), chars: Number(x.chars) }));
  }
  async onlineDue(now: number, limit: number): Promise<number[]> {
    return ((await this.rpc("c_online_due", { p_now: new Date(now).toISOString(), p_limit: limit })) ?? []).map(Number);
  }
  onlinePut(peer: number, now: number, n: number): Promise<unknown> {
    return this.rpc("c_online_put", { p_peer: peer, p_now: new Date(now).toISOString(), p_n: n });
  }
  async onlineGet(peer: number, now: number): Promise<{ at: string; n: number }[]> {
    return ((await this.rpc("c_online_get", { p_peer: peer, p_now: new Date(now).toISOString() })) ?? []).map((x: any) => ({ at: String(x.at), n: Number(x.n) }));
  }
  async jobAdd(peer: number, u: number, cmd: string, next: number, every: number | null): Promise<number> {
    return Number((await this.rpc("c_job", { p_op: "add", p_peer: peer, p_x: { u, cmd, next: new Date(next).toISOString(), every } })).id);
  }
  jobDel(peer: number, id: number): Promise<unknown> {
    return this.rpc("c_job", { p_op: "del", p_peer: peer, p_x: { id } });
  }
  async jobs(peer: number): Promise<{ id: number; user_id: number; cmd: string; every: number | null; next: string }[]> {
    return ((await this.rpc("c_job", { p_op: "list", p_peer: peer })) ?? []).map((x: any) => ({ ...x, id: Number(x.id), user_id: Number(x.user_id) }));
  }
  async jobsTake(now: number, limit = 20): Promise<{ id: number; peer: number; u: number; cmd: string }[]> {
    return ((await this.rpc("c_jobs_take", { p_now: new Date(now).toISOString(), p_limit: limit })) ?? []).map((x: any) => ({ ...x, id: Number(x.id), peer: Number(x.peer), u: Number(x.u) }));
  }
  use(peer: number, user: number, cmd: string, max: number, gap: number, day: string, now: number): Promise<number> {
    return this.rpc("c_use", { p_peer: peer, p_user: user, p_cmd: cmd, p_max: max, p_gap: gap, p_day: day, p_now: new Date(now).toISOString() });
  }
  noteRank(peer: number, name: string, rank: number): Promise<unknown> {
    return this.rpc("c_note_rank", { p_peer: peer, p_name: name, p_rank: rank });
  }
  async noteRanks(peer: number): Promise<Record<string, number>> {
    return (await this.rpc("c_note_ranks", { p_peer: peer })) ?? {};
  }
  async circle(peer: number, op: "add" | "join" | "leave" | "kick" | "drop", x: Record<string, unknown>): Promise<{ id: number; name: string; owner: number }> {
    const r = await this.rpc("c_circle", { p_peer: peer, p_op: op, p_x: x });
    return { id: Number(r.id), name: String(r.name), owner: Number(r.owner) };
  }
  async circles(peer: number): Promise<{ id: number; name: string; owner: number; n: number; msgs: number }[]> {
    return ((await this.rpc("c_circles", { p_peer: peer })) ?? []).map((x: any) => ({ ...x, id: Number(x.id), owner: Number(x.owner) }));
  }
  async circleOf(peer: number, user: number): Promise<{ id: number; name: string; owner: number; who: number[] } | null> {
    const r = await this.rpc("c_circle_of", { p_peer: peer, p_user: user });
    return r ? { id: Number(r.id), name: String(r.name), owner: Number(r.owner), who: r.who.map(Number) } : null;
  }
  /** Все, у кого есть прозвище: здесь или в общей анкете. */
  callNames(peer: number): Promise<{ id: number; nick: string; m?: boolean }[]> {
    return this.rpc("c_callnames", { p_peer: peer });
  }
  nicks(peer: number): Promise<{ id: number; nick: string }[]> {
    return this.rpc("c_nicks", { p_peer: peer });
  }
  unionGuard(peer: number): Promise<UnionGuard | null> {
    return this.rpc("c_union_guard", { p_peer: peer });
  }
  unionStaff(peer: number, user: number, on: boolean): Promise<unknown> {
    return this.rpc("c_union_staff", { p_peer: peer, p_user: user, p_on: on });
  }
  async unionBan(union: number, user: number, on: boolean, minutes: number, reason: string, by: number): Promise<boolean> {
    const r: { ok: boolean } = await this.rpc("c_union_ban", { p_union: union, p_user: user, p_on: on, p_minutes: minutes, p_reason: reason, p_by: by });
    return r.ok;
  }
  unionBanned(peer: number, user: number): Promise<{ name: string; why: string | null; until: string | null } | null> {
    return this.rpc("c_union_banned", { p_peer: peer, p_user: user });
  }
  raidJoin(peer: number, user: number, n: number, lock: number): Promise<{ locked: boolean; ids?: number[] }> {
    return this.rpc("c_rush_join", { p_peer: peer, p_user: user, p_n: n, p_lock: lock });
  }
  raidOpen(peer: number): Promise<unknown> {
    return this.rpc("c_rush_open", { p_peer: peer });
  }
  moveApply(peer: number, kind: string, rows: MoveRow[], by: number): Promise<number> {
    return this.rpc("c_move_apply", { p_peer: peer, p_kind: kind, p_rows: rows, p_by: by });
  }
  chatBan(peer: number, user: number, banned: boolean): Promise<unknown> {
    return this.rpc("c_ban", { p_peer: peer, p_user: user, p_banned: banned });
  }
  // инструменты бесед: баны на срок, профиль, списки, триггеры, заметки, напоминания, опросы
  // ---------------- обжалование и расписания бесед ----------------
  private apl(r: any): Appeal | null {
    return r ? { ...r, id: Number(r.id), peer_id: Number(r.peer_id), user_id: Number(r.user_id), by_id: Number(r.by_id) } : null;
  }
  async aplNew(peer: number, user: number, by: number, kind: string, why: string): Promise<number> {
    return Number(await this.rpc("c_apl_new", { p_peer: peer, p_user: user, p_by: by, p_kind: kind, p_why: why }));
  }
  async aplGet(id: number): Promise<Appeal | null> {
    return this.apl(await this.rpc("c_apl_get", { p_id: id }));
  }
  async aplSend(id: number, user: number, body: string): Promise<Appeal | null> {
    return this.apl(await this.rpc("c_apl_send", { p_id: id, p_user: user, p_body: body }));
  }
  async aplDone(id: number, by: number, ok: boolean): Promise<Appeal | null> {
    return this.apl(await this.rpc("c_apl_done", { p_id: id, p_by: by, p_ok: ok }));
  }
  async wardChats(): Promise<{ peer: number; ext: Pick<ChatExt, "sl" | "age" | "aq"> }[]> {
    return ((await this.rpc("c_ward_chats", {})) ?? []).map((r: any) => ({ peer: Number(r.peer), ext: { sl: r.ext.sl ?? undefined, age: r.ext.age ?? undefined, aq: r.ext.aq ?? undefined } }));
  }
  async awardTop(peer: number, from: string): Promise<{ n: string; c: number } | null> {
    const r = await this.rpc("c_award_top", { p_peer: peer, p_from: from });
    return r ? { n: r.n, c: Number(r.c) } : null;
  }

  banSet(peer: number, user: number, banned: boolean, minutes: number, reason: string, by: number): Promise<unknown> {
    return this.rpc("c_ban_set", { p_peer: peer, p_user: user, p_banned: banned, p_minutes: minutes, p_reason: reason, p_by: by });
  }
  async amnesty(peer: number): Promise<number> {
    return Number((await this.rpc("c_amnesty", { p_peer: peer }))?.n ?? 0);
  }
  async inviters(peer: number, from: string | null, limit: number): Promise<{ id: number; n: number; here: number }[]> {
    return ((await this.rpc("c_inviters", { p_peer: peer, p_from: from, p_limit: limit })) ?? []).map((r: any) => ({ id: Number(r.id), n: Number(r.n), here: Number(r.here) }));
  }
  async brought(peer: number, by: number): Promise<{ id: number; left: boolean; at: string | null }[]> {
    return ((await this.rpc("c_brought", { p_peer: peer, p_by: by })) ?? []).map((r: any) => ({ id: Number(r.id), left: !!r.left, at: r.at }));
  }
  async kindTop(peer: number, kind: string, from: string, to: string, limit: number): Promise<{ id: number; n: number }[]> {
    return ((await this.rpc("c_kind_top", { p_peer: peer, p_kind: kind, p_from: from, p_to: to, p_limit: limit })) ?? []).map((r: any) => ({ id: Number(r.id), n: Number(r.n) }));
  }
  /** Ранги (a, n) или браки (a, b) тех, кого нет среди here. */
  async goneFix(peer: number, here: number[], kind: "rank" | "wed", go: boolean): Promise<{ a: number; b?: number; n?: number }[]> {
    return ((await this.rpc("c_gone_fix", { p_peer: peer, p_here: here, p_kind: kind, p_do: go })) ?? []).map((r: any) => ({ a: Number(r.a), ...(r.b ? { b: Number(r.b) } : {}), ...(r.n ? { n: Number(r.n) } : {}) }));
  }
  quickPut(peer: number, q: string, a: string[]): Promise<unknown> {
    return this.rpc("c_quick_put", { p_peer: peer, p_q: q, p_a: a });
  }
  quickHit(peer: number, a: string): Promise<{ a: string; secs: number } | null> {
    return this.rpc("c_quick_hit", { p_peer: peer, p_a: a });
  }
  async kin(peer: number, user: number): Promise<KinRow> {
    const r = await this.rpc("c_kin", { p_peer: peer, p_user: user }), l = (x: unknown) => ((x as unknown[]) ?? []).map(Number);
    return { par: l(r.par), kid: l(r.kid), gp: l(r.gp), gk: l(r.gk), sib: l(r.sib) };
  }
  kinAdd(peer: number, parent: number, child: number): Promise<unknown> {
    return this.rpc("c_kin_add", { p_peer: peer, p_parent: parent, p_child: child });
  }
  async kinDel(peer: number, child: number, parent: number | null): Promise<number[]> {
    return ((await this.rpc("c_kin_del", { p_peer: peer, p_child: child, p_parent: parent })) ?? []).map(Number);
  }
  async kinNear(peer: number, a: number, b: number): Promise<boolean> {
    return !!(await this.rpc("c_kin_near", { p_peer: peer, p_a: a, p_b: b }));
  }
  async funGo(peer: number, user: number, kind: string, n: number, x: string | null, gap: number, now: number): Promise<{ wait: number; n: number; best: number; x: Record<string, number> }> {
    const r = await this.rpc("c_fun_go", { p_peer: peer, p_user: user, p_kind: kind, p_n: n, p_x: x, p_gap: gap, p_now: new Date(now).toISOString() });
    return { wait: Number(r.wait), n: Number(r.n), best: Number(r.best ?? 0), x: r.x ?? {} };
  }
  async funTop(peer: number, user: number, kind: string, limit: number): Promise<{ list: { u: number; n: number }[]; people: number; all: number; place: number; n: number; best: number; x: Record<string, number>; at: string | null }> {
    const r = await this.rpc("c_fun_top", { p_peer: peer, p_user: user, p_kind: kind, p_limit: limit });
    return { ...r, list: r.list.map((x: any) => ({ u: Number(x.u), n: Number(x.n) })), people: Number(r.people), all: Number(r.all), place: Number(r.place ?? 0), n: Number(r.n), best: Number(r.best) };
  }
  async songList(peer: number, off: number, limit: number): Promise<{ n: number; list: { id: number; att: string; title: string; cmid: number | null }[] }> {
    const r = await this.rpc("c_song_list", { p_peer: peer, p_off: off, p_limit: limit });
    return { n: Number(r?.n ?? 0), list: (r?.list ?? []).map((x: any) => ({ ...x, id: Number(x.id), cmid: Number(x.cmid) || null })) };
  }
  async songAdd(peer: number, att: string, title: string, by: number, max: number, cmid?: number): Promise<boolean> {
    return !!(await this.rpc("c_song_add", { p_peer: peer, p_att: att, p_title: title, p_by: by, p_max: max, p_cmid: cmid || null }));
  }
  async songGet(peer: number, skip: number): Promise<{ id: number; peer: number; att: string; title: string; cmid: number | null; n: number; all: number } | null> {
    const r = await this.rpc("c_song_get", { p_peer: peer, p_skip: skip });
    return r ? { ...r, id: Number(r.id), peer: Number(r.peer), cmid: Number(r.cmid) || null, n: Number(r.n), all: Number(r.all) } : null;
  }
  async songDel(id: number, peer: number, user: number, admin: boolean, owner: boolean): Promise<boolean> {
    return !!(await this.rpc("c_song_del", { p_id: id, p_peer: peer, p_user: user, p_admin: admin, p_owner: owner }));
  }
  async offerNew(kind: string, word: string, body: Record<string, unknown>, peer: number, by: number, max: number): Promise<number> {
    return Number(await this.rpc("c_offer_new", { p_kind: kind, p_word: word, p_body: body, p_peer: peer, p_by: by, p_max: max }));
  }
  private offer = (r: any): Offer => ({ ...r, id: Number(r.id), peer_id: Number(r.peer_id), by_id: Number(r.by_id) });
  async offerSet(id: number, state: "ok" | "no"): Promise<Offer | null> {
    const r = await this.rpc("c_offer_set", { p_id: id, p_state: state });
    return r ? this.offer(r) : null;
  }
  async offers(kind: string, state: string, limit: number): Promise<Offer[]> {
    return ((await this.rpc("c_offers", { p_kind: kind, p_state: state, p_limit: limit })) ?? []).map(this.offer);
  }
  async offerDrop(kind: string, word: string): Promise<boolean> {
    return !!(await this.rpc("c_offer_drop", { p_kind: kind, p_word: word }));
  }
  async chatLvl(peer: number): Promise<{ all: number; people: number; msgs: number }> {
    const r = await this.rpc("c_chat_lvl", { p_peer: peer });
    return { all: Number(r.all), people: Number(r.people), msgs: Number(r.msgs) };
  }
  /** Сроки браков: 0 - навсегда. */
  wedTerm(peer: number, days: number): Promise<unknown> {
    return this.rpc("c_wed_term", { p_peer: peer, p_days: days });
  }
  wedExt(peer: number, user: number, cost: number): Promise<{ ok: boolean; reason?: "none" | "free" | "max" | "poor"; until?: string; a?: number; b?: number; back?: boolean; n?: number }> {
    return this.rpc("c_wed_ext", { p_peer: peer, p_user: user, p_cost: cost });
  }
  async wedDue(now: number): Promise<{ peer: number; a: number; b: number; end: boolean }[]> {
    return ((await this.rpc("c_wed_due", { p_now: new Date(now).toISOString() })) ?? []).map((r: any) => ({ peer: Number(r.peer), a: Number(r.a), b: Number(r.b), end: !!r.end }));
  }
  maraAdd(peer: number, user: number, day: string, pts: number): Promise<unknown> {
    return this.rpc("c_mara_add", { p_peer: peer, p_user: user, p_day: day, p_pts: pts });
  }
  async maraTop(peer: number, from: string): Promise<{ top: { id: number; pts: number; n: number }[]; place: number; of: number }> {
    const r = await this.rpc("c_mara_top", { p_peer: peer, p_from: from });
    return { top: (r.top ?? []).map((x: any) => ({ id: Number(x.id), pts: Number(x.pts), n: Number(x.n) })), place: Number(r.place), of: Number(r.of) };
  }
  async showPick(peer: number, skip: number): Promise<{ id: number; peer: number; title: string; about: string; people: number; msgs: number; all: number } | null> {
    const r = await this.rpc("c_show_pick", { p_peer: peer, p_skip: skip });
    return r ? { ...r, id: Number(r.id), peer: Number(r.peer), people: Number(r.people), msgs: Number(r.msgs), all: Number(r.all ?? 0) } : null;
  }
  async awardMove(peer: number, rows: { id: number; aw: { n: string; d: number }[] }[], by: number, mark: string): Promise<number> {
    return Number(await this.rpc("c_award_move", { p_peer: peer, p_rows: rows, p_by: by, p_mark: mark }));
  }
  async awardUnmove(peer: number, mark: string): Promise<number> {
    return Number(await this.rpc("c_award_unmove", { p_peer: peer, p_mark: mark }));
  }
  memberSet(peer: number, user: number, key: "nick" | "about" | "invited_by", value: string): Promise<unknown> {
    return this.rpc("c_member_set", { p_peer: peer, p_user: user, p_key: key, p_value: value });
  }
  /** item - вручить; иначе remove: снять по номеру или все (-1). */
  async awardPut(peer: number, user: number, item: Omit<Award, "at"> | null, remove: number, now: number): Promise<Award[]> {
    return (await this.rpc("c_award_put", { p_peer: peer, p_user: user, p_item: item, p_remove: remove, p_now: new Date(now).toISOString() })) ?? [];
  }
  /** v - голосовые за месяц */
  async userCounts(peer: number, user: number): Promise<{ d: number; w: number; m: number; v: number }> {
    const r = await this.rpc("c_user_counts", { p_peer: peer, p_user: user });
    return { d: Number(r?.d ?? 0), w: Number(r?.w ?? 0), m: Number(r?.m ?? 0), v: Number(r?.v ?? 0) };
  }
  async markAdd(peer: number, user: number, title: string, body: string, att: string): Promise<number> {
    return Number(await this.rpc("c_mark_add", { p_peer: peer, p_user: user, p_title: title, p_body: body, p_att: att }));
  }
  async markList(peer: number, user: number | null, off: number, limit: number): Promise<{ n: number; list: { n: number; u: number; t: string }[] }> {
    const r = await this.rpc("c_mark_list", { p_peer: peer, p_user: user, p_off: off, p_limit: limit });
    return { n: Number(r.n), list: r.list.map((x: any) => ({ ...x, u: Number(x.u) })) };
  }
  async markGet(peer: number, n: number): Promise<{ n: number; u: number; t: string; b: string; att: string | null; at: string } | null> {
    const r = await this.rpc("c_mark_get", { p_peer: peer, p_n: n });
    return r ? { ...r, u: Number(r.u) } : null;
  }
  async markDel(peer: number, n: number, user: number, admin: boolean): Promise<boolean> {
    return !!(await this.rpc("c_mark_del", { p_peer: peer, p_n: n, p_user: user, p_admin: admin }));
  }
  async chatList(peer: number, kind: "banned" | "muted" | "staff" | "old" | "new" | "all" | "silent", days = 7, limit = 20): Promise<ChatListRow[]> {
    const rows = (await this.rpc("c_list", { p_peer: peer, p_kind: kind, p_days: days, p_limit: limit })) ?? [];
    return rows.map((r: any) => ({ ...r, user_id: Number(r.user_id), msgs: Number(r.msgs ?? 0), ban_by: r.ban_by == null ? null : Number(r.ban_by) }));
  }
  trigger(peer: number, op: "set" | "del" | "get" | "list", word = "", answer = "", by = 0): Promise<any> {
    return this.rpc("c_trigger", { p_peer: peer, p_op: op, p_word: word, p_answer: answer, p_by: by });
  }
  note(peer: number, op: "set" | "del" | "get" | "list", name = "", body = "", by = 0): Promise<any> {
    return this.rpc("c_note", { p_peer: peer, p_op: op, p_name: name, p_body: body, p_by: by });
  }
  async remindAdd(peer: number, user: number, at: Date, body: string): Promise<number> {
    return Number((await this.rpc("c_remind_add", { p_peer: peer, p_user: user, p_at: at.toISOString(), p_body: body })).id);
  }
  async remindList(peer: number, user: number): Promise<{ id: number; at: string; body: string }[]> {
    return ((await this.rpc("c_remind_list", { p_peer: peer, p_user: user })) ?? []).map((r: any) => ({ ...r, id: Number(r.id) }));
  }
  remindDel(peer: number, user: number, id: number): Promise<unknown> {
    return this.rpc("c_remind_del", { p_peer: peer, p_user: user, p_id: id });
  }
  async remindDue(limit = 50): Promise<ChatReminder[]> {
    return ((await this.rpc("c_remind_due", { p_limit: limit })) ?? []).map((r: any) => ({
      ...r, id: Number(r.id), peer_id: Number(r.peer_id), user_id: Number(r.user_id),
    }));
  }
  async pollCreate(peer: number, author: number, kind: "poll" | "kick", question: string, options: string[], target: number | null, need: number | null): Promise<ChatPoll> {
    return toPoll(await this.rpc("c_poll_create", {
      p_peer: peer, p_author: author, p_kind: kind, p_question: question, p_options: options, p_target: target, p_need: need,
    }));
  }
  async pollVote(id: number, user: number, opt: number): Promise<ChatPoll> {
    return toPoll(await this.rpc("c_poll_vote", { p_id: id, p_user: user, p_opt: opt }));
  }
  async pollClose(id: number): Promise<ChatPoll | null> {
    const r = await this.rpc("c_poll_close", { p_id: id });
    return r ? toPoll(r) : null;
  }
  async pollGet(id: number): Promise<ChatPoll | null> {
    const r = await this.rpc("c_poll_get", { p_id: id });
    return r ? toPoll(r) : null;
  }
  chatRole(peer: number, user: number, role: number): Promise<unknown> {
    return this.rpc("c_role", { p_peer: peer, p_user: user, p_role: role });
  }
  async moders(peer: number): Promise<number[]> {
    return ((await this.rpc("c_moders", { p_peer: peer })) ?? []).map(Number);
  }
  async propose(peer: number, from: number, to: number): Promise<{ id: number }> {
    const r = await this.rpc("c_propose", { p_peer: peer, p_from: from, p_to: to });
    return { id: Number(r.id) };
  }
  async proposeAnswer(id: number, user: number, accept: boolean): Promise<{ peer_id: number; from_id: number; to_id: number; status: string }> {
    const r = await this.rpc("c_propose_answer", { p_id: id, p_user: user, p_accept: accept });
    return { peer_id: Number(r.peer_id), from_id: Number(r.from_id), to_id: Number(r.to_id), status: r.status };
  }
  async divorce(peer: number, user: number): Promise<{ partner: number; days: number }> {
    const r = await this.rpc("c_divorce", { p_peer: peer, p_user: user });
    return { partner: Number(r.partner), days: Number(r.days ?? 0) };
  }
  // ---------- подарки и отношения ----------
  async bondGift(peer: number, from: number, to: number, gift: string, cost: number, xp: number, day: string, pay: "auto" | "spark" | "gold" = "auto", sparks = 0): Promise<{ ok: boolean; reason?: string; paid?: string; sparks?: number; gold?: number; was?: number; xp?: number; love?: string | null; mad?: boolean }> {
    return await this.rpc("c_bond_gift", { p_peer: peer, p_from: from, p_to: to, p_gift: gift, p_cost: cost, p_xp: xp, p_day: day, p_pay: pay, p_sparks: sparks });
  }
  bondMad(peer: number, u: number, v: number, on: boolean): Promise<boolean> {
    return this.rpc("c_bond_mad", { p_peer: peer, p_u: u, p_v: v, p_on: on });
  }
  phrases(peer: number, limit: number): Promise<{ n: number; l: string[] }> {
    return this.rpc("c_phrases", { p_peer: peer, p_limit: limit });
  }
  phrasesDrop(peer: number): Promise<number> {
    return this.rpc("c_phrases_drop", { p_peer: peer });
  }
  async bondGet(peer: number, u: number, v: number): Promise<BondRow | null> {
    return (await this.rpc("c_bond_get", { p_peer: peer, p_u: u, p_v: v })) ?? null;
  }
  async bondList(peer: number, user: number | null, limit: number): Promise<BondRow[]> {
    return (await this.rpc("c_bond_list", { p_peer: peer, p_user: user, p_limit: limit })) ?? [];
  }
  async giftShelf(peer: number, user: number): Promise<Record<string, number>> {
    return (await this.rpc("c_gift_shelf", { p_peer: peer, p_user: user })) ?? {};
  }
  async loveOf(peer: number, user: number): Promise<number | null> {
    return Number((await this.rpc("c_love_of", { p_peer: peer, p_user: user })) ?? 0) || null;
  }
  async loveOn(peer: number, u: number, v: number, wed: boolean): Promise<{ ok: boolean; who?: number; with?: number }> {
    return await this.rpc("c_love_on", { p_peer: peer, p_u: u, p_v: v, p_wed: wed });
  }
  async loveOff(peer: number, user: number): Promise<{ partner: number; since: string } | null> {
    return (await this.rpc("c_love_off", { p_peer: peer, p_user: user })) ?? null;
  }
  async marriages(peer: number): Promise<{ a: number; b: number; since: string; until?: string | null }[]> {
    return ((await this.rpc("c_marriages", { p_peer: peer })) ?? []).map((m: any) => ({ a: Number(m.a), b: Number(m.b), since: m.since, until: m.until ?? null }));
  }
  async randomMember(peer: number): Promise<number | null> {
    const r = await this.rpc("c_random_member", { p_peer: peer });
    return r ? Number(r.user_id) : null;
  }

  // ---------- картинки ----------

  async mediaList(): Promise<Record<string, { p: string; k: string | null }>> {
    return (await this.rpc("g_media_list", {})) ?? {};
  }
  mediaSet(key: string, photo: string, accessKey: string | null): Promise<unknown> {
    return this.rpc("g_media_set", { p_key: key, p_photo: photo, p_access_key: accessKey });
  }

  // ---------- ключ админа (VK ID) ----------

  oauthPut(state: string, verifier: string, scope: string): Promise<unknown> {
    return this.rpc("g_oauth_put", { p_state: state, p_verifier: verifier, p_scope: scope });
  }
  oauthTake(state: string): Promise<{ verifier: string; scope: string } | null> {
    return this.rpc("g_oauth_take", { p_state: state });
  }
  tokenSave(user: number, access: string, refresh: string, device: string, scope: string | null, expiresIn: number): Promise<unknown> {
    return this.rpc("g_token_save", { p_user: user, p_access: access, p_refresh: refresh, p_device: device, p_scope: scope, p_expires_in: expiresIn });
  }
  tokenGet(): Promise<{ user_id: number; access_token: string; refresh_token: string; device_id: string; scope: string | null; need_refresh: boolean } | null> {
    return this.rpc("g_token_get", {});
  }
  tokenClaim(user: number): Promise<{ refresh_token: string; device_id: string } | null> {
    return this.rpc("g_token_claim", { p_user: user });
  }

  // ---------- «Своё дело»: кроны, базар, артель ----------

  bzGet(user: number): Promise<{ cash: number; data: Biz; version: number } | null> { return this.rpc("g_bz_get", { p_user: user }); }
  async bzSave(user: number, cash: number, worth: number, data: Biz, version: number, lot?: { item: string; price: number; until: string }): Promise<boolean> {
    return !!(await this.rpc("g_bz_save", { p_user: user, p_cash: cash, p_worth: worth, p_data: data, p_version: version, p_lot: lot ?? null }));
  }
  bzPay(from: number, to: number, n: number, fee: number, day: string, out: number, inn: number, shifts: number, start: number): Promise<{ ok: boolean; why?: string; left?: number; cash?: number }> {
    return this.rpc("g_bz_pay", { p_from: from, p_to: to, p_n: n, p_fee: fee, p_day: day, p_out: out, p_in: inn, p_shifts: shifts, p_start: start });
  }
  /** Богачи: 0 - все, иначе беседа. */
  async bzTop(peer: number, limit: number): Promise<{ u: number; w: number }[]> {
    return ((await this.rpc("g_bz_top", { p_peer: peer, p_limit: limit })) ?? []).map((x: { u: number; w: number }) => ({ u: Number(x.u), w: Number(x.w) }));
  }
  async bzPlace(user: number): Promise<number> { return Number(await this.rpc("g_bz_place", { p_user: user })); }
  /** Лоты базара; user < 0 - свои. */
  async bzLots(user: number, now: number, limit: number, offset: number): Promise<{ id: number; item: string; price: number }[]> {
    return ((await this.rpc("g_bz_lots", { p_user: user, p_now: iso(now), p_limit: limit, p_offset: offset })) ?? []).map((x: { id: number; item: string; price: number }) => ({ id: Number(x.id), item: x.item, price: Number(x.price) }));
  }
  bzBuy(user: number, lot: number, fee: number, now: number): Promise<{ ok: boolean; why?: string; item?: string; price?: number; cash?: number }> {
    return this.rpc("g_bz_buy", { p_user: user, p_lot: lot, p_fee: fee, p_now: iso(now) });
  }
  /** Вернуть вещь с базара; lot 0 - все, у которых вышел срок. */
  async bzBack(user: number, lot: number, now: number): Promise<number> { return Number(await this.rpc("g_bz_back", { p_user: user, p_lot: lot, p_now: iso(now) })); }
  /** Заявка «куплю»: кроны сразу уходят в неё. */
  bzAsk(user: number, item: string, price: number, until: number, max: number, now: number): Promise<{ ok: boolean; why?: string; cash?: number }> {
    return this.rpc("g_bz_ask", { p_user: user, p_item: item, p_price: price, p_until: iso(until), p_max: max, p_now: iso(now) });
  }
  /** Заявки; user < 0 - свои; item - только на эту вещь. */
  async bzAsks(user: number, item: string | null, now: number, limit: number, offset: number): Promise<{ id: number; item: string; price: number }[]> {
    return ((await this.rpc("g_bz_asks", { p_user: user, p_item: item, p_now: iso(now), p_limit: limit, p_offset: offset })) ?? []).map((x: { id: number; item: string; price: number }) => ({ id: Number(x.id), item: x.item, price: Number(x.price) }));
  }
  bzBring(user: number, ask: number, fee: number, now: number): Promise<{ ok: boolean; why?: string; item?: string; price?: number; pay?: number }> {
    return this.rpc("g_bz_bring", { p_user: user, p_ask: ask, p_fee: fee, p_now: iso(now) });
  }
  /** Вернуть кроны из заявки; ask 0 - из всех, у которых вышел срок. */
  async bzUnask(user: number, ask: number, now: number): Promise<number> { return Number(await this.rpc("g_bz_unask", { p_user: user, p_ask: ask, p_now: iso(now) })); }
  // ---------- биржа: искры за кроны ----------
  watchStart(): Promise<Record<string, number>> { return this.rpc("g_watch_start", {}); }
  watchAdd(list: { bot: number; cmd: string; n: number; ok: number; reply: string; btn: string }[]): Promise<unknown> { return this.rpc("g_watch_add", { p_list: list }); }
  watchList(): Promise<{ bot: number; cmd: string; n: number; ok: number; reply: string; btn: string }[]> { return this.rpc("g_watch_list", {}); }
  watchClear(): Promise<unknown> { return this.rpc("g_watch_clear", {}); }
  exBook(limit: number, mk = 0): Promise<ExBook> { return this.rpc("g_ex_book", { p_limit: limit, p_mk: mk }); }
  exMine(user: number, day: string, limit: number): Promise<ExMine> { return this.rpc("g_ex_mine", { p_user: user, p_day: day, p_limit: limit }); }
  exPut(user: number, peer: number, mk: number, side: "s" | "b", price: number, n: number, only: boolean, day: string, r: { cap: number; orders: number; start: number }, seen: number | null = null): Promise<{ ok: boolean; why?: string; left?: number; have?: number; need?: number; done?: number; sum?: number; rest?: number; id?: number; fills?: { u: number; p: number; n: number; left: number }[] }> {
    return this.rpc("g_ex_put", { p_user: user, p_peer: peer, p_mk: mk, p_side: side, p_price: price, p_n: n, p_now_only: only, p_day: day, p_cap: r.cap, p_max: r.orders, p_start: r.start, p_seen: seen });
  }
  exOff(user: number, id: number): Promise<{ ok: boolean; peer?: number; s?: "s" | "b"; p?: number; n?: number }> { return this.rpc("g_ex_off", { p_user: user, p_id: id }); }
  artel(peer: number, user: number, week: number): Promise<{ sum: number; n: number; done: boolean; mine: number; my: number; who: number; top: { u: number; n: number }[] }> {
    return this.rpc("c_artel", { p_peer: peer, p_user: user, p_week: week });
  }
  artelGive(peer: number, user: number, n: number): Promise<{ ok: boolean; cash: number; sum?: number }> { return this.rpc("c_artel_give", { p_peer: peer, p_user: user, p_n: n }); }
  artelShift(peer: number, user: number, week: number, goal: number, pay: number, min: number): Promise<{ n: number; fresh: boolean; who: number }> {
    return this.rpc("c_artel_shift", { p_peer: peer, p_user: user, p_week: week, p_goal: goal, p_pay: pay, p_min: min });
  }

  // ---------- досуг: личные записи, письма себе, партии по ссылке, беседные мелочи ----------

  meGet(user: number): Promise<MeRow | null> {
    return this.rpc("g_me_get", { p_user: user });
  }
  async meSave(user: number, data: Me, version: number, tale: boolean): Promise<boolean> {
    return !!(await this.rpc("g_me_save", { p_user: user, p_data: data, p_version: version, p_tale: tale }));
  }
  async talesDue(day: string, limit: number): Promise<number[]> {
    return ((await this.rpc("g_me_tales", { p_day: day, p_limit: limit })) ?? []).map(Number);
  }
  meRing(user: number, at: number): Promise<unknown> {
    return this.rpc("g_me_ring", { p_user: user, p_at: iso(at) });
  }
  async meRings(now: number, limit: number): Promise<number[]> {
    return ((await this.rpc("g_me_rings", { p_now: iso(now), p_limit: limit })) ?? []).map(Number);
  }
  /** Позвать на вышедшую главу всех читателей; второй раз на ту же главу ничего не делает. */
  sagaCall(ch: number, at: number): Promise<number> {
    return this.rpc("g_me_saga_call", { p_ch: ch, p_at: iso(at) });
  }
  sagaStats(): Promise<{ all: number; fin: number; ch: Record<string, number>; stop: { at: string; n: number }[]; ends: Record<string, number> }> {
    return this.rpc("g_me_saga", {});
  }
  selfAdd(user: number, body: string, due: number, max: number): Promise<unknown> {
    return this.rpc("g_ls_add", { p_user: user, p_body: body, p_due: iso(due), p_max: max });
  }
  async selfInfo(user: number): Promise<{ n: number; next: string | null }> {
    const r = await this.rpc("g_ls_info", { p_user: user });
    return { n: Number(r?.n ?? 0), next: r?.next ?? null };
  }
  async selfDue(now: number, limit: number): Promise<{ user_id: number; body: string; at: string }[]> {
    return ((await this.rpc("g_ls_due", { p_now: iso(now), p_limit: limit })) ?? []).map((r: any) => ({ ...r, user_id: Number(r.user_id) }));
  }
  private linkRow(r: any): LinkRow | null {
    return r ? { code: r.code, a: Number(r.a), b: r.b ? Number(r.b) : null, state: r.state, version: Number(r.version), done: !!r.done } : null;
  }
  linkNew(code: string, a: number, state: LinkState, max: number): Promise<unknown> {
    return this.rpc("g_lg_new", { p_code: code, p_a: a, p_state: state, p_max: max });
  }
  async linkGet(code: string): Promise<LinkRow | null> {
    return this.linkRow(await this.rpc("g_lg_get", { p_code: code }));
  }
  async linkSave(code: string, version: number, b: number | null, state: LinkState, done: boolean): Promise<boolean> {
    return !!(await this.rpc("g_lg_save", { p_code: code, p_version: version, p_b: b, p_state: state, p_done: done }));
  }
  async linkMine(user: number, limit: number): Promise<LinkRow[]> {
    return ((await this.rpc("g_lg_mine", { p_user: user, p_limit: limit })) ?? []).map((r: any) => this.linkRow(r)!);
  }
  async quoteAdd(peer: number, who: number, by: number, body: string, max: number): Promise<number | null> {
    const r = await this.rpc("c_qt_add", { p_peer: peer, p_who: who, p_by: by, p_body: body, p_max: max });
    return r ? Number(r) : null;
  }
  async quoteGet(peer: number, who: number | null = null): Promise<{ id: number; who: number; body: string; at: string; n: number } | null> {
    const r = await this.rpc("c_qt_get", { p_peer: peer, p_who: who });
    return r ? { id: Number(r.id), who: Number(r.who), body: r.body, at: String(r.at), n: Number(r.n) } : null;
  }
  private quoteRow = (r: any): QuoteRow => ({ id: Number(r.id), peer: Number(r.peer_id), who: Number(r.who), body: r.body, at: String(r.at), pic: r.pic ?? null, title: r.title ?? null, ...(r.n === undefined ? {} : { n: Number(r.n), i: Number(r.i) }) });
  async quoteOne(id: number): Promise<QuoteRow | null> {
    const r = await this.rpc("c_qt_one", { p_id: id });
    return r ? this.quoteRow(r) : null;
  }
  /** Цитата номер skip из списка, по кругу. Нужна беседа, автор или оба. */
  async quotePage(peer: number | null, who: number | null, skip: number): Promise<QuoteRow | null> {
    const r = await this.rpc("c_qt_page", { p_peer: peer, p_who: who, p_skip: skip });
    return r ? this.quoteRow(r) : null;
  }
  quotePic(id: number, pic: string): Promise<unknown> {
    return this.rpc("c_qt_pic", { p_id: id, p_pic: pic });
  }
  async quoteDel(peer: number, id: number, user: number, admin: boolean): Promise<boolean> {
    return !!(await this.rpc("c_qt_del", { p_peer: peer, p_id: id, p_user: user, p_admin: admin }));
  }
  async weekTitles(peer: number, from: string, to: string): Promise<Record<"msgs" | "night" | "morn" | "days" | "quote", { u: number; n: number } | null>> {
    const r = await this.rpc("c_titles", { p_peer: peer, p_from: from, p_to: to }), x = (v: any) => (v ? { u: Number(v.u), n: Number(v.n) } : null);
    return { msgs: x(r.msgs), night: x(r.night), morn: x(r.morn), days: x(r.days), quote: x(r.quote) };
  }
  async chatStreak(peer: number, day: string): Promise<{ now: number; best: number; today: number }> {
    const r = await this.rpc("c_streak", { p_peer: peer, p_day: day });
    return { now: Number(r.now), best: Number(r.best), today: Number(r.today) };
  }
  async birthdaysDue(md: string, limit: number): Promise<{ peer: number; ids: number[] }[]> {
    return ((await this.rpc("c_bd_due", { p_md: md, p_limit: limit })) ?? []).map((r: any) => ({ peer: Number(r.peer_id), ids: r.ids.map(Number) }));
  }
  async dayQuestionDue(limit: number): Promise<number[]> {
    return ((await this.rpc("c_qd_due", { p_limit: limit })) ?? []).map(Number);
  }
  async chatSeen(peer: number, user: number): Promise<{ msgs: number; first: string } | null> {
    const r = await this.rpc("c_seen", { p_peer: peer, p_user: user });
    return r ? { msgs: Number(r.msgs), first: String(r.first) } : null;
  }

  async claimEvent(eventId: string): Promise<boolean> {
    return !!(await this.rpc("g_claim_event", { p_event: eventId }))?.new;
  }
  cleanup(): Promise<unknown> {
    return this.rpc("g_cleanup", {});
  }

  // ---------- игра в браузере: сюда приходят только хеши ----------
  webKey(player: number, hash: string, minutes: number): Promise<unknown> {
    return this.rpc("g_web_key", { p_player: player, p_hash: hash, p_minutes: minutes });
  }
  async webLogin(key: string, hash: string, days: number, max: number): Promise<number | null> {
    return Number((await this.rpc("g_web_login", { p_key: key, p_hash: hash, p_days: days, p_max: max }))?.player) || null;
  }
  async webAuth(hash: string): Promise<{ player: number; banned: boolean } | null> {
    const r = await this.rpc("g_web_auth", { p_hash: hash });
    return r ? { player: Number(r.player), banned: !!r.banned } : null;
  }
  webLogout(hash: string): Promise<unknown> {
    return this.rpc("g_web_logout", { p_hash: hash });
  }
  async webLogoutAll(player: number): Promise<number> {
    return Number((await this.rpc("g_web_logout_all", { p_player: player }))?.n ?? 0);
  }
  /** Герой и всё, что нужно для подсказок, одним запросом. */
  async webState(player: number): Promise<WebRow> {
    const r = await this.rpc("g_web_state", { p_player: player });
    return { p: toPlayer(r.p), guild: r.guild ?? null, wb: r.wb ? { active: !!r.wb.active, my_hits: Number(r.wb.my_hits) } : null, pend: r.pend.map(Number), build: r.build.map(Number), auto: r.auto ?? null, seen: r.p?.last_seen ? Date.parse(r.p.last_seen) : null };
  }

  // пульт владельца (owner.ts)
  ownRow(kind: string, a = 0, b = 0): Promise<any> {
    return this.rpc("g_own_row", { p_kind: kind, p_a: a, p_b: b });
  }
  /** Прежнее значение; null - такой записи нет. */
  ownSet(kind: string, a: number, b: number, col: string, val: string | number): Promise<{ old: string | number | null } | null> {
    return this.rpc("g_own_set", { p_kind: kind, p_a: a, p_b: b, p_col: col, p_val: String(val) });
  }
  async ownAll(path: string, val: number, set: boolean, init: Record<string, unknown> | null, max: number): Promise<number> {
    return Number(await this.rpc("g_own_all", { p_path: path, p_val: val, p_set: set, p_init: init, p_max: max }));
  }
  adminGive(id: number, gold: number, gems: number): Promise<{ gold: number; gems: number } | null> {
    return this.rpc("g_admin_give", { p_id: id, p_gold: gold, p_gems: gems });
  }
  adminBan(id: number, banned: boolean): Promise<{ ok: boolean } | null> {
    return this.rpc("g_admin_ban", { p_id: id, p_banned: banned });
  }
  async isAdmin(id: number): Promise<boolean> {
    return !!(await this.rpc("g_is_admin", { p_id: id }))?.admin;
  }
  stats(): Promise<Record<string, number>> {
    return this.rpc("g_stats", {});
  }

  // ---------- вторая волна ----------

  /** Место в конкурсе «Первопроходец» или null (мест нет). */
  async pioneer(id: number, places: number): Promise<number | null> {
    const r = await this.rpc("g_pioneer", { p_id: id, p_places: places });
    return r ? Number(r.rank) : null;
  }
  async pioneers(): Promise<{ rank: number; id: number; name: string }[]> {
    return ((await this.rpc("g_pioneers", {})) ?? []).map((x: any) => ({ rank: Number(x.rank), id: Number(x.id), name: x.name }));
  }

  guildPoints(guild: number, pts: number, wk: number): Promise<unknown> {
    return this.rpc("g_guild_points", { p_guild: guild, p_pts: pts, p_wk: wk });
  }
  async guildWeekTop(wk: number, limit = 10): Promise<{ id: number; name: string; level: number; wp: number }[]> {
    return ((await this.rpc("g_guild_week_top", { p_wk: wk, p_limit: limit })) ?? []).map((g: any) => ({ ...g, id: Number(g.id), wp: Number(g.wp) }));
  }
  async guildWeekClose(wk: number, gems: number[], treasury: number[]): Promise<{ id: number; name: string; rank: number; wp: number; peer_id: number | null; members: number[] }[] | null> {
    const r = await this.rpc("g_guild_week_close", { p_wk: wk, p_gems: gems, p_treasury: treasury });
    if (!r) return null;
    return r.map((g: any) => ({ ...g, id: Number(g.id), wp: Number(g.wp), peer_id: g.peer_id == null ? null : Number(g.peer_id), members: (g.members ?? []).map(Number) }));
  }
  async gbossState(guild: number, wk: number, player: number, hpPer: number): Promise<{ hp: number; max_hp: number; my: number; top: { name: string; dmg: number }[] }> {
    const r = await this.rpc("g_gboss_state", { p_guild: guild, p_wk: wk, p_player: player, p_hp_per: hpPer });
    return { hp: Number(r.hp), max_hp: Number(r.max_hp), my: Number(r.my), top: (r.top ?? []).map((t: any) => ({ name: t.name, dmg: Number(t.dmg) })) };
  }
  async gbossHit(player: number, dmg: number, wk: number, hpPer: number, gold: number, gems: number, treasury: number): Promise<{ dealt: number; hp: number; killed_now: boolean; hitters: number }> {
    const r = await this.rpc("g_gboss_hit", { p_player: player, p_dmg: dmg, p_wk: wk, p_hp_per: hpPer, p_gold: gold, p_gems: gems, p_treasury: treasury });
    return { dealt: Number(r.dealt), hp: Number(r.hp), killed_now: !!r.killed_now, hitters: Number(r.hitters ?? 0) };
  }

  private party(r: any): Party {
    return { ...r, id: Number(r.id), peer_id: Number(r.peer_id), leader: Number(r.leader), fee: Number(r.fee), members: (r.members ?? []).map(Number) };
  }
  async partyOpen(peer: number, kind: string, leader: number, fee: number, ageMin: number): Promise<Party> {
    return this.party(await this.rpc("g_party_open", { p_peer: peer, p_kind: kind, p_leader: leader, p_fee: fee, p_age_min: ageMin }));
  }
  async partyGet(id: number): Promise<Party | null> {
    const r = await this.rpc("g_party_get", { p_id: id });
    return r ? this.party(r) : null;
  }
  async partyJoin(id: number, player: number, max: number, ageMin: number): Promise<Party> {
    return this.party(await this.rpc("g_party_join", { p_id: id, p_player: player, p_max: max, p_age_min: ageMin }));
  }
  async partyLeave(id: number, player: number): Promise<Party> {
    return this.party(await this.rpc("g_party_leave", { p_id: id, p_player: player }));
  }
  async partyStart(id: number, leader: number, min: number): Promise<Party> {
    return this.party(await this.rpc("g_party_start", { p_id: id, p_leader: leader, p_min: min }));
  }

  captchaAdd(peer: number, user: number, minutes: number): Promise<unknown> {
    return this.rpc("c_captcha_add", { p_peer: peer, p_user: user, p_minutes: minutes });
  }
  async captchaPass(peer: number, user: number): Promise<boolean> {
    return !!(await this.rpc("c_captcha_pass", { p_peer: peer, p_user: user }))?.ok;
  }
  async captchaExpired(): Promise<{ peer_id: number; user_id: number }[]> {
    return ((await this.rpc("c_captcha_expired", {})) ?? []).map((x: any) => ({ peer_id: Number(x.peer_id), user_id: Number(x.user_id) }));
  }
  modLog(peer: number, actor: number, target: number, action: string, detail: string): Promise<unknown> {
    return this.rpc("c_modlog_add", { p_peer: peer, p_actor: actor, p_target: target, p_action: action, p_detail: detail });
  }
  async modLogList(peer: number, limit = 15): Promise<{ at: string; actor: number; target: number; action: string; detail: string }[]> {
    return ((await this.rpc("c_modlog_list", { p_peer: peer, p_limit: limit })) ?? []).map((x: any) => ({ ...x, actor: Number(x.actor), target: Number(x.target) }));
  }
  /** Кого из этих людей можно показывать в топах: скрытых убираем. */
  async openIds(ids: number[]): Promise<number[]> {
    return ids.length ? ((await this.rpc("g_open_ids", { p_ids: ids })) ?? []).map(Number) : [];
  }
  /** Место по репутации (null - нуль или человек скрыт из топов) и плюсы за неделю. */
  async repPlace(peer: number, who: number): Promise<{ place: number | null; of: number; week: number }> {
    const r = await this.rpc("c_rep_place", { p_peer: peer, p_user: who });
    return { place: r?.place ? Number(r.place) : null, of: Number(r?.of ?? 0), week: Number(r?.week ?? 0) };
  }
  /** То же без скрытых из топов: для карточки «Стата». */
  async openDays(peer: number, days: number): Promise<{ day: string; msgs: number }[]> {
    return ((await this.rpc("c_open_days", { p_peer: peer, p_days: days })) ?? []).map((x: any) => ({ day: String(x.day), msgs: Number(x.msgs) }));
  }
  async activityDays(peer: number, days: number): Promise<{ day: string; msgs: number }[]> {
    return ((await this.rpc("c_activity_days", { p_peer: peer, p_days: days })) ?? []).map((x: any) => ({ day: String(x.day), msgs: Number(x.msgs) }));
  }

  /** Клад дракона: пополнить и/или забрать долю. */
  async jackpot(add: number, share: number, base: number): Promise<{ pool: number; won: number }> {
    const r = await this.rpc("g_jackpot", { p_add: add, p_share: share, p_base: base });
    return { pool: Number(r.pool), won: Number(r.won) };
  }

  /** Файл своего кода: его кладёт в базу выпуск (scripts/vypusk.sh). */
  async code(path: string): Promise<string | null> {
    return (await this.rpc("g_code", { p_path: path }))?.text ?? null;
  }
  /** Короткие служебные значения (отметки расписания). */
  async kvGet(key: string): Promise<string | null> {
    return (await this.rpc("g_kv_get", { p_key: key }))?.v ?? null;
  }
  kvSet(key: string, value: string): Promise<unknown> {
    return this.rpc("g_kv_set", { p_key: key, p_value: value });
  }
  missAdd(word: string): Promise<unknown> {
    return this.rpc("g_miss_add", { p_word: word });
  }
  async missTop(limit: number): Promise<{ word: string; n: number }[]> {
    return (await this.rpc("g_miss_top", { p_limit: limit })) ?? [];
  }
  missClear(): Promise<unknown> {
    return this.rpc("g_miss_clear", {});
  }
  async errorsSince(minutes: number): Promise<number> {
    return Number((await this.rpc("g_errors_since", { p_minutes: minutes }))?.n ?? 0);
  }

  // ---------- пропуск Эльтара (VK Донат) ----------
  async donutEvent(id: number, kind: string, amount: number, tier: number, chest: number, days: number, grantDays: number): Promise<DonorRow> {
    return toDonor(await this.rpc("g_donut_event", {
      p_id: id, p_kind: kind, p_amount: amount, p_tier: tier, p_chest: chest, p_days: days, p_grant_days: grantDays,
    }))!;
  }
  async donutGet(id: number): Promise<DonorRow | null> {
    return toDonor(await this.rpc("g_donut_get", { p_id: id }));
  }
  donutCredit(id: number, grant: number): Promise<unknown> {
    return this.rpc("g_donut_credit", { p_id: id, p_grant: grant });
  }
  donutGiftLog(from: number, to: number, kind: "gift" | "gems", gems: number): Promise<unknown> {
    return this.rpc("g_donut_gift_log", { p_from: from, p_to: to, p_kind: kind, p_gems: gems });
  }
  /** Сверка со списком донов ВК: возвращает id, у кого что-то поменялось. */
  async donutReconcile(ids: number[]): Promise<number[]> {
    return ((await this.rpc("g_donut_reconcile", { p_ids: ids })) ?? []).map(Number);
  }

  // ---------- перевод золота и фонд владельца ----------
  async goldSentToday(from: number): Promise<number> {
    return Number((await this.rpc("g_gold_sent_today", { p_from: from }))?.sent ?? 0);
  }
  async goldSend(from: number, to: number, amount: number, fee: number, limit: number): Promise<{ ok: boolean; reason?: string; left?: number; gold?: number }> {
    const r = await this.rpc("g_gold_send", { p_from: from, p_to: to, p_amount: amount, p_fee: fee, p_limit: limit });
    return { ok: !!r?.ok, reason: r?.reason, left: r?.left === undefined ? undefined : Number(r.left), gold: r?.gold === undefined ? undefined : Number(r.gold) };
  }
  async treasury(): Promise<TreasuryState> {
    const r = await this.rpc("g_treasury_get", {});
    return {
      gold: Number(r?.gold ?? 0), feeToday: Number(r?.fee_today ?? 0), feeTotal: Number(r?.fee_total ?? 0), sendsToday: Number(r?.sends_today ?? 0),
      log: (r?.log ?? []).map((x: any) => ({ kind: String(x.kind), amount: Number(x.amount), player: x.player ? Number(x.player) : null, name: x.name ?? null, at: String(x.at) })),
    };
  }
  async treasuryPay(to: number, amount: number, kind: "withdraw" | "give"): Promise<{ ok: boolean; reason?: string; gold?: number }> {
    const r = await this.rpc("g_treasury_pay", { p_to: to, p_amount: amount, p_kind: kind });
    return { ok: !!r?.ok, reason: r?.reason, gold: r?.gold === undefined ? undefined : Number(r.gold) };
  }
}

function toDonor(r: any): DonorRow | null {
  if (!r) return null;
  return {
    vk_id: Number(r.vk_id), amount: Number(r.amount), tier: Number(r.tier), active: !!r.active, cancelled: !!r.cancelled,
    until: r.until ?? null, chest_total: Number(r.chest_total), payments: Number(r.payments), total: Number(r.total),
    credited: Number(r.credited ?? 0),
    grants: (r.grants ?? []).map((g: any) => ({ id: Number(g.id), amount: Number(g.amount), start: String(g.start), days: Number(g.days) })),
  };
}
