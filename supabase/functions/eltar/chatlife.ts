// Жизнь беседы: постройки заставы, игра в слова и города, «Тень» (кто среди нас), война за земли, итоги недели.
// Правила игр с ходами живут здесь, в базе только состояние (chat_tables) с номером версии: ход, который опоздал, повторяется.

import { own } from "./call.ts";
import { weekTabs, WIN, winSparks } from "./glue.ts";
import { Season } from "./season.ts";
import { ChatRace, RaceState } from "./chatrace.ts";
import { CASE, CaseState, Casework } from "./casework.ts";
import { CROC, CrocState, Croc } from "./croc.ts";
import { Party, type PartyKind, type PartyState, PT } from "./salon.ts";
import { Company, FUN, FunState } from "./company.ts";
import { GAMES, Live, liveGame, stopAsk } from "./nowgame.ts";
import { ChatPet, petNew } from "./chatpet.ts";
import { chronicle, sagaIds } from "./chronicle.ts";
import type { Cards } from "./cards.ts";
import { ChatModule } from "./chat.ts";
import { ChatGames, fortLevel, raidDamage, wait } from "./chatgames.ts";
import { free, GameError, Player, Rng } from "./engine.ts";
import { weekId } from "./event.ts";
import { PALS } from "./pals.ts";
import type { Draft } from "./whisper.ts";
import { SWEAR_RE } from "./meta.ts";
import { mskDay, mskHour, questReward } from "./progress.ts";
import type { Store } from "./store.ts";
import type { UnionModule } from "./union.ts";
import { bar, btn, Button, fmt, inline, Keyboard, tag } from "./vk.ts";
import type { IncomingMessage, View } from "./bot.ts";
import { CITIES, CITIES_MORE, WORDS } from "./words.ts";

const MIN = 60_000, DAY = 86_400_000;
const MEDAL = ["🥇", "🥈", "🥉"];

// ================= постройки =================

export type BuildKey = "tower" | "camp" | "mine" | "wall";
export const BUILDS: Record<BuildKey, { e: string; name: string; gives: (l: number) => string }> = {
  tower: { e: "🗼", name: "Башня", gives: (l) => `+${l * 5}% урона в набеге` },
  camp: { e: "⛺", name: "Лагерь", gives: (l) => `+${l * 10}% золота за охоту` },
  mine: { e: "⛏", name: "Рудник", gives: (l) => `+${l} руды и трав за набег` },
  wall: { e: "🧱", name: "Стена", gives: (l) => `+${l * 10}% прочности земель` },
};
export const BUILD_KEYS = Object.keys(BUILDS) as BuildKey[];
export const BUILD_MAX = 5;
/** Цена из казны и нужный уровень заставы: 2, 4, 6, 8, 10. */
export const buildCost = (next: number) => ({ gold: 1000 * next * next, ore: 20 * next, fort: next * 2 });
export const buildLevel = (b: Partial<Record<BuildKey, number>> | undefined, k: BuildKey) => b?.[k] ?? 0;

// ================= слова =================

export const WORD = { idle: 15, min: 5, players: 2, daily: 2, prize: [1, 0.6, 0.4], used: 1500 };
export interface WordState { m: "w" | "c"; l: string; u: number; last: string; used: string[]; s: Record<string, number>; by: number; /** про незнакомый город на этом ходу уже сказали */ q?: 1 }

let dict: { w: Set<string>; c: Set<string> } | null = null;
const dicts = () => dict ??= { w: new Set(WORDS.split(" ")), c: new Set(`${CITIES} ${CITIES_MORE}`.split(" ")) };
/** На эти буквы городов мало: ими игру не начинаем. */
const RARE = "цйщфюэ";

/** Буква, на которую отвечают: последняя, но не ь, ъ, ы, й. */
export function nextLetter(word: string): string {
  for (const ch of [...word.replace(/[^а-я]/g, "")].reverse()) if (!"ьъый".includes(ch)) return ch;
  return "а";
}

export type WordMove = "ok" | "letter" | "unknown" | "used" | "self";
/** Проверить и записать ход. Состояние меняется только при ok. */
export function playWord(st: WordState, u: number, raw: string): WordMove {
  const w = raw.toLowerCase().replace(/ё/g, "е").replace(/\s+/g, "-");
  if (w[0] !== st.l) return "letter";
  if (!dicts()[st.m].has(w)) return "unknown";
  if (st.used.includes(w)) return "used";
  if (st.u === u) return "self";
  st.used.push(w);
  if (st.used.length > WORD.used) st.used.shift();
  st.last = w;
  st.l = nextLetter(w);
  st.u = u;
  st.s[u] = (st.s[u] ?? 0) + 1;
  delete st.q;
  return "ok";
}
/** Похоже на город, которого нет в словаре: верная буква, не обычное слово, а пишет игрок или написано с заглавной. */
export function oddCity(st: WordState, u: number, raw: string): boolean {
  const p = raw.trim().split(/[\s-]+/), cap = [p[0], p.at(-1)!].every((x) => /^[А-ЯЁ]/.test(x));
  return st.m === "c" && raw.trim().length >= 4 && (cap || (p.length === 1 && String(u) in st.s)) && !p.some((x) => dicts().w.has(x.toLowerCase().replace(/ё/g, "е")));
}

// ================= тень =================

export const SHADOW = { min: 4, max: 8, nightSec: 60, daySec: 120, idle: 20, daily: 3 };
export type Role = "shadow" | "scout" | "healer" | "folk";
export const ROLES: Record<Role, { e: string; name: string; tip: string }> = {
  shadow: { e: "🌑", name: "Тень", tip: "ночью выберите жертву, днём не выдайте себя" },
  scout: { e: "🔦", name: "Следопыт", tip: "ночью нажмите на игрока и узнаете, Тень ли это" },
  healer: { e: "🌿", name: "Лекарь", tip: "ночью спасите одного, можно и себя" },
  folk: { e: "🛡", name: "Страж", tip: "ночью спите, днём ищите Тень" },
};
export interface ShadowState {
  ph: "join" | "night" | "day" | "end"; n: number; dl: number; by: number;
  p: { u: number; n: string; r?: Role; x?: 1 }[];
  a: Record<string, number>; note: string[]; win?: "shadow" | "folk";
}

export function dealRoles(st: ShadowState, rng: Rng, now: number): void {
  const n = st.p.length, bag: Role[] = Array(n).fill("folk");
  bag[0] = "shadow";
  bag[1] = "scout";
  if (n >= 5) bag[2] = "healer";
  if (n >= 6) bag[3] = "shadow";
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [bag[i], bag[j]] = [bag[j], bag[i]];
  }
  st.p.forEach((x, i) => x.r = bag[i]);
  Object.assign(st, { ph: "night", n: 1, a: {}, dl: now + SHADOW.nightSec * 1000, note: ["Роли розданы. Нажмите «🎭 Роль»: её увидите только вы."] });
}

const alive = (st: ShadowState) => st.p.filter((x) => !x.x);
const acts = (st: ShadowState) => alive(st).filter((x) => st.ph === "day" || x.r !== "folk");

function checkWin(st: ShadowState): boolean {
  const s = alive(st).filter((x) => x.r === "shadow").length, o = alive(st).length - s;
  if (s && s < o) return false;
  st.win = s ? "shadow" : "folk";
  st.ph = "end";
  return true;
}

/** Самый частый выбор; ничья - null. */
function most(v: number[]): number | null {
  const c = new Map<number, number>();
  for (const x of v) c.set(x, (c.get(x) ?? 0) + 1);
  const s = [...c].sort((a, b) => b[1] - a[1]);
  return !s.length || (s[1] && s[1][1] === s[0][1]) ? null : s[0][0];
}

