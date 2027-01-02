// Игра в браузере: вход по разовой ссылке, API для сайта (docs/web/contract.md), экран и состояние героя в виде данных.
// Правил игры здесь нет: нажатия идут через Bot.web - тот же путь, что и в личке ВК.

import { isChat } from "./peers.ts";
import {
  BALANCE, CLASSES, ClassId, ConsKind, CONSUMABLES, GEAR, LOCATIONS, RARITIES, SLOT_INFO, SLOTS, STAT_INFO, STAT_KEYS, StatKey, TRIAL,
} from "./content.ts";
import {
  bestGear, bossProgress, bossReady, critK, firstFight, invMax, Item, itemRequiredLevel, itemScore, itemStats, locationById, minutesToEnergy, minutesToHp,
  mobDt, ownKind, Player, potionLimit, power, sellPrice, skillCooldown, stats, tick, xpToNext,
} from "./engine.ts";
import { boonOf } from "./boons.ts";
import { eventActive } from "./event.ts";
import { riftHint, WIND_HINT } from "./foes.ts";
import { PETS } from "./meta.ts";
import { petLevel } from "./meta3.ts";
import { lockOf, nextTips, step, stepReward, STEPS, tipCtx, tips } from "./nav.ts";
import { titleOf, trialLeft } from "./progress.ts";
import { chapterNow, clues } from "./road.ts";
import type { Store, WebRow } from "./store.ts";
import type { Bot, View } from "./bot.ts";
import type { Button, CarouselElement, Keyboard, Payload } from "./vk.ts";

export const WEB = {
  url: "https://vitalya2078-cloud.github.io/vk-game-bot/",
  /** ссылка живёт минут, сессия - дней, устройств одновременно */
  keyMin: 10, days: 30, sessions: 10,
  /** предел запроса, байт */
  body: 4096,
  only: "Этот раздел есть только в сообщениях сообщества.",
};

// ---------------- что можно нажать на сайте ----------------

/**
 * Белый список: всё, что игрок делает со своим героем. Новая кнопка бота на сайте не заработает, пока её сюда не впишут:
 * забытая строчка закроет лишний экран, а не откроет чужую беседу или казну. Полноту сторожит tests/web.test.ts.
 */
const ALLOWED = new Set([
  "rsh", "ccl", // рывок до 5 уровня, смена класса за кристаллы (с подтверждением)
  "cls clsV about nmK start say", // новичок
  "home all trk nx ls tut rtG find cat more how ntf top hlp help upd pio pass pgf inv",
  "hero heroF sk skS skC tal tp tr aw awP bst ach ttl ts story ch rb rbY pets ptc pp pf pE pS pSk pSr ex exG exC exR",
  "map go act lock rd rdX fate fateX rf hn hnS hnF hnC tri trS trG ab abl abloc abgo abask abset abp abstop en enS",
  "wb wbH wbC wbL wbD arena arF dlF dlS dlI dlC",
  "bag it rr rrG rrV eq eqB drink sell junk mvU forge fg fgV fgT cgV cg alch cr set setL setW setV hr hrS hrB hrF hrG hrT hrR hrN hrM hrL cv cvS cvL cvV cvG cvR sg sgH sgT lg lgC rm rmP rmW rmU rmS rmB rmL rmX col colC lw lwS lwN lwU way wayC",
  "shop shP bp bg bgV stk bs bc elx elB res rsT chs chO lux lxB lxT bnk bkM refill",
  "mkt lot buy sl slp my cnl auc auL auB auM auT auS auY",
  "daily rw q qc ct ctC wk gather gs gc fsh fsC fsP fsS fsR hs hsR hsU hsT hsP hsG bd bdG bdC bdL ev evB",
  "gm gmS sl0 slG bj bjG bjH bjS rc rcG dr drG drP drT lk lkG lkP lkX mi miG miP miT mg mgG mgP tavern dice",
  "ghL ghV ghJ ghX ghA ghC ghY ghN ghR ghM ghI",
  "guild gd gu gl glc gb gbH gw fr frQ frA frD pmR pmC pmB pmP duo duA duY duN mn mnQ mnA mnD mnG mnX fam faC",
  "nbr nbC rl rlO rlU fc fcJ fcT fcD fcS fcB fcL wr wrL wrS wrB ra raR raG ep epG rk",
  "mz mzS mzM wv wvV sq sqH hd hdG ml mlA mlG cu cuF cuG vz vzS vzH ga mo npY npN npQ",
  "uyM uyS rdl rdlH rdlA tl tlO tlG inn innS innU innY sr fw fwP fwH fwC fwS fwE fwG fwT fwB fd fdV fdR zz zx bz bzx qz qzQ mtQ luk bt btW btO btA btR btN btB btX",
  "gsY gsN ggY ggN", // подтвердить перевод золота и подарок
].join(" ").split(" "));