/** Подвести итог ночи или дня. */
export function endPhase(st: ShadowState, now: number, rng: Rng): void {
  const by = (r: Role) => alive(st).filter((x) => x.r === r && st.a[x.u] !== undefined).map((x) => st.a[x.u]);
  if (st.ph === "night") {
    const v = by("shadow"), kill = most(v) ?? (v.length ? v[Math.floor(rng() * v.length)] : null), save = by("healer")[0];
    if (kill === null) st.note = ["🌅 Ночь прошла тихо: Тень никого не тронула."];
    else if (kill === save) st.note = ["🌅 Тень приходила ночью, но Лекарь успел вовремя. Все живы!"];
    else {
      st.p[kill].x = 1;
      st.note = [`🌅 Ночью Тень забрала игрока ${st.p[kill].n}.`, `Роль: ${ROLES[st.p[kill].r!].e} ${ROLES[st.p[kill].r!].name}`];
    }
    st.a = {};
    if (checkWin(st)) return;
    st.ph = "day";
    st.dl = now + SHADOW.daySec * 1000;
    return;
  }
  const out = most(Object.entries(st.a).filter(([u]) => alive(st).some((x) => x.u === Number(u))).map(([, t]) => t));
  if (out === null) st.note = ["🌇 Голоса разделились, никого не изгнали."];
  else {
    st.p[out].x = 1;
    st.note = [`🌇 Беседа изгнала игрока ${st.p[out].n}.`, `Роль: ${ROLES[st.p[out].r!].e} ${ROLES[st.p[out].r!].name}`];
  }
  st.a = {};
  if (checkWin(st)) return;
  st.ph = "night";
  st.n++;
  st.dl = now + SHADOW.nightSec * 1000;
}

/** Нажатие на игрока. Ответ видит только нажавший. */
export function shadowPick(st: ShadowState, u: number, t: number, now: number, rng: Rng): string {
  const me = alive(st).find((x) => x.u === u), to = st.p[t];
  if (!st.p.some((x) => x.u === u)) return "Вы не в этой игре. Ждём вас в следующей!";
  if (!me) return "Вы выбыли. Наблюдайте молча 🤫";
  if (!to || to.x) return "Этот игрок уже выбыл";
  let say: string;
  if (st.ph === "day") {
    if (to.u === u) return "За себя голосовать нельзя";
    say = `Ваш голос против: ${to.n}`;
  } else {
    if (me.r === "folk") return "Вы Страж: ночью спите. Дождитесь утра";
    if (me.r === "scout" && st.a[u] !== undefined) return "Этой ночью вы уже проверяли";
    if (me.r === "shadow" && to.r === "shadow") return "Свои своих не трогают";
    if (me.r === "scout" && to.u === u) return "Себя проверять незачем";
    say = me.r === "shadow" ? `Жертва: ${to.n}` : me.r === "healer" ? `Вы охраняете: ${to.n}` : to.r === "shadow" ? `🌑 ${to.n} - Тень!` : `✅ ${to.n} - не Тень`;
  }
  st.a[u] = t;
  if (acts(st).every((x) => st.a[x.u] !== undefined)) endPhase(st, now, rng);
  return say;
}

// ================= война за земли =================

export const LAND = { tries: 10, cap: 3, base: 900, safeHours: 12, income: 300, alarmHours: 3 };
export const LANDS = [
  { e: "🌾", n: "Янтарное поле" }, { e: "⛰", n: "Седой перевал" }, { e: "🌲", n: "Вороний бор" },
  { e: "🏝", n: "Солёный мыс" }, { e: "🌋", n: "Пепельный яр" }, { e: "💠", n: "Озеро Слёз" },
];
export interface LandRow { land: number; peer_id: number | null; hp: number; max_hp: number; safe_until: string | null; title?: string | null; title_ts?: string | null; hidden?: boolean }
/** Беседа скрыта из рейтинга: название чужим не показываем. */
const HIDDEN = "скрытая беседа";
export type LandHit = LandRow & {
  limit?: boolean; safe?: number; cap?: boolean; ally?: boolean; full?: boolean; fixed?: number; dealt?: number; taken?: number; prev?: number | null; left?: number;
};

export interface WeekReport {
  msgs: number; prev: number; users: number; top: { u: number; n: number }[]; raids: number; digs: number; lands: number; fort: number;
  def: { u: number; n: number } | null; hunt: { u: number; prey: string; kg: number } | null;
}
export interface TableRow<S> { id: number; peer_id: number; kind: string; state: S; version: number; until: string; started?: boolean }

export class ChatLife {
  season: Season;
  /** картинка бота по ключу - вложение ВК: подключает бот */
  pic: (key: string) => string | undefined = () => undefined;
  constructor(private d: {
    store: Store; chat: ChatModule; union: UnionModule; games: ChatGames; cards: Cards; rng: Rng; now: () => number;
    mutate<R>(id: number, fn: (p: Player) => R): Promise<{ p: Player; r: R }>;
  }) {
    this.race = new ChatRace({
      store: d.store, games: d.games, rng: d.rng, now: d.now, mutate: (id, fn) => d.mutate(id, fn),
      turn: (peer, fn) => this.turn(peer, "race", fn), drop: (peer, slot) => this.dropCard(peer, slot),
    });
    this.season = new Season({
      chat: d.chat, store: d.store, rng: d.rng, now: d.now, turn: (peer, fn) => this.turn(peer, "tree", fn), week: (back) => this.weekRange(back), title: (peer) => this.title(peer), pic: (k) => this.pic(k),
    });
    this.pet = new ChatPet({ store: d.store, games: d.games, rng: d.rng, now: d.now, mutate: (id, fn) => d.mutate(id, fn), title: (peer) => this.title(peer) });
    this.company = new Company({
      store: d.store, chat: d.chat, rng: d.rng, now: d.now, names: (ids) => this.names(ids),
      turn: (peer, fn) => this.turn(peer, "fun", fn), drop: (peer, slot) => this.dropCard(peer, slot), pay: (u, peer) => this.pay(u, "w", FUN.daily, FUN.prize, peer),
    });
    this.party = new Party({
      store: d.store, chat: d.chat, rng: d.rng, now: d.now, names: (ids) => this.names(ids), turn: (peer, kind, fn) => this.turn(peer, kind, fn),
      drop: (peer, slot) => this.dropCard(peer, slot), sweep: (peer, kind) => this.sweepPeer(peer, kind), pay: (u, peer) => this.pay(u, "w", CROC.daily, PT.prize, peer),
      post: (peer, v) => this.d.union.post(peer, v.text, v.kb ? { keyboard: v.kb } : {}), dm: (u, v) => this.dm(u, v), draft: (u, x) => this.draft(u, x),
    });
    this.croc = new Croc({
      store: d.store, chat: d.chat, rng: d.rng, now: d.now, names: (ids) => this.names(ids),
      turn: (peer, fn) => this.turn(peer, "croc", fn), drop: (peer, slot) => this.dropCard(peer, slot), pay: (u, peer) => this.pay(u, "w", CROC.daily, CROC.prize, peer),
    });
    this.casework = new Casework({
      store: d.store, chat: d.chat, rng: d.rng, now: d.now, names: (ids) => this.names(ids),
      turn: (peer, fn) => this.turn(peer, "case", fn), drop: (peer, slot) => this.dropCard(peer, slot), pay: (u, peer) => this.pay(u, "w", CASE.daily, CASE.prize, peer),
    });
  }
  /** письмо в личку и ожидание текста там: подключает bot.ts */
  dm: (u: number, v: View) => Promise<boolean> = () => Promise.resolve(false);
  draft: (u: number, x: Draft | null) => Promise<unknown> = () => Promise.resolve();
  readonly company: Company;
  readonly casework: Casework;
  readonly croc: Croc;
  readonly party: Party;
  private race: ChatRace;
  readonly pet: ChatPet;

  private b(key: string, color: "secondary" | "positive" | "negative" | "primary" = "secondary"): Button {
    return btn.cb(ChatGames.LABEL[key], { a: "cgm", k: key }, color);
  }

  /** Экраны по ключу кнопки; null - не наш ключ. */
  async play(u: number, peer: number, key: string): Promise<View | null> {
    switch (key) {
      case "build": return this.builds(peer);
      case "war": return this.war(u, peer);
      case "words": return this.begin(u, peer, "words");
      case "wkN": case "wkP": return this.report(peer, key === "wkN");
      case "saga": case "sagaP": return this.saga(peer, key === "saga");
      case "ttl": case "ttlP": return this.party.titles(peer, key === "ttl");
      case "shadow": case "croc": case "case": case "fun": return this.begin(u, peer, key);
      case "race": await this.sweepPeer(peer, "race"); return this.race.open(u, peer);
      case "pet": return this.pet.view(peer);
      case "fun:who": case "fun:tf": case "fun:gs": return this.begin(u, peer, key.slice(4));
      default: return null;
    }
  }

  press(u: number, peer: number, a: string, x: Record<string, unknown>): Promise<View> {
    if (a === "pt" && String(x.x).startsWith("g_") && GAMES[String(x.x).slice(2)]) return this.begin(u, peer, String(x.x).slice(2));
    if (a === "pt") return this.party.press(u, peer, String(x.x), Number(x.i ?? 0), Number(x.k ?? -1));
    if (a === "bld") return this.build(u, peer, String(x.k) as BuildKey);
    if (a === "lnd") return this.landHit(u, peer, Number(x.l));
    if (a === "rcx") return this.race.press(u, peer, Number(x.i), String(x.x), Number(x.n ?? -1));
    if (a === "cpx") return this.pet.press(u, peer, String(x.x), Number(x.k), Number(x.m));
    if (a === "cf" && (x.x === "case" || x.x === "croc")) return this.play(u, peer, x.x) as Promise<View>;
    if (a === "cf" && /^c[wnle]$/.test(String(x.x))) return this.croc.press(u, peer, String(x.x), Number(x.i));
    if (a === "cf" && String(x.x).startsWith("k")) return this.casework.press(u, peer, String(x.x), Number(x.i), Number(x.k ?? -1));
    if (a === "cf" && ["who", "tf", "gs"].includes(String(x.x))) return this.begin(u, peer, String(x.x));
    if (a === "cf" && x.x === "menu") return this.begin(u, peer, "fun");
    if (a === "cf") return this.company.press(u, peer, String(x.x), Number(x.i), Number(x.k ?? -1));
    if (a === "wd" && x.x === "sw") return this.swap(u, peer, String(x.k), Number(x.i), String(x.n));
    if (a === "wd") return this.wordPress(u, peer, String(x.x));
    return this.shadowPress(u, peer, Number(x.i), String(x.x), Number(x.t ?? -1));
  }

  async command(m: IncomingMessage, text: string, addressed: boolean): Promise<View | null> {
    const t = text.toLowerCase().replace(/ё/g, "е").trim();
    const stop = stopAsk(t, addressed);
    if (stop) return this.stop(m.from_id, m.peer_id, stop, addressed);
    const season = await this.season.command(m, text);
    if (season) return season;
    const party = await this.party.command(m, text, addressed, (g) => this.begin(m.from_id, m.peer_id, g));
    if (party) return party;
    if (addressed || t.includes(" ")) {
      if (t === "итоги" || t === "итоги недели") return this.report(m.peer_id, true);
      if (["летопись", "летопись беседы", "хроника", "хроника беседы"].includes(t)) return this.saga(m.peer_id, true);
      const nick = text.match(/^(?:назвать|имя) (?:питомца|зверя)\s+(.+)$/i);
      if (nick) {
        await this.d.chat.need(m.peer_id, m.from_id, "settings");
        return this.pet.rename(m.peer_id, nick[1]);
      }
      if (t === "итоги вкл" || t === "итоги выкл") {
        await this.d.chat.need(m.peer_id, m.from_id, "settings");
        await this.d.chat.extra.setExt(m.peer_id, { weekly: t.endsWith("выкл") ? false : null });
        return { text: t.endsWith("выкл") ? "📅 Итоги недели больше не присылаю сам. Посмотреть: «Эль, итоги»." : "📅 Итоги недели буду присылать по понедельникам." };
      }
      if (t === "слова" || t === "игра в слова") return this.begin(m.from_id, m.peer_id, "w");
      if (t === "города" || t === "игра в города") return this.begin(m.from_id, m.peer_id, "c");
    }
    return null;
  }

  private async names(ids: number[]): Promise<Map<number, string>> {
    const hero = new Map(await Promise.all(ids.map(async (id) => [id, (await this.d.store.getPlayer(id))?.name] as const)));
    const vk = await this.d.chat.names(ids.filter((id) => !hero.get(id)));
    return new Map(ids.map((id) => [id, hero.get(id) ?? vk.get(id) ?? "Участник"]));
  }

  /** Перечитать → сделать ход → записать, если никто не опередил. */
  private async turn<S, R>(peer: number, kind: string, fn: (s: S, t: TableRow<S>) => { r: R; save?: boolean; done?: boolean; until?: number }): Promise<{ t: TableRow<S>; r: R; done: boolean; saved: boolean } | null> {
    for (let i = 0; i < 6; i++) {
      const t = await this.d.store.tblGet<S>(peer, kind);
      if (!t) return null;
      const x = fn(t.state, t);
      if (x.save === false) return { t, r: x.r, done: false, saved: false };
      if (await this.d.store.tblSave(t.id, t.version, t.state, !!x.done, x.until ?? Date.parse(t.until))) return { t, r: x.r, done: !!x.done, saved: true };
    }
    throw new GameError("Все нажали сразу. Попробуйте ещё раз.");
  }

  /** Золото герою за игру беседы с дневной нормой. */
  private async pay(u: number, key: "w" | "m", max: number, k: number, peer = 0): Promise<string> {
    const sp = peer ? await winSparks(this.d.store, peer, u, WIN.game, this.d.now()) : 0, more = sp ? `+${sp} 🎇` : "";
    if (!(await this.d.store.getPlayer(u))) return more || "без героя награды нет";
    const gold = await this.gold(u, key, max, k);
    return gold.startsWith("+") ? [gold, more].filter(Boolean).join(" ") : more || gold;
  }
  private gold(u: number, key: "w" | "m", max: number, k: number): Promise<string> {
    return this.d.mutate(u, (p) => {
      if (!this.d.games.take(p, key, max)) return "награды на сегодня собраны";
      const gold = Math.round(questReward(p.level).gold * k);
      p.gold += gold;
      return `+${fmt(gold)} 🪙`;
    }).then((x) => x.r).catch((e) => {
      if (!(e instanceof GameError)) console.error("chatlife pay", u, e);
      return "награда не дошла";
    });
  }

  // ---------------- постройки ----------------

  private async builds(peer: number): Promise<View> {
    const [c, bank] = await Promise.all([this.d.store.chat(peer), this.d.store.bankView(peer)]);
    const f = fortLevel(c.fort_xp ?? 0).lvl;
    const lines = ["🔨 Постройки заставы", "", `🏰 Уровень заставы: ${f}`, `🪙 В казне: ${fmt(bank.gold)}`, `⛏ Руды: ${fmt(bank.ore)}`, ""];
    const btns: Button[] = [];
    for (const k of BUILD_KEYS) {
      const B = BUILDS[k], l = buildLevel(c.build, k), x = buildCost(l + 1);
      lines.push(`${B.e} ${B.name}${l ? `, ур. ${l}` : ""}`, `      ${B.gives(l || 1)}`);
      if (l >= BUILD_MAX) lines.push("      лучше некуда");
      else if (f < x.fort) lines.push(`      🔒 откроется, когда застава дорастёт до ${x.fort} уровня`);
      else {
        lines.push(`      ${l ? "улучшить" : "построить"}: ${fmt(x.gold)} 🪙, ${x.ore} ⛏`);
        btns.push(btn.cb(`${B.e} Ур. ${l + 1}`, { a: "bld", k }, bank.gold >= x.gold && bank.ore >= x.ore ? "positive" : "secondary"));
      }
    }
    lines.push("", "Строит модератор из казны беседы.", "Пополнить может каждый: «казна положить 500».");
    return { text: lines.join("\n"), kb: inline([btns.slice(0, 2), btns.slice(2, 4), [this.b("fort"), btn.cb("🏦 Казна", { a: "ue", k: "bank" })]]), priv: true };
  }