/** o - кнопка беседы с владельцем, cp - пульт беседы: на сайте таких не бывает. */
export function webAllowed(p: Payload): boolean {
  return ALLOWED.has(String(p.a)) && !("o" in p) && !("cp" in p) && !(p.a === "help" && p.t === "adm");
}

/** Кнопка из запроса: плоский короткий объект, как в ВК. */
function payloadOf(x: unknown): Payload | null {
  if (!x || typeof x !== "object" || Array.isArray(x)) return null;
  const v = Object.values(x);
  if (v.some((y) => typeof y !== "string" && !(typeof y === "number" && Number.isFinite(y))) || JSON.stringify(x).length > 255) return null;
  return typeof (x as Payload).a === "string" ? x as Payload : null;
}

// ---------------- экран ----------------

export interface WebButton { l: string; c: string; p?: Payload; url?: string }
export interface WebView {
  at: string; text: string; pic?: string; who?: string; turn?: string[]; rows: WebButton[][];
  cards?: { title: string; text: string; pic?: string; buttons: WebButton[] }[];
}

function button(b: Button): WebButton | null {
  const a = b.action as { type: string; label?: string; payload?: string; link?: string };
  const l = String(a.label ?? "");
  if (a.type === "open_link") return /^https:\/\//.test(a.link ?? "") ? { l, c: "secondary", url: a.link } : null;
  const p = payloadOf(JSON.parse(a.payload ?? "null"));
  return p && webAllowed(p) ? { l, c: b.color ?? "secondary", p } : null;
}

/** Упоминания ВК «[id1|Имя]» - просто именем: страницы игроков сайту не нужны. */
const plain = (s: string) => s.replace(/\[(?:id|club|public)\d+\|([^\]]*)\]/g, "$1");

/** Экран бота → данные для сайта. pic - ключ картинки по id вложения ВК. */
export function toWeb(at: string, v: View, pic: (id: string) => string | undefined): WebView {
  // сопутствующие сообщения: перед новым экраном или под исправленным, как в переписке
  const all = v.fresh ? [...(v.lead ?? []), v] : [v, ...(v.lead ?? [])];
  const kb = all.map((x) => x.kb as Keyboard | undefined).filter((k) => k?.inline && k.buttons.length).at(-1);
  const tpl = v.tpl as { elements?: CarouselElement[] } | undefined;
  const cards = tpl?.elements?.map((e) => {
    const k = e.photo_id && pic(e.photo_id);
    return { title: plain(e.title), text: plain(e.description), ...(k ? { pic: k } : {}), buttons: (e.buttons ?? []).map(button).filter((b) => b !== null) };
  });
  const gone: string[] = [];
  const rows = cards ? [] : (kb?.buttons ?? []).map((r) => r.map((b) => {
    const x = button(b);
    if (!x) gone.push(String((b.action as { label?: string }).label ?? ""));
    return x;
  }).filter((b) => b !== null)).filter((r) => r.length);
  let text = cards ? [v.pre, v.tplText ?? v.text].filter(Boolean).join("\n\n") : all.map((x) => x.text).join("\n\n");
  // убрали кнопку - убираем и строку меню о ней: «🖼 Карточка - герой картинкой»
  if (gone.length) text = text.split("\n").filter((l) => !gone.some((g) => l.startsWith(`${g} - `))).join("\n");
  const img = all.map((x) => x.photo && pic(x.photo)).filter(Boolean).at(-1);
  return {
    at, text: plain(text), ...(img ? { pic: img } : {}), ...(v.who ? { who: v.who } : {}), ...(v.turn?.length ? { turn: v.turn.map(plain) } : {}),
    rows, ...(cards ? { cards } : {}),
  };
}