  private async build(u: number, peer: number, k: BuildKey): Promise<View> {
    if (!BUILDS[k]) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    await this.d.chat.need(peer, u, "bank");
    const l = buildLevel((await this.d.store.chat(peer)).build, k);
    if (l >= BUILD_MAX) throw new GameError("Лучше уже некуда.");
    const x = buildCost(l + 1), now = this.d.now();
    const r = await this.d.store.buildUp({ peer, user: u, key: k, from: l, gold: x.gold, ore: x.ore, fort: 10 * (x.fort - 1) ** 2, day: mskDay(now), now });
    if (!r.ok) {
      throw new GameError(r.reason === "fort" ? `Нужен ${x.fort} уровень заставы` : r.reason === "bank" ? `В казне мало: нужно ${fmt(x.gold)} 🪙 и ${x.ore} ⛏` : "Это уже построили");
    }
    const say = `🔨 Застава отстроила: ${BUILDS[k].e} ${BUILDS[k].name}, уровень ${l + 1}\n${BUILDS[k].gives(l + 1)}`;
    return { ...(await this.builds(peer)), priv: false, snack: `${BUILDS[k].name}: ур. ${l + 1}`, after: () => this.d.union.post(peer, say).then(() => {}) };
  }

  // ---------------- слова и города ----------------

  private words(): View {
    return {
      text: ["🔤 Слова и города", "", "Каждый пишет слово на последнюю букву прошлого.", "Просто пишите в беседу, без обращения ко мне.", "", "• два слова подряд писать нельзя", "• повторять нельзя", `• тройка лучших получает золото (от ${WORD.min} слов и ${WORD.players} игроков)`].join("\n"),
      kb: inline([[btn.cb("🔤 Слова", { a: "wd", x: "w" }, "positive"), btn.cb("🏙 Города", { a: "wd", x: "c" }, "primary")]]),
    };
  }

  private async wordView(t: TableRow<WordState>): Promise<View> {
    const s = t.state, top = Object.entries(s.s).sort((a, b) => b[1] - a[1]).slice(0, 5);
    const n = await this.names(top.map(([u]) => Number(u)));
    return {
      card: `word:${t.id}`, until: Date.parse(t.until),
      text: [
        s.m === "c" ? "🏙 Города" : "🔤 Слова", "",
        `💬 ${s.last[0].toUpperCase()}${s.last.slice(1)}`, `👉 Вам на букву «${s.l.toUpperCase()}»`, "",
        ...(top.length ? ["🏆 Счёт:", ...top.map(([u, k], i) => `${MEDAL[i] ?? "▫"} ${tag(n, Number(u))}: ${k}`), ""] : []),
        `Игра закончится через ${WORD.idle} минут тишины.`,
      ].join("\n"),
      kb: inline([[btn.cb("🏁 Закончить", { a: "wd", x: "end" })]]),
    };
  }

  private async wordStart(u: number, peer: number, m: "w" | "c"): Promise<View> {
    const pool = m === "c" ? CITIES.split(" ").filter((x) => !RARE.includes(nextLetter(x))) : ["дорога", "замок", "ветер", "огонь", "легенда", "костёр", "дракон", "река", "меч", "корона"].map((x) => x.replace("ё", "е"));
    const first = pool[Math.floor(this.d.rng() * pool.length)];
    const st: WordState = { m, l: nextLetter(first), u: 0, last: first, used: [first], s: {}, by: u };
    const t = await this.d.store.tblOpen<WordState>(peer, "word", st, this.d.now() + WORD.idle * MIN);
    await this.d.chat.extra.setExt(peer, { wg: 1 });
    return { ...(await this.wordView(t)), fresh: true };
  }

  /** Сообщение беседы во время игры. true - это был ход (или ответ на него), дальше не разбираем. */
  async onWord(m: IncomingMessage, raw: string): Promise<{ note?: string } | null> {
    const w = raw.trim();
    if (/^стоп$/i.test(w)) return null; // так просят закончить
    if (!/^[а-яё][а-яё -]{1,28}$/i.test(w) || w.split(/\s+/).length > 3 || SWEAR_RE.test(w)) return null;
    if (!(await this.d.chat.extra.ext(m.peer_id)).wg) return null;
    const now = this.d.now();
    const x = await this.turn<WordState, WordMove | "off" | "city">(m.peer_id, "word", (s, t) => {
      if (Date.parse(t.until) <= now || (s.m === "w" && /[\s-]/.test(w))) return { r: "off", save: false };
      const r = playWord(s, m.from_id, w);
      if (r === "unknown" && !s.q && oddCity(s, m.from_id, w)) {
        s.q = 1;
        return { r: "city" };
      }
      return { r, save: r === "ok", until: now + WORD.idle * MIN };
    });
    if (!x || ["off", "letter", "unknown"].includes(x.r)) return null; // обычный разговор
    if (x.r === "city") return { note: `🗺 Не знаю такого города: «${own(w)}». Попробуйте другой на «${x.t.state.l.toUpperCase()}».` };
    if (x.r === "used") return { note: `🔁 «${own(w)}» уже было. Другое слово на «${x.t.state.l.toUpperCase()}»!` };
    if (x.r === "self") return { note: "✋ Дайте ответить другим: два слова подряд нельзя." };
    x.t.until = new Date(now + WORD.idle * MIN).toISOString();
    const v = await this.wordView(x.t);
    await this.d.cards.sync(m.peer_id, `word:${x.t.id}`, v);
    return {};
  }

  private async wordPress(u: number, peer: number, x: string): Promise<View> {
    if (x === "w" || x === "c") return this.begin(u, peer, x);
    const t = await this.d.store.tblGet<WordState>(peer, "word");
    if (!t) return { text: "🏁 Игра уже закончилась.", kb: inline([]), snack: "Игра уже закончилась" };
    if (t.state.by !== u && !t.state.s[u] && !(await this.d.chat.need(peer, u, "mute").then(() => true, () => false))) return { text: "", snack: "Закончить могут те, кто играет" };
    const v = await this.wordEnd(t);
    return v ?? { text: "", snack: "Игра уже закончилась" };
  }

  private async wordEnd(t: TableRow<WordState>): Promise<View | null> {
    const x = await this.turn<WordState, null>(t.peer_id, "word", (_s, q) => ({ r: null, done: q.id === t.id, save: q.id === t.id }));
    if (!x?.done) return null;
    await this.d.chat.extra.setExt(t.peer_id, { wg: null });
    await this.dropCard(t.peer_id, `word:${t.id}`);
    const s = x.t.state, top = Object.entries(s.s).sort((a, b) => b[1] - a[1]).map(([u, n]) => ({ u: Number(u), n }));
    const total = top.reduce((a, b) => a + b.n, 0);
    const names = await this.names(top.slice(0, 5).map((q) => q.u));
    const prize = top.length >= WORD.players;
    const lines = [`🏁 Игра «${s.m === "c" ? "Города" : "Слова"}» закончена!`, `Названо: ${total}`, ""];
    for (const [i, q] of top.slice(0, 5).entries()) {
      lines.push(`${MEDAL[i] ?? "▫"} ${tag(names, q.u)}: ${q.n}`);
      if (prize && i < 3 && q.n >= WORD.min) lines.push(`      ${await this.pay(q.u, "w", WORD.daily, WORD.prize[i], t.peer_id)}`);
    }
    if (!top.length) lines.push("Никто не успел ответить.");
    return { text: lines.join("\n"), kb: inline([[this.b("words", "positive")]]), fresh: true };
  }

  /** Через сколько мс после закрытия игры исчезает её прежнее сообщение. */
  pause = 2000;
  async dropCard(peer: number, slot: string): Promise<void> {
    const old = await this.d.store.cardDrop(peer, slot);
    if (!old) return;
    if (!this.pause) return this.d.cards.remove(peer, [old]);
    // прежнее сообщение исчезает чуть позже итога: если убрать его прямо перед новым, ВК не прокручивает беседу вниз
    const job = new Promise((ok) => setTimeout(ok, this.pause)).then(() => this.d.cards.remove(peer, [old])).catch((e) => console.error("card drop", peer, e));
    // deno-lint-ignore no-explicit-any
    (globalThis as any).EdgeRuntime?.waitUntil?.(job);
  }

  // ---------------- одна игра за раз ----------------

  /** Игра, которая занимает место для key. Слова и ассоциации ловят одни и те же сообщения, поэтому тоже мешают друг другу. */
  private async taken(peer: number, key: string): Promise<TableRow<unknown> | null> {
    const kinds = [key === "words" ? "word" : GAMES[key].kind, ...(key === "as" ? ["word"] : ["words", "w", "c"].includes(key) ? ["party"] : [])];
    for (const [i, kind] of kinds.entries()) {
      const t = await this.d.store.tblGet<unknown>(peer, kind);
      if (!t || (i && kind === "party" && (t.state as { g: string }).g !== "as")) continue;
      if (Date.parse(t.until) > this.d.now()) return t;
      await this.finish(t);
    }
    return null;
  }
  /** Запустить без проверок: место свободно. */
  private launch(u: number, peer: number, key: string): Promise<View> | View {
    switch (key) {
      case "words": return this.words();
      case "w": case "c": return this.wordStart(u, peer, key);
      case "fun": return this.company.menu();
      case "who": case "tf": case "gs": return this.company.start(u, peer, key);
      case "croc": return this.croc.start(u, peer);
      case "case": return this.casework.start(peer);
      case "shadow": return this.shadow(u, peer);
      case "menu": return this.party.menu();
      default: return this.party.start(u, peer, key as PartyKind);
    }
  }
  private card(t: TableRow<unknown>): Promise<View> | View {
    switch (t.kind) {
      case "word": return this.wordView(t as TableRow<WordState>);
      case "fun": return this.company.view(t as TableRow<FunState>);
      case "croc": return this.croc.view(t as TableRow<CrocState>);
      case "case": return this.casework.view(t as TableRow<CaseState>);
      case "shadow": return this.shadowView(t as TableRow<ShadowState>);
      default: return this.party.view(t as TableRow<PartyState>);
    }
  }
  /** Начать игру. Уже идёт другая - говорим об этом, показываем её и предлагаем сменить. */
  private async begin(u: number, peer: number, key: string): Promise<View> {
    let t = await this.taken(peer, key);
    if (!t) {
      const v = await this.launch(u, peer, key);
      if (v.started !== false) return v;
      t = await this.taken(peer, key); // кто-то начал на мгновение раньше
      if (!t) return v;
    }
    const g = liveGame(t, this.d.now())!, v = await this.card(t), next = key === "words" ? (g.key === "w" ? "c" : "w") : key;
    if (g.key === key) return { ...v, text: `⏳ Эта игра уже идёт, вот она.\n\n${v.text}`, fresh: true, snack: "Эта игра уже идёт" };
    // «Эль, слова» открывает и слова, и города: идут слова - предложим города
    const head = key === "words" && g.key === "w" ? "⏳ Эта игра уже идёт, вот она." : `⏳ Сейчас идёт «${g.title.replace(/^\S+ /, "")}», а играем по одной.`;
    const G = GAMES[next], label = next === "fun" || next === "menu" ? "🔄 Другая игра" : `🔄 Лучше «${G.n}»`;
    return {
      ...v, text: `${head}\n\n${v.text}`, fresh: true, snack: "Сначала закончим эту игру",
      kb: inline([...(v.kb as Keyboard).buttons, [btn.cb(label, { a: "wd", x: "sw", k: t.kind, i: t.id, n: next })]]),
    };
  }
  /** Кнопка «Лучше …»: закончить идущую игру с итогом и сразу начать другую. */
  private async swap(u: number, peer: number, kind: string, id: number, next: string): Promise<View> {
    if (!Object.hasOwn(GAMES, next)) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    if ((await this.d.chat.extra.prepare(peer, GAMES[next].w)).off) return { text: "", snack: "Эту игру в беседе отключили" };
    const t = await this.d.store.tblGet<unknown>(peer, kind), g = t && t.id === id ? liveGame(t, this.d.now()) : null;
    if (t && g) {
      const no = await this.mayStop(u, peer, g);
      if (no) return { text: "", snack: no };
      const out = await this.halt(u, t);
      if (out?.text && g.played) await this.d.union.post(peer, out.text);
    }
    return this.begin(u, peer, next);
  }
  /** Можно ли этому человеку закончить игру; null - можно. */
  private async mayStop(u: number, peer: number, g: Live): Promise<string | null> {
    if (g.in(u) || await this.d.chat.need(peer, u, g.key === "mara" ? "settings" : "mute").then(() => true, () => false)) return null;
    return ["shadow", "chair", "mara"].includes(g.key) ? "Закончить может тот, кто начал игру, или модератор" : "Закончить могут те, кто играет, или модератор";
  }
  /** Закрыть игру с итогом. null - её уже закрыли. */
  private async halt(u: number, t: TableRow<unknown>): Promise<View | null> {
    switch (t.kind) {
      case "word": return this.wordEnd(t as TableRow<WordState>);
      case "fun": return this.company.end(t as TableRow<FunState>);
      case "party": return this.party.finish(t);
      case "croc": return this.croc.end(t as TableRow<CrocState>);
      case "case": return this.casework.end(t as TableRow<CaseState>, "Дело закрыто без разгадки.");
      case "chair": case "find": return this.d.chat.halls!.end(t);
      case "mara": return this.d.chat.mara!.stop(u, t.peer_id);
      case "quiz": {
        const v = await this.d.chat.vq!.stop(t);
        if (v) await this.dropCard(t.peer_id, `quiz:${t.id}`);
        return v && { ...v, fresh: true };
      }
      default: {
        const r = await this.turn<ShadowState, null>(t.peer_id, "shadow", (_s, q) => ({ r: null, done: q.id === t.id, save: q.id === t.id }));
        if (!r?.done) return null;
        await this.dropCard(t.peer_id, `shadow:${t.id}`);
        const s = r.t.state;
        return {
          text: s.ph === "join" ? "🎭 Сбор в «Тень» отменён." : ["🎭 Игра «Тень» остановлена.", "", "Кто был кем:", ...s.p.map((x) => `${ROLES[x.r!].e} ${x.n}: ${ROLES[x.r!].name}`)].join("\n"),
          kb: inline([[this.b("shadow", "positive")]]), fresh: true,
        };
      }
    }
  }
  /** «Эль, стоп», «стоп», «крокодил стоп». Простое «стоп» без имени слушаем только от того, кто играет: в разговоре это обычное слово. */
  private async stop(u: number, peer: number, x: { bare: boolean; kind: string | null }, addressed: boolean): Promise<View | null> {
    const now = this.d.now(), all: { t: TableRow<unknown>; g: Live }[] = [];
    for (const t of await this.d.store.tblList(peer)) {
      const g = Date.parse(t.until) > now ? liveGame(t, now) : null;
      if (g && (!x.kind || t.kind === x.kind)) all.push({ t, g });
    }
    const own = (t: TableRow<unknown>, g: Live) => t.kind === "quiz" ? (t.state as { by: number }).by === u : g.in(u);
    const hit = all.find(({ t, g }) => own(t, g)) ?? (addressed || !x.bare ? all[0] : undefined);
    if (!hit) {
      if (!addressed && x.bare) return null;
      if (x.kind) return { text: "🏁 Эта игра сейчас не идёт.", note: true };
      return { text: "🏁 Останавливать нечего: игры с ходами сейчас не идут.\n\nНабег, клад и забег закончатся сами. Сцену закрывают словами «сцена стоп».", note: true };
    }
    const no = await this.mayStop(u, peer, hit.g);
    if (no) return { text: `✋ Идёт «${hit.g.title.replace(/^\S+ /, "")}». ${no}.`, note: true };
    return (await this.halt(u, hit.t)) ?? { text: "🏁 Игра уже закончилась.", note: true };
  }