// ---------------- состояние ----------------

/** Разделы: действие кнопки (оно же key), значок, имя и подсказки «что дальше», которые зажигают точку. */
const PLACES: [string, string, string, string?][] = [
  ["map", "⚔", "Бой", "map rd go"], ["hn", "🐾", "Охота дня"], ["tri", TRIAL.emoji, "Башня"], ["ab", "🤖", "Автобой"], ["wb", "🐲", "Мировой босс", "wbC"], ["wbL", "📜", "История охот"],
  ["arena", "🏟", "Арена"], ["dlF", "🤺", "Дуэль"], ["duo", "👬", "Вдвоём", "duo"], ["top", "🏆", "Топ"], ["rf", "🌋", "Переломы"],
  ["hero", "👤", "Герой"], ["heroF", "📊", "Характеристики"], ["tal", "🌟", "Таланты", "tal"], ["aw", "✨", "Пробуждение", "aw"], ["pets", "🐾", "Питомцы", "ptc"],
  ["ach", "🏅", "Достижения"], ["ttl", "🎖", "Титулы"], ["bst", "📚", "Бестиарий"], ["story", "📖", "Летопись", "fate"], ["rb", "♻", "Новый путь"],
  ["bag", "🎒", "Сумка", "eqB"], ["set", "🧩", "Комплекты"], ["hr", "🐎", "Конюшня"], ["forge", "⚒", "Кузница"], ["alch", "⚗", "Алхимик"], ["mkt", "⚖", "Рынок"], ["auc", "🔨", "Аукцион"],
  ["shop", "🏪", "Лавка"], ["shP", "🧪", "Зелья"], ["bgV", "🎽", "Снаряжение"], ["stk", "🔥", "Товар дня"], ["elx", "✨", "Эликсиры"], ["chs", "🎁", "Сундуки"], ["res", "🌿", "Ресурсы"],
  ["bnk", "🏦", "Банк"], ["lux", "👑", "Роскошь"],
  ["daily", "🎁", "Дар дня", "daily"], ["q", "📜", "Задания", "q"], ["ct", "🎯", "Контракты", "ct"], ["wk", "📅", "Неделя"], ["fsh", "🎣", "Рыбалка"], ["gather", "⛏", "Промыслы", "gc"],
  ["ex", "🧭", "Походы питомцев", "exC"], ["hs", "🏡", "Дом", "hsG"], ["bd", "🏗", "Стройка", "bdC"], ["ev", "🎪", "Ярмарка"],
  ["gm", "🎲", "Игры"], ["tavern", "🎲", "Кости"], ["sl0", "🎰", "Руны"], ["bj", "🃏", "Двадцать одно"], ["rc", "🐺", "Гонки"], ["dr", "🚪", "Двери"], ["lk", "🔐", "Замок"], ["mi", "💣", "Копи"], ["mg", "🧙", "Фальк"],
  ["fr", "👥", "Друзья", "fr"], ["inv", "🤝", "Пригласить"], ["guild", "🏰", "Гильдия"], ["mn", "🎓", "Наставник", "mn mnG"], ["fam", "💞", "Семья", "faC"],
  ["pass", "💳", "Пропуск", "pgf"], ["more", "⚙", "Настройки"], ["hlp", "❓", "Помощь"],
];

const pct = (k: StatKey) => (STAT_INFO[k].pct ? { pct: true } : {});
/** Во сколько раз сильнее вещь своего класса. */
const prof = (p: Player, it: Item) => (ownKind(p.cls, it) ? 1 + GEAR.profBonus : 1);