  // ---------------- тень ----------------

  private async shadow(u: number, peer: number): Promise<View> {
    const me = await this.me(u);
    const st: ShadowState = { ph: "join", n: 0, dl: 0, by: u, p: [me], a: {}, note: [] };
    const t = await this.d.store.tblOpen<ShadowState>(peer, "shadow", st, this.d.now() + SHADOW.idle * MIN);
    return { ...this.shadowView(t), fresh: true };
  }

  private async me(u: number): Promise<{ u: number; n: string }> {
    return { u, n: ((await this.names([u])).get(u) ?? "Участник").slice(0, 10) };
  }

  private shadowView(t: TableRow<ShadowState>): View {
    const s = t.state, id = t.id, b = (l: string, x: string, c: "secondary" | "positive" | "primary" | "negative" = "secondary", n?: number) => btn.cb(l, { a: "sh", i: id, x, ...(n === undefined ? {} : { t: n }) }, c);
    const base = { card: `shadow:${id}`, until: Date.parse(t.until) };
    if (s.ph === "join") {
      return {
        ...base,
        text: ["🎭 Тень среди нас", "", "Один из стражей заставы на самом деле Тень. Ночью она забирает по одному, днём беседа голосует, кого изгнать.", "", "Роль, проверку и выбор каждый видит только у себя, во всплывающем сообщении.", "", `👥 В игре: ${s.p.length} (нужно ${SHADOW.min}-${SHADOW.max})`, ...s.p.map((x, i) => `${i + 1}. ${x.n}`)].join("\n"),
        kb: inline([[b("✋ Я в деле", "j", "positive"), b("🚪 Выйти", "l")], [b("▶ Начать", "s", s.p.length >= SHADOW.min ? "primary" : "secondary")]]),
      };
    }
    const list = s.p.map((x, i) => `${x.x ? "☠" : "👤"} ${i + 1}. ${x.n}${x.x ? ` (${ROLES[x.r!].name.toLowerCase()})` : ""}`);
    if (s.ph === "end") return { text: "" };
    const need = acts(s), done = need.filter((x) => s.a[x.u] !== undefined).length;
    const votes = new Map<number, number>();
    if (s.ph === "day") for (const x of alive(s)) if (s.a[x.u] !== undefined) votes.set(s.a[x.u], (votes.get(s.a[x.u]) ?? 0) + 1);
    const targets = s.p.map((x, i) => ({ x, i })).filter((q) => !q.x.x).map((q) => b(`${q.i + 1}. ${q.x.n}`, "t", s.ph === "night" ? "secondary" : "negative", q.i));
    const rows: Button[][] = [];
    for (let i = 0; i < targets.length; i += 2) rows.push(targets.slice(i, i + 2));
    return {
      ...base,
      text: [
        s.ph === "night" ? `🌙 Ночь ${s.n}` : `☀ День ${s.n}`, "", ...s.note, "",
        ...list, "",
        ...(s.ph === "night" ? ["Тень, Следопыт и Лекарь нажимают на игрока. Остальные ждут.", `Сделано выборов: ${done}`]
          : ["Обсудите и голосуйте: кто Тень?", ...(votes.size ? ["", "🗳 Голоса:", ...[...votes].sort((a, c) => c[1] - a[1]).map(([i, k]) => `${s.p[i].n}: ${k}`)] : []), `Проголосовали: ${done} из ${need.length}`]),
        "", `Кто-то молчит? Через ${s.ph === "night" ? "минуту" : "2 минуты"} нажмите «⏩ Дальше».`,
      ].join("\n"),
      kb: inline([...rows, [b("🎭 Роль", "r", "primary"), b("⏩ Дальше", "n")]]),
    };
  }

  private async shadowPress(u: number, peer: number, id: number, x: string, target: number): Promise<View> {
    const now = this.d.now(), me = x === "j" ? await this.me(u) : null;
    const q = await this.turn<ShadowState, string>(peer, "shadow", (s, t) => {
      const no = (r: string) => ({ r, save: false });
      if (t.id !== id) return no("Эта игра уже закончилась");
      const inGame = s.p.find((p) => p.u === u), until = now + SHADOW.idle * MIN;
      if (s.ph === "join") {
        if (x === "j") {
          if (inGame) return no("Вы уже в игре");
          if (s.p.length >= SHADOW.max) return no("Мест больше нет");
          s.p.push(me!);
          return { r: "Вы в игре!", until };
        }
        if (x === "l") {
          if (!inGame) return no("Вы и так не в игре");
          s.p = s.p.filter((p) => p.u !== u);
          return { r: "Вы вышли", done: !s.p.length, until };
        }
        if (x === "s") {
          if (!inGame) return no("Начинает тот, кто в игре");
          if (s.p.length < SHADOW.min) return no(`Нужно хотя бы ${SHADOW.min} игрока, сейчас ${s.p.length}`);
          dealRoles(s, this.d.rng, now);
          return { r: "Игра началась! Нажмите «Роль»", until };
        }
        return no("Игра ещё не началась");
      }
      if (x === "r") {
        if (!inGame) return no("Вы не в этой игре. Ждём вас в следующей!");
        const R = ROLES[inGame.r!], pal = inGame.r === "shadow" ? s.p.find((p) => p.r === "shadow" && p.u !== u) : null;
        return no(`${R.e} ${R.name}${pal ? `, с вами ${pal.n}` : ""}: ${R.tip}`);
      }
      if (x === "n") {
        if (!inGame) return no("Это решают игроки");
        if (now < s.dl) return no(`Подождём ещё ${wait(Math.ceil((s.dl - now) / 1000))}`);
        endPhase(s, now, this.d.rng);
        return { r: "Дальше!", done: (s.ph as string) === "end", until };
      }
      if (x !== "t") return no("Игра уже идёт");
      const before = JSON.stringify(s), r = shadowPick(s, u, target, now, this.d.rng);
      return { r, save: JSON.stringify(s) !== before, done: s.ph === "end", until };
    });
    if (!q) return { text: "🎭 Эта игра уже закончилась.", kb: inline([[this.b("shadow", "positive")]]), snack: "Игра уже закончилась" };
    if (!q.saved) return { text: "", snack: q.r }; // ответ только нажавшему, карточка не меняется
    if (q.done) {
      if (q.t.state.ph !== "end") return { text: "🎭 Все разошлись, игра не началась.", kb: inline([[this.b("shadow", "positive")]]), snack: q.r };
      return { ...(await this.shadowEnd(q.t)), snack: q.r };
    }
    q.t.until = new Date(now + SHADOW.idle * MIN).toISOString();
    return { ...this.shadowView(q.t), snack: q.r };
  }

  private async shadowEnd(t: TableRow<ShadowState>): Promise<View> {
    const s = t.state, dark = s.win === "shadow";
    const lines = [...s.note, "", dark ? "🌑 Тень победила: застава пала!" : "🛡 Стражи победили: Тень изгнана!", "", "Кто кем был:"];
    for (const x of s.p) {
      const won = (x.r === "shadow") === dark;
      lines.push(`${ROLES[x.r!].e} ${x.n}: ${ROLES[x.r!].name}${x.x ? " ☠" : ""}`, ...(won ? [`      ${await this.pay(x.u, "m", SHADOW.daily, x.x ? 0.5 : 0.8)}`] : []));
    }
    return { text: lines.join("\n"), kb: inline([[this.b("shadow", "positive")]]), fresh: true };
  }

  // ---------------- война за земли ----------------

  private async title(peer: number): Promise<string> {
    return (await this.d.store.chat(peer)).hidden ? HIDDEN : this.d.union.titleOf(peer);
  }