function itemOf(p: Player, it: Item, best: Set<number>) {
  const s = itemStats(it), worn = p.data.eq[it.slot], own = worn?.id === it.id, w = worn && itemStats(worn);
  const diff = own ? [] : STAT_KEYS.map((k) => ({ n: STAT_INFO[k].name, v: Math.round(s[k] * prof(p, it) - (w ? w[k] * prof(p, worn) : 0)), ...pct(k) })).filter((x) => x.v);
  return {
    i: it.id, name: it.name, emoji: SLOT_INFO[it.slot].emoji, slot: it.slot, rar: it.rarity, rarName: RARITIES[it.rarity].name, lvl: it.ilvl, up: it.up,
    power: Math.round(itemScore(it) * prof(p, it)), stats: STAT_KEYS.filter((k) => Math.round(s[k])).map((k) => ({ n: STAT_INFO[k].name, v: Math.round(s[k]), ...pct(k) })),
    diff, foreign: !ownKind(p.cls, it), better: best.has(it.id), need: itemRequiredLevel(it), sell: sellPrice(it),
  };
}

function battleOf(p: Player, fresh: string[]) {
  const b = p.data.battle;
  if (!b) return null;
  const m = b.mob, limit = potionLimit(b);
  const boon = (id: string) => {
    const x = boonOf(id)!;
    return { id, e: x.e, n: x.n, about: x.about };
  };
  return {
    loc: b.loc, locName: locationById(b.loc).name, turn: b.turn,
    mob: { key: m.key, name: m.name, emoji: m.emoji, lvl: m.lvl, hp: m.hp, maxHp: m.maxHp, boss: m.boss, elite: !!m.elite, type: mobDt(m.key) },
    cd: b.cd, skillCd: skillCooldown(p), wind: b.w ? { k: b.w.k, t: b.w.t, hint: WIND_HINT[b.w.k] } : null, counter: !!b.ct, chain: b.ch ?? 0, rage: !!b.fu,
    log: b.log.map(plain), fresh,
    potions: { left: Math.max(0, limit - (b.pu ?? 0)), limit, have: p.data.potions.small + p.data.potions.big },
    cons: (Object.keys(CONSUMABLES) as ConsKind[]).filter((k) => p.data.cons?.[k]).map((k) => ({ k, e: CONSUMABLES[k].e, name: CONSUMABLES[k].name, n: p.data.cons![k]! })),
    canAuto: !m.boss && !b.tw && !b.hn && !lockOf(p, { a: "ab" }), canFlee: !b.tw, hunt: !!b.hn, rift: riftHint(b),
    tower: b.tw ? { wave: b.tw, xp: b.tb?.xp ?? 0, gold: b.tb?.gold ?? 0, boons: (b.bn ?? []).map(boon), offer: b.gf ? b.gf.map(boon) : null } : null,
    first: firstFight(p), pic: LOCATIONS.some((l) => m.boss && l.boss.key === m.key) ? `boss_${m.key}` : `loc_${b.loc}`,
  };
}

/** Для новичка: классы, чтобы сайт нарисовал выбор сам. */
const classes = () => Object.values(CLASSES).map((c) => ({
  id: c.id, name: c.name, emoji: c.emoji, about: c.about, role: c.role, diff: c.diff, skill: { name: c.skill.name, about: c.skill.about }, pros: c.pros, cons: c.cons, pic: `cls_${c.id}`,
  p: { a: "cls", c: c.id } as Payload,
}));