  private async war(u: number, peer: number): Promise<View> {
    const now = this.d.now(), { lands, tries } = await this.d.store.landList(u, mskDay(now));
    await this.d.chat.freshTitles(lands.filter((l) => l.peer_id).map((l) => Object.assign(l, { peer_id: l.peer_id!, title: l.title ?? null, title_ts: l.title_ts ?? null })));
    const p = await this.d.store.getPlayer(u);
    const mine = lands.filter((l) => l.peer_id === peer).length;
    const lines = ["⚔ Война за земли", "", "Беседы бьются за шесть земель. Каждая земля приносит в казну " + `${LAND.income} 🪙 в день.`, "",
      `🏴 Наших земель: ${mine} из ${LAND.cap}`, `💪 Ваших ударов сегодня: ${p && free(p) ? "без счёта" : Math.max(0, LAND.tries - tries)}`, ""];
    for (const l of lands) {
      const L = LANDS[l.land], safe = l.safe_until && Date.parse(l.safe_until) > now ? Math.ceil((Date.parse(l.safe_until) - now) / 1000) : 0;
      lines.push(`${L.e} ${L.n}`, `      ${l.peer_id === null ? "ничья" : l.peer_id === peer ? "🏴 наша" : `хозяин: ${l.hidden ? HIDDEN : ChatModule.safeTitle(l.title)}`}`, `      ❤ ${bar(l.hp, l.max_hp)} ${fmt(l.hp)}/${fmt(l.max_hp)}`, ...(safe && l.peer_id !== peer ? [`      🕊 перемирие ещё ${wait(safe)}`] : []));
    }
    lines.push("", "Чужую землю штурмуют, свою чинят. Захваченная 12 часов под защитой.");
    const btns = lands.map((l) => btn.cb(`${l.peer_id === peer ? "🛠" : "⚔"} ${LANDS[l.land].e} ${LANDS[l.land].n.split(" ")[1]}`, { a: "lnd", l: l.land }, l.peer_id === peer ? "positive" : "negative"));
    return { text: lines.join("\n"), kb: inline([btns.slice(0, 2), btns.slice(2, 4), btns.slice(4, 6), [this.b("fort"), this.b("build")]]), priv: true };
  }

  private async landHit(u: number, peer: number, land: number): Promise<View> {
    const me = await this.d.store.getPlayer(u);
    if (!me) return { text: "", snack: "Сначала создайте героя в личке сообщества" };
    if (me.banned) throw new GameError("Ваш герой заблокирован.");
    if (!LANDS[land]) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    const now = this.d.now(), L = LANDS[land];
    await this.d.store.chat(peer);
    const r = await this.d.store.landHit({
      land, peer, user: u, dmg: raidDamage(me, land % 3, this.d.rng), tries: free(me) ? 1e6 : LAND.tries, day: mskDay(now), cap: LAND.cap, base: LAND.base, safe: LAND.safeHours, now,
    });
    const no = r.limit ? "Удары на сегодня кончились. Завтра снова в бой!" : r.safe ? `Перемирие ещё ${wait(r.safe)}` : r.cap ? `У нас уже ${LAND.cap} земли, больше не удержать` : r.ally ? "Это земля союзной беседы" : r.full ? "Стены целы, чинить нечего" : "";
    if (no) return { text: "", snack: no };
    if (r.fixed) return { ...(await this.war(u, peer)), priv: false, snack: `🛠 Починено: +${r.fixed}` };
    if (r.taken) {
      const ours = r.taken === peer, owner = await this.title(r.taken);
      if (r.prev && r.prev !== r.taken) await this.d.union.post(r.prev, `🏴 Мы потеряли землю ${L.e} ${L.n}!\nТеперь ею владеет беседа «${owner}».\n\nОтбить можно через ${LAND.safeHours} часов: «Эль, земли».`).catch((e) => console.error("land lost", e));
      if (!ours) await this.d.union.post(r.taken, `🏴 Земля ${L.e} ${L.n} теперь наша! Последний удар нанесли другие, но наш вклад больше.`).catch((e) => console.error("land won", e));
      const say = {
        text: ours ? `🏴 ${me.name} пробивает стены!\n\n${L.e} ${L.n} теперь наша земля.\nКаждый день она приносит в казну ${LAND.income} 🪙.\n🕊 Перемирие: ${LAND.safeHours} часов.`
          : `💥 ${L.e} ${L.n} пала, но земля досталась беседе «${owner}»: её урон больше нашего.`,
        kb: inline([[this.b("war", "negative")]]),
      };
      return { ...(await this.war(u, peer)), priv: false, snack: ours ? "🏴 Земля наша!" : "Земля пала", after: () => this.d.union.post(peer, say.text, { keyboard: say.kb }).then(() => {}) };
    }
    // хозяев предупреждаем, но не чаще раза в несколько часов
    if (r.peer_id && await this.d.store.claimEvent(`land:${land}:${Math.floor(now / (LAND.alarmHours * 60 * MIN))}`)) {
      await this.d.union.post(r.peer_id, `🚨 На нашу землю ${L.e} ${L.n} напала беседа «${await this.title(peer)}»!\nЧинить стены: «Эль, земли».`).catch((e) => console.error("land alarm", e));
    }
    return { ...(await this.war(u, peer)), priv: false, snack: `⚔ −${r.dealt}. Ударов осталось: ${free(me) ? "без счёта" : r.left}` };
  }

  // ---------------- итоги недели ----------------

  private weekRange(back: number): { from: string; to: string } {
    const now = this.d.now(), wd = (new Date(now + 3 * 3_600_000).getUTCDay() + 6) % 7;
    const mon = now - wd * DAY;
    return { from: mskDay(mon - back * 7 * DAY), to: mskDay(mon - (back - 1) * 7 * DAY) };
  }

  /** cur - текущая неделя по запросу; иначе прошлая. null - нечего показать. */
  async report(peer: number, cur: boolean): Promise<View> {
    const w = this.weekRange(cur ? 0 : 1), r = await this.d.store.weekReport(peer, w.from, w.to);
    const n = await this.names([...new Set([...r.top.map((t) => t.u), ...(r.def ? [r.def.u] : []), ...(r.hunt ? [r.hunt.u] : [])])]);
    const dm = (s: string) => `${s.slice(8)}.${s.slice(5, 7)}`;
    const diff = r.prev ? Math.round((r.msgs / r.prev - 1) * 100) : 0;
    return {
      text: [
        cur ? "📅 Неделя беседы, пока так" : "📅 Итоги недели", `С ${dm(w.from)} по ${dm(mskDay(Date.parse(w.to) - DAY))}`, "",
        `💬 Сообщений: ${fmt(r.msgs)}${!cur && r.prev ? ` (${diff >= 0 ? "+" : "−"}${Math.abs(diff)}%)` : ""}`, `👥 Участников писали: ${r.users}`, "",
        ...(r.top.length ? ["🗣 Самые общительные:", ...r.top.map((t, i) => `${MEDAL[i]} ${tag(n, t.u)}: ${fmt(t.n)}`), ""] : []),
        "🎮 В играх:", `👹 Набегов отбито: ${r.raids}`, `🗺 Кладов найдено: ${r.digs}`, `🏴 Земель у нас: ${r.lands}`, `🏰 Застава: ${fortLevel(r.fort).lvl} уровень`,
        ...(r.def ? ["", `🛡 Лучший защитник: ${tag(n, r.def.u)}`, `      урон ${fmt(r.def.n)}`] : []),
        ...(r.hunt ? ["", `🏹 Лучший охотник: ${tag(n, r.hunt.u)}`, `      ${r.hunt.prey}, ${fmt(r.hunt.kg)} кг`] : []),
      ].join("\n"),
      kb: weekTabs("wk", cur),
    };
  }

  /** Шуточная летопись недели. cur - текущая неделя по запросу. */
  async saga(peer: number, cur: boolean): Promise<View> {
    const w = this.weekRange(cur ? 0 : 1), [r, s, pet, title] = await Promise.all([
      this.d.store.weekReport(peer, w.from, w.to), this.d.store.weekSaga(peer, w.from, w.to), this.d.store.petGet(peer, petNew(peer)), this.title(peer),
    ]);
    if (!r.msgs && !r.raids && !r.digs) return { kb: weekTabs("saga", cur), text: "📜 Летописец сидит с сухим пером: на этой неделе ещё ничего не случилось.\n\nСобирайте набег, кормите питомца, спорьте. Он всё запишет." };
    const data = { ...s, pet: { n: pet.state.n, w: pet.state.w, l: pet.state.l, lvl: pet.lvl } }, n = await this.names(sagaIds(r, data));
    return {
      text: chronicle(title, r, data, (u) => tag(n, u), weekId(this.d.now()) - (cur ? 0 : 1) + peer),
      kb: weekTabs("saga", cur),
    };
  }