/** Всё, что сайт рисует сам. Чужого здесь ничего нет, шансов тоже. fresh - строки только что сделанного хода. */
export function webState(r: WebRow, now: number, fresh: string[] = []) {
  const p = r.p;
  if (!p) {
    return { hero: null, battle: null, gear: null, map: [], places: [], next: [], daily: { ready: false }, pet: null, clues: null, auto: null, tower: null, classes: classes() };
  }
  const seen = r.seen;
  tick(p, now);
  const d = p.data, s = stats(p), c = CLASSES[p.cls as ClassId], all = tips(p, tipCtx(p, now, r.wb, r.pend, r.build)), st = step(p);
  const dots = new Set(all.filter((t) => t.c === "positive" || t.a.a === "go").map((t) => String(t.a.a)));
  const best = new Set(d.battle ? [] : bestGear(p).map((x) => x.item.id));
  const far = LOCATIONS.filter((l) => p.level >= l.minLevel).at(-1)!, chapter = chapterNow(p);
  const pet = PETS.find((x) => x.id === d.pet && d.pets?.includes(x.id)), title = titleOf(p);
  return {
    hero: {
      num: p.num, name: p.name, cls: p.cls, clsName: c.name, emoji: c.emoji, skill: { name: c.skill.name, about: c.skill.about },
      level: p.level, xp: p.xp, xpNeed: xpToNext(p.level), gold: p.gold, gems: p.gems,
      energy: d.energy, energyMax: BALANCE.energyMax, energyIn: minutesToEnergy(p, now), hp: d.hp, maxHp: s.maxHp, hpIn: d.battle ? 0 : minutesToHp(p), power: power(p),
      stats: { atk: s.atk, matk: s.matk, def: s.def, mdef: s.mdef, crit: s.crit, critK: Math.round(critK(s) * 100) / 100, dodge: s.dodge, haste: s.haste },
      potions: { small: d.potions.small, big: d.potions.big }, mats: { ore: d.mats.ore, herb: d.mats.herb, stone: d.mats.stone ?? 0 },
      ...(title ? { title } : {}), ...(r.guild ? { guild: r.guild } : {}), askName: !!d.askName,
      tut: st ? {
        i: st.i, n: STEPS.length, ready: st.ready, title: st.s.t, hint: st.s.hint, gift: stepReward(st.s),
        b: st.ready ? "🎁 Забрать подарок" : st.s.b, p: (st.ready ? { a: "tut", i: st.i } : st.s.a) as Payload,
      } : null,
    },
    battle: battleOf(p, fresh),
    gear: {
      slots: SLOTS.map((k) => ({ slot: k, name: SLOT_INFO[k].name, emoji: SLOT_INFO[k].emoji, item: d.eq[k] ? itemOf(p, d.eq[k]!, best) : null })),
      inv: [...d.inv].sort((a, b) => itemScore(b) - itemScore(a)).map((x) => itemOf(p, x, best)), invMax: invMax(p),
    },
    map: LOCATIONS.map((l) => {
      const open = p.level >= l.minLevel;
      return {
        id: l.id, name: l.name, emoji: l.emoji, minLevel: l.minLevel, open, current: l.id === (d.battle && d.battle.loc !== TRIAL.id ? d.battle.loc : far.id),
        ...(open ? { mobs: l.mobLevel } : {}), bossReady: open && bossReady(p, l), bossDone: (d.bk?.[l.boss.key] ?? 0) > 0,
        boss: open ? {
          name: l.boss.name, emoji: l.boss.emoji, done: Math.max(0, Math.min(bossProgress(p, l), BALANCE.bossAfter)), need: BALANCE.bossAfter, p: { a: "go", l: l.id, b: 1 } as Payload,
        } : null,
        pic: `loc_${l.id}`, about: open ? l.about : "",
      };
    }),
    places: PLACES.filter(([a]) => a !== "ev" || eventActive(now)).map(([a, emoji, name, on]) => {
      const need = lockOf(p, { a });
      return { key: a, name, emoji, p: { a } as Payload, dot: !!on?.split(" ").some((t) => dots.has(t)), ...(need ? { locked: need } : {}) };
    }),
    next: nextTips(p, all).map((t) => ({ b: t.b, p: t.a, why: t.why })),
    daily: { ready: now - (d.daily?.last ?? 0) >= 20 * 3_600_000 },
    pet: pet ? { name: pet.name, emoji: pet.emoji, level: petLevel(d, pet.id), pic: `pet_${pet.id}` } : null,
    clues: chapter ? { have: Math.min(3, clues(p, chapter.id).s), need: 3 } : null,
    auto: r.auto, tower: { best: d.trB ?? 0, left: trialLeft(p, now), energy: TRIAL.energy },
    ...(seen ? { away: Math.max(0, Math.floor((now - seen) / 3_600_000)) } : {}),
  };
}
export type WebState = ReturnType<typeof webState>;

// ---------------- ключи ----------------

const TOKEN = /^[\w-]{43}$/;
/** 32 случайных байта, 43 знака base64url. */
export function newToken(): string {
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
}
export async function sha(s: string): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
  return Array.from(h, (b) => b.toString(16).padStart(2, "0")).join("");
}

// ---------------- API ----------------

type Code = "auth" | "slow" | "bad" | "busy";
const STATUS: Record<Code, number> = { auth: 401, slow: 429, bad: 400, busy: 503 };
export class ApiError extends Error {
  constructor(public code: Code, message: string) {
    super(message);
  }
}
const OLD_LINK = "Ссылка уже погасла. Возьмите новую в сообщениях сообщества.";
const UNREAD = "Не удалось разобрать запрос.";
const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/;