  // ---------------- расписание ----------------

  private async sweepPeer(peer: number, kind: string): Promise<void> {
    const t = await this.d.store.tblGet<unknown>(peer, kind);
    if (t && Date.parse(t.until) <= this.d.now()) await this.finish(t);
  }

  private async finish(t: TableRow<unknown>): Promise<void> {
    if (t.kind === "word") {
      const v = await this.wordEnd(t as TableRow<WordState>);
      if (v) await this.d.union.post(t.peer_id, v.text, { keyboard: v.kb });
      return;
    }
    if (t.kind === "fun") {
      const v = await this.company.end(t as TableRow<FunState>);
      if (v) await this.d.union.post(t.peer_id, v.text, { keyboard: v.kb });
      return;
    }
    if (t.kind.startsWith("whi")) return void (await this.d.store.tblSave(t.id, t.version, t.state, true, Date.parse(t.until))); // записка отжила неделю
    if (/^(?:pd|dk)\d/.test(t.kind)) {
      const v = t.kind.startsWith("pd") ? await this.d.chat.circles.end(t as TableRow<never>) : await this.d.chat.durak!.end(t as TableRow<never>);
      if (v) await this.d.union.post(t.peer_id, v.text);
      return;
    }
    if (t.kind.startsWith("bet") || t.kind === "tree") {
      const v = t.kind === "tree" ? await this.season.treeEnd(t as TableRow<never>) : await this.d.chat.sparks!.betEnd(t as TableRow<never>);
      if (v) await this.d.union.post(t.peer_id, v.text, { ...(v.kb ? { keyboard: v.kb } : {}), ...(v.photo ? { attachment: v.photo } : {}) });
      return;
    }
    if (t.kind === "chair" || t.kind === "find" || t.kind === "mara" || t.kind === "scene" || t.kind === "snow" || t.kind === "ny") {
      const v = t.kind === "snow" ? await this.d.chat.snow!.end(t) : t.kind === "ny" ? await this.d.chat.nyBoss!.end(t) : t.kind === "scene" ? await this.d.chat.scene!.end(t) : t.kind === "mara" ? await this.d.chat.mara!.end(t) : await this.d.chat.halls!.end(t);
      if (v) await this.d.union.post(t.peer_id, v.text, v.kb ? { keyboard: v.kb } : {});
      return;
    }
    if (["party", "santa", "raf", "meet"].includes(t.kind)) {
      const v = await this.party.finish(t);
      if (v) await this.d.union.post(t.peer_id, v.text, { keyboard: v.kb });
      return;
    }
    if (t.kind === "gun") return this.d.chat.gun!.end(t);
    if (t.kind === "quiz") return void (await this.d.chat.vq!.end(t));
    if (t.kind === "croc") {
      const v = await this.croc.end(t as TableRow<CrocState>);
      if (v) await this.d.union.post(t.peer_id, v.text, { keyboard: v.kb });
      return;
    }
    if (t.kind === "case") {
      const v = await this.casework.end(t as TableRow<CaseState>);
      if (v) await this.d.union.post(t.peer_id, v.text, { keyboard: v.kb });
      return;
    }
    if (t.kind === "race") {
      const v = await this.race.finish(t as TableRow<RaceState>);
      if (v) await this.d.union.post(t.peer_id, v.text, { keyboard: v.kb });
      return;
    }
    if (!(await this.d.store.tblSave(t.id, t.version, t.state, true, Date.parse(t.until)))) return;
    await this.dropCard(t.peer_id, `shadow:${t.id}`);
    await this.d.union.post(t.peer_id, "🎭 Игра «Тень» закрыта: долго никто не ходил. Начать новую: «Эль, тень».");
  }

  /** Раз в 10 минут: затихшие игры, доход с земель, итоги недели по понедельникам. */
  async tick(): Promise<string[]> {
    const log: string[] = await this.party.tick().catch((e) => (console.error("party tick", e), [] as string[])), now = this.d.now();
    for (let i = 0; i < 5; i++) { // в полночь под ёлками подарки сразу у многих бесед
      const due = await this.d.store.tblDue(now);
      for (const t of due) await this.finish(t).catch((e) => console.error("table", t.id, e));
      if (due.length < 20) break;
    }
    await this.d.chat.wed?.tick().catch((e) => console.error("wed tick", e));
    const paid = await this.d.store.landPay(LAND.income, mskDay(now), now);
    if (paid) log.push(`земли: доход бесед ${paid}`);
    const msk = new Date(now + 3 * 3_600_000);
    if (msk.getUTCDay() === 1 && mskHour(now) >= 10 && mskHour(now) < 22) {
      const w = this.weekRange(1);
      let sent = 0;
      for (const peer of await this.d.store.weekDue(w.from, w.to, 30)) {
        if (!(await this.d.store.claimEvent(`week:${peer}:${weekId(now)}`))) continue;
        const v = await this.saga(peer, false), ti = await this.party.titleLines(peer, w.from, w.to).catch((e) => (console.error("titles", peer, e), [] as string[]));
        // картинку рисуем только первым на круге: дальше письмо уходит без неё, чтобы не упереться в предел сервера
        const pv = sent < 3 ? await this.season.paper(peer, false).catch((e) => (console.error("paper", peer, e), null)) : null, np = pv?.photo;
        await this.d.union.post(peer, ["🗞 Выпуск недели", "", v.text, ...(ti.length ? ["", "🏅 Звания недели", ...ti] : [])].join("\n"), { keyboard: v.kb, ...(np ? { attachment: np } : {}) }).catch((e) => console.error("week", peer, e));
        if (++sent >= 25) break; // остальные на следующем круге
      }
      if (sent) log.push(`итоги недели: ${sent}`);
    }
    log.push(...(await this.d.chat.nyBoss?.tick().catch((e) => (console.error("ny tick", e), [] as string[])) ?? []));
    // четверг, вечер: у кого в беседе общие интересы
    if (msk.getUTCDay() === 4 && mskHour(now) >= 17 && mskHour(now) < 21) {
      const w = this.weekRange(0);
      let sent = 0;
      for (const peer of await this.d.store.weekDue(w.from, w.to, PALS.min)) {
        if ((await this.d.chat.extra.ext(peer)).pal === false || !(await this.d.store.claimEvent(`pals:${peer}:${weekId(now)}`))) continue;
        const v = await this.d.chat.pals?.week(peer, weekId(now)).catch((e) => (console.error("pals", peer, e), null));
        if (!v) continue;
        await this.d.union.post(peer, v.text);
        if (++sent >= 20) break;
      }
      if (sent) log.push(`общие интересы: ${sent}`);
    }
    // 31 декабря с полудня: год беседы картинкой, по нескольку бесед за круг
    if (mskDay(now).slice(5) === "12-31" && mskHour(now) >= 12 && mskHour(now) < 22) {
      const y = mskDay(now).slice(0, 4);
      let sent = 0;
      for (const peer of await this.d.store.weekDue(`${y}-01-01`, `${Number(y) + 1}-01-01`, 100)) {
        if (sent >= 4) break; // картинки тяжёлые: остальные на следующем круге
        if (!(await this.d.store.claimEvent(`year:${peer}:${y}`))) continue;
        const v = await this.season.year(peer).catch((e) => (console.error("year", peer, e), null));
        if (v) await this.d.union.post(peer, v.text, v.photo ? { attachment: v.photo } : {});
        sent++;
      }
      if (sent) log.push(`итоги года: ${sent}`);
    }
    return log;
  }
}