/** Тело запроса, не длиннее предела: лишнее даже не дочитываем. */
async function readBody(req: Request): Promise<Record<string, unknown>> {
  const parts: Uint8Array[] = [];
  let n = 0;
  for await (const x of req.body ?? []) {
    if ((n += x.length) > WEB.body) throw new ApiError("bad", "Слишком длинно. Напишите короче.");
    parts.push(x);
  }
  try {
    const b = JSON.parse(await new Blob(parts as BlobPart[]).text());
    if (b && typeof b === "object" && !Array.isArray(b)) return b;
  } catch { /* не JSON */ }
  throw new ApiError("bad", UNREAD);
}

export interface Mini { app: number; secret: string }
/** Параметры запуска живут сутки: дальше ВК даст свежие при новом открытии. */
export const MINI_TTL = 86_400;

/**
 * Кто открыл мини-приложение. ВК подписывает все параметры vk_* защищённым ключом приложения:
 * сортировка по имени, query-строка, HMAC-SHA256, base64url без «=». Чужая, старая или подделанная строка - null.
 */
export async function vkUser(query: string, m: Mini, now = Date.now()): Promise<number | null> {
  const q = new URLSearchParams(query), all = [...q].filter(([k]) => k.startsWith("vk_")), sign = q.get("sign") ?? "";
  if (!m.app || !m.secret || !/^[\w-]{43}$/.test(sign) || new Set(all.map((x) => x[0])).size !== all.length) return null;
  const text = all.sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(m.secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const raw = Uint8Array.from(atob(sign.replace(/-/g, "+").replace(/_/g, "/") + "="), (c) => c.charCodeAt(0));
  if (!(await crypto.subtle.verify("HMAC", key, raw, new TextEncoder().encode(text)))) return null;
  const u = Number(q.get("vk_user_id")), age = now / 1000 - Number(q.get("vk_ts") || NaN);
  return Number(q.get("vk_app_id")) === m.app && age > -300 && age < MINI_TTL && Number.isSafeInteger(u) && u > 0 && !isChat(u) ? u : null;
}

export interface ApiDeps { bot: Bot; store: Store; webUrl?: string; /** мини-приложение ВК: номер и защищённый ключ */ mini?: Mini; /** бот переехал на другой сервер */ busy?: () => Promise<boolean> }

/** Счётчики в памяти экземпляра: берегут базу от перебора и потока пустых запросов. Окно - минута. */
export const GUARD = { login: 30, bad: 60, all: 600, session: 120 };
export class Guard {
  private n = new Map<string, number>();
  private win = 0;
  private bad = new Map<string, number>();
  hit(key: string, max: number): void {
    const w = Math.floor(Date.now() / 60_000);
    if (w !== this.win || this.n.size > 20_000) (this.win = w, this.n.clear());
    const c = (this.n.get(key) ?? 0) + 1;
    this.n.set(key, c);
    if (c > max) throw new ApiError("slow", "Не так быстро 🙂");
  }
  /** Неудачный вход: считаем и по адресу, и всего (адрес можно подделать). */
  fail(ip: string): void {
    this.hit(`b${ip}`, GUARD.bad);
    this.hit("b", GUARD.all);
  }
  dead(hash: string): boolean {
    return (this.bad.get(hash) ?? 0) > Date.now();
  }
  bury(hash: string): void {
    if (this.bad.size > 5000) this.bad.clear();
    this.bad.set(hash, Date.now() + 60_000);
  }
}

export function webApi(d: ApiDeps): (req: Request) => Promise<Response> {
  const site = new URL(d.webUrl || WEB.url).origin, guard = new Guard();

  async function run(req: Request): Promise<unknown> {
    if (await d.busy?.()) throw new ApiError("busy", "Летописец переезжает в новую башню. Загляните чуть позже.");
    if (req.method !== "POST") throw new ApiError("bad", UNREAD);
    const b = await readBody(req);
    const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim().slice(0, 64);
    if (b.op === "login") {
      guard.hit(`l${ip}`, GUARD.login);
      guard.hit("l", GUARD.all);
      if (typeof b.k !== "string" || !TOKEN.test(b.k)) throw new ApiError("auth", OLD_LINK);
      const session = newToken();
      if (!(await d.store.webLogin(await sha(b.k), await sha(session), WEB.days, WEB.sessions))) throw new ApiError("auth", OLD_LINK);
      return { session };
    }
    if (b.op === "vk") {
      if (!d.mini?.app || !d.mini.secret) throw new ApiError("auth", "Врата из ВКонтакте ещё не открыты.");
      const u = typeof b.q === "string" ? await vkUser(b.q, d.mini).catch(() => null) : null;
      if (!u) {
        guard.fail(ip);
        throw new ApiError("auth", "Вход устарел. Закройте игру и откройте её снова.");
      }
      guard.hit(`v${u}`, GUARD.login);
      const session = newToken(), key = await sha(newToken()), hash = await sha(session);
      // тот же путь, что у ссылки из бота: разовый ключ сразу меняем на сессию
      for (let i = 0; i < 3; i++) {
        await d.store.webKey(u, key, WEB.keyMin);
        if (await d.store.webLogin(key, hash, WEB.days, WEB.sessions)) return { session };
      }
      throw new ApiError("busy", "Врата заело. Попробуйте ещё раз.");
    }
    const token = req.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1] ?? "";
    const hash = TOKEN.test(token) ? await sha(token) : "";
    if (hash) guard.hit(hash, GUARD.session);
    if (hash && !guard.dead(hash)) guard.hit("a", GUARD.all * 5);
    const who = hash && !guard.dead(hash) ? await d.store.webAuth(hash) : null;
    if (!who) {
      if (hash) guard.bury(hash);
      guard.fail(ip);
    }
    if (!who) throw new ApiError("auth", "Вход устарел. Откройте игру из бота ещё раз.");
    if (b.op === "logout") {
      await d.store.webLogout(hash);
      return { ok: true };
    }
    if (who.banned) throw new ApiError("auth", "Ваш герой заблокирован.");
    const u = who.player, slow = new ApiError("slow", "Не так быстро 🙂");
    if (b.op === "state") {
      if (d.bot.tooFast(u)) throw slow;
      return { state: await d.bot.webState(u) };
    }
    let x: { p: Payload } | { text: string };
    if (b.op === "press") {
      const p = payloadOf(b.p);
      if (!p) throw new ApiError("bad", "Эта кнопка уже не работает. Откройте экран заново.");
      if (!webAllowed(p)) throw new ApiError("bad", WEB.only);
      x = { p };
    } else if (b.op === "say") {
      if (typeof b.text !== "string" || !b.text.trim()) throw new ApiError("bad", "Напишите хоть слово.");
      x = { text: b.text };
    } else throw new ApiError("bad", UNREAD);
    const r = await d.bot.web(u, x);
    if (!r) throw slow;
    return { view: r.view, ...(r.snack ? { snack: r.snack } : {}), ...(r.notes.length ? { notes: r.notes } : {}), state: await d.bot.webState(u, r.view?.turn) };
  }

  return async (req) => {
    const origin = req.headers.get("origin"), known = !!origin && (origin === site || (LOCAL.test(site) && LOCAL.test(origin)));
    const headers: Record<string, string> = {
      "cache-control": "no-store", vary: "Origin",
      ...(known ? {
        "access-control-allow-origin": origin!, "access-control-allow-methods": "POST, OPTIONS", "access-control-allow-headers": "authorization, content-type", "access-control-max-age": "86400",
      } : {}),
    };
    if (origin && !known) return Response.json({ error: "Врата открываются только с сайта игры.", code: "bad" }, { status: 403, headers });
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
    try {
      return Response.json(await run(req), { headers });
    } catch (e) {
      if (e instanceof ApiError) return Response.json({ error: e.message, code: e.code }, { status: STATUS[e.code], headers });
      console.error("web", e);
      d.store.logError("web", String((e as Error)?.stack ?? e)).catch(() => {});
      return Response.json({ error: "Летописец уронил перо. Попробуйте ещё раз чуть позже.", code: "busy" }, { status: 503, headers });
    }
  };
}
